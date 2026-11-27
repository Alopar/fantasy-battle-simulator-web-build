import { bindPointers, pairMotion, pointerPoint } from './pointers.js';
import { stageScale } from '../stage.js';

const PAN_KEYS = new Set(['KeyA', 'ArrowLeft', 'KeyD', 'ArrowRight', 'KeyW', 'ArrowUp', 'KeyS', 'ArrowDown']);

/** Maps battlefield input to camera commands. The scene owns projection and limits. */
export function bindBattleCamera(canvas, { pan, rotate, zoom, keyboardPan, select }) {
	let hover = null;
	let touchTap = false;
	let navigating = false;
	const pressed = new Set();
	const bindings = new AbortController();
	const { signal } = bindings;

	const input = bindPointers(canvas, {
		start(pointer, event, active) {
			if (pointer.type === 'touch') {
				if (active.size >= 2 || [...active.values()].some(contact => contact.type !== 'touch')) return false;
				hover = null;
				touchTap = active.size === 0;
				navigating = !touchTap;
				return true;
			}
			if (active.size || ![0, 1, 2].includes(pointer.button)) return false;
			navigating = pointer.button !== 0;
			if (navigating) event.preventDefault();
			return true;
		},
		move(pointer, active) {
			const scale = stageScale();
			const dx = (pointer.point.x - pointer.previous.x) / scale;
			const dy = (pointer.point.y - pointer.previous.y) / scale;
			if (pointer.type === 'touch') {
				if (active.size === 2) {
					const pair = pairMotion(pointer, active);
					zoom(1 / pair.scale);
					rotate(pair.dx / scale, pair.dy / scale);
				} else if (!touchTap || pointer.moved) {
					navigating = true;
					pan(dx, dy);
				}
				return;
			}
			hover = pointer.point;
			if (pointer.button === 1) rotate(dx, dy);
			if (pointer.button === 2) pan(dx, dy);
		},
		end(pointer, active) {
			const tap = pointer.button === 0 && !pointer.moved && (pointer.type !== 'touch' || touchTap);
			if (active.size === 0) {
				navigating = false;
				touchTap = false;
			}
			if (tap) select(pointer.point);
		},
		cancel(_pointer, active) {
			touchTap = false;
			navigating = active.size > 0;
			hover = null;
		},
		hover(event, active) {
			if (!active.size && event.pointerType !== 'touch') hover = pointerPoint(event);
		},
		leave() { hover = null; },
	}, { slop: event => event.pointerType === 'touch' ? 8 : 5 });

	canvas.addEventListener('wheel', event => {
		event.preventDefault();
		if (!input.size) zoom(Math.exp(event.deltaY * 0.001));
	}, { signal, passive: false });
	window.addEventListener('keydown', event => {
		if (PAN_KEYS.has(event.code)) pressed.add(event.code);
	}, { signal });
	window.addEventListener('keyup', event => pressed.delete(event.code), { signal });
	window.addEventListener('blur', () => pressed.clear(), { signal });

	return {
		get hover() { return navigating ? null : hover; },
		update(dt) {
			const right = Number(pressed.has('KeyD') || pressed.has('ArrowRight'))
				- Number(pressed.has('KeyA') || pressed.has('ArrowLeft'));
			const forward = Number(pressed.has('KeyW') || pressed.has('ArrowUp'))
				- Number(pressed.has('KeyS') || pressed.has('ArrowDown'));
			if (right || forward) keyboardPan(right, forward, dt);
		},
		dispose() { bindings.abort(); input.dispose(); },
	};
}
