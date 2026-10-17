/**
 * Стартовый экран загрузки: полоса прогресса и подпись, какой спрайт загружается.
 * При ошибке полоса скрывается, а текст ошибки остаётся на экране.
 */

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
		<div class="loading" role="status" aria-live="polite">
			<h2 class="loading-title">Загрузка спрайтов</h2>
			<div class="progress-track"><div class="progress-fill"></div></div>
			<p id="loading-status" class="loading-status">Загрузка…</p>
		</div>`;
	const root = container.querySelector('.loading');
	const fill = container.querySelector('.progress-fill');
	const status = container.querySelector('#loading-status');
	/** После ошибки прогресс больше не выводится, иначе соседние загрузки затрут текст ошибки. */
	let failed = false;

	return {
		setProgress(done, total, label) {
			if (failed) return;
			const percent = total > 0 ? (done / total) * 100 : 0;
			fill.style.width = `${percent.toFixed(1)}%`;
			status.textContent = `${label} · ${done} из ${total}`;
		},

		showError(message) {
			failed = true;
			root.classList.add('is-error');
			status.textContent = message;
		},

		dispose() {
			container.innerHTML = '';
		},
	};
}
