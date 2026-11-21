/** Battlefield effects are independent of the spell/item that applies them. */
import {loadDamageTypeConfig, damageTypeById} from './damageTypes.js';
import {loadEffectConfig, effectById} from './effects.js';
export const BATTLEFIELD_EFFECT_LIST = [];
export function battlefieldEffectById(id) {
 const effect = BATTLEFIELD_EFFECT_LIST.find(effect => effect.id === id);
 if (!effect) throw new Error(`Неизвестный эффект поля боя: ${id}`);
 return effect;
}
export function parseBattlefieldEffectConfig(data, lookupDamage) {
 if (!Array.isArray(data?.battlefieldEffects)) throw new Error('battlefieldEffects: нужен массив');
 const ids = new Set();
 return data.battlefieldEffects.map((effect, index) => {
  const path = `battlefieldEffects[${index}]`;
  if (!effect || !/^[a-z][a-z0-9_]*$/.test(effect.id ?? '') || ids.has(effect.id)) throw new Error(`${path}.id: неверный или повторный ID`);
  ids.add(effect.id);
  for (const field of ['name','description']) for (const locale of ['ru','en']) if (typeof effect[field]?.[locale] !== 'string' || !effect[field][locale].trim()) throw new Error(`${path}.${field}.${locale}: нужен текст`);
  if (effect.system !== 'periodic_damage') throw new Error(`${path}.system: неизвестная система`);
  if (!['source','battle'].includes(effect.lifetime)) throw new Error(`${path}.lifetime: нужен source или battle`);
  for (const field of ['damageMin','damageMax']) if (!Number.isSafeInteger(effect[field]) || effect[field] < 0) throw new Error(`${path}.${field}: неверный урон`);
  if (effect.damageMax < effect.damageMin) throw new Error(`${path}.damageMax: меньше минимума`);
  lookupDamage(effect.damageType);
  if (effect.unitEffect !== undefined) {
   const grant = effect.unitEffect;
   const definition = effectById(grant?.id);
   if (!Number.isFinite(grant.chance) || grant.chance < 0 || grant.chance > 100) throw new Error(`${path}.unitEffect.chance: нужен процент 0–100`);
   if (!Number.isSafeInteger(grant.amount) || grant.amount < (definition.value?.min ?? 1) || grant.amount > (definition.value?.max ?? 999)) throw new Error(`${path}.unitEffect.amount: неверное число`);
  }
  if (effect.duration !== undefined && (!Number.isSafeInteger(effect.duration) || effect.duration < 1 || effect.duration > 999)) throw new Error(`${path}.duration: неверная длительность`);
  if (effect.visual !== undefined && effect.visual !== 'fire_storm') throw new Error(`${path}.visual: неизвестный визуальный эффект`);
  return {...effect};
 });
}
let loaded = false;
export async function loadBattlefieldEffectConfig() {
 if (loaded) return;
 await loadDamageTypeConfig();
 await loadEffectConfig();
 const response = await fetch(new URL('../../config/battlefieldEffects.json', import.meta.url));
 if (!response.ok) throw new Error(`Не удалось загрузить эффекты поля боя (${response.status})`);
 const effects = parseBattlefieldEffectConfig(await response.json(), damageTypeById);
 BATTLEFIELD_EFFECT_LIST.splice(0, Infinity, ...effects);
 loaded = true;
}
