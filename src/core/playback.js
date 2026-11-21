import { movementTimeline } from './movement-time.js';
import { presentationTimeline } from './presentation-time.js';
/**
 * Проигрывание готового BattleRecord.
 *
 * Время хранится в тиках (дробное число). Состояние на целом тике k восстанавливается
 * из ближайшего keyframe и проигрыванием событий. Для плавного движения между тиками
 * действия получают дробные моменты в порядке записи. Шаг интерполируется один тик от своего
 * момента; новый шаг начинается с видимой позиции. Поза атаки и вспышка могут пересекать границу тика.
 *
 * Стрелы не хранят состояние: положение вычисляется прямо из записи (клетки, точка падения,
 * тики выстрела и падения). Летящая стрела движется по дуге, наконечник идёт по траектории.
 * Попавшая в юнита стрела падает в его слот и после падения пропадает. Промахнувшаяся падает
 * в случайное место клетки падения (уже со смещением разброса). Если она воткнулась (см. battle.js), то стоит там до конца боя
 * под углом падения; иначе после падения пропадает.
 *
 * Чистая логика: без DOM и без three.js. Координаты выдаются в единицах клетки,
 * ось x и ось z (вид сверху), центр клетки (col + 0.5, row + 0.5). Высота y в тех же единицах.
 */

import {
	EVENT_ARMOR,
	EVENT_ATTACK,
	EVENT_BREATH,
	EVENT_DAMAGE,
	EVENT_DEATH,
	EVENT_DESTROY_OBSTACLE,
	EVENT_DISMOUNT,
	EVENT_MOUNT,
	EVENT_MOVE,
	EVENT_POISON,
	EVENT_BURN,
	EVENT_SPAWN,
	EVENT_SHOOT,
	EVENT_CAST,
	EVENT_STANCE,
	EVENT_STRIDE,
	CORPSE_STRIDE,
	KEYFRAME_INTERVAL,
	PROJECTILE_STRIDE,
	faceHorizontal,
} from './battle.js';
import { createBuffVisualTimeline } from './buff-visuals.js';
import { createBurningTimeline } from './burning.js';
import { damageTypeById } from '../data/damageTypes.js';
import { FULL_SLOT, slotOffset } from './grid.js';
import { hashUnit } from './hash.js';
import { TREE_SMALL_TYPES, TREE_OLD_TYPES } from '../data/trees.js';
import { buildCorpses } from './corpses.js';
import { DEATH_TICKS } from '../data/corpses.js';
import { footprintOf, UNIT_TYPE_LIST } from '../data/units.js';
import {
	ARROW_ARC_BASE,
	ARROW_ARC_PER_CELL,
	ARROW_LANDED_HEIGHT,
	ARROW_START_HEIGHT,
} from '../data/projectiles.js';

/** Ширина области, куда может упасть промах, в долях клетки (центр клетки в середине области). */
const LANDING_SPREAD = 0.7;

/** Цвета вспышек могут отличаться от цветов типов урона в интерфейсе. */
const DAMAGE_FLASH_COLORS = {
	poison: [0.55, 0.96, 0.16],
};

/**
 * Сторона квадрата каждого юнита записи (footprint типа). Обычные и великаны — 1, гиганты — 2, титаны — 3.
 * @param {import('./battle.js').BattleRecord} record
 * @returns {Uint8Array}
 */
export function unitSizes(record) {
	const sizes = new Uint8Array(record.unitTypes.length);
	for (let u = 0; u < sizes.length; u++) sizes[u] = footprintOf(UNIT_TYPE_LIST[record.unitTypes[u]]);
	return sizes;
}

/**
 * Точка падения стрелы относительно центра клетки цели, в долях клетки.
 * Попадание падает в слот юнита, промах — в случайное место клетки. Случайность задаётся хешем
 * номера стрелы, поэтому положение не зависит от того, в каком порядке кадры проигрываются.
 * @param {Int32Array} data Плоский список снарядов.
 * @param {number} at Смещение снаряда в data.
 * @param {Float32Array} out out[0] — x, out[1] — z.
 * @param {Uint8Array | null} [sizes] Стороны квадратов юнитов (см. unitSizes). Без них все юниты 1×1.
 */
export function landingOffset(data, at, out, sizes = null) {
	if (data[at + 6] >= 0) {
		const size = sizes ? sizes[data[at + 6]] : 1;
		const slot = slotOffset(data[at + 2], data[at + 5], size);
		out[0] = slot[0];
		out[1] = slot[1];
		return;
	}
	out[0] = (hashUnit(at, 0x1f3d) - 0.5) * LANDING_SPREAD;
	out[1] = (hashUnit(at, 0x2e5b) - 0.5) * LANDING_SPREAD;
}

