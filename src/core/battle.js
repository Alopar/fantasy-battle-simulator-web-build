/**
 * Предрасчёт боя. Весь бой считается до показа и записывается в BattleRecord:
 * поток событий по тикам плюс снимки состояния (keyframes) для быстрой перемотки.
 *
 * Бой состоит из ходов. Ход — TICKS_PER_TURN тиков, две половины по два тика.
 * На обычной скорости тик длится 0,5 с. Выпад и красная вспышка занимают первую половину тика.
 * Откаты оружия считаются в ходах и уменьшаются один раз в начале хода.
 * Яд и полёт стрел остаются в тиках.
 *
 * Правила хода:
 * 1. В начале хода откаты оружия уменьшаются на 1. Живые бойцы (не деревья) перемешиваются по seed боя:
 *    этот порядок решает, кто в одном тике действует раньше. Каждой готовой атаке назначается свой
 *    случайный тик хода. Одна атака — один раз за ход, разные атаки могут пройти все, но не больше
 *    чем тиков в ходе. Размер юнита очередь не меняет.
 * 2. Каждый тик начинается с падения стрел этого тика, затем яд. Потом действуют юниты, у которых
 *    на этот тик назначена атака или шаг. Решение принимается в этот тик, по полю после предыдущих
 *    тиков: смерть от стрелы или яда отменяет ещё не сыгранное действие.
 * 3. Для каждой стороны строятся два поля от клеток врага (оба O(клетки)):
 *    дальность в клетках — прямой и диагональный шаг стоят одинаково, по ней юнит стреляет и останавливается;
 *    поле хода — диагональный шаг дороже прямого, по нему выбирается клетка шага.
 * 4. Атака случается в назначенный тик и только если в этот момент она возможна. Удар — враг в соседней
 *    клетке. Выстрел — есть стрелы, враг в радиусе range и не вплотную: вплотную лучник не стреляет,
 *    стрела и откат лука не тратятся. Дыхание — есть смежная клетка с врагом. Невыполненная атака откат
 *    не начинает. Стрела летит ARROW_SPEED клеток за тик и падает через несколько тиков, в том числе
 *    в другом ходе. Каждый выстрел тратит одну стрелу (ranged.ammo на старте боя). Когда стрелы кончились,
 *    юнит перестаёт стрелять и бьёт оружием melee, а комплект спрайтов переключается на ближний бой.
 *    Откат удара и откат выстрела не связаны. У вирма за ход проходят все готовые атаки, каждая в свой тик.
 * 5. За ход два шага, по одному в каждой половине. Если в половине нет удара, шаг в первом её тике.
 *    Если удар назначен на половину, шаг ждёт его попытки и проходит, только когда удара не случилось.
 *    Удар, который уже прошёл, отменяет шаги до конца хода: шаг и удар в одном ходе возможны только
 *    когда шаг был раньше. Выстрел и дыхание шаг не отменяют. Черта Быстрый (TRAIT_FAST) даёт шаг
 *    каждый тик хода, а не один раз за половину. Удар в этот тик по-прежнему раньше шага: прошедший
 *    удар отменяет шаг только этого тика, следующие тики Быстрый проходит. Черта Медленный (TRAIT_SLOW)
 *    даёт один шаг за ход: он ждёт попытки удара в этом ходе и проходит, только когда удара не
 *    случилось. Прошедший удар отменяет этот шаг. Всадник без лошади в тик шага
 *    садится, если она в соседней клетке, или шагает к ней. Иначе юнит шагает в соседнюю клетку
 *    с меньшим расстоянием до врага, пока не окажется в пределах своей дальности.
 * 6. Падение стрелы. Стрелок целится в клетку, но стрела может отклониться (см. scatterLanding):
 *    клетка падения определяется в момент выстрела, и стрела летит именно туда. В клетке падения
 *    случайная из трёх точек (слотов). Если в этой точке стоит живой юнит любой стороны, он получает
 *    урон, и стрела пропадает (снаряд нейтральный, бьёт и по своим). Иначе стрела промахивается: с шансом
 *    ARROW_STUCK_CHANCE втыкается в землю до конца боя, остальные пропадают. В клетке не больше
 *    MAX_STUCK_ARROWS_PER_CELL воткнутых стрел, лишние пропадают.
 * 7. Шаг. Путь не строится, поэтому A* не используется.
 *    Обычный юнит шагает только в клетку, где есть место для его объёма.
 *    Великан шагает и в клетку со своими обычными юнитами:
 *    - если вокруг клетки цели есть место, обычные выдавливаются на соседние клетки своей стороны
 *      (предпочтительно дальше от врага);
 *    - если места нет (плотная толпа), великан меняется местами с обычными юнитами:
 *      они уходят в клетку, которую он освободил.
 *    Вражеские клетки великан не занимает: с врагами он дерётся как обычный юнит.
 *    Выдавленный юнит в этом ходе больше не шагает.
 * 8. Смерть оставляет труп в клетке смерти, если там меньше MAX_CORPSES_PER_CELL трупов. Трупы не занимают
 *    место и не мешают ходить; позиция в клетке и отражение влево или вправо считаются при отрисовке
 *    (см. core/corpses.js).
 * 9. Спрайт смотрит вправо как нарисован (flip 0) или влево (flip 1). Левая сторона начинает лицом вправо,
 *    правая — лицом влево. Дальше юнит разворачивается туда, куда в последний раз шагнул или атаковал,
 *    если у действия есть разница по колонке. Шаг или удар строго по вертикали поворот не меняет.
 * 10. Деревья (нейтральные объекты, см. core/trees.js) ставятся перед боем после бойцов, по seed и плотности.
 *    Малое дерево занимает один свободный слот клетки, большое — всю клетку. Сторону клетке не задают:
 *    в клетке с деревом могут стоять бойцы любой стороны, пока есть место.
 *    Деревья не ходят, не атакуют, не умирают и не являются целью. Они блокируют ход: клетка с деревом
 *    недоступна великану, а обычный боец займёт только свободный слот. Стрела, упавшая в дерево,
 *    пропадает без урона. Деревья не попадают в список ходов и в подсчёт живых.
 * 11. Комплект спрайтов ближнего боя (поле meleeSprites в data/units.js). В конце каждого тика у таких юнитов
 *    проверяется, стоит ли враг в соседней клетке или кончились ли стрелы. Если состояние изменилось,
 *    пишется EVENT_STANCE.
 *    На ход боя это не влияет: только выбор картинки в проигрывании.
 * 12. Всадник и лошадь (флаги rider и mount в data/units.js). Лошадь занимает клетку целиком.
 *    Всадник без лошади в радиусе MOUNT_RANGE ищет свободную лошадь своей стороны, то есть
 *    без всадника, и бежит к ней. Когда лошадь в соседней клетке, всадник садится (EVENT_MOUNT): выходит из сетки,
 *    а лошадь показывает комплект со всадником. Если в ходе ещё остались тики, лошадь уже может
 *    бить и стрелять оружием всадника. С чертой Быстрый она шагает в каждом оставшемся тике,
 *    который не занял прошедший удар.
 *    У всадника и лошади свои здоровье и своя смерть.
 *    Удар или стрела по лошади со всадником попадает в всадника с шансом
 *    MOUNT_RIDER_HIT_CHANCE, иначе в лошадь. Гибель всадника оставляет труп, лошадь остаётся без всадника.
 *    Гибель лошади спешивает всадника (EVENT_DISMOUNT): он стоит в той же клетке обычным юнитом и может сесть
 *    на другую свободную лошадь рядом. Лошадь без всадника стоит на месте и не атакует.
 *    Откат удара лошади со всадником лежит на лошади и берётся из оружия всадника.
 * 13. Гиганты (footprint 2) и титаны (footprint 3, в данных пока нет). Гигант занимает квадрат 2×2 от клетки-якоря,
 *    титан — 3×3, все клетки квадрата полностью. Шагают на соседний якорь; входящие клетки должны быть свои
 *    или пустые, без дерева и без великана. Своих обычных юнитов выдавливают (или меняются с ними в плотной
 *    толпе), как великаны (см. правило 7). Великаны, другие гиганты и титаны блокируют шаг.
 *    Враг касается квадрата, если касается любой его клетки.
 * 14. Атаки с полем attacks (вирм). У каждой свой откат и свой тик хода, за ход проходят все готовые.
 *    Зубы и когти — удары: половина, куда они попали, шага не даёт. Дыхание шаг не занимает.
 *    Дыхание выбирает смежную с квадратом клетку с наибольшим числом врагов и бьёт её вместе с клетками
 *    справа и слева, которые тоже касаются квадрата. На каждой из трёх клеток урон и яд получают все бойцы,
 *    и свои, и чужие (поле poisonTicks). Один юнит за дыхание получает эффект один раз, даже если занимает две клетки конуса.
 *    Яд тикает в начале каждого тика (EVENT_POISON), это урон без брызг крови. Эффект складывается по тикам,
 *    но не больше POISON_MAX_TICKS.
 *
 * Расчёт можно выполнять порциями через createBattleSolver (для прогресса в UI),
 * либо целиком через simulateBattle.
 *
 * Чистая логика: без DOM и без three.js.
 */

import { createRng } from './rng.js';
import {
	DIAG_NEIGHBOR_DIRS,
	FULL_SLOT,
	Grid,
	MAX_UNITS_PER_CELL,
	ORTHO_NEIGHBOR_DIRS,
	SIDE_NEUTRAL,
	SIDE_NONE,
} from './grid.js';
import { createTreeRng, planTrees } from './trees.js';
import {
	footprintOf,
	hasTrait,
	MOUNT_RANGE,
	MOUNT_RIDER_HIT_CHANCE,
	POISON_DAMAGE_PER_TICK,
	POISON_MAX_TICKS,
	TRAIT_FAST,
	TRAIT_SLOW,
	UNIT_TYPE_LIST,
	unitTypeIndex,
} from '../data/units.js';
import {
	ARROW_SPEED,
	ARROW_STUCK_CHANCE,
	MAX_STUCK_ARROWS_PER_CELL,
	SCATTER_FAR_CHANCE,
	SCATTER_NEAR_CHANCE,
} from '../data/projectiles.js';
import { MAX_CORPSES_PER_CELL } from '../data/corpses.js';

