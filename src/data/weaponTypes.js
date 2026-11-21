/** Decorative weapon families. They never determine combat behavior. */
const CONFIG_URL = new URL('../../config/weaponTypes.json', import.meta.url);
export const WEAPON_TYPE_LIST = [];
let loaded = false;

export function parseWeaponTypeConfig(data) {
 if (!Array.isArray(data?.weaponTypes) || !data.weaponTypes.length) throw new Error('weaponTypes: нужен непустой каталог');
 const ids = new Set();
 return data.weaponTypes.map(type => {
  if (!type || !/^[a-z][a-z0-9_]*$/.test(type.id) || ids.has(type.id)) throw new Error('weaponTypes: неверный или повторяющийся id');
  ids.add(type.id);
  if (['ru','en'].some(locale => typeof type.name?.[locale] !== 'string' || !type.name[locale].trim())) throw new Error(`weaponTypes.${type.id}: нужно название ru/en`);
  if (type.icon !== `assets/ui/weapon-pictograms/active/${type.id}.png`) throw new Error(`weaponTypes.${type.id}: неверный путь иконки`);
  return {...type};
 });
}

export async function loadWeaponTypeConfig() {
 if (loaded) return;
 const response = await fetch(CONFIG_URL);
 if (!response.ok) throw new Error(`Не удалось загрузить типы оружия (${response.status})`);
 WEAPON_TYPE_LIST.splice(0, WEAPON_TYPE_LIST.length, ...parseWeaponTypeConfig(await response.json()));
 loaded = true;
}

export function weaponTypeById(id) {
 const type = WEAPON_TYPE_LIST.find(type => type.id === id);
 if (!type) throw new Error(`Неизвестный тип оружия: ${id}`);
 return type;
}
