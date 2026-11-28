/**
 * Окно настроек: язык, seed боя, графика и звуковой микшер.
 */

import { bindFullscreen } from './fullscreen.js';
import { mountToolkit } from './toolkit/index.js';
import { bindLocale, getLocale, setLocale } from '../i18n/index.js';
import { AUDIO_CHANNELS, getAudioSettings, setAudioSetting, subscribeAudio } from '../audio/index.js';
import {
	getGraphicsSettings, getGraphicsPreset, setGraphicsPreset, setGraphicsSetting, subscribeGraphics,
	GRAPHICS_RANGES, GRAPHICS_STEP, GRAPHICS_TOGGLES, GRAPHICS_PRESET_IDS,
} from './graphicsSettings.js';
import { MAX_SEED, seedError } from '../core/rng.js';
import { getBattleSeed, setBattleSeed } from './battleSettings.js';

function graphicsSlider(key) {
	const [min, max] = GRAPHICS_RANGES[key];
	const hint = key === 'grassDistance' ? ' aria-describedby="settings-grass-distance-hint"'
		: key === 'landscapeDistance' ? ' aria-describedby="settings-landscape-distance-hint"' : '';
	return `<label class="settings-graphics-slider k-slider" data-k-id="slider" data-graphics="${key}">
		<span class="k-slider-caption" data-i18n="settings.${key}"></span>
		<span class="k-slider-rail" aria-hidden="true"></span><input class="k-slider-input" data-k-part="control" type="range" min="${min}" max="${max}" step="${GRAPHICS_STEP}"${hint} />
		<output class="k-readout" data-graphics-value="${key}"></output>
	</label>`;
}

function graphicsToggle(key) {
	return `<button type="button" class="k-checkbox settings-toggle" data-k-id="checkbox" role="checkbox" aria-checked="false" data-graphics="${key}"><span class="k-check" aria-hidden="true"></span><span class="k-checkbox-caption" data-i18n="settings.${key}"></span></button>`;
}

/**
 * @param {{onClose?: () => void}} [options]
 * @returns {{dispose: () => void}}
 */
