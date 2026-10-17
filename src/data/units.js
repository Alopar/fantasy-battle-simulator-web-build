/**
 * Типы юнитов. Чистые данные, без логики.
 *
 * Откат оружия в ходах: attackTurns — пауза между применениями одной атаки. За ход юнит применяет
 * каждую готовую атаку один раз. Шагов за ход два, по одному в половине.
 * Черта Быстрый даёт шаг каждый тик, черта Медленный — один шаг за ход.
 * moveTurns на частоту шага не влияет.
 * Ход состоит из 4 тиков (см. TICKS_PER_TURN в core/battle.js). Яд и полёт стрел по-прежнему в тиках.
 *
 * Размеры (таблица терминов и обихода — в docs/gdd.md):
 * - обычный (standard, стандартный): volume 1, делит клетку;
 * - великан (large, крупный; в английской речи goliath): volume равен объёму клетки, клетка целиком;
 * - гигант (huge, огромный; giant): footprint 2, квадрат 2×2;
 * - титан (colossal, колоссальный; titan): footprint 3, квадрат 3×3, в данных пока нет.
 * В интерфейсе пишется термин, в правилах — обиходное слово.
 *
 * Свойства типа (таблица терминов и обихода — в docs/gdd.md):
 * - черта (trait, черта): постоянное правило типа, список в поле traits.
 *   fast («Быстрый»): шаг каждый тик хода;
 *   slow («Медленный»): один шаг за ход;
 * - способность (ability, способность; в речи абилка): действие, которое применяют. Сейчас это атака
 *   (melee, ranged, attacks);
 * - эффект (effect, эффект): состояние со сроком. Сейчас это яд;
 * - характеристика (stat, характеристика; в речи стат): число типа, например здоровье и урон.
 * Визуальные эффекты (VFX) — частицы, не боевой эффект на юните.
 */

/**
 * Способность ближнего боя: бьёт врага в соседней клетке. Урон и откат — характеристики.
 * @typedef {object} MeleeWeapon
 * @property {number} damageMin Характеристика: минимальный урон за удар.
 * @property {number} damageMax Характеристика: максимальный урон за удар.
 * @property {number} attackTurns Характеристика: ходов между ударами.
 */

/**
 * Способность дальнего боя: стреляет снарядами.
 * @typedef {MeleeWeapon & {range: number, ammo: number}} RangedWeapon
 * @property {number} range Характеристика: дальность в клетках. Больше 1, иначе это было бы ближним боем.
 * @property {number} ammo Характеристика: сколько выстрелов юнит может сделать за весь бой. Когда стрелы кончились,
 *   юнит больше не стреляет и идёт в ближний бой (как будто оружия дальнего боя нет).
 */

/**
 * Способность из списка attacks. Вид задаёт kind:
 * - melee: удар по врагу в соседней клетке (любой клетке занятого квадрата гиганта или титана);
 * - breath: ядовитое дыхание по трём клеткам, смежным с квадратом. Основная — с наибольшим числом врагов,
 *   справа и слева от неё берутся тоже смежные клетки. На каждой клетке урон и яд получают все бойцы, свои и чужие.
 * @typedef {object} Attack
 * @property {string} id Ключ атаки.
 * @property {string} name Название для описания.
 * @property {'melee' | 'breath'} kind Вид атаки.
 * @property {number} damageMin Характеристика: минимальный урон за попадание.
 * @property {number} damageMax Характеристика: максимальный урон за попадание.
 * @property {number} attackTurns Характеристика: ходов до следующего применения этой атаки.
 * @property {number} [range] Характеристика: дальность в клетках. Дыхание её не использует: оно бьёт только смежные клетки.
 * @property {number} [poisonTicks] Сколько тиков эффекта яда добавляет попадание (только для breath).
 */

