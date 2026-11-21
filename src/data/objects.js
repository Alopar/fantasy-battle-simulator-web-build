/**
 * Объекты: сущности боя, которые стоят на клетке. Бойцы живут отдельно, в config/units.json.
 *
 * Объект занимает объём клетки (малые лиственные деревья) или квадрат 2×2 (дуб), блокируя движение и стрелы.
 * Стороны, хода, атаки и смерти у него нет. В редакторе пресетов он не выбирается.
 * Сейчас это деревья. Кусты декора сюда не входят: они только картинка и слот не занимают (ui/decor.js).
 *
 * Числа, названия и описания читаются из config/objects.json (loadObjectConfig).
 * После разбора объекты дописываются в конец UNIT_TYPE_LIST. Индекс в этом списке — тип в бою,
 * поэтому порядок записей менять нельзя: сдвинется хеш боя с деревьями и части гигантов в старых пресетах.
 * Спрайт объекта — один кадр покоя: assets/objects/<id>/idle.png.
 */

import { appendObjects } from './units.js';
import { TREE_LARGE_TYPE, TREE_SMALL_TYPES, TREE_OLD_TYPES, TREE_LARGE_FOOTPRINT } from './trees.js';

/**
 * Текст на русском и английском. Показывается через ключи object.<id> и object.<id>.description.
 * @typedef {object} LocalizedText
 * @property {string} ru
 * @property {string} en
 */

/**
 * @typedef {object} FieldObject
 * @property {string} id Ключ типа. Он же имя папки со спрайтом: assets/objects/<id>/idle.png.
 * @property {LocalizedText} name Название.
 * @property {LocalizedText} description Описание.
 * @property {string} body Из чего объект для картинки удара. У дерева wood. Сейчас деревья урона не получают.
 * @property {number} volume Объём в единицах клетки. 1 — один слот из трёх, равен объёму клетки — клетка целиком.
 * @property {number} scale Масштаб спрайта относительно обычного юнита.
 * @property {string} [spriteSet] Общая папка спрайта для разных возрастов дерева.
 */

const CONFIG_URL = new URL('../../config/objects.json', import.meta.url);
const LOCALES = ['ru', 'en'];
/** Поля записи. Оружие, здоровье и черты остаются у юнита. */
const OBJECT_FIELDS = new Set(['id', 'name', 'description', 'body', 'volume', 'scale', 'spriteSet']);

/** @type {FieldObject[]} Пуст до loadObjectConfig. */
export const OBJECT_TYPE_LIST = [];

let loaded = false;

/**
 * Строки названий и описаний для таблиц локализации. Ключи: object.<id> и object.<id>.description.
 * Вызывать после loadObjectConfig.
 * @returns {{ru: Record<string, string>, en: Record<string, string>}}
 */
export function objectLocaleTables() {
	/** @type {Record<string, string>} */
	const ru = {};
	/** @type {Record<string, string>} */
	const en = {};
	for (const object of OBJECT_TYPE_LIST) {
		ru[`object.${object.id}`] = object.name.ru;
		en[`object.${object.id}`] = object.name.en;
		ru[`object.${object.id}.description`] = object.description.ru;
		en[`object.${object.id}.description`] = object.description.en;
	}
	return { ru, en };
}

/**
 * Загружает config/objects.json и дописывает объекты в список типов боя.
 * Конфиг юнитов уже должен быть разобран. Повторный вызов ничего не делает.
 * @returns {Promise<void>}
 */
export async function loadObjectConfig() {
	if (loaded) return;
	const response = await fetch(CONFIG_URL);
	if (!response.ok) {
		throw new Error(`Не удалось загрузить конфиг объектов (${response.status})`);
	}
	let data;
	try {
		data = await response.json();
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new Error(`Конфиг объектов не разбирается: ${message}`);
	}
	const objects = parseObjectConfig(data);
	OBJECT_TYPE_LIST.length = 0;
	OBJECT_TYPE_LIST.push(...objects);
	appendObjects(objects.map(toBattleType));
	loaded = true;
}

/**
 * Запись для списка типов боя. Здоровье 0 и пустое оружие: объект стоит и не дерётся.
 * Флаг neutral отличает его от юнита в симуляции и в спрайтах.
 * @param {FieldObject} object
 * @returns {import('./units.js').UnitType}
 */
