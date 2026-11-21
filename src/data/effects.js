/**
 * Эффекты на отдельных юнитах. Эффекты поля боя — в battlefield-effects.js.
 * Id, название, описание и входные параметры читаются из config/effects.json
 * (loadEffectConfig). Оружие ссылается на эффект строкой в своём поле effects.
 *
 * Система — правило в core/battle.js. В конфиге её нет: эффект только называет её id.
 * Id зашиты здесь. Сейчас это poison: в начале хода 1 урон мимо брони и минус 1 к счётчику.
 * damage_modifier: бессрочный баф/дебаф по умолчанию; явное число задаёт оставшиеся ходы. Модификатор действует один раз,
 * независимо от величины счётчика. Оба вида могут иметь damageModifiers.
 * Этот тик частиц не рождает, в проигрывании остаётся зелёная вспышка.
 * Поле value — входное число. Оружие пишет «poison:10». Эффект без value оружие пишет «poison».
 */

/**
 * Текст на русском и английском.
 * @typedef {object} LocalizedText
 * @property {string} ru
 * @property {string} en
 */

/**
 * @typedef {object} EffectValue
 * @property {number} min Нижняя граница числа, которое оружие передаёт эффекту.
 * @property {number} max Верхняя граница счётчика на юните и числа в одной записи оружия.
 */

/**
 * @typedef {object} Effect
 * @property {string} id Ключ эффекта. Его пишет оружие в поле effects.
 * @property {LocalizedText} name Название.
 * @property {LocalizedText} description Описание входного параметра.
 * @property {string} system Id системы из кода боя.
 * В состоянии боя -1 означает бессрочный эффект, 0 — отсутствие, положительное число — срок.
 * @property {number} index Порядковый номер в массиве effects. По нему бой держит счётчик на юните.
 * @property {EffectValue} [value] Если есть, оружие обязано передать число в этом диапазоне.
 * @property {import('./damage-schema.js').DamageModifiers} [damageModifiers] Добавки, пока счётчик эффекта положителен.
 */

import { DAMAGE_TYPE_GROUPS, parseDamageModifiers } from './damage-schema.js';
const CONFIG_URL = new URL('../../config/effects.json', import.meta.url);
const LOCALES = ['ru', 'en'];
/** Система отравления. Правило считает core/battle.js. */
export const SYSTEM_POISON = 'poison';
/** Buff/debuff modifiers are indefinite by default; an explicit value supplies a timed exception. */
export const SYSTEM_DAMAGE_MODIFIER = 'damage_modifier';
/** Id систем, которые понимает бой. Другое значение в поле system конфиг не примет. */
export const SYSTEM_BURNING = 'burning';
const SYSTEM_IDS = new Set([SYSTEM_POISON, SYSTEM_DAMAGE_MODIFIER, SYSTEM_BURNING]);
/** Этим системам на вход нужно число: у эффекта обязано быть поле value. */
export const PERMANENT_EFFECT = -1;
export const isEffectActive = value => value === PERMANENT_EFFECT || value > 0;
const SYSTEM_NEEDS_VALUE = new Set([SYSTEM_POISON, SYSTEM_BURNING]);
const EFFECT_FIELDS = new Set(['id', 'system', 'name', 'description', 'value', 'damageModifiers', 'damage', 'damageType']);
const VALUE_FIELDS = new Set(['min', 'max']);
/** Число эффекта лежит в этом диапазоне. Так устроен счётчик на юните. */
const VALUE_MIN = 1;
const VALUE_MAX = 999;

/** @type {Map<string, Effect>} */
const effectsById = new Map();

/**
 * Эффекты в порядке конфига. Пуст до loadEffectConfig. Индекс в массиве — Effect.index.
 * @type {Effect[]}
 */
export const EFFECT_LIST = [];

let loaded = false;

/**
 * Загружает config/effects.json. Повторный вызов ничего не делает.
 * Вызывается из loadWeaponConfig до разбора оружия: оружие ссылается на эффекты.
 * @returns {Promise<void>}
 */
export async function loadEffectConfig() {
	if (loaded) return;
	const response = await fetch(CONFIG_URL);
	if (!response.ok) {
		throw new Error(`Не удалось загрузить конфиг эффектов (${response.status})`);
	}
	let data;
	try {
		data = await response.json();
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new Error(`Конфиг эффектов не разбирается: ${message}`);
	}
	const effects = parseEffectConfig(data);
	effectsById.clear();
	EFFECT_LIST.length = 0;
	for (const effect of effects) {
		effectsById.set(effect.id, effect);
		EFFECT_LIST.push(effect);
	}
	loaded = true;
}

