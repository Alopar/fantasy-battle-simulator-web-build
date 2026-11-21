import { presentationTimeline } from './presentation-time.js';
import { EFFECT_LIST, SYSTEM_BURNING, isEffectActive } from '../data/effects.js';

/** Indexed status history: seeking never depends on the previous rendered frame. */
export function createBurningTimeline(record) {
	const histories = new Map();
	const times = presentationTimeline(record).effectTime;
	const burning = new Set(EFFECT_LIST.filter(effect => effect.system === SYSTEM_BURNING).map(effect => effect.index));
	const changes = record.effectChanges ?? [];
	for (let at = 0; at < changes.length; at += 4) {
		const [tick, unit, effect, value] = changes.subarray(at, at + 4);
		if (!burning.has(effect)) continue;
		const key = `${unit}:${effect}`;
		if (!histories.has(key)) histories.set(key, { unit, changes: [] });
		histories.get(key).changes.push({ tick: times[at / 4] ?? tick, value });
	}
	for (const history of histories.values()) history.changes.sort((a, b) => a.tick - b.tick);
	return (time, frame, mounts) => {
		frame.burning.fill(0);
		for (const { unit, changes } of histories.values()) {
			let lo = 0, hi = changes.length;
			while (lo < hi) {
				const mid = (lo + hi) >>> 1;
				if (changes[mid].tick <= time) lo = mid + 1; else hi = mid;
			}
			if (!lo || !isEffectActive(changes[lo - 1].value) || !frame.alive[unit]) continue;
			const shown = frame.mounted[unit] ? mounts[unit] : unit;
			if (shown >= 0 && frame.alive[shown]) frame.burning[shown] = 1;
		}
	};
}
