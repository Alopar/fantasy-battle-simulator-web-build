/**
 * Пресет расстановки: размер поля, юниты в клетках и плотность деревьев. Чистая логика, без DOM и без three.js.
 * Деревья в пресет не записываются, только их плотность: расстановка деревьев идёт при каждом бое (core/trees.js).
 *
 * Клетка хранит одного юнита или пусто. Значение клетки: 0 — пусто, иначе индекс типа
 * в UNIT_TYPE_LIST плюс 1. Сторона определяется положением клетки:
 * левая половина поля — атакующие (сторона 0), правая — защищающиеся (сторона 1).
 * Если ширина нечётная, средняя колонка нейтральная: туда ничего не ставится.
 *
 * В файлы и localStorage пресет уходит строкой: один символ на клетку, см. code в config/presets.json.
 */

import { presetCode } from '../data/presets.js';
import { footprintOf, UNIT_TYPE_LIST } from '../data/units.js';
import { TREE_DENSITY_DEFAULT, TREE_DENSITY_MAX } from '../data/trees.js';
import { sideRole, t } from '../i18n/index.js';

/** @typedef {import('./battle.js').BattleSetup} BattleSetup */

export const MIN_WIDTH = 8;
export const MAX_WIDTH = 200;
export const MIN_HEIGHT = 6;
export const MAX_HEIGHT = 100;
export const MAX_NAME_LENGTH = 60;
/** Значение пустой клетки. */
export const CELL_EMPTY = 0;
/** Символ пустой клетки в строковом виде пресета. */
const EMPTY_CHAR = '.';

/**
 * @typedef {object} Preset
 * @property {string} id Уникальный id пресета.
 * @property {string} name Название для главного экрана.
 * @property {number} width Ширина поля в клетках.
 * @property {number} height Высота поля в клетках.
 * @property {Uint8Array} cells Клетки по строкам, длина width * height. Индекс: y * width + x.
 * @property {number} treeDensity Процент клеток с деревом, 0..TREE_DENSITY_MAX. Деревья ставятся перед каждым боем.
 */

/**
 * Проверяет размер поля.
 * @param {number} width
 * @param {number} height
 * @returns {string | null} Текст ошибки или null.
 */
export function sizeError(width, height) {
	if (!Number.isInteger(width) || width < MIN_WIDTH || width > MAX_WIDTH) {
		return t('error.width', { min: MIN_WIDTH, max: MAX_WIDTH });
	}
	if (!Number.isInteger(height) || height < MIN_HEIGHT || height > MAX_HEIGHT) {
		return t('error.height', { min: MIN_HEIGHT, max: MAX_HEIGHT });
	}
	return null;
}

/**
 * Сторона, которой принадлежит колонка.
 * @param {number} x
 * @param {number} width
 * @returns {number} 0 или 1, либо -1 для нейтральной колонки.
 */
export function sideOfColumn(x, width) {
	if (width % 2 === 1 && x === (width - 1) / 2) return -1;
	return x < width / 2 ? 0 : 1;
}

/**
 * Проверяет плотность деревьев.
 * @param {number} density
 * @returns {string | null} Текст ошибки или null.
 */
export function treeDensityError(density) {
	if (!Number.isInteger(density) || density < 0 || density > TREE_DENSITY_MAX) {
		return t('error.trees', { max: TREE_DENSITY_MAX });
	}
	return null;
}

/**
 * Значения клеток для частей квадрата (гигант 2×2, титан 3×3). Якорь (левый верхний угол) хранит обычное
 * значение типа, остальные клетки квадрата — значение части: partBase() + индекс типа. Значения частей больше значений всех типов.
 * Считается после загрузки конфига: индекс зависит от длины списка типов.
 * В длину входят и объекты. Убрать их или вставить новый тип в середину — части гигантов в старых пресетах съедут.
 */
function partBase() {
	if (UNIT_TYPE_LIST.length === 0) {
		throw new Error('Типы юнитов ещё не загружены');
	}
	return UNIT_TYPE_LIST.length + 1;
}

/**
 * @param {string} typeId
 * @returns {number} Значение клетки для типа юнита.
 */
export function cellValueOfType(typeId) {
	const index = UNIT_TYPE_LIST.findIndex((type) => type.id === typeId);
	if (index < 0) throw new Error(`Неизвестный тип юнита: ${typeId}`);
	return index + 1;
}

