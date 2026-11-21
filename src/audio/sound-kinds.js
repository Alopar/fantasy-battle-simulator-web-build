/** Pure semantic routing shared by legacy playback and the replay worker. */
export function attackSoundKind(weapon) {
	if (weapon?.type === 'bite') return 'bite';
	if (weapon?.type === 'claws') return 'claw';
	return 'swing';
}
export function impactSoundKind(attacker, target, weapon, blocked) {
 if (target?.body === 'wood') return 'impact_wood';
 if (blocked || (target?.armor ?? 0) >= 3) return 'impact_metal';
 if ((attacker?.volume ?? 1) >= 3 || (attacker?.footprint ?? 1) > 1) return 'impact_heavy';
 if (target?.body === 'bone' || weapon?.type === 'club') return 'impact_wood';
 return 'impact_body';
}
export function deathSoundKind(unit) {
	if (!unit || unit.neutral || unit.noCorpse || unit.body === 'wood' || unit.body === 'fire') return null;
	if (unit.id === 'wyrm' || (unit.footprint ?? 1) > 1) return 'death_wyrm';
	if (unit.body === 'bone') return 'death_bone';
	if (unit.body === 'zombie') return 'death_zombie';
	if (unit.mount || unit.id === 'horse') return null;
	return unit.body === 'flesh' ? 'death_human' : null;
}
export function spellSoundKind(id) {
	return { fire_arrows: 'magic_arrows', fireball: 'magic_fireball', ignite: 'magic_ignite',
		fire_protection: 'magic_buff', mass_fire_protection: 'magic_buff', summon_fire_elemental: 'magic_summon', fire_storm: 'fire_storm' }[id] ?? null;
}
