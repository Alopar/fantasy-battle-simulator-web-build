/**
 * Окно расчёта боя: полоса прогресса, живые юниты и итог.
 * Кнопка «Продолжить» становится доступна, когда бой рассчитан.
 */

import { TICKS_PER_TURN } from '../core/battle.js';

/**
 * @typedef {object} ProgressWindowOptions
 * @property {string} summary Строка с параметрами боя.
 * @property {[string, string]} sideNames Названия сторон.
 * @property {() => void} onCancel
 * @property {() => void} onContinue
 */

/**
 * @typedef {object} ProgressWindow
 * @property {(state: {progress: number, tick: number, alive: [number, number]}) => void} setProgress
 * @property {(text: string) => void} showResult
 * @property {() => void} dispose
 */

/**
 * @param {ProgressWindowOptions} options
 * @returns {ProgressWindow}
 */
export function createProgressWindow(options) {
	const { summary, sideNames, onCancel, onContinue } = options;

	const overlay = document.createElement('div');
	overlay.className = 'modal';
	overlay.innerHTML = `
		<div class="modal-window" role="dialog" aria-modal="true" aria-labelledby="calc-title">
			<h2 id="calc-title">Расчёт боя</h2>
			<p class="calc-summary">${summary}</p>
			<div class="progress-track"><div class="progress-fill"></div></div>
			<p class="calc-status"></p>
			<p class="calc-result" hidden></p>
			<div class="modal-actions">
				<button type="button" class="btn" data-action="cancel">Отмена</button>
				<button type="button" class="btn primary" data-action="continue" disabled>Продолжить</button>
			</div>
		</div>`;
	document.body.appendChild(overlay);

	const fill = overlay.querySelector('.progress-fill');
	const statusEl = overlay.querySelector('.calc-status');
	const resultEl = overlay.querySelector('.calc-result');
	const cancelButton = overlay.querySelector('[data-action="cancel"]');
	const continueButton = overlay.querySelector('[data-action="continue"]');

	/** @param {MouseEvent} event */
	const onClick = (event) => {
		const button = event.target.closest('button');
		if (!button || button.disabled) return;
		if (button.dataset.action === 'cancel') onCancel();
		else if (button.dataset.action === 'continue') onContinue();
	};
	overlay.addEventListener('click', onClick);

	return {
		setProgress({ progress, tick, alive }) {
			fill.style.width = `${(progress * 100).toFixed(1)}%`;
			const turn = Math.ceil(tick / TICKS_PER_TURN);
			statusEl.textContent =
				`Ход ${turn} · живых: ${sideNames[0]} ${alive[0]}, ${sideNames[1]} ${alive[1]} · ` +
				`${Math.floor(progress * 100)}%`;
		},

		showResult(text) {
			fill.style.width = '100%';
			statusEl.textContent = 'Бой рассчитан';
			resultEl.textContent = text;
			resultEl.hidden = false;
			cancelButton.hidden = true;
			continueButton.disabled = false;
			continueButton.focus();
		},

		dispose() {
			overlay.removeEventListener('click', onClick);
			overlay.remove();
		},
	};
}
