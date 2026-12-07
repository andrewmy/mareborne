import * as THREE from 'three';
import { attachDissolve, type DissolveHandle } from './dissolveMaterial.ts';
import type { KurbadsDeathVariant } from '../combat/deathChoreography.ts';
import {
  createDarkWoolTexture,
  createLielvardeBeltTexture,
  createLinenTexture,
  createWeatheredOakTexture,
} from './textures.ts';

export type KurbadsAnimState =
  | 'idle'
  | 'move'
  | 'sprint'
  | 'roll'
  | 'jump'
  | 'attack_jump_light'
  | 'attack_jump_heavy'
  | 'attack_dash'
  | 'attack_light_1'
  | 'attack_light_2'
  | 'attack_light_3'
  | 'attack_heavy'
  | 'attack_crit'
  | 'guard'
  | 'guard_break'
  | 'heal'
  | 'mare_call'
  | 'hitstun'
  | 'knockdown'
  | 'dead';

export interface KurbadsRig {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  weaponPivot: THREE.Group;
  weaponBase: THREE.Object3D;
  weaponTip: THREE.Object3D;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  cloakPivot: THREE.Group;
  cloakMid: THREE.Group;
  cloakTail: THREE.Group;
  emberAura: THREE.Mesh;
  flaskMesh: THREE.Mesh;
  hitFlashMaterials: THREE.MeshStandardMaterial[];
  dissolve: DissolveHandle;
  dissolveSampleNodes: THREE.Object3D[];
  _time: number;
  _stridePhase: number;
  _lastStepHalf: number;
}

const ARM_L1 = 0.31;
const ARM_L2 = 0.3;
const RIGHT_GRIP_LOCAL = new THREE.Vector3(0, 0.11, 0);
const LEFT_GRIP_LOCAL = new THREE.Vector3(0, -0.11, 0);

// Reusable scratch objects for zero-allocation per-frame arm IK and 1H attachment
const _ikVec = new THREE.Vector3();
const _ikDir = new THREE.Vector3();
const _ikBend = new THREE.Vector3();
const _ikElbow = new THREE.Vector3();
const _ikUDir = new THREE.Vector3();
const _ikFDir = new THREE.Vector3();
const _ikXAxis = new THREE.Vector3();
const _ikYAxis = new THREE.Vector3();
const _ikZAxis = new THREE.Vector3();
const _ikMat = new THREE.Matrix4();

const _targetR = new THREE.Vector3();
const _targetL = new THREE.Vector3();
const _handOffsetMat = new THREE.Matrix4().makeTranslation(0, -0.3, 0.02);
const _wpWorldMat = new THREE.Matrix4();
const _wpLocalQuat = new THREE.Quaternion();
const _wpLocalEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _wpDummyScale = new THREE.Vector3();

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
    roughness: options.roughness ?? 0.85,
    metalness: options.metalness ?? 0.08,
    emissive: options.emissive ?? 0x000000,
    emissiveIntensity: options.emissiveIntensity ?? 0,
    flatShading: true,
  });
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

/**
 * Analytical 2-bone arm IK in torso-local space so both hands stay locked to the vāle grip.
 */
function solveArmIK(
  shoulder: THREE.Group,
  elbow: THREE.Group,
  targetInTorso: THREE.Vector3,
  poleDirInTorso: THREE.Vector3,
): void {
  _ikVec.subVectors(targetInTorso, shoulder.position);
  const rawDist = _ikVec.length();
  const maxReach = ARM_L1 + ARM_L2 - 0.004;
  const dist = THREE.MathUtils.clamp(rawDist, 0.08, maxReach);

  if (rawDist > 0.0001) {
    _ikDir.copy(_ikVec).divideScalar(rawDist);
  } else {
    _ikDir.set(0, -1, 0);
  }

  // Law of cosines for upper-arm elevation from straight line
  const cosAlpha = THREE.MathUtils.clamp(
    (ARM_L1 * ARM_L1 + dist * dist - ARM_L2 * ARM_L2) / (2 * ARM_L1 * dist),
    -1,
    1,
  );
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  // Project pole vector perpendicular to shoulder->target axis
  _ikBend.copy(poleDirInTorso).addScaledVector(_ikDir, -poleDirInTorso.dot(_ikDir));
  if (_ikBend.lengthSq() < 1e-5) {
    _ikBend.set(0, 0, -1).addScaledVector(_ikDir, _ikDir.z);
    if (_ikBend.lengthSq() < 1e-5) {
      _ikBend.set(1, 0, 0);
    }
  }
  _ikBend.normalize();

  // Joint positions in torso space
  _ikElbow
    .copy(shoulder.position)
    .addScaledVector(_ikDir, ARM_L1 * cosAlpha)
    .addScaledVector(_ikBend, ARM_L1 * sinAlpha);

  _ikUDir.subVectors(_ikElbow, shoulder.position).normalize();
  _ikFDir.subVectors(targetInTorso, _ikElbow);
  if (_ikFDir.lengthSq() < 1e-6) {
    _ikFDir.copy(_ikUDir);
  } else {
    _ikFDir.normalize();
  }

  // Shoulder bone points down -Y; negative elbow.x bends forearm toward +Z
  _ikYAxis.copy(_ikUDir).negate();
  _ikZAxis.copy(_ikFDir).addScaledVector(_ikUDir, -_ikFDir.dot(_ikUDir));
  if (_ikZAxis.lengthSq() < 1e-5) {
    _ikZAxis.copy(_ikBend).negate().addScaledVector(_ikUDir, _ikBend.dot(_ikUDir));
  }
  if (_ikZAxis.lengthSq() < 1e-5) {
    _ikZAxis.set(0, 0, 1);
  } else {
    _ikZAxis.normalize();
  }
  _ikXAxis.crossVectors(_ikYAxis, _ikZAxis).normalize();
  _ikZAxis.crossVectors(_ikXAxis, _ikYAxis).normalize();

  _ikMat.makeBasis(_ikXAxis, _ikYAxis, _ikZAxis);
  shoulder.quaternion.setFromRotationMatrix(_ikMat);

  const elbowDot = THREE.MathUtils.clamp(_ikUDir.dot(_ikFDir), -1, 1);
  elbow.rotation.set(-Math.acos(elbowDot), 0, 0);
}

/**
 * Attaches the vāle strictly to Kurbads's right hand during single-handed states (sprint, roll, heal, etc.)
 * so the left arm moves independently without phantom weapon coupling.
 */
function attachWeaponToRightHand(rig: KurbadsRig, wpX: number, wpY: number, wpZ: number): void {
  rig.rightShoulder.updateMatrix();
  rig.rightElbow.updateMatrix();
  _wpWorldMat.multiplyMatrices(rig.rightShoulder.matrix, rig.rightElbow.matrix);
  _wpWorldMat.multiply(_handOffsetMat);
  _wpWorldMat.decompose(rig.weaponPivot.position, rig.weaponPivot.quaternion, _wpDummyScale);

  _wpLocalEuler.set(wpX, wpY, wpZ, 'YXZ');
  _wpLocalQuat.setFromEuler(_wpLocalEuler);
  rig.weaponPivot.quaternion.multiply(_wpLocalQuat);
}

/**
 * Builds Kurbads (~1.88m stylized low-poly Latvian folkloric hero) with articulated joints,
 * oat-linen krekls, Lielvārdes josta belt, charcoal villaine cloak + pakavsakta brooch,
 * leg wraps (kājauti), pastalas, and heavy iron-bound oak vāle.
 */
