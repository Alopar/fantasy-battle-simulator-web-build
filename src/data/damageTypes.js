/**
 * Типы урона. Id, названия и описания читаются из config/damageTypes.json
 * (loadDamageTypeConfig). Оружие хранит id в поле damageType.
 *
 * Тип и его группа определяют сопротивление и избегание (core/damage.js).
 * Броня зависит от способа нанесения: оружие учитывает её, периодический яд обходит.
 * Периодический урон частиц не рождает — это правило проигрывания, не свойство типа.
 */

/**
 * Текст на русском и английском.
 * @typedef {object} LocalizedText
 * @property {string} ru
 * @property {string} en
 */

/**
 * @typedef {object} DamageType
 * @property {string} id Ключ типа. Его пишет оружие в поле damageType.
 * @property {'physical'|'natural'|'mystic'} group Группа для общих модификаторов.
 * @property {string} color Основной цвет в формате #RRGGBB для текста, иконок и эффектов.
 * @property {string[]} [palette] Дополнительные цвета для многоцветного оформления.
 * @property {LocalizedText} name Название.
 * @property {LocalizedText} description Что это за урон.
 */

import { DAMAGE_GROUPS, DAMAGE_TYPE_GROUPS } from './damage-schema.js';

const CONFIG_URL = new URL('../../config/damageTypes.json', import.meta.url);
const LOCALES = ['ru', 'en'];
const DAMAGE_TYPE_FIELDS = new Set(['id', 'group', 'name', 'description', 'color', 'palette']);

/** Колющий: пронзает. Копья, ножи, стрелы, укусы. */
export const DAMAGE_PIERCING = 'piercing';
/** Рубящий: рассекает. Мечи, секиры, когти. */
export const DAMAGE_SLASHING = 'slashing';
/** Дробящий: дробит. Тяжёлый удар. */
export const DAMAGE_BLUDGEONING = 'bludgeoning';
/** Ядовитый. Дыхание наносит его сразу. Периодический урон яда — отдельная система эффекта. */
export const DAMAGE_POISON = 'poison';
/** Полный набор типов конечной игры. */
const REQUIRED_IDS = Object.keys(DAMAGE_TYPE_GROUPS);
/** @type {DamageType[]} */
export const DAMAGE_TYPE_LIST = [];
/** @type {{id:string, name:LocalizedText, color:string}[]} */
export const DAMAGE_GROUP_LIST = [];

/** @type {Map<string, DamageType>} */
const damageTypesById = new Map();

let loaded = false;

/**
 * Загружает config/damageTypes.json. Повторный вызов ничего не делает.
 * Вызывается из loadWeaponConfig до разбора оружия: оружие ссылается на тип урона.
 * @returns {Promise<void>}
 */
export async function loadDamageTypeConfig() {
	if (loaded) return;
	const response = await fetch(CONFIG_URL);
	if (!response.ok) {
		throw new Error(`Не удалось загрузить конфиг типов урона (${response.status})`);
	}
	let data;
	try {
		data = await response.json();
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new Error(`Конфиг типов урона не разбирается: ${message}`);
	}
	const types = parseDamageTypeConfig(data);
	damageTypesById.clear();
	DAMAGE_TYPE_LIST.splice(0, DAMAGE_TYPE_LIST.length, ...types);
	DAMAGE_GROUP_LIST.splice(0, DAMAGE_GROUP_LIST.length, ...data.groups);
	for (const type of types) damageTypesById.set(type.id, type);
	loaded = true;
}

/**
 * @param {string} id
 * @returns {DamageType}
 */
export function damageTypeById(id) {
	const type = damageTypesById.get(id);
	if (!type) throw new Error(`Неизвестный тип урона: ${id}`);
	return type;
}

/** Shared group presentation metadata, including its canonical CSS hex color. */
export function damageGroupById(id) {
	const group = DAMAGE_GROUP_LIST.find(group => group.id === id);
	if (!group) throw new Error(`Неизвестная группа урона: ${id}`);
	return group;
}

function requireColor(value, path) {
	return requireString(value, path, /^#[0-9a-fA-F]{6}$/);
}

/**
 * @param {unknown} data
 * @returns {DamageType[]}
 */
export function parseDamageTypeConfig(data) {
	if (!data || typeof data !== 'object' || Array.isArray(data)) {
		throw new Error('Конфиг типов урона: нужен объект');
	}
	const source = /** @type {Record<string, unknown>} */ (data);
	for (const key of Object.keys(source)) {
		if (key !== 'damageTypes' && key !== 'groups') throw new Error(`Конфиг типов урона: поле «${key}» не используется`);
	}
	if (!Array.isArray(source.groups) || source.groups.length !== DAMAGE_GROUPS.length) throw new Error('Типы урона: нужны три группы');
	const groups = new Set();
	for (const group of source.groups) {
		const item = objectAt(group, 'groups');
		if (!DAMAGE_GROUPS.includes(item.id) || groups.has(item.id)) throw new Error('Типы урона: неизвестная или повторная группа');
		if (Object.keys(item).some(key => !['id', 'name', 'color'].includes(key))) throw new Error('Типы урона: неизвестное поле группы');
		requireLocalized(item.name, `groups.${item.id}.name`);
		requireColor(item.color, `groups.${item.id}.color`);
		groups.add(item.id);
	}
	if (!Array.isArray(source.damageTypes)) throw new Error('Конфиг типов урона: нужен массив damageTypes');
	if (source.damageTypes.length === 0) throw new Error('Конфиг типов урона пуст');
	/** @type {Set<string>} */
	const ids = new Set();
	const types = source.damageTypes.map((item, index) => {
		const type = parseDamageType(item, index);
		if (ids.has(type.id)) throw new Error(`Конфиг типов урона: id «${type.id}» повторяется`);
		ids.add(type.id);
		return type;
	});
	for (const id of REQUIRED_IDS) {
		if (!ids.has(id)) throw new Error(`Конфиг типов урона: нет типа ${id}`);
	}
	if (types.length !== REQUIRED_IDS.length) throw new Error('Типы урона: нужны ровно 12 типов');
	return types;
}

/**
 * @param {unknown} raw
 * @param {number} index
 * @returns {DamageType}
 */
function parseDamageType(raw, index) {
	const path = `damageTypes[${index}]`;
	const source = objectAt(raw, path);
	for (const key of Object.keys(source)) {
		if (!DAMAGE_TYPE_FIELDS.has(key)) throw new Error(`${path}: поле «${key}» типу урона не принадлежит`);
	}
	if (!Object.hasOwn(DAMAGE_TYPE_GROUPS, source.id) || DAMAGE_TYPE_GROUPS[source.id] !== source.group) {
		throw new Error(`${path}: неизвестный тип или неверная группа урона`);
	}
	if (source.palette !== undefined && (!Array.isArray(source.palette) || source.palette.length === 0)) {
		throw new Error(`${path}.palette: нужен непустой список цветов`);
	}
	return {
		id: requireString(source.id, `${path}.id`, /^[a-z][a-z0-9_]*$/),
		group: source.group,
		color: requireColor(source.color, `${path}.color`),
		...(source.palette === undefined ? {} : { palette: source.palette.map((color, i) => requireColor(color, `${path}.palette[${i}]`)) }),
		name: requireLocalized(source.name, `${path}.name`),
		description: requireLocalized(source.description, `${path}.description`),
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
