import { presentationTimeline } from './presentation-time.js';
/**
 * Грязь и кровь по клеткам поля. На каждую клетку четыре байта — четыре счётчика, которые копятся за бой:
 *   канал 0 — шаги юнитов (грязь);
 *   канал 1 — промахи стрел в клетке падения (грязь);
 *   канал 2 — удары и смерти живых, тело flesh (кровь);
 *   канал 3 — удары и смерти скелетов, тело bone (земля).
 * Значения целые, от 0 до 255, и никогда не уменьшаются, кроме перемотки назад.
 *
 * Удар — это событие DAMAGE с остатком здоровья больше нуля. Смертельный удар учитывается только как смерть,
 * иначе он посчитался бы дважды.
 *
 * Перемотка: снимки каждые KEYFRAME_INTERVAL тиков, как keyframes в core/battle.js. Назад грузится
 * ближайший снимок и доигрываются события, вперёд только новые события.
 *
 * Чистая логика: без DOM и без three.js.
 */

import {
	EVENT_DAMAGE,
	EVENT_DEATH,
	EVENT_MOVE,
	EVENT_STRIDE,
	KEYFRAME_INTERVAL,
	PROJECTILE_STRIDE,
} from './battle.js';
import { UNIT_TYPE_LIST } from '../data/units.js';

/** Сколько каналов на клетку. */
export const DIRT_CHANNELS = 4;
export const CHANNEL_STEP = 0;
export const CHANNEL_ARROW = 1;
export const CHANNEL_BLOOD = 2;
export const CHANNEL_BONE = 3;

/**
 * @typedef {object} DirtTimeline
 * @property {number} width Ширина поля в клетках.
 * @property {number} height Высота поля в клетках.
 * @property {Uint8Array} counts Текущее состояние: counts[c * 4 + канал] — счётчик клетки c.
 *   Массив заполняется на месте при перемотке, поэтому его можно отдать текстуре один раз.
 * @property {(time: number) => boolean} seek Применяет следы до дробного времени действия включительно.
 *   Возвращает true, если содержимое counts изменилось.
 */

/**
 * @param {import('./battle.js').BattleRecord} record
 * @returns {DirtTimeline}
 */
export function createDirtTimeline(record) {
	const { width, height, tickCount, events, tickEventStart, projectiles, unitTypes } = record;
	const timeline = presentationTimeline(record);
	const cellCount = width * height;
	const projCount = projectiles.length / PROJECTILE_STRIDE;

	// Промахи, сгруппированные по тику падения (сортировка подсчётом, как в core/vfx.js).
	const landStart = new Int32Array(tickCount + 2);
	for (let p = 0; p < projCount; p++) {
		const at = p * PROJECTILE_STRIDE;
		if (projectiles[at + 6] >= 0) continue;
		landStart[projectiles[at + 4] + 1]++;
	}
	for (let k = 1; k < landStart.length; k++) landStart[k] += landStart[k - 1];
	const landCell = new Int32Array(landStart[tickCount]);
	const landTime = new Float64Array(landCell.length);
	const landCursor = landStart.slice();
	for (let p = 0; p < projCount; p++) {
		const at = p * PROJECTILE_STRIDE;
		if (projectiles[at + 6] >= 0) continue;
		const index = landCursor[projectiles[at + 4]]++;
		landCell[index] = projectiles[at + 2];
		landTime[index] = timeline.land[p];
	}

	const counts = new Uint8Array(cellCount * DIRT_CHANNELS);

	/**
	 * @param {number} index
	 * @param {number} amount
	 */
	const bump = (index, amount) => {
		const value = counts[index] + amount;
		counts[index] = value > 255 ? 255 : value;
	};

	/**
	 * Применяет события тика k. Возвращает true, если хоть что-то изменилось.
	 * @param {number} k
	 */
	const applyTick = (k, from = -Infinity, to = Infinity) => {
		let changed = false;
		const end = tickEventStart[k + 1];
		for (let e = tickEventStart[k]; e < end; e++) {
			const due = k + timeline.eventPhase[e];
			if (due <= from || due > to) continue;
			const at = e * EVENT_STRIDE;
			const type = events[at];
			const u = events[at + 1];
			if (type === EVENT_MOVE) {
				bump(events[at + 3] * DIRT_CHANNELS + CHANNEL_STEP, 1);
				changed = true;
			} else if (type === EVENT_DAMAGE && events[at + 3] > 0) {
				if (UNIT_TYPE_LIST[unitTypes[u]].body === 'fire') continue;
				// events[at + 3] — здоровье после удара: удар без смерти. events[at + 4] — клетка удара.
				bump(events[at + 4] * DIRT_CHANNELS + impactChannel(unitTypes[u]), 1);
				changed = true;
			} else if (type === EVENT_DEATH) {
				if (UNIT_TYPE_LIST[unitTypes[u]].body === 'fire') continue;
				// events[at + 2] — клетка, где юнит умер.
				bump(events[at + 2] * DIRT_CHANNELS + impactChannel(unitTypes[u]), 1);
				changed = true;
			}
		}
		for (let i = landStart[k]; i < landStart[k + 1]; i++) {
			if (landTime[i] <= from || landTime[i] > to) continue;
			bump(landCell[i] * DIRT_CHANNELS + CHANNEL_ARROW, 1);
			changed = true;
		}
		return changed;
	};

	// Снимки состояния: снимок i — после тиков 0..i*KEYFRAME_INTERVAL-1. Считаем один раз, перед первым показом.
	/** @type {Uint8Array[]} */
	const snapshots = [new Uint8Array(cellCount * DIRT_CHANNELS)];
	for (let k = 0; k < tickCount; k++) {
		applyTick(k);
		if ((k + 1) % KEYFRAME_INTERVAL === 0) snapshots.push(counts.slice());
	}
	// Возвращаемся к нулевому состоянию, дальше проигрывание пойдёт заново.
	counts.fill(0);

	let workTime = -1;
	/** Fractional presentation time; redraw only when a real contribution changes. */
	const seek = time => {
		const target = Math.max(-1, Math.min(tickCount, time));
		if (target === workTime) return false;
		let from = workTime, first = Math.max(0, Math.floor(from)), changed = false;
		if (target < workTime) {
			const index = Math.floor(Math.max(0, target) / KEYFRAME_INTERVAL);
			counts.set(snapshots[index]);
			first = index * KEYFRAME_INTERVAL;
			from = -Infinity;
			changed = true;
		}
		for (let k = first; k <= Math.min(tickCount - 1, Math.floor(target)); k++) {
			if (applyTick(k, from, target)) changed = true;
		}
		workTime = target;
		return changed;
	};

	return { width, height, counts, seek };
}

/**
 * Канал удара или смерти по телу юнита: земля для костей, кровь для всех остальных (живые и зомби).
 * @param {number} typeIndex Индекс типа в UNIT_TYPE_LIST.
 * @returns {number}
 */
function impactChannel(typeIndex) {
	return UNIT_TYPE_LIST[typeIndex].body === 'bone' ? CHANNEL_BONE : CHANNEL_BLOOD;
}
