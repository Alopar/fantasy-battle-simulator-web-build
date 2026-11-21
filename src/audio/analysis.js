import { hashUnit } from '../core/hash.js';
/** Pure, windowed replay analysis. No simulation RNG or browser state. */
import { EVENT_ATTACK, EVENT_DAMAGE, EVENT_ARMOR, EVENT_SHOOT, EVENT_BREATH, EVENT_CAST,
  EVENT_STORM, EVENT_DEATH, EVENT_MOVE, EVENT_SPAWN, EVENT_MOUNT, EVENT_DISMOUNT,
  EVENT_STRIDE, PROJECTILE_STRIDE } from '../core/battle-record.js';
import { attackSoundKind, impactSoundKind, deathSoundKind, spellSoundKind } from './sound-kinds.js';
import { AUDIO_ENGINE } from '../data/audio.js';

export const isAccent = kind => kind.startsWith('magic_') || ['fire_storm', 'breath', 'death_wyrm', 'impact_heavy'].includes(kind);
export function movementKind(unit) {
  if (!unit || unit.neutral || unit.body === 'fire') return null;
  if (unit.mount || unit.id === 'horse') return 'hoof';
  return (unit.footprint ?? 1) > 1 || (unit.volume ?? 1) >= 3 ? 'heavy_step' : 'step';
}
export function* analyzeWindowSteps(fragment, definitions, unitTypes) {
  const { events, tickEventStart, fromTick, start, end, width, height, keyframe, projectiles, projectileKinds, projectileOffset, eventOffset } = fragment;
  const cells = Array.from(keyframe?.cell ?? []);
  const riders = new Map(), mounted = new Set();
  for (const [horse, rider] of (keyframe?.rider ?? []).entries()) if (rider >= 0) { riders.set(horse, rider); mounted.add(rider); }
  const def = id => definitions[unitTypes[id]];
  const size = Math.max(2, Math.ceil(Math.sqrt(width * height / AUDIO_ENGINE.maxGridCells)));
  const ticks = [];
  const landings = new Map();
  for (let p = 0; p < projectiles.length; p += PROJECTILE_STRIDE) {
    if (p % 4096 === 0) yield;
    const t = projectiles[p + 4], visual = projectileKinds[p / PROJECTILE_STRIDE] ?? 0;
    if (t < start || t >= end || visual > 2) continue;
    const list = landings.get(t) ?? [];
    list.push({ cell: projectiles[p + 2], kind: visual === 2 ? 'magic_explosion' : visual === 1 ? 'magic_arrow_hit' : 'arrow_landing', phase: (fragment.landingTimes?.[p / PROJECTILE_STRIDE] ?? t) - t, id: `p${projectileOffset + p / PROJECTILE_STRIDE}` });
    landings.set(t, list);
  }
  for (let tick = fromTick; tick < end; tick++) {
    const zones = new Map(), moves = new Map();
    let phase = 0;
    const add = (kind, cell, id, extra = {}) => {
      if (tick < start || !kind || !Number.isInteger(cell) || cell < 0) return;
      const x = cell % width + 0.5, z = Math.floor(cell / width) + 0.5;
      const zone = extra.global ? 'global' : `${Math.floor(x / size)},${Math.floor(z / size)}`;
      // Keep the entire representative action together, including its hit.
      const key = `${zone}/${kind}/${extra.hit?.kind ?? ''}`;
      const existing = zones.get(key);
      if (existing) {
        existing.count++; existing.sumX += x; existing.sumZ += z;
        // Deterministic reservoir: keep a real action from the whole tick, rather than always its first action.
        if (hashUnit(existing.count, tick + 1337) < 1 / existing.count) Object.assign(existing, { id, phase, x, z, ...extra });
        return;
      }
      zones.set(key, { id, tick, phase, kind, zone, x, z, sumX: x, sumZ: z, count: 1, accent: isAccent(kind) || extra.hit?.kind === 'impact_heavy', ...extra });
    };
    const first = tickEventStart[tick - fromTick], last = tickEventStart[tick - fromTick + 1];
    for (let e = first; e < last; e++) {
      if ((e - first) % 512 === 0) yield;
      const at = e * EVENT_STRIDE, type = events[at], unit = events[at + 1], id = eventOffset + e;
      phase = fragment.eventPhases?.[e] ?? 0;
      if (type === EVENT_MOVE) {
        cells[unit] = events[at + 3];
        if (riders.has(unit)) cells[riders.get(unit)] = cells[unit];
        moves.set(unit, { kind: movementKind(def(unit)), cell: cells[unit], id, phase, fromCell: events[at + 2] });
      } else if (type === EVENT_SPAWN) cells[unit] = events[at + 2];
      else if (type === EVENT_MOUNT) { riders.set(events[at + 2], unit); mounted.add(unit); cells[unit] = events[at + 3]; }
      else if (type === EVENT_DISMOUNT) { riders.delete(events[at + 2]); mounted.delete(unit); cells[unit] = events[at + 3]; }
      else if (type === EVENT_DEATH) {
        // A forced move followed by death must not leave a marching source.
        moves.delete(unit);
        add(deathSoundKind(def(unit)), events[at + 2], id);
      } else if (type === EVENT_ATTACK) {
        const attacker = def(riders.get(unit) ?? unit), weapon = attacker?.weapons?.[events[at + 4]];
        const hitAt = at + EVENT_STRIDE;
        let hit;
        if (e + 1 < last && [EVENT_DAMAGE, EVENT_ARMOR].includes(events[hitAt])) {
          const cell = events[hitAt + 4];
          hit = { kind: impactSoundKind(attacker, def(events[hitAt + 1]), weapon, events[hitAt] === EVENT_ARMOR), x: cell % width + 0.5, z: Math.floor(cell / width) + 0.5 };
        }
        add(attackSoundKind(weapon), cells[unit], id, { hit });
      } else if (type === EVENT_SHOOT) {
        const p = (events[at + 2] - projectileOffset) * PROJECTILE_STRIDE;
        add('bow', projectiles[p + 1] ?? cells[unit], id);
      } else if (type === EVENT_BREATH && events[at + 2] === 0) add('breath', cells[unit], id);
      else if (type === EVENT_CAST) {
        const kind = spellSoundKind(fragment.spellIds?.[events[at + 2]]);
        add(kind, ['magic_ignite', 'magic_buff', 'magic_summon'].includes(kind) ? events[at + 3] : cells[unit], id, { global: kind === 'fire_storm' });
      } else if (type === EVENT_STORM && fragment.battlefieldEffectIds?.[events[at + 2]] === 'fire_storm') add('fire_storm', 0, id, { global: true });
    }
    for (const [unit, move] of moves) if (!mounted.has(unit)) add(move.kind, move.cell, move.id, { moving: true, phase: move.phase, fromCell: move.fromCell, unit });
    for (const landing of landings.get(tick) ?? []) add(landing.kind, landing.cell, landing.id, { phase: landing.phase });
    if (tick >= start) ticks.push([...zones.values()].map(g => ({ ...g, centerX: g.sumX / g.count, centerZ: g.sumZ / g.count })));
    yield;
  }
  return { start, end, ticks, zoneSize: size };
}

export function analyzeWindow(fragment, definitions, unitTypes) {
  const task = analyzeWindowSteps(fragment, definitions, unitTypes);
  let next; do { next = task.next(); } while (!next.done);
  return next.value;
}
