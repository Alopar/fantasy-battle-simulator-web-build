import {loadBattlefieldEffectConfig, battlefieldEffectById} from './battlefield-effects.js';
import {loadEffectConfig, effectById} from './effects.js';
import {loadDamageTypeConfig, damageTypeById} from './damageTypes.js';
import {parseMagicCatalog, createSpellParser} from './spell-parser.js';
/**
 * @typedef {object} Spell
 * @property {string} id
 * @property {{ru:string,en:string}} name
 * @property {{ru:string,en:string}} description
 * @property {1|2|3} tier
 * @property {string} direction Lore classification only.
 * @property {string} school Lore classification only.
 * @property {'projectile'|'unit'|'cell'|'adjacent_cell'|'battlefield'} targeting Other targeting modes arrive with their mechanics.
 * @property {'projectile_volley'|'projectile_cell'|'ignite'|'enchant_ally'|'enchant_area'|'summon'|'battlefield_effects'} handler
 * @property {string[]} [battlefieldEffects] Independent effects applied by this spell.
 * @property {number} [range]

 * @property {string} [summonUnit]
 * @property {string} [effect]
 * @property {number} [duration]
 * @property {number} [projectileCount]
 * @property {number} [areaCells] Total affected cells (1–99), including the landing cell; defaults to 1.
 * @property {'ally'} [targetSide]
 * @property {string} [protectionType]
 * @property {number} [damageMin]
 * @property {number} [damageMax]
 * @property {string} [damageType]
 * @property {'arrow'|'fire_arrow'|'fireball'} [projectileVisual]
 */
/** @type {Spell[]} */
export const SPELL_LIST = [];
export const MAGIC_DIRECTION_LIST = [];
export const MAGIC_SCHOOL_LIST = [];
const lookup = (rows, id) => {
 const value = rows.find(row => row.id === id);
 if (!value) throw new Error(`Неизвестный ID магии: ${id}`);
 return value;
};
export const spellById = id => lookup(SPELL_LIST, id);
export const magicDirectionById = id => lookup(MAGIC_DIRECTION_LIST, id);
export const magicSchoolById = id => lookup(MAGIC_SCHOOL_LIST, id);
let loaded = false;
export async function loadSpellConfig() {
 if (loaded) return;
 await Promise.all([loadDamageTypeConfig(),loadEffectConfig(),loadBattlefieldEffectConfig()]);
 const read = async name => {
  const response = await fetch(new URL(`../../config/${name}.json`, import.meta.url));
  if (!response.ok) throw new Error(`Не удалось загрузить ${name} (${response.status})`);
  return response.json();
 };
 const [directions, schools, spells, units] = await Promise.all(['magicDirections', 'magicSchools', 'spells', 'units'].map(read));
 const ds = parseMagicCatalog(directions, 'magicDirections');
 const ss = parseMagicCatalog(schools, 'magicSchools');
 const parsed = createSpellParser({directionById:id => lookup(ds,id), schoolById:id => lookup(ss,id), battlefieldEffectById, damageTypeById, effectById, unitById:id => lookup(units.units,id)}).parseConfig(spells);
 MAGIC_DIRECTION_LIST.splice(0, Infinity, ...ds);
 MAGIC_SCHOOL_LIST.splice(0, Infinity, ...ss);
 SPELL_LIST.splice(0, Infinity, ...parsed);
 loaded = true;
}
