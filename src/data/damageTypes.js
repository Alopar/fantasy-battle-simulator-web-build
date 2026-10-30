/**
 * Типы урона. Id, названия и описания читаются из config/damageTypes.json
 * (loadDamageTypeConfig). Оружие хранит id в поле damageType.
 *
 * На формулу попадания тип пока не влияет: броня вычитается из урона оружия,
 * срабатывание уже наложенного яда идёт мимо брони. Тип записан на оружии.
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
 * @property {LocalizedText} name Название.
 * @property {LocalizedText} description Что это за урон.
 */

const CONFIG_URL = new URL('../../config/damageTypes.json', import.meta.url);
const LOCALES = ['ru', 'en'];
const DAMAGE_TYPE_FIELDS = new Set(['id', 'name', 'description']);

/** Колющий: пронзает. Копья, ножи, стрелы, укусы. */
export const DAMAGE_PIERCING = 'piercing';
/** Рубящий: рассекает. Мечи, секиры, когти. */
export const DAMAGE_SLASHING = 'slashing';
/** Дробящий: дробит. Тяжёлый удар. */
export const DAMAGE_BLUDGEONING = 'bludgeoning';
/** Ядовитый. Дыхание наносит его сразу. Периодический урон яда — отдельная система эффекта. */
export const DAMAGE_POISON = 'poison';
/** Типы, без которых каталог не считается собранным. На них ссылается оружие. */
const REQUIRED_IDS = [DAMAGE_PIERCING, DAMAGE_SLASHING, DAMAGE_BLUDGEONING, DAMAGE_POISON];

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

/**
 * @param {unknown} data
 * @returns {DamageType[]}
 */
function parseDamageTypeConfig(data) {
	if (!data || typeof data !== 'object' || Array.isArray(data)) {
		throw new Error('Конфиг типов урона: нужен объект');
	}
	const source = /** @type {Record<string, unknown>} */ (data);
	for (const key of Object.keys(source)) {
		if (key !== 'damageTypes') throw new Error(`Конфиг типов урона: поле «${key}» не используется`);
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
	return {
		id: requireString(source.id, `${path}.id`, /^[a-z][a-z0-9_]*$/),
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
