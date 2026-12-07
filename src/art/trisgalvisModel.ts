import * as THREE from 'three';
import { attachDissolve, type DissolveHandle } from './dissolveMaterial.ts';
import type { TrisgalvisDeathVariant } from '../combat/deathChoreography.ts';
import { createInternalGlowTexture, createWeatheredOakTexture } from './textures.ts';

export type TrisgalvisHeadSlot = 'left' | 'right' | 'center';

export type TrisgalvisAnimState =
  | 'dormant'
  | 'idle'
  | 'walk'
  | 'attack_chain_slam'
  | 'attack_chain_combo'
  | 'attack_sweep'
  | 'attack_delayed_slam'
  | 'attack_colossal_drop'
  | 'attack_double_swipe'
  | 'attack_lunge_crush'
  | 'attack_jump_slam'
  | 'attack_ankle_stomp'
  | 'phase2_roar'
  | 'staggered'
  | 'dead';

export interface TrisgalvisRig {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  headCenter: THREE.Group;
  headLeft: THREE.Group;
  headRight: THREE.Group;
  heads: Record<TrisgalvisHeadSlot, THREE.Group>;
  headStumps: Record<TrisgalvisHeadSlot, THREE.Group>;
  headScales: Record<TrisgalvisHeadSlot, { scale: number; hornSpread: number }>;
  cauterizeEmberMat: THREE.MeshStandardMaterial;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  chainAnchor: THREE.Object3D;
  flailRoot: THREE.Group;
  flailHead: THREE.Group;
  chainLinks: THREE.Mesh[];
  weaponBase: THREE.Object3D;
  weaponTip: THREE.Object3D;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  eyeMeshes: THREE.Mesh[];
  headEyeMats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  shinEmberMat: THREE.MeshStandardMaterial;
  phase2Aura: THREE.Mesh;
  critWeakpoint: THREE.Group;
  critFloorRing: THREE.Group;
  critLight: THREE.PointLight;
  critEmissiveMats: THREE.MeshBasicMaterial[];
  staggerOrbit: THREE.Group;
  staggerSparks: THREE.Group[];
  hitFlashMaterials: THREE.MeshStandardMaterial[];
  dissolve: DissolveHandle;
  dissolveSampleNodes: THREE.Object3D[];
  _time: number;
}

const _flailStart = new THREE.Vector3();
const _flailPrev = new THREE.Vector3();
const _flailPos = new THREE.Vector3();
const _flailNext = new THREE.Vector3();
const _flailLook = new THREE.Vector3();
const _flailUp = new THREE.Vector3(0, 1, 0);
const _flailAltUp = new THREE.Vector3(1, 0, 0);
const _flailQuat = new THREE.Quaternion();
const _flailMat = new THREE.Matrix4();

export const CHAIN_LINK_PITCH = 0.23;
const CHAIN_LINK_POOL_SIZE = 64;

function sampleFlailChainPoint(
  start: THREE.Vector3,
  end: THREE.Vector3,
  sagAmount: number,
  u: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  out.lerpVectors(start, end, u);
  out.y = Math.max(0.09, out.y - Math.sin(u * Math.PI) * sagAmount);
  return out;
}

/**
 * Builds an elongated iron chain link in the YZ plane (long axis along +Z, hole normal along +X)
 * so Matrix4.lookAt aligns the link along the chain and alternating Z-rotations interlock.
 */
export function createChainLinkGeometry(): THREE.TorusGeometry {
  const geo = new THREE.TorusGeometry(0.12, 0.042, 5, 10);
  geo.rotateY(Math.PI * 0.5);
  geo.scale(1, 0.92, 1.35);
  return geo;
}

function flatMat(
  color: number,
  options: {
    map?: THREE.Texture;
    roughness?: number;
    metalness?: number;
    emissive?: number;
    emissiveIntensity?: number;
  } = {},
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    map: options.map,
    roughness: options.roughness ?? 0.88,
    metalness: options.metalness ?? 0.1,
    emissive: options.emissive ?? 0x000000,
    emissiveIntensity: options.emissiveIntensity ?? 0,
    flatShading: true,
  });
}

function makeEyeMat(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xffaa33,
    emissive: 0xff7711,
    emissiveIntensity: 1.4,
    roughness: 0.3,
    flatShading: true,
  });
}

interface HeadBuildMats {
  skinMat: THREE.MeshStandardMaterial;
  barkArmorMat: THREE.MeshStandardMaterial;
  maskBoneMat: THREE.MeshStandardMaterial;
  hornMat: THREE.MeshStandardMaterial;
  eyeMat: THREE.MeshStandardMaterial;
}

function populateHeadGroup(
  group: THREE.Group,
  scale: number,
  hornSpread: number,
  mats: HeadBuildMats,
  eyeMeshes?: THREE.Mesh[],
): void {
  const neck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11 * scale, 0.14 * scale, 0.24 * scale, 6),
    mats.skinMat,
  );
  neck.position.y = 0.06 * scale;
  group.add(neck);

  const skull = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24 * scale, 0), mats.barkArmorMat);
  skull.position.y = 0.26 * scale;
  skull.scale.set(0.92, 1.1, 1.02);
  skull.castShadow = true;
  group.add(skull);

  // Carved pale bone/wood mummers' mask faceplate
  const mask = new THREE.Mesh(
    new THREE.BoxGeometry(0.32 * scale, 0.34 * scale, 0.14 * scale),
    mats.maskBoneMat,
  );
  mask.position.set(0, 0.24 * scale, 0.16 * scale);
  mask.castShadow = true;
  group.add(mask);

  // Jutting jaw snarl
  const jaw = new THREE.Mesh(
    new THREE.ConeGeometry(0.14 * scale, 0.2 * scale, 5),
    mats.maskBoneMat,
  );
  jaw.position.set(0, 0.07 * scale, 0.16 * scale);
  jaw.rotation.x = Math.PI - 0.15;
  group.add(jaw);

  // Glowing eyes & curved horns
  for (const side of [-1, 1] as const) {
    const eye = new THREE.Mesh(new THREE.OctahedronGeometry(0.044 * scale, 0), mats.eyeMat);
    eye.position.set(side * 0.08 * scale, 0.28 * scale, 0.24 * scale);
    group.add(eye);
    eyeMeshes?.push(eye);

    const hornBase = new THREE.Mesh(
      new THREE.ConeGeometry(0.065 * scale, 0.36 * scale, 5),
      mats.hornMat,
    );
    hornBase.position.set(side * 0.22 * scale * hornSpread, 0.44 * scale, 0.02 * scale);
    hornBase.rotation.z = -side * 0.72;
    hornBase.rotation.x = -0.25;
    hornBase.castShadow = true;
    group.add(hornBase);
  }
}

/**
 * Builds a standalone severed Trīsgalvis head mesh for flying decapitation VFX.
 */
export function createSeveredHeadMesh(
  scale: number,
  hornSpread: number,
): { group: THREE.Group; eyeMat: THREE.MeshStandardMaterial } {
  const oakTex = createWeatheredOakTexture();
  const skinMat = flatMat(0x3a322d, { roughness: 0.92 });
  const barkArmorMat = flatMat(0x2b2520, { map: oakTex, roughness: 0.95 });
  const maskBoneMat = flatMat(0xb5a489, { roughness: 0.82 });
  const hornMat = flatMat(0x47392e, { roughness: 0.78 });
  const eyeMat = makeEyeMat();

  const group = new THREE.Group();
  populateHeadGroup(group, scale, hornSpread, {
    skinMat,
    barkArmorMat,
    maskBoneMat,
    hornMat,
    eyeMat,
  });
  return { group, eyeMat };
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));
}

function dampEuler(
  euler: THREE.Euler,
  tx: number,
  ty: number,
  tz: number,
  lambda: number,
  dt: number,
): void {
  euler.x = damp(euler.x, tx, lambda, dt);
  euler.y = damp(euler.y, ty, lambda, dt);
  euler.z = damp(euler.z, tz, lambda, dt);
}

function easeOutCubic(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return 1 - (1 - t) * (1 - t) * (1 - t);
}