/**
 * @param {string} id
 * @returns {Effect}
 */
export function effectById(id) {
	const effect = effectsById.get(id);
	if (!effect) throw new Error(`Неизвестный эффект: ${id}`);
	return effect;
}

/**
 * @param {unknown} data
 * @returns {Effect[]}
 */
export function parseEffectConfig(data) {
	if (!data || typeof data !== 'object' || Array.isArray(data)) {
		throw new Error('Конфиг эффектов: нужен объект');
	}
	const source = /** @type {Record<string, unknown>} */ (data);
	for (const key of Object.keys(source)) {
		if (key !== 'effects') throw new Error(`Конфиг эффектов: поле «${key}» не используется`);
	}
	if (!Array.isArray(source.effects)) throw new Error('Конфиг эффектов: нужен массив effects');
	if (source.effects.length === 0) throw new Error('Конфиг эффектов пуст');
	/** @type {Set<string>} */
	const ids = new Set();
	return source.effects.map((item, index) => {
		const effect = parseEffect(item, index);
		if (ids.has(effect.id)) throw new Error(`Конфиг эффектов: id «${effect.id}» повторяется`);
		ids.add(effect.id);
		return effect;
	});
}

/**
 * @param {unknown} raw
 * @param {number} index
 * @returns {Effect}
 */
function parseEffect(raw, index) {
	const path = `effects[${index}]`;
	const source = objectAt(raw, path);
	for (const key of Object.keys(source)) {
		if (!EFFECT_FIELDS.has(key)) throw new Error(`${path}: поле «${key}» эффекту не принадлежит`);
	}
	const id = requireString(source.id, `${path}.id`, /^[a-z][a-z0-9_]*$/);
	const system = requireString(source.system, `${path}.system`, /^[a-z][a-z0-9_]*$/);
	if (!SYSTEM_IDS.has(system)) throw new Error(`${path}.system: бой не знает систему «${system}»`);
	/** @type {Effect} */
	const effect = {
		id,
		name: requireLocalized(source.name, `${path}.name`),
		description: requireLocalized(source.description, `${path}.description`),
		system,
		index,
	};
	if (system === SYSTEM_BURNING) {
		effect.damage = requireInt(source.damage, `${path}.damage`, 1);
		if (!Object.hasOwn(DAMAGE_TYPE_GROUPS, source.damageType)) throw new Error(`${path}.damageType: неизвестный тип`);
		effect.damageType = source.damageType;
	}
	if (source.value !== undefined) effect.value = parseValue(source.value, `${path}.value`);
	if (source.damageModifiers !== undefined) effect.damageModifiers = parseDamageModifiers(source.damageModifiers, `${path}.damageModifiers`);
	if (system === SYSTEM_DAMAGE_MODIFIER && !Object.values(effect.damageModifiers ?? {}).some(entries => Object.keys(entries).length > 0)) {
		throw new Error(`${path}: системе damage_modifier нужны непустые damageModifiers`);
	}
	if (SYSTEM_NEEDS_VALUE.has(system)) {
		if (!effect.value) throw new Error(`${path}: системе «${system}» нужно поле value`);
	} else if (effect.value && system !== SYSTEM_DAMAGE_MODIFIER) {
		throw new Error(`${path}: система «${system}» не принимает число`);
	}
	return effect;
}

/**
 * @param {unknown} raw
 * @param {string} path
 * @returns {EffectValue}
 */
function parseValue(raw, path) {
	const source = objectAt(raw, path);
	for (const key of Object.keys(source)) {
		if (!VALUE_FIELDS.has(key)) throw new Error(`${path}: поле «${key}» диапазону не принадлежит`);
	}
	const min = requireInt(source.min, `${path}.min`, VALUE_MIN);
	const max = requireInt(source.max, `${path}.max`, VALUE_MIN);
	if (min > VALUE_MAX) throw new Error(`${path}.min: нужно не больше ${VALUE_MAX}`);
	if (max > VALUE_MAX) throw new Error(`${path}.max: нужно не больше ${VALUE_MAX}`);
	if (max < min) throw new Error(`${path}: max меньше min`);
	return { min, max };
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
