const ACTIVATION_TOP = 0.625;
const DEAD_ZONE = 0.12;
const CENTER = Object.freeze({ x: 0, y: 0 });

/** Floating touch controls. Only the battlefield canvas receives their pointer events. */
export function createBattleJoysticks(canvas) {
	const layer = canvas.ownerDocument.createElement('div');
	layer.className = 'battle-joysticks';
	layer.setAttribute('aria-hidden', 'true');
	layer.innerHTML = `
		<div class="battle-joystick" data-side="left" hidden><span></span></div>
		<div class="battle-joystick" data-side="right" hidden><span></span></div>`;
	canvas.after(layer);

	const [left, right] = [...layer.children].map(element => ({
		element, thumb: element.firstElementChild, contact: null, value: CENTER,
	}));
	const held = new Map();

	function press(pointer) {
		const rect = canvas.getBoundingClientRect();
		const x = pointer.origin.x - rect.left;
		const y = pointer.origin.y - rect.top;
		if (x < 0 || x >= rect.width || y < rect.height * ACTIVATION_TOP || y >= rect.height) return 'field';
		const stick = x < rect.width / 2 ? left : right;
		if (stick.contact) return 'busy';

		const scale = rect.width / canvas.clientWidth;
		const radius = Math.max(28, Math.min(50, rect.height * 0.1));
		stick.contact = { radius, scale };
		held.set(pointer.id, stick);
		stick.element.style.left = `${x / scale}px`;
		stick.element.style.top = `${y / scale}px`;
		stick.element.style.setProperty('--stick-size', `${2 * radius / scale}px`);
		stick.element.hidden = false;
		return 'stick';
	}

	function move(pointer) {
		const stick = held.get(pointer.id);
		if (!stick) return false;
		const { radius, scale } = stick.contact;
		const x = (pointer.point.x - pointer.origin.x) / radius;
		const y = (pointer.point.y - pointer.origin.y) / radius;
		const length = Math.hypot(x, y);
		const strength = (Math.min(1, length) - DEAD_ZONE) / (1 - DEAD_ZONE);
		if (strength <= 0) stick.value = CENTER;
		else stick.value = { x: x / length * strength, y: y / length * strength };
		const thumbTravel = radius * 0.64 / scale / Math.max(1, length);
		stick.thumb.style.transform = `translate(${x * thumbTravel}px, ${y * thumbTravel}px)`;
		return true;
	}

	function release(pointer) {
		const stick = held.get(pointer.id);
		if (!stick) return false;
		held.delete(pointer.id);
		stick.contact = null;
		stick.value = CENTER;
		stick.thumb.style.removeProperty('transform');
		stick.element.hidden = true;
		return true;
	}

	return {
		press, move, release,
		get movement() { return left.value; },
		get look() { return right.value; },
		dispose() { layer.remove(); },
	};
}
