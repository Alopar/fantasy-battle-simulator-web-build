/** School mastery is cumulative; explicit spells remain exceptions and keep priority. */
export const PYROMANCY_LEVELS = Object.freeze({pyromancy_adept:1, pyromancy_master:2, pyromancy_magister:3});
// Preserve existing caster priorities independently of catalog order and tier.
const PRIORITY = ['summon_fire_elemental', 'fire_protection', 'mass_fire_protection', 'ignite', 'fireball', 'fire_arrows'];
export function grantedSpells(traits = [], spells = []) {
 const level = Math.max(0, ...traits.map(id => PYROMANCY_LEVELS[id] ?? 0));
 return spells.filter(spell => spell.school === 'pyromancy' && spell.tier <= level)
  .sort((a,b) => (PRIORITY.indexOf(a.id) < 0 ? Infinity : PRIORITY.indexOf(a.id)) - (PRIORITY.indexOf(b.id) < 0 ? Infinity : PRIORITY.indexOf(b.id)));
}
