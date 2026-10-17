/**
 * Параметры визуальных эффектов (VFX). Чистые данные, без логики.
 *
 * Визуальный эффект возникает из события боя: смерть юнита (вид зависит от body юнита) или падение
 * промахнувшейся стрелы (земля). Попадание, которое юнит пережил, частиц не даёт.
 * На расчёт боя не влияет.
 *
 * Единицы: время в тиках, расстояние в клетках, гравитация в клетках за тик².
 * VFX_SPEED ускоряет проигрывание: та же картина занимает вдвое меньше тиков.
 */

/** Во сколько раз визуальные эффекты проигрываются быстрее тика. 2 — как при тике в 0,25 с. */
export const VFX_SPEED = 2;

/** Форма частицы. Рисуется в ui/vfx.js. */
export const SHAPE_DROP = 0;
/** Осколок кости: плоский квадратик. */
export const SHAPE_CHIP = 1;
/** Комок земли: кубик. */
export const SHAPE_CLOD = 2;
/** Пыльный круг на земле. */
export const SHAPE_DISC = 3;

/** Виды ударов, индексы в IMPACT_EMITTERS. */
export const IMPACT_FLESH = 0;
export const IMPACT_BONE = 1;
export const IMPACT_GROUND = 2;
/** Зомби: зелёная кровь, капли как у живых. */
export const IMPACT_ZOMBIE = 3;
/** Яд, тик отравления: редкие зелёные капли, которые стекают с тела. Без брызг крови. */
export const IMPACT_POISON_DRIP = 4;
/** Струя дыхания из пасти: зелёные брызги, летящие к врагу. */
export const IMPACT_BREATH_MOUTH = 5;
/** Облако дыхания на клетке врага: медленно растущие ядовитые клубы, которые держатся в воздухе. */
export const IMPACT_BREATH_CLOUD = 6;

/**
 * Высота пасти над землёй в долях масштаба юнита (scale). Точка струи дыхания.
 * Для вирма scale 3.6, пасть на высоте около 2.2 клетки.
 */
export const BREATH_MOUTH_HEIGHT = 0.6;

/** Высота облака над клеткой врага, в клетках. */
export const BREATH_TARGET_HEIGHT = 0.45;

/** Тип тела (поле body в data/units.js) -> вид удара. */
export const IMPACT_BY_BODY = {
	flesh: IMPACT_FLESH,
	zombie: IMPACT_ZOMBIE,
	bone: IMPACT_BONE,
};

/** Высота точки удара по земле над поверхностью, в клетках. */
export const GROUND_IMPACT_HEIGHT = 0.02;

/**
 * @typedef {object} Emitter
 * @property {number} shape SHAPE_*.
 * @property {number} count Сколько частиц выпускается за один удар.
 * @property {number} life Время жизни частицы в тиках.
 * @property {[number, number]} speed Горизонтальная скорость, клеток за тик.
 * @property {[number, number]} lift Начальная скорость вверх, клеток за тик.
 * @property {number} gravity Ускорение вниз, клеток за тик². 0 — частица не падает и не останавливается на земле, летит с lift по прямой.
 * @property {[number, number]} size Размер: радиус для капель и кругов, половина стороны для кубиков и осколков.
 * @property {number[]} colors Цвета (0xRRGGBB), выбираются случайно.
 * @property {boolean} grow Размер растёт за время жизни.
 */

/**
 * Эмиттеры для каждого вида удара: индекс — IMPACT_*.
 * @type {Emitter[][]}
 */
export const IMPACT_EMITTERS = [
	// Живой: мелкие капли крови брызгают вверх и в стороны и падают на землю.
	[
		{
			shape: SHAPE_DROP,
			count: 7,
			life: 3,
			speed: [0.12, 0.3],
			lift: [0.9, 1.25],
			gravity: 2.4,
			size: [0.03, 0.045],
			colors: [0x8e1212, 0xb31d1d, 0x6e0c0c],
			grow: false,
		},
	],
	// Скелет: серо-белые осколки-квадратики, немного крупнее капель и кувыркаются.
	[
		{
			shape: SHAPE_CHIP,
			count: 7,
			life: 3.5,
			speed: [0.15, 0.32],
			lift: [0.9, 1.25],
			gravity: 2.6,
			size: [0.045, 0.07],
			colors: [0xf2efe4, 0xd9d4c4, 0xb3ada0, 0x8f8a80],
			grow: false,
		},
	],
	// Земля: пыль. Несколько мелких тёмно-серых и тёмно-коричневых комочков отлетают невысоко.
	[
		{
			shape: SHAPE_CLOD,
			count: 5,
			life: 3,
			speed: [0.15, 0.35],
			lift: [0.7, 1.0],
			gravity: 2.4,
			size: [0.0175, 0.03],
			colors: [0x4a4a4a, 0x5a5a5a, 0x3d3d3d, 0x4a3524, 0x5c4330, 0x3b2a1c],
			grow: false,
		},
	],
	// Зомби: такие же капли, как у живых, но зелёные (гниющая кровь).
	[
		{
			shape: SHAPE_DROP,
			count: 7,
			life: 3,
			speed: [0.12, 0.3],
			lift: [0.9, 1.25],
			gravity: 2.4,
			size: [0.03, 0.045],
			colors: [0x5a8f1e, 0x6fa82a, 0x3f6b12],
			grow: false,
		},
	],
	// Яд: одна-две зелёные капли, которые падают с тела. Тик отравления даёт такую каплю.
	[
		{
			shape: SHAPE_DROP,
			count: 2,
			life: 3,
			speed: [0.02, 0.06],
			lift: [0.2, 0.4],
			gravity: 1.2,
			size: [0.025, 0.035],
			colors: [0x6aa82a, 0x8fd13a, 0x4f8a1c],
			grow: false,
		},
	],
	// Дыхание, пасть: зелёные брызги летят вперёд от пасти и быстро гаснут.
	[
		{
			shape: SHAPE_DROP,
			count: 8,
			life: 4,
			speed: [0.2, 0.42],
			lift: [0.05, 0.22],
			gravity: 0.5,
			size: [0.04, 0.065],
			colors: [0x7fc031, 0x9be04a, 0x5b9a22, 0xc7e86b],
			grow: false,
		},
	],
	// Дыхание, облако: клубы растут и висят над клеткой врага, медленно уплывая в стороны.
	[
		{
			shape: SHAPE_DROP,
			count: 14,
			life: 12,
			speed: [0.03, 0.12],
			lift: [0.01, 0.06],
			gravity: 0,
			size: [0.12, 0.22],
			colors: [0x7fc031, 0x6aa82a, 0x9be04a, 0x4f8a1c],
			grow: true,
		},
	],
];
