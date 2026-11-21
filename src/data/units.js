import { loadStatConfig } from './stats.js';
/**
 * Типы юнитов. Числа, названия и описания читаются из config/units.json при запуске
 * (loadUnitConfig). Здесь остаются правила, которые не являются статами типа: радиус посадки
 * и разбор загруженного конфига.
 *
 * Порядок записей в конфиге — это индекс типа в бою и в пресете. Менять его нельзя,
 * иначе старые пресеты сломаются. Буква клетки и цвет метки лежат в config/presets.json.
 * Объекты дописываются следом (data/objects.js) и в этот индекс тоже входят, но в пресет не ставятся.
 *
 * Оружие лежит в config/weapons.json. У типа в полях melee, ranged и special — списки id,
 * одно оружие или несколько. У каждого оружия свой откат (attackTurns). За ход юнит применяет
 * каждое готовое оружие один раз. Шагов за ход два, по одному в половине.
 * Черты лежат в config/traits.json: у типа в поле traits — список id. Поведение черт пока
 * в core/battle.js: Быстрый шагает каждый тик, Медленный — один шаг за ход, Толкающий расталкивает союзников.
 * Ход состоит из 4 тиков (см. TICKS_PER_TURN в core/battle.js). Полёт стрел считается в тиках.
 * Эффекты на юнитах лежат в config/effects.json и срабатывают в начале хода.
 *
 * Размеры (таблица терминов и обихода — в docs/gdd/overview.md):
 * - обычный (standard, стандартный): volume 1, делит клетку;
 * - великан (large, крупный; в английской речи goliath): volume равен объёму клетки, клетка целиком;
 * - гигант (huge, огромный; giant): footprint 2, квадрат 2×2;
 * - титан (colossal, колоссальный; titan): footprint 3, квадрат 3×3, в данных пока нет.
 * В интерфейсе пишется термин, в правилах — обиходное слово.
 *
 * Свойства типа (таблица терминов и обихода — в docs/gdd/overview.md):
 * - черта (trait, черта): постоянное правило типа, список id в поле traits.
 *   Каталог — config/traits.json. Сейчас бой знает fast («Быстрый», шаг каждый тик),
 *   slow («Медленный», один шаг за ход) и pushing («Толкающий», расталкивание союзников).
 * - способность (ability, способность; в речи абилка): действие, которое применяют. Сейчас это оружие
 *   из config/weapons.json: ближнее (melee), дальнее (ranged) и специальное (special, дыхание);
 * - эффект (effect, эффект): состояние, наложенное в бою; обычно бессрочное, ДОТы имеют свой срок. Каталог — config/effects.json:
 *   эффект связан с системой, которую считает бой. Сейчас это отравление. Оружие вешает его строкой в поле effects.
 * - характеристика (stat, характеристика; в речи стат): число типа, например здоровье, броня и урон.
 * Визуальные эффекты (VFX) — частицы, не боевой эффект на юните.
 */

import { loadTraitConfig, traitById } from './traits.js';
import { loadWeaponConfig, weaponById } from './weapons.js';
import { spellById, SPELL_LIST } from './spells.js';
import { loadEdictConfig } from './edicts.js';
import { createUnitParser } from './unit-parser.js';
export { ARMOR_MAX } from './unit-parser.js';

/**
 * Текст на русском и английском. Показывается через ключи unit.<id> и unit.<id>.description,
 * которые loadUnitConfig отдаёт в таблицы локализации.
 * @typedef {object} LocalizedText
 * @property {string} ru
 * @property {string} en
 */

/**
 * @typedef {import('./weapons.js').Weapon} Weapon
 */