export const EVENT_MOVE = 1;
export const EVENT_ATTACK = 2;
/** Удар: unit — цель (всадник или лошадь), a — урон, b — остаток здоровья, c — клетка цели в момент удара. */
export const EVENT_DAMAGE = 3;
/** Смерть: unit — погибший, a — клетка, в которой он умер. */
export const EVENT_DEATH = 4;
/** Выстрел лучника: unit — стрелок, a — индекс снаряда в projectiles, b — клетка, в которую он целился. */
export const EVENT_SHOOT = 5;
/** Смена комплекта спрайтов: unit — юнит, a — 1, если показывается второй комплект (ближний бой или всадник), 0 — основной. */
export const EVENT_STANCE = 6;
/**
 * Всадник садится на лошадь: unit — всадник, a — лошадь, b — клетка лошади. Всадник выходит из сетки и не рисуется,
 * лошадь показывает комплект со всадником.
 */
export const EVENT_MOUNT = 7;
/**
 * Всадник слезает с лошади: unit — всадник, a — лошадь, b — клетка, c — слот, в который всадник встал
 * (-1, если всадник погиб в седле и вставать некуда). Лошадь без всадника показывает основной комплект.
 */
export const EVENT_DISMOUNT = 8;
/** Эффект яда тикает: unit — отравленный, a — урон за тик, b — остаток здоровья, c — клетка. Не путать с ударом: без брызг крови. */
export const EVENT_POISON = 9;
/** Дыхание: unit — дыхнувший, a — 0 у основной клетки (пасть и поворот) и 1 у боковой (только облако), b — клетка, c — 0. Урон идёт отдельными DAMAGE. */
export const EVENT_BREATH = 10;

const HORSE_TYPE = unitTypeIndex('horse');
/** Сколько атак может быть у одного типа (поле attacks). Нужно, чтобы выделить кулдауны атак на юнита. */
const MAX_ATTACKS = Math.max(0, ...UNIT_TYPE_LIST.map((type) => (type.attacks ? type.attacks.length : 0)));

/**
 * Дальность атак типа (в клетках). У типа с attacks — самая большая дальность, у остальных 1.
 * @param {import('../data/units.js').UnitType} def
 * @returns {number}
 */
function attackReach(def) {
	let reach = 1;
	if (def.attacks) {
		for (const attack of def.attacks) {
			if (attack.range && attack.range > reach) reach = attack.range;
		}
	}
	return reach;
}

/**
 * Квадрат size×size с левым верхним углом в клетке anchor помещается на поле.
 * @param {number} anchor
 * @param {number} size
 * @param {number} width
 * @param {number} height
 * @returns {boolean}
 */
function blockFits(anchor, size, width, height) {
	const x = anchor % width;
	const y = (anchor - x) / width;
	return x + size <= width && y + size <= height;
}

/**
 * Разворот спрайта по колонке: вправо (0) спрайт как нарисован, влево (1) отражён.
 * Одинаковая колонка поворот не меняет — вертикальный шаг и удар в той же колонке оставляют прежний взгляд.
 * @param {Uint8Array} flip
 * @param {number} unit
 * @param {number} fromCell
 * @param {number} toCell Куда шагнул или куда бьёт.
 * @param {number} width
 */
export function faceHorizontal(flip, unit, fromCell, toCell, width) {
	const dx = (toCell % width) - (fromCell % width);
	if (dx > 0) flip[unit] = 0;
	else if (dx < 0) flip[unit] = 1;
}

/** Каждое событие — 5 целых: тип, юнит, аргумент a, аргумент b, аргумент c. */
export const EVENT_STRIDE = 5;

/**
 * Каждый снаряд — 8 целых: стрелок, клетка выстрела, клетка падения (уже с учётом разброса), тик выстрела,
 * тик падения, точка падения (слот 0..2 в клетке падения), юнит-жертва (-1, если промах),
 * воткнулась ли промахнувшаяся стрела в землю (1) или пропала (0).
 */
export const PROJECTILE_STRIDE = 8;

/**
 * Каждый труп — 3 целых: юнит, клетка, тик смерти. Трупы идут в порядке смерти, то есть по тикам.
 */
export const CORPSE_STRIDE = 3;

/** Снимок состояния каждые N тиков, чтобы перемотка не шла от нуля. */
export const KEYFRAME_INTERVAL = 32;

/**
 * Тиков в одном ходе. Две половины по два тика. На скорости 1x тик длится 0,5 с, ход — 2 с.
 */
export const TICKS_PER_TURN = 4;

/** Тиков в одной половине хода. */
const TURN_HALF = TICKS_PER_TURN / 2;

/** Лимит боя в тиках: 1000 тиков — это 250 ходов. */
export const MAX_TICKS = 1000;

/**
 * Соль для выбора наборов спрайтов. Выбор идёт из отдельного потока, а не из rng боя,
 * поэтому тот же seed даёт тот же бой, что и раньше, и только другой внешний вид юнитов.
 */
const VARIANT_SEED_SALT = 0x2f6b9d1;

/**
 * Цена шага в поле хода. Диагональ чуть дороже прямой: на экране она длиннее (√2 ≈ 1.5).
 * Прямой шаг выигрывает, пока путь по диагонали не короче по этой цене.
 */
const MOVE_COST_ORTHO = 2;
const MOVE_COST_DIAG = 3;

/**
 * @typedef {object} UnitSpawn
 * @property {number} side Сторона: 0 или 1.
 * @property {string} type Id типа из UNIT_TYPE_LIST.
 * @property {number} cell Стартовая клетка.
 */

/**
 * @typedef {object} BattleSetup
 * @property {number} width
 * @property {number} height
 * @property {UnitSpawn[]} units
 * @property {number} [treeDensity] Процент клеток с деревом, 0..100. Не задан — деревьев нет.
 */

/**
 * @typedef {object} Keyframe
 * @property {number} tick Состояние после этого количества тиков.
 * @property {Int32Array} cell
 * @property {Uint8Array} slot
 * @property {Int32Array} hp
 * @property {Uint8Array} alive
 * @property {Uint8Array} flip 0 — смотрит вправо, 1 — влево. На снимке, чтобы перемотка не считала взгляд с нуля.
 * @property {Uint8Array} stance 1 — показан второй комплект спрайтов (см. EVENT_STANCE). На снимке по той же причине.
 * @property {Uint8Array} mounted 1 — всадник сидит на лошади и не рисуется отдельно (см. EVENT_MOUNT).
 * @property {Int32Array} rider Для лошади — индекс всадника или -1. Нужен, чтобы перемотка знала, чью клетку двигать вместе с лошадью.
 */

/**
 * @typedef {object} BattleRecord
 * @property {number} seed
 * @property {number} width
 * @property {number} height
 * @property {Uint8Array} unitSides Сторона каждого юнита: 0, 1 или SIDE_NEUTRAL для деревьев.
 *   Деревья идут в конце списка юнитов, после бойцов.
 * @property {Uint8Array} unitTypes Индекс типа каждого юнита в UNIT_TYPE_LIST.
 * @property {Uint8Array} unitVariants Номер набора спрайтов каждого юнита (см. variants в data/units.js).
 *   Выбирается по seed, на ход боя не влияет.
 * @property {number} tickCount
 * @property {number} winner Сторона-победитель, или -1 при ничьей.
 * @property {Int32Array} events Плоский поток событий, stride EVENT_STRIDE.
 * @property {Int32Array} tickEventStart Индекс первого события каждого тика, длина tickCount + 1.
 * @property {Int32Array} projectiles Плоский список снарядов, stride PROJECTILE_STRIDE.
 * @property {Int32Array} projTickStart Индекс первого снаряда, выпущенного в каждом тике, длина tickCount + 1.
 * @property {Int32Array} corpses Плоский список трупов, stride CORPSE_STRIDE: юнит, клетка, тик смерти.
 * @property {Keyframe[]} keyframes keyframes[i] соответствует тику i * KEYFRAME_INTERVAL.
 */

/**
 * @typedef {object} BattleSolver
 * @property {(maxTicks: number) => boolean} step Считает до maxTicks тиков. Возвращает true, когда бой окончен.
 * @property {() => boolean} isFinished
 * @property {() => number} tick Сколько тиков уже посчитано.
 * @property {() => [number, number]} alive Живых юнитов на каждой стороне.
 * @property {() => number} progress Оценка прогресса 0..1. Становится 1 ровно в конце боя.
 * @property {() => BattleRecord} result Запись боя. Доступна только после окончания.
 */

/**
 * Пошаговый расчёт боя.
 * @param {BattleSetup} setup
 * @param {number} seed
 * @returns {BattleSolver}
 */
