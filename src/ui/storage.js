import { armyFromJson, armyToJson, createStarterArmies, entityId } from '../core/army.js';
const STORAGE_KEY = 'fantasy-battle-simulator.armies.v2';
const BATTLE_ARMIES_KEY = 'fantasy-battle-simulator.battle-armies.v1';
export function loadBattleArmyIds() {
 try {
  const ids = JSON.parse(localStorage.getItem(BATTLE_ARMIES_KEY));
  return [0, 1].map(side => typeof ids?.[side] === 'string' ? ids[side] : null);
 } catch { return [null, null]; }
}
export function saveBattleArmyIds(ids) {
 try { localStorage.setItem(BATTLE_ARMIES_KEY, JSON.stringify(ids)); }
 catch (error) { console.warn('Could not save battle army selection', error); }
}
export const newArmyId = entityId;
export function loadArmies() {
 localStorage.removeItem('fantasy-battle-simulator.armies.v1');
 localStorage.removeItem('fantasy-battle-simulator.presets.v1');
 const raw=localStorage.getItem(STORAGE_KEY);
 if(raw===null) { const armies=createStarterArmies(); saveArmies(armies); return armies; }
 try { const list=JSON.parse(raw); return Array.isArray(list)?list.map(armyFromJson).filter(Boolean):[]; }
 catch(error) { console.warn('Invalid army library',error); return []; }
}
export function saveArmies(armies) { localStorage.setItem(STORAGE_KEY,JSON.stringify(armies.map(armyToJson))); }
