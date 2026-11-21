import {hashUnit} from './hash.js';
/** Deterministic presentation clock. Never changes the simulation record or its RNG. */
import { EVENT_STRIDE, PROJECTILE_STRIDE, EVENT_MOVE, EVENT_ATTACK, EVENT_SHOOT,
  EVENT_CAST, EVENT_BREATH, EVENT_POISON, EVENT_BURN, EVENT_STORM, EVENT_DAMAGE,
  EVENT_ARMOR, EVENT_AVOID, EVENT_RESIST, EVENT_MOUNT, EVENT_DISMOUNT, EVENT_DESTROY_OBSTACLE } from './battle-record.js';

const cache = new WeakMap();

/** Keep an action and its following consequences atomic, preserving recorded order. */
export function tickEventPhases(events, first, last, arrivals = [], landingPhases = [], causes = null) {
  const phases = new Float32Array(last - first);
  let group = -1, action = false, arrival = 0, rangeEnd = -1, lastCause = -1;
  for (let e = first; e <= last; e++) {
    while (arrival < arrivals.length && arrivals[arrival].first === e) {
      const item = arrivals[arrival++];
      group++; action = false; rangeEnd = item.end;
      landingPhases[item.p] = group;
    }
    if (e === last) break;
    if (e < rangeEnd) { phases[e - first] = group; lastCause = causes?.[e] ?? -1; continue; }
    if (causes && causes[e] >= first && causes[e] <= e) {
      if (lastCause !== causes[e]) group++;
      lastCause = causes[e]; phases[e - first] = group; continue;
    }
    const at = e * EVENT_STRIDE, type = events[at];
    const primary = [EVENT_MOVE, EVENT_ATTACK, EVENT_SHOOT, EVENT_CAST, EVENT_POISON,
      EVENT_BURN, EVENT_STORM].includes(type) || (type === EVENT_BREATH && events[at + 2] === 0);
    const result = [EVENT_DAMAGE, EVENT_ARMOR, EVENT_AVOID, EVENT_RESIST].includes(type);
    if (primary || (result && !action) || group < 0) {
      group++;
      action = [EVENT_ATTACK, EVENT_CAST, EVENT_BREATH, EVENT_STORM].includes(type);
    }
    phases[e - first] = group;
  }
  // One action starts immediately; crowds occupy the full tick, in record order.
  for (let i = 0; i < phases.length; i++) phases[i] /= group + 1;
  for (const item of arrivals) landingPhases[item.p] /= group + 1;
  return phases;
}

