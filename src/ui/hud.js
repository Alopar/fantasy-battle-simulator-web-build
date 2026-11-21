import {escapeHtml} from './format.js';
/**
 * HUD поверх диорамы: FPS, управление и таймлайн.
 * Читает состояние из BattlePlayer, сам бой не считает.
 */

import { TICKS_PER_TURN } from '../core/battle.js';
import { SPEEDS } from '../core/playback.js';
import { battlefieldEffectsAt } from '../core/battlefield-effects.js';
import { battlefieldEffectById } from '../data/battlefield-effects.js';
import { PLAN_ACTIONS } from '../core/battle-plan.js';
import { bindLocale, getLocale, t } from '../i18n/index.js';
import { mountToolkit } from './toolkit/index.js';
import { openSettings } from './settings.js';

/** Как часто обновляется FPS, мс. Частое обновление дёргает цифру. */
const FPS_INTERVAL_MS = 500;
const PLAN_NOTICE_DURATION_TICKS = 2 * TICKS_PER_TURN;
const PLAN_NOTICE_FADE_TICKS = TICKS_PER_TURN / 3;

/**
 * @typedef {object} HudOptions
 * @property {import('../core/playback.js').BattlePlayer} player
 * @property {import('../core/battle.js').BattleRecord} record
 * @property {string} hash Хеш записи боя.
 * @property {string | (() => string)} [note] Дополнительная строка (например, результат замера).
 * @property {number} [calcMs] Время расчёта боя в миллисекундах.
 * @property {() => void} [onExit] Вернуться на главный экран. Без него кнопки нет.
 * @property {() => boolean} [onToggleGrid] Переключить сетку поля.
 * @property {() => boolean} [onToggleSquads] Переключить отображение отрядов.
 * @property {boolean} [gridVisible] Начальное состояние сетки.
 * @property {() => void} [onResetView] Вернуть камеру к исходному виду. Без него кнопки нет.
 */

/**
 * @param {HTMLElement} container
 * @param {HudOptions} options
 * @returns {{update: (frame: import('../core/playback.js').Frame) => void, dispose: () => void}}
 */
