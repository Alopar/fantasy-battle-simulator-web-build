import { Vector3 } from '../vendor/three.module.js';
import { BATTLE_AUDIO } from '../data/audio.js';

const listener = new Vector3();
const point = new Vector3();
const right = new Vector3();

/** Soft inverse falloff in battlefield cells, independent of screen position. */
export function battleDistanceGain(distance) {
	const { referenceDistance, rolloff } = BATTLE_AUDIO.spatial;
	return referenceDistance / (referenceDistance + rolloff * Math.max(0, distance - referenceDistance));
}

/** Reuse output in hot paths. Camera world transform must already be current. */
export function battleSpatial(x, z, camera, output = {}, y = 0.4) {
	camera.getWorldPosition(listener);
	point.set(x, y, z);
	output.distance = point.distanceTo(listener);
	output.gain = battleDistanceGain(output.distance);
	// Horizontal listener-relative direction, valid in front, behind and outside the frustum.
	right.setFromMatrixColumn(camera.matrixWorld, 0);
	right.y = 0;
	right.normalize();
	const dx = x - listener.x, dz = z - listener.z;
	const horizontalDistance = Math.hypot(dx, dz);
	output.pan = horizontalDistance > 0.001 ? 0.8 * (dx * right.x + dz * right.z) / horizontalDistance : 0;
	return output;
}
