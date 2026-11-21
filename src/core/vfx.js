import { presentationTimeline } from './presentation-time.js';
/**
 * Визуальные эффекты: смерть юнита, дыхание и падение стрелы превращаются в частицы, летящие снаряды
 * оставляют следы и выбросы (см. data/projectiles.js). Попадание, которое юнит пережил, частиц не рождает.
 * Периодический урон частиц не рождает: яд в начале хода и другие доты оставляют только цветовую вспышку.
 *
 * Визуальные эффекты не хранят своё состояние и не являются боевым эффектом на юните.
 * Список ударов строится один раз из BattleRecord, а положение
 * каждой частицы — функция времени от момента удара. Частицы следа рождаются в голове снаряда в
 * момент выпуска и дальше не двигаются, поэтому их положение тоже функция времени. Поэтому перемотка
 * и откат дают тот же кадр, что и прямое проигрывание. Случайные величины берутся из хеша
 * (номер удара или снаряда, номер выпуска, номер частицы), а не из генератора, поэтому порядок
 * запросов на результат не влияет.
 *
 * Чистая логика: без DOM и без three.js.
 */

import {
	EVENT_BREATH,
	EVENT_SPAWN,
	EVENT_DEATH,
	EVENT_DESTROY_OBSTACLE,
	EVENT_DISMOUNT,
	EVENT_MOUNT,
	EVENT_MOVE,
	EVENT_STRIDE,
	PROJECTILE_STRIDE,
} from './battle.js';
import { hashUnit } from './hash.js';
import { arrowState, landingOffset, unitSizes } from './playback.js';
import { FULL_SLOT, slotOffset } from './grid.js';
import { UNIT_TYPE_LIST } from '../data/units.js';
import {
	BREATH_WAVE,
	FIRE_WAVE, IMPACT_FIRE_WAVE,
	GROUND_IMPACT_HEIGHT,
	IMPACT_BREATH_CLOUD,
	IMPACT_BY_BODY,
	IMPACT_EMITTERS,
	IMPACT_GROUND,
	IMPACT_FIRE,
	IMPACT_FIRE_ARROW_GROUND,
	IMPACT_LEAVES,
	VFX_SPEED,
	SHAPE_DROP, SHAPE_SPLAT, SHAPE_SMOKE, SHAPE_WISP,
} from '../data/vfx.js';
import { ARROW_LENGTH } from '../data/projectiles.js';

/**
 * Самое долгое время жизни частицы в тиках проигрывания, уже с учётом VFX_SPEED. По нему ограничивается выборка
 * ударов на кадр, и индекс в tickStart должен быть целым, иначе кадр становится пустым.
 */
export const MAX_LIFE = Math.ceil(
	Math.max(...IMPACT_EMITTERS.flat().map((emitter) => emitter.life),
		BREATH_WAVE.life[1] + (BREATH_WAVE.count - 1) * BREATH_WAVE.interval) / VFX_SPEED,
);

/** Доля жизни, после которой частица начинает уменьшаться и пропадать. */
const FADE_START = 0.6;
const TAU = Math.PI * 2;

/**
 * Все удары боя, отсортированные по тику.
 * @typedef {object} Impacts
 * @property {number} count Сколько ударов.
 * @property {Int32Array} tickStart tickStart[k] — индекс первого удара на тике >= k. Длина tickCount + 2.
 * @property {Int32Array} tick Тик удара.
 * @property {Uint8Array} kind Вид удара, IMPACT_*.
 * @property {Float32Array} x Точка удара по x.
 * @property {Float32Array} y Высота точки удара.
 * @property {Float32Array} z Точка удара по z.
 * @property {Float32Array} sourceX Начало волны дыхания.
 * @property {Float32Array} sourceY
 * @property {Float32Array} sourceZ
 */

/**
 * Собирает вспышки частиц: смерть юнита, дыхание и падения промахнувшихся стрел в землю.
 * Клетка смерти берётся из события DEATH, слот — из событий перемещений, поэтому брызги появляются
 * там, где юнит стоял в момент гибели. Обычный удар частиц не даёт. Периодический урон тоже не даёт.
 * @param {import('./battle.js').BattleRecord} record
 * @returns {Impacts}
 */
