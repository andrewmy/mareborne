import * as THREE from 'three';

export interface DissolveOptions {
  edgeColor: number;
  sparkColor: number;
  height: number;
  noiseScale: number;
}

export interface DissolveHandle {
  setProgress(progress: number, time: number, originY?: number): void;
  reset(): void;
}

interface TrackedMesh {
  mesh: THREE.Mesh;
  initialCastShadow: boolean;
}

const DISSOLVE_GLSL_HELPERS = `
uniform float uDissolve;
uniform float uDissolveTime;
uniform vec3 uDissolveEdgeColor;
uniform vec3 uDissolveSparkColor;
uniform float uDissolveOriginY;
uniform float uDissolveHeight;
uniform float uDissolveScale;
varying vec3 vDissolveWorldPos;

float dissolveHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float dissolveNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(dissolveHash(i + vec3(0.0, 0.0, 0.0)), dissolveHash(i + vec3(1.0, 0.0, 0.0)), f.x),
      mix(dissolveHash(i + vec3(0.0, 1.0, 0.0)), dissolveHash(i + vec3(1.0, 1.0, 0.0)), f.x),
      f.y
    ),
    mix(
      mix(dissolveHash(i + vec3(0.0, 0.0, 1.0)), dissolveHash(i + vec3(1.0, 0.0, 1.0)), f.x),
      mix(dissolveHash(i + vec3(0.0, 1.0, 1.0)), dissolveHash(i + vec3(1.0, 1.0, 1.0)), f.x),
      f.y
    ),
    f.z
  );
}

float dissolveFbm(vec3 p) {
  return dissolveNoise(p) * 0.65 + dissolveNoise(p * 2.13 + vec3(7.3, 1.9, 4.7)) * 0.35;
}
`;

const DISSOLVE_FRAGMENT_LOGIC = `
if (uDissolve > 0.001) {
  float n = dissolveFbm(vDissolveWorldPos * uDissolveScale);
  float heightFactor = clamp((vDissolveWorldPos.y - uDissolveOriginY) / max(0.25, uDissolveHeight), 0.0, 1.0);
  float field = n * 0.72 + (1.0 - heightFactor) * 0.28;
  float threshold = uDissolve * 1.18;
  if (field < threshold) discard;
  float edgeDist = field - threshold;
  if (edgeDist < 0.16) {
    float edgeMask = 1.0 - edgeDist / 0.16;
    float spark = dissolveHash(floor(vDissolveWorldPos * (uDissolveScale * 6.5) + vec3(floor(uDissolveTime * 11.0) * 0.37)));
    float twinkle = pow(spark, 3.0) * (0.6 + 0.4 * sin(uDissolveTime * 18.0 + spark * 25.0));
    vec3 rimGlow = mix(uDissolveEdgeColor, uDissolveSparkColor, clamp(twinkle * 1.35 + edgeMask * 0.35, 0.0, 1.0));
    outgoingLight += rimGlow * (edgeMask * edgeMask * 2.4 + twinkle * edgeMask * 3.8);
  }
}
#include <opaque_fragment>
`;

/**
 * Patches every opaque MeshStandardMaterial inside `roots` with a shared world-space
 * sparkly-rim dissolve shader, while preserving shadow state and visibility for clean resets.
 */
export function attachDissolve(roots: THREE.Object3D[], options: DissolveOptions): DissolveHandle {
  const uniforms = {
    uDissolve: { value: 0 },
    uDissolveTime: { value: 0 },
    uDissolveEdgeColor: { value: new THREE.Color(options.edgeColor) },
    uDissolveSparkColor: { value: new THREE.Color(options.sparkColor) },
    uDissolveOriginY: { value: 0 },
    uDissolveHeight: { value: options.height },
    uDissolveScale: { value: options.noiseScale },
  };

  const trackedMeshes: TrackedMesh[] = [];
  const patchedMaterials = new Set<THREE.MeshStandardMaterial>();

  for (const root of roots) {
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      trackedMeshes.push({ mesh: obj, initialCastShadow: obj.castShadow });

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!(mat instanceof THREE.MeshStandardMaterial) || mat.transparent) continue;
        if (patchedMaterials.has(mat)) continue;
        patchedMaterials.add(mat);

        mat.customProgramCacheKey = () => 'mareborne-dissolve-v1';
        mat.onBeforeCompile = (shader) => {
          Object.assign(shader.uniforms, uniforms);
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vDissolveWorldPos;')
            .replace(
              '#include <project_vertex>',
              '#include <project_vertex>\nvDissolveWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
            );
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${DISSOLVE_GLSL_HELPERS}`)
            .replace('#include <opaque_fragment>', DISSOLVE_FRAGMENT_LOGIC);
        };
      }
    });
  }

  return {
    setProgress(progress: number, time: number, originY = 0): void {
      const clamped = THREE.MathUtils.clamp(progress, 0, 1);
      uniforms.uDissolve.value = clamped;
      uniforms.uDissolveTime.value = time;
      uniforms.uDissolveOriginY.value = originY;

      const keepShadows = clamped <= 0.45;
      for (const item of trackedMeshes) {
        item.mesh.castShadow = keepShadows ? item.initialCastShadow : false;
      }

      const visible = clamped < 0.999;
      for (const root of roots) {
        root.visible = visible;
      }
    },

    reset(): void {
      uniforms.uDissolve.value = 0;
      uniforms.uDissolveTime.value = 0;
      uniforms.uDissolveOriginY.value = 0;
      for (const item of trackedMeshes) {
        item.mesh.castShadow = item.initialCastShadow;
      }
      for (const root of roots) {
        root.visible = true;
      }
    },
  };
}
