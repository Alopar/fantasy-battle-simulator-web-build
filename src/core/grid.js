/**
 * Сетка клеток поля. Чистая логика, без DOM и без three.js.
 *
 * Клетка — это объём MAX_UNITS_PER_CELL единиц. Обычный юнит занимает 1 единицу и один слот 0..2.
 * Великан (объём равен объёму клетки) занимает клетку целиком: его id пишется во все три слота,
 * а в поле слота возвращается FULL_SLOT. Все бойцы клетки одной стороны.
 *
 * Нейтральные объекты (деревья) занимают объём так же, но сторону клетке не задают: в клетке с деревом
 * могут стоять бойцы любой стороны, пока есть место. Клетка с деревом целиком (большое) закрыта для всех,
 * кто занимает клетку целиком. Поле neutral считает объём деревьев в клетке.
 */

import { hashUnit } from './hash.js';

export const MAX_UNITS_PER_CELL = 3;
export const SIDE_NONE = -1;
/** Сторона нейтральных объектов (деревьев). В side клетки не пишется: клетка принадлежит только бойцам. */
export const SIDE_NEUTRAL = 2;
/** Слот юнита, который занимает всю клетку целиком. */
export const FULL_SLOT = 3;

/**
 * Смещения 8 соседей. Порядок фиксирован: по нему индексируются Grid.neighbors
 * и списки прямых и диагональных направлений.
 */
const NEIGHBOR_OFFSETS = [
	[-1, -1], [0, -1], [1, -1],
	[-1, 0], [1, 0],
	[-1, 1], [0, 1], [1, 1],
];

/** Индексы соседей, у которых меняется только одна координата. */
export const ORTHO_NEIGHBOR_DIRS = [];
/** Индексы соседей по диагонали. */
export const DIAG_NEIGHBOR_DIRS = [];
for (let d = 0; d < NEIGHBOR_OFFSETS.length; d++) {
	const [dx, dy] = NEIGHBOR_OFFSETS[d];
	if (dx !== 0 && dy !== 0) DIAG_NEIGHBOR_DIRS.push(d);
	else ORTHO_NEIGHBOR_DIRS.push(d);
}

/**
 * Три паттерна стояния внутри клетки, в долях клетки от её центра (x, z).
 * Точки разведены по глубине сильнее, чем по горизонтали, и у каждой свой z:
 * двое не встают в один горизонтальный ряд. Паттерн клетки и то, какой слот
 * занимает какую точку, задаются номером клетки и не меняются за бой.
 * Великан (FULL_SLOT) стоит в центре.
 */
const STAND_PATTERNS = [
	[
		[-0.12, 0.3],
		[0.14, 0.02],
		[-0.08, -0.28],
	],
	[
		[0.1, 0.26],
		[-0.15, -0.04],
		[0.06, -0.32],
	],
	[
		[0.14, 0.32],
		[-0.06, 0.06],
		[-0.13, -0.24],
	],
];

/** Шесть перестановок трёх точек: занятые слоты попадают на любые точки паттерна. */
const STAND_ORDERS = [
	[0, 1, 2],
	[0, 2, 1],
	[1, 0, 2],
	[1, 2, 0],
	[2, 0, 1],
	[2, 1, 0],
];

const CENTER_OFFSET = [0, 0];

/**
 * Визуальное смещение юнита в слоте клетки. На объём и номер слота не влияет.
 * @param {number} cell
 * @param {number} slot Слот 0..2 или FULL_SLOT.
 * @param {number} [size] Сторона квадрата юнита (footprint). У гиганта 2, у титана 3: центр смещён к середине квадрата.
 * @returns {number[]} Смещение [x, z] от центра клетки-якоря.
 */
export function slotOffset(cell, slot, size = 1) {
	if (slot === FULL_SLOT) return size > 1 ? [(size - 1) / 2, (size - 1) / 2] : CENTER_OFFSET;
	const pattern = STAND_PATTERNS[Math.floor(hashUnit(cell, 0x51a7) * STAND_PATTERNS.length)];
	const order = STAND_ORDERS[Math.floor(hashUnit(cell, 0xc3d1) * STAND_ORDERS.length)];
	return pattern[order[slot]];
}

