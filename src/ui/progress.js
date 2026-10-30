/**
 * Окно расчёта боя: полоса прогресса, живые юниты и итог.
 * Кнопка «Продолжить» становится доступна, когда бой рассчитан.
 */

import { TICKS_PER_TURN } from '../core/battle.js';
import { bindLocale, t } from '../i18n/index.js';
import { mountToolkit } from './toolkit/index.js';

/**
 * @typedef {object} ProgressWindowOptions
 * @property {() => string} summary Строка с параметрами боя на текущем языке.
 * @property {{name: string, width: number, height: number, seed: number, initial: [number, number]}} [details] Параметры выбранного боя.
 * @property {() => void} onCancel
 * @property {() => void} onContinue
 */

/**
 * @typedef {object} ProgressWindow
 * @property {(state: {progress: number, tick: number, alive: [number, number]}) => void} setProgress
 * @property {(text: string | (() => string)) => void} showResult
 * @property {() => void} dispose
 */

/**
 * @param {ProgressWindowOptions} options
 * @returns {ProgressWindow}
 */
export function createProgressWindow(options) {
	const { summary, details, onCancel, onContinue } = options;

	const overlay = document.createElement('div');
	overlay.className = 'modal calc-modal k-toolkit';
	overlay.innerHTML = `
		<div class="modal-window calc-window" role="dialog" aria-modal="true" aria-labelledby="calc-title" aria-describedby="calc-summary">
			<header class="calc-header"><span class="calc-sigil" aria-hidden="true">◇</span><h2 id="calc-title" data-i18n="progress.title"></h2>
				<div id="calc-summary" class="calc-summary">
					<p class="calc-summary-text"></p>
					<div class="calc-briefing" hidden>
						<span class="calc-preset-label" data-i18n="progress.preset"></span><p class="calc-preset-name"></p>
						<dl class="calc-meta">
							<div><dt data-i18n="progress.field"></dt><dd data-detail="field"></dd></div>
							<div><dt data-i18n="settings.seed"></dt><dd data-detail="seed"></dd></div>
							<div class="calc-meta-left"><dt data-i18n="side.0"></dt><dd data-detail="left"></dd></div>
							<div class="calc-meta-right"><dt data-i18n="side.1"></dt><dd data-detail="right"></dd></div>
						</dl>
					</div>
				</div>
			</header>
			<div class="calc-progress-section" aria-busy="true">
				<div class="calc-progress-heading"><span class="calc-phase"></span><span class="calc-percent" aria-hidden="true">0%</span></div>
				<div class="k-progress" data-k-id="progress" aria-labelledby="calc-title"><div class="k-progress-track" data-k-part="track"></div><div class="k-progress-fill" data-k-part="fill"></div></div>
				<div class="calc-turn-row"><span data-i18n="progress.alive"></span><p class="calc-status" role="status"></p></div>
			</div>
			<div class="calc-armies">
				<div class="calc-army calc-army-left"><span data-i18n="side.0"></span><strong data-alive="0">—</strong></div><span class="calc-versus" aria-hidden="true">◆</span><div class="calc-army calc-army-right"><span data-i18n="side.1"></span><strong data-alive="1">—</strong></div>
			</div>
			<p class="calc-result" role="status" hidden></p>
			<div class="modal-actions">
				<button type="button" class="k-btn" data-k-id="button" data-k-variant="none" data-action="cancel" data-i18n="progress.cancel"></button>
				<button type="button" class="k-btn" data-k-id="button" data-k-variant="border-016" data-action="continue" data-i18n="progress.continue" disabled></button>
			</div>
		</div>`;
	(document.getElementById('app') ?? document.body).appendChild(overlay);

	const summaryEl = overlay.querySelector('.calc-summary');
	const toolkit = mountToolkit(overlay);
	const gauge = toolkit.get(overlay.querySelector('.k-progress'));
	const phaseEl = overlay.querySelector('.calc-phase');
	const percentEl = overlay.querySelector('.calc-percent');
	const progressSection = overlay.querySelector('.calc-progress-section');
	const statusEl = overlay.querySelector('.calc-status');
	const resultEl = overlay.querySelector('.calc-result');
	const cancelButton = overlay.querySelector('[data-action="cancel"]');
	const continueButton = overlay.querySelector('[data-action="continue"]');

	/** @type {{progress: number, tick: number, alive: [number, number]} | null} */
	let lastProgress = null;
	/** @type {(() => string) | null} */
	let resultRender = null;
	let showingResult = false;
	let disposed = false;
	const previousFocus = document.activeElement;

	const paintSummary = () => {
		summaryEl.querySelector('.calc-summary-text').hidden = Boolean(details);
		summaryEl.querySelector('.calc-briefing').hidden = !details;
		if (!details) {
			summaryEl.querySelector('.calc-summary-text').textContent = summary();
			return;
		}
		summaryEl.querySelector('.calc-preset-name').textContent = details.name;
		for (const [key, value] of Object.entries({ field: `${details.width} × ${details.height}`, seed: details.seed, left: details.initial[0], right: details.initial[1] })) {
			summaryEl.querySelector(`[data-detail="${key}"]`).textContent = String(value);
		}
	};

	const paintProgress = () => {
		phaseEl.textContent = t(showingResult ? 'progress.done' : 'progress.running');
		if (!lastProgress) {
			statusEl.textContent = t('progress.pending');
			return;
		}
		const { progress, tick, alive } = lastProgress;
		const ratio = showingResult ? 1 : Math.max(0, Math.min(1, progress));
		gauge.setValue(ratio);
		percentEl.textContent = `${Math.floor(ratio * 100)}%`;
		statusEl.textContent = t('progress.turn', { turn: Math.ceil(tick / TICKS_PER_TURN) });
		for (let side = 0; side < 2; side++) overlay.querySelector(`[data-alive="${side}"]`).textContent = String(alive[side]);
	};

	const paintResult = () => {
		if (!showingResult || !resultRender) return;
		resultEl.textContent = resultRender();
	};

	const unsubscribe = bindLocale(overlay, () => {
		paintSummary();
		paintProgress();
		paintResult();
	});

	/** @param {MouseEvent} event */
	const onClick = (event) => {
		const button = event.target.closest('button');
		if (!button || button.disabled) return;
		if (button.dataset.action === 'cancel') onCancel();
		else if (button.dataset.action === 'continue') onContinue();
	};
	const onKey = (event) => {
		event.stopPropagation();
		if (event.code === 'Escape' && !showingResult) { event.preventDefault(); onCancel(); }
		if (event.code === 'Tab') {
			const buttons = [...overlay.querySelectorAll('button')].filter(button => !button.disabled && !button.hidden);
			if (buttons.length === 1) { event.preventDefault(); buttons[0].focus(); }
		}
	};
	overlay.addEventListener('click', onClick);
	overlay.addEventListener('keydown', onKey);
	cancelButton.focus();

	return {
		setProgress(state) {
			if (disposed || showingResult) return;
			lastProgress = state;
			paintProgress();
		},

		showResult(text) {
			if (disposed || showingResult) return;
			showingResult = true;
			resultRender = typeof text === 'function' ? text : () => text;
			gauge.setValue(1);
			percentEl.textContent = '100%';
			phaseEl.textContent = t('progress.done');
			progressSection.setAttribute('aria-busy', 'false');
			overlay.classList.add('is-complete');
			resultEl.hidden = false;
			cancelButton.hidden = true;
			continueButton.disabled = false;
			paintResult();
			continueButton.focus();
		},

		dispose() {
			if (disposed) return;
			disposed = true;
			unsubscribe();
			toolkit.dispose();
			overlay.removeEventListener('keydown', onKey);
			overlay.removeEventListener('click', onClick);
			overlay.remove();
			if (previousFocus?.isConnected) previousFocus.focus();
		},
	};
}