export function createHud(container, options) {
	const { player, record, onExit, onResetView, onToggleGrid, onToggleSquads } = options;

	const root = document.createElement('div');
	root.className = 'hud k-toolkit';
	const icon = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${path}" /></svg>`;
	root.innerHTML = `
		<div class="hud-battle-notices">
			<div class="hud-world-effect" role="group" hidden></div>
			<div class="hud-plan-activations" role="status" aria-atomic="false"></div>
		</div>
		<header class="hud-topbar">
			<nav class="hud-nav">
				${onExit ? `<button type="button" class="k-btn hud-button" data-k-id="button" data-k-variant="none" data-action="menu" data-i18n-title="hud.menuTitle">${icon('M14 6l-6 6 6 6')}<span data-i18n="hud.menu"></span></button>` : ''}
				<button type="button" class="k-btn hud-button" data-k-id="button" data-k-variant="none" data-action="settings">${icon('M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2')}<span data-i18n="start.settings"></span></button>
				<div class="hud-stats"><span data-i18n="hud.fps"></span><span class="hud-num hud-fps">--</span></div>
			</nav>

		</header>
		${onResetView || onToggleGrid || onToggleSquads ? `<aside class="hud-camera hud-glass" aria-label="${t('hud.battlefield')}">
			<span class="hud-caption" data-i18n="hud.battlefield"></span>
			${onResetView ? `<button type="button" class="k-btn hud-button" data-k-id="button" data-k-variant="none" data-action="reset-view" data-i18n-title="hud.viewTitle">${icon('M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5M8 12h8m-4-4v8')}<span data-i18n="hud.view"></span></button>` : ''}
			${onToggleGrid ? `<button type="button" class="k-btn hud-button" data-k-id="button" data-k-variant="none" data-action="grid" aria-pressed="false" data-i18n-title="hud.gridTitle">${icon('M4 4h16v16H4zM4 12h16M12 4v16')}<span data-i18n="hud.grid"></span></button>` : ''}
			${onToggleSquads ? `<button type="button" class="k-btn hud-button active" data-k-id="button" data-k-variant="none" data-action="squads" aria-pressed="true" data-i18n-title="hud.squadsTitle">${icon('M5 4h4v4H5zM15 4h4v4h-4zM5 15h4v4H5zM15 15h4v4h-4zM9 6h6M7 8v7m10-7v7M9 17h6')}<span data-i18n="hud.squads"></span></button>` : ''}
		</aside>` : ''}
		<div class="hud-transport hud-glass" role="group" aria-label="${t('hud.playback')}">
			<button type="button" class="k-btn hud-toggle" data-k-id="button" data-k-variant="none" data-action="toggle-play" aria-pressed="false"><span class="hud-play-icon">${icon('M9 5l11 7-11 7z')}</span><span class="hud-pause-icon">${icon('M8 5v14M16 5v14')}</span></button>
			<div class="hud-speed"><div class="hud-speed-options" role="group" aria-label="${t('hud.speed')}">${SPEEDS.map((speed, i) => `<button type="button" class="k-btn" data-k-id="button" data-k-variant="none" data-speed="${i}" aria-pressed="false">${speed}×</button>`).join('')}</div></div>
			<div class="hud-restart"><button type="button" class="k-btn hud-button" data-k-id="button" data-k-variant="none" data-action="restart" data-i18n-title="hud.restart">${icon('M4 10a8 8 0 1 1 0 5M4 4v6h6')}</button></div>
		</div>
		<section class="hud-dock hud-glass" aria-label="${t('hud.seek')}">
			<div class="hud-timeline-heading"><span class="hud-caption hud-playback-state"></span><span class="hud-tick"></span></div>
			<label class="hud-timeline k-slider" data-k-id="slider">
				<span class="k-slider-rail" aria-hidden="true"></span>
				<input class="k-slider-input" data-k-part="control" type="range" min="0" max="${record.tickCount / TICKS_PER_TURN}" step="0.001" value="0" aria-label="${t('hud.seek')}" />
			</label>


		</section>`;
	// Replay commands must not take keyboard ownership away from the camera.
	for (const command of root.querySelectorAll('button, summary')) command.tabIndex = -1;
	container.appendChild(root);
	const gridButton = root.querySelector('[data-action="grid"]');
	if (gridButton) {
		gridButton.setAttribute('aria-pressed', String(options.gridVisible === true));
		gridButton.classList.toggle('active', options.gridVisible === true);
	}
	const toolkit = mountToolkit(root);
	const timeline = root.querySelector('.hud-timeline');
	const timelineControl = toolkit.get(timeline);
	const toggle = root.querySelector('[data-action="toggle-play"]');
	const playbackState = root.querySelector('.hud-playback-state');
	let lastPlaybackKey = '';

	const worldEffect = root.querySelector('.hud-world-effect');
	const planActivations = root.querySelector('.hud-plan-activations');
	const activations = record.battlePlanActivations ?? [];
	const esc = value => escapeHtml(String(value));
	const pictogram = spec => new URL(`../../${spec.icon ?? 'assets/ui/pictogram-placeholder.svg'}`, import.meta.url).href;
	let lastPlanKey = '';
	const paintPlanActivations = () => {
		if (!activations.length) return;
		const time = player.time, locale = getLocale();
		const active = time >= record.tickCount ? [] : activations.filter(({tick}) => tick <= time && time < tick + PLAN_NOTICE_DURATION_TICKS);
		if (active.length) {
			// Notices from the same turn fade together as replay time advances.
			const remaining = Math.min(record.tickCount, active[0].tick + PLAN_NOTICE_DURATION_TICKS) - time;
			planActivations.style.opacity = String(Math.min(1, remaining / PLAN_NOTICE_FADE_TICKS));
		}
		const key = active.length ? `${locale}|${active.map(({tick, side}) => `${tick}:${side}`).join('|')}` : '';
		if (key === lastPlanKey) return;
		lastPlanKey = key;
		planActivations.innerHTML = active.map(({side, kind, id}) => {
			const action = PLAN_ACTIONS[kind].get(id);
			const announcement = t(`hud.plan.${kind}`, {side:t(`side.${side}`)});
			const summary = action.summary?.[locale];
			return `<article class="k-panel hud-plan-card" data-k-variant="border-022" data-plan-side="${side}" data-plan-kind="${kind}">
				<span class="hud-plan-icon"><img src="${esc(pictogram(action))}" alt="" draggable="false"></span>
				<div class="hud-plan-copy">
					<span class="hud-plan-byline">${esc(announcement)}</span>
					<strong class="hud-plan-title">${esc(action.name[locale])}</strong>
					${summary ? `<span class="hud-plan-summary">${esc(summary)}</span>` : ''}
				</div>
			</article>`;
		}).join('');
	};
	const effectDialog = document.createElement('dialog');
	effectDialog.className = 'unit-info-dialog hud-effect-dialog';
	root.appendChild(effectDialog);
	let selectedEffect = null, releaseEffectPause = null;
	const closeEffect = () => { if (effectDialog.open) effectDialog.close(); };
	const onEffectClosed = () => {
		selectedEffect = null;
		releaseEffectPause?.(); releaseEffectPause = null;
		if (root.contains(document.activeElement)) document.activeElement.blur();
	};
	const paintEffectDialog = () => {
		if (selectedEffect === null) return;
		const active = battlefieldEffectsAt(record, player.time).find(effect => effect.effectIndex === selectedEffect);
		if (!active) { closeEffect(); return; }
		const spec = battlefieldEffectById(record.battlefieldEffectIds[active.effectIndex]);
		effectDialog.innerHTML = `<button type="button" class="k-stepper-button hud-effect-close" tabindex="-1" aria-label="${esc(t('settings.close'))}">×</button><header class="unit-info-header"><p class="unit-info-kind">${esc(t('hud.fieldEffect'))}</p></header><div class="unit-info-content"><div class="unit-info-art"><img class="unit-info-icon" src="${esc(pictogram(spec))}" alt="" draggable="false"></div><div class="unit-info-copy"><h3 class="unit-info-title">${esc(spec.name[getLocale()])}</h3><p class="unit-info-text">${esc(spec.description[getLocale()])}</p>${active.remaining > 0 ? `<p class="unit-info-text">${esc(t('unitDetails.effectTurns', {turns:active.remaining}))}</p>` : ''}</div></div>`;
		effectDialog.setAttribute('aria-label', spec.name[getLocale()]);
	};
	const onEffectDialogClick = event => {
		if (event.target.closest('.hud-effect-close')) closeEffect();
		else if (event.target === effectDialog) {
			const rect = effectDialog.getBoundingClientRect();
			if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeEffect();
		}
	};
	const onEffectDialogKey = event => event.stopPropagation();
	effectDialog.addEventListener('close', onEffectClosed);
	effectDialog.addEventListener('click', onEffectDialogClick);
	effectDialog.addEventListener('keydown', onEffectDialogKey);
	let lastEffectKey = '';
	const paintWorldEffect = () => {
		const active = battlefieldEffectsAt(record, player.time);
		const key = `${JSON.stringify(active)}|${getLocale()}`;
		if (key === lastEffectKey) return;
		lastEffectKey = key;
		worldEffect.hidden = !active.length;
		worldEffect.setAttribute('aria-label', t('hud.fieldEffects'));
		worldEffect.innerHTML = active.map(effect => {
			const spec = battlefieldEffectById(record.battlefieldEffectIds[effect.effectIndex]);
			return `<button type="button" class="hud-effect-icon" tabindex="-1" data-field-effect="${effect.effectIndex}" data-tooltip="${esc(spec.name[getLocale()])}" aria-label="${esc(spec.name[getLocale()])}" aria-haspopup="dialog"><img src="${esc(pictogram(spec))}" alt="" draggable="false"></button>`;
		}).join('');
		paintEffectDialog();
	};
	const fpsEl = root.querySelector('.hud-fps');
	const slider = root.querySelector('input[type="range"]');
	const tickEl = root.querySelector('.hud-tick');
	const speedButtons = [...root.querySelectorAll('[data-speed]')];


	const paintPlayback = () => {
		const finished = player.time >= record.tickCount;
		toggle.setAttribute('aria-pressed', String(player.playbackRequested));
		toggle.dataset.playing = String(player.playbackRequested);
		toggle.setAttribute('aria-label', t(player.playbackRequested ? 'hud.pauseLabel' : finished ? 'hud.replay' : 'hud.playLabel'));
		toggle.dataset.tooltip = t(player.playbackRequested ? 'hud.pause' : 'hud.play');
		playbackState.textContent = t(finished ? 'hud.finished' : player.playing ? 'hud.playing' : 'hud.paused');
		speedButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === player.speedIndex)));
	};
	const paintCopy = () => {
		root.querySelector('.hud-camera')?.setAttribute('aria-label', t('hud.battlefield'));
		root.querySelector('.hud-transport').setAttribute('aria-label', t('hud.playback'));
		root.querySelector('.hud-dock').setAttribute('aria-label', t('hud.seek'));
		root.querySelector('.hud-speed-options').setAttribute('aria-label', t('hud.speed'));
		slider.setAttribute('aria-label', t('hud.seek'));
		root.querySelector('[data-action="restart"]').setAttribute('aria-label', t('hud.restart'));
		paintPlayback();
		paintWorldEffect();
		paintPlanActivations();
		lastPlaybackKey = '';

	};

	const unsubscribe = bindLocale(root, paintCopy);

	let sliderDragging = false;
	let settings = null;
	let frames = 0;
	let fpsSince = performance.now();

	const onClick = (event) => {
		const button = event.target.closest('button');
		if (!button || button.disabled) return;
		if (button.dataset.fieldEffect !== undefined) {
			selectedEffect = Number(button.dataset.fieldEffect);
			button.blur();
			releaseEffectPause ??= player.acquirePause();
			paintEffectDialog();
			effectDialog.showModal();
			return;
		}
		button.blur();
		if (button.dataset.action === 'settings' && !settings) {
			const releasePause = player.acquirePause();
			settings = openSettings({ onClose: () => { releasePause(); settings = null; } });
		}
		if (button.dataset.action === 'toggle-play') player.togglePlay();
		else if (button.dataset.action === 'restart') player.restart();
		else if (button.dataset.action === 'reset-view') onResetView?.();
		else if (button.dataset.action === 'grid') {
			const visible = onToggleGrid?.() ?? false;
			button.setAttribute('aria-pressed', String(visible));
			button.classList.toggle('active', visible);
		} else if (button.dataset.action === 'squads') {
			const visible = onToggleSquads?.() ?? false;
			button.setAttribute('aria-pressed', String(visible));
			button.classList.toggle('active', visible);
		} else if (button.dataset.action === 'menu') onExit?.();
		else if (button.dataset.speed !== undefined) player.setSpeed(Number(button.dataset.speed));
	};

	const onSliderInput = () => {
		player.seek(Number(slider.value) * TICKS_PER_TURN);
	};
	const onSliderDown = () => {
		sliderDragging = true;
	};
	const onSliderUp = () => {
		if (sliderDragging) slider.blur();
		sliderDragging = false;
	};
	const onKey = (event) => {
		if (effectDialog.open || settings || event.target.closest?.('button, input, summary, [contenteditable]')) return;
		if (event.code === 'Space') {
			event.preventDefault();
			player.togglePlay();
		}
	};

	const keepCameraFocus = (event) => {
		if (!event.target.closest('button, summary')) return;
		event.preventDefault();
		if (root.contains(document.activeElement)) document.activeElement.blur();
	};
	const containKeys = (event) => event.stopPropagation();
	root.addEventListener('mousedown', keepCameraFocus);
	root.addEventListener('keydown', containKeys);
	root.addEventListener('click', onClick);
	slider.addEventListener('input', onSliderInput);
	slider.addEventListener('pointerdown', onSliderDown);
	window.addEventListener('pointerup', onSliderUp);
	window.addEventListener('pointercancel', onSliderUp);
	window.addEventListener('blur', onSliderUp);
	window.addEventListener('keydown', onKey);

	/**
	 * @param {import('../core/playback.js').Frame} frame
	 */
	const update = (frame) => {
		paintWorldEffect();
		paintPlanActivations();
		frames++;
		const now = performance.now();
		if (now - fpsSince >= FPS_INTERVAL_MS) {
			fpsEl.textContent = String(Math.round((frames * 1000) / (now - fpsSince)));
			frames = 0;
			fpsSince = now;
		}

		if (!sliderDragging) {
			timelineControl.setValue(player.time / TICKS_PER_TURN);
		}
		const turns = Math.ceil(record.tickCount / TICKS_PER_TURN);
		const turn =
			record.tickCount === 0
				? 0
				: frame.tick >= record.tickCount
					? turns
					: Math.floor(frame.tick / TICKS_PER_TURN) + 1;
		tickEl.textContent = t('hud.turn', { turn, turns });

		const playbackKey = `${player.playbackRequested}|${player.playing}|${player.speedIndex}|${player.time >= record.tickCount}`;
		if (playbackKey !== lastPlaybackKey) {
			lastPlaybackKey = playbackKey;
			paintPlayback();
		}
	};

	const dispose = () => {
		closeEffect();
		onEffectClosed();
		effectDialog.removeEventListener('close', onEffectClosed);
		effectDialog.removeEventListener('click', onEffectDialogClick);
		effectDialog.removeEventListener('keydown', onEffectDialogKey);
		settings?.dispose();
		unsubscribe();
		toolkit.dispose();
		root.removeEventListener('mousedown', keepCameraFocus);
		root.removeEventListener('keydown', containKeys);
		root.removeEventListener('click', onClick);
		slider.removeEventListener('input', onSliderInput);
		slider.removeEventListener('pointerdown', onSliderDown);
		window.removeEventListener('pointerup', onSliderUp);
		window.removeEventListener('pointercancel', onSliderUp);
		window.removeEventListener('blur', onSliderUp);
		window.removeEventListener('keydown', onKey);
		root.remove();
	};

	return { update, dispose };
}
