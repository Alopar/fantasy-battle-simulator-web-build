import {createNavigation} from './navigation.js';
import {targetCategory} from './orders.js';
import { createSquadController } from './squads.js';
/**
 * Предрасчёт боя. Весь бой считается до показа и записывается в BattleRecord:
 * поток событий по тикам плюс снимки состояния (keyframes) для быстрой перемотки.
 *
 * Бой состоит из ходов. Ход — TICKS_PER_TURN тиков, две половины по два тика.
 * На обычной скорости тик длится 0,5 с. Выпад и красная вспышка занимают первую половину тика.
 * Откаты оружия считаются в ходах и уменьшаются один раз в начале хода.
 * Эффекты на юнитах срабатывают один раз в начале хода. Полёт стрел остаётся в тиках.
 *
 * Правила хода:
 * 1. В начале хода откаты оружия уменьшаются на 1. Живые бойцы (не деревья) перемешиваются по seed боя:
 *    этот порядок решает, кто в одном тике действует раньше. Каждой готовой атаке назначается свой
 *    случайный тик хода. Одна атака — один раз за ход, разные атаки могут пройти все, но не больше
 *    чем тиков в ходе. Размер юнита очередь не меняет.
 * 2. Каждый тик начинается с падения стрел этого тика. В первом тике хода после стрел срабатывают
 *    эффекты, которые уже висели на юните к началу хода. Яд наносит урон и списывает 1.
 *    Счётчик, добавленный ударом этого хода, ждёт следующего хода. Потом действуют юниты, у которых
 *    на этот тик назначена атака или шаг. Решение принимается в этот тик, по полю после предыдущих
 *    тиков: смерть от стрелы или эффекта отменяет ещё не сыгранное действие.
 * 3. Для каждой стороны строится поле дальности до врага; navigation.js лениво строит
 *    общие поля маршрутов по классам проходимости и целям:
 *    дальность в клетках — прямой и диагональный шаг стоят одинаково, по ней юнит стреляет и останавливается;
 *    маршрут учитывает препятствия, габариты, след отряда и личную память бойца.
 * 4. Атака случается в назначенный тик и только если в этот момент она возможна. Удар — враг в соседней
 *    клетке. Выстрел — есть стрелы, враг в радиусе range и не вплотную: вплотную лучник не стреляет,
 *    стрела и откат лука не тратятся. Дыхание — есть смежная клетка с врагом. Невыполненная атака откат
 *    не начинает. Стрела летит ARROW_SPEED клеток за тик и падает через несколько тиков, в том числе
 *    в другом ходе. Каждый выстрел тратит одну стрелу своего оружия (ammo в config/weapons.json). Когда стрелы
 *    этого оружия кончились, им больше не стреляют. Если стрелять уже нечем, юнит бьёт ближним оружием,
 *    а комплект спрайтов переключается на ближний бой. У каждого оружия свой откат. За ход проходят все готовые,
 *    каждое в свой тик.
 * 5. За ход два шага, по одному в каждой половине. Если в половине нет удара, шаг в первом её тике.
 *    Если удар назначен на половину, шаг ждёт его попытки и проходит, только когда удара не случилось.
 *    Удар, который уже прошёл, отменяет шаги до конца хода: шаг и удар в одном ходе возможны только
 *    когда шаг был раньше. Выстрел и дыхание шаг не отменяют. Id черт лежат в config/traits.json.
 *    Черта Быстрый (TRAIT_FAST) даёт шаг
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
 *    Только юнит с чертой Толкающий шагает и в занятую клетку со своими обычными юнитами:
 *    - если вокруг клетки цели есть место, обычные выдавливаются на соседние клетки своей стороны
 *      (предпочтительно дальше от врага);
 *    - если места нет (плотная толпа), Толкающий меняется местами с обычными юнитами:
 *      они уходят в клетку, которую он освободил.
 *    Вражеские клетки Толкающий не занимает: с врагами он дерётся как обычный юнит.
 *    Выдавленный юнит в этом ходе больше не шагает.
 * 8. Смерть оставляет труп в клетке смерти, если нет noCorpse и там меньше MAX_CORPSES_PER_CELL трупов. Трупы не занимают
 *    место и не мешают ходить; позиция в клетке и отражение влево или вправо считаются при отрисовке
 *    (см. core/corpses.js).
 * 9. Спрайт смотрит вправо как нарисован (flip 0) или влево (flip 1). Левая сторона начинает лицом вправо,
 *    правая — лицом влево. Дальше юнит разворачивается туда, куда в последний раз шагнул или атаковал,
 *    если у действия есть разница по колонке. Шаг или удар строго по вертикали поворот не меняет.
 * 10. Деревья (объекты из config/objects.json, расстановка в core/trees.js) ставятся перед боем после бойцов, по seed и плотности.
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
 * 14. Несколько оружий у одного типа (вирм: зубы, когти и дыхание). Список — поля melee, ranged и special,
 *    по порядку. У каждого свой откат и свой тик хода, за ход проходят все готовые.
 *    Ближнее оружие — удары: половина, куда они попали, шага не даёт. Дыхание шаг не занимает.
 *    Дыхание выбирает смежную с квадратом клетку с наибольшим числом врагов и бьёт её вместе с клетками
 *    справа и слева, которые тоже касаются квадрата. На каждой из трёх клеток урон и эффекты оружия получают
 *    все бойцы, и свои, и чужие. Один юнит за дыхание получает их один раз, даже если занимает две клетки конуса.
 *    Список эффектов — поле effects оружия, запись «poison:10» или «poison». Яд (система poison в коде боя)
 *    в начале хода наносит 1 урон мимо брони (EVENT_POISON, зелёная вспышка) и списывает 1.
 *    Периодический урон частиц не рождает, остаётся только цвет.
 *    Попадания складывают счётчик, но не выше максимума эффекта.
 *    Броня (поле armor типа, 0..5) вычитается из урона оружия: удара, стрелы и урона дыхания.
 *    Срабатывание уже наложенного яда броню не замечает. Если урон оружия не больше брони, здоровье не меняется
 *    и пишется EVENT_ARMOR. Вспышка брони белая и слабая, её перекрывает зелёная вспышка яда,
 *    а ту — красная вспышка прошедшего удара.
 *
 * 15. Магия: один выбор в случайный тик до движения, сначала первое готовое применимое заклинание.
 *     В ближнем контакте каст запрещён. Успешный каст заменяет оружие на весь ход; иначе оружие
 *     назначается на оставшиеся тики. Откат N пропускает N полных ходов после каста.
 *     Дальность известных атакующих заклинаний сохраняется при движении и во время отката.
 *
 * Расчёт можно выполнять порциями через createBattleSolver (для прогресса в UI),
 * либо целиком через simulateBattle.
 *
 * Чистая логика: без DOM и без three.js.
 */

import { createBattlefieldEffects } from './battlefield-effects.js';
import { BATTLEFIELD_EFFECT_LIST, battlefieldEffectById } from '../data/battlefield-effects.js';
import { EDICTS } from '../data/edicts.js';
import { normalizeBattlePlan } from './battle-plan.js';
import { createMagicSystem } from './magic.js';
import { createMageBehavior } from './mage-behavior.js';
import { SPELL_LIST } from '../data/spells.js';
import { createRng } from './rng.js';
import { combineDamageModifiers, resolveDamage, damageDefenses } from './damage.js';
import { areaCells } from './area-cells.js';
import {
	FULL_SLOT,
	Grid,
	MAX_UNITS_PER_CELL,
	SIDE_NEUTRAL,
	SIDE_NONE,
} from './grid.js';
import { createTreeRng, planTrees } from './trees.js';
import {
	footprintOf,
	hasTrait,
	MOUNT_RANGE,
	MOUNT_RIDER_HIT_CHANCE,
	UNIT_TYPE_LIST,
	unitTypeIndex,
} from '../data/units.js';
import { EFFECT_LIST, SYSTEM_POISON, SYSTEM_DAMAGE_MODIFIER, SYSTEM_BURNING, effectById, PERMANENT_EFFECT, isEffectActive } from '../data/effects.js';
import { TRAIT_FAST, TRAIT_SLOW, TRAIT_PUSHING, TRAIT_JUGGERNAUT, traitById } from '../data/traits.js';
import {
	ARROW_SPEED,
	ARROW_STUCK_CHANCE,
	MAX_STUCK_ARROWS_PER_CELL,
	SCATTER_FAR_CHANCE,
	SCATTER_NEAR_CHANCE,
} from '../data/projectiles.js';
import { DEATH_TICKS, MAX_CORPSES_PER_CELL } from '../data/corpses.js';

import {
	EVENT_MOVE, EVENT_ATTACK, EVENT_DAMAGE, EVENT_DEATH, EVENT_SHOOT,
	EVENT_STANCE, EVENT_MOUNT, EVENT_DISMOUNT, EVENT_POISON, EVENT_BREATH,
	EVENT_ARMOR, EVENT_DESTROY_OBSTACLE, EVENT_AVOID, EVENT_RESIST, EVENT_CAST,
	EVENT_BURN, EVENT_SPAWN, EVENT_STORM, EVENT_STRIDE, PROJECTILE_STRIDE,
} from './battle-record.js';
export {
	EVENT_MOVE, EVENT_ATTACK, EVENT_DAMAGE, EVENT_DEATH, EVENT_SHOOT,
	EVENT_STANCE, EVENT_MOUNT, EVENT_DISMOUNT, EVENT_POISON, EVENT_BREATH,
	EVENT_ARMOR, EVENT_DESTROY_OBSTACLE, EVENT_AVOID, EVENT_RESIST, EVENT_CAST,
	EVENT_BURN, EVENT_SPAWN, EVENT_STORM, EVENT_STRIDE, PROJECTILE_STRIDE,
} from './battle-record.js';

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

/** Урон системы отравления за одно срабатывание. Броня его не уменьшает, со счётчика при этом списывается 1. */
const POISON_DAMAGE = 1;

