import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CameraOcclusionController } from '../cameraOcclusion.ts';

function stepFrames(
  ctrl: CameraOcclusionController,
  frames: number,
  dt: number,
  cameraPos: THREE.Vector3,
  playerPos: THREE.Vector3,
  secondaryTarget?: THREE.Vector3,
): void {
  for (let i = 0; i < frames; i++) {
    ctrl.update(dt, cameraPos, playerPos, secondaryTarget);
  }
}

describe('CameraOcclusionController', () => {
  it('fades a stone mesh between camera and player toward occludedOpacity with transparent and depthWrite=false', () => {
    const ctrl = new CameraOcclusionController({ occludedOpacity: 0.22 });
    const sharedMat = new THREE.MeshStandardMaterial({ color: 0x525754 });
    const stone = new THREE.Mesh(new THREE.BoxGeometry(2, 2.5, 1), sharedMat);
    stone.position.set(0, 1.25, 3);

    ctrl.register(stone);

    const cameraPos = new THREE.Vector3(0, 1.5, 6);
    const playerPos = new THREE.Vector3(0, 0, 0);

    stepFrames(ctrl, 30, 1 / 60, cameraPos, playerPos);

    const activeMat = stone.material;
    expect(activeMat).not.toBe(sharedMat);
    expect(activeMat.transparent).toBe(true);
    expect(activeMat.depthWrite).toBe(false);
    expect(activeMat.opacity).toBeCloseTo(0.22, 2);
  });

  it('isolates shared materials so only the occluding stone fades while sibling stones stay opaque', () => {
    const ctrl = new CameraOcclusionController({ occludedOpacity: 0.25 });
    const sharedMat = new THREE.MeshStandardMaterial({ color: 0x525754 });

    const stoneA = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.4, 1.2), sharedMat);
    stoneA.position.set(0, 1.2, 3);

    const stoneB = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.4, 1.2), sharedMat);
    stoneB.position.set(8, 1.2, 3);

    ctrl.registerAll([stoneA, stoneB]);

    stepFrames(ctrl, 25, 1 / 60, new THREE.Vector3(0, 1.5, 6), new THREE.Vector3(0, 0, 0));

    expect(stoneA.material).not.toBe(sharedMat);
    expect(stoneA.material.transparent).toBe(true);
    expect(stoneA.material.opacity).toBeLessThan(0.4);

    // Stone B keeps the exact untouched original material
    expect(stoneB.material).toBe(sharedMat);
    expect(sharedMat.transparent).toBe(false);
    expect(sharedMat.depthWrite).toBe(true);
    expect(sharedMat.opacity).toBe(1);
  });

  it('restores the exact original opaque material reference once the camera view clears', () => {
    const ctrl = new CameraOcclusionController({ holdSeconds: 0.04, fadeInRate: 14 });
    const originalMat = new THREE.MeshStandardMaterial({ color: 0x454f41 });
    const stone = new THREE.Mesh(new THREE.BoxGeometry(1.8, 2.4, 1), originalMat);
    stone.position.set(0, 1.2, 3);

    ctrl.register(stone);

    const playerPos = new THREE.Vector3(0, 0, 0);
    stepFrames(ctrl, 25, 1 / 60, new THREE.Vector3(0, 1.5, 6), playerPos);
    expect(stone.material).not.toBe(originalMat);

    // Move camera to an unobstructed side view and let hold + fade-in finish
    stepFrames(ctrl, 60, 1 / 60, new THREE.Vector3(6, 1.5, 0), playerPos);
    expect(stone.material).toBe(originalMat);
    expect(originalMat.transparent).toBe(false);
    expect(originalMat.opacity).toBe(1);
  });

  it('fades all child meshes in a multi-mesh group together and deduplicates cloned materials', () => {
    const ctrl = new CameraOcclusionController({ occludedOpacity: 0.2 });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3b2f26 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x223322 });

    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.5, 3, 6), trunkMat);
    trunk.position.set(0, 1.5, 3);
    const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.5, 2.4, 6), canopyMat);
    canopy.position.set(0, 3.8, 3);
    const upperCanopy = new THREE.Mesh(new THREE.ConeGeometry(1.1, 2.0, 6), canopyMat);
    upperCanopy.position.set(0, 5.2, 3);
    tree.add(trunk, canopy, upperCanopy);

    ctrl.register(tree);

    // Ray hits only the trunk around y = 1.15..1.75
    stepFrames(ctrl, 25, 1 / 60, new THREE.Vector3(0, 1.4, 6), new THREE.Vector3(0, 0, 0));

    expect(trunk.material).not.toBe(trunkMat);
    expect(canopy.material).not.toBe(canopyMat);
    expect(upperCanopy.material).not.toBe(canopyMat);
    // Both canopy meshes sharing canopyMat inside the same occluder share one cloned material
    expect(canopy.material).toBe(upperCanopy.material);
    expect(canopy.material.opacity).toBeLessThan(0.35);
  });

  it('fades a boulder even when the camera is inside it or within cameraClearance', () => {
    const ctrl = new CameraOcclusionController({ cameraClearance: 0.6 });
    const mat = new THREE.MeshStandardMaterial({ color: 0x555555 });
    const boulder = new THREE.Mesh(new THREE.DodecahedronGeometry(1.5, 0), mat);
    boulder.position.set(0, 1.5, 5.0);

    ctrl.register(boulder);

    // Camera positioned directly inside the boulder
    stepFrames(ctrl, 25, 1 / 60, new THREE.Vector3(0, 1.5, 5.0), new THREE.Vector3(0, 0, 0));
    expect(boulder.material).not.toBe(mat);
    expect(boulder.material.opacity).toBeLessThan(0.35);
  });

  it('does not fade objects behind the player relative to the camera', () => {
    const ctrl = new CameraOcclusionController();
    const mat = new THREE.MeshStandardMaterial({ color: 0x555555 });
    const behindStone = new THREE.Mesh(new THREE.BoxGeometry(2, 2.5, 1), mat);
    behindStone.position.set(0, 1.25, -4);

    ctrl.register(behindStone);

    stepFrames(ctrl, 20, 1 / 60, new THREE.Vector3(0, 1.5, 6), new THREE.Vector3(0, 0, 0));
    expect(behindStone.material).toBe(mat);
    expect(mat.opacity).toBe(1);
  });

  it('leaves gate posts opaque when looking cleanly through the open doorway and fades only the blocking post', () => {
    const ctrl = new CameraOcclusionController();
    const timberMat = new THREE.MeshStandardMaterial({ color: 0x483628 });

    const leftPost = new THREE.Mesh(new THREE.BoxGeometry(0.62, 5.4, 0.62), timberMat);
    leftPost.position.set(-3.2, 2.7, 3);
    const rightPost = new THREE.Mesh(new THREE.BoxGeometry(0.62, 5.4, 0.62), timberMat);
    rightPost.position.set(3.2, 2.7, 3);

    ctrl.registerAll([leftPost, rightPost]);

    // Centered camera looking cleanly through doorway
    stepFrames(ctrl, 20, 1 / 60, new THREE.Vector3(0, 1.8, 8), new THREE.Vector3(0, 0, 0));
    expect(leftPost.material).toBe(timberMat);
    expect(rightPost.material).toBe(timberMat);

    // Camera behind left post obscuring player
    stepFrames(ctrl, 25, 1 / 60, new THREE.Vector3(-4.5, 1.8, 4.2), new THREE.Vector3(0, 0, 0));
    expect(leftPost.material).not.toBe(timberMat);
    expect(rightPost.material).toBe(timberMat);
  });

  it('fades objects between the camera and secondaryTarget (locked-on boss) without fading objects behind the boss', () => {
    const ctrl = new CameraOcclusionController();
    const mat = new THREE.MeshStandardMaterial({ color: 0x2f3237 });

    const betweenBrazier = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.2, 1.0), mat);
    betweenBrazier.position.set(3, 1.1, 0);

    const behindBossBrazier = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.2, 1.0), mat);
    behindBossBrazier.position.set(14, 1.1, 0);

    ctrl.registerAll([betweenBrazier, behindBossBrazier]);

    const cameraPos = new THREE.Vector3(-2, 1.8, 5);
    const playerPos = new THREE.Vector3(-1, 0, 2);
    const bossTarget = new THREE.Vector3(10, 2.85, -3);

    // Align betweenBrazier directly on camera -> bossTarget line
    betweenBrazier.position.lerpVectors(cameraPos, bossTarget, 0.5);
    betweenBrazier.updateMatrixWorld(true);
    // Align behindBossBrazier beyond bossTarget along same line
    const dir = new THREE.Vector3().subVectors(bossTarget, cameraPos).normalize();
    behindBossBrazier.position.copy(bossTarget).addScaledVector(dir, 4);
    behindBossBrazier.updateMatrixWorld(true);

    // Re-register with updated positions
    ctrl.dispose();
    ctrl.registerAll([betweenBrazier, behindBossBrazier]);

    stepFrames(ctrl, 25, 1 / 60, cameraPos, playerPos, bossTarget);

    expect(betweenBrazier.material).not.toBe(mat);
    expect(betweenBrazier.material.opacity).toBeLessThan(0.4);
    expect(behindBossBrazier.material).toBe(mat);
  });

  it('holds translucency briefly to avoid flicker and reset() restores originals and invalidates stale clones', () => {
    const ctrl = new CameraOcclusionController({ holdSeconds: 0.08, fadeInRate: 8 });
    const mat = new THREE.MeshStandardMaterial({ color: 0xaa8844 });
    const shrine = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.0, 1.2), mat);
    shrine.position.set(0, 1.0, 3);

    ctrl.register(shrine);

    const playerPos = new THREE.Vector3(0, 0, 0);
    stepFrames(ctrl, 25, 1 / 60, new THREE.Vector3(0, 1.4, 6), playerPos);
    const firstClone = shrine.material;
    expect(firstClone).not.toBe(mat);

    // One brief unobstructed frame within holdSeconds should keep it fading toward occludedOpacity, not snapping back
    ctrl.update(0.02, new THREE.Vector3(6, 1.4, 0), playerPos);
    expect(shrine.material).toBe(firstClone);
    expect(firstClone.opacity).toBeLessThan(0.35);

    // reset() immediately restores original material and clears cached clones
    ctrl.reset();
    expect(shrine.material).toBe(mat);

    // Mutating original material (like shrines.reset() swapping ribbon texture/color) is picked up on next fade
    mat.color.setHex(0x112233);
    stepFrames(ctrl, 20, 1 / 60, new THREE.Vector3(0, 1.4, 6), playerPos);
    const secondClone = shrine.material;
    expect(secondClone).not.toBe(mat);
    expect(secondClone).not.toBe(firstClone);
    expect(secondClone.color.getHex()).toBe(0x112233);
  });

  it('ignores hidden occluders (visible = false)', () => {
    const ctrl = new CameraOcclusionController();
    const mat = new THREE.MeshStandardMaterial({ color: 0x555555 });
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2.5, 1), mat);
    mesh.position.set(0, 1.25, 3);
    group.add(mesh);
    group.visible = false;

    ctrl.register(group);

    stepFrames(ctrl, 25, 1 / 60, new THREE.Vector3(0, 1.4, 6), new THREE.Vector3(0, 0, 0));
    expect(mesh.material).toBe(mat);
    expect(mat.opacity).toBe(1);
  });
});
