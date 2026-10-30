/**
 * Seeded-генератор случайных чисел (sfc32 с инициализацией через splitmix32).
 * Один и тот же seed всегда даёт одну и ту же последовательность.
 * Math.random() в симуляции не используется.
 */

import { t } from '../i18n/index.js';

/** Наибольший seed: uint32. */
export const MAX_SEED = 0xffffffff;

/**
 * @param {number} seed
 * @returns {string | null} Текст ошибки или null.
 */
export function seedError(seed) {
	if (!Number.isInteger(seed) || seed < 0 || seed > MAX_SEED) {
		return t('error.seed', { max: MAX_SEED });
	}
	return null;
}

/**
 * @typedef {object} Rng
 * @property {() => number} float Число в диапазоне [0, 1).
 * @property {(n: number) => number} int Целое в диапазоне [0, n).
 * @property {(min: number, max: number) => number} range Целое в диапазоне [min, max] включительно.
 */

/**
 * @param {number} seed Любое целое число.
 * @returns {Rng}
 */
export function createRng(seed) {
	let s = seed >>> 0;
	const splitmix = () => {
		s = (s + 0x9e3779b9) >>> 0;
		let z = s;
		z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
		z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
		return (z ^ (z >>> 16)) >>> 0;
	};

	let a = splitmix();
	let b = splitmix();
	let c = splitmix();
	let d = splitmix();

	const float = () => {
		const t = (((a + b) | 0) + d) | 0;
		d = (d + 1) | 0;
		a = b ^ (b >>> 9);
		b = (c + (c << 3)) | 0;
		c = (c << 21) | (c >>> 11);
		c = (c + t) | 0;
		return (t >>> 0) / 4294967296;
	};

	const int = (n) => Math.floor(float() * n);
	const range = (min, max) => min + int(max - min + 1);

	return { float, int, range };
}
