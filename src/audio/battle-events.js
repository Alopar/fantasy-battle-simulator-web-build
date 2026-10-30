/** Отбор звуковых событий из готового боя. Не меняет симуляцию и не расходует её RNG. */
import { EVENT_ATTACK, EVENT_DAMAGE, EVENT_ARMOR, EVENT_STRIDE } from '../core/battle.js';
import { BATTLE_AUDIO } from '../data/audio.js';

/**
 * Ближняя атака непосредственно предшествует DAMAGE/ARMOR с клеткой фактической цели
 * (в том числе всадника). Урон от стрел, дыхания и яда сюда не попадает.
 * Сотни ударов одной зоны в одном тике превращаются в одного кандидата.
 * @param {import('../core/battle.js').BattleRecord} record
 */
export function buildBattleSounds(record) {
	const ticks = [];
	const { events, tickEventStart, tickCount, width } = record;
	for (let tick = 0; tick < tickCount; tick++) {
		const zones = new Map();
		const end = tickEventStart[tick + 1];
		for (let e = tickEventStart[tick]; e < end - 1; e++) {
			const at = e * EVENT_STRIDE;
			if (events[at] !== EVENT_ATTACK) continue;
			const hit = at + EVENT_STRIDE;
			if (events[hit] !== EVENT_DAMAGE && events[hit] !== EVENT_ARMOR) continue;
			const cell = events[hit + 4];
			const x = cell % width + 0.5;
			const z = Math.floor(cell / width) + 0.5;
			const zone = `${Math.floor(x / BATTLE_AUDIO.zoneSize)},${Math.floor(z / BATTLE_AUDIO.zoneSize)}`;
			const group = zones.get(zone);
			if (group) {
				group.x += (x - group.x) / ++group.count;
				group.z += (z - group.z) / group.count;
			} else zones.set(zone, { id: e, zone, x, z, count: 1 });
		}
		ticks.push([...zones.values()]);
	}
	return ticks;
}

/** Ограничение частоты в реальных секундах; прошлые события никогда не образуют очередь. */
export function createSoundBudget() {
	const tokens = { focus: BATTLE_AUDIO.focus.burst, ambient: BATTLE_AUDIO.ambient.burst };
	const zones = new Map();
	let last = null;
	return {
		advance(now) {
			const dt = last === null ? 0 : Math.max(0, Math.min(1, now - last));
			last = now;
			for (const layer of ['focus', 'ambient']) {
				tokens[layer] = Math.min(BATTLE_AUDIO[layer].burst, tokens[layer] + dt * BATTLE_AUDIO[layer].perSecond);
			}
			for (const [zone, time] of zones) if (now - time >= BATTLE_AUDIO.zoneCooldown) zones.delete(zone);
		},
		allows(layer, zone) { return tokens[layer] >= 1 && !zones.has(zone); },
		consume(layer, zone) { tokens[layer]--; zones.set(zone, last); },
		reset() { zones.clear(); last = null; for (const layer of ['focus', 'ambient']) tokens[layer] = 0; },
	};
}
