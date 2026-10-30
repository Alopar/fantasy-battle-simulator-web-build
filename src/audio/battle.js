/** Камера выбирает выразительные удары; остальные формируют приглушённый общий план. */
import { Vector3 } from '../vendor/three.module.js';
import { hashUnit } from '../core/hash.js';
import { BATTLE_AUDIO, BATTLE_IMPACTS } from '../data/audio.js';
import { createEffectsRack } from './index.js';
import { buildBattleSounds, createSoundBudget } from './battle-events.js';

/** @param {import('../core/battle.js').BattleRecord} record */
export function createBattleAudio(record) {
	const ticks = buildBattleSounds(record);
	const rack = createEffectsRack(BATTLE_IMPACTS, BATTLE_AUDIO);
	const budget = createSoundBudget();
	const point = new Vector3();
	const edge = new Vector3();
	let previousTime = null;
	let previousRevision = 0;
	let previousTick = -1;
	let wasHidden = document.hidden;
	let lastVariant = -1;
	let disposed = false;

	const reset = (time, revision) => {
		rack.stop();
		budget.reset();
		previousTime = time;
		previousTick = Math.floor(time);
		previousRevision = revision;
	};

	return {
		/**
		 * Called after camera.update(). position is measured in screen space, so rotation and zoom
		 * affect focus without placing the audio listener high above the battlefield.
		 * @param {import('../core/playback.js').BattlePlayer} player
		 * @param {import('../vendor/three.module.js').PerspectiveCamera} camera
		 * @param {number} now Real time in seconds.
		 */
		update(player, camera, now) {
			if (disposed) return;
			const time = player.time;
			const revision = player.audioRevision;
			const hidden = document.hidden;
			const discontinuity = revision !== previousRevision ||
				(previousTime !== null && (time < previousTime || time - previousTime > 1));
			// На естественном конце боя последний удар может спокойно дозвучать.
			if (discontinuity || hidden || wasHidden || (!player.playing && !player.finished)) {
				reset(time, revision);
				wasHidden = hidden;
				return;
			}
			previousTime = time;
			budget.advance(now);
			const tick = Math.floor(time);
			const first = previousTick + 1;
			previousTick = tick;
			// Even if decoding is still pending, consume the time range: no delayed burst later.
			if (!rack.prepare()) return;
			const candidates = [];
			for (let k = first; k <= tick && k < ticks.length; k++) {
				for (const group of ticks[k]) {
					point.set(group.x, 0.4, group.z).project(camera);
					if (point.z < -1 || point.z > 1) continue;
					const radius = Math.hypot(point.x, point.y);
					if (radius > 3) continue;
					edge.set(group.x + 1, 0.4, group.z).project(camera);
					const cellSize = Math.hypot(edge.x - point.x, edge.y - point.y);
					const zoom = Math.max(0, Math.min(1, (cellSize - 0.012) / 0.06));
					const center = Math.exp(-radius * radius * 1.8);
					const focus = zoom * center;
					const visible = Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1;
					const random = hashUnit(group.id, record.seed);
					const layer = visible && random < focus ? 'focus' : 'ambient';
					candidates.push({ ...group, layer, focus, pan: point.x,
						priority: (layer === 'focus' ? 2 : 0) + center + Math.min(0.2, Math.log1p(group.count) * 0.035),
						volume: layer === 'focus' ? 0.65 + 0.35 * focus : 0.65 / (1 + radius * 0.4) });
				}
			}
			candidates.sort((a, b) => b.priority - a.priority);
			for (const candidate of candidates) {
				const { layer, zone, id, volume, pan } = candidate;
				if (!budget.allows(layer, zone)) continue;
				let variant = Math.floor(hashUnit(id, record.seed + 17) * BATTLE_IMPACTS.length);
				if (variant === lastVariant) variant = (variant + 1) % BATTLE_IMPACTS.length;
				const variation = hashUnit(id, record.seed + 31);
				if (rack.play(layer, variant, {
					volume: volume * (0.88 + variation * 0.12),
					pan: pan * (layer === 'focus' ? 0.7 : 0.35),
					rate: 0.94 + variation * 0.12,
					delay: hashUnit(id, record.seed + 53) * BATTLE_AUDIO.maxDelay,
				})) {
					budget.consume(layer, zone);
					lastVariant = variant;
				}
			}
		},
		getStats: rack.getStats,
		dispose() { disposed = true; rack.dispose(); },
	};
}
