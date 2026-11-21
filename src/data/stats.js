/** Display metadata only; combat values remain in the unit configuration. */
const CONFIG_URL = new URL('../../config/stats.json', import.meta.url);
export const STAT_LIST = [];
let loaded = false;

export function parseStatConfig(data) {
 if (!Array.isArray(data?.stats) || !data.stats.length) throw new Error('stats: expected a nonempty catalog');
 const ids = new Set();
 return data.stats.map(stat => {
  if (!stat || !/^[a-z][a-z0-9_]*$/.test(stat.id) || ids.has(stat.id)) throw new Error('stats: invalid or duplicate id');
  ids.add(stat.id);
  for (const field of ['name', 'description']) {
   if (['ru', 'en'].some(locale => typeof stat[field]?.[locale] !== 'string' || !stat[field][locale].trim())) throw new Error(`stats.${stat.id}: missing ${field} ru/en`);
  }
  if (!/^assets\/ui\/stat-pictograms\/active\/[a-z][a-z0-9_]*\.png$/.test(stat.icon)) throw new Error(`stats.${stat.id}: invalid icon path`);
  return {...stat};
 });
}

export async function loadStatConfig() {
 if (loaded) return;
 const response = await fetch(CONFIG_URL);
 if (!response.ok) throw new Error(`Failed to load stats (${response.status})`);
 STAT_LIST.splice(0, STAT_LIST.length, ...parseStatConfig(await response.json()));
 for (const id of ['hp', 'armor', 'volume', 'footprint']) statById(id);
 loaded = true;
}

export function statById(id) {
 const stat = STAT_LIST.find(stat => stat.id === id);
 if (!stat) throw new Error(`Unknown stat: ${id}`);
 return stat;
}