const landing = new Float32Array(2);

/** Тиков в секунду при скорости 1x. Тик длится 0,5 с; ход — 4 таких тика (TICKS_PER_TURN). */
export const TICKS_PER_SECOND = 2;

/** Насколько юнит подаётся к клетке удара в пике выпада, в долях клетки. Умножается на сторону его квадрата. */
const ATTACK_LUNGE = 0.18;

/** Длительность выпада и вспышки после момента действия, в тиках. */
const ACTION_FRACTION = 0.5;

/** Скорости проигрывания. 1 — обычная скорость. */
export const SPEEDS = [0.5, 1, 2, 4];

/** Индекс скорости по умолчанию (1x). */
export const DEFAULT_SPEED_INDEX = SPEEDS.indexOf(1);

/**
 * @typedef {object} Frame
 * @property {number} tick Целый тик, на котором стоит проигрыватель.
 * @property {number} fraction Доля до следующего тика, 0..1.
 * @property {Float32Array} x Координата x каждого юнита.
 * @property {Float32Array} z Координата z каждого юнита.
 * @property {Float32Array} spriteScale Постоянный seeded-разброс размера дерева; 1 у бойцов и дубов.
 * @property {Float32Array} groundX Положение на поле без боевого выпада, x.
 * @property {Float32Array} groundZ Положение на поле без боевого выпада, z.
 * @property {Int32Array} hp Здоровье в момент видимого действия.
 * @property {Uint8Array} alive 1, если юнит жив.
 * @property {Uint8Array} dying 1 в течение перехода смерти; alive уже равен 0.
 * @property {Float32Array} deathProgress Доля перехода смерти, 0..1.
 * @property {Uint8Array} deathFlip Отражение спрайта трупа в переходе.
 * @property {Uint8Array} attacking 1, если юнит атакует в текущем тике.
 * @property {Uint8Array} burning Видимый спрайт охвачен эффектом горения.
 * @property {Uint8Array} protection Голубой контур активной защиты.
 * @property {Float32Array} buffApply Затухание эффекта наложения, 1..0.
 * @property {Float32Array} flashColor RGB цвета вспышки на юнита.
 * @property {Float32Array} flash Сила вспышки: урон до 0.5, броня до 0.25.
 * @property {Uint8Array} flip 0 — спрайт смотрит вправо, 1 — отражён и смотрит влево.
 * @property {Uint8Array} stance 1 — показан второй комплект спрайтов (ближний бой лучника или всадник лошади), 0 — основной.
 * @property {Uint8Array} mounted 1 — всадник сидит на лошади и не рисуется отдельно (лошадь показывает комплект со всадником).
 * @property {Uint8Array} projKind Visual kinds for the currently flying projectiles.
 * @property {number} projectileCount Сколько стрел сейчас в полёте.
 * @property {Float32Array} projX Координата x наконечника летящей стрелы.
 * @property {Float32Array} projY Высота наконечника над полем.
 * @property {Float32Array} projZ Координата z наконечника летящей стрелы.
 * @property {Float32Array} projDirX Направление стрелы от хвоста к наконечнику (касательная траектории), x.
 * @property {Float32Array} projDirY Направление стрелы, высота.
 * @property {Float32Array} projDirZ Направление стрелы, z.
 * @property {number} stuckCount Сколько промахнувшихся стрел уже воткнуты в землю (первые stuckCount из StuckArrows).
 * @property {number} corpseCount Сколько трупов уже лежат на поле (первые corpseCount из Corpses).
 */

/**
 * Воткнувшиеся стрелы (промахи, которые остались в земле) до конца боя. Не меняются во времени,
 * поэтому считаются один раз. Отсортированы по тику падения.
 * @typedef {object} StuckArrows
 * @property {number} count Всего воткнутых стрел.
 * @property {Int32Array} landedBy landedBy[k] — сколько стрел уже воткнуто к тику k включительно.
 * @property {Float32Array} x Координата x наконечника каждой стрелы.
 * @property {Float32Array} y Высота наконечника.
 * @property {Float32Array} z Координата z наконечника.
 * @property {Float32Array} dirX Направление стрелы (от хвоста к наконечнику), x.
 * @property {Float32Array} dirY Направление стрелы, высота.
 * @property {Float32Array} dirZ Направление стрелы, z.
 */

