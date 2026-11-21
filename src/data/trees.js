/**
 * Деревья поля: параметры случайной расстановки перед боем. Чистые данные, без логики.
 *
 * Деревья — объекты из config/objects.json. В бою они дописываются в конец списка типов и стоят нейтральной стороной.
 * Какие клетки получат дерево, решает core/trees.js по seed боя и плотности из пресета.
 */

/** Current woodland species; legacy pine remains loadable but is not placed on maps. */
export const TREE_SMALL_TYPES = Object.freeze(['birch', 'beech', 'hornbeam']);
export const TREE_OLD_TYPES = Object.freeze(TREE_SMALL_TYPES.map(id => `${id}_old`));
/** Old woodland trees occupy a whole cell; giant oaks keep their separate budget. */
export const TREE_OLD_SHARE = 0.25;
/** Id большого дерева: полностью занимает квадрат 2×2 клетки. */
export const TREE_LARGE_TYPE = 'oak';
/** Shared frame order for landscape billboards and their shadows. */
export const LANDSCAPE_TREE_TYPES = Object.freeze([...TREE_SMALL_TYPES, TREE_LARGE_TYPE]);
export const TREE_LARGE_FOOTPRINT = 2;
/** A seeded draw chooses 1..3 large trees for the entire battlefield. */
export const TREE_LARGE_MAX = 3;

/** Предел объёма деревьев поля, в процентах. Планировщик может поставить меньше. */
export const TREE_DENSITY_DEFAULT = 0.5;
/** Наибольшая плотность в процентах. */
export const TREE_DENSITY_MAX = 100;
