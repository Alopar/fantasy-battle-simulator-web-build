/** Magic owns selection, lifecycle and per-caster readiness. No DOM or weapon state. */
const handlers = {
 battlefield_effects: {
  canCast: (context, spell) => context.canLaunch() && context.canApplyBattlefieldEffects(spell),
  selectTarget: () => 0,
  execute: (context, spell) => context.applyBattlefieldEffects(spell),
 },
 summon: {
  canCast: context => context.canLaunch(),
  selectTarget: (context, spell) => context.findSummonCell(spell),
  execute: (context, spell, target) => context.summon(spell, target),
 },
 enchant_area: {
  canCast: context => context.canLaunch(),
  selectTarget: (context, spell) => context.findTargetAlly(spell),
  execute: (context, spell, target) => context.applyAreaEffect(spell, target),
 },
 enchant_ally: {
  canCast: context => context.canLaunch(),
  selectTarget: (context, spell) => context.findTargetAlly(spell),
  execute: (context, spell, target) => context.applyUnitEffect(spell, target),
 },
 ignite: {
  canCast: context => context.canLaunch(),
  selectTarget: (context, spell) => context.findTargetUnit(spell),
  execute: (context, spell, target) => context.applyUnitEffect(spell, target),
 },
 projectile_cell: {
  canCast: context => context.canLaunch(),
  selectTarget: (context, spell) => context.findTargetCell(spell.range),
  execute: (context, spell, target) => context.launch(spell, target),
 },
 projectile_volley: {
  canCast: (context) => context.canLaunch(),
  selectTarget: (context, spell) => context.findTargetCell(spell.range),
  execute(context, spell, target) {
   for (let i = 0; i < spell.projectileCount; i++) context.launch(spell, target);
  },
 },
};
export const spellCategory = spell => spell.handler === 'summon' ? 'summoning' : spell.targetSide === 'ally' ? 'defensive' : 'offensive';
export function createMagicSystem() {
 return {
  rangeOf(spells) {
   return Math.max(1, ...spells.filter(s => s.targetSide !== 'ally').map(s => s.range ?? 1));
  },
  prepare(spells, context, tier, defensiveOnly = false, rng) {
   const candidates = [];
   for (const spell of spells) {
    if (spell.tier !== tier || (defensiveOnly && spell.targetSide !== 'ally')) continue;
    const handler = handlers[spell.handler];
    if (!handler?.canCast(context, spell)) continue;
    const target = handler.selectTarget(context, spell);
    if (target >= 0) candidates.push({spell, target});
   }
   return candidates.length ? candidates[rng.int(candidates.length)] : null;
  },
  execute({spell}, context) {
   const handler = handlers[spell.handler];
   if (!handler?.canCast(context, spell)) return false;
   // Targets may die or become protected while the caster is preparing.
   const target = handler.selectTarget(context, spell);
   if (target < 0) return false;
   const perform = () => {
    context.beforeCast(spell, target);
    handler.execute(context, spell, target);
    context.afterCast(spell, target);
    return true;
   };
   return context.runAction ? context.runAction(perform) : perform();
  },
 };
}
