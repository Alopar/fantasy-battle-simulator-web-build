/** Optional rotation for every projectile visual: radians per playback tick, about its own axis.
 * Round sprites rotate about their center facing the camera; arrows roll about their shaft.
 * Omitted rotation means no spin. Absolute playback time keeps pause/seek deterministic.
 */
export function projectileRotation(visual, time) {
	return (visual.rotation?.phase ?? 0) + time * (visual.rotation?.speed ?? 0);
}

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
	fire_arrow: {
		sprite: 'assets/projectiles/fire-arrow.png',
		// Same tip/tail anchors as the ordinary arrow; wider crop retains flames.
		spriteUv: [0.34, 0.00911458333333337, 0.66, 0.9921875],
		width: 0.115,
		minPixels: 4,
		shadowRadius: 0.05625,
		shadowOpacity: 0.48,
	},
	fireball: {
		sprite: 'assets/projectiles/fireball.png',
		diameter: 0.21,
		glowDiameter: 0.32,
		rotation: { speed: 0.55 }, // One revolution in about 5.7 seconds at 1x.
	},
};
