/** Звуковой микшер. Дорожки → общий gain → выход; музыка потоковая, без декодирования всего MP3. */
import { battleSpatial } from './spatial.js';
import { BATTLE_AUDIO } from '../data/audio.js';

const STORAGE_KEY = 'fantasy-battle-simulator.audio.v1';
export const AUDIO_CHANNELS = Object.freeze(['ui', 'music', 'effects']);
export const MUSIC = Object.freeze({
	menu: new URL('../../assets/audio/music/Celtic Impulse - Celtic - Kevin MacLeod.mp3', import.meta.url).href,
	battle: new URL('../../assets/audio/music/Lord of the Land - Kevin MacLeod.mp3', import.meta.url).href,
});
const defaults = { master: 0.8, ui: 0.8, music: 0.5, effects: 0.8, muted: false };
const settings = { ...defaults };
try {
	const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
	for (const key of ['master', ...AUDIO_CHANNELS]) {
		if (typeof saved?.[key] === 'number' && Number.isFinite(saved[key])) {
			settings[key] = Math.max(0, Math.min(1, saved[key]));
		}
	}
	if (typeof saved?.muted === 'boolean') settings.muted = saved.muted;
} catch { /* Без хранилища настройки действуют до перезагрузки. */ }

let context;
let master;
const buses = {};
const listeners = new Set();
const voices = new Set();
const effectRacks = new Set();
const effectBuffers = new Map();
let music;
let musicSource;
let scene = 'menu';
let initialized = false;

export function getAudioSettings() { return { ...settings }; }

/** Shared context/cache, without creating a context before a user gesture. */
export function battleAudioBackend() {
	if (!context || context.state !== 'running') return null;
	return {
		context, output: buses.effects,
		register: rack => { effectRacks.add(rack); return () => effectRacks.delete(rack); },
		async load(url) {
			if (!effectBuffers.has(url)) effectBuffers.set(url, (async () => {
				const response = await fetch(url);
				if (!response.ok) throw new Error(`HTTP ${response.status}`);
				return context.decodeAudioData(await response.arrayBuffer());
			})());
			try { return await effectBuffers.get(url); }
			catch (error) { effectBuffers.delete(url); throw error; }
		},
	};
}

function applyVolumes() {
	if (!context) return;
	master.gain.setTargetAtTime(settings.muted ? 0 : settings.master, context.currentTime, 0.015);
	for (const channel of AUDIO_CHANNELS) {
		buses[channel].gain.setTargetAtTime(settings[channel], context.currentTime, 0.015);
	}
}

/** @param {'master' | 'ui' | 'music' | 'effects' | 'muted'} key @param {number | boolean} value */
export function setAudioSetting(key, value) {
	if (!Object.hasOwn(defaults, key)) return;
	if (key === 'muted') {
		if (typeof value !== 'boolean') return;
	} else {
		if (typeof value !== 'number' || !Number.isFinite(value)) return;
		value = Math.max(0, Math.min(1, value));
	}
	settings[key] = value;
	applyVolumes();
	try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* Не блокируем игру. */ }
	for (const listener of listeners) listener();
}

/** @param {() => void} listener */
export function subscribeAudio(listener) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

function ensureContext() {
	if (context) return true;
	const AudioContext = globalThis.AudioContext ?? globalThis.webkitAudioContext;
	if (!AudioContext) return false;
	try {
		context = new AudioContext();
		master = context.createGain();
		master.connect(context.destination);
		for (const channel of AUDIO_CHANNELS) {
			buses[channel] = context.createGain();
			buses[channel].connect(master);
		}
		music = new Audio(MUSIC[scene]);
		music.loop = true;
		music.preload = 'none';
		musicSource = context.createMediaElementSource(music);
		musicSource.connect(buses.music);
		applyVolumes();
		return true;
	} catch (error) {
		console.warn('Audio unavailable', error);
		context?.close().catch(() => {});
		context = undefined;
		return false;
	}
}

