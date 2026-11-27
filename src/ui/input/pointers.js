/** Viewport coordinates in CSS pixels, independent of the game's stage scale. */
export function pointerPoint(event) {
	return { x: event.clientX, y: event.clientY };
}

/**
 * Track contacts and own their native pointer capture.
 * start(pointer, event, active) accepts a contact by returning true.
 * move sees the full active map. end and cancel see the remaining contacts.
 */
export function bindPointers(surface, handlers, { slop = () => 6 } = {}) {
	const active = new Map();
	const listeners = new AbortController();
	const { signal } = listeners;

	function move(pointer, event) {
		pointer.previous = pointer.point;
		pointer.point = pointerPoint(event);
		pointer.moved ||= Math.hypot(
			pointer.point.x - pointer.origin.x,
			pointer.point.y - pointer.origin.y,
		) > pointer.slop;
	}

	function finish(pointer, cancelled) {
		active.delete(pointer.id);
		if (pointer.owner.hasPointerCapture(pointer.id)) pointer.owner.releasePointerCapture(pointer.id);
		if (cancelled) handlers.cancel?.(pointer, active);
		else handlers.end?.(pointer, active);
	}

	function cancel() {
		for (const pointer of active.values()) finish(pointer, true);
	}

	surface.addEventListener('pointerdown', event => {
		const point = pointerPoint(event);
		const pointer = {
			id: event.pointerId,
			type: event.pointerType,
			button: event.button,
			origin: point,
			previous: point,
			point,
			slop: slop(event),
			moved: false,
			owner: null,
			capture(owner) {
				owner.setPointerCapture(pointer.id);
				pointer.owner = owner;
			},
		};
		if (active.has(pointer.id) || !handlers.start(pointer, event, active)) return;
		active.set(pointer.id, pointer);
		// Preserve the native click target until a controller explicitly takes over the drag.
		pointer.capture(event.target);
	}, { signal });

	surface.addEventListener('pointermove', event => {
		const pointer = active.get(event.pointerId);
		if (!pointer) {
			handlers.hover?.(event, active);
			return;
		}
		move(pointer, event);
		handlers.move?.(pointer, active);
	}, { signal });

	surface.addEventListener('pointerup', event => {
		const pointer = active.get(event.pointerId);
		if (!pointer) return;
		move(pointer, event);
		finish(pointer, event.button !== pointer.button);
	}, { signal });

	surface.addEventListener('pointercancel', event => {
		const pointer = active.get(event.pointerId);
		if (pointer) finish(pointer, true);
	}, { signal });

	surface.addEventListener('lostpointercapture', event => {
		const pointer = active.get(event.pointerId);
		// Capture transfer bubbles a loss event from the previous owner.
		if (pointer?.owner === event.target) finish(pointer, true);
	}, { signal });

	surface.addEventListener('pointerleave', () => handlers.leave?.(), { signal });
	window.addEventListener('blur', () => { cancel(); handlers.leave?.(); }, { signal });
	return { cancel, get size() { return active.size; }, dispose() { listeners.abort(); cancel(); } };
}

/** Change in the center and spacing of two contacts when one moves. */
export function pairMotion(pointer, active) {
	const other = [...active.values()].find(contact => contact !== pointer).point;
	const { point, previous } = pointer;
	const oldSpan = Math.hypot(previous.x - other.x, previous.y - other.y);
	const span = Math.hypot(point.x - other.x, point.y - other.y);
	return {
		center: { x: (point.x + other.x) / 2, y: (point.y + other.y) / 2 },
		dx: (point.x - previous.x) / 2,
		dy: (point.y - previous.y) / 2,
		scale: oldSpan >= 1 && span >= 1 ? span / oldSpan : 1,
	};
}
