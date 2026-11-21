/** Rasterize an atlas frame once at its displayed size instead of resampling 512px frames for every cell. */
import { UNIT_TYPE_LIST } from '../data/units.js';
import { drawUnitIcon, FRAME_WIDTH, FRAME_HEIGHT } from './sprites.js';

export function createDeploymentIcons() {
	const cache = new Map();
	return {
		get(index, span, flip, dpr = 1, recruited = false) {
			const mounted = recruited && UNIT_TYPE_LIST[index]?.rider;
			if (mounted) index = UNIT_TYPE_LIST.findIndex(unit => unit.id === 'horse');
			const key = `${index}:${span}:${flip}:${dpr}:${mounted}`;
			if (cache.has(key)) return cache.get(key);
			const height = span / Math.max(1, FRAME_WIDTH / FRAME_HEIGHT);
			const width = height * FRAME_WIDTH / FRAME_HEIGHT;
			const canvas = document.createElement('canvas');
			canvas.width = Math.ceil(width * dpr);
			canvas.height = Math.ceil(height * dpr);
			const ctx = canvas.getContext('2d');
			ctx.scale(dpr, dpr);
			drawUnitIcon(ctx, index, 0, 0, width, height, flip, mounted);
			// One zoom level at a time; avoid retaining every size used in a long editing session.
			if (cache.size >= 128) cache.clear();
			const icon = { canvas, width, height };
			cache.set(key, icon);
			return icon;
		},
		clear() { cache.clear(); },
	};
}
