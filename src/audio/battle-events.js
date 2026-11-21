/** Select gestures from replay events without touching simulation RNG. */
import { EVENT_ATTACK, EVENT_DAMAGE, EVENT_ARMOR, EVENT_SHOOT, EVENT_BREATH, EVENT_CAST, EVENT_STORM, EVENT_DEATH, EVENT_MOVE, EVENT_SPAWN, EVENT_MOUNT, EVENT_DISMOUNT, EVENT_STRIDE, PROJECTILE_STRIDE } from '../core/battle.js';
import { UNIT_TYPE_LIST } from '../data/units.js';
import { BATTLE_AUDIO, battleSoundTrack } from '../data/audio.js';
import { hashUnit } from '../core/hash.js';

/** Stratified deterministic slots across a whole simulation tick, shared by all tracks. */
export function spreadTickSounds(candidates, tick, seed) {
	return [...candidates].sort((a, b) => hashUnit(a.id, seed + tick * 31) - hashUnit(b.id, seed + tick * 31))
		.map((candidate, index, list) => ({ ...candidate,
			due: tick + (index + 0.15 + hashUnit(candidate.id, seed + tick * 53 + 7) * 0.7) / list.length,
			expires: tick + 1 }));
}

import { attackSoundKind, impactSoundKind, deathSoundKind, spellSoundKind } from './sound-kinds.js';
export { attackSoundKind, impactSoundKind, deathSoundKind, spellSoundKind } from './sound-kinds.js';
export function buildBattleSounds(record) {
	const ticks = [];
	const { events, tickEventStart, tickCount, width } = record;
	const riders = new Map();
	const cells = Array.from(record.keyframes?.[0]?.cell ?? []);
	for (const [horse, rider] of (record.keyframes?.[0]?.rider ?? []).entries()) {
		if (rider >= 0) riders.set(horse, rider);
	}
	const definition = unit => UNIT_TYPE_LIST[record.unitTypes?.[unit]];
	const landings = new Map();
	const projectiles = record.projectiles ?? [];
	for (let at = 0; at < projectiles.length; at += PROJECTILE_STRIDE) {
		const p = at / PROJECTILE_STRIDE;
		const visual = record.projectileKinds?.[p] ?? 0;
		if (visual > 2) continue;
		const tick = projectiles[at + 4];
		const list = landings.get(tick) ?? [];
		list.push({ cell: projectiles[at + 2], kind: visual === 2 ? 'magic_explosion' : visual === 1 ? 'magic_arrow_hit' : 'arrow_landing', id: events.length / EVENT_STRIDE + p });
		landings.set(tick, list);
	}
	for (let tick = 0; tick < tickCount; tick++) {
		const zones = new Map();
		const add = (kind, cell, id, global = false) => {
			if (!kind || (!global && (!Number.isInteger(cell) || cell < 0))) return;
			const x = global ? 0 : cell % width + 0.5, z = global ? 0 : Math.floor(cell / width) + 0.5;
			const zone = global ? 'battlefield' : `${Math.floor(x / BATTLE_AUDIO.zoneSize)},${Math.floor(z / BATTLE_AUDIO.zoneSize)}`;
			const key = `${zone}/${kind}`;
			const group = zones.get(key);
			if (group) group.count++;
			else zones.set(key, { id, zone, x, z, count: 1, kind, global, track: battleSoundTrack(kind) });
		};

		for (let e = tickEventStart[tick]; e < tickEventStart[tick + 1]; e++) {
			const at = e * EVENT_STRIDE, type = events[at], unit = events[at + 1];
			if (type === EVENT_MOVE) { cells[unit] = events[at + 3]; continue; }
			if (type === EVENT_SPAWN) { cells[unit] = events[at + 2]; continue; }
			if (type === EVENT_MOUNT) { riders.set(events[at + 2], unit); cells[unit] = events[at + 3]; continue; }
			if (type === EVENT_DISMOUNT) { riders.delete(events[at + 2]); cells[unit] = events[at + 3]; continue; }
			if (type === EVENT_CAST) {
				const kind = spellSoundKind(record.spellIds?.[events[at + 2]]);
				const atTarget = ['magic_ignite', 'magic_buff', 'magic_summon'].includes(kind);
				add(kind, atTarget ? events[at + 3] : cells[unit], e, kind === 'fire_storm');
				continue;
			}
			if (type === EVENT_STORM) {
				if (record.battlefieldEffectIds?.[events[at + 2]] === 'fire_storm') add('fire_storm', 0, e, true);
				continue;
			}
			if (type !== EVENT_ATTACK && type !== EVENT_SHOOT && type !== EVENT_DEATH && type !== EVENT_BREATH) continue;
			// Side cells of the cone only create clouds, not additional exhalations.
			if (type === EVENT_BREATH && events[at + 2] !== 0) continue;
			const death = type === EVENT_DEATH;
			const attacker = definition(riders.get(unit) ?? unit);
			const kind = death ? deathSoundKind(definition(unit)) : type === EVENT_BREATH ? 'breath' : type === EVENT_SHOOT ? 'bow' : attackSoundKind(attacker?.weapons?.[events[at + 4]]);
			if (!kind) continue;
			// Avoided attacks still make a swish. Sound originates from the attacker.
			const cell = death ? events[at + 2] : type === EVENT_SHOOT ? projectiles[events[at + 2] * PROJECTILE_STRIDE + 1] ?? cells[unit] : cells[unit];
			add(kind, cell, e);
   if (type === EVENT_ATTACK && e + 1 < tickEventStart[tick + 1]) {
    const hit = at + EVENT_STRIDE;
    if (events[hit] === EVENT_DAMAGE || events[hit] === EVENT_ARMOR) {
     const target = definition(events[hit + 1]);
     const weapon = attacker?.weapons?.[events[at + 4]];
     add(impactSoundKind(attacker, target, weapon, events[hit] === EVENT_ARMOR), events[hit + 4], e + 1);
    }
   }
		}
		for (const landing of landings.get(tick) ?? []) add(landing.kind, landing.cell, landing.id);

		ticks.push([...zones.values()]);
	}
	return ticks;
}