export function buildImpacts(record) {
	const { width, tickCount, events, tickEventStart, projectiles, unitTypes } = record;
	const timeline = presentationTimeline(record);
	const slot = Uint8Array.from(record.keyframes[0].slot);
	// Клетка-якорь каждого юнита на текущем тике: нужна, чтобы найти пасть вирма при дыхании.
	const cell = Int32Array.from(record.keyframes[0].cell);
	const sizes = unitSizes(record);

	// Плоский список ударов: тик, вид, x, y, z. Сортируется подсчётом в конце.
	/** @type {number[]} */
	const raw = [];
	const add = (tick, kind, x, y, z, sx = x, sy = y, sz = z) => {
		raw.push(tick, kind, x, y, z, sx, sy, sz);
	};
	const cellX = (c) => (c % width) + 0.5;
	const cellZ = (c) => Math.floor(c / width) + 0.5;

	for (let k = 0; k < tickCount; k++) {
		const end = tickEventStart[k + 1];
		for (let e = tickEventStart[k]; e < end; e++) {
			const at = e * EVENT_STRIDE;
			const type = events[at];
			const u = events[at + 1];
			const time = k + timeline.eventPhase[e];
			if (type === EVENT_SPAWN) {
				const target = events[at + 2], def = UNIT_TYPE_LIST[unitTypes[u]];
				cell[u] = target; slot[u] = events[at + 3];
				add(time, IMPACT_BY_BODY[def.body], cellX(target), def.scale * 0.5, cellZ(target));
			} else if (type === EVENT_MOVE) {
				// Поле c — слот после шага. Младшие биты оставляют его, если туда же записан слот до шага.
				slot[u] = events[at + 4] & 7;
				cell[u] = events[at + 3];
			} else if (type === EVENT_MOUNT) {
				// Всадник в седле стоит в клетке лошади, а не в своём слоте.
				slot[u] = FULL_SLOT;
			} else if (type === EVENT_DISMOUNT) {
				if (events[at + 4] >= 0) slot[u] = events[at + 4];
			} else if (type === EVENT_DEATH) {
				const def = UNIT_TYPE_LIST[unitTypes[u]];
				const c = events[at + 2];
				const offset = slotOffset(c, slot[u], sizes[u]);
				add(time, IMPACT_BY_BODY[def.body], cellX(c) + offset[0], def.scale * 0.5, cellZ(c) + offset[1]);
			} else if (type === EVENT_DESTROY_OBSTACLE) {
				const c = events[at + 2];
				const offset = slotOffset(c, events[at + 3]);
				add(time, IMPACT_LEAVES, cellX(c) + offset[0], 0.8, cellZ(c) + offset[1]);
			} else if (type === EVENT_BREATH) {
				// Дыхание: направленные ветви одной волны из клетки вирма к клеткам конуса.
				const target = events[at + 3];
				const tx = cellX(target);
				const tz = cellZ(target);
				const size = sizes[u];
				const cx = (cell[u] % width) + size / 2;
				const cz = Math.floor(cell[u] / width) + size / 2;
				// Каждая ветвь волны начинается внутри клетки вирма, а не над целью.
				const weapon = UNIT_TYPE_LIST[unitTypes[u]].weapons[events[at + 4]];
				const fire = weapon?.damageType === 'fire';
				const wave = fire ? FIRE_WAVE : BREATH_WAVE;
				add(time, fire ? IMPACT_FIRE_WAVE : IMPACT_BREATH_CLOUD, tx, wave.height, tz,
					cx, wave.height, cz);
			}
		}
	}

	// Промахнувшаяся стрела падает на землю в точке падения (как в кадре полёта) и даёт пыль.
	const arrows = projectiles.length / PROJECTILE_STRIDE;
	const landing = new Float32Array(2);
	for (let p = 0; p < arrows; p++) {
		const at = p * PROJECTILE_STRIDE;
		if (projectiles[at + 6] >= 0 && !([1, 2].includes(record.projectileKinds?.[p]))) continue;
		const target = projectiles[at + 2];
		landingOffset(projectiles, at, landing, sizes);
		add(
			timeline.land[p],
			record.projectileKinds?.[p] === 1 && projectiles[at + 6] < 0 ? IMPACT_FIRE_ARROW_GROUND
				: [1, 2].includes(record.projectileKinds?.[p]) ? IMPACT_FIRE : IMPACT_GROUND,
			cellX(target) + landing[0],
			GROUND_IMPACT_HEIGHT,
			cellZ(target) + landing[1],
		);
		if (record.projectileKinds?.[p] === 2) {
			for (const c of record.projectileAreaCells?.[p] ?? []) {
				add(timeline.land[p], IMPACT_FIRE_WAVE, cellX(c), FIRE_WAVE.height, cellZ(c),
					cellX(target), FIRE_WAVE.height, cellZ(target));
			}
		}
	}

	// Сортировка подсчётом по тику: тиков мало, а ударов может быть много.
	const count = raw.length / 8;
	const tickStart = new Int32Array(tickCount + 2);
	for (let i = 0; i < count; i++) tickStart[Math.floor(raw[i * 8]) + 1]++;
	for (let k = 1; k < tickStart.length; k++) tickStart[k] += tickStart[k - 1];

	const cursor = tickStart.slice();
	const out = {
		count,
		tickStart,
		tick: new Float64Array(count),
		kind: new Uint8Array(count),
		x: new Float32Array(count),
		y: new Float32Array(count),
		z: new Float32Array(count),
		sourceX: new Float32Array(count),
		sourceY: new Float32Array(count),
		sourceZ: new Float32Array(count),
	};
	for (let i = 0; i < count; i++) {
		const tick = raw[i * 8];
		const idx = cursor[Math.floor(tick)]++;
		out.tick[idx] = tick;
		out.kind[idx] = raw[i * 8 + 1];
		out.x[idx] = raw[i * 8 + 2];
		out.y[idx] = raw[i * 8 + 3];
		out.z[idx] = raw[i * 8 + 4];
		out.sourceX[idx] = raw[i * 8 + 5];
		out.sourceY[idx] = raw[i * 8 + 6];
		out.sourceZ[idx] = raw[i * 8 + 7];
	}
	return out;
}

