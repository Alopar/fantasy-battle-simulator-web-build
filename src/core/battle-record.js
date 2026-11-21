/** Pure replay wire constants, shared by simulation, playback and analysis workers. */
export const EVENT_MOVE = 1;
export const EVENT_ATTACK = 2;
/** Удар: unit — цель (всадник или лошадь), a — урон, b — остаток здоровья, c — клетка цели в момент удара. */
export const EVENT_DAMAGE = 3;
/** Смерть: unit — погибший, a — клетка, в которой он умер. */
export const EVENT_DEATH = 4;
/** Выстрел лучника: unit — стрелок, a — индекс снаряда в projectiles, b — клетка, в которую он целился. */
export const EVENT_SHOOT = 5;
/** Смена комплекта спрайтов: unit — юнит, a — 1, если показывается второй комплект (ближний бой или всадник), 0 — основной. */
export const EVENT_STANCE = 6;
/**
 * Всадник садится на лошадь: unit — всадник, a — лошадь, b — клетка лошади. Всадник выходит из сетки и не рисуется,
 * лошадь показывает комплект со всадником.
 */
export const EVENT_MOUNT = 7;
/**
 * Всадник слезает с лошади: unit — всадник, a — лошадь, b — клетка, c — слот, в который всадник встал
 * (-1, если всадник погиб в седле и вставать некуда). Лошадь без всадника показывает основной комплект.
 */
export const EVENT_DISMOUNT = 8;
/** Яд сработал в начале хода: unit — отравленный, a — урон, b — остаток здоровья, c — клетка. Периодический урон: без частиц, вспышка зелёная. */
export const EVENT_POISON = 9;
/** Дыхание: unit — дыхнувший, a — 0 у основной клетки (пасть и поворот) и 1 у боковой (только облако), b — клетка, c — 0. Урон идёт отдельными DAMAGE. */
export const EVENT_BREATH = 10;
/**
 * Броня поглотила весь урон: unit — цель, a — исходный урон, b — здоровье без изменений, c — клетка.
 * Здоровье не меняется, брызг нет. Белая вспышка слабее яда и удара.
 */
export const EVENT_ARMOR = 11;
/** Снос малого дерева: unit — дерево, a — клетка, b — слот, c — снесший юнит. Без трупа и задержки. */
export const EVENT_DESTROY_OBSTACLE = 12;
/** Damage avoided: unit — target, a — raw damage, b — unchanged hp, c — cell. */
export const EVENT_AVOID = 13;
/** Resistance absorbed the damage; same payload as EVENT_AVOID. */
export const EVENT_RESIST = 14;
/** Cast: unit — caster, a — index in spellIds, b — target cell, c — projectile count. */
export const EVENT_CAST = 15;
/** Periodic fire damage; payload matches EVENT_DAMAGE. */
export const EVENT_BURN = 16;
/** Spawn: unit — new unit, a — cell, b — slot, c — starting hp. */
export const EVENT_SPAWN = 17;
/** Battlefield storm pulse: unit — source (-1 for an edict), a — battlefield-effect index. */
export const EVENT_STORM = 18;

/** Каждое событие — 5 целых: тип, юнит, аргумент a, аргумент b, аргумент c. */
export const EVENT_STRIDE = 5;

/**
 * Каждый снаряд — 8 целых: стрелок, клетка выстрела, клетка падения (уже с учётом разброса), тик выстрела,
 * тик падения, точка падения (слот 0..2 в клетке падения), юнит-жертва (-1, если промах),
 * воткнулась ли промахнувшаяся стрела в землю (1) или пропала (0).
 */
export const PROJECTILE_STRIDE = 8;
