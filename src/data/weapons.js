/**
 * Оружие юнитов. Числа, названия и описания читаются из config/weapons.json
 * при запуске (loadWeaponConfig). Тип юнита хранит только id: списки melee, ranged и special
 * в config/units.json.
 *
 * Вид оружия (kind):
 * - melee: удар по врагу в соседней клетке;
 * - ranged: выстрел, пока есть боезапас и враг не вплотную;
 * - breath: специальное. Дыхание конусом с параметрами angle и range.
 *   Направление — на клетку с наибольшим числом врагов в радиусе.
 *   На каждой клетке урон и эффекты оружия получают все бойцы, свои и чужие.
 *
 * Откат в ходах: attackTurns — пауза между применениями этого оружия. За ход юнит применяет
 * каждое готовое оружие один раз. У каждого оружия свой откат.
 *
 * Тип урона — поле damageType, id из config/damageTypes.json. Вместе с группой он определяет
 * сопротивление и избегание цели (core/damage.js). Эффекты попадания лежат в поле effects. Строка «poison:10» вешает
 * эффект с числом, строка «poison» — эффект без числа. Каталог эффектов — config/effects.json.
 */

import { damageTypeById, loadDamageTypeConfig } from './damageTypes.js';
import { effectById, loadEffectConfig } from './effects.js';
import { weaponTypeById, loadWeaponTypeConfig } from './weaponTypes.js';
import { createWeaponParser } from './weapon-parser.js';

/**
 * Текст на русском и английском.
 * @typedef {object} LocalizedText
 * @property {string} ru
 * @property {string} en
 */

/**
 * @typedef {object} Weapon
 * @property {string} id Ключ оружия. На него ссылаются списки в config/units.json.
 * @property {string} type Декоративный тип из config/weaponTypes.json.
 * @property {LocalizedText} name Название.
 * @property {LocalizedText} description Описание.
 * @property {'melee' | 'ranged' | 'breath'} kind Вид.
 * @property {number} damageMin Характеристика: минимальный урон за попадание.
 * @property {number} damageMax Характеристика: максимальный урон за попадание.
 * @property {string} damageType Тип урона: id из config/damageTypes.json.
 * @property {number} attackTurns Характеристика: ходов до следующего применения.
 * @property {number} [range] Характеристика: дальность в клетках. У дальнего оружия больше 1, у дыхания от 1.
 * @property {number} [angle] Полный угол конуса дыхания в градусах, 1–360.
 * @property {number} [ammo] Характеристика: выстрелов за бой. Только у дальнего оружия.
 *   Каждый выстрел тратит одну стрелу, промах тоже. Когда стрелы кончились, это оружие больше не стреляет.
 * @property {WeaponEffectGrant[]} [effects] Эффекты попадания. Нет поля — попадание ничего не накладывает.
 */

/**
 * Эффект, который попадание оружия накладывает на цель.
 * @typedef {object} WeaponEffectGrant
 * @property {string} id Эффект из config/effects.json.
 * @property {number} index Порядковый номер эффекта. По нему бой держит счётчик на юните.
 * @property {number} [amount] Сколько единиц добавить. Есть только у эффекта с полем value.
 */

const CONFIG_URL = new URL('../../config/weapons.json', import.meta.url);


/** @type {Map<string, Weapon>} */
const weaponsById = new Map();

let loaded = false;

/**
 * Загружает config/weapons.json. Повторный вызов ничего не делает.
 * Вызывается из loadUnitConfig до разбора типов.
 * @returns {Promise<void>}
 */
export async function loadWeaponConfig() {
	if (loaded) return;
	await Promise.all([loadEffectConfig(), loadDamageTypeConfig(), loadWeaponTypeConfig()]);
	const response = await fetch(CONFIG_URL);
	if (!response.ok) {
		throw new Error(`Не удалось загрузить конфиг оружия (${response.status})`);
	}
	let data;
	try {
		data = await response.json();
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new Error(`Конфиг оружия не разбирается: ${message}`);
	}
	const weapons = createWeaponParser({damageTypeById, effectById, weaponTypeById}).parseConfig(data);
	weaponsById.clear();
	for (const weapon of weapons) weaponsById.set(weapon.id, weapon);
	loaded = true;
}

/**
 * @param {string} id
 * @returns {Weapon}
 */
export function weaponById(id) {
	const weapon = weaponsById.get(id);
	if (!weapon) throw new Error(`Неизвестное оружие: ${id}`);
	return weapon;
}