/**
 * Записывает в out состояние стрелы на доле q её полёта (от 0 на выстреле до 1 на падении):
 * [x, y, z, dirX, dirY, dirZ]. Наконечник идёт от клетки выстрела к точке падения по дуге.
 * При q = 1 это точка падения, поэтому воткнутая стрела совпадает с последним кадром полёта.
 * @param {Int32Array} data Плоский список снарядов.
 * @param {number} at Смещение снаряда в data.
 * @param {number} width Ширина поля в клетках.
 * @param {number} q Доля полёта, 0..1.
 * @param {Float32Array} out
 * @param {Uint8Array | null} [sizes] Стороны квадратов юнитов (см. unitSizes).
 */
export function arrowState(data, at, width, q, out, sizes = null) {
	const from = data[at + 1];
	const to = data[at + 2];
	landingOffset(data, at, landing, sizes);
	const fromX = (from % width) + 0.5;
	const fromZ = Math.floor(from / width) + 0.5;
	const toX = (to % width) + 0.5 + landing[0];
	const toZ = Math.floor(to / width) + 0.5 + landing[1];
	const dx = toX - fromX;
	const dz = toZ - fromZ;
	const dist = Math.max(Math.abs(dx), Math.abs(dz));
	// Пик дуги растёт с расстоянием, чтобы далёкие выстрелы выглядели высокими.
	const arc = ARROW_ARC_BASE + dist * ARROW_ARC_PER_CELL;

	const base = ARROW_START_HEIGHT + (ARROW_LANDED_HEIGHT - ARROW_START_HEIGHT) * q;
	out[0] = fromX + dx * q;
	out[1] = base + 4 * arc * q * (1 - q);
	out[2] = fromZ + dz * q;
	out[3] = dx;
	out[4] = ARROW_LANDED_HEIGHT - ARROW_START_HEIGHT + 4 * arc * (1 - 2 * q);
	out[5] = dz;
}

/**
 * Сколько стрел одновременно летит и за сколько тиков стрела долетает до падения (самый долгий полёт).
 * @param {import('./battle.js').BattleRecord} record
 * @returns {{maxFlight: number, maxConcurrent: number}}
 */
function measureFlights(record) {
	const data = record.projectiles;
	const count = data.length / PROJECTILE_STRIDE;
	let maxFlight = 0;
	let horizon = 0;
	for (let p = 0; p < count; p++) {
		const at = p * PROJECTILE_STRIDE;
		maxFlight = Math.max(maxFlight, data[at + 4] - data[at + 3]);
		horizon = Math.max(horizon, data[at + 4]);
	}

	// Стрела летит на тиках [launch, land). Считаем количество одновременно летящих по разностному массиву.
	const diff = new Int32Array(horizon + 2);
	for (let p = 0; p < count; p++) {
		const at = p * PROJECTILE_STRIDE;
		diff[data[at + 3]]++;
		diff[data[at + 4]]--;
	}
	let active = 0;
	let maxConcurrent = 0;
	for (let t = 0; t <= horizon; t++) {
		active += diff[t];
		maxConcurrent = Math.max(maxConcurrent, active);
	}
	return { maxFlight, maxConcurrent };
}

/**
 * Готовит воткнутые стрелы: промахи, отсортированные по тику падения, с готовым положением.
 * @param {import('./battle.js').BattleRecord} record
 * @returns {StuckArrows}
 */
export function buildStuckArrows(record) {
	const data = record.projectiles;
	const sizes = unitSizes(record);
	const count = data.length / PROJECTILE_STRIDE;
	const tickCount = record.tickCount;

	// Сортировка подсчётом по тику падения: сначала количество, потом позиции.
	const perTick = new Int32Array(tickCount + 1);
	let misses = 0;
	for (let p = 0; p < count; p++) {
		const at = p * PROJECTILE_STRIDE;
		if (!data[at + 7]) continue;
		perTick[data[at + 4]]++;
		misses++;
	}
	const landedBy = new Int32Array(tickCount + 1);
	let running = 0;
	const cursor = new Int32Array(tickCount + 1);
	for (let k = 0; k <= tickCount; k++) {
		cursor[k] = running;
		running += perTick[k];
		landedBy[k] = running;
	}

	const order = new Int32Array(misses);
	for (let p = 0; p < count; p++) {
		const at = p * PROJECTILE_STRIDE;
		if (!data[at + 7]) continue;
		order[cursor[data[at + 4]]++] = p;
	}

	order.sort((a, b) => presentationTimeline(record).land[a] - presentationTimeline(record).land[b]);
	const stuck = {
		time: Float64Array.from(order, p => presentationTimeline(record).land[p]),
		count: misses,
		landedBy,
		x: new Float32Array(misses),
		y: new Float32Array(misses),
		z: new Float32Array(misses),
		dirX: new Float32Array(misses),
		dirY: new Float32Array(misses),
		dirZ: new Float32Array(misses),
	};
	const out = new Float32Array(6);
	for (let i = 0; i < misses; i++) {
		arrowState(data, order[i] * PROJECTILE_STRIDE, record.width, 1, out, sizes);
		stuck.x[i] = out[0];
		stuck.y[i] = out[1];
		stuck.z[i] = out[2];
		stuck.dirX[i] = out[3];
		stuck.dirY[i] = out[4];
		stuck.dirZ[i] = out[5];
	}
	return stuck;
}