/**
 * @typedef {object} UnitType
 * @property {string} id Ключ типа. Он же имя папки со спрайтами: assets/units/<id>/<набор>/idle.png и attack.png.
 * @property {string} code Один символ для сохранения пресетов. Менять нельзя, иначе старые пресеты сломаются.
 * @property {string} name Название для лога.
 * @property {string} color Цвет метки на карте и в превью пресета.
 * @property {number} hp Характеристика: здоровье.
 * @property {number} moveTurns Оставлено в данных. На частоту шага не влияет.
 * @property {string[]} [traits] Черты типа. Ключи TRAIT_FAST и TRAIT_SLOW.
 *   Быстрый шагает каждый тик, Медленный — один раз за ход.
 * @property {MeleeWeapon | null} melee Способность ближнего боя, или null, если юнит в ближнем бою не дерётся.
 * @property {RangedWeapon | null} ranged Способность дальнего боя, или null. Если есть и враг вплотную,
 *   юнит бьёт способностью ближнего боя, а не стреляет. Стрельба только когда врага нет в соседних клетках.
 * @property {number} volume Объём в единицах клетки. 1 — обычный юнит (в клетке до трёх), равен объёму клетки — великан, занимает клетку целиком.
 * @property {number} scale Масштаб спрайта относительно обычного юнита.
 * @property {number} variants Сколько наборов спрайтов (вариантов внешнего вида) у типа. При создании боя каждому
 *   юниту случайно (по seed) выбирается один набор, чтобы юниты одного типа отличались. Наборы лежат в
 *   assets/units/<id>/<буква>/, буквы идут по порядку: a, b, c...
 * @property {string} body Тип тела для визуальных эффектов удара: flesh — живой (красная кровь), zombie — зомби (зелёная кровь),
 *   bone — кости (осколки). См. data/vfx.js.
 * @property {boolean} [meleeSprites] Есть второй комплект спрайтов для ближнего боя: assets/units/<id>/<буква>/melee/
 *   (idle.png и attack.png, труп общий с основным набором). Пока враг в соседней клетке, юнит показывается этим
 *   комплектом, на расстоянии — основным (лук). См. core/battle.js, событие EVENT_STANCE.
 * @property {boolean} [riderSprites] Есть второй комплект спрайтов со всадником: assets/units/<id>/<буква>/rider/
 *   (idle.png и attack.png). Показывается, пока на юните сидит всадник (см. mount). Труп общий с основным набором.
 * @property {boolean} [attackless] В основном наборе нет кадра атаки: attack.png не нужен, ячейка атаки берёт кадр покоя.
 *   Для лошади без всадника: она не атакует. Комплект со всадником свой attack.png имеет.
 * @property {boolean} [rider] Всадник (рыцарь): ищет свободную лошадь в радиусе MOUNT_RANGE и садится на неё.
 * @property {boolean} [mount] Ездовое животное (боевая лошадь). Без всадника стоит на месте и не атакует. С всадником
 *   бьёт его оружием и ходит своей скоростью. Великан: занимает объём клетки целиком.
 * @property {boolean} [neutral] Нейтральный объект, например дерево: стоит на поле, не ходит, не атакует, не умирает
 *   и не выбирается в редакторе пресетов. Ставится генератором деревьев перед боем (core/trees.js).
 * @property {number} [footprint] Сторона занимаемого квадрата в клетках. Не задано — 1. Гигант занимает 2 (2×2), титан — 3 (3×3).
 *   Юнит стоит левым верхним углом в клетке-якоре; все клетки квадрата полностью его. Квадрат не выходит за поле и не
 *   пересекает нейтральную колонку, оба столбца одной стороны.
 * @property {Attack[]} [attacks] Несколько способностей (зубы, когти, дыхание). Если задано, юнит выбирает атаку сам по
 *   правилам core/battle.js: дыхание в быстрой половине хода, один удар в медленной. Поля melee и ranged
 *   у такого типа не используются.
 */

/** Радиус в клетках, в котором всадник без лошади ищет свободную лошадь своей стороны. */
export const MOUNT_RANGE = 5;
/** Шанс, что удар или стрела по лошади со всадником попадёт во всадника, а не в лошадь. Иначе достаётся лошади. */
export const MOUNT_RIDER_HIT_CHANCE = 0.5;
/** Сколько тиков эффекта яда может накопиться на одном юните. Новые попадания добавляют тики до этого предела. */
export const POISON_MAX_TICKS = 30;
/** Урон эффекта яда за один тик. */
export const POISON_DAMAGE_PER_TICK = 1;
/** Черта «Быстрый»: шаг каждый тик хода. Без черты шаг один раз за половину хода, то есть два раза за ход. */
export const TRAIT_FAST = 'fast';
/** Черта «Медленный»: один шаг за ход. Прошедший удар этот шаг отменяет. */
export const TRAIT_SLOW = 'slow';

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

