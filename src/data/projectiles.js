import { SHAPE_SMOKE, SHAPE_WISP, SHAPE_CHIP } from './vfx.js';

/**
 * Снаряды (стрелы). Чистые данные, без логики.
 *
 * ARROW_SPEED влияет на ход боя: время полёта = ceil(расстояние / скорость), минимум 1 тик.
 * Шанс воткнуться и лимит воткнутых стрел тоже решаются в расчёте боя, но не меняют судьбу юнитов.
 * Остальные поля только для проигрывания и отрисовки.
 */

/**
 * Эмиттер следа или выброса снаряда: формат как у ударов (data/vfx.js), плюс interval.
 * interval — промежуток между выпусками в тиках полёта, должен быть больше 0.
 * @typedef {import('./vfx.js').Emitter & {interval: number}} FlightEmitter
 */

/**
 * Лента следа: непрерывная полупрозрачная полоса за головой снаряда, как инверсионный след самолёта.
 * Ширина и непрозрачность максимальны у головы и падают к хвосту до нуля.
 * @typedef {object} TrailEffect
 * @property {number} history Сколько тиков лента тянется за головой. После падения снаряда лента
 *   стягивается к точке падения за то же время.
 * @property {number} segments Число сегментов ленты. Больше — плавнее, но дороже.
 * @property {number} width Ширина у головы, в клетках.
 * @property {number} opacity Непрозрачность у головы, 0..1.
 * @property {number} color Цвет 0xRRGGBB.
 * @property {{at:number,color:number}[]} [colorStops] Градиент: 0 — конец хвоста, 1 — голова.
 */

/**
 * Эффекты, которые оставляет летящий снаряд. Каждый вид снаряда описывает свой набор.
 * trail — лента следа (см. TrailEffect). particles — дискретные частицы: эмиттеры из data/vfx.js
 * плюс interval, выпускаются каждые interval тиков полёта и живут свою жизнь, даже после падения снаряда.
 * @type {{trail: TrailEffect, particles: FlightEmitter[]}}
 */
export const ARROW_EFFECTS = {
	trail: {
		history: 0.75,
		segments: 16,
		width: 0.06,
		opacity: 0.325,
		color: 0xf4f2ec,
	},
	particles: [],
};

/**
 * Длина модели стрелы в мировых единицах: древко и наконечник (см. ui/projectiles.js). Хвост стрелы
 * лежит на столько позади точки наконечника, если считать вдоль направления полёта. След идёт от хвоста.
 */
export const FIRE_ARROW_EFFECTS = {
	trail: { ...ARROW_EFFECTS.trail, color: 0x100e0d, width: 0.10, opacity: 0.8 },
	particles: [{
		shape: SHAPE_SMOKE, interval: 0.12, count: 1, life: 3.6,
		speed: [0.015, 0.06], lift: [0.06, 0.13], gravity: 0,
		size: [0.10, 0.17], colors: [0x0b0b0c, 0x141213, 0x201b19], grow: true,
	}],
};
/** Fireballs keep their existing luminous trail. */
export const FIREBALL_EFFECTS = {
	trail: {
		...ARROW_EFFECTS.trail, color: 0xff6b13, width: 0.085, opacity: 0.9,
		// Positions run from the tail (0) to the projectile head (1).
		colorStops: [{ at: 0, color: 0xff4810 }, { at: 0.55, color: 0xffa32d }, { at: 1, color: 0xfff9e9 }],
	},
	particles: [{
		shape: SHAPE_WISP, interval: 0.035, count: 1, life: 2.0,
		speed: [0.02, 0.07], lift: [0.04, 0.12], gravity: 0,
		size: [0.07, 0.13], colors: [0xff5512, 0xff8622, 0xffbf48], grow: true,
	}, {
		shape: SHAPE_CHIP, interval: 0.055, count: 2, life: 1.4,
		speed: [0.07, 0.24], lift: [-0.08, 0.18], gravity: 0,
		size: [0.006, 0.013], colors: [0xffffff, 0xfffae4, 0xffe9a6, 0xff861f], grow: false,
	}],
};
export const ARROW_LENGTH = 0.37;

/** Сколько клеток стрела пролетает за один тик. Тик длится 0,5 с, поэтому 8 клеток за тик — как 4 при тике 0,25 с. */
export const ARROW_SPEED = 8;

/**
 * Разброс выстрела. Стрелок целится в клетку, но снаряд может упасть в соседнюю (через клетку и дальше).
 * Шанс смещения зависит от расстояния до цели. До половины дальности смещение возможно только на 1 клетку,
 * с шансом SCATTER_NEAR_CHANCE. Дальше половины шанс растёт линейно и на полной дальности достигает
 * SCATTER_FAR_CHANCE: шанс, что смещение не меньше 1, 2 и 3 клеток. Смещение на k клеток — это случайная
 * клетка на расстоянии ровно k от цели. Значит на полной дальности смещения 0, 1, 2 и 3 клетки
 * выпадают примерно с равными шансами (по 25%).
 */
export const SCATTER_NEAR_CHANCE = 0.05;
export const SCATTER_FAR_CHANCE = [0.75, 0.5, 0.25];

/** Высота дуги полёта в клетках: базовая часть плюс добавка на каждую клетку пути. */
export const ARROW_ARC_BASE = 0.6;
export const ARROW_ARC_PER_CELL = 0.12;

/** Высота выпуска над землёй, в клетках (примерно уровень рук лучника). */
export const ARROW_START_HEIGHT = 0.7;

/**
 * Высота наконечника воткнутой стрелы, в клетках. Отрицательная: наконечник чуть уходит в грунт,
 * поэтому стрела стоит, а не висит над землёй.
 */
export const ARROW_LANDED_HEIGHT = -0.03;

/** Шанс, что промахнувшаяся стрела воткнётся в землю. Остальные промахи пропадают сразу после падения. */
export const ARROW_STUCK_CHANCE = 0.1;

/** Сколько воткнутых стрел может быть в одной клетке. Лишние стрелы, упавшие в неё, пропадают. */
export const MAX_STUCK_ARROWS_PER_CELL = 6;
