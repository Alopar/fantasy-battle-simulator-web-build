/**
 * Параметры визуальных эффектов (VFX). Чистые данные, без логики.
 *
 * Визуальный эффект возникает из события боя: смерть юнита (вид зависит от body юнита), дыхание
 * или падение промахнувшейся стрелы (земля). Попадание, которое юнит пережил, частиц не даёт.
 * Периодический урон, в том числе яд в начале хода, частиц не даёт: в проигрывании остаётся
 * только цветовая вспышка. На расчёт боя не влияет.
 *
 * Единицы: время в тиках, расстояние в клетках, гравитация в клетках за тик².
 * VFX_SPEED ускоряет проигрывание: та же картина занимает вдвое меньше тиков.
 */

/** Во сколько раз визуальные эффекты проигрываются быстрее тика. 2 — как при тике в 0,25 с. */
export const VFX_SPEED = 2;

/** Форма частицы. Рисуется в ui/vfx.js. */
export const SHAPE_DROP = 0;
/** Осколок кости: неровный вытянутый спрайт. */
export const SHAPE_CHIP = 1;
/** Комок земли: рваная пылевая частица. */
export const SHAPE_CLOD = 2;
/** Пыльный след на земле. */
export const SHAPE_DISC = 3;
export const SHAPE_SMOKE = 4;
export const SHAPE_WISP = 5;
export const SHAPE_SPLAT = 6;
export const SHAPE_LEAF = 7;

/** Виды ударов, индексы в IMPACT_EMITTERS. */
export const IMPACT_FLESH = 0;
export const IMPACT_BONE = 1;
export const IMPACT_GROUND = 2;
/** Зомби: зелёная кровь, капли как у живых. */
export const IMPACT_ZOMBIE = 3;
/** Направленная волна ядовитого дыхания. */
export const IMPACT_BREATH_CLOUD = 4;
export const IMPACT_LEAVES = 5;
/** Искры огненного тела, без крови и наземных пятен. */
export const IMPACT_FIRE = 6;
/** Broad, slowly drifting embers for battlefield fire storms. */
export const IMPACT_FIRE_STORM = 7;
/** Fire arrow striking the ground: hot sparks and charred debris. */
export const IMPACT_FIRE_ARROW_GROUND = 8;
export const IMPACT_FIRE_WAVE = 9;

/** Параметры волны: времена до применения VFX_SPEED, размеры в клетках. */
export const BREATH_WAVE = {
	count: 30,
	interval: 0.065,
	life: [4.4, 6.2],
	travel: 1.5,
	travelPerCell: 0.22,
	size: [0.16, 0.32],
	opacity: 0.85,
	height: 0.24,
	thickness: 0.12,
	colors: [0x94cb27, 0xb5e63d, 0x70a51c, 0xd0ed66],
};
export const FIRE_WAVE = {
	...BREATH_WAVE, count: 20, interval: 0.035, life: [2.8, 3.6],
	travel: 0.8, travelPerCell: 0.3, height: 0.2,
	colors: [0xff5416, 0xff8f20, 0xffc747, 0xffe9a0],
};

/** Тип тела (поле body в data/units.js) -> вид удара. */
export const IMPACT_BY_BODY = {
	flesh: IMPACT_FLESH,
	zombie: IMPACT_ZOMBIE,
	bone: IMPACT_BONE,
	fire: IMPACT_FIRE,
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
 * @property {[number, number]} size Половина размера текстурной частицы в клетках.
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
			count: 18,
			life: 3,
			speed: [0.12, 0.3],
			lift: [0.9, 1.25],
			gravity: 2.4,
			size: [0.018, 0.038],
			colors: [0x8e1212, 0xb31d1d, 0x6e0c0c],
			grow: false,
		},
	],
	// Скелет: серо-белые неровные осколки, немного крупнее капель и кувыркаются.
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
			count: 18,
			life: 3,
			speed: [0.12, 0.3],
			lift: [0.9, 1.25],
			gravity: 2.4,
			size: [0.018, 0.038],
			colors: [0x5a8f1e, 0x6fa82a, 0x3f6b12],
			grow: false,
		},
	],
	// Волна дыхания выпускается направленно в core/vfx.js по BREATH_WAVE.
	[],
	// Небольшой всполох листьев при мгновенном сносе дерева.
	[{
		shape: SHAPE_LEAF, count: 22, life: 2.4,
		speed: [0.25, 0.75], lift: [0.4, 1.1], gravity: 1.6,
		size: [0.045, 0.09], colors: [0x769b36, 0x9fb94b, 0x426827, 0xc2bc65], grow: false,
	}],
	// Огненное тело рассыпается короткими восходящими искрами.
	[{
		shape: SHAPE_WISP, count: 16, life: 1.8,
		speed: [0.1, 0.35], lift: [0.3, 0.8], gravity: 0,
		size: [0.025, 0.055], colors: [0xff782d, 0xffbd45, 0xffef9b], grow: false,
	}],
	[{
		shape: SHAPE_WISP, count: 10, life: 8,
		speed: [0.15, 0.35], lift: [-0.14, -0.08], gravity: 0,
		size: [0.16, 0.30], colors: [0xff782d, 0xffbd45, 0xffef9b], grow: false,
	}],
	[
		{
			shape: SHAPE_WISP, count: 26, life: 1.5,
			speed: [0.30, 0.95], lift: [0.7, 1.8], gravity: 2.2,
			size: [0.018, 0.038], colors: [0xffffff, 0xfff9df, 0xffedb3], grow: false,
		},
		{
			shape: SHAPE_WISP, count: 22, life: 2.0,
			speed: [0.18, 0.75], lift: [0.45, 1.35], gravity: 1.8,
			size: [0.025, 0.05], colors: [0xff6c16, 0xffaa30, 0xffd15a], grow: false,
		},
		{
			shape: SHAPE_CLOD, count: 14, life: 2.4,
			speed: [0.20, 0.65], lift: [0.5, 1.25], gravity: 2.4,
			size: [0.018, 0.042], colors: [0x080809, 0x141110, 0x241b16], grow: false,
		},
		{
			shape: SHAPE_SMOKE, count: 4, life: 3.8,
			speed: [0.04, 0.14], lift: [0.10, 0.23], gravity: 0,
			size: [0.15, 0.24], colors: [0x0c0c0d, 0x191616], grow: true,
		},
	],
];