export function createKurbadsRig(): KurbadsRig {
  const linenTex = createLinenTexture();
  const beltTex = createLielvardeBeltTexture();
  const woolTex = createDarkWoolTexture();
  const oakTex = createWeatheredOakTexture();

  const linenMat = flatMat(0xefe6d2, { map: linenTex, roughness: 0.92 });
  const beltMat = flatMat(0xffffff, { map: beltTex, roughness: 0.85 });
  const woolMat = flatMat(0x3a3e47, { map: woolTex, roughness: 0.94 });
  const trouserMat = flatMat(0x3d352e, { roughness: 0.9 });
  const skinMat = flatMat(0xd6ae8c, { roughness: 0.78 });
  const hairMat = flatMat(0x7d6245, { roughness: 0.88 });
  const bronzeMat = flatMat(0xc0954d, { roughness: 0.36, metalness: 0.78 });
  const ironMat = flatMat(0x3a3e44, { roughness: 0.45, metalness: 0.76 });
  const leatherMat = flatMat(0x4b2a1d, { roughness: 0.82 });
  const crimsonMat = flatMat(0x9a1f1b, { roughness: 0.8 });
  const oakMat = flatMat(0x614834, { map: oakTex, roughness: 0.86 });

  const hitFlashMaterials = [linenMat, woolMat, skinMat, oakMat];

  const root = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = 0.94;
  root.add(hips);

  // Pelvis / Tunic skirt
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.27, 0.34, 7), linenMat);
  skirt.position.y = -0.04;
  skirt.castShadow = true;
  hips.add(skirt);

  // Crimson Lielvārde hem band on tunic skirt
  const hemBand = new THREE.Mesh(new THREE.CylinderGeometry(0.258, 0.272, 0.055, 7), beltMat);
  hemBand.position.y = -0.19;
  hips.add(hemBand);

  // Lielvārdes josta (wide woven waist belt)
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.228, 0.232, 0.13, 8), beltMat);
  belt.position.y = 0.11;
  belt.castShadow = true;
  hips.add(belt);

  // Herbal flask on anatomical left hip (+X when facing +Z)
  const flaskMesh = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.085, 0),
    flatMat(0x557554, { roughness: 0.55 }),
  );
  flaskMesh.position.set(0.24, 0.04, 0.08);
  flaskMesh.scale.set(0.85, 1.15, 0.85);
  hips.add(flaskMesh);

  // Torso
  const torso = new THREE.Group();
  torso.position.y = 0.14;
  torso.rotation.order = 'YXZ';
  hips.add(torso);

  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.21, 0.46, 7), linenMat);
  chest.position.y = 0.23;
  chest.scale.set(1.16, 1, 0.82);
  chest.castShadow = true;
  torso.add(chest);

  // Villaine shoulder mantle + Bronze horseshoe brooch (pakavsakta)
  const shoulderMantle = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.35, 0.14, 7), woolMat);
  shoulderMantle.position.y = 0.41;
  shoulderMantle.scale.set(1.14, 1, 0.86);
  shoulderMantle.castShadow = true;
  torso.add(shoulderMantle);

  const brooch = new THREE.Mesh(
    new THREE.TorusGeometry(0.045, 0.012, 5, 10, Math.PI * 1.65),
    bronzeMat,
  );
  brooch.position.set(0.04, 0.39, 0.25);
  brooch.rotation.z = -0.6;
  torso.add(brooch);

  // 3-segment articulated villaine cloak back drape for fluid Souls cloth motion
  const cloakPivot = new THREE.Group();
  cloakPivot.position.set(0, 0.44, -0.18);
  torso.add(cloakPivot);

  const cloakTop = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.3, 0.04), woolMat);
  cloakTop.position.set(0, -0.15, -0.02);
  cloakTop.castShadow = true;
  cloakPivot.add(cloakTop);

  const cloakMid = new THREE.Group();
  cloakMid.position.set(0, -0.28, -0.02);
  cloakPivot.add(cloakMid);

  const cloakMidMesh = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.3, 0.036), woolMat);
  cloakMidMesh.position.set(0, -0.15, 0);
  cloakMidMesh.castShadow = true;
  cloakMid.add(cloakMidMesh);

  const cloakTail = new THREE.Group();
  cloakTail.position.set(0, -0.28, 0);
  cloakMid.add(cloakTail);

  const cloakTailMesh = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.28, 0.032), woolMat);
  cloakTailMesh.position.set(0, -0.14, 0);
  cloakTailMesh.castShadow = true;
  cloakTail.add(cloakTailMesh);

  const cloakHem = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.055, 0.036), beltMat);
  cloakHem.position.set(0, -0.26, 0);
  cloakTail.add(cloakHem);

  // Head & bare-headed Baltic strongman features
  const head = new THREE.Group();
  head.position.set(0, 0.5, 0.02);
  torso.add(head);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.1, 6), skinMat);
  neck.position.y = 0.03;
  head.add(neck);

  const skull = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 0), skinMat);
  skull.position.y = 0.18;
  skull.scale.set(0.9, 1.08, 0.96);
  skull.castShadow = true;
  head.add(skull);

  // Short beard
  const beard = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.13, 6), hairMat);
  beard.position.set(0, 0.09, 0.055);
  beard.rotation.x = Math.PI - 0.25;
  head.add(beard);

  // Tousled hair + crimson folk headband
  const hair = new THREE.Mesh(new THREE.DodecahedronGeometry(0.148, 0), hairMat);
  hair.position.set(0, 0.23, -0.02);
  hair.scale.set(1.0, 0.84, 1.04);
  head.add(hair);

  const headband = new THREE.Mesh(new THREE.CylinderGeometry(0.142, 0.142, 0.036, 8), crimsonMat);
  headband.position.set(0, 0.225, 0.005);
  head.add(headband);

  // Arms: facing +Z -> -X is anatomical right (screen-right), +X is anatomical left (screen-left)
  const makeArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.34, 0.41, 0);
    shoulder.rotation.order = 'YXZ';
    torso.add(shoulder);

    const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.076, 0.066, 0.32, 6), linenMat);
    upperArm.position.y = -0.16;
    upperArm.castShadow = true;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.set(0, -ARM_L1, 0);
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.055, 0.3, 6), skinMat);
    forearm.position.y = -0.15;
    forearm.castShadow = true;
    elbow.add(forearm);

    const bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.059, 0.14, 6), leatherMat);
    bracer.position.y = -0.2;
    elbow.add(bracer);

    return { shoulder, elbow };
  };

  const rightArm = makeArm(-1);
  const leftArm = makeArm(1);

  // Heavy iron-bound oak Vāle parented on torso so 2H poses drive both hands via IK cleanly
  const weaponPivot = new THREE.Group();
  weaponPivot.rotation.order = 'YXZ';
  torso.add(weaponPivot);

  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.038, 0.4, 6), crimsonMat);
  grip.position.y = 0;
  weaponPivot.add(grip);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.03, 1.52, 6), oakMat);
  shaft.position.y = 0.6;
  shaft.castShadow = true;
  weaponPivot.add(shaft);

  const clubHead = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.082, 0.52, 7), oakMat);
  clubHead.position.y = 1.24;
  clubHead.castShadow = true;
  weaponPivot.add(clubHead);

  // Iron bands and studs on the vāle head
  for (const bandY of [1.02, 1.24, 1.44]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.156, 0.124, 0.05, 7), ironMat);
    band.position.y = bandY;
    weaponPivot.add(band);
  }
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const stud = new THREE.Mesh(new THREE.OctahedronGeometry(0.034, 0), ironMat);
    stud.position.set(Math.cos(angle) * 0.152, 1.32, Math.sin(angle) * 0.152);
    weaponPivot.add(stud);
  }

  // Ember aura around club head (blessing / charged R2 glow)
  const emberAura = new THREE.Mesh(
    new THREE.CylinderGeometry(0.19, 0.128, 0.58, 7),
    new THREE.MeshBasicMaterial({
      color: 0xffaa44,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    }),
  );
  emberAura.position.y = 1.24;
  weaponPivot.add(emberAura);

  const weaponBase = new THREE.Object3D();
  weaponBase.position.set(0, 0.34, 0);
  weaponPivot.add(weaponBase);

  const weaponTip = new THREE.Object3D();
  weaponTip.position.set(0, 1.6, 0);
  weaponPivot.add(weaponTip);

  // Legs (wool trousers, cross-laced linen kājauti leg wraps, rawhide pastalas)
  const makeLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.13, -0.05, 0);
    hips.add(hip);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.075, 0.42, 6), trouserMat);
    thigh.position.y = -0.21;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.43, 0);
    hip.add(knee);

    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.058, 0.4, 6), linenMat);
    shin.position.y = -0.2;
    shin.castShadow = true;
    knee.add(shin);

    // Cross-lace bands (kājauti)
    for (const ly of [-0.1, -0.2, -0.3]) {
      const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.02, 6), leatherMat);
      wrap.position.y = ly;
      wrap.rotation.z = side * 0.15;
      knee.add(wrap);
    }

    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.24), leatherMat);
    foot.position.set(0, -0.42, 0.05);
    foot.castShadow = true;
    knee.add(foot);

    return { hip, knee };
  };

  const leftLeg = makeLeg(1);
  const rightLeg = makeLeg(-1);

  const dissolve = attachDissolve([root], {
    edgeColor: 0xffd27d,
    sparkColor: 0xfff8e6,
    height: 1.35,
    noiseScale: 4.2,
  });

  const dissolveSampleNodes: THREE.Object3D[] = [
    hips,
    torso,
    head,
    leftArm.shoulder,
    leftArm.elbow,
    rightArm.shoulder,
    rightArm.elbow,
    leftLeg.knee,
    rightLeg.knee,
    cloakMid,
    weaponBase,
    weaponTip,
  ];

  return {
    root,
    hips,
    torso,
    head,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    weaponPivot,
    weaponBase,
    weaponTip,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    cloakPivot,
    cloakMid,
    cloakTail,
    emberAura,
    flaskMesh,
    hitFlashMaterials,
    dissolve,
    dissolveSampleNodes,
    _time: 0,
    _stridePhase: 0,
    _lastStepHalf: 0,
  };
}

/**
 * Restores Kurbads's rig visibility, dissolve shader uniforms, and standing neutral joints on reset.
 */
export function resetKurbadsRigPose(rig: KurbadsRig): void {
  rig.dissolve.reset();
  rig.hips.position.set(0, 0.94, 0);
  rig.hips.rotation.set(0, 0, 0);
  rig.torso.rotation.set(0.05, -0.1, 0, 'YXZ');
  rig.head.rotation.set(-0.04, 0, 0);
  rig.leftHip.rotation.set(0, 0, 0);
  rig.leftKnee.rotation.set(0.05, 0, 0);
  rig.rightHip.rotation.set(0, 0, 0);
  rig.rightKnee.rotation.set(0.05, 0, 0);
  rig.leftShoulder.rotation.set(0.08, 0, 0.22, 'YXZ');
  rig.leftElbow.rotation.set(-0.35, 0, 0);
  rig.rightShoulder.rotation.set(-0.58, 0.16, -0.16, 'YXZ');
  rig.rightElbow.rotation.set(-1.15, 0, 0);
  rig.cloakPivot.rotation.set(0.08, 0, 0);
  rig.cloakMid.rotation.set(0.03, 0, 0);
  rig.cloakTail.rotation.set(0.02, 0, 0);
  rig.flaskMesh.visible = true;
  for (const mat of rig.hitFlashMaterials) {
    mat.emissiveIntensity = 0;
  }
}

function easeOutCubic(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return 1 - (1 - t) * (1 - t) * (1 - t);
}

function easeOutQuint(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  const inv = 1 - t;
  return 1 - inv * inv * inv * inv * inv;
}

