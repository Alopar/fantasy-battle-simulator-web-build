/**
 * Форматирование чисел для интерфейса.
 */

import { t } from '../i18n/index.js';

/**
 * @param {number} ms Длительность в миллисекундах.
 * @returns {string} Например «845 мс» или «1.24 с».
 */
export function formatDuration(ms) {
	if (ms < 1000) return t('duration.ms', { value: Math.round(ms) });
	return t('duration.s', { value: (ms / 1000).toFixed(2) });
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