/** @type {UnitType[]} Индекс в массиве — это то, что хранится в typed arrays симуляции. */
export const UNIT_TYPE_LIST = [
	{
		id: 'warrior',
		code: 'w',
		name: 'Воин',
		body: 'flesh',
		color: '#d6b050',
		hp: 30,
		moveTurns: 1,
		melee: { damageMin: 4, damageMax: 7, attackTurns: 1 },
		ranged: null,
		volume: 1,
		scale: 1,
		variants: 3,
	},
	{
		id: 'skeleton',
		code: 's',
		name: 'Скелет',
		body: 'bone',
		color: '#d9d4c4',
		hp: 18,
		moveTurns: 1,
		melee: { damageMin: 3, damageMax: 6, attackTurns: 1 },
		ranged: null,
		volume: 1,
		scale: 1,
		variants: 1,
	},
	{
		id: 'archer',
		code: 'a',
		name: 'Лучник',
		body: 'flesh',
		color: '#6fb35a',
		hp: 14,
		moveTurns: 1,
		// Нож для боя вплотную.
		melee: { damageMin: 2, damageMax: 4, attackTurns: 1 },
		// Лук: стрелы на дальность до 20 клеток, 3 хода между выстрелами, 10 стрел на бой.
		ranged: { damageMin: 3, damageMax: 5, attackTurns: 3, range: 20, ammo: 10 },
		volume: 1,
		scale: 1,
		variants: 1,
		// Вплотную показывается комплект с коротким мечом.
		meleeSprites: true,
	},
	{
		id: 'skeleton_archer',
		code: 'b',
		name: 'Скелет-лучник',
		body: 'bone',
		color: '#b8c4a0',
		hp: 18,
		moveTurns: 1,
		// Костяной лучник: как у живого лучника, нож для боя вплотную и лук на дальность (3 хода, 10 стрел).
		melee: { damageMin: 2, damageMax: 4, attackTurns: 1 },
		ranged: { damageMin: 3, damageMax: 5, attackTurns: 3, range: 20, ammo: 10 },
		volume: 1,
		scale: 1,
		variants: 1,
		// Вплотную показывается комплект с коротким мечом.
		meleeSprites: true,
	},
	{
		id: 'giant',
		code: 'z',
		name: 'Зомби-великан',
		body: 'zombie',
		color: '#9aa882',
		hp: 90,
		moveTurns: 1,
		// Медленный: один шаг за ход. Удар, который прошёл, этот шаг отменяет.
		traits: [TRAIT_SLOW],
		melee: { damageMin: 9, damageMax: 14, attackTurns: 1 },
		ranged: null,
		volume: 3,
		scale: 1.8,
		variants: 1,
	},
	{
		id: 'knight',
		code: 'k',
		name: 'Рыцарь',
		body: 'flesh',
		color: '#b9c2cc',
		hp: 32,
		moveTurns: 1,
		melee: { damageMin: 5, damageMax: 8, attackTurns: 1 },
		ranged: null,
		volume: 1,
		scale: 1,
		variants: 1,
		// Ищет свободную лошадь в радиусе MOUNT_RANGE и садится на неё. Сидя на лошади, не действует сам.
		rider: true,
	},
	{
		id: 'horse',
		code: 'h',
		name: 'Боевая лошадь',
		body: 'flesh',
		color: '#7a5a3a',
		hp: 40,
		// Скорость лошади со всадником: она ходит своими ногами, а бьёт оружием всадника.
		// Быстрый: шаг каждый тик хода, пока в седле есть всадник. Без всадника лошадь стоит.
		moveTurns: 1,
		traits: [TRAIT_FAST],
		// Сама по себе оружия нет: без всадника лошадь стоит и не атакует, с всадником бьёт его мечом.
		melee: null,
		ranged: null,
		// Великан: три единицы объёма, то есть вся клетка.
		volume: 3,
		scale: 1.5,
		variants: 1,
		// Без всадника кадра атаки нет: idle.png рисуется и в ячейку удара.
		// В седле удар — отдельный кадр rider/attack.png (выпад мечом всадника).
		riderSprites: true,
		attackless: true,
		mount: true,
	},
	{
		id: 'wyrm',
		code: 'v',
		name: 'Вирм',
		body: 'flesh',
		color: '#4f6b3a',
		hp: 160,
		// Гигант: занимает квадрат 2×2 и выталкивает своих обычных юнитов при шаге.
		moveTurns: 1,
		melee: null,
		ranged: null,
		attacks: [
			// Зубы: тяжёлый укус, редко.
			{ id: 'teeth', name: 'Зубы', kind: 'melee', damageMin: 10, damageMax: 14, attackTurns: 1 },
			// Когти: быстрые удары по соседу, слабее.
			{ id: 'claws', name: 'Когти', kind: 'melee', damageMin: 3, damageMax: 5, attackTurns: 1 },
			// Дыхание: три смежные клетки — основная и клетки справа и слева от неё. Травит всех бойцов на них.
			{
				id: 'breath',
				name: 'Дыхание',
				kind: 'breath',
				damageMin: 3,
				damageMax: 5,
				attackTurns: 3,
				poisonTicks: 10,
			},
		],
		footprint: 2,
		volume: 3,
		scale: 3.6,
		variants: 1,
	},
	// Деревья: нейтральные, неубиваемые. Урона не получают, поэтому hp и бойцовые поля не используются.
	// Тип тела нужен только по формату; удары по деревьям визуальных эффектов не дают.
	{
		id: 'pine',
		code: 'p',
		name: 'Ель',
		body: 'wood',
		color: '#2f4a2a',
		hp: 0,
		moveTurns: 0,
		melee: null,
		ranged: null,
		volume: 1,
		scale: 2,
		variants: 1,
		neutral: true,
	},
	{
		id: 'oak',
		code: 'o',
		name: 'Дуб',
		body: 'wood',
		color: '#5b6b3a',
		hp: 0,
		moveTurns: 0,
		melee: null,
		ranged: null,
		volume: 3,
		scale: 3.6,
		variants: 1,
		neutral: true,
	},
];

/**
 * Индексы типов, которые игрок может поставить в пресет (всё, кроме нейтральных объектов).
 * @type {number[]}
 */
export const PLAYER_UNIT_INDEXES = UNIT_TYPE_LIST.map((_, index) => index).filter(
	(index) => !UNIT_TYPE_LIST[index].neutral,
);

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