export function openSettings(options = {}) {
	const { onClose } = options;
	const overlay = document.createElement('div');
	overlay.className = 'modal settings-modal k-toolkit';
	overlay.innerHTML = `
		<div class="modal-window settings-window" role="dialog" aria-modal="true" aria-labelledby="settings-title">
			<h2 id="settings-title" data-i18n="settings.title"></h2>
			<div class="settings-tabs" role="tablist" aria-labelledby="settings-title">
				${['general', 'audio', 'graphics'].map((section) => `<button type="button" class="k-btn" data-k-id="button" data-k-variant="none" role="tab" id="settings-tab-${section}" data-section="${section}" aria-controls="settings-panel-${section}" aria-selected="${section === 'general'}" tabindex="${section === 'general' ? 0 : -1}" data-i18n="settings.${section}"></button>`).join('')}
			</div>
			<div class="settings-content">
			<section class="settings-panel" id="settings-panel-general" role="tabpanel" aria-labelledby="settings-tab-general">
			<p class="settings-language" data-i18n="settings.language"></p>
			<div class="lang-options">
				<button type="button" class="k-btn" data-k-id="button" data-k-variant="none" data-locale="ru">Русский</button>
				<button type="button" class="k-btn" data-k-id="button" data-k-variant="none" data-locale="en">English</button>
			</div>

			<fieldset class="settings-generation">
				<legend data-i18n="settings.generation"></legend>
				<label class="settings-seed-label" for="settings-seed" data-i18n="settings.seed"></label>
				<div class="settings-seed-row">
					<input class="k-field-input" id="settings-seed" name="seed" type="number" min="0" max="${MAX_SEED}" step="1" aria-describedby="settings-seed-hint settings-seed-error" />
					<button type="button" class="k-btn" data-k-id="button" data-k-variant="none" data-action="random-seed" data-i18n="settings.random"></button>
				</div>
				<p id="settings-seed-hint" class="settings-seed-hint" data-i18n="settings.seedHint"></p>
				<p id="settings-seed-error" class="settings-seed-error" role="alert" hidden></p>
			</fieldset>
			</section>
			<section class="settings-panel" id="settings-panel-graphics" role="tabpanel" aria-labelledby="settings-tab-graphics" hidden>
			<fieldset class="settings-graphics settings-screen">
				<legend data-i18n="settings.screen"></legend>
			<button type="button" class="k-checkbox settings-toggle" data-k-id="checkbox" role="checkbox" aria-checked="false" data-action="fullscreen"><span class="k-check" aria-hidden="true"></span><span class="k-checkbox-caption" data-i18n="settings.fullscreen"></span></button>
			<p class="settings-fullscreen-error" data-fullscreen-error role="status" hidden></p>
			</fieldset>
			<fieldset class="settings-graphics">
				<legend data-i18n="settings.graphicsPreset"></legend>
				<div class="settings-presets">
					${GRAPHICS_PRESET_IDS.map(id => `<button type="button" class="k-btn" data-k-id="button" data-k-variant="none" data-graphics-preset="${id}" data-i18n="settings.preset.${id}"></button>`).join('')}
				</div>
			</fieldset>
			<fieldset class="settings-graphics">
				<legend data-i18n="settings.sceneGraphics"></legend>
				${graphicsSlider('renderScale')}
				${graphicsSlider('landscapeDistance')}
				<p id="settings-landscape-distance-hint" class="settings-graphics-hint" data-i18n="settings.landscapeDistanceHint"></p>
				${graphicsSlider('terrainDetail')}
				${graphicsToggle('bakedTerrain')}
				${graphicsSlider('treeDensity')}
				${graphicsToggle('showShadows')}
				${graphicsToggle('showLandscapeShadows')}
			</fieldset>
			<fieldset class="settings-graphics">
				<legend data-i18n="settings.grass"></legend>
				${graphicsToggle('showGrass')}
				${graphicsSlider('grassDistance')}
				<p id="settings-grass-distance-hint" class="settings-graphics-hint" data-i18n="settings.grassDistanceHint"></p>
				${graphicsSlider('grassDensity')}
			</fieldset>
			</section>
			<section class="settings-panel" id="settings-panel-audio" role="tabpanel" aria-labelledby="settings-tab-audio" hidden>
			<fieldset class="settings-audio">
				<legend data-i18n="settings.audio"></legend>
				<button type="button" class="k-checkbox settings-mute" data-k-id="checkbox" role="checkbox" aria-checked="false" data-audio="muted"><span class="k-check" aria-hidden="true"></span><span class="k-checkbox-caption" data-i18n="settings.muted"></span></button>
				${['master', ...AUDIO_CHANNELS].map((channel) => `
					<label class="settings-volume k-slider" data-k-id="slider">
						<span class="k-slider-caption" data-i18n="settings.${channel}"></span>
						<span class="k-slider-rail" aria-hidden="true"></span><input class="k-slider-input" data-k-part="control" type="range" min="0" max="100" step="1" data-audio="${channel}" />
						<output class="k-readout" data-volume="${channel}"></output>
					</label>`).join('')}
			</fieldset>
			</section>
			</div>
			<div class="modal-actions">
				<button type="button" class="k-btn" data-k-id="button" data-k-variant="border-016" data-action="close" data-i18n="settings.close"></button>
			</div>
		</div>`;
	(document.getElementById('app') ?? document.body).appendChild(overlay);
	const toolkit = mountToolkit(overlay);
	const fullscreen = bindFullscreen(overlay.querySelector('[data-action="fullscreen"]'), {
		checkbox: true, errorElement: overlay.querySelector('[data-fullscreen-error]'),
	});
	const tabs = [...overlay.querySelectorAll('[role="tab"]')];
	const selectSection = (section) => {
		for (const tab of tabs) {
			const selected = tab.dataset.section === section;
			tab.setAttribute('aria-selected', String(selected));
			tab.tabIndex = selected ? 0 : -1;
			overlay.querySelector(`#${tab.getAttribute('aria-controls')}`).hidden = !selected;
		}
		overlay.querySelector('.settings-content').scrollTop = 0;
	};
	const seedInput = overlay.querySelector('input[name="seed"]');
	const seedErrorEl = overlay.querySelector('#settings-seed-error');
	seedInput.value = String(getBattleSeed());
	const saveSeed = () => {
		const value = seedInput.value.trim() === '' ? NaN : Number(seedInput.value);
		const error = seedError(value);
		seedInput.setAttribute('aria-invalid', String(error !== null));
		seedErrorEl.textContent = error ?? '';
		seedErrorEl.hidden = error === null;
		if (error === null) setBattleSeed(value);
	};
	seedInput.addEventListener('input', saveSeed);

	const markCurrent = () => {
		saveSeed();
		fullscreen.refresh();
		const current = getLocale();
		overlay.querySelectorAll('[data-locale]').forEach((button) => {
			button.classList.toggle('active', button.dataset.locale === current);
			button.setAttribute('aria-pressed', String(button.dataset.locale === current));
		});
	};

	const unsubscribe = bindLocale(overlay, markCurrent);
	const paintAudio = () => {
		const audio = getAudioSettings();
		for (const input of overlay.querySelectorAll('[data-audio]')) {
			const key = input.dataset.audio;
			if (key === 'muted') toolkit.get(input).setValue(audio.muted);
			else {
				toolkit.get(input.closest('.k-slider')).setValue(Math.round(audio[key] * 100));
				overlay.querySelector(`[data-volume="${key}"]`).textContent = `${input.value}%`;
			}
		}
	};
	paintAudio();
	const unsubscribeAudio = subscribeAudio(paintAudio);
	const paintGraphics = () => {
		const graphics = getGraphicsSettings();
		for (const control of overlay.querySelectorAll('[data-graphics]')) {
			const key = control.dataset.graphics;
			toolkit.get(control).setValue(graphics[key]);
			const readout = control.querySelector('output');
			if (readout) readout.textContent = `${graphics[key]}${key === 'grassDistance' ? '' : '%'}`;
		}
		const preset = getGraphicsPreset();
		for (const button of overlay.querySelectorAll('[data-graphics-preset]')) {
			button.setAttribute('aria-pressed', String(button.dataset.graphicsPreset === preset));
		}
	};
	paintGraphics();
	const unsubscribeGraphics = subscribeGraphics(paintGraphics);
	const onChange = (event) => {
		const component = event.target;
		if (component.dataset.graphics) {
			const { graphics } = component.dataset;
			setGraphicsSetting(graphics, GRAPHICS_TOGGLES.includes(graphics) ? event.detail.value === 'checked' : Number(event.detail.value));
		} else if (component.matches('[data-audio="muted"]')) {
			setAudioSetting('muted', event.detail.value === 'checked');
		} else if (component.matches('.k-slider')) {
			setAudioSetting(component.querySelector('[data-audio]').dataset.audio, Number(event.detail.value) / 100);
		}
	};
	overlay.addEventListener('k-change', onChange);
	const previousFocus = document.activeElement;
	let closed = false;

	const close = () => {
		if (closed) return;
		closed = true;
		unsubscribe();
		unsubscribeAudio();
		unsubscribeGraphics();
		fullscreen.dispose();
		seedInput.removeEventListener('input', saveSeed);
		overlay.removeEventListener('k-change', onChange);
		toolkit.dispose();
		overlay.removeEventListener('click', onClick);
		overlay.removeEventListener('keydown', onKey);
		overlay.remove();
		if (previousFocus?.isConnected) previousFocus.focus();
		onClose?.();
	};

	/** @param {MouseEvent} event */
	const onClick = (event) => {
		const button = event.target.closest('button');
		if (button && !button.disabled) {
			if (button.dataset.section) {
				selectSection(button.dataset.section);
				return;
			}
			if (button.dataset.graphicsPreset) {
				setGraphicsPreset(button.dataset.graphicsPreset);
				return;
			}
			if (button.dataset.action === 'random-seed') {
				seedInput.value = String(crypto.getRandomValues(new Uint32Array(1))[0]);
				saveSeed();
				return;
			}
			const locale = button.dataset.locale;
			if (locale === 'ru' || locale === 'en') {
				setLocale(locale);
				return;
			}
			if (button.dataset.action === 'close') close();
		}
	};

	/** @param {KeyboardEvent} event */
	const onKey = (event) => {
		event.stopImmediatePropagation();
		if (event.target.matches('[role="tab"]') && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
			event.preventDefault();
			const index = tabs.indexOf(event.target);
			const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
				: (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
			selectSection(tabs[next].dataset.section);
			tabs[next].focus();
		}
		if (event.code === 'Escape') close();
		if (event.code === 'Tab') {
			const fields = [...overlay.querySelectorAll('button, input')].filter((field) => !field.disabled && field.tabIndex >= 0 && !field.closest('[hidden]'));
			const first = fields[0];
			const last = fields.at(-1);
			if (event.shiftKey && document.activeElement === first) {
				event.preventDefault();
				last.focus();
			} else if (!event.shiftKey && document.activeElement === last) {
				event.preventDefault();
				first.focus();
			}
		}
	};

	overlay.addEventListener('mousedown', event => {
		if (event.target === overlay) event.preventDefault();
	});
	overlay.addEventListener('click', onClick);
	overlay.addEventListener('keydown', onKey);
	overlay.querySelector('[data-action="close"]').focus();

	return { dispose: close };
}