function toBattleType(object) {
	return {
		id: object.id,
		spriteSet: object.spriteSet,
		name: object.name,
		description: object.description,
		body: object.body,
		hp: 0,
		armor: 0,
		melee: [],
		ranged: [],
		special: [],
		weapons: [],
		volume: object.volume,
		footprint: object.id === TREE_LARGE_TYPE ? TREE_LARGE_FOOTPRINT : 1,
		scale: object.scale,
		neutral: true,
	};
}

/**
 * @param {unknown} data
 * @returns {FieldObject[]}
 */
function parseObjectConfig(data) {
	if (!data || typeof data !== 'object' || !Array.isArray(/** @type {{objects?: unknown}} */ (data).objects)) {
		throw new Error('Конфиг объектов: нужен объект с массивом objects');
	}
	const rawObjects = /** @type {unknown[]} */ (/** @type {{objects: unknown[]}} */ (data).objects);
	if (rawObjects.length === 0) {
		throw new Error('Конфиг объектов пуст');
	}
	/** @type {Set<string>} */
	const ids = new Set();
	/** @type {FieldObject[]} */
	const objects = [];
	for (let index = 0; index < rawObjects.length; index++) {
		const object = parseObject(rawObjects[index], index);
		if (ids.has(object.id)) throw new Error(`Конфиг объектов: id «${object.id}» повторяется`);
		ids.add(object.id);
		objects.push(object);
	}
	for (const required of [...TREE_SMALL_TYPES, ...TREE_OLD_TYPES, TREE_LARGE_TYPE]) {
		if (!ids.has(required)) throw new Error(`Конфиг объектов: нет типа ${required}`);
	}
	return objects;
}

/**
 * @param {unknown} raw
 * @param {number} index
 * @returns {FieldObject}
 */
function parseObject(raw, index) {
	const path = `objects[${index}]`;
	const source = objectAt(raw, path);
	for (const key of Object.keys(source)) {
		if (!OBJECT_FIELDS.has(key)) throw new Error(`${path}: поле «${key}» объекту не принадлежит`);
	}
	const scale = requireNumber(source.scale, `${path}.scale`, 0);
	if (scale <= 0) throw new Error(`${path}.scale: нужно число больше 0`);
	return {
		id: requireString(source.id, `${path}.id`, /^[a-z][a-z0-9_]*$/),
		...(source.spriteSet === undefined ? {} : { spriteSet: requireString(source.spriteSet, `${path}.spriteSet`, /^[a-z][a-z0-9_]*$/) }),
		name: requireLocalized(source.name, `${path}.name`),
		description: requireLocalized(source.description, `${path}.description`),
		body: requireString(source.body, `${path}.body`, /^[a-z]+$/),
		volume: requireInt(source.volume, `${path}.volume`, 1),
		scale,
	};
}

/**
 * @param {unknown} value
 * @param {string} path
 * @returns {Record<string, unknown>}
 */
function objectAt(value, path) {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		throw new Error(`${path}: нужен объект`);
	}
	return /** @type {Record<string, unknown>} */ (value);
}

/**
 * @param {unknown} value
 * @param {string} path
 * @returns {LocalizedText}
 */
function requireLocalized(value, path) {
	const source = objectAt(value, path);
	/** @type {LocalizedText} */
	const text = { ru: '', en: '' };
	for (const locale of LOCALES) {
		text[locale] = requireString(source[locale], `${path}.${locale}`);
	}
	return text;
}

/**
 * @param {unknown} value
 * @param {string} path
 * @param {RegExp} [pattern]
 * @returns {string}
 */
function requireString(value, path, pattern) {
	if (typeof value !== 'string' || value.length === 0) throw new Error(`${path}: нужна непустая строка`);
	if (pattern && !pattern.test(value)) throw new Error(`${path}: строка «${value}» не подходит`);
	return value;
}

/**
 * @param {unknown} value
 * @param {string} path
 * @param {number} min
 * @returns {number}
 */
function requireInt(value, path, min) {
	if (typeof value !== 'number' || !Number.isInteger(value)) throw new Error(`${path}: нужно целое число`);
	if (value < min) throw new Error(`${path}: нужно не меньше ${min}`);
	return value;
}

/**
 * @param {unknown} value
 * @param {string} path
 * @param {number} min
 * @returns {number}
 */
function requireNumber(value, path, min) {
	if (typeof value !== 'number' || Number.isNaN(value)) throw new Error(`${path}: нужно число`);
	if (value < min) throw new Error(`${path}: нужно не меньше ${min}`);
	return value;
}
