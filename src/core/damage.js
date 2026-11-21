import { DAMAGE_TYPE_GROUPS } from '../data/damage-schema.js';

/** @typedef {import('../data/damage-schema.js').DamageModifiers} DamageModifiers */

/** Combine base stats, traits and active effects without mutating their definitions.
 * @param {(DamageModifiers | undefined)[]} sources
 * @returns {DamageModifiers}
 */
export function combineDamageModifiers(sources) {
	const result = { resistance: {}, avoidance: {}, immunity: {} };
	for (const source of sources) {
		for (const [target, immune] of Object.entries(source?.immunity ?? {})) {
			result.immunity[target] = Boolean(result.immunity[target] || immune);
		}
		for (const stat of ['resistance', 'avoidance']) {
			for (const [target, amount] of Object.entries(source?.[stat] ?? {})) {
				result[stat][target] = (result[stat][target] ?? 0) + amount;
			}
		}
	}
	return result;
}

/** Sum before clamping: a vulnerability can counter a resistance from another source.
 * @param {string} type @param {DamageModifiers} modifiers
 */
export function damageDefenses(type, modifiers) {
	if (!Object.hasOwn(DAMAGE_TYPE_GROUPS, type)) throw new Error(`Неизвестный тип урона: ${type}`);
	const group = DAMAGE_TYPE_GROUPS[type];
	const sum = stat => (modifiers[stat]?.[group] ?? 0) + (modifiers[stat]?.[type] ?? 0);
	return {
		immune: Boolean(modifiers.immunity?.[group] || modifiers.immunity?.[type]),
		resistance: Math.max(-100, Math.min(100, sum('resistance'))),
		avoidance: Math.max(0, Math.min(100, sum('avoidance'))),
	};
}

/** Resolve one damage application. RNG is consumed only for a chance strictly between 0 and 100.
 * Armor policy belongs to the delivery, independently of its damage type and replay event.
 * @param {{amount:number, type:string, armor?:number, bypassArmor?:boolean, canAvoid?:boolean}} hit
 * @param {DamageModifiers} modifiers
 * @param {() => number} random Seeded random float in [0, 1).
 * @returns {{amount:number, outcome:'damage'|'avoided'|'armor'|'resisted'|'immune'|'none'}}
 */
export function resolveDamage(hit, modifiers = {}, random) {
	if (!Number.isFinite(hit.amount) || hit.amount < 0) throw new Error('Урон: нужно конечное неотрицательное число');
	if (hit.amount === 0) return { amount: 0, outcome: 'none' };
	const { resistance, avoidance, immune } = damageDefenses(hit.type, modifiers);
	if (immune) return { amount: 0, outcome: 'immune' };
	if (hit.amount > 0 && hit.canAvoid !== false && (avoidance === 100 || (avoidance > 0 && random() < avoidance / 100))) {
		return { amount: 0, outcome: 'avoided' };
	}
	const armored = Math.max(0, hit.amount - (hit.bypassArmor ? 0 : hit.armor ?? 0));
	if (armored === 0) return { amount: 0, outcome: 'armor' };
	const amount = Math.max(0, Math.round(armored * (1 - resistance / 100)));
	return { amount, outcome: amount > 0 ? 'damage' : 'resisted' };
}