/**
 * Приёмник частиц. Рендер сам решает, как рисовать частицу.
 * @typedef {object} ParticleSink
 * @property {(shape: number, x: number, y: number, z: number, size: number, color: number, spin: number, opacity?: number) => boolean} add
 *   Принимает одну частицу. Возвращает false, если места больше нет, и выборка останавливается.
 */

/**
 * @param {number} a
 * @param {number} b
 * @param {number} t
 * @returns {number}
 */
const lerp = (a, b, t) => a + (b - a) * t;

/**
 * Ключи хеша одного выпуска эмиттера: до 64 частиц по 8 значений. Каждый выпуск получает свой блок.
 */
const EMITTER_KEY_SPAN = 512;

/**
 * Выпускает частицы одного эмиттера из точки (ox, oy, oz), которой age тиков назад.
 * Случайные величины берутся из хеша (a, ключ частицы), поэтому результат повторяется.
 * @param {import('../data/vfx.js').Emitter} em
 * @param {number} a Первый аргумент хеша: номер удара или отрицательный номер снаряда.
 * @param {number} keyBase Смещение ключей, уникальное для эмиттера и выпуска.
 * @param {number} ox
 * @param {number} oy Высота точки выпуска.
 * @param {number} oz
 * @param {number} age Время от выпуска до текущего момента, в тиках.
 * @param {ParticleSink} sink
 * @returns {boolean} false, если приёмник больше не принимает частицы.
 */
function emitEmitter(em, a, keyBase, ox, oy, oz, age, sink) {
	const f = age / em.life;

	for (let n = 0; n < em.count; n++) {
		const key = keyBase + n * 8;
		const angle = hashUnit(a, key) * TAU;
		const speed = lerp(em.speed[0], em.speed[1], hashUnit(a, key + 1));
		const lift = lerp(em.lift[0], em.lift[1], hashUnit(a, key + 2));
		const baseSize = lerp(em.size[0], em.size[1], hashUnit(a, key + 3));
		const spinSeed = hashUnit(a, key + 4) * TAU;
		const spinRate = 4 + hashUnit(a, key + 5) * 8;
		const color = em.colors[Math.floor(hashUnit(a, key + 6) * em.colors.length)];

		// Полёт по параболе. Приземление останавливает частицу на земле: дальше она не двигается.
		// Без гравитации частица просто летит с начальной скоростью lift.
		let t = age;
		let y;
		if (em.gravity > 0) {
			const landAt = (lift + Math.sqrt(lift * lift + 2 * em.gravity * oy)) / em.gravity;
			t = Math.min(age, landAt);
			y = Math.max(0, oy + lift * t - 0.5 * em.gravity * t * t);
		} else {
			y = oy + lift * t;
		}

		let size = em.grow ? baseSize * (0.3 + 0.7 * f) : baseSize;
		if (f > FADE_START) size *= 1 - (f - FADE_START) / (1 - FADE_START);

		const x = ox + Math.cos(angle) * speed * t;
		const z = oz + Math.sin(angle) * speed * t;
		const spin = spinSeed + t * spinRate;
		const landedBlood = em.shape === SHAPE_DROP && y <= 0;
		if (sink.add(landedBlood ? SHAPE_SPLAT : em.shape, x, landedBlood ? 0.018 : y, z,
			size * (landedBlood ? 2.6 : 1), color, spin, 1 - Math.pow(f, 3)) === false) return false;
	}
	return true;
}