function easeOutExpo(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

/**
 * Builds Trīsgalvis (~3.45m Baltic Velns / Three-Headed Threshold Giant)
 * with three Latvian ķekatas-inspired carved mask/horned heads,
 * dark bark-and-peat torso, ragged pelt, rusted chains, and charred oak bridge-beam club.
 */
export function createTrisgalvisRig(): TrisgalvisRig {
  const oakTex = createWeatheredOakTexture();

  const skinMat = flatMat(0x3a322d, { roughness: 0.92 });
  const barkArmorMat = flatMat(0x2b2520, { map: oakTex, roughness: 0.95 });
  const peltMat = flatMat(0x232224, { roughness: 0.96 });
  const maskBoneMat = flatMat(0xb5a489, { roughness: 0.82 });
  const hornMat = flatMat(0x47392e, { roughness: 0.78 });
  const rustIronMat = flatMat(0x4b352a, { roughness: 0.56, metalness: 0.65 });
  const beamMat = flatMat(0x312319, { map: oakTex, roughness: 0.9 });

  const centerEyeMat = makeEyeMat();
  const leftEyeMat = makeEyeMat();
  const rightEyeMat = makeEyeMat();
  const shinEmberMat = makeEyeMat();
  const cauterizeEmberMat = flatMat(0xff7a22, {
    emissive: 0xff5210,
    emissiveIntensity: 2.2,
    roughness: 0.42,
  });

  const hitFlashMaterials = [skinMat, barkArmorMat, peltMat, maskBoneMat];
  const eyeMeshes: THREE.Mesh[] = [];

  const root = new THREE.Group();
  // Tuned 5.5m colossus height so all three masks & chain coils stay cleanly framed at mid-range
  root.scale.setScalar(1.6);
  const hips = new THREE.Group();
  hips.position.y = 1.45;
  root.add(hips);

  // Lower pelt loincloth
  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.58, 0.62, 7), peltMat);
  pelvis.position.y = -0.05;
  pelvis.castShadow = true;
  hips.add(pelvis);

  // Torso
  const torso = new THREE.Group();
  torso.position.y = 0.28;
  hips.add(torso);

  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.44, 0.92, 7), skinMat);
  chest.position.y = 0.45;
  chest.scale.set(1.18, 1, 0.88);
  chest.castShadow = true;
  torso.add(chest);

  // Ragged pelt shoulder cloak & rusted bog-iron chain bindings
  const shoulderPelt = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.82, 0.32, 7), peltMat);
  shoulderPelt.position.set(0, 0.82, -0.04);
  shoulderPelt.scale.set(1.16, 1, 0.9);
  shoulderPelt.castShadow = true;
  torso.add(shoulderPelt);

  for (const angle of [-0.45, 0.45]) {
    const chainBand = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.042, 5, 10), rustIronMat);
    chainBand.position.set(0, 0.56, 0.02);
    chainBand.rotation.set(Math.PI * 0.42, 0, angle);
    torso.add(chainBand);
  }

  // Subtle Phase 2 ember aura shell
  const phase2Aura = new THREE.Mesh(
    new THREE.SphereGeometry(1.15, 10, 8),
    new THREE.MeshBasicMaterial({
      color: 0xff5a1f,
      transparent: true,
      opacity: 0,
      wireframe: true,
      depthWrite: false,
    }),
  );
  phase2Aura.position.y = 0.6;
  torso.add(phase2Aura);

  // Glowing posture-break critical weakpoint on chest collar + floor seal directly in front (only when staggered)
  const critEmissiveMats: THREE.MeshBasicMaterial[] = [];
  const makeCritMat = (color: number) => {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    critEmissiveMats.push(mat);
    return mat;
  };

  const internalGlowTex = createInternalGlowTexture();
  const critWeakpoint = new THREE.Group();
  const critOuterGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.82, 0.82),
    new THREE.MeshBasicMaterial({
      map: internalGlowTex,
      color: 0xffb838,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  critOuterGlow.position.set(0, 0, 0.006);
  critEmissiveMats.push(critOuterGlow.material);

  const critCoreGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.36, 0.36),
    new THREE.MeshBasicMaterial({
      map: internalGlowTex,
      color: 0xfff6d6,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  critCoreGlow.position.set(0, 0, 0.012);
  critEmissiveMats.push(critCoreGlow.material);

  const critLight = new THREE.PointLight(0xffb838, 0, 8, 1.8);
  critLight.position.set(0, 0, 0.16);
  critWeakpoint.add(critOuterGlow, critCoreGlow, critLight);
  critWeakpoint.position.set(0, 0.56, 0.525);
  critWeakpoint.rotation.set(0.225, 0, 0);
  critWeakpoint.visible = false;
  torso.add(critWeakpoint);

  const critFloorRing = new THREE.Group();
  const floorOuter = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.54, 32), makeCritMat(0xffcb57));
  floorOuter.rotation.x = -Math.PI / 2;
  const floorInner = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.34, 24), makeCritMat(0xfff1a6));
  floorInner.rotation.x = -Math.PI / 2;
  critFloorRing.add(floorOuter, floorInner);
  critFloorRing.position.set(0, 0.045, 1.53);
  critFloorRing.visible = false;
  root.add(critFloorRing);

  // Helper to build a Latvian ķekatas-inspired carved wood/bone horned mask head & matching seared stump
  const buildHead = (
    scale: number,
    hornSpread: number,
    x: number,
    y: number,
    z: number,
    rotY: number,
    headEyeMat: THREE.MeshStandardMaterial,
  ): { head: THREE.Group; stump: THREE.Group } => {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.rotation.y = rotY;
    torso.add(group);
    populateHeadGroup(
      group,
      scale,
      hornSpread,
      {
        skinMat,
        barkArmorMat,
        maskBoneMat,
        hornMat,
        eyeMat: headEyeMat,
      },
      eyeMeshes,
    );

    const stump = new THREE.Group();
    stump.position.set(x, y, z);
    stump.rotation.y = rotY;
    stump.visible = false;
    torso.add(stump);

    const neckStub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.115 * scale, 0.145 * scale, 0.14 * scale, 6),
      barkArmorMat,
    );
    neckStub.position.y = 0.02 * scale;
    stump.add(neckStub);

    const emberCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095 * scale, 0.115 * scale, 0.04 * scale, 6),
      cauterizeEmberMat,
    );
    emberCap.position.y = 0.09 * scale;
    stump.add(emberCap);

    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + 0.35;
      const shard = new THREE.Mesh(
        new THREE.ConeGeometry(0.042 * scale, 0.1 * scale, 4),
        barkArmorMat,
      );
      shard.position.set(Math.cos(a) * 0.095 * scale, 0.08 * scale, Math.sin(a) * 0.095 * scale);
      shard.rotation.z = -Math.cos(a) * 0.4;
      shard.rotation.x = Math.sin(a) * 0.4;
      stump.add(shard);
    }

    return { head: group, stump };
  };

  const centerSpec = { scale: 1.12, hornSpread: 1.1 };
  const sideSpec = { scale: 0.76, hornSpread: 0.85 };
  const centerPair = buildHead(
    centerSpec.scale,
    centerSpec.hornSpread,
    0,
    0.96,
    0.12,
    0,
    centerEyeMat,
  );
  const leftPair = buildHead(
    sideSpec.scale,
    sideSpec.hornSpread,
    -0.52,
    0.86,
    0.02,
    0.26,
    leftEyeMat,
  );
  const rightPair = buildHead(
    sideSpec.scale,
    sideSpec.hornSpread,
    0.52,
    0.86,
    0.02,
    -0.26,
    rightEyeMat,
  );
  const headCenter = centerPair.head;
  const headLeft = leftPair.head;
  const headRight = rightPair.head;

  // Cartoon-style orbiting stagger sparks circling Trīsgalvis's heads while posture-broken
  const staggerOrbit = new THREE.Group();
  staggerOrbit.position.set(0, 1.54, 0.14);
  staggerOrbit.rotation.x = -0.62;
  staggerOrbit.visible = false;
  torso.add(staggerOrbit);

  const staggerSparks: THREE.Group[] = [];
  const starGeo = new THREE.OctahedronGeometry(0.068, 0);
  const trailDotGeo = new THREE.OctahedronGeometry(0.036, 0);
  const sparkPalette = [0xfff4a8, 0xffd24c, 0xffb32e];
  const sparkMats = sparkPalette.map(
    (color) =>
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
  );
  for (let i = 0; i < 6; i++) {
    const sparkGroup = new THREE.Group();
    const mat = sparkMats[i % sparkMats.length];
    const barH = new THREE.Mesh(starGeo, mat);
    barH.scale.set(2.0, 0.42, 0.42);
    const barV = new THREE.Mesh(starGeo, mat);
    barV.scale.set(0.42, 2.0, 0.42);
    const trailDot = new THREE.Mesh(trailDotGeo, mat);
    trailDot.position.set(-0.11, 0, 0);
    sparkGroup.add(barH, barV, trailDot);
    staggerOrbit.add(sparkGroup);
    staggerSparks.push(sparkGroup);
  }

  // Massive Arms
  const makeArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.82, 0.82, 0);
    torso.add(shoulder);

    const pauldron = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), barkArmorMat);
    pauldron.castShadow = true;
    shoulder.add(pauldron);

    const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.13, 0.62, 6), skinMat);
    upperArm.position.y = -0.31;
    upperArm.castShadow = true;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.62, 0);
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.11, 0.58, 6), barkArmorMat);
    forearm.position.y = -0.29;
    forearm.castShadow = true;
    elbow.add(forearm);

    const hand = new THREE.Group();
    hand.position.set(0, -0.58, 0.01);
    elbow.add(hand);

    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.19, 0.13), skinMat);
    palm.position.set(0, -0.095, 0.01);
    palm.castShadow = true;
    hand.add(palm);

    const knuckleGuard = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.075, 0.09), barkArmorMat);
    knuckleGuard.position.set(0, -0.15, -0.03);
    knuckleGuard.castShadow = true;
    hand.add(knuckleGuard);

    const isFlailHand = side === 1;
    const fingerXs = [-0.082, -0.028, 0.028, 0.082];
    for (let i = 0; i < fingerXs.length; i++) {
      const fingerPivot = new THREE.Group();
      fingerPivot.position.set(fingerXs[i], -0.185, 0.035);
      fingerPivot.rotation.x = isFlailHand ? -0.78 : -0.32;
      fingerPivot.rotation.z = isFlailHand ? 0 : (i - 1.5) * 0.06;

      const phalanx = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.12, 0.044), skinMat);
      phalanx.position.set(0, -0.06, 0);
      phalanx.castShadow = true;
      fingerPivot.add(phalanx);

      const claw = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.095, 4), hornMat);
      claw.position.set(0, -0.145, 0.018);
      claw.rotation.x = Math.PI - (isFlailHand ? 0.55 : 0.35);
      fingerPivot.add(claw);

      hand.add(fingerPivot);
    }

    const thumbPivot = new THREE.Group();
    thumbPivot.position.set(-side * 0.115, -0.1, 0.045);
    thumbPivot.rotation.set(isFlailHand ? -0.55 : -0.3, 0, side * (isFlailHand ? 0.62 : 0.42));

    const thumbSeg = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.105, 0.046), skinMat);
    thumbSeg.position.set(0, -0.05, 0);
    thumbPivot.add(thumbSeg);

    const thumbClaw = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.075, 4), hornMat);
    thumbClaw.position.set(0, -0.125, 0.012);
    thumbClaw.rotation.x = Math.PI - 0.35;
    thumbPivot.add(thumbClaw);

    hand.add(thumbPivot);

    return { shoulder, elbow };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // Heavy forged-iron wrist shackle + chain anchor on right forearm
  const wristShackle = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.042, 6, 10), rustIronMat);
  wristShackle.position.set(0, -0.54, 0);
  wristShackle.rotation.x = Math.PI * 0.5;
  rightArm.elbow.add(wristShackle);

  const chainAnchor = new THREE.Object3D();
  chainAnchor.position.set(0, -0.68, 0.08);
  rightArm.elbow.add(chainAnchor);

  // World-space chained Great-Flail (live articulated chain links + heavy crescent-iron timber head)
  const flailRoot = new THREE.Group();
  const flailHead = new THREE.Group();
  flailRoot.add(flailHead);

  const ironBladeMat = flatMat(0x555b62, { roughness: 0.42, metalness: 0.78 });
  const emberCrackMat = flatMat(0x2a1408, {
    emissive: 0xff6b22,
    emissiveIntensity: 1.5,
    roughness: 0.4,
  });

  const flailCore = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.16, 1.25, 7), beamMat);
  flailCore.position.y = 0.62;
  flailCore.castShadow = true;
  flailHead.add(flailCore);

  // Broad curved crescent iron cleaver fins on opposite sides of the oak weight
  for (const dir of [-1, 1] as const) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.48, 0.62), ironBladeMat);
    fin.position.set(0, 0.74, dir * 0.24);
    fin.rotation.x = dir * 0.16;
    fin.castShadow = true;
    flailHead.add(fin);

    const hornTip = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.55, 5), ironBladeMat);
    hornTip.position.set(0, 1.45, dir * 0.34);
    hornTip.rotation.x = dir * 0.52;
    flailHead.add(hornTip);
  }

  for (const cy of [0.16, 0.64, 1.08]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.23, 0.1, 7), rustIronMat);
    band.position.y = cy;
    flailHead.add(band);
  }
  const emberCore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.265, 0.265, 0.06, 7),
    emberCrackMat,
  );
  emberCore.position.y = 0.86;
  flailHead.add(emberCore);

  const weaponBase = new THREE.Object3D();
  weaponBase.position.set(0, -0.1, 0);
  flailHead.add(weaponBase);

  const weaponTip = new THREE.Object3D();
  weaponTip.position.set(0, 1.62, 0);
  flailHead.add(weaponTip);

  const chainLinks: THREE.Mesh[] = [];
  const linkGeo = createChainLinkGeometry();
  for (let i = 0; i < CHAIN_LINK_POOL_SIZE; i++) {
    const link = new THREE.Mesh(linkGeo, rustIronMat);
    link.castShadow = true;
    flailRoot.add(link);
    chainLinks.push(link);
  }

  // Heavy articulated tree-trunk legs with knee joints
  const makeLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.31, -0.1, 0);
    hips.add(hip);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.18, 0.66, 6), barkArmorMat);
    thigh.position.y = -0.33;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.64, 0);
    hip.add(knee);

    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.16, 0.64, 6), barkArmorMat);
    shin.position.y = -0.32;
    shin.castShadow = true;
    knee.add(shin);

    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.2, 0.46), peltMat);
    foot.position.set(0, -0.61, 0.1);
    foot.castShadow = true;
    knee.add(foot);

    // Forged iron & ember ankle/shin bands where Kurbads strikes
    const shinBand = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.175, 0.14, 7), rustIronMat);
    shinBand.position.y = -0.32;
    knee.add(shinBand);

    const emberBand = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.04, 7), shinEmberMat);
    emberBand.position.y = -0.22;
    knee.add(emberBand);

    return { hip, knee };
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  const dissolve = attachDissolve([root, flailRoot], {
    edgeColor: 0xff8c2b,
    sparkColor: 0xfff1b0,
    height: 2.8,
    noiseScale: 1.85,
  });

  const dissolveSampleNodes: THREE.Object3D[] = [
    hips,
    torso,
    headCenter,
    headLeft,
    headRight,
    leftArm.shoulder,
    leftArm.elbow,
    rightArm.shoulder,
    rightArm.elbow,
    leftLeg.knee,
    rightLeg.knee,
    flailHead,
    chainLinks[1],
    chainLinks[3],
    chainLinks[5],
  ];

  return {
    root,
    hips,
    torso,
    headCenter,
    headLeft,
    headRight,
    heads: {
      left: headLeft,
      right: headRight,
      center: headCenter,
    },
    headStumps: {
      left: leftPair.stump,
      right: rightPair.stump,
      center: centerPair.stump,
    },
    headScales: {
      left: sideSpec,
      right: sideSpec,
      center: centerSpec,
    },
    cauterizeEmberMat,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    chainAnchor,
    flailRoot,
    flailHead,
    chainLinks,
    weaponBase,
    weaponTip,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    eyeMeshes,
    headEyeMats: [centerEyeMat, leftEyeMat, rightEyeMat],
    shinEmberMat,
    phase2Aura,
    critWeakpoint,
    critFloorRing,
    critLight,
    critEmissiveMats,
    staggerOrbit,
    staggerSparks,
    hitFlashMaterials,
    dissolve,
    dissolveSampleNodes,
    _time: 0,
  };
}

