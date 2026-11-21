import { presentationTimeline } from './presentation-time.js';
/** Active battlefield effects. No spell, item, DOM or damage implementation dependency.
 * One instance per effect ID globally; different effects coexist. source is an owner unit
 * or -1 for an unowned source. Only source-bound effects are removed on owner death.
 */
export function createBattlefieldEffects() {
 const active = new Map();
 return {
  canApply: effect => !active.has(effect.id),
  apply(effect, turn, source, changed) {
   if (active.has(effect.id)) return false;
   const instance = {effect, source, remaining:effect.duration ?? -1, nextTurn:turn + 1};
   active.set(effect.id, instance);
   changed(effect, instance.remaining, source);
   return true;
  },
  pulse(turn, execute, changed) {
   for (const instance of [...active.values()]) {
    const {effect, source} = instance;
    if (active.get(effect.id) !== instance || turn < instance.nextTurn) continue;
    execute(effect, source);
    // Finish this whole-field action even if it kills its source; do not pulse again.
    if (active.get(effect.id) !== instance) continue;
    if (instance.remaining > 0) instance.remaining--;
    instance.nextTurn++;
    changed(effect, instance.remaining, source);
    if (instance.remaining === 0) active.delete(effect.id);
   }
  },
  cancelBySource(source, changed) {
   for (const [id, instance] of active) if (instance.source === source && instance.effect.lifetime === 'source') {
    active.delete(id);
    changed(instance.effect, 0, source);
   }
  },
  end(changed) {
   for (const {effect, source} of active.values()) changed(effect, 0, source);
   active.clear();
  },
 };
}
/** History: [tick, battlefield-effect index, remaining pulses (-1 indefinite), source]. */
export function battlefieldEffectsAt(record, time) {
 const active = new Map(), changes = record.battlefieldEffectChanges ?? [];
 const times = presentationTimeline(record).battlefieldEffectTime;
 for (let at = 0; at < changes.length; at += 4) {
  if (times[at / 4] > time) continue;
  const effectIndex = changes[at + 1], remaining = changes[at + 2];
  if (remaining === 0) active.delete(effectIndex);
  else active.set(effectIndex, {effectIndex, remaining, source:changes[at + 3]});
 }
 return [...active.values()];
}
