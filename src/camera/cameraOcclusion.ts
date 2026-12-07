import * as THREE from 'three';

export interface CameraOcclusionOptions {
  /** Target opacity multiplier when an object obscures the camera view. */
  occludedOpacity?: number;
  /** Exponential damping rate toward translucent. */
  fadeOutRate?: number;
  /** Exponential damping rate back toward opaque. */
  fadeInRate?: number;
  /** Short grace period in seconds after the last hit to prevent edge flicker. */
  holdSeconds?: number;
  /** Distance from the camera eye within which a mesh's world Box3 counts as obscuring. */
  cameraClearance?: number;
}

interface ClonedMaterialEntry {
  clone: THREE.Material;
  baseOpacity: number;
}

interface TrackedMesh {
  mesh: THREE.Mesh;
  originalMaterial: THREE.Material | THREE.Material[];
  translucentMaterial: THREE.Material | THREE.Material[] | null;
  worldBox: THREE.Box3;
}

interface TrackedOccluder {
  root: THREE.Object3D;
  meshes: TrackedMesh[];
  worldBox: THREE.Box3;
  clonedMaterials: Map<THREE.Material, ClonedMaterialEntry>;
  opacityFactor: number;
  holdTimer: number;
  usingTranslucent: boolean;
}

const WORLD_UP = new THREE.Vector3(0, 1, 0);

function isHierarchyVisible(obj: THREE.Object3D): boolean {
  let current: THREE.Object3D | null = obj;
  while (current !== null) {
    if (!current.visible) return false;
    current = current.parent;
  }
  return true;
}

/**
 * Smoothly fades registered environment occluders (boulders, trees, gate posts,
 * braziers, wayside shrines) to translucent when they lie between the camera
 * and Kurbads (or an active secondary target such as a locked-on boss).
 */
export class CameraOcclusionController {
  private readonly occludedOpacity: number;
  private readonly fadeOutRate: number;
  private readonly fadeInRate: number;
  private readonly holdSeconds: number;
  private readonly cameraClearance: number;

  private readonly occluders: TrackedOccluder[] = [];
  private readonly registeredRoots = new Set<THREE.Object3D>();
  private readonly meshToOccluder = new Map<THREE.Mesh, TrackedOccluder>();

