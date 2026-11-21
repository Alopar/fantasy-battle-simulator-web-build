import { AUDIO_ENGINE as C } from '../data/audio.js';
import { battleSpatial } from './spatial.js';
import { hashUnit } from '../core/hash.js';

export function soundHash(id, seed = 0) {
  let value = seed | 0;
  for (const c of String(id)) value = Math.imul(value ^ c.charCodeAt(0), 16777619);
  return hashUnit(value, seed);
}
/** Hard sliding real-second limits, including reservations made by the lookahead scheduler. */
export function createLaunchBudget() {
  const histories = { local: [], accent: [] };
  return {
    take(layer, when, count = 1, spacing = 0) {
      const list = histories[layer], limit = layer === 'local' ? C.localPerSecond : C.accentPerSecond;
      while (list.length && list[0] <= when - 1) list.shift();
      const next = [...list, ...Array.from({ length: count }, (_, i) => when + i * spacing)].sort((a, b) => a - b);
      let first = 0;
      for (let last = 0; last < next.length; last++) {
        while (next[first] <= next[last] - 1) first++;
        if (last - first + 1 > limit) return false;
      }
      histories[layer] = next;
      return true;
    },
    reset() { histories.local.length = histories.accent.length = 0; },
  };
}
/** Bounded per-tick semantic selection; no fairness rule can outrank an audible accent. */
export function selectDetails(groups, camera, seed, speed) {
  const spatial = {};
  const candidates = groups.map(g => {
    if (g.global) return { ...g, priority: 1, distanceGain: 1, pan: 0 };
    battleSpatial(g.x, g.z, camera, spatial);
    return { ...g, distanceGain: spatial.gain, pan: spatial.pan,
      priority: spatial.gain * (g.accent ? 1.5 : g.moving ? 0.55 : 1) + soundHash(g.id, seed) * 0.015 };
  }).filter(g => g.distanceGain >= 0.025).sort((a, b) => b.priority - a.priority);
  const kinds = new Map(), selected = [];
  let local = 0, accent = 0;
  // Scale the number of details down at high replay speed, not their pitch up.
  const localLimit = Math.max(2, Math.floor(C.localPerSecond / (2 * speed)));
  const accentLimit = Math.max(1, Math.floor(C.accentPerSecond / (2 * speed)));
  for (const g of candidates) {
    const cost = g.hit ? 2 : 1, used = kinds.get(g.kind) ?? 0;
    if (used >= (g.accent ? 2 : 3)) continue;
    if (g.accent ? accent + cost > accentLimit : local + cost > localLimit) continue;
    if (g.accent) accent += cost; else local += cost;
    kinds.set(g.kind, used + 1); selected.push(g);
  }
  return selected;
}

/** Spatial hierarchy and hysteresis for the four continuous battle emitters. */
export function collectBeds(ticks, selectedIds, camera, previous = new Set()) {
  const zones = new Map(), s = {};
  for (const groups of ticks) for (const g of groups) {
    if (g.global) continue;
    battleSpatial(g.centerX, g.centerZ, camera, s);
    const size = s.distance < 30 ? 8 : s.distance < 80 ? 16 : 32;
    const key = `${size}/${Math.floor(g.centerX / size)}/${Math.floor(g.centerZ / size)}`;
    const count = Math.max(0, g.count - (selectedIds.has(`${g.tick}/${g.id}`) ? 1 : 0));
    if (!count) continue;
    let zone = zones.get(key);
    if (!zone) { zone = { key, count: 0, x: 0, z: 0, entries: [] }; zones.set(key, zone); }
    zone.count += count; zone.x += g.centerX * count; zone.z += g.centerZ * count;
    zone.entries.push({ kind: g.kind, count, tick: g.tick, moving: g.moving });
    if (g.hit) zone.entries.push({ kind: g.hit.kind, count: count * 0.55, tick: g.tick });
  }
  const results = [];
  for (const zone of zones.values()) {
    zone.x /= zone.count; zone.z /= zone.count;
    zone.density = zone.count / Math.max(1, ticks.length);
    if (zone.density < (previous.has(zone.key) ? C.bedExit : C.bedEnter)) continue;
    battleSpatial(zone.x, zone.z, camera, s);
    if (s.gain < 0.02) continue;
    zone.priority = Math.log1p(zone.density) * s.gain * (previous.has(zone.key) ? 1.25 : 1);
    zone.gain = Math.min(1, Math.log1p(zone.density / C.bedEnter) / Math.log(12));
    results.push(zone);
  }
  return results.sort((a, b) => b.priority - a.priority).slice(0, C.maxEmitters);
}
