import * as THREE from '../vendor/three.module.js';
import { UNIT_TYPE_LIST, footprintOf } from '../data/units.js';
import { SPRITE_WORLD_HEIGHT } from '../data/sprite-spec.js';

const HOVER_DELAY_MS = 250;
const FADE_IN_MS = 120;
const FADE_OUT_MS = 100;
// Верх PNG содержит прозрачный запас: шкала располагается ближе к голове.
const HEAD_HEIGHT = 0.72;

/**
 * Шкалы клетки под курсором. Элементы сохраняют привязку к юниту до конца
 * фейда, затем возвращаются в пул. Время интерфейса не зависит от паузы боя.
 * @param {HTMLElement} container
 * @param {Uint8Array} unitTypes
 */
export function createHealthBars(container, unitTypes) {
	const layer = document.createElement('div');
	layer.className = 'battle-health-bars';
	layer.setAttribute('aria-hidden', 'true');
	container.appendChild(layer);
	const bars = new Map();
	const pool = [];
	const point = new THREE.Vector3();
	const types = Array.from(unitTypes, (type) => UNIT_TYPE_LIST[type]);
	let hoverKey = null;
	let hoverSince = 0;
	let lastTime = null;

	/**
	 * @param {import('../core/playback.js').Frame} frame
	 * @param {Int32Array} hp Здоровье на текущем тике проигрывания.
	 * @param {Int32Array} mounts Индекс лошади каждого всадника или -1.
	 * @param {import('./scene.js').SceneView} view
	 * @param {number} [now] Время интерфейса в миллисекундах.
	 */
	function update(frame, hp, mounts, view, now = performance.now()) {
		const dt = lastTime === null ? 0 : Math.max(0, now - lastTime);
		lastTime = now;
		const cell = view.hoveredCell;
		const key = cell ? `${cell.x}:${cell.y}` : null;
		if (key !== hoverKey) {
			hoverKey = key;
			hoverSince = now;
		}
		const ready = cell && now - hoverSince >= HOVER_DELAY_MS;
		if (!ready && bars.size === 0) return;
		const placed = [];
		for (let u = 0; u < types.length; u++) {
			let entry = bars.get(u);
			if (!ready && !entry) continue;
			const type = types[u];
			const shown = frame.mounted[u] ? mounts[u] : u;
			const alive = frame.alive[u] && !type.neutral && shown >= 0;
			let target = false;
			let left = entry?.left ?? 0, top = entry?.top ?? 0;
			if (alive) {
				const size = footprintOf(types[shown]);
				const x = frame.groundX[shown], z = frame.groundZ[shown];
				const inside = ready && (size === 1
					? Math.floor(x) === cell.x && Math.floor(z) === cell.y
					: x - size / 2 < cell.x + 1 && x + size / 2 > cell.x
						&& z - size / 2 < cell.y + 1 && z + size / 2 > cell.y);
				if (!inside && !entry) continue;
				point.set(x, 0, z).applyMatrix4(view.camera.matrixWorldInverse);
				const inFront = point.z < -view.camera.near;
				point.y += SPRITE_WORLD_HEIGHT * types[shown].scale * HEAD_HEIGHT;
				point.applyMatrix4(view.camera.projectionMatrix);
				const onScreen = inFront && Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1 && Math.abs(point.z) <= 1;
				target = inside && onScreen;
				if (onScreen) {
					left = (point.x + 1) * container.clientWidth / 2;
					top = (1 - point.y) * container.clientHeight / 2 - 12;
					while (placed.some((p) => Math.abs(p.left - left) < 56 && Math.abs(p.top - top) < 13)) top -= 13;
					placed.push({ left, top });
				}
			}
			if (!entry && target) {
				const bar = pool.pop() ?? document.createElement('div');
				bar.className = 'battle-health-bar';
				if (!bar.firstElementChild) bar.innerHTML = '<span class="battle-health-fill"></span>';
				bar.dataset.unit = String(u);
				bar.hidden = false;
				layer.appendChild(bar);
				entry = { bar, alpha: 0, born: now, left, top };
				bars.set(u, entry);
			}
			if (!entry) continue;
			const elapsed = entry.born === now ? 0 : dt;
			entry.alpha = Math.max(0, Math.min(1, entry.alpha + (target ? elapsed / FADE_IN_MS : -elapsed / FADE_OUT_MS)));
			if (!target && entry.alpha === 0) {
				entry.bar.hidden = true;
				pool.push(entry.bar);
				bars.delete(u);
				continue;
			}
			entry.left = left;
			entry.top = top;
			const { bar, alpha } = entry;
			const health = Math.max(0, Math.min(hp[u], type.hp));
			bar.style.left = `${left}px`;
			bar.style.top = `${top}px`;
			bar.style.opacity = String(alpha);
			bar.style.transform = `translate(-50%, -100%) translateY(${(1 - alpha) * 3}px)`;
			bar.firstElementChild.style.width = `${health / type.hp * 100}%`;
		}
	}

	return { update, dispose() { layer.remove(); bars.clear(); pool.length = 0; } };
}