export function createBattleSolver(setup, seed) {
	const grid = new Grid(setup.width, setup.height);
	const cellCount = grid.cellCount;
	const width = setup.width;
	const height = setup.height;
	const rng = createRng(seed);

	// Сначала бойцы, затем деревья: деревьям достаётся только свободный объём клеток.
	const fighterCount = setup.units.length;
	const fighterSlot = new Uint8Array(fighterCount);
	/** Сторона квадрата каждого бойца (footprint): 1 у обычных и великанов, 2 у гигантов, 3 у титанов. */
	const fighterSize = new Uint8Array(fighterCount);
	for (let i = 0; i < fighterCount; i++) {
		const spawn = setup.units[i];
		const def = UNIT_TYPE_LIST[unitTypeIndex(spawn.type)];
		const size = footprintOf(def);
		fighterSize[i] = size;
		if (size === 1) {
			fighterSlot[i] = grid.place(spawn.cell, spawn.side, i, def.volume);
			continue;
		}
		if (!blockFits(spawn.cell, size, width, height)) {
			throw new Error(`Юнит ${spawn.type} не помещается на поле в клетке ${spawn.cell}`);
		}
		// Гигант занимает все клетки квадрата полностью: каждая клетка получает его id.
		for (let dy = 0; dy < size; dy++) {
			for (let dx = 0; dx < size; dx++) {
				grid.place(spawn.cell + dy * width + dx, spawn.side, i, def.volume);
			}
		}
		fighterSlot[i] = FULL_SLOT;
	}
	const trees = planTrees(grid, setup.treeDensity ?? 0, createTreeRng(seed));

	// Деревья идут следом за бойцами. У них нет хода и атаки, поэтому в очередь ходов они не попадают.
	const n = fighterCount + trees.length;
	const side = new Uint8Array(n);
	const typeIdx = new Uint8Array(n);
	const cell = new Int32Array(n);
	const slot = new Uint8Array(n);
	const hp = new Int32Array(n);
	/** Откат удара в ходах. Не связан с откатом выстрела. У лошади со всадником лежит на лошади. */
	const meleeCd = new Int32Array(n);
	/** Откат выстрела в ходах. */
	const rangedCd = new Int32Array(n);
	/** Стрелы в колчане: для юнитов с ranged — сколько выстрелов осталось, у остальных не используется. */
	const ammo = new Int32Array(n);
	/** Сторона квадрата юнита (footprint). 1 — обычный и великан, 2 — гигант (2×2), 3 — титан (3×3). */
	const size = new Uint8Array(n).fill(1);
	/** Оставшиеся тики эффекта яда. Яд тикает в начале каждого тика (см. runTick), не виден в записи отдельно. */
	const poison = new Int32Array(n);
	/** Кулдауны атак по юниту: atkCd[u * MAX_ATTACKS + k] для k-й атаки типа (поле attacks). */
	const atkCd = new Int32Array(n * MAX_ATTACKS);
	const alive = new Uint8Array(n).fill(1);
	/** 0 — смотрит вправо (спрайт как нарисован), 1 — влево. Левая сторона начинает вправо, правая влево. */
	const flip = new Uint8Array(n);
	/** 1 — показан второй комплект спрайтов (см. EVENT_STANCE). У лучника это ближний бой, у лошади — всадник. */
	const stance = new Uint8Array(n);
	/** Лучники с комплектом ближнего боя: для них проверяется смена комплекта в конце каждого тика. */
	const meleeUnits = [];
	/** Всадник: номер лошади, на которой он сидит, или -1. Всадник в седле не стоит в сетке. */
	const mountOf = new Int32Array(n).fill(-1);
	/** Лошадь: номер всадника в седле, или -1 (лошадь без всадника). */
	const riderOf = new Int32Array(n).fill(-1);
	/** Есть ли в бою лошади: без них поиск свободной лошади всаднику не нужен. */
	let hasHorses = false;
	const liveCount = [0, 0];
	const totalCount = [0, 0];

	for (let i = 0; i < fighterCount; i++) {
		const spawn = setup.units[i];
		const t = unitTypeIndex(spawn.type);
		side[i] = spawn.side;
		flip[i] = spawn.side === 0 ? 0 : 1;
		typeIdx[i] = t;
		cell[i] = spawn.cell;
		slot[i] = fighterSlot[i];
		size[i] = fighterSize[i];
		hp[i] = UNIT_TYPE_LIST[t].hp;
		ammo[i] = UNIT_TYPE_LIST[t].ranged ? UNIT_TYPE_LIST[t].ranged.ammo : 0;
		if (UNIT_TYPE_LIST[t].meleeSprites) meleeUnits.push(i);
		if (UNIT_TYPE_LIST[t].mount) hasHorses = true;
		liveCount[spawn.side]++;
		totalCount[spawn.side]++;
	}
	trees.forEach((tree, k) => {
		const i = fighterCount + k;
		const t = unitTypeIndex(tree.type);
		grid.placeNeutral(tree.cell, i, UNIT_TYPE_LIST[t].volume, tree.slot);
		side[i] = SIDE_NEUTRAL;
		typeIdx[i] = t;
		cell[i] = tree.cell;
		slot[i] = tree.slot;
		hp[i] = UNIT_TYPE_LIST[t].hp;
	});

	/**
	 * Юнит с луком, у которого кончились стрелы. Такой юнит больше не стреляет.
	 * @param {number} u
	 * @returns {boolean}
	 */
	const outOfArrows = (u) => UNIT_TYPE_LIST[typeIdx[u]].ranged !== null && ammo[u] === 0;

	/**
	 * Комплект ближнего боя: враг в соседней клетке или стрелы кончились. Пишет EVENT_STANCE,
	 * только когда значение меняется. Вызывается в конце тика, после всех ходов и ударов,
	 * поэтому показывает итоговое положение тика.
	 */
	const updateStances = () => {
		for (const u of meleeUnits) {
			if (!alive[u]) continue;
			const want = findTarget(u, 1 - side[u]) >= 0 || outOfArrows(u) ? 1 : 0;
			if (want === stance[u]) continue;
			stance[u] = want;
			push(EVENT_STANCE, u, want, 0, 0);
		}
	};

	/** Набор спрайтов каждого юнита: случайный из UNIT_TYPE_LIST[type].variants. */
	const variant = new Uint8Array(n);
	const looks = createRng(seed ^ VARIANT_SEED_SALT);
	for (let i = 0; i < n; i++) {
		variant[i] = looks.int(UNIT_TYPE_LIST[typeIdx[i]].variants);
	}

	/** Поля дальности: fields[s] — клетки до ближайшего врага стороны s (шаг в любую сторону стоит 1). */
	const fields = [new Int32Array(cellCount), new Int32Array(cellCount)];
	/** Поля хода: диагональный шаг дороже прямого. По ним выбирается клетка шага. */
	const moveFields = [new Int32Array(cellCount), new Int32Array(cellCount)];
	const queue = new Int32Array(cellCount);
	/** Списки клеток поля хода по цене. Индекс — цена, значение — голова списка moveNext. */
	const moveHead = new Int32Array(2 * (width + height) + 1);
	const moveNext = new Int32Array(cellCount);
	const order = new Int32Array(n);
	/** Сколько бойцов записано в order на текущий ход. */
	let orderCount = 0;
	/** Тик хода 0..7, в который юнит пробует удар. -1 — в этом ходе удара нет. */
	const meleeTick = new Int8Array(n);
	/** Тик хода, в который юнит пробует выстрел. -1 — выстрела нет. */
	const rangedTick = new Int8Array(n);
	/** Тик хода для атаки из поля attacks: atkTick[u * MAX_ATTACKS + k]. -1 — атака в этом ходе не назначена. */
	const atkTick = new Int8Array(n * MAX_ATTACKS);
	/** 1 — в этом ходе удар уже нанесён. Обычный юнит дальше не шагает. У Быстрого удар гасит только шаг того же тика. */
	const struck = new Uint8Array(n);
	/**
	 * Попытка шага в этом ходе уже была.
	 * Обычный юнит: бит 0 — первая половина, бит 1 — вторая.
	 * Быстрый: бит тика хода 0..3.
	 * Медленный: бит 0 — единственный шаг хода.
	 */
	const stepMask = new Uint8Array(n);
	/** 1 — черта Быстрый, шаг каждый тик хода. Считается по типу один раз: черта не снимается. */
	const fast = new Uint8Array(n);
	/** 1 — черта Медленный, один шаг за ход. */
	const slow = new Uint8Array(n);
	for (let u = 0; u < n; u++) {
		const def = UNIT_TYPE_LIST[typeIdx[u]];
		if (hasTrait(def, TRAIT_FAST)) fast[u] = 1;
		if (hasTrait(def, TRAIT_SLOW)) slow[u] = 1;
	}
	/** 1 — юнита вытолкнули, до конца хода он не шагает. */
	const stepLocked = new Uint8Array(n);
	/** Буфер готовых атак при назначении тиков. -1 — удар, -2 — выстрел, иначе номер атаки в attacks. */
	const readyBuf = new Int8Array(TICKS_PER_TURN);
	/** Буфер свободных тиков хода при назначении атак. */
	const tickBag = new Int8Array(TICKS_PER_TURN);

	/** @type {number[]} */
	const events = [];
	/** @type {number[]} */
	const tickEventStart = [0];
	/** @type {number[]} Плоский список снарядов, stride PROJECTILE_STRIDE. */
	const projectiles = [];
	/** @type {number[]} */
	const projTickStart = [0];
	/** @type {(number[] | undefined)[]} landings[tick] — снаряды, которые падают в этом тике. */
	const landings = [];
	/** Снарядов в полёте. Бой не заканчивается, пока хоть одна стрела не упала. */
	let inFlight = 0;
	/** Сколько воткнутых стрел уже лежит в каждой клетке. */
	const stuckInCell = new Uint8Array(cellCount);
	/** Плоский список трупов, stride CORPSE_STRIDE. */
	/** @type {number[]} */
	const corpses = [];
	/** Сколько трупов уже лежит в каждой клетке. */
	const corpsesInCell = new Uint8Array(cellCount);
	/** @type {Keyframe[]} */
	const keyframes = [];

	const snapshot = (tick) => ({
		tick,
		cell: cell.slice(),
		slot: slot.slice(),
		hp: hp.slice(),
		alive: alive.slice(),
		flip: flip.slice(),
		stance: stance.slice(),
		mounted: Uint8Array.from(mountOf, (horse) => (horse >= 0 ? 1 : 0)),
		rider: riderOf.slice(),
	});
	keyframes.push(snapshot(0));

	const push = (type, unit, a, b, c) => {
		events.push(type, unit, a, b, c);
	};

	/**
	 * Событие шага и разворот в сторону шага.
	 * @param {number} u
	 * @param {number} from
	 * @param {number} to
	 * @param {number} newSlot
	 */
	const pushMove = (u, from, to, newSlot) => {
		faceHorizontal(flip, u, from, to, width);
		// Всадник едет вместе с лошадью: его клетка всегда совпадает с клеткой лошади.
		if (riderOf[u] >= 0) cell[riderOf[u]] = to;
		push(EVENT_MOVE, u, from, to, newSlot);
	};

	/** Расстояние между клетками в клетках (по 8 направлениям, то есть по большей из осей). */
	const cellDistance = (a, b) =>
		Math.max(
			Math.abs((a % width) - (b % width)),
			Math.abs(Math.floor(a / width) - Math.floor(b / width)),
		);

	/**
	 * Заполняет поле дальности до клеток врага, multi-source BFS по 8 направлениям.
	 * Шаг по прямой и по диагонали стоит 1: это расстояние в клетках для стрельбы и остановки.
	 * @param {number} enemySide
	 * @param {Int32Array} field
	 */
	const computeField = (enemySide, field) => {
		field.fill(-1);
		let head = 0;
		let tail = 0;
		for (let c = 0; c < cellCount; c++) {
			if (grid.side[c] === enemySide) {
				field[c] = 0;
				queue[tail++] = c;
			}
		}
		while (head < tail) {
			const c = queue[head++];
			const next = field[c] + 1;
			for (let d = 0; d < 8; d++) {
				const nb = grid.neighbors[c * 8 + d];
				if (nb >= 0 && field[nb] === -1) {
					field[nb] = next;
					queue[tail++] = nb;
				}
			}
		}
	};

	/**
	 * Заполняет поле хода до клеток врага. Прямой шаг стоит MOVE_COST_ORTHO, диагональный — MOVE_COST_DIAG.
	 * Сначала прямые соседи, потом диагональные: прямой шаг дешевле, и первая запись цены уже окончательная.
	 * @param {number} enemySide
	 * @param {Int32Array} field
	 */
	const computeMoveField = (enemySide, field) => {
		field.fill(-1);
		moveHead.fill(-1);
		let maxSeen = 0;
		for (let c = 0; c < cellCount; c++) {
			if (grid.side[c] !== enemySide) continue;
			field[c] = 0;
			moveNext[c] = moveHead[0];
			moveHead[0] = c;
		}
		const relax = (dist, dirs, cost) => {
			const step = dist + cost;
			for (let c = moveHead[dist]; c >= 0; c = moveNext[c]) {
				const base = c * 8;
				for (let i = 0; i < dirs.length; i++) {
					const nb = grid.neighbors[base + dirs[i]];
					if (nb < 0 || field[nb] !== -1) continue;
					field[nb] = step;
					moveNext[nb] = moveHead[step];
					moveHead[step] = nb;
					if (step > maxSeen) maxSeen = step;
				}
			}
		};
		for (let dist = 0; dist <= maxSeen; dist++) {
			relax(dist, ORTHO_NEIGHBOR_DIRS, MOVE_COST_ORTHO);
			relax(dist, DIAG_NEIGHBOR_DIRS, MOVE_COST_DIAG);
		}
	};

	/**
	 * Самый слабый враг в соседних клетках, или -1.
	 * @param {number} u
	 * @param {number} enemySide
	 * @returns {number}
	 */
	const findTarget = (u, enemySide) => {
		const anchor = cell[u];
		const ax = anchor % width;
		const ay = (anchor - ax) / width;
		const sz = size[u];
		let best = -1;
		// Соседи всех клеток квадрата: гигант или титан бьёт врага, который касается любой его клетки.
		for (let dy = 0; dy < sz; dy++) {
			for (let dx = 0; dx < sz; dx++) {
				const c = (ay + dy) * width + ax + dx;
				for (let d = 0; d < 8; d++) {
					const nb = grid.neighbors[c * 8 + d];
					if (nb < 0 || grid.side[nb] !== enemySide) continue;
					for (let s = 0; s < 3; s++) {
						const id = grid.slots[nb * 3 + s];
						// Деревья в клетке врага не цели: их не бьют.
						if (id >= 0 && side[id] !== SIDE_NEUTRAL && (best < 0 || hp[id] < hp[best])) {
							best = id;
						}
					}
				}
			}
		}
		return best;
	};

	/**
	 * Ближайшая клетка с врагом в радиусе range. При равной дальности выбирается случайная,
	 * чтобы выстрелы не сходились в одну точку. Обходит кольца по возрастанию радиуса.
	 * @param {number} from
	 * @param {number} enemySide
	 * @param {number} range
	 * @returns {number} Клетка или -1.
	 */
	const findShotCell = (from, enemySide, range) => {
		const x0 = from % width;
		const y0 = Math.floor(from / width);
		for (let d = 1; d <= range; d++) {
			let best = -1;
			let ties = 0;
			for (let dy = -d; dy <= d; dy++) {
				const y = y0 + dy;
				if (y < 0 || y >= height) continue;
				// Верхняя и нижняя строки кольца целиком, остальные строки — только два края.
				const step = Math.abs(dy) === d ? 1 : 2 * d;
				for (let dx = -d; dx <= d; dx += step) {
					const x = x0 + dx;
					if (x < 0 || x >= width) continue;
					const c = y * width + x;
					if (grid.side[c] !== enemySide) continue;
					ties++;
					if (rng.int(ties) === 0) best = c;
				}
			}
			if (best >= 0) return best;
		}
		return -1;
	};

	/**
	 * Снимает погибшего бойца с сетки. Гигант освобождает все клетки своего квадрата, остальные — свой слот.
	 * @param {number} u
	 */
	const removeFighter = (u) => {
		if (size[u] === 1) {
			grid.remove(cell[u], slot[u]);
			return;
		}
		const ax = cell[u] % width;
		const ay = (cell[u] - ax) / width;
		for (let dy = 0; dy < size[u]; dy++) {
			for (let dx = 0; dx < size[u]; dx++) {
				grid.remove((ay + dy) * width + ax + dx, FULL_SLOT);
			}
		}
	};

	/**
	 * Наносит урон юниту и при смерти снимает его с поля. Всадник в седле не стоит в сетке, поэтому его смерть
	 * клетку не трогает. Гибель лошади под всадником спешивает его в той же клетке.
	 * @param {number} target
	 * @param {number} damage
	 */
	const dealDamage = (target, damage, type = EVENT_DAMAGE) => {
		hp[target] -= damage;
		const left = Math.max(0, hp[target]);
		push(type, target, damage, left, cell[target]);
		if (hp[target] > 0) return;

		alive[target] = 0;
		const deathCell = cell[target];
		if (mountOf[target] >= 0) {
			// Всадник погиб в седле: лошадь остаётся без всадника.
			const horse = mountOf[target];
			mountOf[target] = -1;
			riderOf[horse] = -1;
			stance[horse] = 0;
			push(EVENT_DISMOUNT, target, horse, deathCell, -1);
		} else if (riderOf[target] >= 0) {
			// Лошадь погибла: всадник спешивается и стоит в её клетке обычным юнитом.
			const rider = riderOf[target];
			grid.remove(deathCell, slot[target]);
			const newSlot = grid.place(deathCell, side[rider], rider, 1);
			riderOf[target] = -1;
			mountOf[rider] = -1;
			cell[rider] = deathCell;
			slot[rider] = newSlot;
			stance[target] = 0;
			push(EVENT_DISMOUNT, rider, target, deathCell, newSlot);
		} else {
			removeFighter(target);
		}
		liveCount[side[target]]--;
		push(EVENT_DEATH, target, deathCell, 0, 0);
		// Труп остаётся в клетке смерти, но не больше MAX_CORPSES_PER_CELL. Лишние не появляются.
		if (corpsesInCell[deathCell] < MAX_CORPSES_PER_CELL) {
			corpsesInCell[deathCell]++;
			corpses.push(target, deathCell, tickCount);
		}
	};

	/**
	 * Удар по юниту. Лошадь со всадником получает удар с шансом MOUNT_RIDER_HIT_CHANCE по всаднику, иначе по лошади.
	 * Случайность тратится только для лошади со всадником, поэтому остальные бои не меняются.
	 * @param {number} target
	 * @param {number} damage
	 */
	const strike = (target, damage) => {
		const rider = riderOf[target];
		if (rider >= 0 && rng.float() < MOUNT_RIDER_HIT_CHANCE) dealDamage(rider, damage);
		else dealDamage(target, damage);
	};

	/**
	 * Клетка падения стрелы, выпущенной в клетку aim. Смещение зависит от расстояния до цели:
	 * до половины дальности шанс SCATTER_NEAR_CHANCE на 1 клетку, дальше шанс растёт линейно
	 * до SCATTER_FAR_CHANCE на полной дальности (см. data/projectiles.js). Смещение на k клеток
	 * выбирает случайную клетку на расстоянии ровно k от цели внутри поля. Если таких нет, стрела падает в цель.
	 * @param {number} aim Клетка, в которую целился стрелок.
	 * @param {number} distance Расстояние от стрелка до цели в клетках.
	 * @param {number} range Дальность стрелка.
	 * @returns {number} Клетка падения.
	 */
	const scatterLanding = (aim, distance, range) => {
		const half = range / 2;
		const t = distance <= half ? 0 : Math.min(1, (distance - half) / half);
		const [far1, far2, far3] = SCATTER_FAR_CHANCE;
		const atLeast1 = SCATTER_NEAR_CHANCE + (far1 - SCATTER_NEAR_CHANCE) * t;
		const atLeast2 = far2 * t;
		const atLeast3 = far3 * t;

		const roll = rng.float();
		let shift = 0;
		if (roll < atLeast3) shift = 3;
		else if (roll < atLeast2) shift = 2;
		else if (roll < atLeast1) shift = 1;
		if (shift === 0) return aim;

		const x0 = aim % width;
		const y0 = Math.floor(aim / width);
		let pick = -1;
		let ties = 0;
		for (let dy = -shift; dy <= shift; dy++) {
			const y = y0 + dy;
			if (y < 0 || y >= height) continue;
			// Верхняя и нижняя строки кольца целиком, остальные строки — только два края.
			const step = Math.abs(dy) === shift ? 1 : 2 * shift;
			for (let dx = -shift; dx <= shift; dx += step) {
				const x = x0 + dx;
				if (x < 0 || x >= width) continue;
				ties++;
				if (rng.int(ties) === 0) pick = y * width + x;
			}
		}
		return pick < 0 ? aim : pick;
	};

	/**
	 * Выпускает стрелу в ближайшую клетку с врагом, но падает она в клетку с учётом разброса.
	 * Стрела летит ceil(расстояние до клетки падения / скорость) тиков, минимум 1.
	 * @param {number} u
	 * @param {number} enemy
	 * @param {number} range
	 * @returns {boolean} true, если выстрел был.
	 */
	const shoot = (u, enemy, range) => {
		// После лимита тиков новые выстрелы не начинаются, чтобы бой точно закончился.
		if (tickCount >= MAX_TICKS) return false;
		const from = cell[u];
		const aim = findShotCell(from, enemy, range);
		if (aim < 0) return false;
		// Стрела тратится, как только выпущена: промах тоже стоит стрелы.
		ammo[u]--;

		const landCell = scatterLanding(aim, cellDistance(from, aim), range);
		const flight = Math.max(1, Math.ceil(cellDistance(from, landCell) / ARROW_SPEED));
		const landTick = tickCount + flight;
		const index = projectiles.length / PROJECTILE_STRIDE;
		// Точка падения и жертва выбираются при падении, поэтому пока -1.
		projectiles.push(u, from, landCell, tickCount, landTick, -1, -1, 0);
		(landings[landTick] ??= []).push(index);
		inFlight++;
		faceHorizontal(flip, u, from, aim, width);
		push(EVENT_SHOOT, u, index, aim, 0);
		return true;
	};

	/**
	 * Стрела упала в клетку падения: выбирается случайная точка клетки (слот). Если там стоит живой юнит
	 * любой стороны, он получает урон. Снаряд нейтральный, поэтому бьёт и по своим. Иначе стрела промахивается.
	 * @param {number} index Индекс снаряда.
	 */
	const resolveLanding = (index) => {
		const at = index * PROJECTILE_STRIDE;
		const shooter = projectiles[at];
		const landCell = projectiles[at + 2];
		inFlight--;

		const point = rng.int(MAX_UNITS_PER_CELL);
		projectiles[at + 5] = point;

		// Пустой слот даёт -1, поэтому промах в пустую точку получается без отдельной ветки.
		const victim = grid.slots[landCell * MAX_UNITS_PER_CELL + point];
		projectiles[at + 6] = victim;

		if (victim >= 0) {
			// Дерево останавливает стрелу, но урона не получает: стрела пропадает.
			if (side[victim] === SIDE_NEUTRAL) return;
			const weapon = UNIT_TYPE_LIST[typeIdx[shooter]].ranged;
			strike(victim, rng.range(weapon.damageMin, weapon.damageMax));
			return;
		}

		// Промах: стрела втыкается в землю с малым шансом и только если в клетке есть место для неё.
		if (rng.float() < ARROW_STUCK_CHANCE && stuckInCell[landCell] < MAX_STUCK_ARROWS_PER_CELL) {
			stuckInCell[landCell]++;
			projectiles[at + 7] = 1;
		}
	};

	/**
	 * Может ли юнит объёма volume шагнуть в клетку. Великан идёт и в клетку со своими обычными,
	 * но не в клетку, которую занимает другой великан.
	 * @param {number} nb
	 * @param {number} s
	 * @param {number} volume
	 * @returns {boolean}
	 */
	const canStep = (nb, s, volume) => {
		if (volume <= 1) return grid.canEnter(nb, s, volume);
		// Дерево не выдавливается и не меняется местами: клетка с деревом для великана закрыта.
		if (grid.hasNeutral(nb)) return false;
		if (grid.side[nb] === SIDE_NONE) return true;
		return grid.side[nb] === s && !grid.isFull(nb);
	};

	/**
	 * Переносит юнита в клетку to, освобождая его текущую клетку. Пишет событие перемещения.
	 * @param {number} u
	 * @param {number} to
	 * @param {number} s
	 */
	const relocate = (u, to, s) => {
		const from = cell[u];
		grid.remove(from, slot[u]);
		const newSlot = grid.place(to, s, u, UNIT_TYPE_LIST[typeIdx[u]].volume);
		pushMove(u, from, to, newSlot);
		cell[u] = to;
		slot[u] = newSlot;
	};

	/**
	 * Выдавленный или поменявшийся юнит не шагает до конца этого хода.
	 * @param {number} u
	 */
	const displaced = (u) => {
		stepLocked[u] = 1;
	};

	/**
	 * Обычные юниты стороны s, которые стоят в клетке. Вызывается только для клетки без великана.
	 * @param {number} c
	 * @returns {number[]}
	 */
	const ordinaryUnitsIn = (c) => {
		const ids = [];
		for (let k = 0; k < MAX_UNITS_PER_CELL; k++) {
			const id = grid.slots[c * MAX_UNITS_PER_CELL + k];
			if (id >= 0) ids.push(id);
		}
		return ids;
	};

	/**
	 * Выбирает соседние клетки, куда выдавить обычных юнитов из клетки to. Клетка from (откуда пришёл
	 * великан) не участвует: это запасной путь для обмена. Предпочитаются клетки дальше от врага,
	 * чтобы обычные отходили назад, а не лезли в передние ряды.
	 * @param {number} count Сколько юнитов выдавливаем.
	 * @param {number} to
	 * @param {number} from
	 * @param {number} s
	 * @param {Int32Array} field Поле расстояний стороны s.
	 * @returns {number[] | null} Клетка для каждого юнита или null, если места не хватает.
	 */
	const planPush = (count, to, from, s, field) => {
		const cands = [];
		const room = [];
		for (let d = 0; d < 8; d++) {
			const nb = grid.neighbors[to * 8 + d];
			if (nb < 0 || nb === from || !grid.canEnter(nb, s, 1)) continue;
			cands.push(nb);
			room.push(grid.freeVolume(nb));
		}

		const dests = [];
		for (let i = 0; i < count; i++) {
			let best = -1;
			let bestField = -2;
			let ties = 0;
			for (let k = 0; k < cands.length; k++) {
				if (room[k] === 0) continue;
				const f = field[cands[k]];
				if (f > bestField) {
					bestField = f;
					best = k;
					ties = 1;
				} else if (f === bestField) {
					ties++;
					if (rng.int(ties) === 0) best = k;
				}
			}
			if (best < 0) return null;
			room[best]--;
			dests.push(cands[best]);
		}
		return dests;
	};

	/**
	 * Великан u переходит в клетку to, где стоят его союзники.
	 * Сначала пытается выдавить обычных на соседние клетки. Если места нет, меняется местами:
	 * обычные уходят в клетку, которую великан освободил.
	 * @param {number} u
	 * @param {number} s
	 * @param {number} to
	 * @param {Int32Array} field
	 */
	const moveLarge = (u, s, to, field) => {
		const from = cell[u];
		const victims = ordinaryUnitsIn(to);
		const dests = planPush(victims.length, to, from, s, field);

		if (dests) {
			victims.forEach((v, i) => {
				relocate(v, dests[i], s);
				displaced(v);
			});
			relocate(u, to, s);
			return;
		}

		// Плотная толпа: обмен. Клетка великана полностью свободна, когда он уходит из неё.
		grid.remove(from, FULL_SLOT);
		for (const v of victims) {
			relocate(v, from, s);
			displaced(v);
		}
		const newSlot = grid.place(to, s, u, UNIT_TYPE_LIST[typeIdx[u]].volume);
		pushMove(u, from, to, newSlot);
		cell[u] = to;
		slot[u] = newSlot;
	};

	/**
	 * Дальность, на которой юнит останавливается: дальность дальнего оружия, пока есть стрелы,
	 * иначе 1 (ближний бой).
	 * @param {number} u
	 * @returns {number}
	 */
	const reachOf = (u) => {
		if (UNIT_TYPE_LIST[typeIdx[u]].attacks) return attackReach(UNIT_TYPE_LIST[typeIdx[u]]);
		const ranged = fightingDef(u).ranged;
		return ranged && ammo[u] > 0 ? ranged.range : 1;
	};

	/**
	 * Оружие, которым бьёт юнит. Лошадь со всадником бьёт и стреляет оружием всадника, остальные — своим.
	 * @param {number} u
	 * @returns {import('../data/units.js').UnitType}
	 */
	const fightingDef = (u) => UNIT_TYPE_LIST[typeIdx[riderOf[u] >= 0 ? riderOf[u] : u]];

	/**
	 * Шаг юнита на соседнюю клетку с меньшей ценой хода до врага.
	 * Останавливается по полю дальности, когда враг в пределах досягаемости.
	 * @param {number} u
	 * @param {number} s
	 * @param {Int32Array} reachField Дальность в клетках.
	 * @param {Int32Array} moveField Цена хода, диагональ дороже прямой.
	 * @returns {boolean} true, если юнит перешёл в другую клетку.
	 */
	const tryMove = (u, s, reachField, moveField) => {
		const from = cell[u];
		const def = UNIT_TYPE_LIST[typeIdx[u]];
		if (reachField[from] <= reachOf(u)) return false;

		const curMove = moveField[from];
		let best = -1;
		let bestField = curMove;
		let ties = 0;
		for (let d = 0; d < 8; d++) {
			const nb = grid.neighbors[from * 8 + d];
			if (nb < 0 || !canStep(nb, s, def.volume)) continue;
			const f = moveField[nb];
			if (f < 0) continue;
			if (f < bestField) {
				bestField = f;
				best = nb;
				ties = 1;
			} else if (f === bestField && best >= 0) {
				ties++;
				if (rng.int(ties) === 0) best = nb;
			}
		}
		if (best < 0) return false;

		if (def.volume > 1 && grid.side[best] === s) {
			moveLarge(u, s, best, reachField);
		} else {
			relocate(u, best, s);
		}
		return true;
	};

	/**
	 * @param {number} u
	 */
	/**
	 * Минимальное значение поля по клеткам квадрата size×size с якорем anchor. -1, если все клетки недостижимы.
	 * @param {Int32Array} field
	 * @param {number} anchor
	 * @param {number} sz
	 * @returns {number}
	 */
	const blockMin = (field, anchor, sz) => {
		const ax = anchor % width;
		const ay = (anchor - ax) / width;
		let best = -1;
		for (let dy = 0; dy < sz; dy++) {
			for (let dx = 0; dx < sz; dx++) {
				const v = field[(ay + dy) * width + ax + dx];
				if (v >= 0 && (best < 0 || v < best)) best = v;
			}
		}
		return best;
	};

	/**
	 * Клетка c лежит внутри квадрата с якорем anchor размера sz.
	 * @param {number} c
	 * @param {number} anchor
	 * @param {number} sz
	 * @returns {boolean}
	 */
	const inBlock = (c, anchor, sz) => {
		const ax = anchor % width;
		const ay = (anchor - ax) / width;
		const x = c % width;
		const y = (c - x) / width;
		return x >= ax && x < ax + sz && y >= ay && y < ay + sz;
	};

	/**
	 * Может ли гигант или титан шагнуть в квадрат с якорем to. Клетки, которые квадрат занимает впервые, должны быть
	 * свободны или своими, без дерева и без вражеской клетки. Своих обычных юнитов он выталкивает, а великаны
	 * и другие квадраты (лошадь, зомби-великан, другой гигант) блокируют шаг: как великан в canStep.
	 * @param {number} u
	 * @param {number} from
	 * @param {number} to
	 * @param {number} s
	 * @param {number} sz
	 * @returns {boolean}
	 */
	const canStepBlock = (u, from, to, s, sz) => {
		const tx = to % width;
		const ty = (to - tx) / width;
		for (let dy = 0; dy < sz; dy++) {
			for (let dx = 0; dx < sz; dx++) {
				const c = (ty + dy) * width + tx + dx;
				if (inBlock(c, from, sz)) continue;
				if (grid.hasNeutral(c)) return false;
				const owner = grid.side[c];
				if (owner !== SIDE_NONE && owner !== s) return false;
				for (let k = 0; k < MAX_UNITS_PER_CELL; k++) {
					const id = grid.slots[c * MAX_UNITS_PER_CELL + k];
					if (id >= 0 && id !== u && (size[id] > 1 || UNIT_TYPE_LIST[typeIdx[id]].volume > 1)) return false;
				}
			}
		}
		return true;
	};

	/**
	 * Гигант или титан шагает на квадрат с якорем to. Сначала выталкивает своих обычных юнитов из клеток, которые
	 * квадрат занимает впервые, на соседние клетки своей стороны (дальше от врага — предпочтительнее). Если места нет,
	 * меняется с ними: обычные уходят в клетки, которые квадрат освободил. Выдавленные пропускают шаг в этом тике.
	 * @param {number} u
	 * @param {number} s
	 * @param {number} to Новый якорь.
	 * @param {number} sz
	 * @param {Int32Array} field Поле расстояний стороны s: выше значение — дальше от врага.
	 */
	const moveBlock = (u, s, to, sz, field) => {
		const from = cell[u];
		const fx = from % width;
		const fy = (from - fx) / width;
		const tx = to % width;
		const ty = (to - tx) / width;
		/** @type {number[]} Клетки, которые квадрат занимает впервые. */
		const entering = [];
		/** @type {number[]} Клетки, которые квадрат освобождает. Их столько же, сколько входящих. */
		const leaving = [];
		for (let dy = 0; dy < sz; dy++) {
			for (let dx = 0; dx < sz; dx++) {
				const cn = (ty + dy) * width + tx + dx;
				if (!inBlock(cn, from, sz)) entering.push(cn);
				const co = (fy + dy) * width + fx + dx;
				if (!inBlock(co, to, sz)) leaving.push(co);
			}
		}

		/** @type {number[]} Обычные юниты, которые стоят во входящих клетках. */
		const victims = [];
		for (const e of entering) {
			for (let k = 0; k < MAX_UNITS_PER_CELL; k++) {
				const id = grid.slots[e * MAX_UNITS_PER_CELL + k];
				if (id >= 0 && !victims.includes(id)) victims.push(id);
			}
		}

		// Клетки для выдавливания: соседи входящих клеток, которые не входят в старый и новый квадрат.
		const cands = [];
		const room = [];
		for (const e of entering) {
			for (let d = 0; d < 8; d++) {
				const nb = grid.neighbors[e * 8 + d];
				if (nb < 0 || cands.includes(nb) || inBlock(nb, to, sz) || inBlock(nb, from, sz)) continue;
				if (!grid.canEnter(nb, s, 1)) continue;
				cands.push(nb);
				room.push(grid.freeVolume(nb));
			}
		}
		/** @type {number[]} */
		const dests = [];
		let pushed = true;
		for (let v = 0; v < victims.length && pushed; v++) {
			let best = -1;
			let bestField = -2;
			let ties = 0;
			for (let k = 0; k < cands.length; k++) {
				if (room[k] < 1) continue;
				const f = field[cands[k]];
				if (f > bestField) {
					bestField = f;
					best = k;
					ties = 1;
				} else if (f === bestField) {
					ties++;
					if (rng.int(ties) === 0) best = k;
				}
			}
			if (best < 0) pushed = false;
			else {
				room[best]--;
				dests.push(cands[best]);
			}
		}

		const removeOld = () => {
			for (let dy = 0; dy < sz; dy++) {
				for (let dx = 0; dx < sz; dx++) {
					grid.remove((fy + dy) * width + fx + dx, FULL_SLOT);
				}
			}
		};
		const placeNew = () => {
			for (let dy = 0; dy < sz; dy++) {
				for (let dx = 0; dx < sz; dx++) {
					grid.place((ty + dy) * width + tx + dx, s, u, UNIT_TYPE_LIST[typeIdx[u]].volume);
				}
			}
		};

		if (pushed) {
			victims.forEach((v, i) => {
				relocate(v, dests[i], s);
				displaced(v);
			});
			removeOld();
			placeNew();
		} else {
			// Плотная толпа: входящие клетки меняются с освобождаемыми по ближайшей паре.
			/** @type {[number, number][]} */
			const pairs = [];
			const taken = new Uint8Array(leaving.length);
			for (const e of entering) {
				let best = -1;
				let bestDist = Infinity;
				for (let j = 0; j < leaving.length; j++) {
					if (taken[j]) continue;
					const dist = cellDistance(e, leaving[j]);
					if (dist < bestDist) {
						bestDist = dist;
						best = j;
					}
				}
				taken[best] = 1;
				pairs.push([e, leaving[best]]);
			}
			removeOld();
			for (const [e, l] of pairs) {
				/** @type {number[]} */
				const ids = [];
				for (let k = 0; k < MAX_UNITS_PER_CELL; k++) {
					const id = grid.slots[e * MAX_UNITS_PER_CELL + k];
					if (id >= 0 && !ids.includes(id)) ids.push(id);
				}
				for (const id of ids) {
					relocate(id, l, s);
					displaced(id);
				}
			}
			placeNew();
		}

		pushMove(u, from, to, FULL_SLOT);
		cell[u] = to;
		slot[u] = FULL_SLOT;
	};

	/**
	 * Шаг гиганта или титана на соседний якорь с меньшей ценой хода до врага. Останавливается, когда какая-либо клетка
	 * квадрата в пределах досягаемости атак.
	 * @param {number} u
	 * @param {number} s
	 * @param {Int32Array} reachField Дальность в клетках.
	 * @param {Int32Array} moveField Цена хода.
	 * @returns {boolean} true, если гигант или титан перешёл на другой якорь.
	 */
	const tryMoveBlock = (u, s, reachField, moveField) => {
		const sz = size[u];
		const from = cell[u];
		if (blockMin(reachField, from, sz) <= reachOf(u)) return false;

		const curMove = blockMin(moveField, from, sz);
		let best = -1;
		let bestField = curMove;
		let ties = 0;
		for (let d = 0; d < 8; d++) {
			const nb = grid.neighbors[from * 8 + d];
			if (nb < 0 || !blockFits(nb, sz, width, height) || !canStepBlock(u, from, nb, s, sz)) continue;
			const f = blockMin(moveField, nb, sz);
			if (f < 0) continue;
			if (f < bestField) {
				bestField = f;
				best = nb;
				ties = 1;
			} else if (f === bestField && best >= 0) {
				ties++;
				if (rng.int(ties) === 0) best = nb;
			}
		}
		if (best < 0) return false;
		moveBlock(u, s, best, sz, reachField);
		return true;
	};

	/** Буфер юнитов одной клетки для дыхания: до трёх бойцов и их всадников. */
	const hitBuf = new Int32Array(6);
	/** Три клетки конуса дыхания: основная и две по бокам. */
	const breathCells = new Int32Array(3);
	/** Метка последнего дыхания, которое уже задело юнита. Юнит в двух клетках конуса получает эффект один раз. */
	const breathSeen = new Int32Array(n);
	let breathMark = 0;

	/**
	 * Собирает юнитов клетки в hitBuf без повторов: бойцы и всадники лошадей, которые сидят в седле.
	 * @param {number} c
	 * @returns {number} Сколько юнитов записано.
	 */
	const unitsInCell = (c) => {
		let count = 0;
		const add = (id) => {
			for (let j = 0; j < count; j++) if (hitBuf[j] === id) return;
			hitBuf[count++] = id;
		};
		for (let k = 0; k < MAX_UNITS_PER_CELL; k++) {
			const id = grid.slots[c * MAX_UNITS_PER_CELL + k];
			if (id < 0) continue;
			add(id);
			if (riderOf[id] >= 0) add(riderOf[id]);
		}
		return count;
	};

	/**
	 * Клетка касается квадрата с якорем (ax, ay), но не входит в него.
	 * @param {number} x
	 * @param {number} y
	 * @param {number} ax
	 * @param {number} ay
	 * @param {number} sz
	 * @returns {boolean}
	 */
	const touchesBlock = (x, y, ax, ay, sz) => {
		if (x < 0 || y < 0 || x >= width || y >= height) return false;
		const dx = x < ax ? ax - x : x > ax + sz - 1 ? x - (ax + sz - 1) : 0;
		const dy = y < ay ? ay - y : y > ay + sz - 1 ? y - (ay + sz - 1) : 0;
		return Math.max(dx, dy) === 1;
	};

	/**
	 * Сколько живых врагов на клетке, считая всадника в седле. Деревья не считаются.
	 * @param {number} c
	 * @param {number} enemySide
	 * @returns {number}
	 */
	const enemyCount = (c, enemySide) => {
		const total = unitsInCell(c);
		let count = 0;
		for (let i = 0; i < total; i++) {
			const id = hitBuf[i];
			if (alive[id] && side[id] === enemySide) count++;
		}
		return count;
	};

	/**
	 * Конус дыхания: смежная клетка с наибольшим числом врагов и две клетки справа и слева от неё,
	 * которые тоже касаются квадрата. При равном числе врагов основная клетка выбирается случайно.
	 * Клетки пишутся в breathCells: сначала основная, потом боковые. Боковая за краем поля не берётся.
	 * @param {number} u
	 * @param {number} enemySide
	 * @returns {number} Сколько клеток в конусе, 0 если дышать некуда.
	 */
	const findBreathCells = (u, enemySide) => {
		const anchor = cell[u];
		const ax = anchor % width;
		const ay = (anchor - ax) / width;
		const sz = size[u];
		let best = -1;
		let bestCount = 0;
		let ties = 0;
		const yEnd = Math.min(height - 1, ay + sz);
		const xEnd = Math.min(width - 1, ax + sz);
		for (let y = Math.max(0, ay - 1); y <= yEnd; y++) {
			for (let x = Math.max(0, ax - 1); x <= xEnd; x++) {
				if (!touchesBlock(x, y, ax, ay, sz)) continue;
				const c = y * width + x;
				if (grid.side[c] !== enemySide) continue;
				const count = enemyCount(c, enemySide);
				if (count === 0) continue;
				if (count > bestCount) {
					best = c;
					bestCount = count;
					ties = 1;
				} else if (count === bestCount) {
					ties++;
					if (rng.int(ties) === 0) best = c;
				}
			}
		}
		if (best < 0) return 0;
		breathCells[0] = best;
		let written = 1;
		const bx = best % width;
		const by = (best - bx) / width;
		const flankX = [0, 0, -1, 1];
		const flankY = [-1, 1, 0, 0];
		for (let i = 0; i < 4; i++) {
			const x = bx + flankX[i];
			const y = by + flankY[i];
			if (!touchesBlock(x, y, ax, ay, sz)) continue;
			breathCells[written++] = y * width + x;
		}
		return written;
	};

	/**
	 * Дыхание по одной клетке конуса: облако, урон и яд каждому живому бойцу на клетке.
	 * Сторона не важна: свои травятся так же, как чужие. Деревья не бойцы и не задеваются.
	 * Юнит, уже задетый этим дыханием, пропускается. Всадник лошади получает то же, что и лошадь.
	 * @param {number} u
	 * @param {number} target
	 * @param {import('../data/units.js').Attack} attack
	 * @param {boolean} primary Основная клетка: поворот и струя из пасти. Боковая даёт только облако.
	 */
	const breatheCell = (u, target, attack, primary) => {
		if (primary) faceHorizontal(flip, u, cell[u], target, width);
		push(EVENT_BREATH, u, primary ? 0 : 1, target, 0);
		const count = unitsInCell(target);
		const victims = Array.from(hitBuf.subarray(0, count));
		for (const id of victims) {
			if (!alive[id] || side[id] === SIDE_NEUTRAL || breathSeen[id] === breathMark) continue;
			breathSeen[id] = breathMark;
			dealDamage(id, rng.range(attack.damageMin, attack.damageMax));
			if (alive[id]) poison[id] = Math.min(POISON_MAX_TICKS, poison[id] + (attack.poisonTicks ?? 0));
		}
	};

	/**
	 * Юнит может действовать в этот тик: живой боец, не всадник в седле и не лошадь без всадника.
	 * @param {number} u
	 * @returns {boolean}
	 */
	const canAct = (u) => {
		if (!alive[u] || side[u] === SIDE_NEUTRAL) return false;
		if (mountOf[u] >= 0) return false;
		const def = UNIT_TYPE_LIST[typeIdx[u]];
		return !(def.mount && riderOf[u] < 0);
	};

	/**
	 * Свободная лошадь той же стороны, что и юнит u, ближайшая в радиусе MOUNT_RANGE. Свободная — без всадника.
	 * Лошадь занимает клетку целиком, поэтому её id лежит в первом слоте клетки.
	 * @param {number} u
	 * @returns {number} Id лошади или -1.
	 */
	const findFreeHorse = (u) => {
		const s = side[u];
		const from = cell[u];
		const x0 = from % width;
		const y0 = Math.floor(from / width);
		const yEnd = Math.min(height - 1, y0 + MOUNT_RANGE);
		const xEnd = Math.min(width - 1, x0 + MOUNT_RANGE);
		let best = -1;
		let bestDist = MOUNT_RANGE + 1;
		for (let y = Math.max(0, y0 - MOUNT_RANGE); y <= yEnd; y++) {
			for (let x = Math.max(0, x0 - MOUNT_RANGE); x <= xEnd; x++) {
				const c = y * width + x;
				if (grid.side[c] !== s || !grid.isFull(c)) continue;
				const id = grid.slots[c * MAX_UNITS_PER_CELL];
				if (id < 0 || typeIdx[id] !== HORSE_TYPE || riderOf[id] >= 0) continue;
				const dist = cellDistance(from, c);
				if (dist < bestDist) {
					bestDist = dist;
					best = id;
				}
			}
		}
		return best;
	};

	/**
	 * Всадник садится на лошадь, которая стоит в соседней клетке. Всадник выходит из сетки,
	 * а лошадь получает его в седло и показывает комплект со всадником.
	 * @param {number} u Всадник.
	 * @param {number} horse Лошадь.
	 */
	const mountRider = (u, horse) => {
		const at = cell[horse];
		grid.remove(cell[u], slot[u]);
		mountOf[u] = horse;
		riderOf[horse] = u;
		cell[u] = at;
		slot[u] = FULL_SLOT;
		stance[horse] = 1;
		push(EVENT_MOUNT, u, horse, at, 0);
	};

	/**
	 * Шаг всадника к клетке лошади: на соседнюю клетку, которая ближе к ней и куда он может войти.
	 * @param {number} u
	 * @param {number} s
	 * @param {number} target Клетка лошади.
	 * @returns {boolean} true, если всадник перешёл в другую клетку.
	 */
	const stepToward = (u, s, target) => {
		const from = cell[u];
		let best = -1;
		let bestDist = cellDistance(from, target);
		let ties = 0;
		for (let d = 0; d < 8; d++) {
			const nb = grid.neighbors[from * 8 + d];
			if (nb < 0 || !grid.canEnter(nb, s, 1)) continue;
			const dist = cellDistance(nb, target);
			if (dist < bestDist) {
				bestDist = dist;
				best = nb;
				ties = 1;
			} else if (dist === bestDist && best >= 0) {
				ties++;
				if (rng.int(ties) === 0) best = nb;
			}
		}
		if (best < 0) return false;
		relocate(u, best, s);
		return true;
	};

	/**
	 * Назначает каждой готовой атаке свой тик хода, начиная с fromPhase. Тики не повторяются.
	 * Выстрел и удар обычного юнита — это тоже отдельные атаки. Неготовая атака тик не получает.
	 * @param {number} u
	 * @param {number} fromPhase Первый тик хода, который ещё можно занять.
	 */
	const scheduleAttacks = (u, fromPhase) => {
		meleeTick[u] = -1;
		rangedTick[u] = -1;
		const base = u * MAX_ATTACKS;
		for (let k = 0; k < MAX_ATTACKS; k++) atkTick[base + k] = -1;
		if (fromPhase >= TICKS_PER_TURN) return;

		let readyCount = 0;
		const own = UNIT_TYPE_LIST[typeIdx[u]];
		if (own.attacks) {
			for (let k = 0; k < own.attacks.length && readyCount < TICKS_PER_TURN; k++) {
				if (atkCd[base + k] === 0) readyBuf[readyCount++] = k;
			}
		} else {
			const fighter = fightingDef(u);
			if (fighter.melee && meleeCd[u] === 0) readyBuf[readyCount++] = -1;
			if (fighter.ranged && rangedCd[u] === 0 && ammo[u] > 0) readyBuf[readyCount++] = -2;
		}
		if (readyCount === 0) return;

		let bag = 0;
		for (let t = fromPhase; t < TICKS_PER_TURN; t++) tickBag[bag++] = t;
		for (let i = bag - 1; i > 0; i--) {
			const j = rng.int(i + 1);
			const tmp = tickBag[i];
			tickBag[i] = tickBag[j];
			tickBag[j] = tmp;
		}
		const assign = Math.min(readyCount, bag);
		for (let i = 0; i < assign; i++) {
			const tick = tickBag[i];
			const slot = readyBuf[i];
			if (slot === -1) meleeTick[u] = tick;
			else if (slot === -2) rangedTick[u] = tick;
			else atkTick[base + slot] = tick;
		}
	};

	/**
	 * Последний тик отрезка [start, end), на который назначен удар, или -1, если удара там нет.
	 * Выстрел и дыхание сюда не входят: они шаг не отменяют.
	 * @param {number} u
	 * @param {number} start
	 * @param {number} end
	 * @returns {number}
	 */
	const lastMeleeBetween = (u, start, end) => {
		let last = -1;
		const consider = (tick) => {
			if (tick >= start && tick < end && tick > last) last = tick;
		};
		consider(meleeTick[u]);
		const attacks = UNIT_TYPE_LIST[typeIdx[u]].attacks;
		if (!attacks) return last;
		const base = u * MAX_ATTACKS;
		for (let k = 0; k < attacks.length; k++) {
			if (attacks[k].kind === 'melee') consider(atkTick[base + k]);
		}
		return last;
	};

	/**
	 * Последний тик половины, на который назначен удар, или -1, если удара в половине нет.
	 * @param {number} u
	 * @param {number} half 0 — первая половина, 1 — вторая.
	 * @returns {number}
	 */
	const lastMeleeInHalf = (u, half) => lastMeleeBetween(u, half * TURN_HALF, (half + 1) * TURN_HALF);

	/**
	 * Тик шага на отрезке [start, end): начало отрезка, либо сразу после попытки удара.
	 * Если удар стоит на последнем тике отрезка, шаг пробуется в тот же тик после него.
	 * @param {number} u
	 * @param {number} start
	 * @param {number} end
	 * @returns {number}
	 */
	const stepPhaseBetween = (u, start, end) => {
		const meleeAt = lastMeleeBetween(u, start, end);
		if (meleeAt < 0) return start;
		const lastTick = end - 1;
		return meleeAt >= lastTick ? meleeAt : meleeAt + 1;
	};

	/**
	 * Тик шага в половине: начало половины, либо сразу после попытки удара.
	 * Если удар стоит на последнем тике половины, шаг пробуется в тот же тик после него.
	 * @param {number} u
	 * @param {number} half
	 * @returns {number}
	 */
	const stepPhase = (u, half) => stepPhaseBetween(u, half * TURN_HALF, (half + 1) * TURN_HALF);

	/**
	 * На этот тик хода назначен удар. Выстрел и дыхание шаг не занимают.
	 * @param {number} u
	 * @param {number} phase Тик внутри хода.
	 * @returns {boolean}
	 */
	const meleeOnPhase = (u, phase) => {
		if (meleeTick[u] === phase) return true;
		const attacks = UNIT_TYPE_LIST[typeIdx[u]].attacks;
		if (!attacks) return false;
		const base = u * MAX_ATTACKS;
		for (let k = 0; k < attacks.length; k++) {
			if (attacks[k].kind === 'melee' && atkTick[base + k] === phase) return true;
		}
		return false;
	};

	/**
	 * Шаг, посадка или ход к лошади.
	 * Обычный юнит после уже случившегося удара до конца хода не шагает.
	 * Быстрый шагает каждый тик: прошедший удар гасит только шаг того же тика, это решает processTick.
	 * Медленный шагает один раз за ход, и прошедший удар этот шаг отменяет.
	 * @param {number} u
	 * @param {number} phase Тик внутри хода.
	 */
	const tryStep = (u, phase) => {
		const half = phase < TURN_HALF ? 0 : 1;
		if (stepLocked[u]) return;
		if (fast[u]) {
			if (stepMask[u] & (1 << phase)) return;
			stepMask[u] |= 1 << phase;
		} else if (slow[u]) {
			if (struck[u]) return;
			if (stepMask[u] & 1) return;
			stepMask[u] |= 1;
		} else {
			if (struck[u]) return;
			if (stepMask[u] & (1 << half)) return;
			stepMask[u] |= 1 << half;
		}

		const def = UNIT_TYPE_LIST[typeIdx[u]];
		const s = side[u];
		if (def.rider && hasHorses) {
			const horse = findFreeHorse(u);
			if (horse >= 0) {
				if (cellDistance(cell[u], cell[horse]) <= 1) {
					mountRider(u, horse);
					// Посадка заняла шаг этого тика и у лошади: она не уходит в тот же тик.
					// Медленному посадка занимает единственный шаг хода.
					if (fast[horse]) stepMask[horse] |= 1 << phase;
					else if (slow[horse]) stepMask[horse] |= 1;
					else stepMask[horse] |= 1 << half;
					scheduleAttacks(horse, phase + 1);
				} else {
					stepToward(u, s, cell[horse]);
				}
				return;
			}
		}
		if (size[u] > 1) tryMoveBlock(u, s, fields[s], moveFields[s]);
		else tryMove(u, s, fields[s], moveFields[s]);
	};

	/**
	 * Атаки, назначенные на этот тик хода. Каждая тратит откат только если действительно прошла.
	 * @param {number} u
	 * @param {number} phase
	 */
	const tryAttacks = (u, phase) => {
		const own = UNIT_TYPE_LIST[typeIdx[u]];
		const enemy = 1 - side[u];
		if (own.attacks) {
			const base = u * MAX_ATTACKS;
			for (let k = 0; k < own.attacks.length; k++) {
				if (atkTick[base + k] !== phase || atkCd[base + k] > 0) continue;
				const attack = own.attacks[k];
				if (attack.kind === 'breath') {
					const cone = findBreathCells(u, enemy);
					if (cone === 0) continue;
					breathMark++;
					for (let i = 0; i < cone; i++) breatheCell(u, breathCells[i], attack, i === 0);
					atkCd[base + k] = attack.attackTurns;
				} else if (attack.kind === 'melee') {
					const target = findTarget(u, enemy);
					if (target < 0) continue;
					faceHorizontal(flip, u, cell[u], cell[target], width);
					push(EVENT_ATTACK, u, target, 0, k);
					strike(target, rng.range(attack.damageMin, attack.damageMax));
					atkCd[base + k] = attack.attackTurns;
					struck[u] = 1;
				}
			}
			return;
		}

		const fighter = fightingDef(u);
		if (meleeTick[u] === phase && fighter.melee && meleeCd[u] === 0) {
			const target = findTarget(u, enemy);
			if (target >= 0) {
				const weapon = fighter.melee;
				faceHorizontal(flip, u, cell[u], cell[target], width);
				push(EVENT_ATTACK, u, target, 0, 0);
				strike(target, rng.range(weapon.damageMin, weapon.damageMax));
				meleeCd[u] = weapon.attackTurns;
				struck[u] = 1;
			}
		}
		if (rangedTick[u] !== phase || !fighter.ranged || rangedCd[u] > 0 || ammo[u] <= 0) return;
		// Вплотную выстрела нет: удар, если он назначен на другой тик, остаётся.
		if (fighter.melee && findTarget(u, enemy) >= 0) return;
		if (fields[side[u]][cell[u]] <= fighter.ranged.range && shoot(u, enemy, fighter.ranged.range)) {
			rangedCd[u] = fighter.ranged.attackTurns;
		}
	};

	/**
	 * Тик юнита. Шаг половины идёт раньше удара, если удара в половине нет.
	 * Если удар назначен, сначала попытка удара, и шаг проходит только когда удар не случился.
	 * Быстрый шагает в каждый тик: в тик удара удар идёт первым и отменяет шаг только этого тика.
	 * Медленный шагает один раз за ход, после попытки удара в этом ходе.
	 * @param {number} u
	 * @param {number} phase
	 */
	const processTick = (u, phase) => {
		if (!canAct(u)) return;
		if (fast[u]) {
			if (meleeOnPhase(u, phase)) {
				tryAttacks(u, phase);
				if (canAct(u) && !struck[u]) tryStep(u, phase);
				return;
			}
			tryStep(u, phase);
			if (!canAct(u)) return;
			tryAttacks(u, phase);
			return;
		}
		if (slow[u]) {
			const meleeAt = lastMeleeBetween(u, 0, TICKS_PER_TURN);
			const stepAt = stepPhaseBetween(u, 0, TICKS_PER_TURN);
			if (phase === meleeAt && meleeAt === stepAt) {
				tryAttacks(u, phase);
				if (canAct(u)) tryStep(u, phase);
				return;
			}
			if (phase === stepAt) tryStep(u, phase);
			if (!canAct(u)) return;
			tryAttacks(u, phase);
			return;
		}
		const half = phase < TURN_HALF ? 0 : 1;
		const meleeAt = lastMeleeInHalf(u, half);
		const stepAt = stepPhase(u, half);
		if (phase === meleeAt && meleeAt === stepAt) {
			tryAttacks(u, phase);
			if (canAct(u)) tryStep(u, phase);
			return;
		}
		if (phase === stepAt) tryStep(u, phase);
		if (!canAct(u)) return;
		tryAttacks(u, phase);
	};

	let tickCount = 0;

	/**
	 * Бой окончен, когда одна сторона потеряла всех юнитов или вышел лимит тиков,
	 * и при этом все стрелы упали: иначе попадание пришлось бы показывать после конца боя.
	 */
	const isFinished = () =>
		inFlight === 0 && (liveCount[0] === 0 || liveCount[1] === 0 || tickCount >= MAX_TICKS);

	/**
	 * Начало хода: откаты уменьшаются на один ход, готовым атакам назначаются случайные тики.
	 * Перемешивание тратит seed только здесь. Тики атак тратят его следом, в том же порядке.
	 */
	const beginTurn = () => {
		for (let u = 0; u < n; u++) {
			if (meleeCd[u] > 0) meleeCd[u]--;
			if (rangedCd[u] > 0) rangedCd[u]--;
		}
		for (let i = 0; i < atkCd.length; i++) {
			if (atkCd[i] > 0) atkCd[i]--;
		}

		struck.fill(0);
		stepMask.fill(0);
		stepLocked.fill(0);
		meleeTick.fill(-1);
		rangedTick.fill(-1);
		atkTick.fill(-1);

		// Очередь только из бойцов: деревья не ходят и не тратят случайные числа на перемешивание.
		let m = 0;
		for (let u = 0; u < n; u++) {
			if (alive[u] && side[u] !== SIDE_NEUTRAL) order[m++] = u;
		}
		for (let i = m - 1; i > 0; i--) {
			const j = rng.int(i + 1);
			const tmp = order[i];
			order[i] = order[j];
			order[j] = tmp;
		}
		orderCount = m;
		for (let i = 0; i < m; i++) {
			const u = order[i];
			if (canAct(u)) scheduleAttacks(u, 0);
		}
	};

	const runTick = () => {
		if (tickCount % TICKS_PER_TURN === 0) beginTurn();

		const landing = landings[tickCount];
		if (landing) {
			for (const index of landing) resolveLanding(index);
			landings[tickCount] = undefined;
		}

		// Яд тикает в начале тика: отравленный юнит теряет здоровье до своих действий и может погибнуть раньше удара.
		for (let u = 0; u < n; u++) {
			if (poison[u] > 0 && alive[u]) {
				poison[u]--;
				dealDamage(u, POISON_DAMAGE_PER_TICK, EVENT_POISON);
			}
		}

		const phase = tickCount % TICKS_PER_TURN;

		computeField(1, fields[0]);
		computeField(0, fields[1]);
		computeMoveField(1, moveFields[0]);
		computeMoveField(0, moveFields[1]);

		for (let i = 0; i < orderCount; i++) processTick(order[i], phase);
		updateStances();

		tickCount++;
		tickEventStart.push(events.length / EVENT_STRIDE);
		projTickStart.push(projectiles.length / PROJECTILE_STRIDE);
		if (tickCount % KEYFRAME_INTERVAL === 0) {
			keyframes.push(snapshot(tickCount));
		}
	};

	/** @type {BattleSolver} */
	const solver = {
		step(maxTicks) {
			let budget = maxTicks;
			while (budget > 0 && !isFinished()) {
				runTick();
				budget--;
			}
			return isFinished();
		},

		isFinished,

		tick: () => tickCount,

		alive: () => [liveCount[0], liveCount[1]],

		progress() {
			if (isFinished()) return 1;
			// Бой кончается, когда одна сторона потеряла всех юнитов, поэтому доля потерь
			// более пострадавшей стороны растёт до 1. Лимит тиков тоже учитываем.
			const lost0 = totalCount[0] ? (totalCount[0] - liveCount[0]) / totalCount[0] : 0;
			const lost1 = totalCount[1] ? (totalCount[1] - liveCount[1]) / totalCount[1] : 0;
			return Math.min(1, Math.max(lost0, lost1, tickCount / MAX_TICKS));
		},

		result() {
			if (!isFinished()) {
				throw new Error('Бой ещё не рассчитан');
			}
			let winner = -1;
			if (liveCount[0] > 0 && liveCount[1] === 0) winner = 0;
			else if (liveCount[1] > 0 && liveCount[0] === 0) winner = 1;

			return {
				seed,
				width: setup.width,
				height: setup.height,
				unitSides: side,
				unitTypes: typeIdx,
				unitVariants: variant,
				tickCount,
				winner,
				events: Int32Array.from(events),
				tickEventStart: Int32Array.from(tickEventStart),
				projectiles: Int32Array.from(projectiles),
				projTickStart: Int32Array.from(projTickStart),
				corpses: Int32Array.from(corpses),
				keyframes,
			};
		},
	};

	return solver;
}

/**
 * Считает бой целиком.
 * @param {BattleSetup} setup
 * @param {number} seed
 * @returns {BattleRecord}
 */
export function simulateBattle(setup, seed) {
	const solver = createBattleSolver(setup, seed);
	solver.step(Infinity);
	return solver.result();
}

/**
 * FNV-1a хеш записи боя. Одинаковый seed и setup должны давать одинаковый хеш.
 * @param {BattleRecord} record
 * @returns {string} Восьмизначный hex.
 */
export function battleHash(record) {
	let h = 0x811c9dc5;
	const mix = (value) => {
		h ^= value | 0;
		h = Math.imul(h, 0x01000193);
	};
	for (let i = 0; i < record.events.length; i++) mix(record.events[i]);
	for (let i = 0; i < record.tickEventStart.length; i++) mix(record.tickEventStart[i]);
	for (let i = 0; i < record.projectiles.length; i++) mix(record.projectiles[i]);
	for (let i = 0; i < record.corpses.length; i++) mix(record.corpses[i]);
	for (let i = 0; i < record.unitVariants.length; i++) mix(record.unitVariants[i]);
	mix(record.winner);
	return (h >>> 0).toString(16).padStart(8, '0');
}
