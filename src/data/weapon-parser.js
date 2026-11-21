/** Pure weapon parser with explicit catalog lookups. */
/** @typedef {import('./units.js').LocalizedText} LocalizedText */
/** @typedef {import('./units.js').UnitType} UnitType */
/** @typedef {import('./weapons.js').Weapon} Weapon */
/** @typedef {import('./weapons.js').WeaponEffectGrant} WeaponEffectGrant */
const LOCALES = ['ru', 'en'];
const KINDS = new Set(['melee', 'ranged', 'breath']);
/** @param {{damageTypeById: Function, effectById: Function, weaponTypeById: Function}} dependencies */
export function createWeaponParser({damageTypeById, effectById, weaponTypeById}) {
 return {parseConfig, parseWeapon};
function parseConfig(data) {
	if (!data || typeof data !== 'object' || !Array.isArray(/** @type {{weapons?: unknown}} */ (data).weapons)) {
		throw new Error('Конфиг оружия: нужен объект с массивом weapons');
	}
	const raw = /** @type {unknown[]} */ (/** @type {{weapons: unknown[]}} */ (data).weapons);
	if (raw.length === 0) throw new Error('Конфиг оружия пуст');
	/** @type {Set<string>} */
	const ids = new Set();
	return raw.map((item, index) => {
		const weapon = parseWeapon(item, index);
		if (ids.has(weapon.id)) throw new Error(`Конфиг оружия: id «${weapon.id}» повторяется`);
		ids.add(weapon.id);
		return weapon;
	});
}

/**
 * @param {unknown} raw
 * @param {number} index
 * @returns {Weapon}
 */
function parseWeapon(raw, index) {
	const path = `weapons[${index}]`;
	const source = objectAt(raw, path);
	const id = requireString(source.id, `${path}.id`, /^[a-z][a-z0-9_]*$/);
	const type = requireString(source.type, `${path}.type`, /^[a-z][a-z0-9_]*$/);
	try { weaponTypeById(type); } catch { throw new Error(`${path}.type: неизвестный тип оружия «${type}»`); }
	const kind = requireString(source.kind, `${path}.kind`);
	if (!KINDS.has(kind)) throw new Error(`${path}.kind: неизвестный вид «${kind}»`);
	/** @type {Weapon} */
	const weapon = {
		id,
		type,
		name: requireLocalized(source.name, `${path}.name`),
		description: requireLocalized(source.description, `${path}.description`),
		kind: /** @type {'melee' | 'ranged' | 'breath'} */ (kind),
		damageMin: requireInt(source.damageMin, `${path}.damageMin`, 0),
		damageMax: requireInt(source.damageMax, `${path}.damageMax`, 0),
		damageType: requireDamageType(source.damageType, `${path}.damageType`),
		attackTurns: requireInt(source.attackTurns, `${path}.attackTurns`, 1),
	};
	if (weapon.damageMax < weapon.damageMin) {
		throw new Error(`${path}: damageMax меньше damageMin`);
	}
	if (source.poisonTicks !== undefined) {
		throw new Error(`${path}: поле poisonTicks заменено списком effects`);
	}
	const effects = parseEffects(source.effects, `${path}.effects`);
	if (effects) weapon.effects = effects;
	if (kind === 'ranged') {
		weapon.range = requireInt(source.range, `${path}.range`, 2);
		weapon.ammo = requireInt(source.ammo, `${path}.ammo`, 0);
	} else if (kind === 'breath') {
		weapon.range = requireInt(source.range, `${path}.range`, 1);
		weapon.angle = requireInt(source.angle, `${path}.angle`, 1);
		if (weapon.angle > 360) throw new Error(`${path}.angle: нужно не больше 360`);
		if (source.ammo !== undefined) throw new Error(`${path}: у дыхания нет боезапаса`);
	} else {
		if (source.range !== undefined) throw new Error(`${path}: дальность только у дальнего оружия`);
		if (source.ammo !== undefined) throw new Error(`${path}: боезапас только у дальнего оружия`);
	}
	return weapon;
}

/**
 * Список эффектов попадания. Запись с числом — «poison:10», без числа — «poison».
 * Число разрешено только эффекту с полем value и только внутри его диапазона.
 * @param {unknown} raw
 * @param {string} path
 * @returns {WeaponEffectGrant[] | undefined}
 */
function parseEffects(raw, path) {
	if (raw === undefined) return undefined;
	if (!Array.isArray(raw)) throw new Error(`${path}: нужен список`);
	if (raw.length === 0) throw new Error(`${path}: пустой список`);
	/** @type {Set<string>} */
	const ids = new Set();
	return raw.map((item, index) => {
		const text = requireString(item, `${path}[${index}]`);
		const split = text.indexOf(':');
		const id = split < 0 ? text : text.slice(0, split);
		const rest = split < 0 ? '' : text.slice(split + 1);
		if (!/^[a-z][a-z0-9_]*$/.test(id)) throw new Error(`${path}[${index}]: строка «${text}» не подходит`);
		if (ids.has(id)) throw new Error(`${path}: эффект «${id}» повторяется`);
		ids.add(id);
		let effect;
		try {
			effect = effectById(id);
		} catch {
			throw new Error(`${path}: неизвестный эффект «${id}»`);
		}
		/** @type {WeaponEffectGrant} */
		const grant = { id, index: effect.index };
		if (effect.value) {
			if (!/^[1-9]\d*$/.test(rest)) {
				throw new Error(`${path}: эффекту «${id}» нужно число, запись вида «${id}:10»`);
			}
			const amount = Number(rest);
			if (amount < effect.value.min || amount > effect.value.max) {
				throw new Error(`${path}: число эффекта «${id}» от ${effect.value.min} до ${effect.value.max}`);
			}
			grant.amount = amount;
		} else if (split >= 0) {
			throw new Error(`${path}: эффект «${id}» не принимает число`);
		}
		return grant;
	});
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
 * @returns {string}
 */
function requireDamageType(value, path) {
	const id = requireString(value, path, /^[a-z][a-z0-9_]*$/);
	try {
		damageTypeById(id);
	} catch {
		throw new Error(`${path}: неизвестный тип урона «${id}»`);
	}
	return id;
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

}
