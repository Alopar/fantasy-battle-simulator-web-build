/** Legacy A/B budgets; spatial falloff is shared. The runtime engine uses AUDIO_ENGINE below. */
export const BATTLE_AUDIO = Object.freeze({
	zoneSize: 2,
	spatial: Object.freeze({ referenceDistance: 8, rolloff: 0.75, smoothing: 0.08 }),
	tracks: Object.freeze({
		magic: Object.freeze({ voices: 16, perSecond: 32, burst: 16, gain: 0.36, zoneCooldown: 0.1, batch: 16, perKind: 16 }),
		global: Object.freeze({ voices: 16, perSecond: 32, burst: 16, gain: 0.28, zoneCooldown: 0.3, batch: 16, perKind: 16 }),
		special: Object.freeze({ voices: 16, perSecond: 32, burst: 16, gain: 0.36, zoneCooldown: 0.12, batch: 16, perKind: 16 }),
		melee: Object.freeze({ voices: 16, perSecond: 32, burst: 16, gain: 0.34, zoneCooldown: 0.08, batch: 16, perKind: 16 }),
		deaths: Object.freeze({ voices: 16, perSecond: 32, burst: 16, gain: 0.38, zoneCooldown: 0.2, batch: 16, perKind: 16 }),
		ranged: Object.freeze({ voices: 16, perSecond: 32, burst: 16, gain: 0.36, zoneCooldown: 0.08, batch: 16, perKind: 16 }),
	}),
});
export const battleSoundTrack = kind => kind === 'fire_storm' ? 'global' : kind.startsWith('magic_') ? 'magic' : kind === 'breath' ? 'special' : kind.startsWith('death_') ? 'deaths'
	: ['bow', 'arrow_landing'].includes(kind) ? 'ranged' : 'melee';
export const BATTLE_SOUND_SETS = Object.freeze({
 impact_metal: { count: 5, gain: 0.3, duration: 1, folder: 'melee', prefix: 'metal' },
 impact_wood: { count: 5, gain: 0.3, duration: 1, folder: 'melee', prefix: 'wood' },
 impact_body: { count: 5, gain: 0.35, duration: 1, folder: 'melee', prefix: 'body' },
 impact_heavy: { count: 5, gain: 0.4, duration: 1, folder: 'melee', prefix: 'heavy' },
	arrow_landing: { count: 1, gain: 0.65, duration: 0.5, file: 'arrow_flyby_000.ogg' },
	magic_arrows: { count: 3, gain: 0.65, duration: 0.8 },
	magic_arrow_hit: { count: 3, gain: 0.55, duration: 0.7 },
	magic_ignite: { count: 3, gain: 0.6, duration: 0.8 },
	magic_fireball: { count: 3, gain: 0.7, duration: 1 },
	magic_explosion: { count: 3, gain: 0.7, duration: 1.2 },
	magic_buff: { count: 3, gain: 0.6, duration: 1 },
	magic_summon: { count: 3, gain: 0.7, duration: 1.4 },
	fire_storm: { count: 3, gain: 0.65, duration: 1.5 },
	breath: { count: 4, gain: 0.7, duration: 1.4 },
	bow: { count: 4, gain: 0.8, duration: 0.5 },
	swing: { count: 5, gain: 0.65, duration: 0.5 },
	bite: { count: 3, gain: 0.7, duration: 0.5 },
	claw: { count: 3, gain: 0.65, duration: 0.5 },
	death_human: { count: 3, gain: 0.65, duration: 0.8 },
	death_bone: { count: 3, gain: 0.7, duration: 0.8 },
	death_zombie: { count: 3, gain: 0.65, duration: 0.8 },
	death_wyrm: { count: 3, gain: 0.75, duration: 1.4 },
});
export const BATTLE_SOUND_KINDS = Object.freeze(Object.keys(BATTLE_SOUND_SETS));
export const BATTLE_SOUNDS = Object.freeze(BATTLE_SOUND_KINDS.flatMap(kind =>
	Array.from({ length: BATTLE_SOUND_SETS[kind].count }, (_, i) =>
		new URL(`../../assets/audio/sfx/${BATTLE_SOUND_SETS[kind].folder ?? 'actions'}/${BATTLE_SOUND_SETS[kind].file ?? `${BATTLE_SOUND_SETS[kind].prefix ?? kind}_${String(i).padStart(3, '0')}.ogg`}`, import.meta.url).href)));
export const battleSoundOffset = kind => BATTLE_SOUND_KINDS.slice(0, BATTLE_SOUND_KINDS.indexOf(kind))
	.reduce((sum, key) => sum + BATTLE_SOUND_SETS[key].count, 0);
/** Runtime budgets are independent of army size and replay speed. Legacy tracks remain for the A/B lab. */
export const AUDIO_ENGINE = Object.freeze({
  localVoices: 16, accentVoices: 8, bedVoices: 8,
  localPerSecond: 28, accentPerSecond: 12, lookahead: 0.1,
  blockSeconds: 1, overlap: 0.1, aheadSeconds: 2,
  maxCacheBytes: 32 * 1024 * 1024, maxQueuedRenders: 2,
  maxElementsPerBlock: 48, maxEmitters: 4,
  windowTicks: 24, maxWindows: 3, maxGridCells: 1024,
  bedEnter: 10, bedExit: 6, bedGain: 0.2,
  localGain: 0.45, accentGain: 0.52,
});
export const MOVEMENT_SOUNDS = Object.freeze(Object.fromEntries(
  ['step', 'hoof', 'heavy_step'].map(kind => [kind, {
    count: 4, gain: kind === 'heavy_step' ? 0.48 : 0.32, duration: 0.32,
    urls: Array.from({length: 4}, (_, i) => new URL(`../../assets/audio/sfx/movement/${kind}_${i}.ogg`, import.meta.url).href),
  }])
));
export const ENGINE_SOUND_SETS = Object.freeze({
  ...Object.fromEntries(Object.entries(BATTLE_SOUND_SETS).map(([kind, set]) => [kind, {
    ...set, urls: BATTLE_SOUNDS.slice(battleSoundOffset(kind), battleSoundOffset(kind) + set.count),
  }])), ...MOVEMENT_SOUNDS,
});
export const BED_SOUND_SETS = Object.freeze(Object.fromEntries(Object.entries(ENGINE_SOUND_SETS).map(([kind, set]) => [kind, {
  ...set, urls: Array.from({length: set.count}, (_, i) => new URL(`../../assets/audio/sfx/beds/${kind}_${i}.ogg`, import.meta.url).href),
}])));
