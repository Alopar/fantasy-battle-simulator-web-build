import { bindPointers, pairMotion, pointerPoint } from './pointers.js';

/** Owns the gesture rules for the army editor's canvas. */
export function bindDeploymentField(canvas, actions) {
	let mode = null;
	const listeners = new AbortController();
	const { signal } = listeners;

	function moveView(pointer, active) {
		const { point, previous } = pointer;
		if (active.size === 2) {
			const { center, dx, dy, scale } = pairMotion(pointer, active);
			actions.transform(center, dx, dy, scale);
		} else {
			actions.transform(point, point.x - previous.x, point.y - previous.y, 1);
		}
	}

	function reset() {
		if (mode === 'squad') actions.cancelDrag();
		mode = null;
		actions.hover(null);
	}

	const input = bindPointers(canvas, {
		start(pointer, event, active) {
			const touch = pointer.type === 'touch';
			if (pointer.button !== 0 && pointer.button !== 1) return false;
			if (active.size) {
				if (!touch || active.size !== 1 || [...active.values()][0].type !== 'touch') return false;
				reset();
				mode = 'pan';
				return true;
			}
			canvas.focus({ preventScroll: true });
			if (pointer.button === 1) {
				event.preventDefault();
				mode = 'pan';
			} else if (actions.startDrag(pointer.point)) {
				mode = 'squad';
			} else if (touch) {
				mode = 'tap';
			} else {
				actions.activate(pointer.point);
				return false;
			}
			return true;
		},
		move(pointer, active) {
			if (mode === 'squad' && pointer.moved) actions.previewDrag(pointer.point);
			if (mode === 'tap' && pointer.moved) mode = 'pan';
			if (mode === 'pan') moveView(pointer, active);
		},
		end(pointer, active) {
			if (active.size) return;
			if (mode === 'squad') {
				if (pointer.moved) actions.drop(pointer.point);
				else actions.cancelDrag();
			}
			if (mode === 'tap' && !pointer.moved) actions.activate(pointer.point);
			mode = null;
			actions.hover(pointer.type === 'touch' ? null : pointer.point);
		},
		cancel(_pointer, active) {
			reset();
			if (active.size) mode = 'pan';
		},
		hover(event, active) {
			if (!active.size && event.pointerType !== 'touch') actions.hover(pointerPoint(event));
		},
		leave() {
			if (!input.size) actions.hover(null);
		},
	}, { slop: event => event.pointerType === 'touch' ? 8 : 0 });

	canvas.addEventListener('wheel', event => {
		event.preventDefault();
		if (!input.size) actions.transform(pointerPoint(event), 0, 0, event.deltaY > 0 ? .85 : 1.18);
	}, { passive: false, signal });

	return {
		cancel: input.cancel,
		get active() { return input.size > 0; },
		dispose() { listeners.abort(); input.dispose(); },
	};
}