function playMusic() {
	if (!music || document.hidden || context.state !== 'running' || !music.paused) return;
	// Отказ autoplay и прерывание при смене экрана не должны ломать запуск игры.
	music.play().catch(() => {});
}

function unlock() {
	if (document.hidden || !ensureContext()) return;
	if (context.state !== 'running') context.resume().then(playMusic).catch(() => {});
	else playMusic();
}

/** Вызывается из стопки экранов; пауза/скорость/перемотка боя не меняют музыку. */
export function setMusicScene(next) {
	if (!Object.hasOwn(MUSIC, next) || next === scene) return;
	scene = next;
	if (!music) return;
	music.pause();
	music.src = MUSIC[scene];
	playMusic();
}

/**
	* Одноразовый звук, например playSound(url, 'ui'). Возвращает функцию остановки.
	* Вызывать после пользовательского действия; одновременно звучит не больше 32 голосов.
	* @param {string | URL} url @param {'ui' | 'effects'} [channel]
	* @returns {() => void}
	*/
export function playSound(url, channel = 'effects') {
	if (!['ui', 'effects'].includes(channel) || document.hidden || !ensureContext()) return () => {};
	if (context.state !== 'running' || settings.muted || settings.master === 0 || settings[channel] === 0) return () => {};
	if (voices.size >= 32) voices.values().next().value();
	const element = new Audio(String(url));
	const source = context.createMediaElementSource(element);
	source.connect(buses[channel]);
	const stop = () => {
		element.pause();
		source.disconnect();
		element.removeEventListener('ended', stop);
		element.removeEventListener('error', stop);
		voices.delete(stop);
	};
	voices.add(stop);
	element.addEventListener('ended', stop);
	element.addEventListener('error', stop);
	element.play().catch(stop);
	return stop;
}

/**
	* Скрытые поддорожки боя под effects. Короткие OGG декодируются один раз на AudioContext.
	* Конструктор не создаёт AudioContext: до первого жеста prepare() просто возвращает false.
	* @param {readonly string[]} urls
	* @param {{tracks: Record<string, {voices: number, gain: number}>}} config
	*/
