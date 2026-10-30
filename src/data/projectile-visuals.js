/** Visual definitions only; trajectory and combat rules remain in projectiles.js. */
export const PROJECTILE_VISUALS = {
	arrow: {
		sprite: 'assets/projectiles/arrow.png',
		// UV rectangle excludes transparent padding; tip at upper edge, tail at lower.
		spriteUv: [0.41015625, 0.00911458333333337, 0.5908203125, 0.9921875],
		width: 0.065,
		// Minimum full sprite width; the shaft occupies about a quarter of it.
		minPixels: 3,
		shadowRadius: 0.05625,
		shadowOpacity: 0.48,
	},
};
