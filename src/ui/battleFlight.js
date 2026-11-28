import { MathUtils, Vector3 } from '../vendor/three.module.js';

const LOOK_SPEED = 1.08;
const PITCH_LIMIT = MathUtils.degToRad(89);
const GROUND_CLEARANCE = 1;

/** A free camera pose initialized from the view already on screen. */
export function createBattleFlight(camera, field, groundHeight) {
	const position = camera.position.clone();
	const direction = camera.getWorldDirection(new Vector3());
	let yaw = Math.atan2(direction.x, -direction.z);
	let pitch = Math.asin(MathUtils.clamp(direction.y, -1, 1));
	const lookTarget = new Vector3();
	const maxSpeed = Math.max(14, Math.hypot(field.width, field.height) * 0.65);

	function move(right, forward) {
		const height = position.y - groundHeight(position.x, position.z);
		const speed = Math.min(maxSpeed, 12 + Math.max(0, height) * 0.95);
		const horizontal = Math.cos(pitch) * forward;
		position.x += (Math.cos(yaw) * right + Math.sin(yaw) * horizontal) * speed;
		position.y += Math.sin(pitch) * forward * speed;
		position.z += (Math.sin(yaw) * right - Math.cos(yaw) * horizontal) * speed;
	}

	return {
		step(movement, look, dt) {
			yaw += look.x * LOOK_SPEED * dt;
			pitch = MathUtils.clamp(pitch - look.y * LOOK_SPEED * dt, -PITCH_LIMIT, PITCH_LIMIT);
			move(movement.x * dt, -movement.y * dt);
		},
		dolly(scale) { move(0, Math.log(scale) * 0.8); },
		apply(limit) {
			position.x = MathUtils.clamp(position.x, -limit, field.width + limit);
			position.z = MathUtils.clamp(position.z, -limit, field.height + limit);
			const floor = groundHeight(position.x, position.z) + GROUND_CLEARANCE;
			position.y = MathUtils.clamp(position.y, floor, Math.max(floor, limit));
			camera.position.copy(position);
			lookTarget.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
			camera.lookAt(lookTarget.add(position));
		},
	};
}