/**
 * @typedef {object} UnitType
 * @property {string} id Ключ типа. Без spriteSet он же имя папки спрайтов.
 * @property {string} [spriteSet] Папка комплекта, иначе id.
 * @property {boolean} [officer] May be deployed independently.
 * @property {boolean} [nonRecruitable] Нельзя нанимать отдельно; доступен через призыв или в составе всадника.
 * @property {boolean} [archived] Скрыт из палитры; сохраняется в пресетах и бою.
 * @property {boolean} [noCorpse] После смерти исчезает, не создаёт труп и не требует corpse.png.
 * @property {LocalizedText} name Название.
 * @property {LocalizedText} description Описание.
 * @property {number} hp Характеристика: здоровье.
 * @property {number} armor Характеристика: броня, целое от 0 до ARMOR_MAX.
 *   Вычитается из урона оружия. Срабатывание уже наложенного яда проходит мимо. Если урон оружия не больше брони, здоровье не меняется.
 * @property {import('./damage-schema.js').DamageModifiers} [damageModifiers] Базовые сопротивления и избегание, проценты по группам и типам урона.
 * @property {string[]} [traits] Черты типа: id из config/traits.json.
 *   Быстрый шагает каждый тик, Медленный — один раз за ход. Само правило считает бой.
 * @property {Weapon[]} melee Ближнее оружие, в порядке применения. Пустой список — в ближнем бою не дерётся.
 * @property {Weapon[]} ranged Дальнее оружие, в порядке применения. Пустой список — не стреляет.
 *   Если есть ближнее и враг вплотную, юнит бьёт им, а не стреляет.
 * @property {Weapon[]} special Специальное оружие (дыхание), в порядке применения. Пустой список — нет.
 * @property {import('./spells.js').Spell[]} spells Заклинания в порядке приоритета.
 * @property {Weapon[]} weapons Ближнее, затем дальнее, затем специальное. В этом порядке бой назначает тики.
 * @property {number} volume Объём в единицах клетки. 1 — обычный юнит (в клетке до трёх), равен объёму клетки — великан, занимает клетку целиком.
 * @property {number} scale Масштаб спрайта относительно обычного юнита.
 * @property {string} body Тип тела для визуальных эффектов удара: flesh — живой (красная кровь), zombie — зомби (зелёная кровь),
 *   bone — кости (осколки), fire — огонь (искры). См. data/vfx.js.
 * @property {boolean} [meleeSprites] Второй комплект спрайтов для ближнего боя: assets/units/<id>/melee/
 *   (idle.png и attack.png, труп общий с основным комплектом). Есть только у лучников. Пока враг в соседней клетке,
 *   юнит показывается этим комплектом, на расстоянии — основным (лук). См. core/battle.js, событие EVENT_STANCE.
 * @property {boolean} [riderSprites] Второй комплект спрайтов со всадником: assets/units/<id>/rider/
 *   (idle.png и attack.png). Есть только у ездовых животных. Показывается, пока на юните сидит всадник (см. mount).
 *   Труп общий с основным комплектом.
 * @property {boolean} [attackless] В основном комплекте нет кадра атаки: attack.png не нужен, ячейка атаки берёт кадр покоя.
 *   Для лошади без всадника: она не атакует. Комплект со всадником свой attack.png имеет.
 * @property {boolean} [rider] Всадник (рыцарь): ищет свободную лошадь в радиусе MOUNT_RANGE и садится на неё.
 * @property {boolean} [mount] Ездовое животное (боевая лошадь). Без всадника стоит на месте и не атакует. С всадником
 *   бьёт его оружием и ходит своей скоростью. Великан: занимает объём клетки целиком.
 * @property {boolean} [neutral] Объект поля, а не юнит. В units.json этого поля нет: его ставит загрузка config/objects.json.
 *   Стоит на поле, не ходит, не атакует, не умирает и не выбирается в редакторе пресетов.
 * @property {number} [footprint] Сторона занимаемого квадрата в клетках. Не задано — 1. Гигант занимает 2 (2×2), титан — 3 (3×3).
 *   Юнит стоит левым верхним углом в клетке-якоре; все клетки квадрата полностью его. Квадрат не выходит за поле и не
 *   пересекает нейтральную колонку, оба столбца одной стороны.
 */

/** Радиус в клетках, в котором всадник без лошади ищет свободную лошадь своей стороны. */
export const MOUNT_RANGE = 5;
/** Шанс, что удар или стрела по лошади со всадником попадёт во всадника, а не в лошадь. Иначе достаётся лошади. */
export const MOUNT_RIDER_HIT_CHANCE = 0.5;
const CONFIG_URL = new URL('../../config/units.json', import.meta.url);
/**
 * Типы сущностей боя. Сначала юниты из config/units.json, затем объекты из config/objects.json.
 * Индекс в массиве — это то, что хранится в typed arrays симуляции. Пуст до loadUnitConfig.
 * @type {UnitType[]}
 */
