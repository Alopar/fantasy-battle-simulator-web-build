/** Начальные параметры звука боя. Лимиты считаются в реальном времени, независимо от скорости боя. */
export const BATTLE_AUDIO = Object.freeze({
	zoneSize: 2,
	zoneCooldown: 0.1,
	maxDelay: 0.06,
	focus: Object.freeze({ voices: 6, perSecond: 14, burst: 6, gain: 0.48 }),
	ambient: Object.freeze({ voices: 3, perSecond: 6, burst: 3, gain: 0.18 }),
});

export const BATTLE_IMPACTS = Object.freeze(Array.from({ length: 5 }, (_, i) =>
	new URL(`../../assets/audio/sfx/impactPlate_heavy_${String(i).padStart(3, '0')}.ogg`, import.meta.url).href,
));