/**
 * Restores Trīsgalvis's rig visibility, dissolve shader, eyes, and neutral joints on rematch/reset.
 */
export function resetTrisgalvisRigPose(rig: TrisgalvisRig): void {
  rig.dissolve.reset();
  rig.hips.position.set(0, 1.45, 0);
  rig.hips.rotation.set(0, 0, 0);
  rig.torso.rotation.set(0.14, 0, 0);
  rig.headCenter.rotation.set(0, 0, 0);
  rig.headLeft.rotation.set(0, 0.26, 0);
  rig.headRight.rotation.set(0, -0.26, 0);
  rig.headCenter.visible = true;
  rig.headLeft.visible = true;
  rig.headRight.visible = true;
  rig.headStumps.center.visible = false;
  rig.headStumps.left.visible = false;
  rig.headStumps.right.visible = false;
  rig.cauterizeEmberMat.emissiveIntensity = 2.2;
  rig.leftHip.rotation.set(0, 0, 0);
  rig.leftKnee.rotation.set(0, 0, 0);
  rig.rightHip.rotation.set(0, 0, 0);
  rig.rightKnee.rotation.set(0, 0, 0);
  rig.leftShoulder.rotation.set(0.15, 0, -0.28);
  rig.leftElbow.rotation.set(-0.35, 0, 0);
  rig.rightShoulder.rotation.set(-0.25, 0, 0.32);
  rig.rightElbow.rotation.set(-0.45, 0, 0);
  rig.critWeakpoint.visible = false;
  rig.critWeakpoint.rotation.set(0.225, 0, 0);
  rig.critFloorRing.visible = false;
  rig.critLight.intensity = 0;
  rig.staggerOrbit.visible = false;
  for (const mat of rig.hitFlashMaterials) {
    mat.emissiveIntensity = 0;
  }
  for (const mat of rig.headEyeMats) {
    mat.emissive.setHex(0xffaa33);
    mat.emissiveIntensity = 1.4;
  }
  rig.shinEmberMat.emissive.setHex(0xffaa33);
  rig.shinEmberMat.emissiveIntensity = 1.4;
}