/** Направленная волна: последовательные клубы проходят от вирма к цели и растворяются. */
function emitBreath(impacts, i, age, sink, wave = BREATH_WAVE) {
	const sx = impacts.sourceX[i], sy = impacts.sourceY[i], sz = impacts.sourceZ[i];
	const dx = impacts.x[i] - sx, dz = impacts.z[i] - sz;
	const distance = Math.hypot(dx, dz) || 1;
	for (let n = 0; n < wave.count; n++) {
		const t = age - n * wave.interval;
		const life = lerp(wave.life[0], wave.life[1], hashUnit(i, n * 8));
		if (t <= 0 || t >= life) continue;
		const travel = Math.min(1, t / (wave.travel + distance * wave.travelPerCell));
		const spread = (hashUnit(i, n * 8 + 1) - 0.5) * (0.12 + travel * 0.85);
		const drift = Math.max(0, t - 2) * 0.06;
		const x = sx + dx * travel - dz / distance * spread + dx / distance * drift;
		const z = sz + dz * travel + dx / distance * spread + dz / distance * drift;
		// Низкий слой движется вдоль земли без падения сверху и подъёма при рассеивании.
		const y = lerp(sy, impacts.y[i], travel)
			+ (hashUnit(i, n * 8 + 2) - 0.5) * wave.thickness;
		const size = lerp(wave.size[0], wave.size[1], hashUnit(i, n * 8 + 3)) * (0.45 + travel * 1.5 + t * 0.14);
		const fade = Math.min(1, t * 5) * Math.pow(1 - t / life, 1.3);
		const color = wave.colors[n % wave.colors.length];
		if (!sink.add(n % 3 ? SHAPE_SMOKE : SHAPE_WISP, x, y, z, size, color,
			hashUnit(i, n * 8 + 4) * TAU + t * 0.24, fade * wave.opacity)) return false;
	}
	return true;
}

/**
 * Выпускает частицы всех ударов, которые видны в момент time. Удар видим, пока его частицы живы.
 * @param {Impacts} impacts
 * @param {number} time Время в тиках (дробное).
 * @param {ParticleSink} sink
 */
export function emitParticles(impacts, time, sink) {
	if (impacts.count === 0 || time < 0) return;
	const tickCount = impacts.tickStart.length - 2;
	const now = Math.min(Math.floor(time), tickCount);
	const from = impacts.tickStart[Math.max(0, now - MAX_LIFE)];
	const to = impacts.tickStart[now + 1];

	for (let i = from; i < to; i++) {
		const age = (time - impacts.tick[i]) * VFX_SPEED;
		if (age < 0) continue;
		if (impacts.kind[i] === IMPACT_BREATH_CLOUD || impacts.kind[i] === IMPACT_FIRE_WAVE) {
			if (!emitBreath(impacts, i, age, sink, impacts.kind[i] === IMPACT_FIRE_WAVE ? FIRE_WAVE : BREATH_WAVE)) return;
			continue;
		}
		const emitters = IMPACT_EMITTERS[impacts.kind[i]];
		const ox = impacts.x[i];
		const oy = impacts.y[i];
		const oz = impacts.z[i];

		for (let e = 0; e < emitters.length; e++) {
			const em = emitters[e];
			if (age >= em.life) continue;
			if (!emitEmitter(em, i, e * EMITTER_KEY_SPAN, ox, oy, oz, age, sink)) return;
		}
	}
}