export class BattlePlayer {
	/**
	 * @param {import('./battle.js').BattleRecord} record
	 */
	constructor(record) {
		this.record = record;
		this.timeline = presentationTimeline(record);
		this.sampleBurning = createBurningTimeline(record);
		this.sampleBuffVisuals = createBuffVisualTimeline(record);
		this.unitCount = record.unitSides.length;
		this.tickCount = record.tickCount;

		/** Текущее время в тиках. */
		this.time = 0;
		this.playbackRequested = false;
		this.temporaryPauses = new Set();
		/** Revision of explicit timeline jumps; presentation systems must discard pending sounds. */
		this.audioRevision = 0;
		this.speedIndex = DEFAULT_SPEED_INDEX;

		const n = this.unitCount;
		/** Рабочее состояние на тике ws.tick (после этого количества тиков). */
		this.ws = {
			tick: 0,
			cell: new Int32Array(n),
			slot: new Uint8Array(n),
			hp: new Int32Array(n),
			alive: new Uint8Array(n),
			flip: new Uint8Array(n),
			stance: new Uint8Array(n),
			mounted: new Uint8Array(n),
			rider: new Int32Array(n).fill(-1),
		};

		/** Стороны квадратов юнитов: гигант (2×2) и титан (3×3) смещают точку на центр квадрата. */
		this.sizes = unitSizes(record);
		this.sampleMovement = movementTimeline(record, this.timeline, this.sizes);
		const { maxFlight, maxConcurrent } = measureFlights(record);
		/** Самый долгий полёт стрелы в тиках. */
		this.maxFlight = maxFlight;
		/** Воткнутые стрелы: считаются один раз, в кадре только их количество. */
		this.stuck = buildStuckArrows(record);
		/** Трупы: позиции и тик появления, как у воткнутых стрел. */
		this.corpses = buildCorpses(record);
		this.corpseOf = new Int32Array(n).fill(-1);
		for (let p = 0; p < this.corpses.count; p++) this.corpseOf[this.corpses.units[p]] = p;
		this.deathAt = new Float64Array(n).fill(-1);
		this.deathX = new Float32Array(n);
		this.deathZ = new Float32Array(n);
		const deathSlots = record.keyframes[0].slot.slice();
		for (let k = 0; k < record.tickCount; k++) {
			for (let e = record.tickEventStart[k]; e < record.tickEventStart[k + 1]; e++) {
				const at = e * EVENT_STRIDE, type = record.events[at], u = record.events[at + 1];
				if (type === EVENT_MOVE) deathSlots[u] = record.events[at + 4];
				else if (type === EVENT_MOUNT) deathSlots[u] = FULL_SLOT;
				else if (type === EVENT_DISMOUNT && record.events[at + 4] >= 0) deathSlots[u] = record.events[at + 4];
				else if (type === EVENT_DEATH) {
					const c = record.events[at + 2], off = slotOffset(c, deathSlots[u], this.sizes[u]);
					this.deathAt[u] = k + this.timeline.eventPhase[e];
					this.deathX[u] = c % record.width + 0.5 + off[0];
					this.deathZ[u] = Math.floor(c / record.width) + 0.5 + off[1];
				}
			}
		}
		for (let u = 0; u < n; u++) if (this.deathAt[u] >= 0) {
			this.sampleMovement(u, this.deathAt[u], { x: this.deathX, z: this.deathZ });
		}
		const projCapacity = Math.max(1, maxConcurrent * 2);

		this.frame = {
			spriteScale: Float32Array.from(record.unitTypes, (type, unit) => {
				const id = UNIT_TYPE_LIST[type].id;
				return TREE_SMALL_TYPES.includes(id) || TREE_OLD_TYPES.includes(id)
					? 0.75 + 0.5 * hashUnit(unit, record.seed ^ 0x74726565) : 1;
			}),
			tick: 0,
			fraction: 0,
			x: new Float32Array(n),
			z: new Float32Array(n),
			groundX: new Float32Array(n),
			groundZ: new Float32Array(n),
			hp: new Int32Array(n),
			alive: new Uint8Array(n),
			dying: new Uint8Array(n),
			deathProgress: new Float32Array(n),
			deathFlip: new Uint8Array(n),
			attacking: new Uint8Array(n),
			flash: new Float32Array(n),
			burning: new Uint8Array(n),
			protection: new Uint8Array(n),
			buffApply: new Float32Array(n),
			flashColor: new Float32Array(n * 3),
			flip: new Uint8Array(n),
			stance: new Uint8Array(n),
			mounted: new Uint8Array(n),
			projectileCount: 0,
			projKind: new Uint8Array(projCapacity),
			projX: new Float32Array(projCapacity),
			projY: new Float32Array(projCapacity),
			projZ: new Float32Array(projCapacity),
			projDirX: new Float32Array(projCapacity),
			projDirY: new Float32Array(projCapacity),
			projDirZ: new Float32Array(projCapacity),
			stuckCount: 0,
			corpseCount: 0,
		};

		/** Клетки на текущем тике: шаг уже сдвигает юнита, чтобы удар в том же тике смотрел в новую клетку. */
		this.cellNow = new Int32Array(n);
		/** Всадники на текущем тике (как ws.rider, но с учётом посадок и спешиваний внутри тика). */
		this.riderNow = new Int32Array(n);
		/** Лошадь, на которой сидит всадник, или -1. Нужна, чтобы вспышка от удара по всаднику легла на лошадь. */
		this.mountNow = new Int32Array(n);
		/** Клетка, к которой юнит подаётся в этом тике, или -1. Удар и дыхание. Выстрел позу атаки показывает, но с места не сходит. */
		this.lungeCell = new Int32Array(n);
		this.actionAge = new Float32Array(n);
		this.flightScratch = new Float32Array(6);

		this.#loadKeyframe(0);
	}

