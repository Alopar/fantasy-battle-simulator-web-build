import {battlefieldEffectById} from './battlefield-effects.js';
import {loadSpellConfig, magicDirectionById, magicSchoolById} from './spells.js';

export const EDICTS = new Map();
let load;

export function loadEdictConfig() {
 return load ??= loadCatalog();
}

async function loadCatalog() {
 await loadSpellConfig();
 const response = await fetch(new URL('../../config/edicts.json', import.meta.url));
 if (!response.ok) throw new Error(`Не удалось загрузить эдикты (${response.status})`);
 const {edicts} = await response.json();
 if (!Array.isArray(edicts)) throw new Error('edicts: нужен массив');
 const catalog = new Map();
 for (const edict of edicts) {
  if (!edict || typeof edict.id !== 'string' || !/^[a-z][a-z0-9_]*$/.test(edict.id) || catalog.has(edict.id)) {
   throw new Error('edicts: неверный или повторный ID');
  }
  const effect = battlefieldEffectById(edict.battlefieldEffect);
  if (edict.direction !== 'edict' || effect.lifetime !== 'battle') throw new Error(`Некорректный эдикт: ${edict.id}`);
  magicDirectionById(edict.direction);
  magicSchoolById(edict.school);
  catalog.set(edict.id, {...edict, name:effect.name, description:effect.description, icon:effect.icon});
 }
 for (const [id, edict] of catalog) EDICTS.set(id, edict);
}
