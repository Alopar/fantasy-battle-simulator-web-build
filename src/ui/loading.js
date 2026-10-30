/**
 * Стартовый экран загрузки: полоса прогресса и подпись, какой спрайт загружается.
 * При ошибке полоса скрывается, а текст ошибки остаётся на экране.
 */

import { bindLocale, t } from '../i18n/index.js';
import { mountToolkit } from './toolkit/index.js';
import { createStarfield } from './starfield.js';

/**
 * @typedef {object} LoadingView
 * @property {(done: number, total: number, label: string) => void} setProgress
 * @property {(message: string) => void} showError Прячет полосу и показывает ошибку.
 * @property {() => void} dispose Убирает экран загрузки из контейнера.
 */

/**
 * @param {HTMLElement} container
 * @returns {LoadingView}
 */
export function createLoadingView(container) {
	container.innerHTML = `
		<div class="loading k-toolkit" aria-busy="true">
			<canvas class="loading-stars" aria-hidden="true"></canvas>
			<div class="loading-content">
				<div class="loading-sigil" aria-hidden="true">◇</div>
				<p class="loading-brand">Fantasy Battle Simulator</p>
				<div class="loading-progress-heading">
					<h2 id="loading-title" class="loading-title" data-i18n="loading.title"></h2>
					<span class="loading-percent" aria-hidden="true">0%</span>
				</div>
				<div class="k-progress" data-k-id="progress" aria-labelledby="loading-title">
					<div class="k-progress-track" data-k-part="track"></div>
					<div class="k-progress-fill" data-k-part="fill"></div>
				</div>
				<p id="loading-status" class="loading-status" role="status" aria-live="polite"></p>
			</div>
		</div>`;
	const root = container.querySelector('.loading');
	const toolkit = mountToolkit(root);
	const progress = toolkit.get(root.querySelector('.k-progress'));
	const stars = createStarfield(root.querySelector('.loading-stars'));
	const percentEl = root.querySelector('.loading-percent');
	const status = root.querySelector('#loading-status');
	/** После ошибки прогресс больше не выводится, иначе соседние загрузки затрут текст ошибки. */
	let failed = false;
	/** @type {{done: number, total: number, label: string} | null} */
	let last = null;

	const paint = () => {
		if (failed) return;
		if (!last) {
			status.textContent = t('loading.pending');
			return;
		}
		const ratio = last.total > 0 ? Math.max(0, Math.min(1, last.done / last.total)) : 0;
		progress.setValue(ratio);
		percentEl.textContent = `${Math.round(ratio * 100)}%`;
		status.textContent = t('loading.progress', last);
	};

	const unsubscribe = bindLocale(root, paint);

	return {
		setProgress(done, total, label) {
			if (failed) return;
			last = { done, total, label };
			paint();
		},

		showError(message) {
			failed = true;
			root.classList.add('is-error');
			root.setAttribute('aria-busy', 'false');
			status.setAttribute('role', 'alert');
			status.textContent = message;
		},

		dispose() {
			unsubscribe();
			toolkit.dispose();
			stars.dispose();
			root.remove();
		},
	};
}
