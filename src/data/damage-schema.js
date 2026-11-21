/** Stable combat identifiers, shared by runtime and editors without loading catalogs. */
export const DAMAGE_GROUPS = Object.freeze(['physical', 'natural', 'mystic']);
export const DAMAGE_TYPE_GROUPS = Object.freeze({
	piercing: 'physical', slashing: 'physical', bludgeoning: 'physical', force: 'physical',
	fire: 'natural', lightning: 'natural', poison: 'natural', acid: 'natural',
	psychic: 'mystic', magical: 'mystic', necrotic: 'mystic', divine: 'mystic',
});
const TARGETS = new Set([...DAMAGE_GROUPS, ...Object.keys(DAMAGE_TYPE_GROUPS)]);

/**
 * Percentages by group or type. Negative resistance is vulnerability.
 * @typedef {{resistance?: Record<string, number>, avoidance?: Record<string, number>, immunity?: Record<string, boolean>}} DamageModifiers
 */

/** @param {unknown} raw @param {string} path @returns {DamageModifiers | undefined} */
export function parseDamageModifiers(raw, path) {
	if (raw === undefined) return undefined;
	const object = (value, at) => {
		if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${at}: нужен объект`);
		return value;
	};
	const source = object(raw, path);
	const result = {};
	for (const [stat, entries] of Object.entries(source)) {
		if (!['resistance', 'avoidance', 'immunity'].includes(stat)) throw new Error(`${path}.${stat}: неизвестный модификатор урона`);
		result[stat] = {};
		for (const [target, value] of Object.entries(object(entries, `${path}.${stat}`))) {
			if (!TARGETS.has(target)) throw new Error(`${path}.${stat}.${target}: неизвестная группа или тип урона`);
			if (stat === 'immunity') {
				if (typeof value !== 'boolean') throw new Error(`${path}.${stat}.${target}: нужно true или false`);
				result[stat][target] = value;
				continue;
			}
			// Signed additions let traits/effects remove existing avoidance as well.
			if (typeof value !== 'number' || !Number.isFinite(value) || value < -100 || value > 100) {
				throw new Error(`${path}.${stat}.${target}: нужен процент от -100 до 100`);
			}
			result[stat][target] = value;
		}
	}
	return result;
}