/**
 * @param {number} typeIndex Индекс типа в UNIT_TYPE_LIST.
 * @returns {number} Значение клетки-части квадрата этого типа (гигант или титан).
 */
export function partValueOfType(typeIndex) {
	return partBase() + typeIndex;
}

/**
 * @param {number} value Значение клетки (не пустой).
 * @returns {boolean} Клетка занята частью квадрата (гигант или титан), а не якорем.
 */
export function isPartValue(value) {
	return value >= partBase();
}

/**
 * Индекс типа в UNIT_TYPE_LIST для значения клетки (якорь или часть). Для пустой клетки не определён.
 * @param {number} value
 * @returns {number}
 */
export function typeIndexOfValue(value) {
	return isPartValue(value) ? value - partBase() : value - 1;
}

/**
 * @param {number} value Значение клетки.
 * @returns {string | null} Id типа или null для пустой клетки.
 */
export function typeIdOfCellValue(value) {
	return value === CELL_EMPTY ? null : UNIT_TYPE_LIST[typeIndexOfValue(value)].id;
}

/**
 * Новый пустой пресет.
 * @param {{id: string, name: string, width: number, height: number, treeDensity?: number}} options
 * @returns {Preset}
 */
export function createPreset({ id, name, width, height, treeDensity = TREE_DENSITY_DEFAULT }) {
	return { id, name, width, height, treeDensity, cells: new Uint8Array(width * height) };
}

/**
 * Сколько юнитов стоит на каждой стороне.
 * @param {Preset} preset
 * @returns {[number, number]}
 */
export function presetSideCounts(preset) {
	const counts = [0, 0];
	for (let i = 0; i < preset.cells.length; i++) {
		// Части квадрата не считаются: гигант или титан считается один раз, по якорю.
		if (preset.cells[i] === CELL_EMPTY || isPartValue(preset.cells[i])) continue;
		const side = sideOfColumn(i % preset.width, preset.width);
		if (side >= 0) counts[side]++;
	}
	return counts;
}

/**
 * Проверка пресета перед боем: на каждой стороне должен быть хотя бы один юнит.
 * @param {Preset} preset
 * @returns {string | null} Текст ошибки или null.
 */
export function presetBattleError(preset) {
	const [left, right] = presetSideCounts(preset);
	if (left === 0 || right === 0) {
		return t('error.bothSides', {
			leftName: sideRole(0),
			left,
			rightName: sideRole(1),
			right,
		});
	}
	return null;
}

/**
 * Переводит пресет в настройки боя для симуляции. Порядок юнитов идёт по клеткам,
 * поэтому один и тот же пресет и seed дают одинаковый бой.
 * @param {Preset} preset
 * @returns {BattleSetup}
 */
export function presetToBattleSetup(preset) {
	const { width, height, cells, treeDensity } = preset;
	/** @type {BattleSetup['units']} */
	const units = [];
	for (let cell = 0; cell < cells.length; cell++) {
		const value = cells[cell];
		if (value === CELL_EMPTY || isPartValue(value)) continue;
		const side = sideOfColumn(cell % width, width);
		if (side < 0) continue;
		units.push({ side, type: UNIT_TYPE_LIST[value - 1].id, cell });
	}
	return { width, height, units, treeDensity };
}

/**
 * Пресет в вид для JSON: строка из символов по одному на клетку.
 * @param {Preset} preset
 * @returns {{id: string, name: string, width: number, height: number, treeDensity: number, cells: string}}
 */
export function presetToJson(preset) {
	let cells = '';
	for (let i = 0; i < preset.cells.length; i++) {
		const value = preset.cells[i];
		if (value === CELL_EMPTY) cells += EMPTY_CHAR;
		// Часть квадрата пишется заглавной буквой кода типа: по ней при разборе видно, что клетка принадлежит гиганту или титану.
		else if (isPartValue(value)) cells += presetCode(typeIndexOfValue(value)).toUpperCase();
		else cells += presetCode(value - 1);
	}
	return {
		id: preset.id,
		name: preset.name,
		width: preset.width,
		height: preset.height,
		treeDensity: preset.treeDensity,
		cells,
	};
}

