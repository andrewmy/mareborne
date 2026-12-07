import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  CHAIN_LINK_PITCH,
  createChainLinkGeometry,
  updateTrisgalvisFlail,
  type TrisgalvisRig,
} from '../trisgalvisModel.ts';

function makeFlailRigFixture(
  poolSize = 64,
  anchorPos = new THREE.Vector3(0, 2.2, 0),
): TrisgalvisRig {
  const root = new THREE.Group();
  const chainAnchor = new THREE.Object3D();
  chainAnchor.position.copy(anchorPos);
  root.add(chainAnchor);

  const flailHead = new THREE.Group();
  const linkGeo = createChainLinkGeometry();
  const mat = new THREE.MeshStandardMaterial();
  const chainLinks: THREE.Mesh[] = [];
  for (let i = 0; i < poolSize; i++) {
    chainLinks.push(new THREE.Mesh(linkGeo, mat));
  }

  return {
    root,
    chainAnchor,
    flailHead,
    chainLinks,
  } as unknown as TrisgalvisRig;
}

describe('Trīsgalvis flail chain', () => {
  it('orients elongated chain link geometry along local Z with interlocking overlap margin', () => {
    const geo = createChainLinkGeometry();
    geo.computeBoundingBox();
    const size = new THREE.Vector3();
    geo.boundingBox!.getSize(size);

    expect(size.z).toBeGreaterThan(size.y);
    expect(size.y).toBeGreaterThan(size.x);
    expect(size.z).toBeGreaterThan(CHAIN_LINK_PITCH * 1.5);
  });

  it('activates ~9 interlocking links during idle hang and parks unused links at anchor', () => {
    const anchorPos = new THREE.Vector3(0, 2.2, 0);
    const rig = makeFlailRigFixture(64, anchorPos);
    const headPos = new THREE.Vector3(0, 0.25, 0); // 1.95 m vertical drop
    const headDir = new THREE.Vector3(0, -1, 0);

    updateTrisgalvisFlail(rig, headPos, headDir, 0.12, false);

    const visibleLinks = rig.chainLinks.filter((l) => l.visible);
    const hiddenLinks = rig.chainLinks.filter((l) => !l.visible);

    expect(visibleLinks).toHaveLength(9);
    expect(hiddenLinks).toHaveLength(55);

    for (const hidden of hiddenLinks) {
      expect(hidden.position.distanceTo(anchorPos)).toBeLessThan(1e-5);
    }

    const chainTangent = new THREE.Vector3().subVectors(headPos, anchorPos).normalize();
    const localZ = new THREE.Vector3();
    const normalA = new THREE.Vector3();
    const normalB = new THREE.Vector3();

    for (let i = 0; i < visibleLinks.length; i++) {
      localZ.set(0, 0, 1).applyQuaternion(visibleLinks[i].quaternion).normalize();
      expect(Math.abs(localZ.dot(chainTangent))).toBeGreaterThan(0.95);

      if (i + 1 < visibleLinks.length) {
        const spacing = visibleLinks[i].position.distanceTo(visibleLinks[i + 1].position);
        expect(spacing).toBeLessThanOrEqual(CHAIN_LINK_PITCH + 0.04);

        normalA.set(1, 0, 0).applyQuaternion(visibleLinks[i].quaternion).normalize();
        normalB
          .set(1, 0, 0)
          .applyQuaternion(visibleLinks[i + 1].quaternion)
          .normalize();
        expect(Math.abs(normalA.dot(normalB))).toBeLessThan(0.05);
      }
    }
  });

  it('populates continuous interlocking links across a full 12 m throw with zero air gaps', () => {
    const anchorPos = new THREE.Vector3(0, 2.2, 0);
    const rig = makeFlailRigFixture(64, anchorPos);
    const headPos = new THREE.Vector3(0, 2.2, 12.0);
    const headDir = new THREE.Vector3(0, 0, 1);

    updateTrisgalvisFlail(rig, headPos, headDir, 0.28, false);

    const visibleLinks = rig.chainLinks.filter((l) => l.visible);
    expect(visibleLinks.length).toBeGreaterThanOrEqual(52);
    expect(visibleLinks.length).toBeLessThanOrEqual(55);

    for (let i = 0; i + 1 < visibleLinks.length; i++) {
      const spacing = visibleLinks[i].position.distanceTo(visibleLinks[i + 1].position);
      expect(spacing).toBeLessThan(0.25);
    }

    expect(visibleLinks[0].position.distanceTo(anchorPos)).toBeLessThanOrEqual(CHAIN_LINK_PITCH);
    expect(visibleLinks[visibleLinks.length - 1].position.distanceTo(headPos)).toBeLessThanOrEqual(
      CHAIN_LINK_PITCH,
    );
  });

  it('handles a degenerate zero-length chain without NaN positions or quaternions', () => {
    const anchorPos = new THREE.Vector3(1.5, 2.2, -3.0);
    const rig = makeFlailRigFixture(64, anchorPos);

    updateTrisgalvisFlail(rig, anchorPos.clone(), new THREE.Vector3(0, 0, 0), 0.14, false);

    for (const link of rig.chainLinks) {
      expect(Number.isNaN(link.position.x)).toBe(false);
      expect(Number.isNaN(link.position.y)).toBe(false);
      expect(Number.isNaN(link.position.z)).toBe(false);
      expect(Number.isNaN(link.quaternion.x)).toBe(false);
      expect(Number.isNaN(link.quaternion.y)).toBe(false);
      expect(Number.isNaN(link.quaternion.z)).toBe(false);
      expect(Number.isNaN(link.quaternion.w)).toBe(false);
    }
  });
});
