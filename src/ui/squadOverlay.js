import * as THREE from '../vendor/three.module.js';
import { getLocale, unitName } from '../i18n/index.js';
import { EFFECT_LIST, SYSTEM_POISON, SYSTEM_BURNING, SYSTEM_DAMAGE_MODIFIER } from '../data/effects.js';
import { UNIT_TYPE_LIST } from '../data/units.js';
import { createEffectHistory, unitsInCell } from './unitDetailsModel.js';

export function createSquadOverlay(container, record, player, view) {
	const definitions = record.squads ?? [];
	if (!definitions.length) return { update() {}, toggle() { return false; }, dispose() {} };

	const layer = document.createElement('div');
	layer.className = 'squad-overlay';
	const canvas = document.createElement('canvas');
	canvas.hidden = true;
	layer.append(canvas);
	container.append(layer);

	let visible = true;
	let selected = -1;
	let frame = null;
	let context = null;
	let locale = null;
	let width = container.clientWidth;
	let height = container.clientHeight;
	const observer = new ResizeObserver(() => {
		width = container.clientWidth;
		height = container.clientHeight;
	});
	observer.observe(container);
	const point = new THREE.Vector3();
	const effectsAt = createEffectHistory(record);
	const squadOf = u => record.unitSquads?.[player.riderNow[u] >= 0 ? player.riderNow[u] : u] ?? -1;
	const badges = definitions.map((squad, index) => {
		const button = document.createElement('button');
		button.type = 'button';
		button.className = `squad-badge side-${squad.side}`;
		button.tabIndex = -1;
		button.hidden = true;
		button.setAttribute('aria-pressed', 'false');
		button.addEventListener('mousedown', event => event.preventDefault());
		button.addEventListener('click', () => { selectSquad(index); button.blur(); });
		layer.append(button);
		return { button, count: -1, x: NaN, y: NaN };
	});

	function selectSquad(index) {
		if (index === selected) return;
		const previous = badges[selected]?.button;
		if (previous) {
			previous.setAttribute('aria-pressed', 'false');
			previous.classList.remove('selected');
		}
		selected = index;
		const current = badges[selected]?.button;
		if (current) {
			current.setAttribute('aria-pressed', 'true');
			current.classList.add('selected');
		} else canvas.hidden = true;
	}

	// Match the inspector's footprint and mounted-rider hit testing on every occupied cell.
	const select = event => {
		if (!frame) return;
		const unit = unitsInCell(record, frame, player.mountNow, event.detail)[0];
		selectSquad(unit === undefined ? -1 : squadOf(unit));
	};
	container.addEventListener('battle-cell-select', select);

	function project(x, z, y) {
		point.set(x, y, z).applyMatrix4(view.camera.matrixWorldInverse);
		if (!(point.z < -view.camera.near)) return false;
		point.applyMatrix4(view.camera.projectionMatrix);
		if (!(Math.abs(point.z) <= 1 && Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1)) return false;
		point.x = (point.x + 1) * width / 2;
		point.y = (1 - point.y) * height / 2;
		return true;
	}

	function drawSelection(bounds) {
		let drewHighlight = false;
		for (let u = 0; u < record.unitTypes.length; u++) {
			if (!frame.alive[u] || frame.mounted[u] || squadOf(u) !== selected) continue;
			if (!project(frame.groundX[u], frame.groundZ[u], 0.1)) continue;
			if (!drewHighlight) {
				const dpr = window.devicePixelRatio || 1;
				const bitmapWidth = Math.max(1, Math.round(bounds.width * dpr));
				const bitmapHeight = Math.max(1, Math.round(bounds.height * dpr));
				if (canvas.width !== bitmapWidth) canvas.width = bitmapWidth;
				if (canvas.height !== bitmapHeight) canvas.height = bitmapHeight;
				context ??= canvas.getContext('2d');
				context.setTransform(bitmapWidth / width, 0, 0, bitmapHeight / height, 0, 0);
				context.clearRect(0, 0, width, height);
				drewHighlight = true;
			}
			// The visible mount carries its rider's health and effects.
			const owner = player.riderNow[u] >= 0 ? player.riderNow[u] : u;
			const effects = effectsAt(owner, player.time);
			const status = effects.find(({ effect }) => {
				const system = EFFECT_LIST[effect]?.system;
				return system === SYSTEM_POISON || system === SYSTEM_BURNING;
			});
			const system = status ? EFFECT_LIST[status.effect].system : null;
			const color = system === SYSTEM_POISON ? [120, 240, 45] : system === SYSTEM_BURNING ? [255, 145, 30] : [225, 35, 48];
			const buff = effects.some(({ effect }) => EFFECT_LIST[effect]?.system === SYSTEM_DAMAGE_MODIFIER);
			const health = Math.max(0, Math.min(1, frame.hp[owner] / UNIT_TYPE_LIST[record.unitTypes[owner]].hp));
			const radius = 2.5 * 1.15;
			// Four discrete health states; status colors keep the same brightness steps.
			const shade = health <= 0.25 ? [0, 0, 0]
				: health >= 1 ? color
					: system ? color.map(channel => channel * (health <= 0.5 ? 0.5 : 0.75))
						: health <= 0.5 ? [55, 8, 19] : [100, 16, 35];
			context.beginPath();
			context.arc(point.x, point.y, radius, 0, Math.PI * 2);
			context.fillStyle = `rgb(${shade.map(channel => Math.round(channel)).join(',')})`;
			context.fill();
			if (buff) {
				context.beginPath();
				context.arc(point.x, point.y, radius + 0.4, 0, Math.PI * 2);
				context.strokeStyle = '#2979ff';
				context.lineWidth = 1.25;
				context.stroke();
			}
		}
		const hideCanvas = !drewHighlight;
		if (canvas.hidden !== hideCanvas) canvas.hidden = hideCanvas;
	}

	function update(next) {
		frame = next;
		if (!visible) return;
		// Read the on-screen size before changing any labels, and only for unit highlights.
		const bounds = badges[selected] && width && height ? container.getBoundingClientRect() : null;
		const currentLocale = getLocale();
		for (let i = 0; i < definitions.length; i++) {
			const squad = definitions[i];
			const badge = badges[i];
			let count = 0, x = 0, z = 0;
			for (const u of squad.members) {
				if (!frame.alive[u] || frame.dying[u]) continue;
				const shown = frame.mounted[u] ? player.mountNow[u] : u;
				if (shown < 0) continue;
				count++;
				x += frame.groundX[shown];
				z += frame.groundZ[shown];
			}
			const hidden = !count || !project(x / count, z / count, 1);
			if (badge.button.hidden !== hidden) badge.button.hidden = hidden;
			if (badge.count !== count || currentLocale !== locale) {
				if (badge.count !== count) badge.button.textContent = String(count);
				badge.button.setAttribute('aria-label', `${unitName(squad.type)}: ${count}`);
				badge.count = count;
			}
			if (hidden) continue;
			const screenX = Math.round(point.x * 2) / 2;
			const screenY = Math.round(point.y * 2) / 2;
			if (screenX === badge.x && screenY === badge.y) continue;
			badge.button.style.transform = `translate(${screenX}px,${screenY}px)`;
			badge.x = screenX;
			badge.y = screenY;
		}
		locale = currentLocale;
		if (bounds?.width && bounds.height) drawSelection(bounds);
		else if (!canvas.hidden) canvas.hidden = true;
	}

	return {
		update,
		toggle() { visible = !visible; layer.hidden = !visible; return visible; },
		dispose() {
			observer.disconnect();
			container.removeEventListener('battle-cell-select', select);
			layer.remove();
		},
	};
}
