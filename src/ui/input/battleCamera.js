import { bindPointers, pairMotion, pointerPoint } from './pointers.js';
import { stageScale } from '../stage.js';
import { createBattleJoysticks } from './battleJoysticks.js';

const PAN_KEYS = new Set(['KeyA', 'ArrowLeft', 'KeyD', 'ArrowRight', 'KeyW', 'ArrowUp', 'KeyS', 'ArrowDown']);
const STICK_LOOK_SPEED = 360; // Stage pixels per second at full deflection.

/** Maps battlefield input to camera commands. The scene owns projection and limits. */
export function bindBattleCamera(canvas, { pan, rotate, zoom, keyboardPan, select }) {
	let hover = null;
	let touchTap = false;
	let navigating = false;
	const fieldTouches = new Map();
	const sticks = createBattleJoysticks(canvas);
	const pressed = new Set();
	const bindings = new AbortController();
	const { signal } = bindings;

	const input = bindPointers(canvas, {
		start(pointer, event, active) {
			if (pointer.type === 'touch') {
				if ([...active.values()].some(contact => contact.type !== 'touch')) return false;
				hover = null;
				const region = sticks.press(pointer);
				if (region !== 'field') return region === 'stick';
				if (fieldTouches.size === 2) return false;
				touchTap = fieldTouches.size === 0;
				fieldTouches.set(pointer.id, pointer);
				return true;
			}
			if (active.size || ![0, 1, 2].includes(pointer.button)) return false;
			navigating = pointer.button !== 0;
			if (navigating) event.preventDefault();
			return true;
		},
		move(pointer) {
			if (pointer.type === 'touch') {
				if (!sticks.move(pointer) && fieldTouches.size === 2) zoom(1 / pairMotion(pointer, fieldTouches).scale);
				return;
			}
			const scale = stageScale();
			const dx = (pointer.point.x - pointer.previous.x) / scale;
			const dy = (pointer.point.y - pointer.previous.y) / scale;
			hover = pointer.point;
			if (pointer.button === 1) rotate(dx, dy);
			if (pointer.button === 2) pan(dx, dy);
		},
		end(pointer) {
			if (pointer.type === 'touch') {
				if (sticks.release(pointer)) return;
				fieldTouches.delete(pointer.id);
				if (touchTap && !pointer.moved) select(pointer.point);
				touchTap = false;
				return;
			}
			navigating = false;
			if (pointer.button === 0 && !pointer.moved) select(pointer.point);
		},
		cancel(pointer) {
			if (pointer.type === 'touch') {
				if (sticks.release(pointer)) return;
				fieldTouches.delete(pointer.id);
				touchTap = false;
			}
			navigating = false;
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
			const look = sticks.look;
			if (look.x || look.y) rotate(look.x * STICK_LOOK_SPEED * dt, look.y * STICK_LOOK_SPEED * dt);
			const movement = sticks.movement;
			const right = Number(pressed.has('KeyD') || pressed.has('ArrowRight'))
				- Number(pressed.has('KeyA') || pressed.has('ArrowLeft')) + movement.x;
			const forward = Number(pressed.has('KeyW') || pressed.has('ArrowUp'))
				- Number(pressed.has('KeyS') || pressed.has('ArrowDown')) - movement.y;
			if (right || forward) keyboardPan(right, forward, dt);
		},
		dispose() { bindings.abort(); input.dispose(); sticks.dispose(); },
	};
}