/**
 * Летящие снаряды одного вида и визуальные эффекты, которые они оставляют. Строится один раз из BattleRecord.
 * @typedef {object} Flights
 * @property {import('./battle.js').BattleRecord} record
 * @property {import('../data/projectiles.js').TrailEffect} trail Лента следа.
 * @property {import('../data/projectiles.js').FlightEmitter[]} emitters Дискретные частицы.
 * @property {number|null} kind Projectile kind filter; null includes every projectile.
 * @property {number} maxFlight Самый долгий полёт снаряда в тиках.
 * @property {number} maxAge Самое долгое время, после которого снаряд уже не даёт ни ленту, ни частицы.
 * @property {number} maxTrails Самое большое число лент, видимых одновременно.
 */

/**
 * @param {import('./battle.js').BattleRecord} record
 * @param {{trail: import('../data/projectiles.js').TrailEffect, particles: import('../data/projectiles.js').FlightEmitter[]}} effects
 *   Эффекты вида снаряда, см. ARROW_EFFECTS в data/projectiles.js.
 * @returns {Flights}
 */
export function buildFlights(record, effects, kind = null) {
	const data = record.projectiles;
	const count = data.length / PROJECTILE_STRIDE;
	// След и выбросы сжимаются в те же тики, что и брызги удара.
	const trail = { ...effects.trail, history: effects.trail.history / VFX_SPEED };
	const emitters = effects.particles;
	const history = trail.history;

	let maxFlight = 0;
	let horizon = record.tickCount;
	for (let p = 0; p < count; p++) {
		if (kind !== null && (record.projectileKinds?.[p] ?? 0) !== kind) continue;
		const at = p * PROJECTILE_STRIDE;
		maxFlight = Math.max(maxFlight, data[at + 4] - data[at + 3]);
		horizon = Math.max(horizon, data[at + 4]);
	}

	let maxLife = 0;
	for (const em of emitters) maxLife = Math.max(maxLife, em.life / VFX_SPEED);

	// Лента видна на тиках [launch, land + history). Считаем максимум одновременно видимых лент разностным массивом.
	const diff = new Int32Array(horizon + Math.ceil(history) + 2);
	for (let p = 0; p < count; p++) {
		if (kind !== null && (record.projectileKinds?.[p] ?? 0) !== kind) continue;
		const at = p * PROJECTILE_STRIDE;
		diff[data[at + 3]]++;
		diff[Math.ceil(presentationTimeline(record).land[p] + history)]--;
	}
	let active = 0;
	let maxTrails = 0;
	for (let k = 0; k < diff.length; k++) {
		active += diff[k];
		maxTrails = Math.max(maxTrails, active);
	}

	return { record, kind, trail, emitters, maxFlight, maxAge: Math.max(maxLife, history), maxTrails };
}

/**
 * Точки лент для кадра: по (segments + 1) точек на ленту, от хвоста (weight 0) к голове (weight 1).
 * @typedef {object} TrailBuffer
 * @property {number} count Сколько лент в кадре.
 * @property {number} pointsPerTrail Точек на ленту, segments + 1.
 * @property {Float32Array} points Координаты точек, по три числа (x, y, z) на точку.
 * @property {Float32Array} weights Доля от хвоста до головы на каждой точке, 0..1.
 */

/**
 * @param {Flights} flights
 * @returns {TrailBuffer}
 */
export function createTrailBuffer(flights) {
	const pointsPerTrail = flights.trail.segments + 1;
	const capacity = Math.max(1, flights.maxTrails) * pointsPerTrail;
	return {
		count: 0,
		pointsPerTrail,
		points: new Float32Array(capacity * 3),
		weights: new Float32Array(capacity),
	};
}

/** Положение головы снаряда на доле полёта: [x, y, z, dirX, dirY, dirZ], переиспользуется. */
const headScratch = new Float32Array(6);

/**
 * Заполняет буфер лент летящих снарядов для момента time. Лента тянется от головы назад на history тиков.
 * Голова (яркий конец) у хвоста снаряда в текущий момент (или в точке падения), хвост ленты на history тиков раньше,
 * но не раньше запуска.
 * После падения хвост догоняет голову, и лента стягивается к земле. Точки считаются из записи, поэтому
 * перемотка даёт тот же кадр.
 * @param {Flights} flights
 * @param {number} time Время в тиках (дробное).
 * @param {TrailBuffer} buffer Заполняется на месте.
 */