/**
 * Разбирает пресет из JSON. Некорректные данные не чинит, а возвращает null.
 * Пресеты без плотности деревьев (сохранённые до появления деревьев) получают значение по умолчанию.
 * @param {unknown} value
 * @returns {Preset | null}
 */
export function presetFromJson(value) {
	if (!value || typeof value !== 'object') return null;
	const { id, name, width, height, cells, treeDensity } = /** @type {Record<string, unknown>} */ (value);
	if (typeof id !== 'string' || id === '') return null;
	if (typeof name !== 'string') return null;
	if (typeof width !== 'number' || typeof height !== 'number') return null;
	if (sizeError(width, height) !== null) return null;
	if (typeof cells !== 'string' || cells.length !== width * height) return null;
	const density = treeDensity === undefined ? TREE_DENSITY_DEFAULT : treeDensity;
	if (typeof density !== 'number' || treeDensityError(density) !== null) return null;

	const result = createPreset({ id, name: name.slice(0, MAX_NAME_LENGTH), width, height, treeDensity: density });
	// Archived types remain decodable even though they are no longer placement brushes.
	const presetTypes = UNIT_TYPE_LIST.map((_, index) => index).filter((index) => !UNIT_TYPE_LIST[index].neutral);
	for (let i = 0; i < cells.length; i++) {
		const char = cells[i];
		if (char === EMPTY_CHAR) continue;
		// Нейтральные объекты (деревья) в пресетах не хранятся: их ставит генератор боя.
		const index = presetTypes.find((typeIndex) => presetCode(typeIndex) === char);
		if (index !== undefined) {
			result.cells[i] = index + 1;
			continue;
		}
		// Часть квадрата: заглавная буква кода типа с footprint больше 1 (гигант или титан).
		const giant = presetTypes.find(
			(typeIndex) => footprintOf(UNIT_TYPE_LIST[typeIndex]) > 1 && presetCode(typeIndex).toUpperCase() === char,
		);
		if (giant === undefined) return null;
		result.cells[i] = partValueOfType(giant);
	}
	// Колонка на нейтральной линии не может содержать юнита.
	clearNeutralColumn(result.cells, width, height);
	// Части без якоря и квадраты, которые не встают на поле, сбрасываются.
	settleGiants(result.cells, width, height);
	return result;
}

/**
 * Можно ли поставить гиганта или титана типа typeIndex с якорем (x, y): квадрат помещается на поле и весь лежит на одной стороне,
 * без нейтральной колонки.
 * @param {number} width
 * @param {number} height
 * @param {number} x
 * @param {number} y
 * @param {number} typeIndex
 * @returns {boolean}
 */
export function canPlaceGiant(width, height, x, y, typeIndex) {
	const size = footprintOf(UNIT_TYPE_LIST[typeIndex]);
	if (x < 0 || y < 0 || x + size > width || y + size > height) return false;
	const side = sideOfColumn(x, width);
	if (side < 0) return false;
	for (let dx = 1; dx < size; dx++) {
		if (sideOfColumn(x + dx, width) !== side) return false;
	}
	return true;
}

/**
 * Ставит гиганта или титана типа typeIndex с левым верхним углом (x, y): якорь и остальные клетки квадрата.
 * Клетки квадрата очищаются, поэтому прежние юниты и части других квадратов на них пропадают. Затем поле приводится к виду
 * без повисших частей.
 * @param {Uint8Array} cells
 * @param {number} width
 * @param {number} height
 * @param {number} x
 * @param {number} y
 * @param {number} typeIndex
 * @returns {boolean} false, если квадрат не встаёт (поле не поменялось).
 */
export function stampGiant(cells, width, height, x, y, typeIndex) {
	if (!canPlaceGiant(width, height, x, y, typeIndex)) return false;
	const size = footprintOf(UNIT_TYPE_LIST[typeIndex]);
	for (let dy = 0; dy < size; dy++) {
		for (let dx = 0; dx < size; dx++) {
			cells[(y + dy) * width + x + dx] = CELL_EMPTY;
		}
	}
	for (let dy = 0; dy < size; dy++) {
		for (let dx = 0; dx < size; dx++) {
			cells[(y + dy) * width + x + dx] = dx === 0 && dy === 0 ? typeIndex + 1 : partValueOfType(typeIndex);
		}
	}
	settleGiants(cells, width, height);
	return true;
}