export function presentationTimeline(record) {
  const stamp = [record.events?.length, record.projectiles?.length, record.effectChanges?.length, record.battlefieldEffectChanges?.length, record.marchMoves?.length].join('/');
  const cached = cache.get(record);
  if (cached?.stamp === stamp) return cached.timeline;
  const eventPhase = new Float32Array((record.events?.length ?? 0) / EVENT_STRIDE);
  const causes = record.eventCauses?.length === eventPhase.length ? record.eventCauses : null;
  for (let tick = 0; tick < record.tickCount && record.tickEventStart; tick++) {
    const first = record.tickEventStart[tick], last = record.tickEventStart[tick + 1];
    eventPhase.set(tickEventPhases(record.events, first, last, [], [], causes), first);
  }
  const count = (record.projectiles?.length ?? 0) / PROJECTILE_STRIDE;
  const launch = new Float64Array(count), land = new Float64Array(count);
  const landingPhases = new Float32Array(count).fill(-1), arrivalsByTick = new Map();
  if (record.projectileEventRanges) {
    for (let p = 0; p < count; p++) {
      const first = record.projectileEventRanges[p * 2], end = record.projectileEventRanges[p * 2 + 1];
      if (!(first >= 0 && end >= first)) continue;
      const tick = record.projectiles[p * PROJECTILE_STRIDE + 4], list = arrivalsByTick.get(tick) ?? [];
      list.push({ p, first, end }); arrivalsByTick.set(tick, list);
    }
    for (const [tick, arrivals] of arrivalsByTick) {
      if (tick >= record.tickCount) continue;
      const first = record.tickEventStart[tick], last = record.tickEventStart[tick + 1];
      // Filter invalid metadata in hand-built/legacy fixture records.
      const valid = arrivals.filter(a => a.first >= first && a.end <= last).sort((a,b) => a.first - b.first || a.p - b.p);
      eventPhase.set(tickEventPhases(record.events, first, last, valid, landingPhases, causes), first);
    }
  }
  // Deferred formation steps must not consume the presentation budget of combat.
  // Preserve action boundaries explicitly: independent lanes can share a phase.
  const actionGroup = new Int32Array(eventPhase.length);
  for (let tick = 0; tick < record.tickCount && record.tickEventStart; tick++) {
    const last = record.tickEventStart[tick + 1], combat = [];
    for (let first = record.tickEventStart[tick]; first < last;) {
      let end = first + 1;
      while (end < last && eventPhase[end] === eventPhase[first]) end++;
      actionGroup.fill(first, first, end);
      let acts = false;
      for (let e = first; e < end; e++) {
        if ([EVENT_ATTACK, EVENT_SHOOT, EVENT_CAST, EVENT_BREATH, EVENT_POISON,
          EVENT_BURN, EVENT_STORM].includes(record.events[e * EVENT_STRIDE])) acts = true;
      }
      if (acts) combat.push({ first, end });
      first = end;
    }
    if (record.squads?.length) for (let i = 0; i < combat.length; i++) {
      const { first, end } = combat[i];
      eventPhase.fill(i / combat.length, first, end);
    }
  }
  // Stagger independent march steps within their wave before enforcing causal clocks.
  // Keep front-to-rear order and leave compound pushing/destruction actions atomic.
  const marchMoves = new Set(record.marchMoves ?? []);
  if (marchMoves.size) for (let tick = 0; tick < record.tickCount; tick++) {
    const last = record.tickEventStart[tick + 1];
    for (let first = record.tickEventStart[tick]; first < last;) {
      const phase = eventPhase[first];
      let end = first + 1;
      while (end < last && actionGroup[end] === actionGroup[first]) end++;
      let independent = end - first > 1;
      for (let e = first; independent && e < end; e++) {
        independent = marchMoves.has(e) && record.events[e * EVENT_STRIDE] === EVENT_MOVE;
      }
      if (independent) {
        const next = end < last ? eventPhase[end] : 1;
        const window = Math.min(0.35, Math.max(0, next - phase) * 0.8);
        for (let e = first; e < end; e++) {
          const jitter = hashUnit(record.events[e * EVENT_STRIDE + 1], (record.seed ?? 0) + tick * 31);
          eventPhase[e] = phase + window * (e - first + jitter * 0.7) / (end - first);
          actionGroup[e] = e;
        }
      }
      first = end;
    }
  }
  const launchByUnit = new Map(), shotEvents = new Map(), hitByTick = new Map();
  for (let tick = 0; tick < record.tickCount && record.tickEventStart; tick++) {
    let action = false;
    for (let e = record.tickEventStart[tick]; e < record.tickEventStart[tick + 1]; e++) {
      const at = e * EVENT_STRIDE, type = record.events[at], unit = record.events[at + 1];
      if ([EVENT_MOVE, EVENT_ATTACK, EVENT_CAST, EVENT_SHOOT, EVENT_BREATH].includes(type)) action = true;
      if (type === EVENT_SHOOT) shotEvents.set(record.events[at + 2], e);
      if (type === EVENT_SHOOT || type === EVENT_CAST) launchByUnit.set(`${tick}/${unit}`, e);
      if (!action && [EVENT_DAMAGE, EVENT_ARMOR, EVENT_AVOID, EVENT_RESIST].includes(type)) {
        const key = `${tick}/${unit}`, list = hitByTick.get(key) ?? [];
        list.push(e); hitByTick.set(key, list);
      }
    }
  }
  const launches = new Map(), impacts = new Map(), linkedImpact = new Uint8Array(count);
  const append = (map, event, p) => { const list = map.get(event) ?? []; list.push(p); map.set(event, list); };
  for (let p = 0; p < count; p++) {
    const at = p * PROJECTILE_STRIDE, data = record.projectiles;
    const explicit = record.projectileLaunchEvents?.[p];
    const shot = explicit >= 0 && explicit < eventPhase.length ? explicit
      : shotEvents.get(p) ?? launchByUnit.get(`${data[at + 3]}/${data[at]}`);
    launch[p] = data[at + 3];
    if (shot !== undefined) append(launches, shot, p);
    const first = record.projectileEventRanges?.[p * 2], end = record.projectileEventRanges?.[p * 2 + 1];
    let hit;
    if (landingPhases[p] >= 0) {
      if (end > first) hit = first;
    } else hit = hitByTick.get(`${data[at + 4]}/${data[at + 6]}`)?.shift();
    if (hit !== undefined) { append(impacts, hit, p); linkedImpact[p] = 1; }
    land[p] = data[at + 4] + (landingPhases[p] >= 0 ? landingPhases[p] : p * 0.61803398875 % 1);
  }
  // Only participants constrain one another. An unrelated late arrow must not bunch the entire army.
  const statusParticipants = new Map();
  const addStatus = (changes, causes, global) => {
    for (let i = 0; i < (causes?.length ?? 0); i++) {
      const event = causes[i];
      if (event < 0 || event >= eventPhase.length) continue;
      const list = statusParticipants.get(event) ?? [];
      list.push(global ? -2 - changes[i * 4 + 1] : changes[i * 4 + 1]);
      if (global && changes[i * 4 + 3] >= 0) list.push(changes[i * 4 + 3]);
      statusParticipants.set(event, list);
    }
  };
  addStatus(record.effectChanges, record.effectChangeEvents, false);
  addStatus(record.battlefieldEffectChanges, record.battlefieldEffectChangeEvents, true);
  const clocks = new Map(), participants = new Set();
  for (let tick = 0; tick < record.tickCount && record.tickEventStart; tick++) {
    const last = record.tickEventStart[tick + 1];
    for (let first = record.tickEventStart[tick]; first < last;) {
      const phase = eventPhase[first];
      let end = first + 1;
      while (end < last && actionGroup[end] === actionGroup[first]) end++;
      let due = tick + phase, flightDue = null;
      participants.clear();
      for (let e = first; e < end; e++) {
        const at = e * EVENT_STRIDE, type = record.events[at], unit = record.events[at + 1];
        if (unit >= 0) participants.add(unit);
        if ([EVENT_ATTACK, EVENT_MOUNT, EVENT_DISMOUNT].includes(type)) participants.add(record.events[at + 2]);
        if (type === EVENT_DESTROY_OBSTACLE) participants.add(record.events[at + 4]);
        for (const unit of statusParticipants.get(e) ?? []) participants.add(unit);
        for (const p of impacts.get(e) ?? []) {
          const at = p * PROJECTILE_STRIDE;
          flightDue = Math.max(flightDue ?? 0, launch[p] + record.projectiles[at + 4] - record.projectiles[at + 3]);
        }
      }
      due = flightDue ?? due;
      for (const unit of participants) due = Math.max(due, clocks.get(unit) ?? 0);
      for (let e = first; e < end; e++) {
        eventPhase[e] = due - tick;
        for (const p of launches.get(e) ?? []) launch[p] = due;
        for (const p of impacts.get(e) ?? []) land[p] = due;
      }
      for (const unit of participants) clocks.set(unit, due);
      first = end;
    }
  }
  // Misses and scenery hits have no damage event but still receive a complete flight.
  for (let p = 0; p < count; p++) {
    const at = p * PROJECTILE_STRIDE;
    const fullFlight = launch[p] + record.projectiles[at + 4] - record.projectiles[at + 3];
    land[p] = linkedImpact[p] ? Math.max(land[p], fullFlight) : fullFlight;
  }
  const changeTimes = (changes, causes, global = false) => {
    const clocks = new Map();
    return Float64Array.from({ length: (changes?.length ?? 0) / 4 }, (_, i) => {
      const cause = causes?.[i], at = i * 4;
      const key = global ? changes[at + 1] : `${changes[at + 1]}/${changes[at + 2]}`;
      const due = Math.max(clocks.get(key) ?? 0,
        changes[at] + (cause >= 0 && cause < eventPhase.length ? eventPhase[cause] : 0));
      clocks.set(key, due); return due;
    });
  };
  const timeline = { eventPhase, launch, land,
    effectTime: changeTimes(record.effectChanges, record.effectChangeEvents),
    battlefieldEffectTime: changeTimes(record.battlefieldEffectChanges, record.battlefieldEffectChangeEvents, true) };
  cache.set(record, { stamp, timeline });
  return timeline;
}
