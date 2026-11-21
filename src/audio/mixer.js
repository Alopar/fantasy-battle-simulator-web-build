import { battleAudioBackend, getAudioSettings, subscribeAudio } from './index.js';
import { ENGINE_SOUND_SETS, BED_SOUND_SETS, AUDIO_ENGINE as C } from '../data/audio.js';
import { battleSpatial } from './spatial.js';

/** Physical voice ownership and all Web Audio nodes live here. */
export function createBattleMixer() {
  let backend, compressor, unregister, loading = false, disposed = false;
  const buffers = new Map(), active = new Set(), buses = {}, filters = {};
  const counts = { local: 0, accent: 0, bed: 0 };
  const stats = { started: 0, peak: 0, failedAssets: 0, failedAssetUrls: [], ready: false, rejected: {}, kinds: {} };
  const limits = { local: C.localVoices, accent: C.accentVoices, bed: C.bedVoices };
  const mutedLayers = new Set();
  const reject = reason => { stats.rejected[reason] = (stats.rejected[reason] ?? 0) + 1; return false; };
  const audible = () => { const s = getAudioSettings(); return !document.hidden && !s.muted && s.master > 0 && s.effects > 0; };
  const stop = () => { for (const voice of active) voice.stop(); };
  const unsubscribe = subscribeAudio(() => { if (!audible()) stop(); });
  const prepare = () => {
    if (disposed) return false;
    if (loading) return stats.ready;
    backend = battleAudioBackend();
    if (!backend) return false;
    const ctx = backend.context;
    compressor = ctx.createDynamicsCompressor();
    Object.assign(compressor.threshold, { value: -8 }); compressor.knee.value = 8;
    compressor.ratio.value = 8; compressor.attack.value = 0.003; compressor.release.value = 0.18;
    compressor.connect(backend.output);
    for (const layer of Object.keys(counts)) {
      const gain = ctx.createGain(), filter = ctx.createBiquadFilter();
      filter.type = 'lowpass'; filter.frequency.value = layer === 'bed' ? 2200 : layer === 'local' ? 11000 : 16000;
      gain.gain.value = mutedLayers.has(layer) ? 0 : C[`${layer}Gain`];
      gain.connect(filter); filter.connect(compressor); buses[layer] = gain; filters[layer] = filter;
    }
    unregister = backend.register({ stop }); loading = true;
    const jobs = [];
    for (const [kind, set] of [...Object.entries(ENGINE_SOUND_SETS), ...Object.entries(BED_SOUND_SETS).map(([kind, set]) => [`bed:${kind}`, set])]) {
      const list = []; buffers.set(kind, list);
      set.urls.forEach((url, i) => jobs.push({ list, url, i }));
    }
    // Bound simultaneous fetch/decode work. Local voices become ready before texture loading finishes.
    let cursor = 0;
    const loadNext = async () => {
      while (!disposed && cursor < jobs.length) {
        const { list, url, i } = jobs[cursor++];
        try { const buffer = await backend.load(url); if (!disposed) { list[i] = buffer; stats.ready = true; } }
        catch { stats.failedAssets++; if (stats.failedAssetUrls.length < 16) stats.failedAssetUrls.push(url); }
      }
    };
    for (let i = 0; i < 6; i++) loadNext();
    return false;
  };
  function play(layer, buffer, options = {}) {
    if (!prepare() || !audible()) return reject('inaudible');
    if (!buffer) return reject('missing');
    if (counts[layer] >= limits[layer]) return reject(`${layer}Limit`);
    const ctx = backend.context, source = ctx.createBufferSource(), envelope = ctx.createGain(), distance = ctx.createGain();
    const panner = ctx.createStereoPanner(), filter = ctx.createBiquadFilter();
    const start = Math.max(ctx.currentTime, options.when ?? ctx.currentTime);
    const rate = options.rate ?? 1, duration = Math.min(buffer.duration / rate, options.duration ?? buffer.duration);
    const attack = layer === 'bed' ? C.overlap : 0.004, release = layer === 'bed' ? C.overlap : 0.035;
    source.buffer = buffer; source.playbackRate.value = rate;
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(options.volume ?? 1, start + Math.min(attack, duration / 3));
    envelope.gain.setValueAtTime(options.volume ?? 1, start + Math.max(duration / 2, duration - release));
    envelope.gain.linearRampToValueAtTime(0, start + duration);
    distance.gain.value = options.distanceGain ?? 1; panner.pan.value = options.pan ?? 0;
    filter.type = 'lowpass'; filter.frequency.value = options.cutoff ?? 16000;
    source.connect(envelope); envelope.connect(distance); distance.connect(filter); filter.connect(panner); panner.connect(buses[layer]);
    let stopping = false;
    const voice = { layer, position: options.position, end: start + duration, distance, panner, filter,
      stop() {
        if (stopping) return;
        stopping = true;
        envelope.gain.cancelAndHoldAtTime(ctx.currentTime);
        envelope.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.015);
        source.stop(ctx.currentTime + 0.016);
      },
    };
    source.onended = () => {
      source.disconnect(); envelope.disconnect(); distance.disconnect(); filter.disconnect(); panner.disconnect();
      active.delete(voice); counts[layer]--;
    };
    active.add(voice); counts[layer]++; source.start(start); source.stop(start + duration);
    stats.started++; stats.peak = Math.max(stats.peak, active.size);
    if (options.kind) stats.kinds[options.kind] = (stats.kinds[options.kind] ?? 0) + 1;
    if (layer === 'accent') {
      const gain = buses.bed.gain, target = mutedLayers.has('bed') ? 0 : C.bedGain;
      gain.cancelAndHoldAtTime(start); gain.linearRampToValueAtTime(target * 0.5, start + 0.02);
      gain.setTargetAtTime(target, start + 0.15, 0.18);
    }
    return true;
  }
  return {
    prepare, play, stop, audible,
    canPlay: (layer, count = 1) => counts[layer] + count <= limits[layer],
    get now() { return backend?.context.currentTime ?? 0; },
    get sampleRate() { return backend?.context.sampleRate ?? 48000; },
    variants: (kind, bed = false) => (buffers.get(bed ? `bed:${kind}` : kind) ?? []).filter(Boolean),
    setLayerEnabled(layer, enabled) {
      if (!(layer in counts)) return;
      if (enabled) mutedLayers.delete(layer); else mutedLayers.add(layer);
      if (buses[layer]) { buses[layer].gain.cancelScheduledValues(backend.context.currentTime); buses[layer].gain.setTargetAtTime(enabled ? C[`${layer}Gain`] : 0, backend.context.currentTime, 0.02); }
    },
    updateSpatial(camera, time) {
      if (!backend) return;
      const s = {}, now = backend.context.currentTime;
      for (const voice of active) {
        if (!voice.position) continue;
        const p = voice.position;
        if (p.until !== undefined && time >= p.until) { voice.stop(); continue; }
        const f = p.fromX === undefined ? 1 : Math.max(0, Math.min(1, time - p.tick));
        battleSpatial(p.fromX === undefined ? p.x : p.fromX + (p.x - p.fromX) * f,
          p.fromZ === undefined ? p.z : p.fromZ + (p.z - p.fromZ) * f, camera, s);
        voice.distance.gain.setTargetAtTime(s.gain, now, 0.06);
        voice.panner.pan.setTargetAtTime(s.pan, now, 0.06);
        voice.filter.frequency.setTargetAtTime(Math.max(1200, 16000 / (1 + s.distance / 35)), now, 0.1);
      }
    },
    getStats: () => ({ ...stats, rejected: { ...stats.rejected }, kinds: { ...stats.kinds }, active: active.size, counts: { ...counts },
      levels: Object.fromEntries(Object.entries(buses).map(([k, v]) => [k, v.gain.value])),
      spatial: [...active].filter(v => v.position).map(v => ({ gain: v.distance.gain.value, pan: v.panner.pan.value })) }),
    dispose() { disposed = true; stop(); unsubscribe(); unregister?.(); buffers.clear();
      // Allow the 15 ms stop ramp to reach the bus before disconnecting it.
      setTimeout(() => { for (const node of [...Object.values(buses), ...Object.values(filters), compressor]) node?.disconnect(); }, 30);
    },
  };
}
