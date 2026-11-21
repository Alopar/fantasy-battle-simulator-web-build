import { presentationTimeline } from '../core/presentation-time.js';
import { UNIT_TYPE_LIST } from '../data/units.js';
import { ARROW_SPEED } from '../data/projectiles.js';
import { EVENT_STRIDE, PROJECTILE_STRIDE } from '../core/battle.js';
import { AUDIO_ENGINE as C } from '../data/audio.js';
import { analyzeWindowSteps } from './analysis.js';

/** Copy only the bounded replay window and its nearest preceding keyframe. */
export function replayFragment(record, start, end) {
  const frames = record.keyframes ?? [];
  let lo = 0, hi = frames.length;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if ((frames[mid].tick ?? 0) <= start) lo = mid + 1; else hi = mid; }
  const keyframe = frames[Math.max(0, lo - 1)] ?? { tick: 0, cell: [], rider: [] };
  const fromTick = keyframe.tick ?? 0;
  const eventOffset = record.tickEventStart[fromTick];
  const events = record.events.slice(eventOffset * EVENT_STRIDE, record.tickEventStart[end] * EVENT_STRIDE);
  const tickEventStart = Int32Array.from(record.tickEventStart.slice(fromTick, end + 1), n => n - eventOffset);
  const projectiles = record.projectiles ?? [];
  const lowerLaunch = tick => {
    let left = 0, right = projectiles.length / PROJECTILE_STRIDE;
    while (left < right) { const m = (left + right) >>> 1; if (projectiles[m * PROJECTILE_STRIDE + 3] < tick) left = m + 1; else right = m; }
    return left;
  };
  const height = record.height ?? record.width;
  const flight = Math.max(1, Math.ceil(Math.hypot(record.width, height) / ARROW_SPEED));
  const projectileOffset = lowerLaunch(Math.max(0, Math.min(fromTick, start - flight)));
  const pEnd = lowerLaunch(end);
  return { start, end, fromTick, width: record.width, height,
    events, eventOffset, tickEventStart,
    eventPhases: presentationTimeline(record).eventPhase.slice(eventOffset, record.tickEventStart[end]),
    landingTimes: presentationTimeline(record).land.slice(projectileOffset, pEnd),
    keyframe: { cell: keyframe.cell, rider: keyframe.rider },
    projectiles: projectiles.slice(projectileOffset * PROJECTILE_STRIDE, pEnd * PROJECTILE_STRIDE),
    projectileKinds: (record.projectileKinds ?? []).slice(projectileOffset, pEnd), projectileOffset,
    spellIds: record.spellIds, battlefieldEffectIds: record.battlefieldEffectIds };
}

export function createReplayAnalysis(record) {
  const definitions = UNIT_TYPE_LIST.map(u => ({ id: u.id, neutral: u.neutral, body: u.body, noCorpse: u.noCorpse,
    armor: u.armor, volume: u.volume, footprint: u.footprint, mount: !!u.mount,
    weapons: u.weapons?.map(w => ({ type: w.type })) }));
  const windows = new Map();
  let worker, busy = false, generation = 0, disposed = false, timer, requested = 0;
  const stats = { windows: 0, analysisMs: 0, failures: 0, stale: 0, pending: 0 };
  const receive = data => {
    if (disposed || data.generation !== generation) { stats.stale++; return; }
    busy = false; stats.pending = 0;
    if (data.error) { stats.failures++; return; }
    windows.set(data.result.start, data.result); stats.analysisMs = data.ms;
    while (windows.size > C.maxWindows) windows.delete(windows.keys().next().value);
    stats.windows = windows.size;
  };
  try {
    worker = new Worker(new URL('./analysis-worker.js', import.meta.url), { type: 'module' });
    worker.postMessage({ type: 'init', definitions, unitTypes: record.unitTypes ?? [] });
    worker.onmessage = e => receive(e.data);
    worker.onerror = event => { stats.lastError = event.message; stats.failures++; worker.terminate(); worker = null; busy = false; stats.pending = 0; };
  } catch { worker = null; }
  return {
    ensure(tick) {
      if (disposed || busy || tick >= record.tickCount) return;
      const base = Math.floor(Math.max(0, tick) / C.windowTicks) * C.windowTicks;
      const start = !windows.has(base) ? base : base + C.windowTicks;
      if (start >= record.tickCount || windows.has(start)) return;
      busy = true; stats.pending = 1; requested = start;
      const requestGeneration = generation;
      // Slice outside the animation frame; no full-record clone or transfer.
      timer = setTimeout(() => {
        if (disposed || generation !== requestGeneration) return;
        const fragment = replayFragment(record, start, Math.min(record.tickCount, start + C.windowTicks));
        if (worker) worker.postMessage({ type: 'window', generation, fragment });
        else {
          const began = performance.now();
          const task = analyzeWindowSteps(fragment, definitions, record.unitTypes ?? []);
          const step = () => {
            if (disposed || generation !== requestGeneration) return;
            try {
              const slice = performance.now(); let next;
              do { next = task.next(); } while (!next.done && performance.now() - slice < 2);
              if (next.done) receive({ generation, result: next.value, ms: performance.now() - began });
              else timer = setTimeout(step, 0);
            } catch (error) { receive({ generation, error: String(error) }); }
          };
          step();
        }
      }, 0);
    },
    tick(tick) { const start = Math.floor(tick / C.windowTicks) * C.windowTicks; return windows.get(start)?.ticks[tick - start]; },
    reset() {
      generation++; clearTimeout(timer); busy = false; stats.pending = 0; windows.clear(); stats.windows = 0;
      // A long old job must not block a seek. Recreate the worker rather than queueing obsolete jobs.
      if (worker) {
        worker.terminate();
        try {
          worker = new Worker(new URL('./analysis-worker.js', import.meta.url), { type: 'module' });
          worker.postMessage({ type: 'init', definitions, unitTypes: record.unitTypes ?? [] });
          worker.onmessage = e => receive(e.data);
          worker.onerror = event => { stats.lastError = event.message; stats.failures++; worker?.terminate(); worker = null; busy = false; stats.pending = 0; };
        } catch { worker = null; }
      }
    },
    getStats: () => ({ ...stats, requested, worker: !!worker }),
    dispose() { disposed = true; generation++; clearTimeout(timer); worker?.terminate(); windows.clear(); },
  };
}