  // Scratch allocations reused every frame
  private readonly raycaster = new THREE.Raycaster();
  private readonly broadphaseBox = new THREE.Box3();
  private readonly rayDir = new THREE.Vector3();
  private readonly toTorso = new THREE.Vector3();
  private readonly horizontalRight = new THREE.Vector3();
  private readonly samplePoints: THREE.Vector3[] = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];
  private readonly candidateMeshes: THREE.Mesh[] = [];
  private readonly rayHits: THREE.Intersection[] = [];
  private readonly hitOccluders = new Set<TrackedOccluder>();

  constructor(options: CameraOcclusionOptions = {}) {
    this.occludedOpacity = options.occludedOpacity ?? 0.22;
    this.fadeOutRate = options.fadeOutRate ?? 14;
    this.fadeInRate = options.fadeInRate ?? 8;
    this.holdSeconds = options.holdSeconds ?? 0.08;
    this.cameraClearance = options.cameraClearance ?? 0.6;
  }

  register(root: THREE.Object3D): void {
    if (this.registeredRoots.has(root)) return;

    root.updateMatrixWorld(true);

    const meshes: TrackedMesh[] = [];
    const worldBox = new THREE.Box3();

    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const meshBox = new THREE.Box3().setFromObject(obj);
      worldBox.union(meshBox);
      meshes.push({
        mesh: obj,
        originalMaterial: obj.material,
        translucentMaterial: null,
        worldBox: meshBox,
      });
    });

    if (meshes.length === 0) return;

    const tracked: TrackedOccluder = {
      root,
      meshes,
      worldBox,
      clonedMaterials: new Map(),
      opacityFactor: 1,
      holdTimer: 0,
      usingTranslucent: false,
    };

    this.registeredRoots.add(root);
    this.occluders.push(tracked);
    for (const tm of meshes) {
      this.meshToOccluder.set(tm.mesh, tracked);
    }
  }

  registerAll(roots: readonly THREE.Object3D[]): void {
    for (const root of roots) {
      this.register(root);
    }
  }

  update(
    dt: number,
    cameraPos: THREE.Vector3,
    playerPos: THREE.Vector3,
    secondaryTarget?: THREE.Vector3,
  ): void {
    if (this.occluders.length === 0) return;

    // 5 sample points around Kurbads: torso, head, lower body, left/right shoulders
    const torso = this.samplePoints[0].set(playerPos.x, playerPos.y + 1.15, playerPos.z);
    const head = this.samplePoints[1].set(playerPos.x, playerPos.y + 1.75, playerPos.z);
    const lower = this.samplePoints[2].set(playerPos.x, playerPos.y + 0.45, playerPos.z);

    this.toTorso.subVectors(torso, cameraPos);
    this.horizontalRight.crossVectors(this.toTorso, WORLD_UP);
    if (this.horizontalRight.lengthSq() < 1e-6) {
      this.horizontalRight.set(1, 0, 0);
    } else {
      this.horizontalRight.normalize();
    }

    const leftShoulder = this.samplePoints[3]
      .copy(torso)
      .addScaledVector(this.horizontalRight, -0.45);
    const rightShoulder = this.samplePoints[4]
      .copy(torso)
      .addScaledVector(this.horizontalRight, 0.45);

    // Inflated broadphase box enclosing camera, player samples, and optional secondary target
    this.broadphaseBox.makeEmpty();
    this.broadphaseBox.expandByPoint(cameraPos);
    this.broadphaseBox.expandByPoint(torso);
    this.broadphaseBox.expandByPoint(head);
    this.broadphaseBox.expandByPoint(lower);
    this.broadphaseBox.expandByPoint(leftShoulder);
    this.broadphaseBox.expandByPoint(rightShoulder);
    if (secondaryTarget) {
      this.broadphaseBox.expandByPoint(secondaryTarget);
    }
    this.broadphaseBox.expandByScalar(Math.max(this.cameraClearance, 0.5));

    this.candidateMeshes.length = 0;
    this.hitOccluders.clear();

    for (let i = 0; i < this.occluders.length; i++) {
      const occ = this.occluders[i];
      if (!isHierarchyVisible(occ.root)) continue;
      if (!occ.worldBox.intersectsBox(this.broadphaseBox)) continue;

      let nearCamera = false;
      for (let m = 0; m < occ.meshes.length; m++) {
        const tm = occ.meshes[m];
        if (!tm.mesh.visible) continue;
        if (tm.worldBox.distanceToPoint(cameraPos) < this.cameraClearance) {
          nearCamera = true;
          break;
        }
      }

      if (nearCamera) {
        this.hitOccluders.add(occ);
        continue;
      }

      for (let m = 0; m < occ.meshes.length; m++) {
        const tm = occ.meshes[m];
        if (tm.mesh.visible) {
          this.candidateMeshes.push(tm.mesh);
        }
      }
    }

    if (this.candidateMeshes.length > 0) {
      this.raycaster.near = 0;
      for (let s = 0; s < this.samplePoints.length; s++) {
        this.castVisibilityRay(cameraPos, this.samplePoints[s], 0.15, 0.2);
      }

      if (secondaryTarget) {
        this.castVisibilityRay(cameraPos, secondaryTarget, 0.5, 0.6);
      }
    }

    const safeDt = Math.max(0, dt);
    for (let i = 0; i < this.occluders.length; i++) {
      const occ = this.occluders[i];
      const isHit = this.hitOccluders.has(occ);
      if (isHit) {
        occ.holdTimer = this.holdSeconds;
      } else {
        occ.holdTimer = Math.max(0, occ.holdTimer - safeDt);
      }

      const isOccluding = isHit || occ.holdTimer > 0;
      const targetOpacity = isOccluding ? this.occludedOpacity : 1;
      const rate = targetOpacity < occ.opacityFactor ? this.fadeOutRate : this.fadeInRate;
      const alpha = 1 - Math.exp(-rate * safeDt);
      occ.opacityFactor = THREE.MathUtils.lerp(occ.opacityFactor, targetOpacity, alpha);

      if (!isOccluding && occ.opacityFactor >= 0.995) {
        occ.opacityFactor = 1;
        if (occ.usingTranslucent) {
          for (let m = 0; m < occ.meshes.length; m++) {
            const tm = occ.meshes[m];
            tm.mesh.material = tm.originalMaterial;
          }
          occ.usingTranslucent = false;
        }
      } else if (isOccluding || occ.opacityFactor < 0.999) {
        this.applyTranslucent(occ);
      }
    }
  }

  reset(): void {
    for (let i = 0; i < this.occluders.length; i++) {
      const occ = this.occluders[i];
      for (let m = 0; m < occ.meshes.length; m++) {
        const tm = occ.meshes[m];
        tm.mesh.material = tm.originalMaterial;
        tm.translucentMaterial = null;
      }
      for (const entry of occ.clonedMaterials.values()) {
        entry.clone.dispose();
      }
      occ.clonedMaterials.clear();
      occ.opacityFactor = 1;
      occ.holdTimer = 0;
      occ.usingTranslucent = false;
    }
  }

  dispose(): void {
    this.reset();
    this.occluders.length = 0;
    this.registeredRoots.clear();
    this.meshToOccluder.clear();
    this.candidateMeshes.length = 0;
    this.rayHits.length = 0;
    this.hitOccluders.clear();
  }

  private castVisibilityRay(
    origin: THREE.Vector3,
    target: THREE.Vector3,
    endMargin: number,
    minDistance: number,
  ): void {
    this.rayDir.subVectors(target, origin);
    const dist = this.rayDir.length();
    if (dist <= minDistance) return;

    this.rayDir.multiplyScalar(1 / dist);
    this.raycaster.ray.origin.copy(origin);
    this.raycaster.ray.direction.copy(this.rayDir);
    this.raycaster.far = Math.max(0.05, dist - endMargin);

    this.rayHits.length = 0;
    this.raycaster.intersectObjects(this.candidateMeshes, false, this.rayHits);

    for (let h = 0; h < this.rayHits.length; h++) {
      const hitObj = this.rayHits[h].object;
      if (!(hitObj instanceof THREE.Mesh)) continue;
      const occ = this.meshToOccluder.get(hitObj);
      if (occ) {
        this.hitOccluders.add(occ);
      }
    }
  }

  private getOrCloneMaterial(occ: TrackedOccluder, original: THREE.Material): THREE.Material {
    const existing = occ.clonedMaterials.get(original);
    if (existing) return existing.clone;

    const clone = original.clone();
    clone.transparent = true;
    clone.depthWrite = false;
    const baseOpacity = original.opacity;
    occ.clonedMaterials.set(original, { clone, baseOpacity });
    return clone;
  }

  private applyTranslucent(occ: TrackedOccluder): void {
    for (let m = 0; m < occ.meshes.length; m++) {
      const tm = occ.meshes[m];
      if (tm.translucentMaterial === null) {
        if (Array.isArray(tm.originalMaterial)) {
          tm.translucentMaterial = tm.originalMaterial.map((mat) =>
            this.getOrCloneMaterial(occ, mat),
          );
        } else {
          tm.translucentMaterial = this.getOrCloneMaterial(occ, tm.originalMaterial);
        }
      }
      if (tm.mesh.material !== tm.translucentMaterial) {
        tm.mesh.material = tm.translucentMaterial;
      }
    }

    for (const entry of occ.clonedMaterials.values()) {
      entry.clone.opacity = entry.baseOpacity * occ.opacityFactor;
    }

    occ.usingTranslucent = true;
  }
}
