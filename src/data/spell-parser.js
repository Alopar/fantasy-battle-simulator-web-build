/** Pure magic catalog validation, shared by runtime and DevKit. */
const ID = /^[a-z][a-z0-9_]*$/;
export function parseMagicCatalog(data, key) {
 if (!data || !Array.isArray(data[key])) throw new Error(`${key}: нужен массив`);
 const ids = new Set();
 return data[key].map((raw, index) => {
  const path = `${key}[${index}]`;
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !ID.test(raw.id) || ids.has(raw.id)) throw new Error(`${path}.id: неверный или повторный ID`);
  ids.add(raw.id);
  for (const field of ['name', 'description']) for (const lang of ['ru', 'en']) {
   if (typeof raw[field]?.[lang] !== 'string' || !raw[field][lang].trim()) throw new Error(`${path}.${field}.${lang}: нужен текст`);
  }
  return {...raw};
 });
}
export function createSpellParser({directionById, schoolById, damageTypeById, effectById, unitById, battlefieldEffectById}) {
 return {parseConfig(data) {
  return parseMagicCatalog(data, 'spells').map((spell, index) => {
   const path = `spells[${index}]`;
   if (spell.areaCells !== undefined && (!['projectile_cell', 'enchant_area'].includes(spell.handler) || !Number.isSafeInteger(spell.areaCells) || spell.areaCells < 1 || spell.areaCells > 99)) throw new Error(`${path}.areaCells: нужно целое число 1–99 для площадного заклинания`);
   if (!Number.isInteger(spell.tier) || spell.tier < 1 || spell.tier > 3) throw new Error(`${path}.tier: нужен тир 1, 2 или 3`);
   if (spell.direction === 'edict') throw new Error(`${path}.direction: эдикты хранятся в отдельном каталоге`);
   for (const [field, lookup] of [['direction', directionById], ['school', schoolById]]) {
    try { lookup(spell[field]); } catch { throw new Error(`${path}.${field}: неизвестный ID`); }
   }
   if (spell.handler === 'summon') {
    if (spell.targeting !== 'adjacent_cell' || spell.range !== 1) throw new Error(`${path}.targeting: нужна соседняя клетка`);
    const unit = unitById(spell.summonUnit);
    if (unit.neutral || unit.hp <= 0 || (unit.footprint ?? 1) !== 1) throw new Error(`${path}.summonUnit: нужен живой юнит с footprint 1`);
    return spell;
   }
   if (['enchant_ally', 'enchant_area'].includes(spell.handler)) {
    if (spell.handler === 'enchant_area' && spell.areaCells === undefined) throw new Error(`${path}.areaCells: нужно число клеток`);
    if (spell.targeting !== (spell.handler === 'enchant_area' ? 'cell' : 'unit') || spell.targetSide !== 'ally') throw new Error(`${path}.targeting: нужен союзный юнит`);
    const effect = effectById(spell.effect);
    damageTypeById(spell.protectionType);
    if (effect.system !== 'damage_modifier' || effect.damageModifiers?.immunity?.[spell.protectionType] !== true) throw new Error(`${path}.effect: нужен эффект иммунитета`);
    for (const [key,min] of [['range',2]]) if (!Number.isSafeInteger(spell[key]) || spell[key]<min) throw new Error(`${path}.${key}: неверное число`);
    if (spell.duration !== undefined && (!Number.isSafeInteger(spell.duration) || spell.duration < (effect.value?.min ?? 1) || spell.duration > (effect.value?.max ?? 999))) throw new Error(`${path}.duration: неверная длительность`);
    return spell;
   }
   if (spell.handler === 'battlefield_effects') {
    if (spell.targeting !== 'battlefield') throw new Error(`${path}.targeting: нужно battlefield`);
    if (!Array.isArray(spell.battlefieldEffects) || !spell.battlefieldEffects.length || new Set(spell.battlefieldEffects).size !== spell.battlefieldEffects.length) throw new Error(`${path}.battlefieldEffects: нужен непустой список без повторов`);
    for (const id of spell.battlefieldEffects) battlefieldEffectById(id);
    for (const field of ['damageMin','damageMax','damageType','duration']) if (spell[field] !== undefined) throw new Error(`${path}.${field}: параметр принадлежит эффекту поля боя`);
    return spell;
   }
   try { damageTypeById(spell.damageType); } catch { throw new Error(`${path}.damageType: неизвестный ID`); }
   if (spell.handler === 'ignite') {
    if (spell.targeting !== 'unit') throw new Error(`${path}.targeting: нужен unit`);
    const effect = effectById(spell.effect);
    if (effect.system !== 'burning' || spell.damageType !== effect.damageType || spell.damageMin !== effect.damage || spell.damageMax !== effect.damage) throw new Error(`${path}.effect: параметры горения не совпадают`);
    for (const [key,min] of [['range',2],['duration',effect.value.min]]) if (!Number.isSafeInteger(spell[key]) || spell[key]<min) throw new Error(`${path}.${key}: неверное число`);
    if (spell.duration>effect.value.max) throw new Error(`${path}.duration: превышает максимум`);
    return spell;
   }
   if (spell.targeting !== 'projectile'  || !['projectile_volley', 'projectile_cell'].includes(spell.handler)) throw new Error(`${path}.handler: неподдерживаемая механика или нацеливание`);
   for (const [field, min] of [['range',2], ['projectileCount',1], ['damageMin',0], ['damageMax',0]]) {
    if (!Number.isSafeInteger(spell[field]) || spell[field] < min) throw new Error(`${path}.${field}: нужно целое >= ${min}`);
   }
   if (spell.handler === 'projectile_cell' && spell.projectileCount !== 1) throw new Error(`${path}.projectileCount: для взрыва нужен один снаряд`);
   if (spell.damageMax < spell.damageMin) throw new Error(`${path}.damageMax: меньше damageMin`);
   if (!['arrow', 'fire_arrow', 'fireball'].includes(spell.projectileVisual)) throw new Error(`${path}.projectileVisual: неизвестный вид снаряда`);
   return spell;
  });
 }};
}