/** Лимит боя в тиках: 1000 тиков — это 250 ходов. */
export const MAX_TICKS = 1000;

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
 * @property {{turn:number, lossPercent:number, kind:string, id:string}[][]} [battlePlans] Scheduled actions, indexed by side.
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
 * @property {Int32Array} marchMoves Event indices of coordinated steps that preserve standing offsets.
 * @property {object[]} squads Formation definitions and stable member IDs.
 * @property {Int32Array} unitSquads Initial membership (-1 for officers and summons).
 * @property {object[][]} squadTimelines Recorded decisions, per squad, sorted by tick.
 * @property {object[]} squadVolleys Common firing signals.
 * @property {number} seed
 * @property {number} width
 * @property {number} height
 * @property {Uint8Array} unitSides Сторона каждого юнита: 0, 1 или SIDE_NEUTRAL для деревьев.
 *   Деревья идут в конце списка юнитов, после бойцов.
 * @property {Uint8Array} unitTypes Индекс типа каждого юнита в UNIT_TYPE_LIST.
 * @property {number} tickCount
 * @property {number} winner Сторона-победитель, или -1 при ничьей.
 * @property {Int32Array} events Плоский поток событий, stride EVENT_STRIDE.
 * @property {string[]} eventDamageTypes Тип урона по индексу события (для событий урона).
 * @property {Int32Array} tickEventStart Индекс первого события каждого тика, длина tickCount + 1.
 * @property {Int32Array} [eventCauses] Root event index for each explicitly captured action and its consequences.
 * @property {Int32Array} projectileEventRanges Optional [first, end) event range per landing, for presentation only.
 * @property {Uint8Array} projectileKinds Visual kind per projectile: 0 arrow, 1 fire arrow, 2 fireball.
 * @property {(number[]|null)[]} [projectileAreaCells] Actual affected cells per projectile, including empty cells, for replay VFX.
 * @property {Int32Array} [battlefieldEffectChanges] Global effect history: tick, battlefield-effect index, remaining pulses (-1 indefinite, 0 removed), caster.
 * @property {string[]} battlefieldEffectIds Independent effect IDs used by battlefieldEffectChanges and EVENT_STORM.
 * @property {{tick:number, side:number, kind:string, id:string}[]} battlePlanActivations
 * @property {string[]} spellIds EVENT_CAST spell indices resolve to these IDs.
 * @property {Int32Array} projectiles Плоский список снарядов, stride PROJECTILE_STRIDE.
 * @property {Int32Array} projTickStart Индекс первого снаряда, выпущенного в каждом тике, длина tickCount + 1.
 * @property {Int32Array} corpses Плоский список трупов, stride CORPSE_STRIDE: юнит, клетка, тик смерти.
 * @property {Int32Array} [effectChanges] Presentation history, stride 4: tick, unit, effect index, resulting count.
 * @property {Keyframe[]} keyframes keyframes[i] соответствует тику i * KEYFRAME_INTERVAL.
 */

/**
 * @typedef {object} BattleSolver
 * @property {(maxTicks: number) => boolean} step Считает до maxTicks тиков. Возвращает true, когда бой окончен.
 * @property {(maxTicks: number) => Promise<boolean>} stepAsync Считает порцию с необязательным пулом Workers.
 * @property {() => {prepared:number,reused:number}} navigationStats
 * @property {() => boolean} isFinished
 * @property {() => number} tick Сколько тиков уже посчитано.
 * @property {() => [number, number]} alive Живых юнитов на каждой стороне.
 * @property {() => number} progress Оценка прогресса 0..1. Становится 1 ровно в конце боя.
 * @property {() => BattleRecord} result Запись боя. Доступна только после окончания.
 */

export const MAX_UNITS_PER_SIDE = 10_000;

/**
 * Пошаговый расчёт боя.
 * @param {BattleSetup} setup
 * @param {number} seed
 * @param {{navigationPool?: object}} [options] Optional per-solver field Worker pool.
 * @returns {BattleSolver}
 */
