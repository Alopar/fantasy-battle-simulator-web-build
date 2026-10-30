/** A bounded, low-resolution starfield. Sleeps while the start screen is covered. */
export function createStarfield(canvas) {
	const ctx = canvas.getContext('2d');
	if (!ctx) return { dispose() {} };
	const reduced = matchMedia('(prefers-reduced-motion: reduce)');
	let width = 1, height = 1, frame = 0, last = 0, elapsed = 0;
	let visible = true, disposed = false;
	let seed = 7319;
	const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
	const stars = Array.from({ length: 180 }, () => ({ x: random(), y: random(), radius: .35 + random() * 1.2, phase: random() * Math.PI * 2, speed: .3 + random() * .65 }));
	const shapes = [
		[[.08,.31],[.13,.22],[.20,.27],[.24,.39],[.18,.48],[.13,.40],[.08,.31]],
		[[.70,.23],[.78,.18],[.85,.28],[.82,.40],[.90,.49]],
		[[.63,.75],[.70,.68],[.78,.74],[.84,.65]],
	];
	function point(x, y, radius, alpha) {
		ctx.fillStyle = `rgba(205,220,242,${alpha})`;
		ctx.beginPath(); ctx.arc(x * width, y * height, radius, 0, Math.PI * 2); ctx.fill();
	}
	function draw(time) {
		ctx.clearRect(0, 0, width, height);
		for (const star of stars) {
			const glow = .22 + .65 * ((Math.sin(time * star.speed + star.phase) + 1) / 2) ** 3;
			point(star.x, star.y, star.radius, glow);
			if (star.radius > 1.35) {
				ctx.fillStyle = `rgba(170,202,242,${glow * .045})`;
				ctx.beginPath(); ctx.arc(star.x * width, star.y * height, 6, 0, Math.PI * 2); ctx.fill();
			}
		}
		shapes.forEach((points, index) => {
			const phase = ((time + index * 10) % 34) / 34;
			const glow = reduced.matches ? .3 : Math.max(0, Math.sin(phase * Math.PI * 2)) ** 2;
			if (glow < .005) return;
			ctx.strokeStyle = `rgba(161,191,227,${glow * .22})`; ctx.lineWidth = .7;
			ctx.beginPath();
			points.forEach(([x,y], i) => i ? ctx.lineTo(x * width,y * height) : ctx.moveTo(x * width,y * height));
			ctx.stroke();
			for (const [x,y] of points) point(x,y,1.9,glow * .9);
		});
	}
	function tick(now) {
		frame = 0;
		if (disposed || !visible || document.hidden || reduced.matches) return;
		if (now - last >= 1000 / 30) {
			elapsed += Math.min((now - last) / 1000, .1); last = now; draw(elapsed);
		}
		frame = requestAnimationFrame(tick);
	}
	function resume() {
		cancelAnimationFrame(frame); frame = 0; last = performance.now();
		if (reduced.matches) draw(0);
		else if (visible && !document.hidden && !disposed) frame = requestAnimationFrame(tick);
	}
	const resize = new ResizeObserver(() => {
		// Use the actual displayed size, including stage scaling; cap pixel work.
		const rect = canvas.getBoundingClientRect();
		width = canvas.width = Math.max(1, Math.min(1920, Math.round(rect.width)));
		height = canvas.height = Math.max(1, Math.min(1080, Math.round(rect.height)));
		draw(elapsed);
	});
	resize.observe(canvas);
	const intersection = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; resume(); });
	intersection.observe(canvas);
	const layer = canvas.closest('.screen-layer');
	const covered = new MutationObserver(() => { visible = !layer.classList.contains('is-covered'); resume(); });
	if (layer) covered.observe(layer, { attributes: true, attributeFilter: ['class'] });
	document.addEventListener('visibilitychange', resume);
	reduced.addEventListener('change', resume);
	resume();
	return { dispose() {
		disposed = true; cancelAnimationFrame(frame); resize.disconnect(); intersection.disconnect(); covered.disconnect();
		document.removeEventListener('visibilitychange', resume); reduced.removeEventListener('change', resume);
	} };
}