/**
 * Updates Trīsgalvis's articulated pose and glowing eye telegraph tells.
 */
export function updateTrisgalvisPose(
  rig: TrisgalvisRig,
  state: TrisgalvisAnimState,
  phaseProgress: number,
  phase2: boolean,
  lookAngle: number,
  dt: number,
  flinchFactor = 0,
  flinchSide = 1,
  flinchIntensity = 1,
  playerInCritZone = false,
  deathVariant: TrisgalvisDeathVariant = 'kneel_collapse',
): void {
  rig._time += dt;
  const t = rig._time;

  // Eye intensity & color flare based on attack windup, Phase 2, and sequential death flicker
  let glow = phase2 ? 2.1 : 1.3;
  let colorHex = phase2 ? 0xff4518 : 0xffaa33;

  if (state === 'dormant') {
    glow = 0.55;
    colorHex = 0xbb6622;
  } else if (
    state === 'attack_sweep' ||
    state === 'attack_double_swipe' ||
    state === 'attack_lunge_crush' ||
    state === 'attack_chain_slam' ||
    state === 'attack_chain_combo'
  ) {
    if (phaseProgress < 0.45) {
      glow = 3.2;
      colorHex = 0xff6a1a;
    }
  } else if (state === 'attack_delayed_slam') {
    // Classic Souls late flash just before the delayed slam drops!
    if (phaseProgress > 0.35 && phaseProgress < 0.55) {
      glow = 4.2;
      colorHex = 0xff2c12;
    } else {
      glow = 2.4;
    }
  } else if (state === 'attack_colossal_drop') {
    if (phaseProgress > 0.34 && phaseProgress < 0.48) {
      glow = 4.8;
      colorHex = 0xff220c;
    } else {
      glow = 2.8;
      colorHex = 0xff5a18;
    }
  } else if (state === 'attack_ankle_stomp') {
    if (phaseProgress < 0.42) {
      glow = 3.8;
      colorHex = 0xff4512;
    }
  } else if (state === 'attack_jump_slam') {
    if (phaseProgress < 0.52) {
      glow = 4.2;
      colorHex = 0xff3010;
    } else {
      glow = 2.6;
      colorHex = 0xff5a18;
    }
  } else if (state === 'staggered') {
    glow = 0.25;
    colorHex = 0x775533;
  }

  if (state === 'dead') {
    const baseGlow = phase2 ? 2.0 : 1.4;
    const baseHex = phase2 ? 0xff521c : 0xff9a33;
    const flickerDim = (start: number, end: number, phaseShift: number): number => {
      if (phaseProgress <= start) return baseGlow;
      if (phaseProgress >= end) return 0;
      const u = (phaseProgress - start) / (end - start);
      const flick = 0.45 + 0.55 * Math.sin(t * 36 + phaseShift);
      return baseGlow * (1 - u) * flick;
    };
    const [centerMat, leftMat, rightMat] = rig.headEyeMats;
    leftMat.emissive.setHex(baseHex);
    leftMat.emissiveIntensity = flickerDim(0.12, 0.38, 0.0);
    rightMat.emissive.setHex(baseHex);
    rightMat.emissiveIntensity = flickerDim(0.28, 0.54, 2.1);
    centerMat.emissive.setHex(phaseProgress < 0.5 ? 0xff4518 : baseHex);
    centerMat.emissiveIntensity =
      phaseProgress < 0.5 ? baseGlow * 1.25 : flickerDim(0.5, 0.82, 4.3);
    rig.shinEmberMat.emissive.setHex(baseHex);
    rig.shinEmberMat.emissiveIntensity = flickerDim(0.35, 0.75, 1.2);
  } else {
    for (const eyeMat of rig.headEyeMats) {
      eyeMat.emissive.setHex(colorHex);
      eyeMat.emissiveIntensity = glow;
    }
    rig.shinEmberMat.emissive.setHex(colorHex);
    rig.shinEmberMat.emissiveIntensity = glow;
  }

  // Phase 2 ember aura, cauterized neck stump pulse, & posture-broken crit weakpoint beacon
  rig.cauterizeEmberMat.emissiveIntensity = state === 'dead' ? 0.6 : 1.9 + Math.sin(t * 9.5) * 0.55;
  const auraMat = rig.phase2Aura.material as THREE.MeshBasicMaterial;
  auraMat.opacity = phase2 && state !== 'dead' ? 0.14 + Math.sin(t * 7) * 0.05 : 0;
  rig.phase2Aura.rotation.y += dt * 0.9;

  if (state === 'staggered') {
    rig.critWeakpoint.visible = true;
    rig.critWeakpoint.rotation.set(0.225, 0, 0);
    rig.critFloorRing.visible = true;
    rig.staggerOrbit.visible = true;
    const freq = playerInCritZone ? 14 : 9;
    const pulse = Math.sin(t * freq);
    rig.critWeakpoint.scale.setScalar(
      (playerInCritZone ? 1.14 : 1.0) + pulse * (playerInCritZone ? 0.12 : 0.08),
    );
    rig.critFloorRing.scale.setScalar((playerInCritZone ? 1.14 : 1.0) + pulse * 0.08);
    rig.critFloorRing.rotation.y += dt * (playerInCritZone ? 2.4 : 1.2);
    rig.critLight.intensity = playerInCritZone ? 30 : 18 + pulse * 5;
    const op = playerInCritZone ? 0.88 + pulse * 0.1 : 0.66 + pulse * 0.22;
    const hex = playerInCritZone ? 0xfff3b0 : 0xffc247;
    for (const mat of rig.critEmissiveMats) {
      mat.opacity = op;
      mat.color.setHex(hex);
    }

    const sparkCount = rig.staggerSparks.length;
    for (let i = 0; i < sparkCount; i++) {
      const spark = rig.staggerSparks[i];
      const ang = t * 4.2 + (i / sparkCount) * Math.PI * 2;
      spark.position.set(
        Math.cos(ang) * 0.68,
        Math.sin(ang * 2 + t * 4.5) * 0.065,
        Math.sin(ang) * 0.48,
      );
      spark.scale.setScalar(0.8 + 0.38 * Math.sin(t * 14 + i * 1.9));
      spark.rotation.set(0, -ang + Math.PI * 0.5, Math.sin(t * 9 + i) * 0.55);
    }
  } else {
    rig.critWeakpoint.visible = false;
    rig.critFloorRing.visible = false;
    rig.staggerOrbit.visible = false;
    rig.critLight.intensity = 0;
    for (const mat of rig.critEmissiveMats) {
      mat.opacity = 0;
    }
  }

  // Defaults
  let hipsY = 1.45;
  let hipsRx = 0;
  let hipsRy = 0;
  let hipsRz = 0;
  let torsoRx = 0.14;
  let torsoRy = 0;
  let torsoRz = 0;
  let lShX = 0.15;
  let lShZ = -0.28;
  let lElX = -0.35;
  let rShX = -0.25;
  let rShZ = 0.32;
  let rElX = -0.45;
  let lHipX = 0;
  let lKneeX = 0;
  let rHipX = 0;
  let rKneeX = 0;

  let headCRx = 0;
  let headCRy = 0;
  let headCRz = 0;
  let headLRx = 0;
  let headLRy = 0.28;
  let headLRz = -0.08;
  let headRRx = 0;
  let headRRy = -0.28;
  let headRRz = 0.08;

  const isAttack = state.startsWith('attack_');
  const l = isAttack ? 28 : 12;

  if (state === 'dormant') {
    hipsY = 1.25;
    torsoRx = 0.38;
    rShX = -0.1;
  } else if (state === 'idle') {
    hipsY = 1.45 + Math.sin(t * 1.8) * 0.025;
    torsoRx = 0.14 + Math.sin(t * 1.8) * 0.02;
    rShX = -0.25 + Math.sin(t * 1.8) * 0.04;
  } else if (state === 'walk') {
    const walkFreq = phase2 ? 5.8 : 5.0;
    const s = Math.sin(t * walkFreq);
    hipsY = 1.43 + Math.abs(Math.cos(t * walkFreq)) * 0.06;
    torsoRx = 0.18;
    torsoRy = -s * 0.09;
    lHipX = s * 0.38;
    rHipX = -s * 0.38;
    lShX = -s * 0.25;
  } else if (state === 'attack_chain_slam') {
    // Windup whirl -> violent forward chain fling -> buried pause -> heavy two-shoulder yank
    if (phaseProgress < 0.3) {
      const k = phaseProgress / 0.3;
      torsoRy = -0.65 * k;
      torsoRx = -0.22 * k;
      rShX = -2.1 * k;
      rShZ = 0.65 * k;
      lShX = -0.7 * k;
    } else if (phaseProgress < 0.42) {
      const k = (phaseProgress - 0.3) / 0.12;
      hipsY = THREE.MathUtils.lerp(1.45, 1.28, k);
      torsoRx = THREE.MathUtils.lerp(-0.22, 0.56, k);
      torsoRy = THREE.MathUtils.lerp(-0.65, 0.35, k);
      rShX = THREE.MathUtils.lerp(-2.1, 0.25, k);
      rShZ = 0.28;
    } else if (phaseProgress < 0.6) {
      // Weapon anchored in earth
      hipsY = 1.28;
      torsoRx = 0.52;
      torsoRy = 0.28;
      rShX = -0.45;
      rElX = -0.15;
    } else if (phaseProgress < 0.88) {
      // Heavy backward heave yanking chain & sparks across the clearing floor
      const k = (phaseProgress - 0.6) / 0.28;
      hipsY = THREE.MathUtils.lerp(1.28, 1.52, k);
      torsoRx = THREE.MathUtils.lerp(0.52, -0.28, k);
      torsoRy = THREE.MathUtils.lerp(0.28, -0.58, k);
      rShX = THREE.MathUtils.lerp(-0.45, 0.45, k);
      rShZ = 0.62;
      lShX = -0.6;
    } else {
      const k = (phaseProgress - 0.88) / 0.12;
      hipsY = THREE.MathUtils.lerp(1.52, 1.45, k);
      torsoRx = THREE.MathUtils.lerp(-0.28, 0.14, k);
      torsoRy = THREE.MathUtils.lerp(-0.58, 0, k);
    }
  } else if (state === 'attack_chain_combo') {
    // Chain slam -> low crouched coil -> full-torso wide horizontal whip sweep
    if (phaseProgress < 0.28) {
      const k = phaseProgress / 0.28;
      torsoRy = -0.72 * k;
      rShX = -2.2 * k;
      rShZ = 0.72 * k;
    } else if (phaseProgress < 0.46) {
      hipsY = 1.28;
      torsoRx = 0.48;
      torsoRy = 0.32;
      rShX = -0.35;
      rElX = -0.15;
    } else if (phaseProgress < 0.7) {
      const k = (phaseProgress - 0.46) / 0.24;
      hipsY = 1.32;
      torsoRx = 0.24;
      torsoRy = THREE.MathUtils.lerp(0.55, -1.12, k);
      rShX = -0.85;
      rShZ = THREE.MathUtils.lerp(-0.45, 1.25, k);
      rElX = -0.1;
      lShZ = -0.85;
    } else {
      const k = (phaseProgress - 0.7) / 0.3;
      hipsY = THREE.MathUtils.lerp(1.32, 1.45, k);
      torsoRx = THREE.MathUtils.lerp(0.24, 0.14, k);
      torsoRy = THREE.MathUtils.lerp(-1.12, 0, k);
      rShZ = THREE.MathUtils.lerp(1.25, 0.32, k);
    }
  } else if (state === 'attack_sweep') {
    // Windup pull back -> wide 170° horizontal sweep
    if (phaseProgress < 0.42) {
      const k = phaseProgress / 0.42;
      torsoRy = -0.88 * k;
      rShX = -0.85 * k;
      rShZ = 1.15 * k;
    } else if (phaseProgress < 0.66) {
      const k = (phaseProgress - 0.42) / 0.24;
      torsoRy = THREE.MathUtils.lerp(-0.88, 1.05, k);
      torsoRx = 0.28;
      rShX = -0.45;
      rShZ = THREE.MathUtils.lerp(1.15, -1.05, k);
    } else {
      const k = (phaseProgress - 0.66) / 0.34;
      torsoRy = THREE.MathUtils.lerp(1.05, 0, k);
      rShZ = THREE.MathUtils.lerp(-1.05, 0.32, k);
    }
  } else if (state === 'attack_delayed_slam') {
    // Held overhead delayed slam (classic Souls panic-roll bait!)
    if (phaseProgress < 0.46) {
      const k = Math.min(1, phaseProgress / 0.24);
      hipsY = 1.54;
      torsoRx = -0.24 * k;
      rShX = -2.6 * k;
      lShX = -2.1 * k;
    } else if (phaseProgress < 0.6) {
      const k = (phaseProgress - 0.46) / 0.14;
      hipsY = 1.32;
      torsoRx = THREE.MathUtils.lerp(-0.24, 0.62, k);
      rShX = THREE.MathUtils.lerp(-2.6, 0.38, k);
      lShX = THREE.MathUtils.lerp(-2.1, 0.1, k);
    } else {
      // Heavy recovery stuck in the earth
      const k = (phaseProgress - 0.6) / 0.4;
      hipsY = THREE.MathUtils.lerp(1.32, 1.45, k);
      torsoRx = THREE.MathUtils.lerp(0.62, 0.14, k);
      rShX = THREE.MathUtils.lerp(0.38, -0.25, k);
      lShX = THREE.MathUtils.lerp(0.1, 0.15, k);
    }
  } else if (state === 'attack_colossal_drop') {
    // Golem-style colossal overhead slam + buried wrench-out punish window
    if (phaseProgress < 0.44) {
      const k = Math.min(1, phaseProgress / 0.25);
      hipsY = 1.45 + k * 0.16;
      torsoRx = -0.32 * k;
      rShX = -2.95 * k;
      lShX = -2.75 * k;
      lShZ = 0.22;
      rShZ = -0.22;
    } else if (phaseProgress < 0.52) {
      const k = (phaseProgress - 0.44) / 0.08;
      hipsY = THREE.MathUtils.lerp(1.61, 1.18, k);
      torsoRx = THREE.MathUtils.lerp(-0.32, 0.72, k);
      rShX = THREE.MathUtils.lerp(-2.95, 0.55, k);
      lShX = THREE.MathUtils.lerp(-2.75, 0.42, k);
    } else if (phaseProgress < 0.84) {
      // Weapon wedged deep in the earth — prime punish window
      hipsY = 1.18;
      torsoRx = 0.72;
      rShX = 0.55;
      lShX = 0.42;
    } else {
      // Heavy heave lifting flail back up
      const k = (phaseProgress - 0.84) / 0.16;
      hipsY = THREE.MathUtils.lerp(1.18, 1.45, k);
      torsoRx = THREE.MathUtils.lerp(0.72, 0.14, k);
      rShX = THREE.MathUtils.lerp(0.55, -0.25, k);
      lShX = THREE.MathUtils.lerp(0.42, 0.15, k);
    }
  } else if (state === 'attack_double_swipe') {
    if (phaseProgress < 0.32) {
      torsoRy = -0.75;
      rShZ = 1.0;
    } else if (phaseProgress < 0.48) {
      torsoRy = 0.85;
      rShZ = -0.85;
    } else if (phaseProgress < 0.68) {
      // Backhand coil
      torsoRy = 0.95;
      rShZ = -1.05;
      rShX = -0.8;
    } else if (phaseProgress < 0.84) {
      torsoRy = -0.9;
      rShZ = 1.05;
    } else {
      torsoRy = 0;
      rShZ = 0.32;
    }
  } else if (state === 'attack_lunge_crush') {
    // Airborne leap arc inspired by Dancing Lion pounce before crushing down
    if (phaseProgress < 0.25) {
      hipsY = 1.15;
      torsoRx = 0.4;
      rShX = -2.25;
      lShX = -1.7;
      lHipX = -0.45;
      rHipX = 0.35;
    } else if (phaseProgress < 0.56) {
      const airK = (phaseProgress - 0.25) / 0.31;
      hipsY = 1.45 + Math.sin(airK * Math.PI) * 1.35;
      torsoRx = THREE.MathUtils.lerp(0.25, -0.25, Math.sin(airK * Math.PI));
      rShX = -2.7;
      lShX = -2.2;
      lHipX = -0.65;
      rHipX = -0.45;
    } else if (phaseProgress < 0.72) {
      hipsY = 1.25;
      torsoRx = 0.65;
      rShX = 0.42;
      lShX = 0.15;
    } else {
      const k = (phaseProgress - 0.72) / 0.28;
      hipsY = THREE.MathUtils.lerp(1.25, 1.45, k);
      torsoRx = THREE.MathUtils.lerp(0.65, 0.14, k);
      rShX = THREE.MathUtils.lerp(0.42, -0.25, k);
    }
  } else if (state === 'attack_jump_slam') {
    if (phaseProgress < 0.205) {
      const k = phaseProgress / 0.205;
      hipsY = THREE.MathUtils.lerp(1.45, 0.96, k);
      torsoRx = THREE.MathUtils.lerp(0.14, 0.52, k);
      lHipX = -0.78 * k;
      lKneeX = 1.12 * k;
      rHipX = -0.62 * k;
      rKneeX = 1.02 * k;
      rShX = THREE.MathUtils.lerp(-0.25, 0.45, k);
      rShZ = THREE.MathUtils.lerp(0.32, 0.72, k);
      lShX = THREE.MathUtils.lerp(0.15, 0.55, k);
      lShZ = THREE.MathUtils.lerp(-0.28, -0.62, k);
    } else if (phaseProgress < 0.43) {
      const k = (phaseProgress - 0.205) / 0.225;
      const e = easeOutCubic(k);
      hipsY = THREE.MathUtils.lerp(1.25, 1.56, e);
      torsoRx = THREE.MathUtils.lerp(0.3, -0.34, e);
      rShX = THREE.MathUtils.lerp(0.45, -2.88, e);
      lShX = THREE.MathUtils.lerp(0.55, -2.45, e);
      rShZ = 0.24;
      lShZ = -0.24;
      lHipX = -0.72 * k;
      lKneeX = 0.95 * k;
      rHipX = -0.28 * k;
      rKneeX = 0.48 * k;
    } else if (phaseProgress < 0.53) {
      const k = (phaseProgress - 0.43) / 0.1;
      hipsY = THREE.MathUtils.lerp(1.56, 1.14, k);
      torsoRx = THREE.MathUtils.lerp(-0.34, 0.68, k);
      rShX = THREE.MathUtils.lerp(-2.88, 0.52, k);
      lShX = THREE.MathUtils.lerp(-2.45, 0.38, k);
      lHipX = THREE.MathUtils.lerp(-0.72, -0.58, k);
      lKneeX = THREE.MathUtils.lerp(0.95, 0.88, k);
      rHipX = THREE.MathUtils.lerp(-0.28, -0.46, k);
      rKneeX = THREE.MathUtils.lerp(0.48, 0.78, k);
    } else if (phaseProgress < 0.82) {
      hipsY = 1.08;
      torsoRx = 0.68;
      rShX = 0.52;
      lShX = 0.38;
      lHipX = -0.58;
      lKneeX = 0.88;
      rHipX = -0.46;
      rKneeX = 0.78;
    } else {
      const k = (phaseProgress - 0.82) / 0.18;
      hipsY = THREE.MathUtils.lerp(1.08, 1.45, k);
      torsoRx = THREE.MathUtils.lerp(0.68, 0.14, k);
      rShX = THREE.MathUtils.lerp(0.52, -0.25, k);
      lShX = THREE.MathUtils.lerp(0.38, 0.15, k);
      lHipX = THREE.MathUtils.lerp(-0.58, 0, k);
      lKneeX = THREE.MathUtils.lerp(0.88, 0, k);
      rHipX = THREE.MathUtils.lerp(-0.46, 0, k);
      rKneeX = THREE.MathUtils.lerp(0.78, 0, k);
    }
  } else if (state === 'attack_ankle_stomp') {
    if (phaseProgress < 0.38) {
      const k = phaseProgress / 0.38;
      hipsY = 1.45 + 0.14 * k;
      torsoRx = -0.18 * k;
      rHipX = -1.25 * k;
      lShZ = -0.28 - 0.38 * k;
      rShZ = 0.32 + 0.34 * k;
      rShX = -0.55;
    } else if (phaseProgress < 0.54) {
      const k = (phaseProgress - 0.38) / 0.16;
      hipsY = THREE.MathUtils.lerp(1.59, 1.24, k);
      torsoRx = THREE.MathUtils.lerp(-0.18, 0.32, k);
      rHipX = THREE.MathUtils.lerp(-1.25, 0.25, k);
    } else {
      const k = (phaseProgress - 0.54) / 0.46;
      hipsY = THREE.MathUtils.lerp(1.24, 1.45, k);
      torsoRx = THREE.MathUtils.lerp(0.32, 0.14, k);
      rHipX = THREE.MathUtils.lerp(0.25, 0, k);
    }
  } else if (state === 'phase2_roar') {
    hipsY = 1.48;
    torsoRx = -0.35;
    rShZ = 1.1;
    lShZ = -1.1;
    rShX = -0.6;
    lShX = -0.6;
  } else if (state === 'staggered') {
    hipsY = 0.72;
    torsoRx = 0.82;
    lHipX = -0.12;
    lKneeX = 1.5;
    rHipX = -1.05;
    rKneeX = 1.15;
    rShX = 0.35;
    lShX = 0.35;
  } else if (state === 'dead') {
    if (deathVariant === 'crit_execution') {
      // Wrenched back upright from kneeling -> hollow sideways slump -> heavy back-side topple
      if (phaseProgress < 0.32) {
        const k = easeOutCubic(phaseProgress / 0.32);
        hipsY = THREE.MathUtils.lerp(0.72, 0.76, k);
        torsoRx = THREE.MathUtils.lerp(0.75, -0.48, k);
        lHipX = -0.14;
        lKneeX = 1.5;
        rHipX = -0.14;
        rKneeX = 1.5;
        lShX = THREE.MathUtils.lerp(0.3, -0.55, k);
        lShZ = THREE.MathUtils.lerp(-0.35, -1.08, k);
        rShX = THREE.MathUtils.lerp(0.3, -0.55, k);
        rShZ = THREE.MathUtils.lerp(0.35, 1.08, k);
        headCRx = THREE.MathUtils.lerp(0.35, -0.62, k);
        headLRx = -0.48 * k;
        headLRz = -0.32 * k;
        headRRx = -0.48 * k;
        headRRz = 0.32 * k;
      } else if (phaseProgress < 0.6) {
        const k = (phaseProgress - 0.32) / 0.28;
        hipsY = THREE.MathUtils.lerp(0.76, 0.68, k);
        hipsRz = -0.26 * k;
        torsoRx = THREE.MathUtils.lerp(-0.48, 0.18, k);
        torsoRz = -0.18 * k;
        lHipX = -0.14;
        lKneeX = 1.5;
        rHipX = -0.14;
        rKneeX = 1.5;
        lShX = THREE.MathUtils.lerp(-0.55, 0.25, k);
        lShZ = THREE.MathUtils.lerp(-1.08, -0.65, k);
        rShX = THREE.MathUtils.lerp(-0.55, 0.2, k);
        rShZ = THREE.MathUtils.lerp(1.08, 0.65, k);
        headCRx = THREE.MathUtils.lerp(-0.62, 0.58, k);
        headLRx = 0.62 * k;
        headLRz = -0.36;
        headRRx = 0.54 * k;
        headRRz = 0.36;
      } else {
        const k = easeOutExpo((phaseProgress - 0.6) / 0.4);
        hipsY = THREE.MathUtils.lerp(0.68, 0.38, k);
        hipsRx = THREE.MathUtils.lerp(0, -Math.PI * 0.46, k);
        hipsRz = THREE.MathUtils.lerp(-0.26, -0.38, k);
        hipsRy = -0.22 * k;
        torsoRx = THREE.MathUtils.lerp(0.18, 0.08, k);
        torsoRz = -0.1;
        lHipX = THREE.MathUtils.lerp(-0.14, -0.25, k);
        lKneeX = THREE.MathUtils.lerp(1.5, 0.45, k);
        rHipX = THREE.MathUtils.lerp(-0.14, -0.18, k);
        rKneeX = THREE.MathUtils.lerp(1.5, 0.45, k);
        lShX = THREE.MathUtils.lerp(0.25, -0.25, k);
        lShZ = THREE.MathUtils.lerp(-0.65, -1.18, k);
        rShX = THREE.MathUtils.lerp(0.2, -0.2, k);
        rShZ = THREE.MathUtils.lerp(0.65, 1.15, k);
        headCRx = THREE.MathUtils.lerp(0.58, 0.14, k);
        headCRy = 0.3 * k;
        headLRx = 0.22;
        headLRz = -0.45;
        headRRx = 0.18;
        headRRz = 0.42;
      }
    } else if (deathVariant === 'heavy_topple') {
      // Staggered off balance -> asymmetric knee buckle -> felled-oak backward crash
      if (phaseProgress < 0.28) {
        const k = easeOutCubic(phaseProgress / 0.28);
        hipsY = THREE.MathUtils.lerp(1.45, 1.28, k);
        hipsRx = -0.22 * k;
        torsoRx = -0.35 * k;
        torsoRy = flinchSide * 0.52 * k;
        lHipX = -0.28 * k;
        lKneeX = 0.35 * k;
        rHipX = 0.24 * k;
        rKneeX = 0.3 * k;
        lShX = -0.65 * k;
        lShZ = -0.95 * k;
        rShX = -0.55 * k;
        rShZ = 0.95 * k;
        headCRx = -0.45 * k;
        headLRx = -0.3 * k;
        headRRx = -0.35 * k;
      } else if (phaseProgress < 0.56) {
        const k = easeOutCubic((phaseProgress - 0.28) / 0.28);
        hipsY = THREE.MathUtils.lerp(1.28, 0.88, k);
        hipsRx = THREE.MathUtils.lerp(-0.22, -0.1, k);
        hipsRz = flinchSide * 0.22 * k;
        torsoRx = THREE.MathUtils.lerp(-0.35, 0.28, k);
        torsoRy = flinchSide * 0.32;
        lHipX = THREE.MathUtils.lerp(-0.28, -0.55, k);
        lKneeX = THREE.MathUtils.lerp(0.35, 0.65, k);
        rHipX = THREE.MathUtils.lerp(0.24, -0.12, k);
        rKneeX = THREE.MathUtils.lerp(0.3, 1.38, k);
        lShX = THREE.MathUtils.lerp(-0.65, 0.2, k);
        lShZ = THREE.MathUtils.lerp(-0.95, -0.55, k);
        rShX = THREE.MathUtils.lerp(-0.55, 0.15, k);
        rShZ = THREE.MathUtils.lerp(0.95, 0.55, k);
        headCRx = THREE.MathUtils.lerp(-0.45, 0.42, k);
        headLRx = 0.52 * k;
        headRRx = 0.48 * k;
      } else {
        const k = easeOutExpo((phaseProgress - 0.56) / 0.44);
        hipsY = THREE.MathUtils.lerp(0.88, 0.38, k);
        hipsRx = THREE.MathUtils.lerp(-0.1, -Math.PI * 0.48, k);
        hipsRz = flinchSide * THREE.MathUtils.lerp(0.22, 0.32, k);
        hipsRy = flinchSide * 0.2 * k;
        torsoRx = THREE.MathUtils.lerp(0.28, 0.18, k);
        torsoRy = flinchSide * THREE.MathUtils.lerp(0.32, 0.1, k);
        lHipX = THREE.MathUtils.lerp(-0.55, -0.2, k);
        lKneeX = THREE.MathUtils.lerp(0.65, 0.25, k);
        rHipX = THREE.MathUtils.lerp(-0.12, -0.15, k);
        rKneeX = THREE.MathUtils.lerp(1.38, 0.25, k);
        lShX = THREE.MathUtils.lerp(0.2, -0.25, k);
        lShZ = THREE.MathUtils.lerp(-0.55, -1.15, k);
        rShX = THREE.MathUtils.lerp(0.15, -0.2, k);
        rShZ = THREE.MathUtils.lerp(0.55, 1.15, k);
        headCRx = THREE.MathUtils.lerp(0.42, 0.16, k);
        headLRx = 0.24;
        headLRz = -0.35;
        headRRx = 0.22;
        headRRz = 0.35;
      }
    } else {
      // 'kneel_collapse': mortal convulsion -> crash onto both knees -> tragic sway -> forward-side collapse
      if (phaseProgress < 0.26) {
        const k = easeOutCubic(phaseProgress / 0.26);
        const shudder = Math.sin(t * 28) * 0.045;
        hipsY = THREE.MathUtils.lerp(1.45, 1.24, k);
        torsoRx = THREE.MathUtils.lerp(0.14, -0.24, k) + shudder;
        torsoRz = shudder * 1.4;
        lHipX = -0.18 * k;
        rHipX = 0.15 * k;
        lKneeX = 0.38 * k;
        rKneeX = 0.28 * k;
        lShX = -0.45 * k;
        lShZ = -0.78 * k;
        rShX = -0.35 * k;
        rShZ = 0.85 * k;
        headCRx = -0.38 * k;
        headLRx = -0.22 * k;
        headLRz = -0.25 * k;
        headRRx = -0.3 * k;
        headRRz = 0.25 * k;
      } else if (phaseProgress < 0.54) {
        const k = easeOutCubic((phaseProgress - 0.26) / 0.28);
        hipsY = THREE.MathUtils.lerp(1.24, 0.72, k);
        hipsRx = 0.08 * k;
        torsoRx = THREE.MathUtils.lerp(-0.24, 0.68, k);
        lHipX = THREE.MathUtils.lerp(-0.18, -0.16, k);
        rHipX = THREE.MathUtils.lerp(0.15, -0.12, k);
        lKneeX = THREE.MathUtils.lerp(0.38, 1.52, k);
        rKneeX = THREE.MathUtils.lerp(0.28, 1.52, k);
        lShX = THREE.MathUtils.lerp(-0.45, 0.35, k);
        lShZ = THREE.MathUtils.lerp(-0.78, -0.35, k);
        lElX = -0.15;
        rShX = THREE.MathUtils.lerp(-0.35, 0.28, k);
        rShZ = THREE.MathUtils.lerp(0.85, 0.45, k);
        headCRx = THREE.MathUtils.lerp(-0.38, 0.55, k);
        headLRx = 0.72 * k;
        headLRz = -0.34;
        headRRx = 0.68 * k;
        headRRz = 0.34;
      } else if (phaseProgress < 0.74) {
        const k = (phaseProgress - 0.54) / 0.2;
        const sway = Math.sin(k * Math.PI * 1.4) * 0.1;
        hipsY = THREE.MathUtils.lerp(0.72, 0.68, k);
        hipsRx = 0.12;
        torsoRx = THREE.MathUtils.lerp(0.68, 0.54, k);
        torsoRz = sway;
        lHipX = -0.16;
        rHipX = -0.12;
        lKneeX = 1.52;
        rKneeX = 1.52;
        lShX = 0.35;
        lShZ = -0.35;
        rShX = 0.28;
        rShZ = 0.45;
        // Center head briefly lifts in disbelief before bowing
        headCRx = THREE.MathUtils.lerp(0.55, 0.16, Math.sin(k * Math.PI));
        headLRx = 0.78;
        headLRz = -0.4;
        headRRx = 0.76;
        headRRz = 0.4;
      } else {
        const k = easeOutExpo((phaseProgress - 0.74) / 0.26);
        hipsY = THREE.MathUtils.lerp(0.68, 0.36, k);
        hipsRx = THREE.MathUtils.lerp(0.12, Math.PI * 0.45, k);
        hipsRy = 0.25 * k;
        hipsRz = 0.42 * k;
        torsoRx = THREE.MathUtils.lerp(0.54, 0.16, k);
        torsoRz = 0.14 * k;
        lHipX = -0.2;
        rHipX = -0.15;
        lKneeX = THREE.MathUtils.lerp(1.52, 0.35, k);
        rKneeX = THREE.MathUtils.lerp(1.52, 0.35, k);
        lShX = THREE.MathUtils.lerp(0.35, -0.45, k);
        lShZ = THREE.MathUtils.lerp(-0.35, -1.08, k);
        rShX = THREE.MathUtils.lerp(0.28, -0.35, k);
        rShZ = THREE.MathUtils.lerp(0.45, 1.05, k);
        headCRx = THREE.MathUtils.lerp(0.55, 0.24, k);
        headCRy = -0.38 * k;
        headLRx = 0.35;
        headLRz = -0.46;
        headRRx = 0.32;
        headRRz = 0.46;
      }
    }
  }

  // Independent head tracking + subtle unsettling twitch (suppressed when dead)
  const bodyLambda = state === 'dead' ? 9 : l;
  if (state === 'dead') {
    dampEuler(rig.headCenter.rotation, headCRx, headCRy, headCRz, bodyLambda, dt);
    dampEuler(rig.headLeft.rotation, headLRx, headLRy, headLRz, bodyLambda, dt);
    dampEuler(rig.headRight.rotation, headRRx, headRRy, headRRz, bodyLambda, dt);
  } else {
    const clampedLook = THREE.MathUtils.clamp(lookAngle, -0.75, 0.75);
    const twitchL = Math.sin(t * 2.9) * 0.08;
    const twitchR = Math.cos(t * 2.4) * 0.08;
    const headLift = state === 'phase2_roar' ? -0.55 : state === 'staggered' ? 0.38 : 0;

    dampEuler(rig.headCenter.rotation, headLift, clampedLook, 0, l, dt);
    dampEuler(
      rig.headLeft.rotation,
      headLift + twitchL * 0.5,
      0.28 + clampedLook * 0.7 + twitchL,
      -0.08,
      l,
      dt,
    );
    dampEuler(
      rig.headRight.rotation,
      headLift + twitchR * 0.5,
      -0.28 + clampedLook * 0.7 + twitchR,
      0.08,
      l,
      dt,
    );
  }

  const flinch = flinchFactor > 0 ? Math.sin(flinchFactor * Math.PI) * flinchIntensity : 0;

  rig.hips.position.y = damp(rig.hips.position.y, hipsY, bodyLambda, dt);
  dampEuler(rig.hips.rotation, hipsRx, hipsRy, hipsRz, bodyLambda, dt);
  dampEuler(rig.torso.rotation, torsoRx, torsoRy, torsoRz, bodyLambda, dt);
  dampEuler(rig.leftShoulder.rotation, lShX, 0, lShZ, bodyLambda, dt);
  dampEuler(rig.leftElbow.rotation, lElX, 0, 0, bodyLambda, dt);
  dampEuler(rig.rightShoulder.rotation, rShX, 0, rShZ, bodyLambda, dt);
  dampEuler(rig.rightElbow.rotation, rElX, 0, 0, bodyLambda, dt);
  dampEuler(rig.leftHip.rotation, lHipX, 0, 0, bodyLambda, dt);
  dampEuler(rig.leftKnee.rotation, lKneeX, 0, 0, bodyLambda, dt);
  dampEuler(rig.rightHip.rotation, rHipX, 0, 0, bodyLambda, dt);
  dampEuler(rig.rightKnee.rotation, rKneeX, 0, 0, bodyLambda, dt);

  // Direct additive hit jolt after damping so impacts visibly snap the colossus back
  if (flinch > 0.001) {
    rig.torso.rotation.x -= flinch * 0.34;
    rig.torso.rotation.y += flinchSide * flinch * 0.28;
    rig.torso.rotation.z += flinchSide * flinch * 0.14;
    rig.headCenter.rotation.x -= flinch * 0.55;
    rig.headCenter.rotation.y += flinchSide * flinch * 0.25;
    rig.headLeft.rotation.x -= flinch * 0.44;
    rig.headLeft.rotation.z += flinchSide * flinch * 0.22;
    rig.headRight.rotation.x -= flinch * 0.44;
    rig.headRight.rotation.z += flinchSide * flinch * 0.22;
    rig.leftShoulder.rotation.z -= flinch * 0.22;
    rig.rightShoulder.rotation.z += flinch * 0.22;
  }
}