export function createBattleSolver(setup, seed, options = {}) {
	const battlePlans = [0, 1].map(side => new Map(
		normalizeBattlePlan(setup.battlePlans?.[side]).map(entry => [entry.turn, entry]),
	));
	const battlePlanActivations = [], usedEdicts = new Set();
	const forceAssault = [false, false], armyTargetPriority = [null, null];
	// Formations must fit in full. Raw benchmark fixtures retain their independent-unit cap.
	const sideCounts = [0, 0];
	if (setup.squads) {
		const squadIds=new Set(setup.squads.map(s=>s.id));
		for (const spawn of setup.units) {
			if (++sideCounts[spawn.side] > MAX_UNITS_PER_SIDE) throw new Error('Army exceeds unit limit');
			const def=UNIT_TYPE_LIST[unitTypeIndex(spawn.type)];
			if(spawn.squadId&&!squadIds.has(spawn.squadId))throw new Error('Unknown squad');
			if(!spawn.squadId&&!def.officer)throw new Error('Initial regular soldiers require a squad');
		}
	} else setup = {...setup, units: setup.units.filter(spawn => sideCounts[spawn.side]++ < MAX_UNITS_PER_SIDE)};
	const grid = new Grid(setup.width, setup.height);
	const cellCount = grid.cellCount;
	const width = setup.width;
	const height = setup.height;
	const rng = createRng(seed);
	const horseType = unitTypeIndex('horse');
	/** Сколько оружий может быть у одного типа. Кулдаун и боезапас лежат по этому индексу. */
	const maxWeapons = Math.max(1, ...UNIT_TYPE_LIST.map((type) => type.weapons.length));

	// Сначала бойцы, затем деревья: деревьям достаётся только свободный объём клеток.
	const fighterCount = setup.units.length;
	const fighterSlot = new Uint8Array(fighterCount);
	/** Сторона квадрата каждого бойца (footprint): 1 у обычных и великанов, 2 у гигантов, 3 у титанов. */
	const fighterSize = new Uint8Array(fighterCount);
	for (let i = 0; i < fighterCount; i++) {
		const spawn = setup.units[i];
		const def = UNIT_TYPE_LIST[unitTypeIndex(spawn.type)];
		let size = footprintOf(def);
		fighterSize[i] = size;
		if (spawn.mountedOn !== undefined) { fighterSlot[i] = FULL_SLOT; continue; }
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
	let n = fighterCount + trees.length;
	let unitCapacity = n;
	const spawnInitial = new Map();
	let side = new Uint8Array(n);
	let typeIdx = new Uint8Array(n);
	let cell = new Int32Array(n);
	let slot = new Uint8Array(n);
	let hp = new Int32Array(n);
	/** Броня не тратится: каждый удар оружия теряет столько урона, сколько здесь записано. Яд проходит мимо. */
	let armor = new Uint8Array(n);
	/** Откат оружия в ходах: weaponCd[u * maxWeapons + k] для k-го оружия того, кто им бьёт.
	 * У лошади со всадником откат лежит на лошади, а оружие берётся у всадника. */
	let weaponCd = new Int32Array(n * maxWeapons);
	const magic = createMagicSystem();
	const mageBehavior = createMageBehavior(magic, rng);
	const battlefieldEffects = createBattlefieldEffects();
	const battlefieldEffectIds = BATTLEFIELD_EFFECT_LIST.map(effect => effect.id);
	const battlefieldEffectChanges = [];
	let castTick = new Int8Array(n).fill(-1);
	const projectileKinds = [];
	const projectileAreaCells = [];
	const shotAreaCount = [];
	const projectileEventRanges = [];
	const projectileLaunchEvents = [];
	const effectChangeEvents = [];
	const eventCauses = [];
	let actionRoot = -1;
	const battlefieldEffectChangeEvents = [];
	const shotCanStick = [];
	const shotCellDamage = [];
	const spellIds = SPELL_LIST.map(spell => spell.id);
	/** Стрелы дальнего оружия: ammo[u * maxWeapons + k]. У ближнего и специального не используется. */
	let ammo = new Int32Array(n * maxWeapons);
	/** Сторона квадрата юнита (footprint). 1 — обычный и великан, 2 — гигант (2×2), 3 — титан (3×3). */
	let size = new Uint8Array(n).fill(1);
	/**
	 * Счётчики эффектов: effectStacks[u * effectCount + index]; -1 бессрочно, 0 нет, >0 срок. Индекс — порядок в config/effects.json.
	 * Яд списывается в начале хода. Изменения счётчиков сохраняются отдельно для окна юнита и перемотки.
	 */
	const effectCount = EFFECT_LIST.length;
	let effectStacks = new Int32Array(n * effectCount);
	/** Presentation history: tick, unit, effect index, resulting stack count. */
	const effectChanges = [];
	/** Счётчики на начало хода, до попаданий этого тика. Срабатывает только то, что уже висело. */
	let dueEffects = new Int32Array(n * effectCount);
	let alive = new Uint8Array(n).fill(1);
	/** 0 — смотрит вправо (спрайт как нарисован), 1 — влево. Левая сторона начинает вправо, правая влево. */
	let flip = new Uint8Array(n);
	/** 1 — показан второй комплект спрайтов (см. EVENT_STANCE). У лучника это ближний бой, у лошади — всадник. */
	let stance = new Uint8Array(n);
	/** Лучники с комплектом ближнего боя: для них проверяется смена комплекта в конце каждого тика. */
	const meleeUnits = [];
	/** Всадник: номер лошади, на которой он сидит, или -1. Всадник в седле не стоит в сетке. */
	let mountOf = new Int32Array(n).fill(-1);
	/** Лошадь: номер всадника в седле, или -1 (лошадь без всадника). */
	let riderOf = new Int32Array(n).fill(-1);
	/** Есть ли в бою лошади: без них поиск свободной лошади всаднику не нужен. */
	let hasHorses = false;
	const liveCount = [0, 0];
	const totalCount = [0, 0];
	const initialArmyCount = [0, 0], armyLosses = [0, 0];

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
		armor[i] = UNIT_TYPE_LIST[t].armor;
		const ownWeapons = UNIT_TYPE_LIST[t].weapons;
		for (let k = 0; k < ownWeapons.length; k++) {
			if (ownWeapons[k].kind === 'ranged') ammo[i * maxWeapons + k] = ownWeapons[k].ammo ?? 0;
		}
		if (UNIT_TYPE_LIST[t].meleeSprites) meleeUnits.push(i);
		if (UNIT_TYPE_LIST[t].mount) hasHorses = true;
		liveCount[spawn.side]++;
		totalCount[spawn.side]++;
		if (spawn.member !== false) initialArmyCount[spawn.side]++;
	}
	for (let i=0;i<fighterCount;i++) {
		const horse=setup.units[i].mountedOn;
		if(horse===undefined) continue;
		if(horse<0||horse>=fighterCount||!UNIT_TYPE_LIST[typeIdx[horse]].mount||side[horse]!==side[i]||riderOf[horse]>=0) throw new Error('Invalid mounted pair');
		mountOf[i]=horse; riderOf[horse]=i; stance[horse]=1;
		for(let k=0;k<UNIT_TYPE_LIST[typeIdx[i]].weapons.length;k++) ammo[horse*maxWeapons+k]=ammo[i*maxWeapons+k];
	}
	trees.forEach((tree, k) => {
		const i = fighterCount + k;
		const t = unitTypeIndex(tree.type);
		const footprint = footprintOf(UNIT_TYPE_LIST[t]);
		for (let dy = 0; dy < footprint; dy++) for (let dx = 0; dx < footprint; dx++) {
			grid.placeNeutral(tree.cell + dy * width + dx, i, UNIT_TYPE_LIST[t].volume, tree.slot);
		}
		size[i] = footprint;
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
	const outOfArrows = (u) => {
		const weapons = UNIT_TYPE_LIST[typeIdx[u]].weapons;
		const base = u * maxWeapons;
		let hasRanged = false;
		for (let k = 0; k < weapons.length; k++) {
			if (weapons[k].kind !== 'ranged') continue;
			hasRanged = true;
			if (ammo[base + k] > 0) return false;
		}
		return hasRanged;
	};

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

	/** Поля дальности: fields[s] — клетки до ближайшего врага стороны s (шаг в любую сторону стоит 1). */
	const fields = [new Int32Array(cellCount), new Int32Array(cellCount)];
	const queue = new Int32Array(cellCount);
	let order = new Int32Array(n);
	/** Сколько бойцов записано в order на текущий ход. */
	let orderCount = 0;
	/** Тик хода для оружия: weaponTick[u * maxWeapons + k]. -1 — это оружие в этом ходе не назначено. */
	let weaponTick = new Int8Array(n * maxWeapons);
	/** 1 — в этом ходе удар уже нанесён. Обычный юнит дальше не шагает. У Быстрого удар гасит только шаг того же тика. */
	let struck = new Uint8Array(n);
	/**
	 * Попытка шага в этом ходе уже была.
	 * Обычный юнит: бит 0 — первая половина, бит 1 — вторая.
	 * Быстрый: бит тика хода 0..3.
	 * Медленный: бит 0 — единственный шаг хода.
	 */
	let stepMask = new Uint8Array(n);
	/** 1 — черта Быстрый, шаг каждый тик хода. Считается по типу один раз: черта не снимается. */
	let fast = new Uint8Array(n);
	/** 1 — черта Медленный, один шаг за ход. */
	let slow = new Uint8Array(n);
	for (let u = 0; u < n; u++) {
		const def = UNIT_TYPE_LIST[typeIdx[u]];
		if (hasTrait(def, TRAIT_FAST)) fast[u] = 1;
		if (hasTrait(def, TRAIT_SLOW)) slow[u] = 1;
	}
	/** 1 — юнита вытолкнули, до конца хода он не шагает. */
	let stepLocked = new Uint8Array(n);
	/** Буфер готового оружия при назначении тиков: номер в списке weapons того, кто бьёт. */
	const readyBuf = new Int8Array(TICKS_PER_TURN);
	/** Урон выпущенной стрелы. Индекс совпадает с номером снаряда: урон читается при падении. */
	const shotDamageMin = [];
	/** @type {number[]} */
	const shotDamageMax = [];
	/** @type {string[]} Damage type is captured when the projectile is fired. */
	const shotDamageType = [];
	/** Эффекты выпущенной стрелы. Индекс совпадает с номером снаряда, накладываются при падении. */
	/** @type {(import('../data/weapons.js').WeaponEffectGrant[] | undefined)[]} */
	const shotEffects = [];
	/** Буфер свободных тиков хода при назначении атак. */
	const tickBag = new Int8Array(TICKS_PER_TURN);

	/** @type {number[]} */
	const events = [];
	const eventDamageTypes = [];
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

	const priorityFields=new Map();
	const preparePriorityField = (side, priority) => {
		const key = `${side}:${priority}`;
		if (!priorityFields.has(key)) priorityFields.set(key, {distance:new Int32Array(cellCount)});
	};
	for(const def of setup.squads??[]) {
		const priority=def.targetPriority??'nearest';
		if(priority==='nearest')continue;
		preparePriorityField(def.side, priority);
	}
	const priorityOf=u=>armyTargetPriority[side[u]]??squadController.targetPriority(u);
	const preferredFields=u=>priorityFields.get(`${side[u]}:${priorityOf(u)}`);
	const squadController = createSquadController(setup.squads ?? [], setup.units, {
		width,height,seed,neighbors:grid.neighbors,
		count:()=>n, alive:u=>!!alive[u], side:u=>side[u], cell:u=>cell[u], mounted:u=>mountOf[u]>=0,
		active:u=>canAct(u), contact:u=>findTarget(u,1-side[u])>=0,
		enemyDistance:u=>fields[side[u]][cell[u]],
		aim:(u,range)=>findShotCell(cell[u],1-side[u],range,priorityOf(u)),
		ammo:u=>fightingWeapons(u).some((w,k)=>w.kind==='ranged'&&ammo[u*maxWeapons+k]>0),
		range:u=>u===undefined?1:Math.max(1,...fightingWeapons(u).filter((w,k)=>w.kind==='ranged'&&ammo[u*maxWeapons+k]>0).map(w=>w.range??1)),
		spellRange:u=>magic.rangeOf(fightingDef(u).spells??[]),
		cooldown:u=>Math.max(1,...fightingWeapons(u).filter(w=>w.kind==='ranged').map(w=>w.attackTurns)),
		speed:u=>fast[u]?4:slow[u]?1:2,
		enemyAt:(c,s)=>grid.side[c]===1-s,
		terrain:(c,type)=>{const d=UNIT_TYPE_LIST[unitTypeIndex(type)];return hasTrait(d,TRAIT_JUGGERNAUT)||grid.neutral[c]+(d.rider?3:d.volume)<=3;},
	});
 const navigation=createNavigation({width,height,neighbors:grid.neighbors,neutral:c=>grid.neutral[c],
  canCrush:u=>canCrush(UNIT_TYPE_LIST[typeIdx[u]]),volume:u=>UNIT_TYPE_LIST[typeIdx[u]].volume,
  footprint:u=>size[u],squad:u=>squadController.index(u)});
 const navigationStep=(u,s,reachField,advancing=false,goal=null)=>{
  const from=cell[u],sz=size[u],def=UNIT_TYPE_LIST[typeIdx[u]];
  if(goal===null&&(sz>1?blockMin(reachField,from,sz):reachField[from])<=(advancing?1:reachOf(u)))return false;
  if(goal!==null)goal={...goal,value:Math.min(goal.value,(goal.axis==='x'?width:height)-sz)};
  const priority=preferredFields(u)?.distance[from]>=0?priorityOf(u):'nearest';
  const key=goal===null?`enemy:${s}:${priority}`:`line:${goal.axis}:${goal.value}`;
  // Enemy squares are terminal targets; seed every legal attack-adjacent anchor too.
  const seeds=function*(){
   if(goal!==null){for(let c=0;c<cellCount;c++)if((goal.axis==='x'?c%width:Math.floor(c/width))===goal.value)yield c;}
   else for(let c=0;c<cellCount;c++)if(hasLivingEnemy(c,1-s,priority)) {
    const x=c%width,y=Math.floor(c/width);
    for(let dy=-sz;dy<=1;dy++)for(let dx=-sz;dx<=1;dx++)if(x+dx>=0&&x+dx<width&&y+dy>=0&&y+dy<height)yield (y+dy)*width+x+dx;
   }
  };
  const field=navigation.field(u,key,seeds,goal!==null);
  let direct=-1;
  if(goal!==null){
   const straight=from+(goal.axis==='x'?Math.sign(goal.value-from%width):Math.sign(goal.value-Math.floor(from/width))*width);
   if(straight>=0&&straight<cellCount&&field[straight]>=0&&field[straight]<field[from]){
    const allowed=sz>1?blockFits(straight,sz,width,height)&&canStepBlock(u,from,straight,s,sz):canStep(straight,s,def);
    if(allowed)direct=straight;
    else if(tickCount%2===0)return false;
   }
  }
  const best=direct>=0?direct:navigation.choose(u,from,field,nb=>sz>1?blockFits(nb,sz,width,height)&&canStepBlock(u,from,nb,s,sz):canStep(nb,s,def),nb=>grid.used[nb]-grid.neutral[nb],goal===null&&!advancing&&(sz>1?blockMin(fields[s],from,sz):fields[s][from])>3);
  if(best<0)return false;
  if(sz>1)moveBlock(u,s,best,sz,reachField);
  else {crushTrees(u,best);if(hasTrait(def,TRAIT_PUSHING)&&!grid.canEnter(best,s,def.volume))moveLarge(u,s,best,reachField);else relocate(u,best,s);}
  return true;
 };

	let resolvingSquadSteps=false;
	const pendingSquadSteps=new Map();
	const marchMoves=[];
	let marchingUnit=-1;
	const snapshot = (tick) => ({
		tick,
		cell: cell.slice(0, n),
		slot: slot.slice(0, n),
		hp: hp.slice(0, n),
		alive: alive.slice(0, n),
		flip: flip.slice(0, n),
		stance: stance.slice(0, n),
		mounted: Uint8Array.from(mountOf.subarray(0, n), (horse) => (horse >= 0 ? 1 : 0)),
		rider: riderOf.slice(0, n),
		squads: squadController.snapshot(),
	});
	keyframes.push(snapshot(0));

	// One explicit action scope owns every emitted event, status and projectile, regardless of content ID.
	const captureAction = execute => {
		if (actionRoot >= 0) return execute();
		actionRoot = events.length / EVENT_STRIDE;
		try { return execute(); } finally { actionRoot = -1; }
	};
	const push = (type, unit, a, b, c) => {
		eventCauses.push(actionRoot >= 0 ? actionRoot : events.length / EVENT_STRIDE);
		events.push(type, unit, a, b, c);
		if (type === EVENT_SHOOT) projectileLaunchEvents[a] = actionRoot >= 0 ? actionRoot : events.length / EVENT_STRIDE - 1;
	};

	const recordEffectChange = (tick, unit, effect, value, cause = actionRoot >= 0 ? actionRoot : events.length / EVENT_STRIDE - 1) => {
		effectChanges.push(tick, unit, effect, value);
		effectChangeEvents.push(cause >= tickEventStart[tickCount] ? cause : -1);
	};
	const recordBattlefieldChange = (tick, effect, remaining, source, cause = actionRoot >= 0 ? actionRoot : events.length / EVENT_STRIDE - 1) => {
		battlefieldEffectChanges.push(tick, effect, remaining, source);
		battlefieldEffectChangeEvents.push(cause >= tickEventStart[tickCount] ? cause : -1);
	};
	/**
	 * Событие шага и разворот в сторону шага.
	 * @param {number} u
	 * @param {number} from
	 * @param {number} to
	 * @param {number} newSlot
	 */
	const pushMove = (u, from, to, newSlot) => {
		navigation.record(u,from,to);
		faceHorizontal(flip, u, from, to, width);
		// Всадник едет вместе с лошадью: его клетка всегда совпадает с клеткой лошади.
		if (riderOf[u] >= 0) cell[riderOf[u]] = to;
		if(u===marchingUnit)marchMoves.push(events.length / EVENT_STRIDE);
		push(EVENT_MOVE, u, from, to, newSlot);
	};

	/** Расстояние между клетками в клетках (по 8 направлениям, то есть по большей из осей). */
	const cellDistance = (a, b) =>
		Math.max(
			Math.abs((a % width) - (b % width)),
			Math.abs(Math.floor(a / width) - Math.floor(b / width)),
		);

	/** Клетка с живым врагом: умирающие сохраняют сторону клетки, но уже не привлекают бойцов. */
	const hasLivingEnemy = (c, enemySide, priority='nearest') => {
		if (grid.side[c] !== enemySide) return false;
		for (let s = 0; s < MAX_UNITS_PER_CELL; s++) {
			const id = grid.slots[c * MAX_UNITS_PER_CELL + s];
			if (id >= 0 && alive[id] && side[id] === enemySide && (priority==='nearest'||targetCategory(fightingDef(id))===priority)) return true;
		}
		return false;
	};
	const hasDying = (c) => {
		for (let s = 0; s < MAX_UNITS_PER_CELL; s++) {
			const id = grid.slots[c * MAX_UNITS_PER_CELL + s];
			if (id >= 0 && !alive[id]) return true;
		}
		return false;
	};
	/** Поле дальности до живых врагов, multi-source BFS по восьми направлениям. */
	const computeField = (enemySide, field, priority='nearest') => {
		field.fill(-1);
		let head = 0;
		let tail = 0;
		for (let c = 0; c < cellCount; c++) {
			if (hasLivingEnemy(c, enemySide, priority)) {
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
		const priority = priorityOf(u);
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
						if(id<0||!alive[id]||side[id]===SIDE_NEUTRAL)continue;
						const preferred=priority!=='nearest'&&targetCategory(fightingDef(id))===priority;
						const previous=best>=0&&priority!=='nearest'&&targetCategory(fightingDef(best))===priority;
						if(best<0||preferred>previous||(preferred===previous&&hp[id]<hp[best]))best=id;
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
	const findShotCell = (from, enemySide, range, priority='nearest') => {
		if(priority!=='nearest'){const preferred=findShotCellMatching(from,enemySide,range,priority);if(preferred>=0)return preferred;}
		return findShotCellMatching(from,enemySide,range,'nearest');
	};
	const findShotCellMatching = (from, enemySide, range, priority) => {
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
					if (!hasLivingEnemy(c, enemySide, priority)) continue;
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

	/** @type {number[]} Бойцы, чьи слоты удерживаются до завершения перехода смерти. */
	const dying = [];
	let deathRelease = new Int32Array(n);
	let lastDeathEnd = 0;
	// Resolve temporary effect defenses at impact time; base defenses are shared per type.
	const baseDamageModifiers = UNIT_TYPE_LIST.map(def => combineDamageModifiers([
		def.damageModifiers, ...(def.traits ?? []).map(id => traitById(id).damageModifiers),
	]));
	const modifierEffects = EFFECT_LIST.filter(effect => effect.damageModifiers);
	const defensesFor = target => {
		const base = baseDamageModifiers[typeIdx[target]];
		if (!modifierEffects.length) return base;
		const sources = [base];
		for (const effect of modifierEffects) {
			if (isEffectActive(effectStacks[target * effectCount + effect.index])) sources.push(effect.damageModifiers);
		}
		return sources.length === 1 ? base : combineDamageModifiers(sources);
	};
	/**
	 * Наносит урон юниту. При смерти исключает из боя сразу, слоты удерживает DEATH_TICKS тиков.
	 * Броня цели вычитается из урона оружия.
	 * Периодический яд явно обходит броню; тип урона задаёт сопротивление и избегание.
	 * Событие проигрывания не определяет защиту. Если после брони от удара ничего не осталось,
	 * здоровье не меняется и пишется отбитие брони.
	 * Всадник в седле не стоит в сетке, поэтому его смерть клетку не трогает.
	 * Гибель лошади под всадником спешивает его в той же клетке.
	 * @param {number} target
	 * @param {number} damage
	 * @param {string} damageType
	 * @param {{event?:number, bypassArmor?:boolean}} [options]
	 */
	const dealDamage = (target, damage, damageType, { event = EVENT_DAMAGE, bypassArmor = false, canAvoid = true } = {}) => captureAction(() => {
		if (!alive[target]) return;
		const result = resolveDamage({ amount: damage, type: damageType, armor: armor[target], bypassArmor, canAvoid }, defensesFor(target), () => rng.float());
		if (result.outcome === 'none') return;
		const dealt = result.amount;
		if (result.outcome !== 'damage') {
			const blockedEvent = result.outcome === 'avoided' ? EVENT_AVOID : result.outcome === 'resisted' || result.outcome === 'immune' ? EVENT_RESIST : EVENT_ARMOR;
			eventDamageTypes[events.length / EVENT_STRIDE] = damageType;
			push(blockedEvent, target, damage, hp[target], cell[target]);
			return;
		}
		hp[target] -= dealt;
		const left = Math.max(0, hp[target]);
		eventDamageTypes[events.length / EVENT_STRIDE] = damageType;
		push(event, target, dealt, left, cell[target]);
		if (hp[target] > 0) return;

		alive[target] = 0;
		deathRelease[target] = tickCount + DEATH_TICKS;
		lastDeathEnd = Math.max(lastDeathEnd, deathRelease[target]);
		const deathCell = cell[target];
		if (mountOf[target] >= 0) {
			// Всадник погиб в седле: лошадь остаётся без всадника.
			const horse = mountOf[target];
			mountOf[target] = -1;
			riderOf[horse] = -1;
			stance[horse] = 0;
			push(EVENT_DISMOUNT, target, horse, deathCell, -1);
		} else {
			// До конца тика тело занимает прежние слоты. Оно уже не цель и не может быть вытолкнуто.
			dying.push(target);
		}
		liveCount[side[target]]--;
		if (target < fighterCount && setup.units[target].member !== false) armyLosses[side[target]]++;
		push(EVENT_DEATH, target, deathCell, 0, 0);
		battlefieldEffects.cancelBySource(target, (effect, remaining, source) => {
			recordBattlefieldChange(tickCount, battlefieldEffectIds.indexOf(effect.id), remaining, source);
		});
		// Труп остаётся в клетке смерти, но не больше MAX_CORPSES_PER_CELL. Лишние не появляются.
		if (!UNIT_TYPE_LIST[typeIdx[target]].noCorpse && corpsesInCell[deathCell] < MAX_CORPSES_PER_CELL) {
			corpsesInCell[deathCell]++;
			corpses.push(target, deathCell, tickCount);
		}
	});

	/**
	 * Удар по юниту. Лошадь со всадником получает удар с шансом MOUNT_RIDER_HIT_CHANCE по всаднику, иначе по лошади.
	 * Случайность тратится только для лошади со всадником, поэтому остальные бои не меняются.
	 * @param {number} target
	 * @param {number} damage
	 * @param {string} damageType
	 * @returns {number} Кто получил удар: всадник или сама цель.
	 */
	const strike = (target, damage, damageType) => {
		const rider = riderOf[target];
		const victim = rider >= 0 && rng.float() < MOUNT_RIDER_HIT_CHANCE ? rider : target;
		dealDamage(victim, damage, damageType);
		return victim;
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

	/** Shared projectile delivery; visual kind never controls damage or sticking. */
	const launchProjectile = (u, aim, payload, kind, canStick = false) => {
		const from = cell[u];
		const landCell = scatterLanding(aim, cellDistance(from, aim), payload.range);
		const landTick = tickCount + Math.max(1, Math.ceil(cellDistance(from, landCell) / ARROW_SPEED));
		const index = projectiles.length / PROJECTILE_STRIDE;
		shotDamageMin.push(payload.damageMin);
		shotDamageMax.push(payload.damageMax);
		shotDamageType.push(payload.damageType);
		shotEffects.push(payload.effects);
		projectileKinds.push(kind);
		shotAreaCount.push(payload.areaCells ?? 1);
		projectileAreaCells.push(null);
		projectileEventRanges.push(-1, -1);
		projectileLaunchEvents.push(actionRoot);
		shotCanStick.push(canStick);
		shotCellDamage.push(payload.handler === 'projectile_cell');
		projectiles.push(u, from, landCell, tickCount, landTick, -1, -1, 0);
		(landings[landTick] ??= []).push(index);
		inFlight++;
		return index;
	};
	/**
	 * Выпускает стрелу в ближайшую клетку с врагом, но падает она в клетку с учётом разброса.
	 * Стрела летит ceil(расстояние до клетки падения / скорость) тиков, минимум 1.
	 * @param {number} u
	 * @param {number} enemy
	 * @param {import('../data/weapons.js').Weapon} weapon
	 * @param {number} weaponIndex Номер этого оружия в списке того, кто стреляет.
	 * @returns {boolean} true, если выстрел был.
	 */
	const shoot = (u, enemy, weapon, weaponIndex) => captureAction(() => {
		// После лимита тиков новые выстрелы не начинаются, чтобы бой точно закончился.
		if (tickCount >= MAX_TICKS) return false;
		const from = cell[u];
		const range = weapon.range ?? 1;
		const aim = squadController.coordinated(u) ? squadController.aim(u,range) : findShotCell(from, enemy, range, priorityOf(u));
		if (aim < 0) return false;
		// Стрела тратится, как только выпущена: промах тоже стоит стрелы.
		ammo[u * maxWeapons + weaponIndex]--;

		const index = launchProjectile(u, aim, weapon, 0, true);
		faceHorizontal(flip, u, from, aim, width);
		push(EVENT_SHOOT, u, index, aim, 0);
		return true;
	});

	/**
	 * Стрела упала в клетку падения: выбирается случайная точка клетки (слот). Если там стоит живой юнит
	 * любой стороны, он получает урон. Снаряд нейтральный, поэтому бьёт и по своим. Иначе стрела промахивается.
	 * @param {number} index Индекс снаряда.
	 */
	const resolveLanding = (index) => captureAction(() => {
		const at = index * PROJECTILE_STRIDE;
		const shooter = projectiles[at];
		const landCell = projectiles[at + 2];
		inFlight--;

		if (shotCellDamage[index]) {
			projectiles[at + 5] = 1;
			const victims = new Set();
			const affected = areaCells(landCell, width, height, shotAreaCount[index], max => rng.int(max));
			projectileAreaCells[index] = affected;
			for (const targetCell of affected) for (let slot = 0; slot < MAX_UNITS_PER_CELL; slot++) {
				const victim = grid.slots[targetCell * MAX_UNITS_PER_CELL + slot];
				if (victim >= 0 && alive[victim] && side[victim] !== SIDE_NEUTRAL) victims.add(victim);
			}
			for (const victim of victims) {
				dealDamage(victim, rng.range(shotDamageMin[index], shotDamageMax[index]), shotDamageType[index]);
				applyEffects(victim, shotEffects[index]);
			}
			return;
		}
		const point = rng.int(MAX_UNITS_PER_CELL);
		projectiles[at + 5] = point;

		// Пустой слот даёт -1, поэтому промах в пустую точку получается без отдельной ветки.
		const victim = grid.slots[landCell * MAX_UNITS_PER_CELL + point];
		projectiles[at + 6] = victim;

		if (victim >= 0) {
			// Дерево останавливает стрелу, но урона не получает: стрела пропадает.
			if (side[victim] === SIDE_NEUTRAL || !alive[victim]) return;
			const hit = strike(victim, rng.range(shotDamageMin[index], shotDamageMax[index]), shotDamageType[index]);
			applyEffects(hit, shotEffects[index]);
			return;
		}

		// Промах: стрела втыкается в землю с малым шансом и только если в клетке есть место для неё.
		if (shotCanStick[index] && rng.float() < ARROW_STUCK_CHANCE && stuckInCell[landCell] < MAX_STUCK_ARROWS_PER_CELL) {
			stuckInCell[landCell]++;
			projectiles[at + 7] = 1;
		}
	});

	/**
	 * Может ли юнит шагнуть в клетку. Толкающий идёт и в клетку со своими обычными,
	 * но не в клетку, которую занимает великан.
	 * @param {number} nb
	 * @param {number} s
	 * @param {import('../data/units.js').UnitType} def
	 * @returns {boolean}
	 */
	const canStep = (nb, s, def) => {
		if (grid.canEnter(nb, s, def.volume)) return true;
		if (hasDying(nb) || grid.isFull(nb)) return false;
		if (grid.side[nb] !== SIDE_NONE && grid.side[nb] !== s) return false;
		if (grid.hasNeutral(nb) && !canCrush(def)) return false;
		const fighters = grid.used[nb] - grid.neutral[nb];
		if (MAX_UNITS_PER_CELL - fighters >= def.volume) return true;
		return hasTrait(def, TRAIT_PUSHING);
	};

	/**
	 * Только юниты на целую клетку или квадрат могут сносить малые деревья.
	 * @param {import('../data/units.js').UnitType} def
	 */
	const canCrush = (def) => hasTrait(def, TRAIT_JUGGERNAUT)
		&& (def.volume === MAX_UNITS_PER_CELL || footprintOf(def) > 1);

	/**
	 * Вызывается только после выбора допустимого шага: пробные направления деревья не трогают.
	 * @param {number} u
	 * @param {number} c
	 */
	const crushTrees = (u, c) => {
		if (!canCrush(UNIT_TYPE_LIST[typeIdx[u]])) return;
		for (let k = 0; k < MAX_UNITS_PER_CELL; k++) {
			const id = grid.slots[c * MAX_UNITS_PER_CELL + k];
			if (id < 0 || side[id] !== SIDE_NEUTRAL || UNIT_TYPE_LIST[typeIdx[id]].volume !== 1) continue;
			grid.removeNeutral(c, k);
			alive[id] = 0;
			hp[id] = 0;
			push(EVENT_DESTROY_OBSTACLE, id, c, k, u);
		}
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
	 * Толкающий u переходит в клетку to, освобождая место среди обычных союзников.
	 * Сначала пытается выдавить обычных на соседние клетки. Если места нет, меняется местами:
	 * обычные уходят в клетку, которую Толкающий освободил.
	 * @param {number} u
	 * @param {number} s
	 * @param {number} to
	 * @param {Int32Array} field
	 */
	const moveLarge = (u, s, to, field) => {
		const from = cell[u];
		const volume = UNIT_TYPE_LIST[typeIdx[u]].volume;
		const victims = ordinaryUnitsIn(to).slice(0, Math.max(0, volume - grid.freeVolume(to)));
		const dests = planPush(victims.length, to, from, s, field);

		if (dests) {
			victims.forEach((v, i) => {
				relocate(v, dests[i], s);
				displaced(v);
			});
			relocate(u, to, s);
			return;
		}

		// Плотная толпа: обмен. Освобождаем объём Толкающего для сдвигаемых союзников.
		grid.remove(from, slot[u]);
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
	 * Дальность, на которой юнит останавливается: самая большая дальность дальнего оружия, у которого
	 * ещё есть стрелы, иначе 1 (ближний бой).
	 * @param {number} u
	 * @returns {number}
	 */
	const reachOf = (u) => {
		if (forceAssault[side[u]] || (fightingDef(u).spells ?? []).length) return 1;
		const weapons = fightingWeapons(u);
		const base = u * maxWeapons;
		let reach = 1;
		for (let k = 0; k < weapons.length; k++) {
			const weapon = weapons[k];
			if (weapon.kind !== 'ranged' || ammo[base + k] <= 0) continue;
			if ((weapon.range ?? 1) > reach) reach = weapon.range ?? 1;
		}
		return reach;
	};

	/**
	 * Тип, чьим оружием бьёт юнит. Лошадь со всадником бьёт и стреляет оружием всадника, остальные — своим.
	 * @param {number} u
	 * @returns {import('../data/units.js').UnitType}
	 */
	const fightingDef = (u) => UNIT_TYPE_LIST[typeIdx[riderOf[u] >= 0 ? riderOf[u] : u]];

	/**
	 * Оружие, которым бьёт юнит, в порядке ближнее, дальнее, специальное.
	 * @param {number} u
	 * @returns {import('../data/weapons.js').Weapon[]}
	 */
	const fightingWeapons = (u) => fightingDef(u).weapons;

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
	 * свободны; Толкающий пропускает своих обычных юнитов, Джаггернаут — малые деревья. Великаны
	 * и другие квадраты (лошадь, зомби-великан, другой гигант) блокируют шаг: как великан в canStep.
	 * @param {number} u
	 * @param {number} from
	 * @param {number} to
	 * @param {number} s
	 * @param {number} sz
	 * @returns {boolean}
	 */
	const canStepBlock = (u, from, to, s, sz) => {
		const def = UNIT_TYPE_LIST[typeIdx[u]];
		const tx = to % width;
		const ty = (to - tx) / width;
		for (let dy = 0; dy < sz; dy++) {
			for (let dx = 0; dx < sz; dx++) {
				const c = (ty + dy) * width + tx + dx;
				if (inBlock(c, from, sz)) continue;
				if (!canStep(c, s, def) || hasDying(c)) return false;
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
				if (!inBlock(cn, from, sz)) {
					crushTrees(u, cn);
					entering.push(cn);
				}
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

	/** Буфер юнитов одной клетки для дыхания: до трёх бойцов и их всадников. */
	const hitBuf = new Int32Array(6);
	/** Клетки конуса дыхания: сначала выбранная цель. */
	const breathCells = [];
	/** Метка последнего дыхания, которое уже задело юнита. Юнит в двух клетках конуса получает эффект один раз. */
	let breathSeen = new Int32Array(n);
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

	/** Выбирает занятую врагами клетку в радиусе и строит конус по центрам клеток.
	 * Начало конуса — ближайшая к цели клетка тела; угол задаёт полную ширину.
	 * @param {number} u
	 * @param {number} enemySide
	 * @param {import('../data/weapons.js').Weapon} weapon
	 */
	const findBreathCells = (u, enemySide, weapon) => {
		const ax = cell[u] % width, ay = Math.floor(cell[u] / width), sz = size[u];
		const range = weapon.range ?? 3, angle = weapon.angle ?? 45;
		const inside = (x, y) => x >= ax && x < ax + sz && y >= ay && y < ay + sz;
		const origin = (x, y) => [Math.max(ax, Math.min(ax + sz - 1, x)), Math.max(ay, Math.min(ay + sz - 1, y))];
		const x0 = Math.max(0, ax - range), x1 = Math.min(width - 1, ax + sz - 1 + range);
		const y0 = Math.max(0, ay - range), y1 = Math.min(height - 1, ay + sz - 1 + range);
		let best = -1, bestCount = 0, ties = 0;
		for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
			if (inside(x, y)) continue;
			const [ox, oy] = origin(x, y);
			if (Math.hypot(x - ox, y - oy) > range) continue;
			const c = y * width + x;
			if (grid.side[c] !== enemySide) continue;
			const count = enemyCount(c, enemySide);
			if (!count) continue;
			if (count > bestCount) { best = c; bestCount = count; ties = 1; }
			else if (count === bestCount && rng.int(++ties) === 0) best = c;
		}
		breathCells.length = 0;
		if (best < 0) return 0;
		const bx = best % width, by = Math.floor(best / width);
		const [ox, oy] = origin(bx, by);
		const length = Math.hypot(bx - ox, by - oy), dx = (bx - ox) / length, dy = (by - oy) / length;
		const cosine = Math.cos(angle * Math.PI / 360);
		breathCells.push(best);
		for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
			const c = y * width + x;
			if (c === best || inside(x, y)) continue;
			const distance = Math.hypot(x - ox, y - oy);
			if (distance > range || distance === 0) continue;
			if (((x - ox) * dx + (y - oy) * dy) / distance + 1e-10 >= cosine) breathCells.push(c);
		}
		return breathCells.length;
	};

	/**
	 * Дыхание по одной клетке конуса: облако, урон и эффекты оружия каждому живому бойцу на клетке.
	 * Сторона не важна: свои получают то же, что и чужие. Деревья не бойцы и не задеваются.
	 * Юнит, уже задетый этим дыханием, пропускается. Всадник лошади получает то же, что и лошадь.
	 * @param {number} u
	 * @param {number} target
	 * @param {import('../data/weapons.js').Weapon} attack
	 * @param {number} weaponIndex Индекс оружия в списке юнита.
	 * @param {boolean} primary Основная клетка: поворот и струя из пасти. Боковая даёт только облако.
	 */
	const breatheCell = (u, target, attack, primary, weaponIndex) => {
		if (primary) faceHorizontal(flip, u, cell[u], target, width);
		push(EVENT_BREATH, u, primary ? 0 : 1, target, weaponIndex);
		const count = unitsInCell(target);
		const victims = Array.from(hitBuf.subarray(0, count));
		for (const id of victims) {
			if (!alive[id] || side[id] === SIDE_NEUTRAL || breathSeen[id] === breathMark) continue;
			breathSeen[id] = breathMark;
			dealDamage(id, rng.range(attack.damageMin, attack.damageMax), attack.damageType);
			applyEffects(id, attack.effects);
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
				if (id < 0 || !alive[id] || typeIdx[id] !== horseType || riderOf[id] >= 0) continue;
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
		if(squadController.index(u)>=0)squadController.membership.set(horse,squadController.index(u));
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
	 * Назначает каждому готовому оружию свой тик хода, начиная с fromPhase. Тики не повторяются.
	 * Неготовое оружие тик не получает.
	 * @param {number} u
	 * @param {number} fromPhase Первый тик хода, который ещё можно занять.
	 */
	const scheduleAttacks = (u, fromPhase) => {
		const base = u * maxWeapons;
		for (let k = 0; k < maxWeapons; k++) weaponTick[base + k] = -1;
		if (fromPhase >= TICKS_PER_TURN) return;

		const weapons = fightingWeapons(u);
		let readyCount = 0;
		for (let k = 0; k < weapons.length && readyCount < TICKS_PER_TURN; k++) {
			if (weaponCd[base + k] > 0) continue;
			if ((fightingDef(u).spells ?? []).length && weapons[k].kind !== 'melee') continue;
			if (weapons[k].kind === 'ranged' && (forceAssault[side[u]] || ammo[base + k] <= 0)) continue;
			readyBuf[readyCount++] = k;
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
		for (let i = 0; i < assign; i++) weaponTick[base + readyBuf[i]] = tickBag[i];
	};

	const magicOwner = u => riderOf[u] >= 0 ? riderOf[u] : u;
	const scheduleActions = (u, fromPhase) => {
		castTick[u] = -1;
		const spells = fightingDef(u).spells ?? [];
		if (!spells.length || forceAssault[side[u]]) { scheduleAttacks(u, fromPhase); return; }
		for (let k = 0; k < maxWeapons; k++) weaponTick[u * maxWeapons + k] = -1;
		if (fromPhase >= TICKS_PER_TURN) return;
		castTick[u] = fromPhase;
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
		const weapons = fightingWeapons(u);
		const base = u * maxWeapons;
		for (let k = 0; k < weapons.length; k++) {
			if (weapons[k].kind !== 'melee') continue;
			const tick = weaponTick[base + k];
			if (tick >= start && tick < end && tick > last) last = tick;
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
		const weapons = fightingWeapons(u);
		const base = u * maxWeapons;
		for (let k = 0; k < weapons.length; k++) {
			if (weapons[k].kind === 'melee' && weaponTick[base + k] === phase) return true;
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
	const tryStep = (u, phase) => captureAction(() => {
		const coordinated=squadController.coordinated(u);
		if(coordinated&&!resolvingSquadSteps) {pendingSquadSteps.set(u,phase);return;}
		if(coordinated&&!squadController.canMove(u))return;
		const half = phase < TURN_HALF ? 0 : 1;
		const movementSpeed=coordinated?squadController.speed(u):fast[u]?4:slow[u]?1:2;
		if (stepLocked[u]) return;
		if (movementSpeed===4) {
			if (stepMask[u] & (1 << phase)) return;
			stepMask[u] |= 1 << phase;
		} else if (movementSpeed===1) {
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
					scheduleActions(horse, phase + 1);
				} else {
					stepToward(u, s, cell[horse]);
				}
				return;
			}
		}
		if(coordinated) {
			if(findTarget(u,1-s)>=0) return;
   if(squadController.castingOrder(u)){navigationStep(u,s,fields[s],true);return;}
   const preferred=preferredFields(u),use=preferred?.distance[cell[u]]>=0;
   if(!squadController.breakthrough(u)&&use){navigationStep(u,s,preferred.distance,true);return;}
   const goal=squadController.goal(u),from=cell[u];if(goal===from)return;
   const axis=goal%width===from%width?'y':'x';
   navigationStep(u,s,fields[s],true,{axis,value:axis==='x'?goal%width:Math.floor(goal/width)});
   return;
  }
  const preferred=preferredFields(u),use=preferred?.distance[cell[u]]>=0;
  navigationStep(u,s,use?preferred.distance:fields[s]);
	});

	/**
	 * Атаки, назначенные на этот тик хода. Каждая тратит откат только если действительно прошла.
	 * @param {number} u
	 * @param {number} phase
	 */
	const tryAttacks = (u, phase) => {
		const weapons = fightingWeapons(u);
		const base = u * maxWeapons;
		const enemy = 1 - side[u];
		const blocksRanged = fightingDef(u).melee.length > 0;
		for (let k = 0; k < weapons.length; k++) {
			if (weaponTick[base + k] !== phase || weaponCd[base + k] > 0) continue;
			const weapon = weapons[k];
			if(weapon.kind==='ranged'&&squadController.coordinated(u))continue;
			if (weapon.kind === 'breath') {
				const cone = findBreathCells(u, enemy, weapon);
				if (cone === 0) continue;
				captureAction(() => {
					breathMark++;
					for (let i = 0; i < cone; i++) breatheCell(u, breathCells[i], weapon, i === 0, k);
				});
				weaponCd[base + k] = weapon.attackTurns;
			} else if (weapon.kind === 'melee') {
				const target = findTarget(u, enemy);
				if (target < 0) continue;
				captureAction(() => {
					faceHorizontal(flip, u, cell[u], cell[target], width);
					push(EVENT_ATTACK, u, target, 0, k);
					const hit = strike(target, rng.range(weapon.damageMin, weapon.damageMax), weapon.damageType);
					applyEffects(hit, weapon.effects);
				});
				weaponCd[base + k] = weapon.attackTurns;
				struck[u] = 1;
			} else if (weapon.kind === 'ranged') {
				if (ammo[base + k] <= 0) continue;
				// Вплотную выстрела нет: удар, если он назначен на другой тик, остаётся.
				if (blocksRanged && findTarget(u, enemy) >= 0) continue;
				if ((weapon.range ?? 1) >= fields[side[u]][cell[u]] && shoot(u, enemy, weapon, k)) {
					weaponCd[base + k] = weapon.attackTurns;
				}
			}
		}
	};

	const ensureUnitCapacity = () => {
		if (n < unitCapacity) return;
		unitCapacity = Math.max(n + 16, Math.ceil(unitCapacity * 1.5));
		const expand = (old, stride, fill) => {
			const buffer = new old.constructor(unitCapacity * stride);
			if (fill) buffer.fill(fill);
			buffer.set(old);
			return buffer;
		};
		side = expand(side, 1, 0);
		typeIdx = expand(typeIdx, 1, 0);
		cell = expand(cell, 1, 0);
		slot = expand(slot, 1, 0);
		hp = expand(hp, 1, 0);
		armor = expand(armor, 1, 0);
		weaponCd = expand(weaponCd, maxWeapons, 0);
		castTick = expand(castTick, 1, -1);
		ammo = expand(ammo, maxWeapons, 0);
		size = expand(size, 1, 1);
		effectStacks = expand(effectStacks, effectCount, 0);
		dueEffects = expand(dueEffects, effectCount, 0);
		alive = expand(alive, 1, 0);
		flip = expand(flip, 1, 0);
		stance = expand(stance, 1, 0);
		mountOf = expand(mountOf, 1, -1);
		riderOf = expand(riderOf, 1, -1);
		order = expand(order, 1, 0);
		weaponTick = expand(weaponTick, maxWeapons, -1);
		struck = expand(struck, 1, 0);
		stepMask = expand(stepMask, 1, 0);
		fast = expand(fast, 1, 0);
		slow = expand(slow, 1, 0);
		stepLocked = expand(stepLocked, 1, 0);
		deathRelease = expand(deathRelease, 1, 0);
		breathSeen = expand(breathSeen, 1, 0);
	};
	const findSummonCell = (u, spell) => {
		if (liveCount[side[u]] >= MAX_UNITS_PER_SIDE) return -1;
		const def = UNIT_TYPE_LIST[unitTypeIndex(spell.summonUnit)];
		for (let d = 0; d < 8; d++) {
			const target = grid.neighbors[cell[u] * 8 + d];
			if (target >= 0 && grid.canEnter(target, side[u], def.volume) && !hasDying(target)) return target;
		}
		return -1;
	};
	const summonUnit = (u, spell, target) => {
		if (liveCount[side[u]] >= MAX_UNITS_PER_SIDE) return;
		ensureUnitCapacity();
		const id = n++, t = unitTypeIndex(spell.summonUnit), def = UNIT_TYPE_LIST[t];
		side[id] = side[u]; typeIdx[id] = t; cell[id] = target;
		slot[id] = grid.place(target, side[id], id, def.volume);
		hp[id] = def.hp; armor[id] = def.armor; alive[id] = 1;
		flip[id] = flip[u]; size[id] = footprintOf(def);
		fast[id] = hasTrait(def, TRAIT_FAST) ? 1 : 0;
		slow[id] = hasTrait(def, TRAIT_SLOW) ? 1 : 0;
		for (let k = 0; k < def.weapons.length; k++) if (def.weapons[k].kind === 'ranged') ammo[id * maxWeapons + k] = def.weapons[k].ammo ?? 0;
		if (def.meleeSprites) meleeUnits.push(id);
		if (def.mount) hasHorses = true;
		liveCount[side[id]]++; totalCount[side[id]]++;
		spawnInitial.set(id, {cell:target, slot:slot[id], flip:flip[id]});
		push(EVENT_SPAWN, id, target, slot[id], hp[id]);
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
		if (!forceAssault[side[u]] && (fightingDef(u).spells ?? []).length) {
			const spells = fightingDef(u).spells ?? [];
			const owner = magicOwner(u);
			const turn = Math.floor(tickCount / TICKS_PER_TURN);
			const cast = mageBehavior.tick(owner, spells, tickCount, {
				runAction: captureAction,
				spellPriority:squadController.spellPriority(u),
				inMelee: () => findTarget(u, 1 - side[u]) >= 0,
				canLaunch: () => tickCount < MAX_TICKS,
				canApplyBattlefieldEffects: spell => liveCount[1 - side[u]] > 0 && spell.battlefieldEffects.some(id => battlefieldEffects.canApply(battlefieldEffectById(id))),
				applyBattlefieldEffects: spell => {
					for (const id of spell.battlefieldEffects) battlefieldEffects.apply(battlefieldEffectById(id), turn, owner, (effect, remaining, source) => {
						recordBattlefieldChange(tickCount, battlefieldEffectIds.indexOf(effect.id), remaining, source);
					});
				},
				findSummonCell: spell => findSummonCell(u, spell),
				summon: (spell, target) => summonUnit(u, spell, target),
				findTargetUnit: spell => {
					const effect = effectById(spell.effect);
					let best = -1, distance = spell.range + 1;
					for (let target = 0; target < n; target++) {
						if (!alive[target] || side[target] !== 1 - side[u] || effectStacks[target * effectCount + effect.index] > 0) continue;
						const d = cellDistance(cell[u], cell[target]);
						if (d < distance) { best = target; distance = d; }
					}
					return best;
				},
				findTargetAlly: spell => {
					const effect = effectById(spell.effect);
					const eligible = target => alive[target] && side[target] === side[u]
						&& effectStacks[target * effectCount + effect.index] === 0
						&& !damageDefenses(spell.protectionType, defensesFor(target)).immune
						&& damageDefenses(spell.protectionType, defensesFor(target)).resistance < 100;
					if (eligible(owner)) return owner;
					let best = -1, distance = spell.range + 1;
					for (let target = 0; target < n; target++) {
						if (target === u || target === owner || !eligible(target)) continue;
						const d = cellDistance(cell[u], cell[target]);
						if (d < distance) { best = target; distance = d; }
					}
					return best;
				},
				applyAreaEffect: (spell, target) => {
					const effect = effectById(spell.effect);
					const cells = areaCells(cell[target], width, height, spell.areaCells, max => rng.int(max));
					// Check occupied footprint cells, once per unit, including riders and caster.
					for (let unit = 0; unit < n; unit++) {
						if (!alive[unit] || side[unit] !== side[u] || effectStacks[unit * effectCount + effect.index] !== 0 || effectBlocked(unit, effect)) continue;
						const size = footprintOf(UNIT_TYPE_LIST[typeIdx[unit]]);
						if (!cells.some(c => inBlock(c, cell[unit], size))) continue;
						if (damageDefenses(spell.protectionType, defensesFor(unit)).immune || damageDefenses(spell.protectionType, defensesFor(unit)).resistance >= 100) continue;
						effectStacks[unit * effectCount + effect.index] = spell.duration ?? PERMANENT_EFFECT;
						recordEffectChange(tickCount, unit, effect.index, effectStacks[unit * effectCount + effect.index]);
					}
				},
				applyUnitEffect: (spell, target) => {
					const effect = effectById(spell.effect);
					if (effectBlocked(target, effect)) return;
					effectStacks[target * effectCount + effect.index] = spell.duration ?? PERMANENT_EFFECT;
					recordEffectChange(tickCount, target, effect.index, effectStacks[target * effectCount + effect.index]);
				},
				findTargetCell: range => findShotCell(cell[u], 1 - side[u], range),
				launch: (spell, target) => launchProjectile(u, target, spell, spell.projectileVisual === 'fireball' ? 2 : spell.projectileVisual === 'fire_arrow' ? 1 : 0),
				beforeCast: (spell, target) => {
					const targetCell = spell.targeting === 'battlefield' ? cell[u] : ['unit', 'cell'].includes(spell.targeting) ? cell[target] : target;
					faceHorizontal(flip, u, cell[u], targetCell, width);
					push(EVENT_CAST, u, spellIds.indexOf(spell.id), targetCell, spell.projectileCount ?? 0);
				},
				afterCast: () => {},
			});
			if (cast) return;
			if (castTick[u] !== -2) { scheduleAttacks(u, phase); castTick[u] = -2; }
		}
		if(squadController.marching(u)) {
			tryAttacks(u,phase);
			if(canAct(u)&&squadController.marchStep(u))tryStep(u,phase);
			return;
		}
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
		inFlight === 0 && tickCount >= lastDeathEnd && (liveCount[0] === 0 || liveCount[1] === 0 || tickCount >= MAX_TICKS);

	/**
	 * Начало хода: откаты уменьшаются на один ход, готовым атакам назначаются случайные тики.
	 * Перемешивание тратит seed только здесь. Тики атак тратят его следом, в том же порядке.
	 */
	const beginTurn = () => {
		for (let i = 0; i < weaponCd.length; i++) {
			if (weaponCd[i] > 0) weaponCd[i]--;
		}

		struck.fill(0);
		stepMask.fill(0);
		stepLocked.fill(0);
		weaponTick.fill(-1);
		castTick.fill(-1);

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
			if (canAct(u)) {
				scheduleActions(u, 0);
			}
		}
	};

	// Immunity blocks application itself; resistance/avoidance only affect later damage.
	const effectBlocked = (unit, effect) => {
		const damageType = effect.system === SYSTEM_POISON ? 'poison' : effect.damageType;
		return damageType !== undefined && damageDefenses(damageType, defensesFor(unit)).immune;
	};
	/**
	 * Накладывает эффекты попадания. Мёртвый юнит их не получает: убивший удар счётчик не вешает.
	 * Иммунитет к типу урона эффекта запрещает его наложение и увеличение счётчика.
	 * Броня, поглотившая весь урон, попадание не отменяет.
	 * Число складывается со счётчиком и не поднимается выше максимума эффекта.
	 * Баф/дебаф без срока ставит -1 (бессрочно); прочие эффекты без числа — 1.
	 * Бессрочный эффект не сокращается от повторного временного наложения.
	 * @param {number} unit
	 * @param {import('../data/weapons.js').WeaponEffectGrant[] | undefined} grants
	 */
	const applyEffects = (unit, grants) => {
		if (!alive[unit] || !grants) return;
		for (let i = 0; i < grants.length; i++) {
			const grant = grants[i];
			if (effectBlocked(unit, EFFECT_LIST[grant.index])) continue;
			const at = unit * effectCount + grant.index;
			const before = effectStacks[at];
			if (before === PERMANENT_EFFECT) continue;
			if (grant.amount !== undefined) {
				const value = EFFECT_LIST[grant.index].value;
				const max = value ? value.max : grant.amount;
				const sum = effectStacks[at] + grant.amount;
				effectStacks[at] = sum > max ? max : sum;
			} else if (effectStacks[at] === 0) {
				effectStacks[at] = EFFECT_LIST[grant.index].system === SYSTEM_DAMAGE_MODIFIER ? PERMANENT_EFFECT : 1;
			}
			if (effectStacks[at] !== before) recordEffectChange(tickCount, unit, grant.index, effectStacks[at]);
		}
	};

	/**
	 * Начало хода. Списывается то, что уже висело к началу хода: попадания этого тика ждут следующего.
	 * Отравление наносит свой урон мимо брони, учитывая сопротивления и избегание.
	 * После периодического урона у всех ожидавших эффектов списывается 1; защиты последнего хода ещё действуют.
	 */
	const resolveDueEffects = () => {
		// Storm damage sees shields before their final remaining turn is consumed.
		battlefieldEffects.pulse(Math.floor(tickCount / TICKS_PER_TURN), (effect, source) => {
			captureAction(() => {
				if (effect.visual === 'fire_storm') push(EVENT_STORM, source, battlefieldEffectIds.indexOf(effect.id), 0, 0);
				for (let u = 0; u < n; u++) {
					if (!alive[u] || side[u] === SIDE_NEUTRAL) continue;
					const damage = effect.damageMin === effect.damageMax ? effect.damageMin : rng.range(effect.damageMin, effect.damageMax);
					dealDamage(u, damage, effect.damageType, {event:EVENT_BURN, bypassArmor:true, canAvoid:false});
					const grant = effect.unitEffect;
					if (alive[u] && grant) {
						const definition = effectById(grant.id);
						if (!effectBlocked(u, definition) && (grant.chance === 100 || (grant.chance > 0 && rng.float() < grant.chance / 100))) {
							applyEffects(u, [{index:definition.index, amount:grant.amount}]);
						}
					}
				}
			});
		}, (effect, remaining, source) => recordBattlefieldChange(tickCount, battlefieldEffectIds.indexOf(effect.id), remaining, source));
		for (let u = 0; u < n; u++) {
			if (!alive[u] || side[u] === SIDE_NEUTRAL) continue;
			const base = u * effectCount;
			for (let e = 0; e < effectCount; e++) {
				if (dueEffects[base + e] <= 0) continue;
				if (!alive[u]) break;
				if (effectStacks[base + e] <= 0) continue;
				const effect = EFFECT_LIST[e];
				if (effect.system === SYSTEM_BURNING) {
					dealDamage(u, effect.damage, effect.damageType, {event:EVENT_BURN, bypassArmor:true, canAvoid:false});
					continue;
				}
				if (effect.system !== SYSTEM_POISON) continue;
				dealDamage(u, POISON_DAMAGE, 'poison', { event: EVENT_POISON, bypassArmor: true });
			}
			// All due periodic hits see the same active modifiers, regardless of catalog order.
			for (let e = 0; e < effectCount; e++) {
				if (dueEffects[base + e] <= 0 || effectStacks[base + e] <= 0) continue;
				const effect = EFFECT_LIST[e];
				if (effect.system !== SYSTEM_POISON && effect.system !== SYSTEM_DAMAGE_MODIFIER && effect.system !== SYSTEM_BURNING) continue;
				effectStacks[base + e]--;
				recordEffectChange(tickCount, u, e, effectStacks[base + e],
					events.length >= EVENT_STRIDE && events[events.length - EVENT_STRIDE + 1] === u ? events.length / EVENT_STRIDE - 1 : -1);
			}
		}
	};

	const activateBattlePlans = () => {
		if (!liveCount[0] || !liveCount[1]) return;
		const turnIndex = tickCount / TICKS_PER_TURN;
		for (const side of [0, 1]) {
			const entry = battlePlans[side].get(turnIndex + 1);
			if (!entry) continue;
			const startingUnits = initialArmyCount[side];
			if (entry.lossPercent && (!startingUnits || armyLosses[side] * 100 < startingUnits * entry.lossPercent)) continue;
			const {kind, id} = entry;
			if (kind === 'edict') {
				const effect = battlefieldEffectById(EDICTS.get(id).battlefieldEffect);
				if (usedEdicts.has(id) || !battlefieldEffects.apply(effect, turnIndex, -1, (effect, remaining, source) => {
					recordBattlefieldChange(tickCount, battlefieldEffectIds.indexOf(effect.id), remaining, source, -1);
				})) continue;
				usedEdicts.add(id);
			} else if (id === 'all_out_attack') {
				forceAssault[side] = true;
				squadController.orderAssault(side);
			} else if (id === 'target_shooters') {
				armyTargetPriority[side] = 'ranged';
				preparePriorityField(side, 'ranged');
			}
			battlePlanActivations.push({tick:tickCount, side, kind, id});
		}
	};
	const runTick = function* () {
		const turnStart = tickCount < MAX_TICKS && tickCount % TICKS_PER_TURN === 0;
		if (turnStart) {
			activateBattlePlans();
			beginTurn();
			// Снимок до падения стрел: эффект, который повесит этот тик, спишется только в следующий ход.
			dueEffects.set(effectStacks);
		}

		const landing = landings[tickCount];
		if (landing) {
			for (const index of landing) {
				projectileEventRanges[index * 2] = events.length / EVENT_STRIDE;
				resolveLanding(index);
				projectileEventRanges[index * 2 + 1] = events.length / EVENT_STRIDE;
			}
			landings[tickCount] = undefined;
		}

		if (turnStart) resolveDueEffects();

		const phase = tickCount % TICKS_PER_TURN;

		navigation.begin(tickCount);
		yield; // Dispatch independent fields while the main thread updates range and squad decisions.
		computeField(1, fields[0]);
		computeField(0, fields[1]);

		for(const [key,f] of priorityFields){const [side,priority]=key.split(':');computeField(1-Number(side),f.distance,priority);}
		squadController.update(tickCount);
  navigation.updateSquads(squadController.state,u=>cell[u]);
		yield; // Workers may prepare independent fields before actions mutate the grid.
		// The squad authorizes a turn; each archer has an individual shot in phase 0 or 1.
		// Keep each shot its own cause so presentation and audio spread it within the tick.
		for(let i=0;i<orderCount&&tickCount<MAX_TICKS;i++) {
			const u=order[i];
			if(!squadController.shootNow(u)||!canAct(u)||findTarget(u,1-side[u])>=0)continue;
			const weapons=fightingWeapons(u);
			for(let k=0;k<weapons.length;k++)if(weapons[k].kind==='ranged'&&ammo[u*maxWeapons+k]>0&&weaponCd[u*maxWeapons+k]<=0) {
				if(shoot(u,1-side[u],weapons[k],k))weaponCd[u*maxWeapons+k]=weapons[k].attackTurns;
			}
		}
		for (let i = 0; i < orderCount && tickCount < MAX_TICKS; i++) processTick(order[i], phase);
		// Attacks retain shuffled order. Movement alone runs front to rear, alternating sides.
		resolvingSquadSteps=true;
		const movement=[...pendingSquadSteps.keys()].sort((a,b)=>{
			if(side[a]!==side[b])return (side[a]^(tickCount&1))-(side[b]^(tickCount&1));
			return squadController.priority(b)-squadController.priority(a)||a-b;
		});
		const marchingGroups=new Map();
		for(const u of movement) {
			if(squadController.marching(u)) {
				const id=squadController.index(u);if(!marchingGroups.has(id))marchingGroups.set(id,[]);marchingGroups.get(id).push(u);
			} else if(canAct(u))tryStep(u,pendingSquadSteps.get(u));
		}
		for(const group of marchingGroups.values())captureAction(()=>{
			for(const u of group)if(canAct(u)) {
				const before=cell[u],beforeMount=mountOf[u],beforeMask=stepMask[u];
				marchingUnit=u;try {tryStep(u,pendingSquadSteps.get(u));} finally {marchingUnit=-1;}
				// A front rank assigned to wave two may still occupy the destination.
				// Retry a blocked first-wave step after it moves, without granting extra steps.
				if(cell[u]===before&&mountOf[u]===beforeMount)stepMask[u]=beforeMask;
			}
		});
		pendingSquadSteps.clear();resolvingSquadSteps=false;
		updateStances();

		// По завершении перехода освобождаем тело и только теперь ставим всадника на землю.
		let pendingDeaths = 0;
		for (const u of dying) {
			if (tickCount + 1 < deathRelease[u]) {
				dying[pendingDeaths++] = u;
				continue;
			}
			removeFighter(u);
			const rider = riderOf[u];
			if (rider >= 0) {
				const c = cell[u];
				const newSlot = grid.place(c, side[rider], rider, 1);
				riderOf[u] = -1;
				mountOf[rider] = -1;
				cell[rider] = c;
				slot[rider] = newSlot;
				stance[u] = 0;
				push(EVENT_DISMOUNT, rider, u, c, newSlot);
			}
		}
		dying.length = pendingDeaths;

		tickCount++;
		tickEventStart.push(events.length / EVENT_STRIDE);
		projTickStart.push(projectiles.length / PROJECTILE_STRIDE);
		if (tickCount % KEYFRAME_INTERVAL === 0) {
			keyframes.push(snapshot(tickCount));
		}
	};

 let pendingAsyncStep=false;
	/** @type {BattleSolver} */
	const solver = {
		step(maxTicks) {
   if(pendingAsyncStep)throw new Error('Battle step already in progress');
			let budget = maxTicks;
			while (budget > 0 && !isFinished()) {
				const iteration=runTick();iteration.next();iteration.next();iteration.next();
				budget--;
			}
			return isFinished();
		},

  navigationStats:()=>({...navigation.stats}),
  async stepAsync(maxTicks){
   if(pendingAsyncStep)throw new Error('Battle step already in progress');
   pendingAsyncStep=true;
   try{
    let budget=maxTicks;
    while(budget>0&&!isFinished()){
     const iteration=runTick();iteration.next();
     const preparation=options.navigationPool?navigation.prepare(options.navigationPool):null;
     iteration.next(); // Main-thread range/decision work overlaps Worker execution.
     if(preparation)await preparation;
     iteration.next();budget--;
    }
    return isFinished();
   }finally{pendingAsyncStep=false;}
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
			for (const kf of keyframes) {
				if (kf.alive.length === n) continue;
				const previousLength = kf.alive.length;
				for (const key of ['cell','slot','hp','alive','flip','stance','mounted','rider']) {
					const old = kf[key], buffer = new old.constructor(n);
					if (key === 'rider') buffer.fill(-1);
					buffer.set(old); kf[key] = buffer;
				}
				for (const [id, initial] of spawnInitial) if (id >= previousLength) {
					kf.cell[id] = initial.cell; kf.slot[id] = initial.slot; kf.flip[id] = initial.flip;
				}
			}
			battlefieldEffects.end((effect, remaining, source) => {
				recordBattlefieldChange(tickCount, battlefieldEffectIds.indexOf(effect.id), remaining, source);
			});
			let winner = -1;
			if (liveCount[0] > 0 && liveCount[1] === 0) winner = 0;
			else if (liveCount[1] > 0 && liveCount[0] === 0) winner = 1;

			return {
				marchMoves:Int32Array.from(marchMoves),
				squads:squadController.definitions,
				unitSquads:Int32Array.from({length:n},(_,u)=>squadController.initialIndex(u)),
				squadTimelines:squadController.timelines,
				squadVolleys:squadController.volleys,
				seed,
				width: setup.width,
				height: setup.height,
				unitSides: side.slice(0, n),
				unitTypes: typeIdx.slice(0, n),
				plants: trees.plantMap,
				tickCount,
				winner,
				events: Int32Array.from(events),
				eventDamageTypes,
				eventCauses: Int32Array.from(eventCauses),
				effectChanges: Int32Array.from(effectChanges),
				battlefieldEffectChanges: Int32Array.from(battlefieldEffectChanges),
				battlefieldEffectIds,
				battlePlanActivations,
				tickEventStart: Int32Array.from(tickEventStart),
				projectiles: Int32Array.from(projectiles),
				projectileKinds: Uint8Array.from(projectileKinds),
				projectileAreaCells,
				projectileEventRanges: Int32Array.from(projectileEventRanges),
				projectileLaunchEvents: Int32Array.from(projectileLaunchEvents),
				effectChangeEvents: Int32Array.from(effectChangeEvents),
				battlefieldEffectChangeEvents: Int32Array.from(battlefieldEffectChangeEvents),
				spellIds,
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
	mix(record.winner);
	return (h >>> 0).toString(16).padStart(8, '0');
}