/** Each track owns tokens and per-kind spatial cooldowns. */
export function createSoundBudget() {
	const tracks = BATTLE_AUDIO.tracks;
	const tokens = Object.fromEntries(Object.entries(tracks).map(([key, config]) => [key, config.burst]));
	const zones = new Map();
	let last = null;
	const keyOf = (track, zone, kind) => `${track}/${zone}/${kind}`;
	return {
		advance(now) {
			const dt = last === null ? 0 : Math.max(0, Math.min(1, now - last));
			last = now;
			for (const [track, config] of Object.entries(tracks)) tokens[track] = Math.min(config.burst, tokens[track] + dt * config.perSecond);
			for (const [key, expiry] of zones) if (now >= expiry) zones.delete(key);
		},
		allows(track, zone, kind = '') { return tokens[track] >= 1 && !zones.has(keyOf(track, zone, kind)); },
		consume(track, zone, kind = '') { tokens[track]--; zones.set(keyOf(track, zone, kind), last + tracks[track].zoneCooldown); },
		reset() { zones.clear(); last = null; for (const track of Object.keys(tracks)) tokens[track] = 0; },
	};
}

/** Fair batches rotate kinds before taking a second sound of the same kind. No backlog. */
export function selectSoundBatch(candidates, config, lastServed = new Map()) {
	const groups = new Map();
	for (const candidate of [...candidates].sort((a, b) => b.priority - a.priority)) {
		const group = groups.get(candidate.kind) ?? [];
		group.push(candidate); groups.set(candidate.kind, group);
	}
	const kinds = [...groups.keys()].sort((a, b) => (lastServed.get(a) ?? -1) - (lastServed.get(b) ?? -1));
	const selected = [];
	for (let round = 0; round < config.perKind && selected.length < config.batch; round++) {
		for (const kind of kinds) {
			const candidate = groups.get(kind)[round];
			if (candidate) selected.push(candidate);
			if (selected.length >= config.batch) break;
		}
	}
	return selected;
}
