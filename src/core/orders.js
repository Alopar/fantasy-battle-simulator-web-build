/** Shared saved orders and target categories. Breath is not a primary ranged attack. */
export const SQUAD_ORDERS = ['attack', 'hold-3', 'hold-5', 'hold-10', 'breakthrough-front', 'breakthrough-center', 'breakthrough-rear', 'stand-shoot', 'advance-shoot', 'stand-cast', 'advance-cast'];
export const SPELL_PRIORITIES = ['standard', 'defensive', 'offensive', 'summoning'];
export const isCaster = def => !!def.spells?.length;
export const supportsOrder = (order, def) => SQUAD_ORDERS.includes(order) && (!['stand-shoot','advance-shoot'].includes(order) || isShooter(def)) && (!['stand-cast','advance-cast'].includes(order) || isCaster(def));
export const TARGET_PRIORITIES = ['nearest', 'infantry', 'cavalry', 'ranged', 'large'];
export const isShooter = def => !!def.ranged?.length;
export const squadOrder = (s, def) => s.order ?? (s.wait > 0 ? `hold-${s.wait}` : isShooter(def) ? 'advance-shoot' : 'attack');
export const targetCategory = def => def.footprint >= 2 ? 'large' : def.mount || def.rider ? 'cavalry' : isShooter(def) ? 'ranged' : 'infantry';