export const UNIT_TYPE_LIST = [];

/**
 * Индексы юнитов, которые игрок может поставить в пресет.
 * Объекты сюда не входят: они дописываются после загрузки и в редакторе не выбираются.
 * Заполняется в loadUnitConfig.
 * @type {number[]}
 */
export const PLAYER_UNIT_INDEXES = [];

let loaded = false;

/**
 * Есть ли у типа черта.
 * @param {UnitType} type
 * @param {string} trait Ключ черты, например TRAIT_FAST.
 * @returns {boolean}
 */
export function hasTrait(type, trait) {
	return type.traits != null && type.traits.includes(trait);
}

/**
 * Сторона квадрата, который занимает тип (см. footprint).
 * @param {UnitType} type
 * @returns {number}
 */
export function footprintOf(type) {
	return type.footprint ?? 1;
}

/**
 * @param {string} id
 * @returns {number} Индекс типа в UNIT_TYPE_LIST.
 */
export function unitTypeIndex(id) {
	const index = UNIT_TYPE_LIST.findIndex((type) => type.id === id);
	if (index < 0) {
		throw new Error(`Неизвестный тип юнита: ${id}`);
	}
	return index;
}

/**
 * Строки названий и описаний для таблиц локализации. Ключи: unit.<id> и unit.<id>.description.
 * Вызывать после loadUnitConfig.
 * @returns {{ru: Record<string, string>, en: Record<string, string>}}
 */
export function unitLocaleTables() {
	/** @type {Record<string, string>} */
	const ru = {};
	/** @type {Record<string, string>} */
	const en = {};
	for (const type of UNIT_TYPE_LIST) {
		if (type.neutral) continue;
		ru[`unit.${type.id}`] = type.name.ru;
		en[`unit.${type.id}`] = type.name.en;
		ru[`unit.${type.id}.description`] = type.description.ru;
		en[`unit.${type.id}.description`] = type.description.en;
	}
	return { ru, en };
}

/**
 * Загружает config/units.json и заполняет UNIT_TYPE_LIST. Повторный вызов ничего не делает.
 * @returns {Promise<void>}
 */
export async function loadUnitConfig() {
	if (loaded) return;
	await loadWeaponConfig();
	await loadEdictConfig();
	await loadTraitConfig();
	await loadStatConfig();
	const response = await fetch(CONFIG_URL);
	if (!response.ok) {
		throw new Error(`Не удалось загрузить конфиг юнитов (${response.status})`);
	}
	let data;
	try {
		data = await response.json();
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new Error(`Конфиг юнитов не разбирается: ${message}`);
	}
	const units = createUnitParser({weaponById, traitById, spellById, spellList: SPELL_LIST}).parseConfig(data);
	UNIT_TYPE_LIST.length = 0;
	UNIT_TYPE_LIST.push(...units);
	PLAYER_UNIT_INDEXES.length = 0;
	for (let index = 0; index < units.length; index++) {
		if (!units[index].archived) PLAYER_UNIT_INDEXES.push(index);
	}
	loaded = true;
}

/**
 * Дописывает объекты в конец списка типов боя. Индексы юнитов не сдвигаются.
 * Вызывать один раз после loadUnitConfig, до пресетов и спрайтов.
 * Длину списка менять нельзя без нужды: от неё зависят части гигантов в сохранённых пресетах.
 * @param {UnitType[]} objects
 */
export function appendObjects(objects) {
	if (!loaded) throw new Error('Сначала загрузите конфиг юнитов');
	for (const object of objects) {
		if (!object.neutral) throw new Error(`Объект «${object.id}» должен быть нейтральным`);
		if (UNIT_TYPE_LIST.some((type) => type.id === object.id)) {
			throw new Error(`Объект «${object.id}» совпадает с id юнита`);
		}
		UNIT_TYPE_LIST.push(object);
	}
}