function easeOutExpo(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

/**
 * Updates Kurbads's articulated pose with locked two-handed IK in combat states
 * and free one-handed motion during sprint, heal, dodge, and Mare call.
 */
export function updateKurbadsPose(
  rig: KurbadsRig,
  state: KurbadsAnimState,
  phaseProgress: number,
  moveSpeed: number,
  blessed: boolean,
  dt: number,
  strafeX = 0,
  fwdRatio = 1,
  turnRate = 0,
  onFootstep?: (sprint: boolean) => void,
  lookOffset = 0,
  deathVariant: KurbadsDeathVariant = 'kneel_collapse',
): void {
  rig._time += dt;
  const t = rig._time;

  // Ember aura on vāle head: Mare blessing glow, charged R2/jump R2 surge, or crit beacon
  const r2Charge =
    (state === 'attack_heavy' && phaseProgress < 0.62) ||
    (state === 'attack_jump_heavy' && phaseProgress < 0.68)
      ? Math.sin(Math.min(1, phaseProgress / 0.4) * Math.PI * 0.5) * 0.55
      : state === 'attack_crit' && phaseProgress < 0.75
        ? 0.65
        : 0;
  const auraMat = rig.emberAura.material as THREE.MeshBasicMaterial;
  auraMat.opacity =
    state === 'dead' ? 0 : Math.max(blessed ? 0.18 + Math.sin(t * 5.0) * 0.07 : 0, r2Charge);

  // Defaults
  let hipsX = 0;
  let hipsY = 0.94;
  let hipsRx = 0;
  let hipsRy = 0;
  let hipsRz = 0;
  let torsoRx = 0.08;
  let torsoRy = 0;
  let torsoRz = 0;
  let headRx = -0.04;
  let headRy = 0;
  let headRz = 0;

  // 2H grip target in torso local space (used in 2H states)
  let twoHanded = false;
  let directAttackPose = false;
  let wpPosX = 0.04;
  let wpPosY = 0.24;
  let wpPosZ = 0.34;
  let wpRotX = 0.42;
  let wpRotY = 0.18;
  let wpRotZ = 0.56;
  const poleR = new THREE.Vector3(-0.75, -0.35, -0.55);
  const poleL = new THREE.Vector3(0.75, -0.35, -0.55);

  // 1H arm defaults (facing +Z -> left = +X, right = -X)
  let lShX = 0.12;
  let lShY = 0;
  let lShZ = 0.22;
  let lElX = -0.38;

  let rShX = -0.22;
  let rShY = 0;
  let rShZ = -0.24;
  let rElX = -0.52;
  let oneHandWpX = 0.72;
  let oneHandWpY = 0;
  let oneHandWpZ = 0.15;

  let lHipX = 0;
  let lHipZ = 0;
  let lKneeX = 0.05;
  let rHipX = 0;
  let rHipZ = 0;
  let rKneeX = 0.05;
  let cloakX = 0.12 + Math.min(0.55, moveSpeed * 0.06);
  let cloakZ = 0;

  const isAttackState = state.startsWith('attack_');
  const l = isAttackState ? 34 : 16;

  const advanceStride = (rateMult: number, isSprint: boolean) => {
    const dirSign = fwdRatio < -0.25 ? -1 : 1;
    rig._stridePhase += moveSpeed * dt * rateMult * dirSign;
    const stepHalf = Math.floor(rig._stridePhase / Math.PI);
    if (stepHalf !== rig._lastStepHalf && moveSpeed > 1.2) {
      rig._lastStepHalf = stepHalf;
      onFootstep?.(isSprint);
    }
    return rig._stridePhase;
  };

  if (state === 'idle') {
    const breath = Math.sin(t * 2.2);
    hipsY = 0.94 + breath * 0.014;
    torsoRx = 0.05 + breath * 0.016;
    torsoRy = -0.1 + lookOffset * 0.65;
    headRy = lookOffset * 0.45;
    // Shoulder-rested heavy carry (one hand resting vāle over right shoulder, left arm relaxed)
    rShX = -0.58 + breath * 0.02;
    rShY = 0.16;
    rShZ = -0.16;
    rElX = -1.15;
    oneHandWpX = 0.88 + breath * 0.02;
    oneHandWpY = 0.05;
    oneHandWpZ = 0.18;
    lShX = 0.08;
    lShZ = 0.22;
    lElX = -0.35;
    cloakX = 0.08 + Math.sin(t * 1.7) * 0.03;
  } else if (state === 'move') {
    const p = advanceStride(1.55, false);
    const s = Math.sin(p);
    const c = Math.cos(p);
    const sr = THREE.MathUtils.clamp(moveSpeed / 6.8, 0, 1);
    const isStrafe = Math.abs(strafeX) > 0.35;
    hipsX = Math.sin(p) * 0.032 * sr;
    hipsY = (isStrafe ? 0.89 : 0.91) + Math.abs(c) * 0.045 * sr;
    hipsRy = s * 0.12 * sr;
    hipsRz = THREE.MathUtils.clamp(turnRate * 0.045, -0.18, 0.18);
    torsoRx = (0.06 + 0.11 * sr) * (fwdRatio < -0.2 ? 0.4 : 1);
    torsoRy = -0.08 - s * 0.09 * sr + lookOffset * 0.65;
    torsoRz = -strafeX * 0.12 + THREE.MathUtils.clamp(turnRate * 0.065, -0.24, 0.24);
    headRy = THREE.MathUtils.clamp(turnRate * 0.11, -0.42, 0.42) + lookOffset * 0.45;
    // Relaxed shoulder-rested carry bouncing organically with each stride while free left arm swings
    rShX = -0.58 + s * 0.08 * sr;
    rShY = 0.16;
    rShZ = -0.16;
    rElX = -1.15 + c * 0.05 * sr;
    oneHandWpX = 0.88 + c * 0.06 * sr;
    oneHandWpY = 0.05;
    oneHandWpZ = 0.18;
    lShX = s * 0.45 * sr;
    lShZ = 0.22;
    lElX = -0.45;
    if (isStrafe) {
      const sideMag = 0.28 * sr * Math.sign(strafeX);
      lHipX = -s * 0.28 * sr;
      rHipX = s * 0.28 * sr;
      lHipZ = Math.max(-0.08, s * sideMag);
      rHipZ = Math.min(0.08, s * sideMag);
      lKneeX = 0.18 + Math.max(0, Math.cos(p - 0.55)) * 0.46 * sr;
      rKneeX = 0.18 + Math.max(0, -Math.cos(p - 0.55)) * 0.46 * sr;
    } else {
      const stride = 0.56 * sr;
      lHipX = -s * stride;
      rHipX = s * stride;
      lKneeX = 0.08 + Math.max(0, Math.cos(p - 0.55)) * 0.62 * sr;
      rKneeX = 0.08 + Math.max(0, -Math.cos(p - 0.55)) * 0.62 * sr;
    }
    cloakX = 0.18 + 0.3 * sr;
    cloakZ = THREE.MathUtils.clamp(-turnRate * 0.08, -0.35, 0.35);
  } else if (state === 'sprint') {
    const p = advanceStride(1.25, true);
    const s = Math.sin(p);
    const c = Math.cos(p);
    const sr = THREE.MathUtils.clamp(moveSpeed / 10.4, 0, 1);
    hipsX = Math.sin(p) * 0.036 * sr;
    hipsY = 0.89 + Math.abs(c) * 0.06 * sr;
    hipsRy = s * 0.16 * sr;
    hipsRz = THREE.MathUtils.clamp(turnRate * 0.05, -0.2, 0.2);
    torsoRx = 0.28 * sr;
    torsoRy = -s * 0.14 * sr;
    torsoRz = -strafeX * 0.12 + THREE.MathUtils.clamp(turnRate * 0.07, -0.26, 0.26);
    headRy = THREE.MathUtils.clamp(turnRate * 0.11, -0.42, 0.42);
    lHipX = -s * 0.82 * sr;
    rHipX = s * 0.82 * sr;
    lKneeX = 0.08 + Math.max(0, Math.cos(p - 0.55)) * 0.92 * sr;
    rKneeX = 0.08 + Math.max(0, -Math.cos(p - 0.55)) * 0.92 * sr;
    lShX = s * 0.6 * sr;
    lShZ = 0.22;
    lElX = -0.68;
    rShX = 0.25 - s * 0.24 * sr;
    rShZ = -0.28;
    rElX = -0.35;
    oneHandWpX = 0.38;
    oneHandWpZ = 0.12;
    cloakX = 0.78 + Math.sin(p * 2) * 0.1;
    cloakZ = THREE.MathUtils.clamp(-turnRate * 0.09, -0.38, 0.38);
  } else if (state === 'roll') {
    hipsY =
      phaseProgress < 0.75
        ? 0.46 + Math.sin((phaseProgress / 0.75) * Math.PI) * 0.14
        : THREE.MathUtils.lerp(0.56, 0.9, (phaseProgress - 0.75) / 0.25);
    hipsRx = easeOutCubic(phaseProgress) * Math.PI * 2;
    torsoRx = 0.7;
    lHipX = -0.95;
    rHipX = -0.95;
    lKneeX = 1.45;
    rKneeX = 1.45;
    lShX = -0.95;
    rShX = -0.95;
    lShZ = 0.22;
    rShZ = -0.22;
    cloakX = 0.95;
  } else if (state === 'jump') {
    hipsY = 0.98;
    torsoRx = 0.16;
    lHipX = -0.78;
    lKneeX = 1.15;
    rHipX = -0.35;
    rKneeX = 0.72;
    lShX = -0.75;
    lShZ = 0.55;
    rShX = -0.45;
    rShZ = -0.45;
    cloakX = 0.85;
  } else if (state === 'guard') {
    twoHanded = true;
    const p = advanceStride(1.85, false);
    const sr = THREE.MathUtils.clamp(moveSpeed / 3.6, 0, 1);
    const s = Math.sin(p) * sr;
    const c = Math.cos(p) * sr;
    hipsX = s * 0.02;
    hipsY = 0.88 + Math.abs(c) * 0.025;
    torsoRx = 0.14;
    torsoRy = 0.22;
    torsoRz = -strafeX * 0.08;
    wpPosX = 0.0;
    wpPosY = 0.35;
    wpPosZ = 0.37;
    wpRotX = 0.26;
    wpRotY = 0.0;
    wpRotZ = 1.18;
    lHipX = -0.16 - s * 0.34;
    rHipX = 0.16 + s * 0.34;
    lKneeX = 0.2 + Math.max(0, Math.cos(p - 0.55)) * 0.35 * sr;
    rKneeX = 0.18 + Math.max(0, -Math.cos(p - 0.55)) * 0.35 * sr;
  } else if (state === 'attack_light_1') {
    // 195° Right -> Left two-handed cleave
    twoHanded = true;
    directAttackPose = true;
    if (phaseProgress < 0.34) {
      const k = easeOutCubic(phaseProgress / 0.34);
      hipsY = THREE.MathUtils.lerp(0.94, 0.86, k);
      hipsRy = -0.36 * k;
      torsoRx = -0.14 * k;
      torsoRy = THREE.MathUtils.lerp(-0.14, -0.94, k);
      wpPosX = THREE.MathUtils.lerp(0.03, -0.09, k);
      wpPosY = THREE.MathUtils.lerp(0.24, 0.34, k);
      wpPosZ = THREE.MathUtils.lerp(0.34, 0.26, k);
      wpRotX = THREE.MathUtils.lerp(0.42, 1.32, k);
      wpRotY = THREE.MathUtils.lerp(0.14, -1.78, k);
      wpRotZ = THREE.MathUtils.lerp(0.58, 0.26, k);
    } else if (phaseProgress < 0.58) {
      const k = easeOutQuint((phaseProgress - 0.34) / 0.24);
      hipsY = THREE.MathUtils.lerp(0.86, 0.82, k);
      hipsRy = THREE.MathUtils.lerp(-0.36, 0.42, k);
      torsoRx = THREE.MathUtils.lerp(-0.14, 0.34, k);
      torsoRy = THREE.MathUtils.lerp(-0.94, 1.06, k);
      wpPosX = THREE.MathUtils.lerp(-0.09, 0.08, k);
      wpPosY = THREE.MathUtils.lerp(0.34, 0.24, k);
      wpPosZ = 0.28 + Math.sin(k * Math.PI) * 0.1;
      wpRotX = THREE.MathUtils.lerp(1.32, 1.7, k);
      wpRotY = THREE.MathUtils.lerp(-1.78, 1.66, k);
      wpRotZ = THREE.MathUtils.lerp(0.26, -0.24, k);
    } else if (phaseProgress < 0.78) {
      const k = (phaseProgress - 0.58) / 0.2;
      hipsY = 0.82;
      hipsRy = THREE.MathUtils.lerp(0.42, 0.36, k);
      torsoRx = THREE.MathUtils.lerp(0.34, 0.28, k);
      torsoRy = THREE.MathUtils.lerp(1.06, 0.92, k);
      wpPosX = 0.08;
      wpPosY = 0.24;
      wpPosZ = 0.28;
      wpRotX = 1.7;
      wpRotY = THREE.MathUtils.lerp(1.66, 1.46, k);
      wpRotZ = -0.24;
    } else {
      const k = (phaseProgress - 0.78) / 0.22;
      hipsY = THREE.MathUtils.lerp(0.82, 0.94, k);
      hipsRy = THREE.MathUtils.lerp(0.36, 0, k);
      torsoRx = THREE.MathUtils.lerp(0.28, 0.08, k);
      torsoRy = THREE.MathUtils.lerp(0.92, -0.14, k);
      wpPosX = THREE.MathUtils.lerp(0.08, 0.03, k);
      wpPosY = THREE.MathUtils.lerp(0.24, 0.24, k);
      wpPosZ = THREE.MathUtils.lerp(0.28, 0.34, k);
      wpRotX = THREE.MathUtils.lerp(1.7, 0.42, k);
      wpRotY = THREE.MathUtils.lerp(1.46, 0.14, k);
      wpRotZ = THREE.MathUtils.lerp(-0.24, 0.58, k);
    }
    lHipX = -0.34;
    lKneeX = 0.28;
    rHipX = 0.38;
    rKneeX = 0.22;
    cloakX = 0.55;
  } else if (state === 'attack_light_2') {
    // 200° Left -> Right reverse rising cleave
    twoHanded = true;
    directAttackPose = true;
    if (phaseProgress < 0.3) {
      const k = easeOutCubic(phaseProgress / 0.3);
      hipsY = THREE.MathUtils.lerp(0.84, 0.84, k);
      hipsRy = THREE.MathUtils.lerp(0.2, 0.4, k);
      torsoRx = THREE.MathUtils.lerp(0.14, 0.28, k);
      torsoRy = THREE.MathUtils.lerp(0.45, 1.04, k);
      wpPosX = 0.08;
      wpPosY = 0.24;
      wpPosZ = 0.28;
      wpRotX = THREE.MathUtils.lerp(1.5, 1.68, k);
      wpRotY = THREE.MathUtils.lerp(1.2, 1.82, k);
      wpRotZ = -0.26;
    } else if (phaseProgress < 0.56) {
      const k = easeOutQuint((phaseProgress - 0.3) / 0.26);
      hipsY = THREE.MathUtils.lerp(0.84, 0.92, k);
      hipsRy = THREE.MathUtils.lerp(0.4, -0.4, k);
      torsoRx = THREE.MathUtils.lerp(0.28, -0.06, k);
      torsoRy = THREE.MathUtils.lerp(1.04, -1.02, k);
      wpPosX = THREE.MathUtils.lerp(0.08, -0.09, k);
      wpPosY = THREE.MathUtils.lerp(0.24, 0.38, k);
      wpPosZ = 0.27 + Math.sin(k * Math.PI) * 0.1;
      wpRotX = THREE.MathUtils.lerp(1.68, 1.24, k);
      wpRotY = THREE.MathUtils.lerp(1.82, -1.66, k);
      wpRotZ = THREE.MathUtils.lerp(-0.26, 0.28, k);
    } else if (phaseProgress < 0.76) {
      const k = (phaseProgress - 0.56) / 0.2;
      hipsY = 0.92;
      hipsRy = THREE.MathUtils.lerp(-0.4, -0.34, k);
      torsoRx = -0.04;
      torsoRy = THREE.MathUtils.lerp(-1.02, -0.86, k);
      wpPosX = -0.09;
      wpPosY = 0.38;
      wpPosZ = 0.26;
      wpRotX = 1.24;
      wpRotY = THREE.MathUtils.lerp(-1.66, -1.46, k);
      wpRotZ = 0.28;
    } else {
      const k = (phaseProgress - 0.76) / 0.24;
      hipsY = THREE.MathUtils.lerp(0.92, 0.94, k);
      hipsRy = THREE.MathUtils.lerp(-0.34, 0, k);
      torsoRx = THREE.MathUtils.lerp(-0.04, 0.08, k);
      torsoRy = THREE.MathUtils.lerp(-0.86, -0.14, k);
      wpPosX = THREE.MathUtils.lerp(-0.09, 0.03, k);
      wpPosY = THREE.MathUtils.lerp(0.38, 0.24, k);
      wpPosZ = THREE.MathUtils.lerp(0.26, 0.34, k);
      wpRotX = THREE.MathUtils.lerp(1.24, 0.42, k);
      wpRotY = THREE.MathUtils.lerp(-1.46, 0.14, k);
      wpRotZ = THREE.MathUtils.lerp(0.28, 0.58, k);
    }
    lHipX = 0.36;
    rHipX = -0.32;
    rKneeX = 0.24;
    cloakX = 0.55;
  } else if (state === 'attack_light_3') {
    // Two-handed overhead executioner smash straight down the center line
    twoHanded = true;
    directAttackPose = true;
    if (phaseProgress < 0.36) {
      const k = easeOutCubic(phaseProgress / 0.36);
      hipsY = THREE.MathUtils.lerp(0.94, 1.05, k);
      torsoRx = THREE.MathUtils.lerp(0.08, -0.36, k);
      wpPosX = 0;
      wpPosY = THREE.MathUtils.lerp(0.24, 0.56, k);
      wpPosZ = THREE.MathUtils.lerp(0.34, 0.16, k);
      wpRotX = THREE.MathUtils.lerp(0.42, -0.82, k);
      wpRotY = 0;
      wpRotZ = THREE.MathUtils.lerp(0.56, 0, k);
    } else if (phaseProgress < 0.54) {
      const k = easeOutExpo((phaseProgress - 0.36) / 0.18);
      hipsY = THREE.MathUtils.lerp(1.05, 0.72, k);
      torsoRx = THREE.MathUtils.lerp(-0.36, 0.62, k);
      wpPosX = 0;
      wpPosY = THREE.MathUtils.lerp(0.56, 0.16, k);
      wpPosZ = THREE.MathUtils.lerp(0.16, 0.36, k);
      wpRotX = THREE.MathUtils.lerp(-0.82, 2.02, k);
      wpRotY = 0;
      wpRotZ = 0;
    } else if (phaseProgress < 0.72) {
      // Planted ground embed
      hipsY = 0.72;
      torsoRx = 0.62;
      wpPosX = 0;
      wpPosY = 0.16;
      wpPosZ = 0.36;
      wpRotX = 2.02;
      wpRotY = 0;
      wpRotZ = 0;
    } else {
      const k = (phaseProgress - 0.72) / 0.28;
      hipsY = THREE.MathUtils.lerp(0.72, 0.94, k);
      torsoRx = THREE.MathUtils.lerp(0.62, 0.08, k);
      torsoRy = THREE.MathUtils.lerp(0, -0.14, k);
      wpPosX = THREE.MathUtils.lerp(0, 0.03, k);
      wpPosY = THREE.MathUtils.lerp(0.16, 0.24, k);
      wpPosZ = THREE.MathUtils.lerp(0.36, 0.34, k);
      wpRotX = THREE.MathUtils.lerp(2.02, 0.42, k);
      wpRotY = THREE.MathUtils.lerp(0, 0.14, k);
      wpRotZ = THREE.MathUtils.lerp(0, 0.58, k);
    }
    lHipX = -0.48;
    lKneeX = 0.45;
    rHipX = 0.38;
    cloakX = 0.65;
  } else if (state === 'attack_heavy') {
    // R2: Monumental charged great-hammer earth-splitter
    twoHanded = true;
    directAttackPose = true;
    if (phaseProgress < 0.44) {
      const k = easeOutCubic(phaseProgress / 0.44);
      hipsY = THREE.MathUtils.lerp(0.94, 1.08, k);
      hipsRy = -0.24 * k;
      torsoRx = THREE.MathUtils.lerp(0.08, -0.44, k);
      torsoRy = THREE.MathUtils.lerp(-0.14, -0.52, k);
      wpPosX = THREE.MathUtils.lerp(0.03, -0.06, k);
      wpPosY = THREE.MathUtils.lerp(0.24, 0.58, k);
      wpPosZ = THREE.MathUtils.lerp(0.34, 0.12, k);
      wpRotX = THREE.MathUtils.lerp(0.42, -1.18, k);
      wpRotY = THREE.MathUtils.lerp(0.14, -0.42, k);
      wpRotZ = THREE.MathUtils.lerp(0.58, 0.18, k);
    } else if (phaseProgress < 0.58) {
      const k = easeOutExpo((phaseProgress - 0.44) / 0.14);
      hipsY = THREE.MathUtils.lerp(1.08, 0.66, k);
      hipsRy = THREE.MathUtils.lerp(-0.24, 0.14, k);
      torsoRx = THREE.MathUtils.lerp(-0.44, 0.74, k);
      torsoRy = THREE.MathUtils.lerp(-0.52, 0.14, k);
      wpPosX = THREE.MathUtils.lerp(-0.06, 0.02, k);
      wpPosY = THREE.MathUtils.lerp(0.58, 0.12, k);
      wpPosZ = THREE.MathUtils.lerp(0.12, 0.36, k);
      wpRotX = THREE.MathUtils.lerp(-1.18, 2.14, k);
      wpRotY = THREE.MathUtils.lerp(-0.42, 0.1, k);
      wpRotZ = THREE.MathUtils.lerp(0.18, -0.06, k);
    } else if (phaseProgress < 0.76) {
      hipsY = 0.66;
      hipsRy = 0.14;
      torsoRx = 0.74;
      torsoRy = 0.14;
      wpPosX = 0.02;
      wpPosY = 0.12;
      wpPosZ = 0.36;
      wpRotX = 2.14;
      wpRotY = 0.1;
      wpRotZ = -0.06;
    } else {
      const k = (phaseProgress - 0.76) / 0.24;
      hipsY = THREE.MathUtils.lerp(0.66, 0.94, k);
      hipsRy = THREE.MathUtils.lerp(0.14, 0, k);
      torsoRx = THREE.MathUtils.lerp(0.74, 0.08, k);
      torsoRy = THREE.MathUtils.lerp(0.14, -0.14, k);
      wpPosX = THREE.MathUtils.lerp(0.02, 0.03, k);
      wpPosY = THREE.MathUtils.lerp(0.12, 0.24, k);
      wpPosZ = THREE.MathUtils.lerp(0.36, 0.34, k);
      wpRotX = THREE.MathUtils.lerp(2.14, 0.42, k);
      wpRotY = THREE.MathUtils.lerp(0.1, 0.14, k);
      wpRotZ = THREE.MathUtils.lerp(-0.06, 0.58, k);
    }
    lHipX = -0.54;
    lKneeX = 0.54;
    rHipX = 0.44;
    cloakX = 0.72;
  } else if (state === 'attack_dash') {
    // 2H lunging diagonal cleave straight into the boss
    twoHanded = true;
    directAttackPose = true;
    if (phaseProgress < 0.28) {
      const k = easeOutCubic(phaseProgress / 0.28);
      torsoRx = -0.12 * k;
      torsoRy = -0.68 * k;
      hipsRy = -0.25 * k;
      wpPosX = THREE.MathUtils.lerp(0.03, -0.08, k);
      wpPosY = THREE.MathUtils.lerp(0.24, 0.38, k);
      wpPosZ = 0.26;
      wpRotX = THREE.MathUtils.lerp(0.42, 1.15, k);
      wpRotY = THREE.MathUtils.lerp(0.14, -1.45, k);
      wpRotZ = 0.32;
    } else if (phaseProgress < 0.6) {
      const k = easeOutQuint((phaseProgress - 0.28) / 0.32);
      torsoRx = THREE.MathUtils.lerp(-0.12, 0.42, k);
      torsoRy = THREE.MathUtils.lerp(-0.68, 0.65, k);
      hipsRy = THREE.MathUtils.lerp(-0.25, 0.28, k);
      wpPosX = THREE.MathUtils.lerp(-0.08, 0.06, k);
      wpPosY = THREE.MathUtils.lerp(0.38, 0.24, k);
      wpPosZ = 0.34;
      wpRotX = THREE.MathUtils.lerp(1.15, 1.78, k);
      wpRotY = THREE.MathUtils.lerp(-1.45, 1.15, k);
      wpRotZ = THREE.MathUtils.lerp(0.32, -0.2, k);
    } else {
      const k = (phaseProgress - 0.6) / 0.4;
      torsoRx = THREE.MathUtils.lerp(0.42, 0.08, k);
      torsoRy = THREE.MathUtils.lerp(0.65, -0.14, k);
      hipsRy = THREE.MathUtils.lerp(0.28, 0, k);
      wpPosX = THREE.MathUtils.lerp(0.06, 0.03, k);
      wpPosY = 0.24;
      wpPosZ = 0.34;
      wpRotX = THREE.MathUtils.lerp(1.78, 0.42, k);
      wpRotY = THREE.MathUtils.lerp(1.15, 0.14, k);
      wpRotZ = THREE.MathUtils.lerp(-0.2, 0.58, k);
    }
    lHipX = -0.5;
    rHipX = 0.38;
    cloakX = 0.72;
  } else if (state === 'attack_jump_light') {
    // Athletic mid-air diagonal cleave from right shoulder through landing follow-through
    twoHanded = true;
    directAttackPose = true;
    if (phaseProgress < 0.32) {
      const k = easeOutCubic(phaseProgress / 0.32);
      hipsY = 0.96;
      hipsRy = -0.24 * k;
      torsoRx = THREE.MathUtils.lerp(0.12, -0.08, k);
      torsoRy = -0.78 * k;
      wpPosX = THREE.MathUtils.lerp(0.03, -0.08, k);
      wpPosY = THREE.MathUtils.lerp(0.24, 0.36, k);
      wpPosZ = THREE.MathUtils.lerp(0.34, 0.24, k);
      wpRotX = THREE.MathUtils.lerp(0.42, 0.98, k);
      wpRotY = THREE.MathUtils.lerp(0.14, -1.5, k);
      wpRotZ = THREE.MathUtils.lerp(0.58, 0.32, k);
      lHipX = -0.58;
      lKneeX = 0.92;
      rHipX = -0.25;
      rKneeX = 0.65;
    } else if (phaseProgress < 0.68) {
      const k = easeOutQuint((phaseProgress - 0.32) / 0.36);
      hipsY = THREE.MathUtils.lerp(0.96, 0.84, k);
      hipsRy = THREE.MathUtils.lerp(-0.24, 0.34, k);
      torsoRx = THREE.MathUtils.lerp(-0.08, 0.34, k);
      torsoRy = THREE.MathUtils.lerp(-0.78, 0.86, k);
      wpPosX = THREE.MathUtils.lerp(-0.08, 0.07, k);
      wpPosY = THREE.MathUtils.lerp(0.36, 0.22, k);
      wpPosZ = 0.26 + Math.sin(k * Math.PI) * 0.1;
      wpRotX = THREE.MathUtils.lerp(0.98, 1.82, k);
      wpRotY = THREE.MathUtils.lerp(-1.5, 1.38, k);
      wpRotZ = THREE.MathUtils.lerp(0.32, -0.26, k);
      lHipX = THREE.MathUtils.lerp(-0.58, -0.4, k);
      lKneeX = THREE.MathUtils.lerp(0.92, 0.45, k);
      rHipX = THREE.MathUtils.lerp(-0.25, 0.32, k);
      rKneeX = THREE.MathUtils.lerp(0.65, 0.2, k);
    } else {
      const k = (phaseProgress - 0.68) / 0.32;
      hipsY = THREE.MathUtils.lerp(0.84, 0.94, k);
      hipsRy = THREE.MathUtils.lerp(0.34, 0, k);
      torsoRx = THREE.MathUtils.lerp(0.34, 0.08, k);
      torsoRy = THREE.MathUtils.lerp(0.86, -0.14, k);
      wpPosX = THREE.MathUtils.lerp(0.07, 0.03, k);
      wpPosY = THREE.MathUtils.lerp(0.22, 0.24, k);
      wpPosZ = THREE.MathUtils.lerp(0.26, 0.34, k);
      wpRotX = THREE.MathUtils.lerp(1.82, 0.42, k);
      wpRotY = THREE.MathUtils.lerp(1.38, 0.14, k);
      wpRotZ = THREE.MathUtils.lerp(-0.26, 0.58, k);
      lHipX = THREE.MathUtils.lerp(-0.4, 0, k);
      lKneeX = THREE.MathUtils.lerp(0.45, 0.05, k);
      rHipX = THREE.MathUtils.lerp(0.32, 0, k);
    }
    cloakX = 0.9;
  } else if (state === 'attack_jump_heavy') {
    // Elden Ring leaping two-beat crash: high back-right hoist -> plunge -> deep cratering slam -> pinned shudder -> labored heave
    twoHanded = true;
    directAttackPose = true;
    if (phaseProgress < 0.34) {
      const k = easeOutCubic(phaseProgress / 0.34);
      hipsY = THREE.MathUtils.lerp(0.96, 1.04, k);
      hipsRy = -0.32 * k;
      torsoRx = THREE.MathUtils.lerp(0.12, -0.52, k);
      torsoRy = -0.58 * k;
      torsoRz = 0.16 * k;
      headRx = THREE.MathUtils.lerp(-0.04, -0.22, k);
      wpPosX = THREE.MathUtils.lerp(0.03, -0.18, k);
      wpPosY = THREE.MathUtils.lerp(0.24, 0.64, k);
      wpPosZ = THREE.MathUtils.lerp(0.34, 0.06, k);
      wpRotX = THREE.MathUtils.lerp(0.42, -1.46, k);
      wpRotY = THREE.MathUtils.lerp(0.14, -0.52, k);
      wpRotZ = THREE.MathUtils.lerp(0.58, -0.22, k);
      lHipX = -0.88;
      lKneeX = 1.28;
      rHipX = -0.45;
      rKneeX = 0.92;
      cloakX = 1.15;
    } else if (phaseProgress < 0.46) {
      const k = (phaseProgress - 0.34) / 0.12;
      hipsY = THREE.MathUtils.lerp(1.04, 0.78, k);
      hipsRy = THREE.MathUtils.lerp(-0.32, -0.08, k);
      torsoRx = THREE.MathUtils.lerp(-0.52, -0.04, k);
      torsoRy = THREE.MathUtils.lerp(-0.58, -0.24, k);
      torsoRz = THREE.MathUtils.lerp(0.16, 0.04, k);
      headRx = THREE.MathUtils.lerp(-0.22, 0.1, k);
      wpPosX = THREE.MathUtils.lerp(-0.18, -0.08, k);
      wpPosY = THREE.MathUtils.lerp(0.64, 0.52, k);
      wpPosZ = THREE.MathUtils.lerp(0.06, 0.22, k);
      wpRotX = THREE.MathUtils.lerp(-1.46, -0.55, k);
      wpRotY = THREE.MathUtils.lerp(-0.52, -0.32, k);
      wpRotZ = THREE.MathUtils.lerp(-0.22, -0.08, k);
      lHipX = THREE.MathUtils.lerp(-0.88, -0.56, k);
      lKneeX = THREE.MathUtils.lerp(1.28, 0.8, k);
      rHipX = THREE.MathUtils.lerp(-0.45, 0.26, k);
      rKneeX = THREE.MathUtils.lerp(0.92, 0.46, k);
      cloakX = 1.28;
    } else if (phaseProgress < 0.58) {
      const k = easeOutExpo((phaseProgress - 0.46) / 0.12);
      hipsY = THREE.MathUtils.lerp(0.78, 0.46, k);
      hipsRy = THREE.MathUtils.lerp(-0.08, 0.14, k);
      torsoRx = THREE.MathUtils.lerp(-0.04, 0.9, k);
      torsoRy = THREE.MathUtils.lerp(-0.24, 0.24, k);
      torsoRz = THREE.MathUtils.lerp(0.04, 0, k);
      headRx = THREE.MathUtils.lerp(0.1, 0.46, k);
      wpPosX = THREE.MathUtils.lerp(-0.08, 0.04, k);
      wpPosY = THREE.MathUtils.lerp(0.52, 0.04, k);
      wpPosZ = THREE.MathUtils.lerp(0.22, 0.42, k);
      wpRotX = THREE.MathUtils.lerp(-0.55, 2.28, k);
      wpRotY = THREE.MathUtils.lerp(-0.32, 0.16, k);
      wpRotZ = THREE.MathUtils.lerp(-0.08, 0, k);
      lHipX = THREE.MathUtils.lerp(-0.56, -0.85, k);
      lKneeX = THREE.MathUtils.lerp(0.8, 1.12, k);
      rHipX = THREE.MathUtils.lerp(0.26, 0.62, k);
      rKneeX = THREE.MathUtils.lerp(0.46, 0.68, k);
      cloakX = 1.48;
    } else if (phaseProgress < 0.78) {
      const tHold = (phaseProgress - 0.58) / 0.2;
      const shudder = Math.sin((phaseProgress - 0.58) * 65) * 0.015 * (1 - tHold);
      hipsY = 0.46;
      hipsRy = 0.14;
      torsoRx = 0.9 + shudder;
      torsoRy = 0.24;
      headRx = 0.46;
      wpPosX = 0.04;
      wpPosY = 0.04;
      wpPosZ = 0.42;
      wpRotX = 2.28 + shudder;
      wpRotY = 0.16;
      wpRotZ = 0;
      lHipX = -0.85;
      lKneeX = 1.12;
      rHipX = 0.62;
      rKneeX = 0.68;
      cloakX = THREE.MathUtils.lerp(1.48, 0.72, tHold);
    } else {
      const rawK = (phaseProgress - 0.78) / 0.22;
      const k = rawK * rawK * (3 - 2 * rawK);
      hipsY = THREE.MathUtils.lerp(0.46, 0.94, k);
      hipsRy = THREE.MathUtils.lerp(0.14, 0, k);
      torsoRx = THREE.MathUtils.lerp(0.9, 0.08, k);
      torsoRy = THREE.MathUtils.lerp(0.24, -0.14, k);
      headRx = THREE.MathUtils.lerp(0.46, -0.04, k);
      wpPosX = THREE.MathUtils.lerp(0.04, 0.03, k);
      wpPosY = THREE.MathUtils.lerp(0.04, 0.24, k);
      wpPosZ = THREE.MathUtils.lerp(0.42, 0.34, k);
      wpRotX = THREE.MathUtils.lerp(2.28, 0.42, k);
      wpRotY = THREE.MathUtils.lerp(0.16, 0.14, k);
      wpRotZ = THREE.MathUtils.lerp(0, 0.58, k);
      lHipX = THREE.MathUtils.lerp(-0.85, 0, k);
      lKneeX = THREE.MathUtils.lerp(1.12, 0.05, k);
      rHipX = THREE.MathUtils.lerp(0.62, 0, k);
      rKneeX = THREE.MathUtils.lerp(0.68, 0.05, k);
      cloakX = THREE.MathUtils.lerp(0.72, 0.2, k);
    }
  } else if (state === 'attack_crit') {
    // Two-stage Souls riposte: heroic overhead slam down into kneeling giant, then wrench-up execution
    twoHanded = true;
    directAttackPose = true;
    if (phaseProgress < 0.36) {
      const k = easeOutCubic(phaseProgress / 0.36);
      hipsY = THREE.MathUtils.lerp(0.94, 1.08, k);
      torsoRx = THREE.MathUtils.lerp(0.08, -0.45, k);
      wpPosX = 0;
      wpPosY = THREE.MathUtils.lerp(0.24, 0.58, k);
      wpPosZ = THREE.MathUtils.lerp(0.34, 0.14, k);
      wpRotX = THREE.MathUtils.lerp(0.42, -1.15, k);
      wpRotY = 0;
      wpRotZ = THREE.MathUtils.lerp(0.58, 0, k);
    } else if (phaseProgress < 0.52) {
      const k = easeOutExpo((phaseProgress - 0.36) / 0.16);
      hipsY = THREE.MathUtils.lerp(1.08, 0.7, k);
      torsoRx = THREE.MathUtils.lerp(-0.45, 0.68, k);
      wpPosX = 0;
      wpPosY = THREE.MathUtils.lerp(0.58, 0.16, k);
      wpPosZ = THREE.MathUtils.lerp(0.14, 0.38, k);
      wpRotX = THREE.MathUtils.lerp(-1.15, 2.08, k);
      wpRotY = 0;
      wpRotZ = 0;
    } else if (phaseProgress < 0.72) {
      const k = easeOutQuint((phaseProgress - 0.52) / 0.2);
      hipsY = THREE.MathUtils.lerp(0.7, 1.04, k);
      torsoRx = THREE.MathUtils.lerp(0.68, -0.28, k);
      torsoRy = -0.55 * k;
      wpPosX = -0.08 * k;
      wpPosY = THREE.MathUtils.lerp(0.16, 0.52, k);
      wpPosZ = THREE.MathUtils.lerp(0.38, 0.24, k);
      wpRotX = THREE.MathUtils.lerp(2.08, -0.55, k);
      wpRotY = -0.65 * k;
      wpRotZ = 0.25 * k;
    } else {
      const k = (phaseProgress - 0.72) / 0.28;
      hipsY = THREE.MathUtils.lerp(1.04, 0.94, k);
      torsoRx = THREE.MathUtils.lerp(-0.28, 0.08, k);
      torsoRy = THREE.MathUtils.lerp(-0.55, -0.14, k);
      wpPosX = THREE.MathUtils.lerp(-0.08, 0.03, k);
      wpPosY = THREE.MathUtils.lerp(0.52, 0.24, k);
      wpPosZ = THREE.MathUtils.lerp(0.24, 0.34, k);
      wpRotX = THREE.MathUtils.lerp(-0.55, 0.42, k);
      wpRotY = THREE.MathUtils.lerp(-0.65, 0.14, k);
      wpRotZ = THREE.MathUtils.lerp(0.25, 0.58, k);
    }
    lHipX = -0.45;
    lKneeX = 0.42;
    rHipX = 0.38;
    cloakX = 0.72;
  } else if (state === 'guard_break') {
    hipsY = 0.86;
    torsoRx = -0.38;
    rShX = 0.35;
    rShZ = -1.05;
    lShX = 0.35;
    lShZ = 1.05;
  } else if (state === 'heal') {
    hipsY = 0.9;
    // Left arm lifts flask from left hip (+X) while right arm holds vāle low
    lShX = -1.55;
    lShZ = -0.45;
    lElX = -1.1;
    rShX = 0.12;
    rShZ = -0.25;
    rElX = -0.4;
    headRx = -0.35;
    rig.flaskMesh.visible = false;
  } else if (state === 'mare_call') {
    hipsY = 0.96;
    torsoRx = -0.2;
    // Left arm raises skyward in invocation while right arm braces vāle
    lShX = -2.35;
    lElX = -0.2;
    rShX = -0.15;
    rShZ = -0.28;
    headRx = -0.3;
  } else if (state === 'hitstun') {
    hipsY = 0.84;
    torsoRx = -0.48;
    headRx = -0.35;
    rShX = 0.25;
    rShZ = -0.72;
    lShZ = 0.72;
    oneHandWpX = 0.4;
  } else if (state === 'knockdown') {
    if (phaseProgress < 0.42) {
      const k = easeOutExpo(phaseProgress / 0.42);
      hipsY = THREE.MathUtils.lerp(0.84, 0.24, k);
      hipsRx = THREE.MathUtils.lerp(-0.2, -Math.PI * 0.46, k);
      torsoRx = 0.25;
      rShZ = -0.95;
      lShZ = 0.95;
      lHipX = -0.35;
      rHipX = -0.25;
    } else {
      const k = (phaseProgress - 0.42) / 0.58;
      hipsY = THREE.MathUtils.lerp(0.24, 0.94, k);
      hipsRx = THREE.MathUtils.lerp(-Math.PI * 0.46, 0, k);
      torsoRx = THREE.MathUtils.lerp(0.45, 0.12, k);
      rShX = THREE.MathUtils.lerp(0.4, -0.22, k);
      lHipX = THREE.MathUtils.lerp(-0.7, 0, k);
      lKneeX = THREE.MathUtils.lerp(0.9, 0.05, k);
    }
  } else if (state === 'dead') {
    if (deathVariant === 'slam_launch') {
      // Thrown onto stone -> brief stillness -> tragic last reach skyward -> arm drops limp
      if (phaseProgress < 0.32) {
        const k = easeOutExpo(phaseProgress / 0.32);
        hipsY = THREE.MathUtils.lerp(0.84, 0.2, k);
        hipsRx = THREE.MathUtils.lerp(-0.18, -Math.PI * 0.47, k);
        hipsRz = -0.14 * k;
        torsoRx = THREE.MathUtils.lerp(-0.22, 0.14, k);
        headRx = THREE.MathUtils.lerp(-0.28, 0.18, k);
        lHipX = -0.32 * k;
        rHipX = -0.18 * k;
        lKneeX = 0.35 * k;
        rKneeX = 0.48 * k;
        lShX = -0.25;
        lShZ = THREE.MathUtils.lerp(0.4, 1.15, k);
        lElX = -0.28;
        rShX = -0.25;
        rShZ = THREE.MathUtils.lerp(-0.4, -1.15, k);
        rElX = -0.25;
        oneHandWpX = THREE.MathUtils.lerp(0.75, 1.48, k);
        cloakX = 0.22;
      } else if (phaseProgress < 0.56) {
        hipsY = 0.18;
        hipsRx = -Math.PI * 0.48;
        hipsRz = -0.14;
        torsoRx = 0.12;
        headRx = 0.12;
        headRy = 0.16;
        lHipX = -0.22;
        rHipX = -0.16;
        lKneeX = 0.28;
        rKneeX = 0.38;
        lShX = 0.12;
        lShZ = 1.08;
        lElX = -0.24;
        rShX = 0.08;
        rShZ = -1.08;
        rElX = -0.22;
        oneHandWpX = 1.48;
        cloakX = 0.12;
      } else if (phaseProgress < 0.8) {
        const k = easeOutCubic((phaseProgress - 0.56) / 0.24);
        const tremor = Math.sin(t * 28) * 0.05;
        hipsY = 0.18;
        hipsRx = -Math.PI * 0.48;
        hipsRz = -0.14;
        torsoRx = THREE.MathUtils.lerp(0.12, 0.22, k);
        headRx = THREE.MathUtils.lerp(0.12, 0.34, k);
        headRy = THREE.MathUtils.lerp(0.16, 0.22, k);
        lHipX = -0.22;
        rHipX = -0.16;
        lKneeX = 0.28;
        rKneeX = 0.38;
        lShX = THREE.MathUtils.lerp(0.12, -1.32, k);
        lShZ = THREE.MathUtils.lerp(1.08, 0.28, k);
        lElX = THREE.MathUtils.lerp(-0.24, -0.32, k) + tremor;
        rShX = 0.08;
        rShZ = -1.08;
        rElX = -0.22;
        oneHandWpX = 1.48;
        cloakX = 0.12;
      } else {
        const k = easeOutExpo((phaseProgress - 0.8) / 0.2);
        hipsY = 0.18;
        hipsRx = -Math.PI * 0.48;
        hipsRz = -0.14;
        torsoRx = THREE.MathUtils.lerp(0.22, 0.06, k);
        headRx = THREE.MathUtils.lerp(0.34, -0.18, k);
        headRy = THREE.MathUtils.lerp(0.22, 0.46, k);
        headRz = 0.18 * k;
        lHipX = -0.22;
        rHipX = -0.16;
        lKneeX = 0.22;
        rKneeX = 0.32;
        lShX = THREE.MathUtils.lerp(-1.32, 0.12, k);
        lShZ = THREE.MathUtils.lerp(0.28, 0.94, k);
        lElX = -0.22;
        rShX = 0.12;
        rShZ = -1.12;
        rElX = -0.2;
        oneHandWpX = 1.5;
        cloakX = 0.1;
      }
    } else if (deathVariant === 'guard_shatter') {
      // Guard blown wide -> drops to both knees gazing skyward -> backward collapse
      if (phaseProgress < 0.28) {
        const k = easeOutCubic(phaseProgress / 0.28);
        hipsY = THREE.MathUtils.lerp(0.88, 0.78, k);
        torsoRx = THREE.MathUtils.lerp(0.14, -0.42, k);
        headRx = THREE.MathUtils.lerp(-0.04, -0.38, k);
        lShX = 0.22 * k;
        lShZ = THREE.MathUtils.lerp(0.25, 1.12, k);
        lElX = -0.38;
        rShX = 0.22 * k;
        rShZ = THREE.MathUtils.lerp(-0.25, -1.12, k);
        rElX = -0.38;
        oneHandWpX = 0.92;
        cloakX = 0.35;
      } else if (phaseProgress < 0.58) {
        const k = easeOutCubic((phaseProgress - 0.28) / 0.3);
        hipsY = THREE.MathUtils.lerp(0.78, 0.48, k);
        hipsRx = 0.06 * k;
        torsoRx = THREE.MathUtils.lerp(-0.42, -0.22, k);
        headRx = THREE.MathUtils.lerp(-0.38, -0.28, k);
        lHipX = -0.14 * k;
        rHipX = -0.14 * k;
        lKneeX = THREE.MathUtils.lerp(0.1, 1.48, k);
        rKneeX = THREE.MathUtils.lerp(0.1, 1.48, k);
        lShX = THREE.MathUtils.lerp(0.22, 0.18, k);
        lShZ = THREE.MathUtils.lerp(1.12, 0.42, k);
        lElX = -0.25;
        rShX = THREE.MathUtils.lerp(0.22, 0.16, k);
        rShZ = THREE.MathUtils.lerp(-1.12, -0.42, k);
        rElX = -0.28;
        oneHandWpX = THREE.MathUtils.lerp(0.92, 1.38, k);
        cloakX = 0.18;
      } else {
        const k = easeOutExpo((phaseProgress - 0.58) / 0.42);
        hipsY = THREE.MathUtils.lerp(0.48, 0.18, k);
        hipsRx = THREE.MathUtils.lerp(0.06, -Math.PI * 0.48, k);
        hipsRy = -0.24 * k;
        hipsRz = -0.16 * k;
        torsoRx = THREE.MathUtils.lerp(-0.22, 0.1, k);
        headRx = THREE.MathUtils.lerp(-0.28, 0.12, k);
        headRy = -0.36 * k;
        lHipX = -0.18;
        rHipX = -0.18;
        lKneeX = THREE.MathUtils.lerp(1.48, 0.32, k);
        rKneeX = THREE.MathUtils.lerp(1.48, 0.32, k);
        lShX = THREE.MathUtils.lerp(0.18, -0.1, k);
        lShZ = THREE.MathUtils.lerp(0.42, 1.08, k);
        lElX = -0.22;
        rShX = THREE.MathUtils.lerp(0.16, -0.15, k);
        rShZ = THREE.MathUtils.lerp(-0.42, -1.08, k);
        rElX = -0.24;
        oneHandWpX = THREE.MathUtils.lerp(1.38, 1.48, k);
        cloakX = 0.1;
      }
    } else {
      // 'kneel_collapse': stagger & clutch chest -> drop onto knees leaning on vāle -> sway -> topple forward
      if (phaseProgress < 0.22) {
        const k = easeOutCubic(phaseProgress / 0.22);
        hipsY = THREE.MathUtils.lerp(0.94, 0.78, k);
        torsoRx = THREE.MathUtils.lerp(0.08, 0.28, k);
        torsoRy = -0.22 * k;
        headRx = 0.26 * k;
        lHipX = -0.15 * k;
        rHipX = 0.22 * k;
        lKneeX = THREE.MathUtils.lerp(0.05, 0.42, k);
        rKneeX = THREE.MathUtils.lerp(0.05, 0.28, k);
        lShX = THREE.MathUtils.lerp(0.08, -0.85, k);
        lShZ = THREE.MathUtils.lerp(0.22, -0.52, k);
        lElX = THREE.MathUtils.lerp(-0.35, -1.45, k);
        rShX = THREE.MathUtils.lerp(-0.42, -0.28, k);
        rShZ = -0.28;
        rElX = -0.55;
        oneHandWpX = THREE.MathUtils.lerp(0.88, 1.38, k);
        cloakX = 0.24;
      } else if (phaseProgress < 0.44) {
        const k = easeOutCubic((phaseProgress - 0.22) / 0.22);
        hipsY = THREE.MathUtils.lerp(0.78, 0.5, k);
        hipsRx = 0.1 * k;
        torsoRx = THREE.MathUtils.lerp(0.28, 0.44, k);
        torsoRy = THREE.MathUtils.lerp(-0.22, 0.08, k);
        headRx = THREE.MathUtils.lerp(0.26, 0.56, k);
        lHipX = THREE.MathUtils.lerp(-0.15, -0.18, k);
        rHipX = THREE.MathUtils.lerp(0.22, -0.1, k);
        lKneeX = THREE.MathUtils.lerp(0.42, 1.48, k);
        rKneeX = THREE.MathUtils.lerp(0.28, 1.5, k);
        lShX = -0.85;
        lShZ = -0.52;
        lElX = -1.45;
        rShX = THREE.MathUtils.lerp(-0.28, -0.52, k);
        rShZ = -0.32;
        rElX = THREE.MathUtils.lerp(-0.55, -0.32, k);
        oneHandWpX = THREE.MathUtils.lerp(1.38, 2.05, k);
        cloakX = 0.2;
      } else if (phaseProgress < 0.64) {
        const k = (phaseProgress - 0.44) / 0.2;
        const sway = Math.sin(k * Math.PI * 1.5) * 0.08;
        hipsY = THREE.MathUtils.lerp(0.5, 0.45, k);
        hipsRx = 0.12;
        torsoRx = THREE.MathUtils.lerp(0.44, 0.58, k);
        torsoRz = sway;
        headRx = THREE.MathUtils.lerp(0.56, 0.74, k);
        lHipX = -0.18;
        rHipX = -0.1;
        lKneeX = 1.48;
        rKneeX = 1.5;
        lShX = THREE.MathUtils.lerp(-0.85, -0.35, k);
        lShZ = THREE.MathUtils.lerp(-0.52, 0.28, k);
        lElX = THREE.MathUtils.lerp(-1.45, -0.45, k);
        rShX = -0.52;
        rShZ = -0.34;
        rElX = -0.32;
        oneHandWpX = 2.05;
        cloakX = 0.16;
      } else {
        const k = easeOutExpo((phaseProgress - 0.64) / 0.36);
        hipsY = THREE.MathUtils.lerp(0.45, 0.21, k);
        hipsRx = THREE.MathUtils.lerp(0.12, Math.PI * 0.46, k);
        hipsRy = 0.22 * k;
        hipsRz = 0.34 * k;
        torsoRx = THREE.MathUtils.lerp(0.58, 0.12, k);
        torsoRz = 0.08 * k;
        headRx = THREE.MathUtils.lerp(0.74, 0.16, k);
        headRy = -0.48 * k;
        headRz = -0.18 * k;
        lHipX = -0.18;
        rHipX = -0.14;
        lKneeX = THREE.MathUtils.lerp(1.48, 0.28, k);
        rKneeX = THREE.MathUtils.lerp(1.5, 0.28, k);
        lShX = THREE.MathUtils.lerp(-0.35, -0.52, k);
        lShZ = THREE.MathUtils.lerp(0.28, 0.88, k);
        lElX = THREE.MathUtils.lerp(-0.45, -0.35, k);
        rShX = THREE.MathUtils.lerp(-0.52, -0.26, k);
        rShZ = THREE.MathUtils.lerp(-0.34, -0.96, k);
        rElX = -0.28;
        oneHandWpX = THREE.MathUtils.lerp(2.05, 1.55, k);
        oneHandWpZ = THREE.MathUtils.lerp(0.15, 0.65, k);
        cloakX = 0.14;
      }
    }
  }

  if (state !== 'heal') {
    rig.flaskMesh.visible = true;
  }

  // Hips & Torso: direct for explosive attack arcs / roll / knockdown; smoothly damped for dead collapse
  const directBody = directAttackPose || state === 'roll' || state === 'knockdown';
  const bodyLambda = state === 'dead' ? 11 : l;
  rig.hips.position.x = directBody ? 0 : damp(rig.hips.position.x, hipsX, bodyLambda, dt);
  rig.hips.position.y = directBody ? hipsY : damp(rig.hips.position.y, hipsY, bodyLambda, dt);
  if (state === 'roll' || state === 'knockdown') {
    rig.hips.rotation.x = hipsRx;
    rig.hips.rotation.y = hipsRy;
    rig.hips.rotation.z = 0;
  } else if (state === 'dead') {
    dampEuler(rig.hips.rotation, hipsRx, hipsRy, hipsRz, bodyLambda, dt);
  } else {
    rig.hips.rotation.x = 0;
    rig.hips.rotation.y = directBody ? hipsRy : damp(rig.hips.rotation.y, hipsRy, l, dt);
    rig.hips.rotation.z = directBody ? 0 : damp(rig.hips.rotation.z, hipsRz, l, dt);
  }

  if (directAttackPose) {
    rig.torso.rotation.set(torsoRx, torsoRy, torsoRz, 'YXZ');
  } else {
    dampEuler(rig.torso.rotation, torsoRx, torsoRy, torsoRz, bodyLambda, dt);
  }
  dampEuler(rig.head.rotation, headRx, headRy, headRz, bodyLambda, dt);

  if (twoHanded) {
    if (directAttackPose) {
      rig.weaponPivot.position.set(wpPosX, wpPosY, wpPosZ);
      rig.weaponPivot.rotation.set(wpRotX, wpRotY, wpRotZ, 'YXZ');
    } else {
      rig.weaponPivot.position.x = damp(rig.weaponPivot.position.x, wpPosX, l, dt);
      rig.weaponPivot.position.y = damp(rig.weaponPivot.position.y, wpPosY, l, dt);
      rig.weaponPivot.position.z = damp(rig.weaponPivot.position.z, wpPosZ, l, dt);
      dampEuler(rig.weaponPivot.rotation, wpRotX, wpRotY, wpRotZ, l, dt);
    }

    _targetR
      .copy(RIGHT_GRIP_LOCAL)
      .applyQuaternion(rig.weaponPivot.quaternion)
      .add(rig.weaponPivot.position);
    _targetL
      .copy(LEFT_GRIP_LOCAL)
      .applyQuaternion(rig.weaponPivot.quaternion)
      .add(rig.weaponPivot.position);
    solveArmIK(rig.rightShoulder, rig.rightElbow, _targetR, poleR);
    solveArmIK(rig.leftShoulder, rig.leftElbow, _targetL, poleL);
  } else {
    dampEuler(rig.leftShoulder.rotation, lShX, lShY, lShZ, bodyLambda, dt);
    dampEuler(rig.leftElbow.rotation, lElX, 0, 0, bodyLambda, dt);
    dampEuler(rig.rightShoulder.rotation, rShX, rShY, rShZ, bodyLambda, dt);
    dampEuler(rig.rightElbow.rotation, rElX, 0, 0, bodyLambda, dt);
    attachWeaponToRightHand(rig, oneHandWpX, oneHandWpY, oneHandWpZ);
  }

  dampEuler(rig.leftHip.rotation, lHipX, 0, lHipZ, bodyLambda, dt);
  dampEuler(rig.leftKnee.rotation, lKneeX, 0, 0, bodyLambda, dt);
  dampEuler(rig.rightHip.rotation, rHipX, 0, rHipZ, bodyLambda, dt);
  dampEuler(rig.rightKnee.rotation, rKneeX, 0, 0, bodyLambda, dt);
  const flutter =
    state === 'dead'
      ? 0
      : Math.sin(t * (4.2 + moveSpeed * 0.5)) * (0.04 + Math.min(0.1, moveSpeed * 0.01));
  dampEuler(rig.cloakPivot.rotation, cloakX, 0, cloakZ, bodyLambda * 0.55, dt);
  dampEuler(
    rig.cloakMid.rotation,
    cloakX * 0.35 + flutter,
    0,
    cloakZ * 0.55,
    bodyLambda * 0.36,
    dt,
  );
  dampEuler(
    rig.cloakTail.rotation,
    cloakX * 0.28 - flutter * 1.35,
    0,
    cloakZ * 0.65,
    bodyLambda * 0.24,
    dt,
  );
}