	/** Actual playback combines the user's transport state and independent window pauses. */
	get playing() {
		return this.playbackRequested && this.temporaryPauses.size === 0;
	}

	/** Acquire an independent pause; releasing it never changes the transport state. */
	acquirePause() {
		const token = Symbol('window-pause');
		this.temporaryPauses.add(token);
		return () => this.temporaryPauses.delete(token);
	}

	get speed() {
		return SPEEDS[this.speedIndex];
	}

	get finished() {
		return this.time >= this.tickCount;
	}

	play() {
		if (this.finished) { this.time = 0; this.audioRevision++; }
		this.playbackRequested = true;
	}

	pause() {
		this.playbackRequested = false;
	}

	togglePlay() {
		if (this.playbackRequested) this.pause();
		else this.play();
	}

	/** @param {number} index Индекс в SPEEDS. */
	setSpeed(index) {
		this.speedIndex = Math.max(0, Math.min(SPEEDS.length - 1, index));
	}

	/** @param {number} tick Тик, дробный допустим. */
	seek(tick) {
		this.audioRevision++;
		this.time = Math.max(0, Math.min(this.tickCount, tick));
	}

	/** Проигрывает бой заново с начала (запись не пересчитывается). */
	restart() {
		this.audioRevision++;
		this.time = 0;
		this.playbackRequested = true;
	}

	/**
	 * @param {number} dtSeconds Время кадра в секундах.
	 */
	update(dtSeconds) {
		if (!this.playing) return;
		this.time += dtSeconds * TICKS_PER_SECOND * this.speed;
		if (this.time >= this.tickCount) {
			this.time = this.tickCount;
			this.playbackRequested = false;
		}
	}