export class Grid {
	/**
	 * @param {number} width Количество клеток по горизонтали.
	 * @param {number} height Количество клеток по вертикали.
	 */
	constructor(width, height) {
		this.width = width;
		this.height = height;
		this.cellCount = width * height;

		/** Сторона, занимающая клетку, или SIDE_NONE. */
		this.side = new Int8Array(this.cellCount).fill(SIDE_NONE);
		/** Занятый объём клетки, бойцы и деревья вместе, 0..MAX_UNITS_PER_CELL. */
		this.used = new Uint8Array(this.cellCount);
		/** Объём, который занимают деревья в клетке. Входит в used. */
		this.neutral = new Uint8Array(this.cellCount);
		/** 1, если клетку занимает великан или большое дерево целиком. */
		this.full = new Uint8Array(this.cellCount);
		/** Юнит в каждом слоте клетки (id юнита или -1). Индекс: cell * 3 + slot. */
		this.slots = new Int32Array(this.cellCount * MAX_UNITS_PER_CELL).fill(-1);

		/** Соседи по 8 направлениям. Индекс: cell * 8 + dir, -1 если за краем. */
		this.neighbors = new Int32Array(this.cellCount * 8).fill(-1);
		this.#buildNeighbors();
	}

	#buildNeighbors() {
		const dirs = NEIGHBOR_OFFSETS;
		for (let y = 0; y < this.height; y++) {
			for (let x = 0; x < this.width; x++) {
				const cell = y * this.width + x;
				for (let d = 0; d < 8; d++) {
					const nx = x + dirs[d][0];
					const ny = y + dirs[d][1];
					if (nx >= 0 && ny >= 0 && nx < this.width && ny < this.height) {
						this.neighbors[cell * 8 + d] = ny * this.width + nx;
					}
				}
			}
		}
	}

	/**
	 * Свободный объём клетки.
	 * @param {number} cell
	 * @returns {number}
	 */
	freeVolume(cell) {
		return MAX_UNITS_PER_CELL - this.used[cell];
	}

	/**
	 * Клетка занята великаном целиком.
	 * @param {number} cell
	 * @returns {boolean}
	 */
	isFull(cell) {
		return this.full[cell] === 1;
	}

	/**
	 * В клетке стоит дерево (малое или большое).
	 * @param {number} cell
	 * @returns {boolean}
	 */
	hasNeutral(cell) {
		return this.neutral[cell] > 0;
	}

	/**
	 * Свободные слоты клетки для малого дерева.
	 * @param {number} cell
	 * @returns {number[]} Номера слотов 0..2, которые не заняты.
	 */
	freeSlots(cell) {
		const free = [];
		const base = cell * MAX_UNITS_PER_CELL;
		for (let slot = 0; slot < MAX_UNITS_PER_CELL; slot++) {
			if (this.slots[base + slot] === -1) free.push(slot);
		}
		return free;
	}

	/**
	 * Может ли сторона войти в клетку юнитом заданного объёма.
	 * @param {number} cell
	 * @param {number} side
	 * @param {number} volume 1 или MAX_UNITS_PER_CELL.
	 * @returns {boolean}
	 */
	canEnter(cell, side, volume = 1) {
		const owner = this.side[cell];
		if (owner !== SIDE_NONE && owner !== side) return false;
		return this.freeVolume(cell) >= volume;
	}

	/**
	 * Ставит юнита в клетку и возвращает занятый слот.
	 * @param {number} cell
	 * @param {number} side
	 * @param {number} unitId
	 * @param {number} volume 1 — обычный юнит, MAX_UNITS_PER_CELL — великан.
	 * @returns {number} Слот 0..2, либо FULL_SLOT для великана.
	 */
	place(cell, side, unitId, volume = 1) {
		if (volume !== 1 && volume !== MAX_UNITS_PER_CELL) {
			throw new Error(`Неподдерживаемый объём юнита: ${volume}`);
		}
		if (!this.canEnter(cell, side, volume)) {
			throw new Error(`Клетка ${cell} занята стороной ${this.side[cell]} или заполнена`);
		}
		const base = cell * MAX_UNITS_PER_CELL;
		if (volume === MAX_UNITS_PER_CELL) {
			for (let slot = 0; slot < MAX_UNITS_PER_CELL; slot++) {
				this.slots[base + slot] = unitId;
			}
			this.full[cell] = 1;
			this.used[cell] = MAX_UNITS_PER_CELL;
			this.side[cell] = side;
			return FULL_SLOT;
		}
		for (let slot = 0; slot < MAX_UNITS_PER_CELL; slot++) {
			if (this.slots[base + slot] === -1) {
				this.slots[base + slot] = unitId;
				this.used[cell]++;
				this.side[cell] = side;
				return slot;
			}
		}
		throw new Error(`В клетке ${cell} нет свободного слота`);
	}

	/**
	 * Ставит нейтральное дерево в клетку. Сторону клетки не меняет, проверяет только место.
	 * Малое дерево занимает указанный свободный слот, большое (объём клетки) — всю клетку, slot не нужен.
	 * @param {number} cell
	 * @param {number} unitId
	 * @param {number} volume 1 — малое дерево, MAX_UNITS_PER_CELL — большое.
	 * @param {number} slot Свободный слот 0..2 для малого дерева.
	 * @returns {number} Занятый слот: slot для малого, FULL_SLOT для большого.
	 */
	placeNeutral(cell, unitId, volume, slot) {
		const base = cell * MAX_UNITS_PER_CELL;
		if (volume === MAX_UNITS_PER_CELL) {
			if (this.used[cell] !== 0) {
				throw new Error(`Клетка ${cell} не пуста: большое дерево не встаёт`);
			}
			for (let s = 0; s < MAX_UNITS_PER_CELL; s++) this.slots[base + s] = unitId;
			this.full[cell] = 1;
			this.used[cell] = MAX_UNITS_PER_CELL;
			this.neutral[cell] = MAX_UNITS_PER_CELL;
			return FULL_SLOT;
		}
		if (volume !== 1) {
			throw new Error(`Неподдерживаемый объём дерева: ${volume}`);
		}
		if (this.slots[base + slot] !== -1) {
			throw new Error(`Слот ${slot} клетки ${cell} уже занят`);
		}
		this.slots[base + slot] = unitId;
		this.used[cell]++;
		this.neutral[cell]++;
		return slot;
	}

	/**
	 * Убирает малое нейтральное дерево, сохраняя бойцов и владельца клетки.
	 * Вызывающий проверяет, что указанный слот принадлежит дереву.
	 * @param {number} cell
	 * @param {number} slot
	 */
	removeNeutral(cell, slot) {
		if (slot < 0 || slot >= MAX_UNITS_PER_CELL || this.slots[cell * MAX_UNITS_PER_CELL + slot] < 0
			|| this.neutral[cell] === 0 || this.full[cell]) throw new Error('Нет малого дерева в слоте');
		this.slots[cell * MAX_UNITS_PER_CELL + slot] = -1;
		this.used[cell]--;
		this.neutral[cell]--;
	}

	/**
	 * Убирает бойца из слота клетки. FULL_SLOT освобождает клетку целиком. Деревья не убираются.
	 * Сторона клетки сбрасывается, когда в ней не осталось бойцов (деревья её не задают).
	 * @param {number} cell
	 * @param {number} slot
	 */
	remove(cell, slot) {
		const base = cell * MAX_UNITS_PER_CELL;
		if (slot === FULL_SLOT) {
			for (let s = 0; s < MAX_UNITS_PER_CELL; s++) this.slots[base + s] = -1;
			this.full[cell] = 0;
			this.used[cell] = 0;
		} else {
			this.slots[base + slot] = -1;
			this.used[cell]--;
		}
		if (this.used[cell] === this.neutral[cell]) {
			this.side[cell] = SIDE_NONE;
		}
	}
}
