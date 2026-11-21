import * as THREE from '../vendor/three.module.js';
import { projectileRotation } from '../data/projectile-visuals.js';
import { addAtmosphere } from './atmosphere.js';

/** Round camera-facing fire sprites and a restrained additive halo, two batches. */
export function createFireballs(capacity, image, visual) {
	const texture = new THREE.Texture(image);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.needsUpdate = true;
	const geometry = new THREE.PlaneGeometry(1, 1);
	const uniforms = {
		map: { value: texture }, time: { value: 0 },
		diameter: { value: visual.diameter },
		rotation: { value: 0 },
		texel: { value: new THREE.Vector2(1 / image.width, 1 / image.height) },
	};
	const vertexShader = `uniform float diameter;
		varying vec2 vUv;
		void main() {
			vUv = uv;
			vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
			mv.xy += position.xy * diameter;
			gl_Position = projectionMatrix * mv;
		}`;
	const material = new THREE.ShaderMaterial({
		uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
		vertexShader,
		fragmentShader: `uniform sampler2D map; uniform float time; uniform float rotation;
			uniform vec2 texel; varying vec2 vUv;
			void main() {
				float angle = rotation;
				float c = cos(angle), s = sin(angle);
				vec2 p = mat2(c,-s,s,c) * (vUv - 0.5) + 0.5;
				if (any(lessThan(p,vec2(0.0))) || any(greaterThan(p,vec2(1.0)))) discard;
				vec4 color = texture2D(map,p);
				float inner = min(min(texture2D(map,p+vec2(texel.x*3.0,0.0)).a, texture2D(map,p-vec2(texel.x*3.0,0.0)).a),
					min(texture2D(map,p+vec2(0.0,texel.y*3.0)).a, texture2D(map,p-vec2(0.0,texel.y*3.0)).a));
				float edge = max(0.0,color.a-inner);
				// A wider inner band stays readable when the projectile is small.
				float radialBand = smoothstep(0.53,0.76,length(p-0.5)*2.0);
				float rim = max(edge,radialBand*color.a*0.8);
				float wave = 0.5 + 0.5*sin(time*4.2 + atan(p.y-0.5,p.x-0.5)*3.0);
				vec3 rimColor = mix(vec3(1.0,0.18,0.015),vec3(1.0,0.98,0.9),wave);
				color.rgb = mix(color.rgb,rimColor,min(1.0,rim*(0.75+0.25*sin(time*3.1))));
				if (color.a < 0.004) discard;
				gl_FragColor = color;
				#include <tonemapping_fragment>
				#include <colorspace_fragment>
			}`,
	});
	addAtmosphere(material, 'mv', true);
	const haloMaterial = new THREE.ShaderMaterial({
		uniforms: { diameter: { value: visual.glowDiameter } },
		transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
		vertexShader,
		fragmentShader: `varying vec2 vUv;
			void main() {
				float radius = length(vUv * 2.0 - 1.0);
				float glow = pow(max(0.0,1.0-radius*radius),3.0);
				gl_FragColor = vec4(1.0,0.32,0.045,glow*0.22);
			}`,
	});
	addAtmosphere(haloMaterial, 'mv', true);
	const mesh = new THREE.InstancedMesh(geometry,material,Math.max(1,capacity));
	const halo = new THREE.InstancedMesh(geometry,haloMaterial,Math.max(1,capacity));
	halo.instanceMatrix = mesh.instanceMatrix;
	mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
	for (const item of [mesh,halo]) { item.count = 0; item.frustumCulled = false; }
	const group = new THREE.Group(); group.add(halo,mesh);
	const matrix = new THREE.Matrix4();
	return {
		group, mesh,
		set(i,x,y,z) { matrix.makeTranslation(x,y,z); mesh.setMatrixAt(i,matrix); },
		update(count,time) {
			mesh.count = halo.count = count;
			material.uniforms.time.value = time;
			material.uniforms.rotation.value = projectileRotation(visual,time);
			mesh.instanceMatrix.needsUpdate = true;
		},
		dispose() { mesh.dispose(); halo.dispose(); geometry.dispose(); material.dispose(); haloMaterial.dispose(); texture.dispose(); },
	};
}