	/**
	 * Собирает кадр для текущего времени. Объект переиспользуется между вызовами.
	 * @returns {Frame}
	 */
	getFrame() {
		const { record, frame, ws } = this;
		const k = Math.max(0, Math.min(Math.floor(this.time), this.tickCount));
		const f = k >= this.tickCount ? 0 : this.time - k;
		this.#syncTo(k);

		const events = record.events;
		const width = record.width;
		const first = record.tickEventStart[k];
		const last = k < this.tickCount ? record.tickEventStart[k + 1] : first;
		const cellNow = this.cellNow;
		const riderNow = this.riderNow;
		cellNow.set(ws.cell);
		riderNow.set(ws.rider);
		frame.flip.set(ws.flip);
		frame.stance.set(ws.stance);
		frame.mounted.set(ws.mounted);

		frame.attacking.fill(0);
		frame.flash.fill(0);
		frame.dying.fill(0);
		frame.deathProgress.fill(0);
		for (let u = 0; u < this.unitCount; u++) {
			const age = this.time - this.deathAt[u];
			if (this.deathAt[u] >= 0 && age >= 0 && age < DEATH_TICKS) {
				frame.dying[u] = 1;
				frame.deathProgress[u] = age / DEATH_TICKS;
			}
		}
		frame.alive.set(ws.alive);
		frame.hp.set(ws.hp);
		frame.eventCount = first;
		const lungeCell = this.lungeCell;
		lungeCell.fill(-1);
		const mountNow = this.mountNow;
		mountNow.fill(-1);
		for (let i = 0; i < this.unitCount; i++) {
			const rider = riderNow[i];
			if (rider >= 0) mountNow[rider] = i;
		}
		const actionAge = this.actionAge;
		actionAge.fill(-1);
		const feedback = [];
		// Include the previous tick's animation tails; state still comes from keyframes.
		const tailFirst = k > 0 ? record.tickEventStart[k - 1] : first;
		for (let e = tailFirst; e < last; e++) {
			const eventTick = e < first ? k - 1 : k;
			const age = this.time - eventTick - this.timeline.eventPhase[e];
			if (age < 0) continue;
			const at = e * EVENT_STRIDE;
			const type = events[at];
			const u = events[at + 1];
			const visual = [EVENT_ATTACK, EVENT_SHOOT, EVENT_CAST, EVENT_BREATH, EVENT_DAMAGE, EVENT_BURN, EVENT_POISON, EVENT_ARMOR].includes(type);
			if (eventTick < k && !visual) continue;
			if (eventTick === k) frame.eventCount++;
			const acting = age < ACTION_FRACTION;
			const actionF = acting ? age / ACTION_FRACTION : 0;
			const flash = acting ? Math.cos(actionF * Math.PI * 0.5) * 0.5 : 0;
			const armorFlash = acting ? Math.cos(actionF * Math.PI * 0.5) * 0.25 : 0;
			const pose = acting ? 1 : 0;
			if (type === EVENT_SPAWN) {
				frame.alive[u] = 1;
				frame.hp[u] = events[at + 4];
				cellNow[u] = events[at + 2];
			} else if (type === EVENT_MOVE) {
				const to = events[at + 3];
				faceHorizontal(frame.flip, u, events[at + 2], to, width);
				cellNow[u] = to;
				// Всадник едет вместе с лошадью.
				if (riderNow[u] >= 0) cellNow[riderNow[u]] = to;
			} else if (type === EVENT_ATTACK) {
				frame.attacking[u] = pose;
				actionAge[u] = age;
				lungeCell[u] = cellNow[events[at + 2]];
				faceHorizontal(frame.flip, u, cellNow[u], cellNow[events[at + 2]], width);
			} else if (type === EVENT_SHOOT || type === EVENT_CAST) {
				// Дальний бой: спрайт атаки без выпада, юнит остаётся на своей клетке.
				frame.attacking[u] = pose;
				actionAge[u] = age;
				faceHorizontal(frame.flip, u, cellNow[u], events[at + 3], width);
			} else if (type === EVENT_BREATH) {
				// Дыхание: поза атаки. Голова и выпад смотрят на основную клетку, боковые только облако.
				frame.attacking[u] = pose;
				actionAge[u] = age;
				if (events[at + 2] === 0) {
					lungeCell[u] = events[at + 3];
					faceHorizontal(frame.flip, u, cellNow[u], events[at + 3], width);
				}
			} else if (type === EVENT_DAMAGE || type === EVENT_BURN || type === EVENT_POISON || type === EVENT_ARMOR) {
				if (eventTick === k && type !== EVENT_ARMOR) frame.hp[u] = events[at + 3];
				if (!acting) continue;
				const shown = frame.mounted[u] ? mountNow[u] : u;
				if (shown < 0) continue;
				const armor = type === EVENT_ARMOR;
				const id = this.record.eventDamageTypes?.[e] || (type === EVENT_POISON ? 'poison' : type === EVENT_BURN ? 'fire' : 'slashing');
				const damage = damageTypeById(id);
				if (armor && damage.group !== 'physical') continue;
				const priority = armor ? 1 : { physical: 4, natural: 3, mystic: 2 }[damage.group];
				const amount = events[at + 2];
				const previous = feedback[shown];
				if (previous && (previous.priority > priority || (previous.priority === priority && previous.amount >= amount))) continue;
				feedback[shown] = { priority, amount };
				frame.flash[shown] = armor ? armorFlash : flash;
				const color = armor ? 0xffffff : damage.group === 'physical' ? 0xff291f : parseInt(damage.color.slice(1), 16);
				const override = armor ? null : DAMAGE_FLASH_COLORS[id];
				frame.flashColor[shown * 3] = override ? override[0] : (color >> 16) / 255;
				frame.flashColor[shown * 3 + 1] = override ? override[1] : ((color >> 8) & 255) / 255;
				frame.flashColor[shown * 3 + 2] = override ? override[2] : (color & 255) / 255;
			} else if (type === EVENT_DEATH) {
				frame.alive[u] = 0;
				frame.hp[u] = 0;
				frame.dying[u] = 1;
			} else if (type === EVENT_DESTROY_OBSTACLE) {
				frame.alive[u] = 0;
			} else if (type === EVENT_STANCE) {
				frame.stance[u] = events[at + 2];
			} else if (type === EVENT_MOUNT) {
				// Всадник садится: лошадь показывает комплект со всадником, а всадник больше не рисуется.
				frame.mounted[u] = 1;
				frame.stance[events[at + 2]] = 1;
				riderNow[events[at + 2]] = u;
				mountNow[u] = events[at + 2];
				cellNow[u] = events[at + 3];
			} else if (type === EVENT_DISMOUNT) {
				frame.mounted[u] = 0;
				frame.stance[events[at + 2]] = 0;
				riderNow[events[at + 2]] = -1;
				mountNow[u] = -1;
				cellNow[u] = events[at + 3];

			}
		}

		const sizes = this.sizes;
		for (let u = 0; u < this.unitCount; u++) {
			const fromCell = ws.cell[u];
			const fromSlot = ws.slot[u];
			const fromOff = slotOffset(fromCell, fromSlot, sizes[u]);
			const fromX = (fromCell % width) + 0.5 + fromOff[0];
			const fromZ = Math.floor(fromCell / width) + 0.5 + fromOff[1];

			frame.x[u] = fromX;
			frame.z[u] = fromZ;

			this.sampleMovement(u, this.time, frame);
			frame.groundX[u] = frame.x[u];
			frame.groundZ[u] = frame.z[u];

			// Выпад относительно собственного момента действия, включая хвост прошлого тика.
			const aim = lungeCell[u];
			if (aim >= 0 && actionAge[u] >= 0 && actionAge[u] < ACTION_FRACTION && !frame.dying[u]) {
				const actionF = actionAge[u] / ACTION_FRACTION;
				const tx = (aim % width) + 0.5;
				const tz = Math.floor(aim / width) + 0.5;
				const dx = tx - frame.x[u];
				const dz = tz - frame.z[u];
				const len = Math.hypot(dx, dz);
				if (len > 1e-3) {
					const amp = Math.sin(actionF * Math.PI) * ATTACK_LUNGE * sizes[u];
					const step = Math.min(amp, len * 0.4);
					frame.x[u] += (dx / len) * step;
					frame.z[u] += (dz / len) * step;
				}
			}
			if (frame.dying[u]) {
				frame.attacking[u] = 0;
				const p = this.corpseOf[u];
				const progress = frame.deathProgress[u];
				const deathEase = progress * progress * (3 - 2 * progress);
				frame.x[u] = this.deathX[u];
				frame.z[u] = this.deathZ[u];
				frame.deathFlip[u] = p >= 0 ? this.corpses.flip[p] : frame.flip[u];
				if (p >= 0) {
					frame.x[u] += (this.corpses.x[p] - frame.x[u]) * deathEase;
					frame.z[u] += (this.corpses.z[p] - frame.z[u]) * deathEase;
				}
			}
		}

		this.sampleBurning(this.time, frame, mountNow);
		this.sampleBuffVisuals(this.time, frame, mountNow);
		frame.tick = k;
		frame.fraction = f;
		this.#collectFlying(this.time, k);
		// Целочисленный индекс даёт префикс; текущий тик уточняется дробными моментами.
		frame.stuckCount = (k > 0 ? this.stuck.landedBy[k - 1] : 0);
		while (frame.stuckCount < this.stuck.count && this.stuck.time[frame.stuckCount] <= this.time) frame.stuckCount++;
		frame.corpseCount = this.corpses.visibleBy[Math.max(0, k - 1)];
		while (frame.corpseCount < this.corpses.count && this.corpses.time[frame.corpseCount] <= this.time) frame.corpseCount++;
		return frame;
	}