/**
 * Приводит гигантов и титанов в клетках к корректному виду. Якорь живёт, только если остальные клетки его квадрата стоят
 * на месте (той же части того же типа), квадрат в поле и на одной стороне. Иначе якорь и части пропадают.
 * Части без живого якоря тоже пропадают. Якоря обрабатываются по порядку строк, первый занявший клетки побеждает.
 * @param {Uint8Array} cells Меняется на месте.
 * @param {number} width
 * @param {number} height
 */
export function settleGiants(cells, width, height) {
	const snap = cells.slice();
	const claimed = new Uint8Array(cells.length);
	for (let i = 0; i < snap.length; i++) {
		const value = snap[i];
		if (value === CELL_EMPTY || isPartValue(value)) continue;
		const typeIndex = value - 1;
		const size = footprintOf(UNIT_TYPE_LIST[typeIndex]);
		if (size <= 1) continue;
		const x = i % width;
		const y = (i - x) / width;
		const part = partValueOfType(typeIndex);
		let ok = canPlaceGiant(width, height, x, y, typeIndex);
		for (let dy = 0; ok && dy < size; dy++) {
			for (let dx = 0; ok && dx < size; dx++) {
				const c = (y + dy) * width + x + dx;
				if (claimed[c]) ok = false;
				else if (dx > 0 || dy > 0) ok = snap[c] === part;
			}
		}
		if (!ok) {
			cells[i] = CELL_EMPTY;
			continue;
		}
		for (let dy = 0; dy < size; dy++) {
			for (let dx = 0; dx < size; dx++) claimed[(y + dy) * width + x + dx] = 1;
		}
	}
	// Части без живого якоря: клетки, которые ни один якорь не занял.
	for (let i = 0; i < snap.length; i++) {
		if (isPartValue(snap[i]) && !claimed[i]) cells[i] = CELL_EMPTY;
	}
}

/**
 * Очищает нейтральную колонку (для нечётной ширины).
 * @param {Uint8Array} cells
 * @param {number} width
 * @param {number} height
 */
export function clearNeutralColumn(cells, width, height) {
	if (width % 2 === 0) return;
	const x = (width - 1) / 2;
	for (let y = 0; y < height; y++) cells[y * width + x] = CELL_EMPTY;
}

/**
 * Стартовый пресет для первого запуска: армии по обе стороны.
 * @param {string} id
 * @returns {Preset}
 */
export function createDefaultPreset(id) {
	const width = 24;
	const height = 14;
	const preset = createPreset({ id, name: t('preset.starter'), width, height });
	const left = (x) => x;
	const right = (x) => width - 1 - x;
	const fill = (xs, y0, y1, value) => {
		for (let y = y0; y <= y1; y++) {
			for (const x of xs) preset.cells[y * width + x] = value;
		}
	};
	const warrior = cellValueOfType('warrior');
	const skeleton = cellValueOfType('skeleton');
	const archer = cellValueOfType('archer');
	fill([left(3), left(4), left(5)], 2, 11, warrior);
	fill([left(1), left(2)], 3, 10, archer);
	fill([right(3), right(4), right(5)], 2, 11, skeleton);
	fill([right(1), right(2)], 3, 10, archer);
	return preset;
}

/**
 * Пресет для замера: по perSide юнитов на каждой стороне, воины против скелетов.
 * Колонки заполняются от линии фронта, высота поля 80. Деревьев нет, чтобы замер сравнивался с прошлыми.
 * @param {number} perSide
 * @param {string} id
 * @returns {Preset}
 */
export function createBenchPreset(perSide, id) {
	const height = 80;
	const half = Math.ceil(perSide / height);
	const width = half * 2;
	const preset = createPreset({ id, name: `Замер ${perSide}`, width, height, treeDensity: 0 });
	const warrior = cellValueOfType('warrior');
	const skeleton = cellValueOfType('skeleton');
	for (const [side, value] of [[0, warrior], [1, skeleton]]) {
		let placed = 0;
		for (let k = 0; k < half && placed < perSide; k++) {
			const x = side === 0 ? half - 1 - k : half + k;
			for (let y = 0; y < height && placed < perSide; y++) {
				preset.cells[y * width + x] = value;
				placed++;
			}
		}
	}
	return preset;
}
