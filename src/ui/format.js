/**
 * Форматирование чисел для интерфейса.
 */

/**
 * @param {number} ms Длительность в миллисекундах.
 * @returns {string} Например «845 мс» или «1.24 с».
 */
export function formatDuration(ms) {
	if (ms < 1000) return `${Math.round(ms)} мс`;
	return `${(ms / 1000).toFixed(2)} с`;
}

/**
 * Экранирует текст для вставки в innerHTML (названия пресетов пишет пользователь).
 * @param {string} text
 * @returns {string}
 */
export function escapeHtml(text) {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}
