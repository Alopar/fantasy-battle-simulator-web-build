/**
 * Как тип юнита записывается и рисуется в пресете. К бою не относится.
 *
 * code — одна строчная буква клетки в сохранённом пресете. Заглавная буква того же символа
 * означает часть квадрата гиганта или титана. Менять букву нельзя: старые пресеты сломаются.
 * color — цвет метки на карте редактора и в превью пресета.
 *
 * Ключ записи — id типа из config/units.json. Объекты из config/objects.json сюда не входят:
 * их не ставят в редакторе. Загрузка идёт после конфигов юнитов и объектов.
 */

import { UNIT_TYPE_LIST } from './units.js';

const CONFIG_URL = new URL('../../config/presets.json', import.meta.url);

/**
 * @typedef {object} PresetMark
 * @property {string} code
 * @property {string} color
 */

/** @type {Map<string, PresetMark>} */
const marks = new Map();

let loaded = false;

/**
 * Загружает config/presets.json. Повторный вызов ничего не делает.
 * Типы юнитов и объекты уже должны быть разобраны.
 * @returns {Promise<void>}
 */
export async function loadPresetConfig() {
	if (loaded) return;
	if (UNIT_TYPE_LIST.length === 0) {
		throw new Error('Типы юнитов ещё не загружены');
	}
	const response = await fetch(CONFIG_URL);
	if (!response.ok) {
		throw new Error(`Не удалось загрузить конфиг пресетов (${response.status})`);
	}
	let data;
	try {
		data = await response.json();
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new Error(`Конфиг пресетов не разбирается: ${message}`);
	}
	fillMarks(parsePresetConfig(data));
	loaded = true;
}

/**
 * @param {number} typeIndex Индекс типа в UNIT_TYPE_LIST.
 * @returns {string} Буква клетки в сохранённом пресете.
 */
export function presetCode(typeIndex) {
	return markOf(typeIndex).code;
}

/**
 * @param {number} typeIndex Индекс типа в UNIT_TYPE_LIST.
 * @returns {string} Цвет метки, #RRGGBB.
 */
export function presetColor(typeIndex) {
	return markOf(typeIndex).color;
}

/**
 * @param {number} typeIndex
 * @returns {PresetMark}
 */
function markOf(typeIndex) {
	const type = UNIT_TYPE_LIST[typeIndex];
	if (!type) throw new Error(`Нет типа юнита с индексом ${typeIndex}`);
	const mark = marks.get(type.id);
	if (!mark) throw new Error(`В конфиге пресетов нет типа ${type.id}`);
	return mark;
}

/**
 * @param {Map<string, PresetMark>} next
 */
function fillMarks(next) {
	marks.clear();
	for (const [id, mark] of next) marks.set(id, mark);
}

/**
 * @param {unknown} data
 * @returns {Map<string, PresetMark>}
 */
function parsePresetConfig(data) {
	if (!data || typeof data !== 'object' || Array.isArray(data)) {
		throw new Error('Конфиг пресетов: нужен объект, ключ — id типа');
	}
	const source = /** @type {Record<string, unknown>} */ (data);
	/** @type {Map<string, PresetMark>} */
	const next = new Map();
	/** @type {Set<string>} */
	const codes = new Set();
	for (const [id, raw] of Object.entries(source)) {
		if (!/^[a-z][a-z0-9_]*$/.test(id)) {
			throw new Error(`Конфиг пресетов: id «${id}» не подходит`);
		}
		const entry = objectAt(raw, id);
		const code = requireString(entry.code, `${id}.code`, /^[a-z]$/);
		if (codes.has(code)) throw new Error(`Конфиг пресетов: символ «${code}» повторяется`);
		codes.add(code);
		const color = requireString(entry.color, `${id}.color`, /^#[0-9a-fA-F]{6}$/);
		next.set(id, { code, color });
	}
	for (const type of UNIT_TYPE_LIST) {
		if (type.neutral) continue;
		if (!next.has(type.id)) throw new Error(`Конфиг пресетов: нет типа ${type.id}`);
	}
	for (const id of next.keys()) {
		const type = UNIT_TYPE_LIST.find((item) => item.id === id);
		if (!type || type.neutral) throw new Error(`Конфиг пресетов: неизвестный тип ${id}`);
	}
	return next;
}

/**
 * @param {unknown} value
 * @param {string} path
 * @returns {Record<string, unknown>}
 */
function objectAt(value, path) {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		throw new Error(`Конфиг пресетов: ${path} должен быть объектом`);
	}
	return /** @type {Record<string, unknown>} */ (value);
}

/**
 * @param {unknown} value
 * @param {string} path
 * @param {RegExp} pattern
 * @returns {string}
 */
function requireString(value, path, pattern) {
	if (typeof value !== 'string' || !pattern.test(value)) {
		throw new Error(`Конфиг пресетов: ${path} не подходит`);
	}
	return value;
}
