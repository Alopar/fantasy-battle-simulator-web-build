/**
 * Расстановка деревьев перед боем. Чистая логика, без DOM и без three.js.
 *
 * Деревья ставятся после бойцов: им достаётся только свободный объём клеток, бойцы не сдвигаются.
 * Каждая клетка получает не больше одного дерева. Клетка выбирается с шансом density / 100.
 * Если клетка пуста и выпал большой шанс (TREE_LARGE_SHARE), там стоит большое дерево, занимающее всю клетку.
 * Иначе дерево малое и занимает случайный свободный слот клетки: это и есть случайная точка размещения.
 *
 * Расстановка идёт своим seeded-генератором (от seed боя), поэтому один и тот же seed даёт одни и те же деревья.
 * Если плотность 0, генератор не трогается и бой совпадает с боем без деревьев.
 */

import { createRng } from './rng.js';
import { FULL_SLOT } from './grid.js';
import { TREE_DENSITY_MAX, TREE_LARGE_SHARE, TREE_LARGE_TYPE, TREE_SMALL_TYPE } from '../data/trees.js';

/** Смещение seed, чтобы расстановка деревьев шла отдельным потоком, а не из генератора боя. */
const TREE_SEED_OFFSET = 0x7ee5;

/**
 * @typedef {object} PlannedTree
 * @property {number} cell Клетка дерева.
 * @property {string} type Id типа: малое или большое дерево.
 * @property {number} slot Слот 0..2 для малого дерева, FULL_SLOT для большого.
 */

/**
 * Генератор деревьев для боя. Отдельный поток от генератора боя: плотность не влияет на исход,
 * кроме самих деревьев.
 * @param {number} seed Seed боя.
 * @returns {import('./rng.js').Rng}
 */
export function createTreeRng(seed) {
	return createRng((seed + TREE_SEED_OFFSET) >>> 0);
}

/**
 * Выбирает клетки под деревья. Сетка только читается: бойцы уже стоят на своих местах.
 * @param {import('./grid.js').Grid} grid Поле с уже поставленными бойцами.
 * @param {number} density Процент клеток с деревом, 0..TREE_DENSITY_MAX.
 * @param {import('./rng.js').Rng} rng Генератор деревьев, см. createTreeRng.
 * @returns {PlannedTree[]} Деревья в порядке клеток.
 */
export function planTrees(grid, density, rng) {
	/** @type {PlannedTree[]} */
	const trees = [];
	if (density <= 0) return trees;
	const chance = Math.min(density, TREE_DENSITY_MAX) / 100;

	for (let cell = 0; cell < grid.cellCount; cell++) {
		if (rng.float() >= chance) continue;

		if (grid.used[cell] === 0 && rng.float() < TREE_LARGE_SHARE) {
			trees.push({ cell, type: TREE_LARGE_TYPE, slot: FULL_SLOT });
			continue;
		}
		const free = grid.freeSlots(cell);
		if (free.length === 0) continue;
		const slot = free[rng.int(free.length)];
		trees.push({ cell, type: TREE_SMALL_TYPE, slot });
	}
	return trees;
}
