/** Fixed afternoon sun, right and behind the home camera; never follows camera rotation. */
export const SUN_DIRECTION = Object.freeze({ x: 0.76, y: 0.65, z: 0.24 });

/** Soft terrain-only occlusion, evaluated once against the rendered height mesh. */
export function terrainSunVisibility(heightAt, x, z) {
 const y = heightAt(x, z);
 let obstruction = 0;
 for (const distance of [1, 2, 3.5, 5.5, 8, 12, 18, 27, 40, 60]) {
  const ground = heightAt(x + SUN_DIRECTION.x * distance, z + SUN_DIRECTION.z * distance);
  const ray = y + SUN_DIRECTION.y * distance;
  obstruction = Math.max(obstruction, Math.min(1, (ground - ray - 0.06) / (0.3 + distance * 0.025)));
 }
 return 1 - obstruction;
}
