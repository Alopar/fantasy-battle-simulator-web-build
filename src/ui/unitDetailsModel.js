import { presentationTimeline } from '../core/presentation-time.js';
import { isEffectActive } from '../data/effects.js';
import { UNIT_TYPE_LIST, footprintOf } from '../data/units.js';

/** Stable record order; mounted riders use the mount's ground footprint, as hover bars do. */
export function unitsInCell(record, frame, mounts, cell) {
	if (!cell) return [];
	const units = [];
	for (let u = 0; u < record.unitTypes.length; u++) {
		const type = UNIT_TYPE_LIST[record.unitTypes[u]];
		if (!frame.alive[u] || type.neutral) continue;
		const shown = frame.mounted[u] ? mounts[u] : u;
		if (shown < 0) continue;
		const size = footprintOf(UNIT_TYPE_LIST[record.unitTypes[shown]]);
		const x = frame.groundX[shown], z = frame.groundZ[shown];
		const inside = size === 1 ? Math.floor(x) === cell.x && Math.floor(z) === cell.y
			: x - size / 2 < cell.x + 1 && x + size / 2 > cell.x && z - size / 2 < cell.y + 1 && z + size / 2 > cell.y;
		if (inside) units.push(u);
	}
	return units;
}

/** Lazy per-unit/effect index. Reading a selected unit is O(effects * log(changes)). */
export function createEffectHistory(record) {
	let index = null;
	return (unit, tick) => {
		if (!index) {
			index = new Map();
			const changes = record.effectChanges ?? [];
			const times = presentationTimeline(record).effectTime;
			for (let at = 0; at < changes.length; at += 4) {
				const [time, u, effect, value] = changes.subarray(at, at + 4);
				if (!index.has(u)) index.set(u, new Map());
				const effects = index.get(u);
				if (!effects.has(effect)) effects.set(effect, []);
				effects.get(effect).push({ time: times[at / 4] ?? time, value });
			}
			for (const effects of index.values()) for (const history of effects.values()) history.sort((a,b) => a.time - b.time);
		}
		const active = [];
		for (const [effect, history] of index.get(unit) ?? []) {
			let lo = 0, hi = history.length;
			while (lo < hi) {
				const mid = (lo + hi) >>> 1;
				if (history[mid].time <= tick) lo = mid + 1;
				else hi = mid;
			}
			const value = lo ? history[lo - 1].value : 0;
			if (isEffectActive(value)) active.push({ effect, value });
		}
		return active;
	};
}
