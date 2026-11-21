import {EDICTS} from '../data/edicts.js';

export const PLAN_TURNS = [10, 25, 50, 100];
export const PLAN_LOSS_THRESHOLDS = [0, 25, 50, 75];

export const STRATAGEMS = new Map([
 ['all_out_attack', {
  name:{ru:'Все в атаку!', en:'All Out Attack!'},
  icon:'assets/ui/weapon-pictograms/active/sword.png',
  summary:{
   ru:'Армия оставляет текущие приказы и идёт в ближний бой.',
   en:'The army abandons its orders and closes for melee.'
  },
  description:{
   ru:'До конца боя бойцы оставляют текущие приказы, прекращают стрельбу и подготовку заклинаний и идут в ближний бой.',
   en:'For the rest of the battle, fighters abandon their orders, stop shooting and preparing spells, and close for melee.'
  }
 }],
 ['target_shooters', {
  name:{ru:'Удар по стрелкам', en:'Target the Archers'},
  icon:'assets/ui/weapon-pictograms/active/bow.png',
  summary:{
   ru:'Вражеские стрелки становятся приоритетной целью.',
   en:'Enemy ranged units become the priority target.'
  },
  description:{
   ru:'До конца боя армия отдаёт приоритет вражеским стрелкам при движении и атаках оружием. Текущие приказы отрядов сохраняются.',
   en:'For the rest of the battle, the army prioritizes enemy ranged units when moving and attacking with weapons. Squad orders stay in effect.'
  }
 }]
]);

export const PLAN_ACTIONS = {stratagem:STRATAGEMS, edict:EDICTS};

/** A slot is checked once. Zero loss means unconditional. */
export function normalizeBattlePlan(plan = []) {
 if (!Array.isArray(plan)) throw new Error('Invalid battle plan');
 const turns = new Set(), used = new Set();
 return plan.map(entry => {
  const {turn, lossPercent, kind, id} = entry ?? {};
  const action = `${kind}:${id}`;
  if (!PLAN_TURNS.includes(turn) || turns.has(turn) || !PLAN_LOSS_THRESHOLDS.includes(lossPercent)
   || !Object.hasOwn(PLAN_ACTIONS, kind) || !PLAN_ACTIONS[kind].has(id) || used.has(action)) {
   throw new Error('Invalid or duplicate battle plan entry');
  }
  turns.add(turn);
  used.add(action);
  return {turn, lossPercent, kind, id};
 }).sort((a, b) => a.turn - b.turn);
}