	/**
	 * Заполняет стрелы, которые летят в момент t: выпущены на тике L <= t и падают на тике D > t.
	 * @param {number} t Время в тиках.
	 * @param {number} k Целый тик, floor(t), ограниченный tickCount.
	 */
	#collectFlying(t, k) {
		const { record, frame, maxFlight, flightScratch } = this;
		const data = record.projectiles;
		frame.projectileCount = 0;
		if (this.tickCount === 0) return;

		// Стрела, выпущенная раньше k - maxFlight, уже упала. Выпуски позже k ещё не летят.
		const lastLaunch = Math.min(k, this.tickCount - 1);
		const first = record.projTickStart[Math.max(0, k - maxFlight - 1)];
		const last = record.projTickStart[lastLaunch + 1];

		let n = 0;
		for (let p = first; p < last; p++) {
			const at = p * PROJECTILE_STRIDE;
			const launch = this.timeline.launch[p];
			const land = this.timeline.land[p];
			if (t < launch || t >= land) continue;

			arrowState(data, at, record.width, (t - launch) / (land - launch), flightScratch, this.sizes);
			frame.projKind[n] = record.projectileKinds?.[p] ?? 0;
			frame.projX[n] = flightScratch[0];
			frame.projY[n] = flightScratch[1];
			frame.projZ[n] = flightScratch[2];
			frame.projDirX[n] = flightScratch[3];
			frame.projDirY[n] = flightScratch[4];
			frame.projDirZ[n] = flightScratch[5];
			n++;
		}
		frame.projectileCount = n;
	}

	/** @param {number} index Индекс keyframe. */
	#loadKeyframe(index) {
		const kf = this.record.keyframes[index];
		this.ws.cell.set(kf.cell);
		this.ws.slot.set(kf.slot);
		this.ws.hp.set(kf.hp);
		this.ws.alive.set(kf.alive);
		this.ws.flip.set(kf.flip);
		this.ws.stance.set(kf.stance);
		this.ws.mounted.set(kf.mounted);
		this.ws.rider.set(kf.rider);
		this.ws.tick = kf.tick;
	}

	/** Применяет события тика k к рабочему состоянию. */
	#applyTick(k) {
		const { record, ws } = this;
		const events = record.events;
		const width = record.width;
		const end = record.tickEventStart[k + 1];
		for (let e = record.tickEventStart[k]; e < end; e++) {
			const at = e * EVENT_STRIDE;
			const type = events[at];
			const u = events[at + 1];
			if (type === EVENT_SPAWN) {
				ws.alive[u] = 1; ws.hp[u] = events[at + 4];
				ws.cell[u] = events[at + 2]; ws.slot[u] = events[at + 3];
			} else if (type === EVENT_MOVE) {
				const to = events[at + 3];
				faceHorizontal(ws.flip, u, events[at + 2], to, width);
				ws.cell[u] = to;
				ws.slot[u] = events[at + 4];
				if (ws.rider[u] >= 0) ws.cell[ws.rider[u]] = to;
			} else if (type === EVENT_ATTACK) {
				faceHorizontal(ws.flip, u, ws.cell[u], ws.cell[events[at + 2]], width);
			} else if ((type === EVENT_SHOOT || type === EVENT_CAST) || (type === EVENT_BREATH && events[at + 2] === 0)) {
				faceHorizontal(ws.flip, u, ws.cell[u], events[at + 3], width);
			} else if (type === EVENT_STANCE) {
				ws.stance[u] = events[at + 2];
			} else if (type === EVENT_MOUNT) {
				ws.mounted[u] = 1;
				ws.stance[events[at + 2]] = 1;
				ws.rider[events[at + 2]] = u;
				ws.cell[u] = events[at + 3];
				ws.slot[u] = FULL_SLOT;
			} else if (type === EVENT_DISMOUNT) {
				ws.mounted[u] = 0;
				ws.stance[events[at + 2]] = 0;
				ws.rider[events[at + 2]] = -1;
				if (events[at + 4] >= 0) {
					ws.cell[u] = events[at + 3];
					ws.slot[u] = events[at + 4];
				}
			} else if (type === EVENT_DAMAGE || type === EVENT_POISON || type === EVENT_BURN) {
				ws.hp[u] = events[at + 3];
			} else if (type === EVENT_DEATH || type === EVENT_DESTROY_OBSTACLE) {
				ws.alive[u] = 0;
				if (type === EVENT_DESTROY_OBSTACLE) ws.hp[u] = 0;
			}
		}
		ws.tick = k + 1;
	}

	/** Приводит рабочее состояние к тику k. */
	#syncTo(k) {
		if (k < this.ws.tick) {
			this.#loadKeyframe(Math.floor(k / KEYFRAME_INTERVAL));
		}
		while (this.ws.tick < k) {
			this.#applyTick(this.ws.tick);
		}
	}
}
