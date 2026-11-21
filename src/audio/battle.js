/** Replay-aware battle director: spatial beds, readable details and reserved accents. */
import { AUDIO_ENGINE as C, ENGINE_SOUND_SETS } from '../data/audio.js';
import { createReplayAnalysis } from './replay-analysis.js';
import { createBattleMixer } from './mixer.js';
import { createBedRenderer } from './bed-renderer.js';
import { createLaunchBudget, selectDetails, collectBeds, soundHash } from './director.js';
import { battleSpatial } from './spatial.js';

export function createBattleAudio(record) {
  const analysis = createReplayAnalysis(record), mixer = createBattleMixer(), renderer = createBedRenderer(mixer);
  const budget = createLaunchBudget(), plans = new Map(), selectedIds = new Set(), processed = new Map();
  const lastVariants = new Map();
  let disposed = false, suspended = false, previousTime = null, revision = 0, speed = 1, audibleFrom = 0, finishHandled = false;
  let previousBeds = new Set(), blockCursor = null, nextRender = null;
  const stats = { expired: 0, budgetRejected: 0, bedStarted: 0, density: [], updateMs: 0, maxUpdateMs: 0 };
  const clear = (resetAnalysis = true, time = previousTime ?? 0, resetHistory = false) => {
    // Keep already handled actions across pause/speed changes, but release cancelled future reservations.
    for (const [id, due] of processed) if (resetHistory || due > time) processed.delete(id);
    mixer.stop(); renderer.reset(); budget.reset(); plans.clear(); selectedIds.clear();
    previousBeds.clear(); blockCursor = nextRender = null;
    finishHandled = false;
    if (resetAnalysis) analysis.reset();
  };
  const onVisibility = () => { if (document.hidden) { clear(); suspended = true; } };
  document.addEventListener('visibilitychange', onVisibility);
  function plan(tick, camera) {
    if (plans.has(tick)) return plans.get(tick);
    const groups = analysis.tick(tick);
    if (!groups) return null;
    const selected = selectDetails(groups, camera, record.seed, speed).map(g => ({ ...g,
      due: tick + (g.phase ?? 0), played: processed.has(`${tick}/${g.id}`) }));
    for (const g of selected) selectedIds.add(`${tick}/${g.id}`);
    selected.sort((a, b) => a.due - b.due);
    plans.set(tick, selected); return selected;
  }
  function playDetail(g, when, camera, tickRate) {
    const layer = g.accent ? 'accent' : 'local';
    const hitDelay = Math.min(0.035, 0.15 / tickRate);
    if (!mixer.canPlay(layer, g.hit ? 2 : 1) || !budget.take(layer, when, g.hit ? 2 : 1, hitDelay)) { stats.budgetRejected++; return; }
    const play = (kind, x, z, delay = 0, moving = false) => {
      const set = ENGINE_SOUND_SETS[kind], variants = mixer.variants(kind);
      if (!set || !variants.length) return;
      let variant = Math.floor(soundHash(`${g.id}/${kind}`, record.seed) * variants.length);
      if (variant === lastVariants.get(kind)) variant = (variant + 1) % variants.length;
      let position = g.global ? null : { x, z };
      if (moving) position = { ...position, fromX: g.fromCell % record.width + 0.5,
        fromZ: Math.floor(g.fromCell / record.width) + 0.5, tick: g.due, until: g.due + 1 };
      const spatial = position ? battleSpatial(x, z, camera) : { gain: 1, pan: 0 };
      if (mixer.play(layer, variants[variant], { kind, position, when: when + delay, volume: set.gain,
        duration: moving ? Math.min(set.duration, 1 / tickRate) : set.duration,
        distanceGain: spatial.gain, pan: spatial.pan,
        rate: kind === 'arrow_landing' ? 1 : 0.97 + soundHash(g.id, record.seed + 13) * 0.06 })) lastVariants.set(kind, variant);
    };
    play(g.kind, g.x, g.z, 0, g.moving);
    if (g.hit) play(g.hit.kind, g.hit.x, g.hit.z, hitDelay);
  }
  return {
    update(player, camera) {
      if (disposed) return;
      const began = performance.now(), time = player.time, nextSpeed = player.speed ?? 1, nextRevision = player.audioRevision ?? 0;
      const inactive = document.hidden || !mixer.audible() || (!player.playing && !player.finished);
      const jump = nextRevision !== revision || (previousTime !== null && (time < previousTime || time - previousTime > Math.max(1, 2 * nextSpeed * 0.3)));
      const restarting = jump || nextSpeed !== speed || suspended || previousTime === null;
      if (jump || nextSpeed !== speed) clear(jump, time, jump);
      if (restarting) audibleFrom = time;
      revision = nextRevision; speed = nextSpeed; previousTime = time;
      if (inactive) {
        if (!suspended) clear(); suspended = true; return;
      }
      if (suspended) { suspended = false; blockCursor = nextRender = null; }
      const finished = player.finished || time >= record.tickCount;
      mixer.updateSpatial(camera, time);
      if (finished && finishHandled) { renderer.reset(); return; }
      // A stopped replay clock must not make late analysis look permanently "recent".
      finishHandled = finished;
      analysis.ensure(Math.floor(time));
      if (!mixer.prepare()) return;
      const tickRate = speed * 2, now = mixer.now;
      // The lateness allowance spans tick boundaries, including the final frame of a replay.
      for (let tick = Math.max(0, Math.floor(time - 0.08 * tickRate)); tick <= Math.min(record.tickCount - 1, Math.floor(time + C.lookahead * tickRate)); tick++) {
        const actions = plan(tick, camera);
        if (!actions) continue;
        for (const g of actions) {
          if (g.played || g.due > time + C.lookahead * tickRate) continue;
          g.played = true;
          processed.set(`${tick}/${g.id}`, g.due);
          if (g.due < audibleFrom) continue;
          if (g.due < time - 0.08 * tickRate) { stats.expired++; continue; }
          playDetail(g, now + Math.max(0, (g.due - time) / tickRate), camera, tickRate);
        }
      }
      for (const [id, due] of processed) if (due < Math.floor(time) - 1) processed.delete(id);
      if (finished) {
        // Final due actions were handled once above; existing one-shot tails finish naturally.
        renderer.reset(); return;
      }
      if (blockCursor === null) blockCursor = nextRender = Math.ceil(time / tickRate);
      // At most one new block description per frame; the renderer bounds its own queue.
      const startTick = nextRender * tickRate;
      if (startTick < record.tickCount && startTick <= time + C.aheadSeconds * tickRate) {
        const ticks = []; let complete = true;
        for (let t = Math.floor(startTick); t < Math.min(record.tickCount, Math.ceil(startTick + tickRate)); t++) {
          const groups = analysis.tick(t);
          if (!groups) { analysis.ensure(t); complete = false; break; }
          ticks.push(groups); plan(t, camera);
        }
        if (complete) {
          const zones = collectBeds(ticks, selectedIds, camera, previousBeds);
          const key = String(nextRender);
          if (renderer.submit({ key, startTick, tickRate, zones, seed: record.seed })) {
            nextRender++; previousBeds = new Set(zones.map(z => z.key));
            stats.density = zones.map(z => ({ key: z.key, density: z.density, gain: z.gain }));
          }
        }
      }
      while (blockCursor * tickRate <= time + C.lookahead * tickRate) {
        const blockTick = blockCursor * tickRate, key = String(blockCursor);
        const block = renderer.take(key);
        if (block && blockTick >= time - 0.06 * tickRate) {
          for (const stem of block.stems) {
            const s = battleSpatial(stem.position.x, stem.position.z, camera);
            if (mixer.play('bed', stem.buffer, { when: now + Math.max(0, (blockTick - time) / tickRate),
              volume: stem.gain, distanceGain: s.gain, pan: s.pan,
              duration: Math.min(C.blockSeconds + C.overlap, (record.tickCount - blockTick) / tickRate),
              position: { ...stem.position, until: Math.min(record.tickCount, blockTick + tickRate * (1 + C.overlap)) } })) stats.bedStarted++;
          }
        }
        blockCursor++;
        if (nextRender < blockCursor) nextRender = blockCursor;
      }
      renderer.discardBefore(time);
      for (const [tick, actions] of plans) if (tick < Math.floor(time) - 1) {
        for (const g of actions) selectedIds.delete(`${tick}/${g.id}`); plans.delete(tick);
      }
      stats.updateMs = performance.now() - began; stats.maxUpdateMs = Math.max(stats.maxUpdateMs, stats.updateMs);
    },
    setLayerEnabled: (layer, enabled) => mixer.setLayerEnabled(layer, enabled),
    getStats: () => ({ ...mixer.getStats(), ...stats, pending: [...plans.values()].reduce((n, p) => n + p.filter(g => !g.played).length, 0),
      analysis: analysis.getStats(), renderer: renderer.getStats() }),
    dispose() { disposed = true; document.removeEventListener('visibilitychange', onVisibility); analysis.dispose(); renderer.dispose(); mixer.dispose(); plans.clear(); selectedIds.clear(); processed.clear(); },
  };
}