export function createEffectsRack(urls, config) {
	let loading;
	let ready = false;
	let disposed = false;
	let compressor;
	const trackGains = {};
	const buffers = [];
	const active = new Set();
	const counts = Object.fromEntries(Object.keys(config.tracks).map(key => [key, 0]));
	const stats = { started: 0, peak: 0, ...counts };
	const kinds = {};

	const stop = () => { for (const voice of [...active]) voice.stop(); };
	const prepare = () => {
		if (disposed || !context || context.state !== 'running') return false;
		if (loading) return ready;
		compressor = context.createDynamicsCompressor();
		compressor.threshold.value = -16;
		compressor.knee.value = 12;
		compressor.ratio.value = 5;
		compressor.attack.value = 0.004;
		compressor.release.value = 0.15;
		compressor.connect(buses.effects);
		for (const [track, options] of Object.entries(config.tracks)) {
			const gain = context.createGain();
			gain.gain.value = options.gain;
			gain.connect(compressor);
			trackGains[track] = gain;
		}
		loading = Promise.all(urls.map(async (url, i) => {
			try {
				if (!effectBuffers.has(url)) {
					effectBuffers.set(url, (async () => {
						const response = await fetch(url);
						if (!response.ok) throw new Error(`HTTP ${response.status}`);
						return context.decodeAudioData(await response.arrayBuffer());
					})());
				}
				const buffer = await effectBuffers.get(url);
				if (!disposed) buffers[i] = buffer;
			} catch (error) {
				effectBuffers.delete(url);
				console.warn(`Battle sound unavailable: ${url}`, error);
			}
		})).then(() => { ready = !disposed && buffers.some(Boolean); });
		return false;
	};

	const play = (layer, variant, { volume = 1, pan = 0, rate = 1, delay = 0, maxDuration = 1, kind = '', position = null, distanceGain = 1 } = {}) => {
		if (!prepare() || document.hidden || settings.muted || settings.master === 0 || settings.effects === 0) return false;
		if (!Object.hasOwn(counts, layer) || counts[layer] >= config.tracks[layer].voices) return false;
		// Never replace an unavailable gesture with an unrelated death vocal.
		const buffer = buffers[variant];
		if (!buffer) return false;
		const source = context.createBufferSource();
		source.buffer = buffer;
		source.playbackRate.value = rate;
		const gain = context.createGain();
		const spatialGain = context.createGain();
		spatialGain.gain.value = distanceGain;
		const panner = context.createStereoPanner();
		panner.pan.value = Math.max(-0.8, Math.min(0.8, pan));
		source.connect(gain);
		gain.connect(spatialGain);
		spatialGain.connect(panner);
		panner.connect(trackGains[layer]);
		const start = context.currentTime + Math.max(0, Math.min(0.06, delay));
		const duration = Math.min(buffer.duration / rate, Math.max(0.05, Math.min(1.5, maxDuration)));
		gain.gain.setValueAtTime(0, start);
		gain.gain.linearRampToValueAtTime(volume, start + Math.min(0.004, duration / 4));
		gain.gain.setValueAtTime(volume, start + Math.max(duration / 2, duration - 0.06));
		gain.gain.linearRampToValueAtTime(0, start + duration);
		let stopped = false;
		const voice = { position, spatialGain, panner, targetGain: distanceGain, stop() {
			if (stopped) return;
			stopped = true;
			source.onended = null;
			source.stop();
			source.disconnect();
			gain.disconnect();
			spatialGain.disconnect();
			panner.disconnect();
			active.delete(voice);
			counts[layer]--;
		} };
		active.add(voice);
		counts[layer]++;
		source.onended = voice.stop;
		source.start(start);
		source.stop(start + duration);
		stats.started++;
		stats[layer]++;
		stats.peak = Math.max(stats.peak, active.size);
		kinds[kind] = (kinds[kind] ?? 0) + 1;
		return true;
	};
	const rack = {
		prepare, play, stop,
		updateSpatial(camera, time) {
			const spatial = {};
			for (const voice of active) {
				if (!voice.position) continue;
				if (time !== undefined) voice.position.update?.(time);
				battleSpatial(voice.position.x, voice.position.z, camera, spatial, voice.position.y ?? 0.4);
				voice.targetGain = spatial.gain;
				voice.spatialGain.gain.setTargetAtTime(voice.targetGain, context.currentTime, BATTLE_AUDIO.spatial.smoothing);
				voice.panner.pan.setTargetAtTime(spatial.pan, context.currentTime, BATTLE_AUDIO.spatial.smoothing);
			}
		},
		getStats: () => ({ ...stats, active: active.size, ready, counts: { ...counts }, kinds: { ...kinds },
			spatial: [...active].filter(v => v.position).map(v => ({ gain: v.spatialGain.gain.value, targetGain: v.targetGain, pan: v.panner.pan.value })) }),
		dispose() {
			if (disposed) return;
			disposed = true;
			stop();
			for (const node of [...Object.values(trackGains), compressor]) node?.disconnect();
			buffers.length = 0;
			effectRacks.delete(rack);
		},
	};
	effectRacks.add(rack);
	return rack;
}

/** Установка обработчиков один раз; AudioContext создаётся только после жеста пользователя. */
export function initAudio() {
	if (initialized) return;
	initialized = true;
	document.addEventListener('pointerdown', unlock, true);
	document.addEventListener('keydown', unlock, true);
	document.addEventListener('visibilitychange', () => {
		if (document.hidden) {
			music?.pause();
			for (const stop of voices) stop();
			for (const rack of effectRacks) rack.stop();
		} else if (context) unlock();
	});
}
