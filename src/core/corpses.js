/**
 * Трупы для отрисовки: где лежит каждый труп и с какого тика он виден. Строится один раз из BattleRecord.
 *
 * Сам бой трупы не меняют: события смерти уже есть в записи (см. battle.js), здесь только позиция в клетке.
 * Позиция — хеш номера трупа, поэтому перемотка и откат дают тот же кадр.
 *
 * Чистая логика: без DOM и без three.js.
 */

import { CORPSE_STRIDE } from './battle.js';
import { hashUnit } from './hash.js';
import { CORPSE_MARGIN, DEATH_TICKS } from '../data/corpses.js';
import { footprintOf, UNIT_TYPE_LIST } from '../data/units.js';

/**
 * @typedef {object} Corpses
 * @property {number} count Всего трупов за бой.
 * @property {Int32Array} visibleBy visibleBy[k] — сколько трупов видно на целом тике k. Юнит, погибший на тике j,
 *   уже мёртв во время перехода, а неподвижный труп виден с тика j + DEATH_TICKS.
 * @property {Uint8Array} types Индекс типа каждого трупа в UNIT_TYPE_LIST.
 * @property {Float32Array} x Координата x каждого трупа, в клетках.
 * @property {Float32Array} z Координата z каждого трупа, в клетках.
 * @property {Uint8Array} flip 0 — спрайт как нарисован, 1 — отражён по горизонтали, голова в другую сторону.
 */

/**
 * @param {import('./battle.js').BattleRecord} record
 * @returns {Corpses}
 */
export function buildCorpses(record) {
	const { corpses: data, unitTypes, width, tickCount } = record;
	const count = data.length / CORPSE_STRIDE;

	const visibleBy = new Int32Array(tickCount + 1);
	for (let p = 0; p < count; p++) {
		const visibleTick = data[p * CORPSE_STRIDE + 2] + DEATH_TICKS;
		if (visibleTick <= tickCount) visibleBy[visibleTick]++;
	}
	for (let k = 1; k <= tickCount; k++) visibleBy[k] += visibleBy[k - 1];

	const types = new Uint8Array(count);
	const x = new Float32Array(count);
	const z = new Float32Array(count);
	const flip = new Uint8Array(count);
	for (let p = 0; p < count; p++) {
		const at = p * CORPSE_STRIDE;
		const cell = data[at + 1];
		types[p] = unitTypes[data[at]];
		// Труп гиганта или титана лежит по всему квадрату от якоря, поэтому разброс берётся по его стороне.
		const size = footprintOf(UNIT_TYPE_LIST[types[p]]);
		const span = size - 2 * CORPSE_MARGIN;
		x[p] = (cell % width) + CORPSE_MARGIN + hashUnit(p, 0x4c1d) * span;
		z[p] = Math.floor(cell / width) + CORPSE_MARGIN + hashUnit(p, 0x5e27) * span;
		flip[p] = hashUnit(p, 0x6f41) < 0.5 ? 0 : 1;
	}

	return { count, visibleBy, types, x, z, flip };
}
