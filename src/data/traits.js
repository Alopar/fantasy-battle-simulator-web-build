/**
 * Черты типов. Id, названия и описания читаются из config/traits.json
 * при запуске (loadTraitConfig). Тип юнита хранит только id в поле traits.
 *
 * Поведение пока в core/battle.js, а не в этом конфиге. Бой знает черты:
 * fast — шаг каждый тик хода, slow — один шаг за ход, pushing — расталкивание союзников,
 * juggernaut — снос малых деревьев полноразмерными юнитами. Новая запись в конфиге
 * даёт id, на который можно сослаться, но шаг от неё не меняется, пока бой её не учитывает.
 * Необязательные damageModifiers работают для любой черты без отдельного кода боя.
 */

/**
 * Текст на русском и английском.
 * @typedef {object} LocalizedText
 * @property {string} ru
 * @property {string} en
 */

/**
 * @typedef {object} Trait
 * @property {string} id Ключ черты. На него ссылается поле traits в config/units.json.
 * @property {LocalizedText} name Название.
 * @property {LocalizedText} description Описание правила. Самого правила в конфиге нет: его считает бой.
 * @property {import('./damage-schema.js').DamageModifiers} [damageModifiers] Добавки к сопротивлениям и избеганию.
 */

import { parseDamageModifiers } from './damage-schema.js';
const CONFIG_URL = new URL('../../config/traits.json', import.meta.url);
const LOCALES = ['ru', 'en'];
const TRAIT_FIELDS = new Set(['id', 'name', 'description', 'damageModifiers']);
/** Черты, без которых расчёт боя не запускается: их id зашиты в core/battle.js. */
const REQUIRED_IDS = ['fast', 'slow', 'pushing', 'juggernaut'];

/** Черта «Быстрый»: шаг каждый тик хода. Без черты шаг один раз за половину хода, то есть два раза за ход. */
export const TRAIT_FAST = 'fast';
/** Черта «Медленный»: один шаг за ход. Прошедший удар этот шаг отменяет. */
export const TRAIT_SLOW = 'slow';
/** Черта «Толкающий»: расталкивает обычных союзников при движении. */
export const TRAIT_PUSHING = 'pushing';
/** Черта «Джаггернаут»: полноразмерный юнит сносит малые деревья при шаге. */
export const TRAIT_JUGGERNAUT = 'juggernaut';

/** @type {Map<string, Trait>} */
const traitsById = new Map();

let loaded = false;

/**
 * Загружает config/traits.json. Повторный вызов ничего не делает.
 * Вызывается из loadUnitConfig до разбора типов.
 * @returns {Promise<void>}
 */
export async function loadTraitConfig() {
	if (loaded) return;
	const response = await fetch(CONFIG_URL);
	if (!response.ok) {
		throw new Error(`Не удалось загрузить конфиг черт (${response.status})`);
	}
	let data;
	try {
		data = await response.json();
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new Error(`Конфиг черт не разбирается: ${message}`);
	}
	const traits = parseTraitConfig(data);
	traitsById.clear();
	for (const trait of traits) traitsById.set(trait.id, trait);
	loaded = true;
}

/**
 * @param {string} id
 * @returns {Trait}
 */
export function traitById(id) {
	const trait = traitsById.get(id);
	if (!trait) throw new Error(`Неизвестная черта: ${id}`);
	return trait;
}

/**
 * @param {unknown} data
 * @returns {Trait[]}
 */
export function parseTraitConfig(data) {
	if (!data || typeof data !== 'object' || !Array.isArray(/** @type {{traits?: unknown}} */ (data).traits)) {
		throw new Error('Конфиг черт: нужен объект с массивом traits');
	}
	const raw = /** @type {unknown[]} */ (/** @type {{traits: unknown[]}} */ (data).traits);
	if (raw.length === 0) throw new Error('Конфиг черт пуст');
	/** @type {Set<string>} */
	const ids = new Set();
	const traits = raw.map((item, index) => {
		const trait = parseTrait(item, index);
		if (ids.has(trait.id)) throw new Error(`Конфиг черт: id «${trait.id}» повторяется`);
		ids.add(trait.id);
		return trait;
	});
	for (const id of REQUIRED_IDS) {
		if (!ids.has(id)) throw new Error(`Конфиг черт: нет черты ${id}, её ждёт бой`);
	}
	return traits;
}

/**
 * @param {unknown} raw
 * @param {number} index
 * @returns {Trait}
 */
function parseTrait(raw, index) {
	const path = `traits[${index}]`;
	const source = objectAt(raw, path);
	for (const key of Object.keys(source)) {
		if (!TRAIT_FIELDS.has(key)) throw new Error(`${path}: поле «${key}» черте не принадлежит`);
	}
	return {
		id: requireString(source.id, `${path}.id`, /^[a-z][a-z0-9_]*$/),
		name: requireLocalized(source.name, `${path}.name`),
		description: requireLocalized(source.description, `${path}.description`),
		...(source.damageModifiers === undefined ? {} : { damageModifiers: parseDamageModifiers(source.damageModifiers, `${path}.damageModifiers`) }),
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
