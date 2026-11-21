import {spellCategory} from './magic.js';
/** Per-caster decisions and preparation, independent of movement and weapon logic. */
export const castTicksForTier = tier => [0, 2, 4, 8][tier];
export function createMageBehavior(magic, rng) {
 const casters = new Map();
 return {
  tick(unit, spells, tick, context) {
   const turn = Math.floor(tick / 4);
   let state = casters.get(unit);
   // A completed cast spends the whole turn, even if melee contact follows.
   if (state?.turn === turn && state.spent) return true;
   if (context.inMelee()) {
    casters.set(unit, {turn, fighter:true});
    return false;
   }
   if (state?.pending) {
    if (tick < state.readyAt) return true;
    magic.execute(state.pending, context);
    casters.set(unit, {turn, spent:true});
    return true;
   }
   if (state?.turn === turn) return !state.fighter;
   let pending = null;
   const priority=context.spellPriority??'standard';
   const preferred=priority==='standard'?[]:spells.filter(spell=>spellCategory(spell)===priority);
   for(const choices of preferred.length?[preferred,spells]:[spells]) {
    if (turn < 5) {
     for (const defensiveOnly of [true, false]) {
      for (let tier = 1; tier <= 3 && !pending; tier++) pending = magic.prepare(choices, context, tier, defensiveOnly, rng);
      if (pending) break;
     }
    } else {
     const roll = rng.int(100);
     const first = roll < 50 ? 1 : roll < 80 ? 2 : 3;
     for (let offset = 0; offset < 3 && !pending; offset++) pending = magic.prepare(choices, context, (first - 1 + offset) % 3 + 1, false, rng);
    }
    if(pending)break;
   }
   state = pending ? {turn, pending, readyAt:tick + castTicksForTier(pending.spell.tier)} : {turn, fighter:true};
   casters.set(unit, state);
   return !!pending;
  },
 };
}
