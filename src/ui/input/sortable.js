import { bindPointers } from './pointers.js';

function makeGhost(item, className) {
	const ghost = item.cloneNode(true);
	ghost.classList.add(className);
	ghost.removeAttribute('role');
	ghost.setAttribute('aria-hidden', 'true');
	ghost.inert = true;
	for (const el of [ghost, ...ghost.querySelectorAll('[id], [data-k-id]')]) {
		el.removeAttribute('id');
		el.removeAttribute('data-k-id');
	}
	const canvases = item.querySelectorAll('canvas');
	ghost.querySelectorAll('canvas').forEach((canvas, index) => {
		const source = canvases[index];
		canvas.width = source.width;
		canvas.height = source.height;
		canvas.getContext('2d').drawImage(source, 0, 0);
	});
	return ghost;
}

/** Sorts a vertical list and optionally passes a drop to a target outside the list. */
export function bindSortable({ list, layer, itemSelector, itemFromTarget, ghostClass, sortingClass, onReorder, onDrop }) {
	let drag = null;
	const items = () => [...list.children].filter(item => item.matches(itemSelector));
	const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
	const bindings = new AbortController();

	function clear() {
		const previous = drag;
		drag = null;
		if (!previous?.ghost) return;
		cancelAnimationFrame(previous.frame);
		previous.ghost.remove();
		previous.item.classList.remove('dragging');
		layer.classList.remove(sortingClass);
		for (const animation of previous.animations.values()) animation.cancel();
		if (previous.index !== previous.from) list.insertBefore(previous.item, previous.nextSibling);
	}

	function place(point, scroll) {
		const layerRect = layer.getBoundingClientRect();
		const scale = layerRect.width / layer.offsetWidth;
		drag.ghost.style.transform = `translate(${(point.x - layerRect.left - drag.offsetX) / scale}px, ${(point.y - layerRect.top - drag.offsetY) / scale}px) rotate(1deg)`;
		const rect = list.getBoundingClientRect();
		const inColumn = point.x >= rect.left && point.x <= rect.right;
		if (scroll && inColumn) {
			const edge = Math.min(48, rect.height / 3);
			if (point.y < rect.top + edge) list.scrollTop -= Math.min(14, (rect.top + edge - point.y) / scale / 4);
			else if (point.y > rect.bottom - edge) list.scrollTop += Math.min(14, (point.y - rect.bottom + edge) / scale / 4);
		}
		if (!inColumn) return false;

		const center = point.y - drag.offsetY + drag.item.offsetHeight * scale / 2;
		// A drop at the midpoint crosses it in the direction of travel, including subpixel rounding.
		const midpointTolerance = point.y < drag.pointer.origin.y ? 1 : -1;
		const listY = rect.top + list.clientTop * scale;
		const others = items().filter(item => item !== drag.item);
		const before = others.find(item => {
			const midpoint = listY + (item.offsetTop - list.scrollTop + item.offsetHeight / 2) * scale;
			return center <= midpoint + midpointTolerance;
		});
		const index = before ? others.indexOf(before) : others.length;
		if (index !== drag.index) {
			const positions = reducedMotion.matches ? [] : others.map(item => [item, item.getBoundingClientRect().top]);
			list.insertBefore(drag.item, before ?? others.at(-1)?.nextSibling ?? null);
			drag.index = index;
			for (const [item, previousTop] of positions) {
				drag.animations.get(item)?.cancel();
				const delta = (previousTop - item.getBoundingClientRect().top) / scale;
				if (Math.abs(delta) > 1) drag.animations.set(item, item.animate([{ transform: `translateY(${delta}px)` }, { transform: 'none' }], {
					duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)',
				}));
			}
		}
		return point.y >= rect.top && point.y <= rect.bottom;
	}

	function frame() {
		place(drag.pointer.point, true);
		drag.frame = requestAnimationFrame(frame);
	}

	const input = bindPointers(list, {
		start(pointer, event, active) {
			if (pointer.button !== 0 || active.size) return false;
			const item = itemFromTarget(event.target);
			if (!item || item.parentElement !== list) return false;
			const from = items().indexOf(item);
			drag = { item, pointer, from, index: from, nextSibling: item.nextElementSibling, animations: new Map() };
			return true;
		},
		move(pointer) {
			if (!pointer.moved || drag.ghost) return;
			// The list remains connected while its items move, and receives the post-drag click.
			pointer.capture(list);
			const rect = drag.item.getBoundingClientRect();
			const scale = layer.getBoundingClientRect().width / layer.offsetWidth;
			drag.offsetX = pointer.origin.x - rect.left;
			drag.offsetY = pointer.origin.y - rect.top;
			drag.ghost = makeGhost(drag.item, ghostClass);
			drag.ghost.style.width = `${rect.width / scale}px`;
			drag.ghost.style.height = `${rect.height / scale}px`;
			layer.append(drag.ghost);
			drag.item.classList.add('dragging');
			layer.classList.add(sortingClass);
			place(pointer.point, false);
			drag.frame = requestAnimationFrame(frame);
		},
		end(pointer) {
			const sorting = !!drag.ghost;
			const inList = sorting && place(pointer.point, false);
			const { item, from, index } = drag;
			clear();
			if (!sorting) return;
			const { x, y } = pointer.point;
			if (onDrop?.(item, list.ownerDocument.elementFromPoint(x, y))) return;
			if (inList && from !== index) onReorder(item, from, index);
		},
		cancel: clear,
	});
	// Moving a focused row can blur it. Escape still belongs to the active drag.
	window.addEventListener('keydown', event => {
		if (event.key !== 'Escape' || !drag?.ghost) return;
		event.preventDefault();
		event.stopPropagation();
		input.cancel();
	}, { capture: true, signal: bindings.signal });

	return { cancel: input.cancel, dispose() { bindings.abort(); input.dispose(); } };
}
