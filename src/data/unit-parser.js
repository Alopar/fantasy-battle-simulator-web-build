/** Pure unit parser. Dependencies are explicit; importing does not load game state. */
import { PYROMANCY_LEVELS, grantedSpells } from './spell-grants.js';
import { parseDamageModifiers } from './damage-schema.js';
export const ARMOR_MAX = 5;
/** @typedef {import('./units.js').LocalizedText} LocalizedText */
/** @typedef {import('./units.js').UnitType} UnitType */
/** @typedef {import('./weapons.js').Weapon} Weapon */
/** @typedef {import('./weapons.js').WeaponEffectGrant} WeaponEffectGrant */
const LOCALES = ['ru', 'en'];
const SLOT_KIND = { melee: 'melee', ranged: 'ranged', special: 'breath' };
const FLAG_FIELDS = ['officer', 'meleeSprites', 'riderSprites', 'attackless', 'rider', 'mount', 'archived', 'nonRecruitable', 'noCorpse'];
const TRAIT_FAST = 'fast', TRAIT_SLOW = 'slow';
/** @param {{weaponById: Function, traitById: Function, spellById?: Function}} dependencies */
export function createUnitParser({weaponById, traitById, spellById, spellList = []}) {
 return {parseConfig, parseUnit};
function parseConfig(data) {
	if (!data || typeof data !== 'object' || !Array.isArray(/** @type {{units?: unknown}} */ (data).units)) {
		throw new Error('Конфиг юнитов: нужен объект с массивом units');
	}
	const rawUnits = /** @type {unknown[]} */ (/** @type {{units: unknown[]}} */ (data).units);
	if (rawUnits.length === 0) {
		throw new Error('Конфиг юнитов пуст');
	}
	/** @type {Set<string>} */
	const ids = new Set();
	/** @type {UnitType[]} */
	const units = [];
	for (let index = 0; index < rawUnits.length; index++) {
		const unit = parseUnit(rawUnits[index], index);
		if (ids.has(unit.id)) throw new Error(`Конфиг юнитов: id «${unit.id}» повторяется`);
		ids.add(unit.id);
		units.push(unit);
	}
	for (const required of ['horse']) {
		if (!ids.has(required)) throw new Error(`Конфиг юнитов: нет типа ${required}`);
	}
	return units;
}

/**
 * @param {unknown} raw
 * @param {number} index
 * @returns {UnitType}
 */
function parseUnit(raw, index) {
	const path = `units[${index}]`;
	const source = objectAt(raw, path);
	const id = requireString(source.id, `${path}.id`, /^[a-z][a-z0-9_]*$/);
	/** @type {UnitType} */
	const unit = {
		id,
		name: requireLocalized(source.name, `${path}.name`),
		description: requireLocalized(source.description, `${path}.description`),
		body: requireString(source.body, `${path}.body`, /^[a-z]+$/),
		hp: requireInt(source.hp, `${path}.hp`, 0),
		armor: requireArmor(source.armor, `${path}.armor`),
		melee: parseWeaponList(source.melee, `${path}.melee`, 'melee'),
		ranged: parseWeaponList(source.ranged, `${path}.ranged`, 'ranged'),
		special: parseWeaponList(source.special, `${path}.special`, 'special', true),
		volume: requireInt(source.volume, `${path}.volume`, 1),
		scale: requireNumber(source.scale, `${path}.scale`, 0),
	};
	unit.weapons = [...unit.melee, ...unit.ranged, ...unit.special];
	if (source.spells !== undefined && !Array.isArray(source.spells)) throw new Error(`${path}.spells: нужен список ID`);
	const spellIds = source.spells ?? [];
	const seenSpells = new Set();
	unit.spells = spellIds.map(id => {
		if (typeof id !== 'string' || seenSpells.has(id)) throw new Error(`${path}.spells: неверный или повторный ID`);
		seenSpells.add(id);
		try { return spellById(id); } catch { throw new Error(`${path}.spells: неизвестное заклинание «${id}»`); }
	});
	if (source.damageModifiers !== undefined) unit.damageModifiers = parseDamageModifiers(source.damageModifiers, `${path}.damageModifiers`);
	if (source.spriteSet !== undefined) unit.spriteSet = requireString(source.spriteSet, `${path}.spriteSet`, /^[a-z][a-z0-9_]*$/);
	if (source.meleeSprites && source.riderSprites) throw new Error(`${path}: только один дополнительный комплект`);
	if (unit.scale <= 0) throw new Error(`${path}.scale: нужно число больше 0`);
	const traits = parseTraits(source.traits, `${path}.traits`);
	if (traits) unit.traits = traits;
	unit.spells = [...new Map([...unit.spells, ...grantedSpells(traits, spellList)].map(spell => [spell.id, spell])).values()];
	if (source.footprint !== undefined) {
		unit.footprint = requireInt(source.footprint, `${path}.footprint`, 1);
	}
	for (const field of FLAG_FIELDS) {
		if (source[field] === undefined) continue;
		if (source[field] !== true && source[field] !== false) {
			throw new Error(`${path}.${field}: нужно true или false`);
		}
		if (source[field] === true) unit[field] = true;
	}
	return unit;
}

/**
 * Список id оружия. Вид каждой записи должен совпадать со слотом: melee, ranged или breath для special.
 * @param {unknown} raw
 * @param {string} path
 * @param {'melee' | 'ranged' | 'special'} slot
 * @param {boolean} [optional] special можно не писать: это пустой список.
 * @returns {Weapon[]}
 */
function parseWeaponList(raw, path, slot, optional = false) {
	if (raw === undefined && optional) return [];
	if (!Array.isArray(raw)) throw new Error(`${path}: нужен список id оружия`);
	const kind = SLOT_KIND[slot];
	/** @type {Set<string>} */
	const ids = new Set();
	return raw.map((item, index) => {
		const id = requireString(item, `${path}[${index}]`, /^[a-z][a-z0-9_]*$/);
		if (ids.has(id)) throw new Error(`${path}: оружие «${id}» повторяется`);
		ids.add(id);
		let weapon;
		try {
			weapon = weaponById(id);
		} catch {
			throw new Error(`${path}: неизвестное оружие «${id}»`);
		}
		if (weapon.kind !== kind) {
			throw new Error(`${path}: «${id}» имеет вид ${weapon.kind}, здесь нужен ${kind}`);
		}
		return weapon;
	});
}

/**
 * @param {unknown} raw
 * @param {string} path
 * @returns {string[] | undefined}
 */
function parseTraits(raw, path) {
	if (raw === undefined) return undefined;
	if (!Array.isArray(raw)) throw new Error(`${path}: нужен список`);
	/** @type {string[]} */
	const traits = [];
	for (let index = 0; index < raw.length; index++) {
		const id = requireString(raw[index], `${path}[${index}]`, /^[a-z][a-z0-9_]*$/);
		try {
			traitById(id);
		} catch {
			throw new Error(`${path}: неизвестная черта «${id}»`);
		}
		if (traits.includes(id)) throw new Error(`${path}: черта «${id}» повторяется`);
		traits.push(id);
	}
	if (traits.includes(TRAIT_FAST) && traits.includes(TRAIT_SLOW)) {
		throw new Error(`${path}: черты Быстрый и Медленный вместе`);
	}
	if (traits.filter(id => Object.hasOwn(PYROMANCY_LEVELS, id)).length > 1) throw new Error(`${path}: допустим только один уровень пиромантии`);
	return traits.length > 0 ? traits : undefined;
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
 * Броня типа: целое от 0 до ARMOR_MAX.
 * @param {unknown} value
 * @param {string} path
 * @returns {number}
 */
function requireArmor(value, path) {
	const armor = requireInt(value, path, 0);
	if (armor > ARMOR_MAX) throw new Error(`${path}: нужно не больше ${ARMOR_MAX}`);
	return armor;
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
	if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${path}: нужно число`);
	if (value < min) throw new Error(`${path}: нужно не меньше ${min}`);
	return value;
}

}