/**
 * Updates Trīsgalvis's world-space chained great-flail head orientation & interlocking iron chain links.
 */
export function updateTrisgalvisFlail(
  rig: TrisgalvisRig,
  headWorldPos: THREE.Vector3,
  headDir: THREE.Vector3,
  sagAmount: number,
  embedded = false,
): void {
  rig.root.updateMatrixWorld(true);
  rig.chainAnchor.getWorldPosition(_flailStart);

  rig.flailHead.position.copy(headWorldPos);
  if (embedded) {
    rig.flailHead.rotation.set(Math.PI * 0.85, Math.atan2(headDir.x, headDir.z), 0, 'YXZ');
  } else {
    _flailLook.copy(headDir);
    if (_flailLook.lengthSq() < 0.0001) _flailLook.set(0, -1, 0);
    _flailLook.normalize();
    _flailQuat.setFromUnitVectors(_flailUp, _flailLook);
    rig.flailHead.quaternion.copy(_flailQuat);
  }

  let arcLength = 0;
  const arcSamples = 8;
  sampleFlailChainPoint(_flailStart, headWorldPos, sagAmount, 0, _flailPrev);
  for (let s = 1; s <= arcSamples; s++) {
    sampleFlailChainPoint(_flailStart, headWorldPos, sagAmount, s / arcSamples, _flailNext);
    arcLength += _flailPrev.distanceTo(_flailNext);
    _flailPrev.copy(_flailNext);
  }

  const poolSize = rig.chainLinks.length;
  const activeCount = Math.max(1, Math.min(poolSize, Math.ceil(arcLength / CHAIN_LINK_PITCH)));
  const step = 1 / activeCount;

  for (let i = 0; i < poolSize; i++) {
    const link = rig.chainLinks[i];
    if (i >= activeCount) {
      link.visible = false;
      link.position.copy(_flailStart);
      continue;
    }

    link.visible = true;
    const u = (i + 0.5) * step;
    const uPrev = Math.max(0, u - 0.5 * step);
    const uNext = Math.min(1, u + 0.5 * step);

    sampleFlailChainPoint(_flailStart, headWorldPos, sagAmount, u, _flailPos);
    sampleFlailChainPoint(_flailStart, headWorldPos, sagAmount, uPrev, _flailPrev);
    sampleFlailChainPoint(_flailStart, headWorldPos, sagAmount, uNext, _flailNext);

    link.position.copy(_flailPos);
    _flailLook.subVectors(_flailNext, _flailPrev);
    if (_flailLook.lengthSq() < 1e-6) {
      _flailLook.set(0, 1, 0);
    } else {
      _flailLook.normalize();
    }

    const refUp = Math.abs(_flailLook.y) > 0.92 ? _flailAltUp : _flailUp;
    _flailNext.copy(_flailPos).add(_flailLook);
    _flailMat.lookAt(_flailPos, _flailNext, refUp);
    link.quaternion.setFromRotationMatrix(_flailMat);
    if (i % 2 === 1) {
      link.rotateZ(Math.PI * 0.5);
    }
  }
}