export function fillTrails(flights, time, buffer) {
	const { record, trail, maxFlight, maxAge, maxTrails } = flights;
	const { projectiles, projTickStart, tickCount, width } = record;
	buffer.count = 0;
	if (tickCount === 0 || time < 0) return;

	const segments = trail.segments;
	const perTrail = buffer.pointsPerTrail;
	const now = Math.min(Math.floor(time), tickCount - 1);
	const from = projTickStart[Math.max(0, Math.floor(time - maxAge - maxFlight - 1))];
	const to = projTickStart[now + 1];

	for (let p = from; p < to; p++) {
		if (flights.kind !== null && (record.projectileKinds?.[p] ?? 0) !== flights.kind) continue;
		const at = p * PROJECTILE_STRIDE;
		const launch = presentationTimeline(record).launch[p];
		const land = presentationTimeline(record).land[p];
		const head = Math.min(time, land);
		const tail = Math.max(launch, time - trail.history);
		if (head <= tail) continue;
		// Диапазон по расчёту ограничен maxTrails, но на всякий случай не выходим за буфер.
		if (buffer.count >= maxTrails) return;

		const duration = land - launch;
		const base = buffer.count * perTrail;
		for (let i = 0; i < perTrail; i++) {
			const s = tail + ((head - tail) * i) / segments;
			arrowState(projectiles, at, width, (s - launch) / duration, headScratch);
			// arrowState даёт наконечник. Лента идёт от хвоста: отступаем назад вдоль направления полёта.
			const dirLength = Math.hypot(headScratch[3], headScratch[4], headScratch[5]);
			// Round fireballs connect at their center; only arrows have a shaft-length offset.
			const back = flights.kind !== 2 && dirLength > 0 ? ARROW_LENGTH / dirLength : 0;
			const k = base + i;
			buffer.points[k * 3] = headScratch[0] - headScratch[3] * back;
			buffer.points[k * 3 + 1] = headScratch[1] - headScratch[4] * back;
			buffer.points[k * 3 + 2] = headScratch[2] - headScratch[5] * back;
			buffer.weights[k] = i / segments;
		}
		buffer.count++;
	}
}

/**
 * Выпускает дискретные частицы летящих снарядов, которые видны в момент time.
 * Каждый эмиттер выпускает частицу каждые interval тиков, пока снаряд летит. Частица рождается в голове
 * снаряда в момент выпуска и живёт life тиков, даже если снаряд уже упал.
 * @param {Flights} flights
 * @param {number} time Время в тиках (дробное).
 * @param {ParticleSink} sink
 */
export function emitFlightParticles(flights, time, sink) {
	const { record, emitters, maxFlight, maxAge } = flights;
	const { projectiles, projTickStart, tickCount, width } = record;
	if (emitters.length === 0 || tickCount === 0 || time < 0) return;

	// Снаряды, выпущенные позже time, ещё не летят. Снаряд, который упал раньше time - maxAge, без живых частиц.
	const now = Math.min(Math.floor(time), tickCount - 1);
	const from = projTickStart[Math.max(0, Math.floor(time - maxAge - maxFlight - 1))];
	const to = projTickStart[now + 1];

	for (let p = from; p < to; p++) {
		if (flights.kind !== null && (record.projectileKinds?.[p] ?? 0) !== flights.kind) continue;
		const at = p * PROJECTILE_STRIDE;
		const launch = presentationTimeline(record).launch[p];
		const land = presentationTimeline(record).land[p];
		if (land <= time - maxAge) continue;
		const duration = land - launch;

		for (let e = 0; e < emitters.length; e++) {
			const em = emitters[e];
			// Первый выпуск, который может ещё жить. Более ранние выпуски уже погасли, пропускаем их.
			const lifeTicks = em.life / VFX_SPEED;
			const first = Math.max(0, Math.floor((time - lifeTicks - launch) / em.interval));
			for (let j = first; ; j++) {
				const s = launch + j * em.interval;
				// Выпуск только в полёте: от запуска до падения и не позже текущего времени.
				if (s > time || s >= land) break;
				const age = (time - s) * VFX_SPEED;
				if (age >= em.life) continue;

				arrowState(projectiles, at, width, (s - launch) / duration, headScratch);
				// Отрицательный ключ отделяет хеш снарядов от хеша ударов, у которых номер неотрицательный.
				const a = -1 - p;
				const keyBase = (j * emitters.length + e) * EMITTER_KEY_SPAN;
				if (!emitEmitter(em, a, keyBase, headScratch[0], headScratch[1], headScratch[2], age, sink)) return;
			}
		}
	}
}
