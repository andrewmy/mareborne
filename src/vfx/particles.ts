import * as THREE from 'three';
import { createSeveredHeadMesh } from '../art/trisgalvisModel.ts';
import { classifyHitFeedback } from '../combat/combatMath.ts';

const _headAxis = new THREE.Vector3();
const _headQuat = new THREE.Quaternion();
const _headDir = new THREE.Vector3();
const _headOffset = new THREE.Vector3();

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  scale0: number;
  expandRate?: number;
  baseOpacity?: number;
  twinkleFreq?: number;
  twinklePhase?: number;
  swirlAmp?: number;
  swirlFreq?: number;
  spinSpeed?: number;
  softFadeIn?: boolean;
  stretchAlongVel?: number;
  groundBounce?: number;
}

interface Shockwave {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  minRadius: number;
  maxRadius: number;
}

interface SeveredHeadBody {
  group: THREE.Group;
  eyeMat: THREE.MeshStandardMaterial;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  radius: number;
  rolling: boolean;
  settled: boolean;
  age: number;
  settledAge: number;
  trailAccum: number;
  mistAccum: number;
  smokeAccum: number;
}

/**
 * Real-time weapon ribbon trail connecting weaponBase and weaponTip across active swing frames.
 */
export class WeaponTrail {
  private readonly mesh: THREE.Mesh;
  private readonly maxSegments = 26;
  private readonly positions: Float32Array;
  private readonly samples: { base: THREE.Vector3; tip: THREE.Vector3 }[] = [];
  private readonly mat: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene, color: number) {
    this.positions = new Float32Array(this.maxSegments * 2 * 3);
    const indices: number[] = [];
    for (let i = 0; i < this.maxSegments - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setIndex(indices);

    this.mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  update(active: boolean, baseObj: THREE.Object3D, tipObj: THREE.Object3D): void {
    if (!active) {
      if (this.samples.length > 0) {
        this.samples.pop();
      }
      if (this.samples.length < 2) {
        this.mesh.visible = false;
        this.samples.length = 0;
        return;
      }
    } else {
      const base = new THREE.Vector3();
      const tip = new THREE.Vector3();
      baseObj.getWorldPosition(base);
      tipObj.getWorldPosition(tip);
      if (this.samples.length > 0 && tip.distanceTo(this.samples[0].tip) > 0.32) {
        const prev = this.samples[0];
        this.samples.unshift({
          base: prev.base.clone().lerp(base, 0.5),
          tip: prev.tip.clone().lerp(tip, 0.5),
        });
      }
      this.samples.unshift({ base, tip });
      while (this.samples.length > this.maxSegments) {
        this.samples.pop();
      }
    }

    if (this.samples.length < 2) {
      this.mesh.visible = false;
      return;
    }

    this.mesh.visible = true;
    const count = this.samples.length;
    for (let i = 0; i < this.maxSegments; i++) {
      const sample = this.samples[Math.min(i, count - 1)];
      const idx = i * 6;
      this.positions[idx] = sample.base.x;
      this.positions[idx + 1] = sample.base.y;
      this.positions[idx + 2] = sample.base.z;
      this.positions[idx + 3] = sample.tip.x;
      this.positions[idx + 4] = sample.tip.y;
      this.positions[idx + 5] = sample.tip.z;
    }

    const posAttr = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    posAttr.needsUpdate = true;
    this.mat.opacity = active ? 0.78 : 0.36;
  }

  clear(): void {
    this.samples.length = 0;
    this.mesh.visible = false;
  }
}

/**
 * Lightweight pooled 3D burst particles + expanding ground shockwave rings.
 */
export class VfxSystem {
  private readonly particles: Particle[] = [];
  private readonly shockwaves: Shockwave[] = [];
  private readonly severedHeads: SeveredHeadBody[] = [];
  private readonly sharedGeo = new THREE.OctahedronGeometry(0.08, 0);
  private readonly dustGeo = new THREE.DodecahedronGeometry(0.24, 0);
  private readonly warningRing: THREE.Mesh;
  private readonly impactLight: THREE.PointLight;
  private impactLightTimer = 0;
  private impactLightMax = 0.11;
  private impactLightPeak = 24;

  constructor(private readonly scene: THREE.Scene) {
    const warnGeo = new THREE.RingGeometry(1.15, 1.48, 28);
    const warnMat = new THREE.MeshBasicMaterial({
      color: 0xff5a1f,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.warningRing = new THREE.Mesh(warnGeo, warnMat);
    this.warningRing.rotation.x = -Math.PI / 2;
    this.warningRing.visible = false;
    this.scene.add(this.warningRing);

    this.impactLight = new THREE.PointLight(0xffbe66, 0, 14, 1.6);
    this.scene.add(this.impactLight);
  }

  setSlamWarning(pos: THREE.Vector3 | null, progress = 0): void {
    if (!pos) {
      this.warningRing.visible = false;
      return;
    }
    this.warningRing.visible = true;
    this.warningRing.position.set(pos.x, 0.06, pos.z);
    const mat = this.warningRing.material as THREE.MeshBasicMaterial;
    mat.opacity = 0.25 + progress * 0.55;
    const pulse = 1.9 + Math.sin(progress * Math.PI * 6) * 0.22;
    this.warningRing.scale.setScalar(pulse);
  }

  spawnBurst(
    pos: THREE.Vector3,
    color: number,
    count = 14,
    speed = 5.5,
    gravity = 9.8,
    scale = 1.0,
  ): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.sharedGeo, mat);
      mesh.position.copy(pos);
      mesh.scale.setScalar(scale);
      this.scene.add(mesh);

      const theta = Math.random() * Math.PI * 2;
      const up = 0.25 + Math.random() * 0.95;
      const s = speed * (0.45 + Math.random() * 0.75);
      const vel = new THREE.Vector3(Math.cos(theta) * s, up * s, Math.sin(theta) * s);

      this.particles.push({
        mesh,
        vel,
        life: 0,
        maxLife: 0.28 + Math.random() * 0.26,
        gravity,
        scale0: scale,
      });
    }
  }

  /**
   * Spawns billowing translucent dust puffs that expand and rise on heavy impacts, rolls, or jumps.
   */
  spawnDustCloud(pos: THREE.Vector3, count = 12, spread = 2.6, height = 1.6): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x6f685c : 0x524c42,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.dustGeo, mat);
      const angle = Math.random() * Math.PI * 2;
      const rad = Math.random() * spread * 0.45;
      mesh.position.set(
        pos.x + Math.cos(angle) * rad,
        Math.max(0.14, pos.y + 0.14),
        pos.z + Math.sin(angle) * rad,
      );
      const scale0 = 0.75 + Math.random() * 0.85;
      mesh.scale.setScalar(scale0);
      this.scene.add(mesh);

      const outSpeed = spread * (0.65 + Math.random() * 0.85);
      const vel = new THREE.Vector3(
        Math.cos(angle) * outSpeed,
        height * (0.45 + Math.random() * 0.65),
        Math.sin(angle) * outSpeed,
      );

      this.particles.push({
        mesh,
        vel,
        life: 0,
        maxLife: 0.65 + Math.random() * 0.35,
        gravity: 0.9,
        scale0,
        expandRate: 2.1,
        baseOpacity: 0.48,
      });
    }
  }

  /**
   * Spawns heavy tumbling dark stone/earth debris chunks on colossal slams.
   */
  spawnDebris(pos: THREE.Vector3, count = 14): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x3f3932 : 0x2a2520,
        transparent: true,
        opacity: 0.95,
      });
      const mesh = new THREE.Mesh(this.sharedGeo, mat);
      mesh.position.set(pos.x, Math.max(0.15, pos.y), pos.z);
      const scale0 = 1.4 + Math.random() * 1.4;
      mesh.scale.setScalar(scale0);
      this.scene.add(mesh);

      const angle = Math.random() * Math.PI * 2;
      const spd = 3.2 + Math.random() * 5.2;
      const vel = new THREE.Vector3(
        Math.cos(angle) * spd,
        4.5 + Math.random() * 5.0,
        Math.sin(angle) * spd,
      );

      this.particles.push({
        mesh,
        vel,
        life: 0,
        maxLife: 0.55 + Math.random() * 0.3,
        gravity: 16.0,
        scale0,
      });
    }
  }

  spawnShockwave(
    pos: THREE.Vector3,
    color: number,
    maxRadius = 3.4,
    duration = 0.42,
    minRadius = 0.55,
  ): void {
    const geo = new THREE.RingGeometry(0.84, 1.0, 36);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos.x, 0.1, pos.z);
    mesh.rotation.x = -Math.PI / 2;
    this.scene.add(mesh);

    this.shockwaves.push({
      mesh,
      life: 0,
      maxLife: duration,
      minRadius,
      maxRadius,
    });
  }

  /**
   * High-impact melee contact burst: light hits emit crisp sparks; heavy/high-damage and critical
   * hits add focused arterial blood sprays scaled to the blow's weight.
   */
  spawnHitImpact(
    pos: THREE.Vector3,
    heavy: boolean,
    crit = false,
    impactDir?: THREE.Vector3,
    damage = 0,
  ): void {
    const kind = classifyHitFeedback(damage, heavy, crit);
    const tier: 'sparks' | 'medium' | 'heavy' | 'crit' =
      kind === 'crit_blood_spray'
        ? 'crit'
        : kind === 'blood_spray'
          ? heavy
            ? 'heavy'
            : 'medium'
          : 'sparks';

    const impactCfg = {
      sparks: {
        lightColor: 0xffd699,
        lightPeak: 18,
        coreColor: 0xffdf99,
        coreScale: 2.8,
        ringMaxRadius: 1.4,
        sparkCount: 22,
        sparkSpeed: 7.5,
        sparkScale: 0.95,
      },
      medium: {
        lightColor: 0xd4141c,
        lightPeak: 22,
        coreColor: 0xd41c24,
        coreScale: 1.5,
        ringMaxRadius: 0.9,
        sparkCount: 3,
        sparkSpeed: 7.0,
        sparkScale: 0.8,
      },
      heavy: {
        lightColor: 0xd4141c,
        lightPeak: 30,
        coreColor: 0xd41c24,
        coreScale: 1.8,
        ringMaxRadius: 1.1,
        sparkCount: 0,
        sparkSpeed: 0,
        sparkScale: 0,
      },
      crit: {
        lightColor: 0xff4822,
        lightPeak: 36,
        coreColor: 0xfff3b8,
        coreScale: 2.8,
        ringMaxRadius: 2.0,
        sparkCount: 8,
        sparkSpeed: 9.5,
        sparkScale: 1.0,
      },
    }[tier];

    this.impactLight.color.setHex(impactCfg.lightColor);
    this.impactLight.position.copy(pos);
    this.impactLightMax = 0.11;
    this.impactLightPeak = impactCfg.lightPeak;
    this.impactLight.intensity = this.impactLightPeak;
    this.impactLightTimer = this.impactLightMax;

    // Additive starburst flash core
    const coreMat = new THREE.MeshBasicMaterial({
      color: impactCfg.coreColor,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreMesh = new THREE.Mesh(this.sharedGeo, coreMat);
    coreMesh.position.copy(pos);
    coreMesh.scale.setScalar(impactCfg.coreScale);
    this.scene.add(coreMesh);
    this.particles.push({
      mesh: coreMesh,
      vel: new THREE.Vector3(0, 0, 0),
      life: 0,
      maxLife: 0.11,
      gravity: 0,
      scale0: impactCfg.coreScale,
      expandRate: 2.2,
      baseOpacity: 0.95,
    });

    // Crisp angled impact ring flash
    const ringGeo = new THREE.RingGeometry(0.28, 0.56, 20);
    const ringMat = new THREE.MeshBasicMaterial({
      color: impactCfg.lightColor,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.copy(pos);
    ringMesh.rotation.set(Math.random() * 0.9, Math.random() * Math.PI, Math.random() * 0.6);
    this.scene.add(ringMesh);
    this.shockwaves.push({
      mesh: ringMesh,
      life: 0,
      maxLife: 0.16,
      minRadius: 0.4,
      maxRadius: impactCfg.ringMaxRadius,
    });

    if (impactCfg.sparkCount > 0) {
      this.spawnBurst(
        pos,
        impactCfg.lightColor,
        impactCfg.sparkCount,
        impactCfg.sparkSpeed,
        8.5,
        impactCfg.sparkScale,
      );
    }

    if (tier !== 'sparks') {
      this.spawnHeavyHitBloodSpray(pos, impactDir, tier);
    }
  }

  /**
   * Tall Abductor-Virgin-style dust plume, tumbling stone debris, and bright orange sparks on chain slam.
   */
  spawnChainSlamImpact(pos: THREE.Vector3): void {
    this.impactLight.color.setHex(0xffa642);
    this.impactLight.position.set(pos.x, Math.max(0.6, pos.y + 0.5), pos.z);
    this.impactLightMax = 0.11;
    this.impactLightPeak = 30;
    this.impactLight.intensity = 30;
    this.impactLightTimer = this.impactLightMax;

    for (let i = 0; i < 18; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x767066 : 0x524e46,
        transparent: true,
        opacity: 0.54,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.dustGeo, mat);
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 0.9;
      mesh.position.set(pos.x + Math.cos(a) * r, 0.14, pos.z + Math.sin(a) * r);
      const scale0 = 0.8 + Math.random() * 0.85;
      mesh.scale.setScalar(scale0);
      this.scene.add(mesh);

      const hSpd = 1.2 + Math.random() * 1.6;
      const vSpd = 4.2 + Math.random() * 4.2;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(a) * hSpd, vSpd, Math.sin(a) * hSpd),
        life: 0,
        maxLife: 0.65 + Math.random() * 0.35,
        gravity: 3.4,
        scale0,
        expandRate: 2.2,
        baseOpacity: 0.54,
      });
    }

    this.spawnDebris(pos, 16);
    this.spawnBurst(pos, 0xffaa44, 24, 8.5, 11.5, 1.15);
    this.spawnShockwave(pos, 0xff8c38, 2.8, 0.32, 0.35);
  }

  /**
   * Bright trailing floor sparks & grit sprayed opposite drag direction as the flail scrapes stone.
   */
  spawnDragSparks(pos: THREE.Vector3, dragDir: THREE.Vector3): void {
    const backX = -dragDir.x;
    const backZ = -dragDir.z;
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xffbb44 : 0xffe28a,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.sharedGeo, mat);
      mesh.position.set(pos.x, Math.max(0.12, pos.y), pos.z);
      const scale0 = 0.72 + Math.random() * 0.45;
      mesh.scale.setScalar(scale0);
      this.scene.add(mesh);

      const jitterX = (Math.random() - 0.5) * 3.4;
      const jitterZ = (Math.random() - 0.5) * 3.4;
      const fwdSpd = 3.2 + Math.random() * 4.0;
      const vel = new THREE.Vector3(
        backX * fwdSpd + jitterX,
        2.4 + Math.random() * 3.1,
        backZ * fwdSpd + jitterZ,
      );

      this.particles.push({
        mesh,
        vel,
        life: 0,
        maxLife: 0.22 + Math.random() * 0.16,
        gravity: 11.5,
        scale0,
      });
    }
    this.spawnDustCloud(pos, 1, 0.75, 0.75);
  }

  /**
   * Monumental Jump R2 crater impact: dynamic amber flash, dual shockwaves, rising dust column, debris, and sparks.
   */
  spawnJumpHeavyCrater(pos: THREE.Vector3): void {
    this.impactLight.color.setHex(0xffb454);
    this.impactLight.position.set(pos.x, 0.55, pos.z);
    this.impactLightMax = 0.14;
    this.impactLightPeak = 9.5;
    this.impactLight.intensity = 9.5;
    this.impactLightTimer = 0.14;

    this.spawnShockwave(pos.clone().setY(0.1), 0xffb347, 3.3, 0.34, 0.35);
    this.spawnShockwave(pos.clone().setY(0.1), 0xc9b492, 5.0, 0.48, 0.5);

    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x7b7468 : 0x575249,
        transparent: true,
        opacity: 0.54,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.dustGeo, mat);
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 0.65;
      mesh.position.set(pos.x + Math.cos(a) * r, 0.14, pos.z + Math.sin(a) * r);
      const scale0 = 0.8 + Math.random() * 0.75;
      mesh.scale.setScalar(scale0);
      this.scene.add(mesh);

      const hSpd = 0.8 + Math.random() * 1.8;
      const vSpd = 2.6 + Math.random() * 2.2;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(a) * hSpd, vSpd, Math.sin(a) * hSpd),
        life: 0,
        maxLife: 0.75 + Math.random() * 0.4,
        gravity: 2.4,
        scale0,
        expandRate: 2.3,
        baseOpacity: 0.54,
      });
    }

    this.spawnDebris(pos, 20);
    this.spawnBurst(pos.clone().setY(0.16), 0xffd282, 28, 7.2, 12.0, 1.25);
  }

  /**
   * Dust ring and kicked stone fragments when Trīsgalvis launches into a leaping slam.
   */
  spawnBossJumpTakeoff(pos: THREE.Vector3): void {
    this.spawnShockwave(pos.clone().setY(0.1), 0x9b8c74, 3.6, 0.34, 0.45);
    this.spawnDustCloud(pos, 14, 3.2, 1.9);
    this.spawnDebris(pos, 8);
  }

  /**
   * Colossal seismic crater impact for Trīsgalvis's jump-slam: amber flash, triple shockwaves,
   * rising dust column, heavy stone debris, and bright sparks.
   */
  spawnBossJumpTremor(
    pos: THREE.Vector3,
    shockwaveRadius = 9.6,
    shockwaveDuration = 0.48,
    minRadius = 2.0,
  ): void {
    this.impactLight.color.setHex(0xff9838);
    this.impactLight.position.set(pos.x, 0.75, pos.z);
    this.impactLightMax = 0.18;
    this.impactLightPeak = 28;
    this.impactLight.intensity = 28;
    this.impactLightTimer = 0.18;

    this.spawnShockwave(pos.clone().setY(0.1), 0xffb347, 4.2, 0.32, 0.45);
    this.spawnShockwave(pos.clone().setY(0.1), 0xc9b492, 6.4, 0.46, 0.65);
    this.spawnShockwave(
      pos.clone().setY(0.1),
      0xff6a24,
      shockwaveRadius,
      shockwaveDuration,
      minRadius,
    );

    for (let i = 0; i < 22; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x7b7468 : 0x575249,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.dustGeo, mat);
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 1.05;
      mesh.position.set(pos.x + Math.cos(a) * r, 0.14, pos.z + Math.sin(a) * r);
      const scale0 = 0.9 + Math.random() * 0.9;
      mesh.scale.setScalar(scale0);
      this.scene.add(mesh);

      const hSpd = 1.1 + Math.random() * 2.0;
      const vSpd = 3.2 + Math.random() * 3.0;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(a) * hSpd, vSpd, Math.sin(a) * hSpd),
        life: 0,
        maxLife: 0.8 + Math.random() * 0.45,
        gravity: 2.4,
        scale0,
        expandRate: 2.35,
        baseOpacity: 0.56,
      });
    }

    this.spawnDebris(pos, 26);
    this.spawnBurst(pos.clone().setY(0.18), 0xffb852, 34, 8.2, 12.0, 1.35);
  }

  private emitBloodDroplets(
    pos: THREE.Vector3,
    count: number,
    opts: {
      baseAngle: number;
      halfConeRad: number;
      jitterRadius: number;
      yMinOffset: number;
      ySpan: number;
      horizMin: number;
      horizSpan: number;
      upMin: number;
      upSpan: number;
      gravity: number;
      lifeMin: number;
      lifeSpan: number;
      scaleMin: number;
      scaleSpan: number;
      stretchMin: number;
      stretchSpan: number;
      groundBounce: number;
    },
  ): void {
    const bloodColors = [0xc9161e, 0xe02028, 0x910c12, 0x5c0609];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: bloodColors[i % bloodColors.length],
        transparent: true,
        opacity: 0.96,
      });
      const mesh = new THREE.Mesh(this.sharedGeo, mat);
      const jitterAng = Math.random() * Math.PI * 2;
      const jitterR = Math.random() * opts.jitterRadius;
      mesh.position.set(
        pos.x + Math.cos(jitterAng) * jitterR,
        Math.max(0.15, pos.y + opts.yMinOffset + Math.random() * opts.ySpan),
        pos.z + Math.sin(jitterAng) * jitterR,
      );
      const scale0 = opts.scaleMin + Math.random() * opts.scaleSpan;
      mesh.scale.setScalar(scale0);
      this.scene.add(mesh);

      const sprayAng = opts.baseAngle + (Math.random() * 2 - 1) * opts.halfConeRad;
      const horizSpd = opts.horizMin + Math.random() * opts.horizSpan;
      const upSpd = opts.upMin + Math.random() * opts.upSpan;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(sprayAng) * horizSpd, upSpd, Math.sin(sprayAng) * horizSpd),
        life: 0,
        maxLife: opts.lifeMin + Math.random() * opts.lifeSpan,
        gravity: opts.gravity,
        scale0,
        baseOpacity: 0.96,
        stretchAlongVel: opts.stretchMin + Math.random() * opts.stretchSpan,
        groundBounce: opts.groundBounce,
      });
    }
  }

  private emitBloodMist(
    pos: THREE.Vector3,
    count: number,
    dir: THREE.Vector3,
    opts: {
      jitterRadius: number;
      yMinOffset: number;
      ySpan: number;
      scaleMin: number;
      scaleSpan: number;
      outMin: number;
      outSpan: number;
      dirBiasMin: number;
      dirBiasSpan: number;
      upMin: number;
      upSpan: number;
      lifeMin: number;
      lifeSpan: number;
      expandRate: number;
      baseOpacity: number;
    },
  ): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x7d0d13 : 0x52070b,
        transparent: true,
        opacity: opts.baseOpacity,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.dustGeo, mat);
      const ang = Math.random() * Math.PI * 2;
      const r = Math.random() * opts.jitterRadius;
      mesh.position.set(
        pos.x + Math.cos(ang) * r,
        Math.max(0.2, pos.y + opts.yMinOffset + Math.random() * opts.ySpan),
        pos.z + Math.sin(ang) * r,
      );
      const scale0 = opts.scaleMin + Math.random() * opts.scaleSpan;
      mesh.scale.setScalar(scale0);
      this.scene.add(mesh);

      const out = opts.outMin + Math.random() * opts.outSpan;
      const dirBias = opts.dirBiasMin + Math.random() * opts.dirBiasSpan;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          Math.cos(ang) * out + dir.x * dirBias,
          opts.upMin + Math.random() * opts.upSpan,
          Math.sin(ang) * out + dir.z * dirBias,
        ),
        life: 0,
        maxLife: opts.lifeMin + Math.random() * opts.lifeSpan,
        gravity: 1.1,
        scale0,
        expandRate: opts.expandRate,
        baseOpacity: opts.baseOpacity,
      });
    }
  }

  /**
   * Focused directional blood spray for medium/heavy/critical melee hits (smaller than the full
   * shrine shatter).
   */
  spawnHeavyHitBloodSpray(
    pos: THREE.Vector3,
    impactDir?: THREE.Vector3,
    tier: 'medium' | 'heavy' | 'crit' = 'heavy',
  ): void {
    const outDir = new THREE.Vector3();
    if (impactDir) {
      outDir.set(-impactDir.x, 0, -impactDir.z);
    }
    if (outDir.lengthSq() > 1e-4) {
      outDir.normalize();
    } else {
      outDir.set(0, 0, 1);
    }
    const baseAngle = Math.atan2(outDir.z, outDir.x) + (Math.random() - 0.5) * 0.9;
    const angledDir = new THREE.Vector3(Math.cos(baseAngle), 0, Math.sin(baseAngle));

    const cfg = {
      medium: {
        fanCount: 22,
        burstCount: 12,
        mistCount: 6,
        scaleMin: 1.05,
        scaleSpan: 0.75,
        horizMin: 3.8,
        horizSpan: 4.8,
        upMin: 1.8,
        upSpan: 3.0,
        lifeMin: 0.48,
        lifeSpan: 0.35,
        mistScaleMin: 0.95,
        mistScaleSpan: 0.65,
        mistOpacity: 0.58,
        mistExpand: 2.0,
      },
      heavy: {
        fanCount: 38,
        burstCount: 20,
        mistCount: 10,
        scaleMin: 1.28,
        scaleSpan: 0.92,
        horizMin: 4.8,
        horizSpan: 6.4,
        upMin: 2.2,
        upSpan: 3.8,
        lifeMin: 0.56,
        lifeSpan: 0.4,
        mistScaleMin: 1.2,
        mistScaleSpan: 0.8,
        mistOpacity: 0.64,
        mistExpand: 2.2,
      },
      crit: {
        fanCount: 48,
        burstCount: 24,
        mistCount: 12,
        scaleMin: 1.42,
        scaleSpan: 0.98,
        horizMin: 5.5,
        horizSpan: 7.0,
        upMin: 2.6,
        upSpan: 4.2,
        lifeMin: 0.62,
        lifeSpan: 0.44,
        mistScaleMin: 1.3,
        mistScaleSpan: 0.85,
        mistOpacity: 0.68,
        mistExpand: 2.3,
      },
    }[tier];

    // 1. Directional slash-fan arterial streaks
    this.emitBloodDroplets(pos, cfg.fanCount, {
      baseAngle,
      halfConeRad: (50 * Math.PI) / 180,
      jitterRadius: 0.22,
      yMinOffset: -0.2,
      ySpan: 0.45,
      horizMin: cfg.horizMin,
      horizSpan: cfg.horizSpan,
      upMin: cfg.upMin,
      upSpan: cfg.upSpan,
      gravity: 15.0,
      lifeMin: cfg.lifeMin,
      lifeSpan: cfg.lifeSpan,
      scaleMin: cfg.scaleMin,
      scaleSpan: cfg.scaleSpan,
      stretchMin: 2.0,
      stretchSpan: 1.4,
      groundBounce: -0.06,
    });

    // 2. Tight wound burst
    this.emitBloodDroplets(pos, cfg.burstCount, {
      baseAngle: 0,
      halfConeRad: Math.PI,
      jitterRadius: 0.18,
      yMinOffset: -0.15,
      ySpan: 0.35,
      horizMin: 1.8,
      horizSpan: 2.2,
      upMin: 1.8,
      upSpan: 2.2,
      gravity: 14.5,
      lifeMin: cfg.lifeMin * 0.9,
      lifeSpan: cfg.lifeSpan * 0.9,
      scaleMin: cfg.scaleMin * 0.88,
      scaleSpan: cfg.scaleSpan * 0.88,
      stretchMin: 1.6,
      stretchSpan: 0.8,
      groundBounce: -0.08,
    });

    // 3. Crimson blood mist
    this.emitBloodMist(pos, cfg.mistCount, angledDir, {
      jitterRadius: 0.28,
      yMinOffset: -0.15,
      ySpan: 0.35,
      scaleMin: cfg.mistScaleMin,
      scaleSpan: cfg.mistScaleSpan,
      outMin: 0.9,
      outSpan: 1.3,
      dirBiasMin: 1.1,
      dirBiasSpan: 1.3,
      upMin: 0.7,
      upSpan: 1.0,
      lifeMin: 0.42,
      lifeSpan: 0.28,
      expandRate: cfg.mistExpand,
      baseOpacity: cfg.mistOpacity,
    });

    if (tier === 'medium') {
      this.spawnShockwave(new THREE.Vector3(pos.x, 0.08, pos.z), 0x9e0f16, 1.7, 0.34, 0.22);
    } else if (tier === 'heavy') {
      this.spawnShockwave(new THREE.Vector3(pos.x, 0.08, pos.z), 0xb3121a, 2.5, 0.38, 0.28);
    } else {
      this.spawnShockwave(new THREE.Vector3(pos.x, 0.08, pos.z), 0xb8141c, 2.7, 0.34, 0.25);
      this.spawnShockwave(new THREE.Vector3(pos.x, 0.07, pos.z), 0x63070c, 3.6, 0.48, 0.4);
    }
  }

  /**
   * Colossal arterial blood spray, neck fountain, mist cloud, and dual ground splash rings when
   * Mother Mare tears off one of Trīsgalvis's heads.
   */
  spawnHeadSeverBloodSpray(pos: THREE.Vector3, kickDir: THREE.Vector3): void {
    const dir = new THREE.Vector3(kickDir.x, 0, kickDir.z);
    if (dir.lengthSq() > 1e-4) {
      dir.normalize();
    } else {
      dir.set(0, 0, -1);
    }
    const baseAngle = Math.atan2(dir.z, dir.x);

    // 1. High-pressure directional arterial jet along kick direction (56 droplets)
    this.emitBloodDroplets(pos, 56, {
      baseAngle,
      halfConeRad: (44 * Math.PI) / 180,
      jitterRadius: 0.38,
      yMinOffset: -0.3,
      ySpan: 0.7,
      horizMin: 6.0,
      horizSpan: 7.5,
      upMin: 2.2,
      upSpan: 4.0,
      gravity: 15.5,
      lifeMin: 0.65,
      lifeSpan: 0.5,
      scaleMin: 1.35,
      scaleSpan: 1.0,
      stretchMin: 2.8,
      stretchSpan: 1.6,
      groundBounce: -0.06,
    });

    // 2. Upward severed-neck fountain (32 droplets)
    this.emitBloodDroplets(pos, 32, {
      baseAngle: 0,
      halfConeRad: Math.PI,
      jitterRadius: 0.28,
      yMinOffset: -0.15,
      ySpan: 0.5,
      horizMin: 1.5,
      horizSpan: 3.3,
      upMin: 4.6,
      upSpan: 4.4,
      gravity: 15.0,
      lifeMin: 0.62,
      lifeSpan: 0.46,
      scaleMin: 1.25,
      scaleSpan: 0.9,
      stretchMin: 2.2,
      stretchSpan: 1.4,
      groundBounce: -0.06,
    });

    // 3. 360° heavy radial blood burst (34 droplets)
    this.emitBloodDroplets(pos, 34, {
      baseAngle: 0,
      halfConeRad: Math.PI,
      jitterRadius: 0.35,
      yMinOffset: -0.35,
      ySpan: 0.7,
      horizMin: 3.0,
      horizSpan: 3.8,
      upMin: 2.4,
      upSpan: 3.2,
      gravity: 14.5,
      lifeMin: 0.58,
      lifeSpan: 0.44,
      scaleMin: 1.15,
      scaleSpan: 0.85,
      stretchMin: 1.8,
      stretchSpan: 1.0,
      groundBounce: -0.08,
    });

    // 4. Heavy crimson blood mist cloud (20 puffs)
    this.emitBloodMist(pos, 20, dir, {
      jitterRadius: 0.55,
      yMinOffset: -0.25,
      ySpan: 0.6,
      scaleMin: 1.35,
      scaleSpan: 1.0,
      outMin: 1.6,
      outSpan: 2.4,
      dirBiasMin: 1.8,
      dirBiasSpan: 2.2,
      upMin: 1.1,
      upSpan: 1.5,
      lifeMin: 0.65,
      lifeSpan: 0.45,
      expandRate: 2.2,
      baseOpacity: 0.66,
    });

    // 5. Dual wide crimson ground splash shockwaves
    this.spawnShockwave(new THREE.Vector3(pos.x, 0.08, pos.z), 0xa81218, 4.4, 0.42, 0.35);
    this.spawnShockwave(new THREE.Vector3(pos.x, 0.07, pos.z), 0x5c070b, 6.4, 0.62, 0.55);
  }

  /**
   * High-pressure directional arterial blood spray, mist, shatter dust, and dual ground splash rings
   * when the disguised Witch shrine is struck and shatters.
   */
  spawnShrineBloodSpray(pos: THREE.Vector3, impactDir?: THREE.Vector3): void {
    this.impactLight.color.setHex(0xb8141c);
    this.impactLight.position.set(pos.x, 1.15, pos.z);
    this.impactLightMax = 0.18;
    this.impactLightPeak = 20;
    this.impactLight.intensity = 20;
    this.impactLightTimer = this.impactLightMax;

    const dir = new THREE.Vector3();
    if (impactDir) {
      dir.set(impactDir.x, 0, impactDir.z);
    }
    if (dir.lengthSq() > 1e-4) {
      dir.normalize();
    } else {
      dir.set(0, 0, -1);
    }
    const baseAngle = Math.atan2(dir.z, dir.x);
    const bloodColors = [0xc9161e, 0xe02028, 0x910c12, 0x5c0609];

    // 1. Directional arterial spray jet (48 particles)
    const coneHalfRad = (42 * Math.PI) / 180;
    for (let i = 0; i < 48; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: bloodColors[i % bloodColors.length],
        transparent: true,
        opacity: 0.96,
      });
      const mesh = new THREE.Mesh(this.sharedGeo, mat);
      const jitterAng = Math.random() * Math.PI * 2;
      const jitterR = Math.random() * 0.28;
      mesh.position.set(
        pos.x + Math.cos(jitterAng) * jitterR,
        0.45 + Math.random() * 1.2,
        pos.z + Math.sin(jitterAng) * jitterR,
      );
      const scale0 = 1.05 + Math.random() * 0.9;
      mesh.scale.setScalar(scale0);
      this.scene.add(mesh);

      const sprayAng = baseAngle + (Math.random() * 2 - 1) * coneHalfRad;
      const horizSpd = 5.2 + Math.random() * 6.0;
      const upSpd = 1.8 + Math.random() * 4.6;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(sprayAng) * horizSpd, upSpd, Math.sin(sprayAng) * horizSpd),
        life: 0,
        maxLife: 0.45 + Math.random() * 0.4,
        gravity: 15.5,
        scale0,
        baseOpacity: 0.96,
        stretchAlongVel: 2.6 + Math.random() * 1.4,
        groundBounce: -0.06,
      });
    }

    // 2. 360° high-pressure blood burst (40 particles)
    for (let i = 0; i < 40; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: bloodColors[(i + 1) % bloodColors.length],
        transparent: true,
        opacity: 0.95,
      });
      const mesh = new THREE.Mesh(this.sharedGeo, mat);
      const ang = Math.random() * Math.PI * 2;
      const jitterR = Math.random() * 0.3;
      mesh.position.set(
        pos.x + Math.cos(ang) * jitterR,
        0.35 + Math.random() * 1.4,
        pos.z + Math.sin(ang) * jitterR,
      );
      const scale0 = 0.95 + Math.random() * 0.85;
      mesh.scale.setScalar(scale0);
      this.scene.add(mesh);

      const horizSpd = 2.6 + Math.random() * 4.2;
      const upSpd = 2.4 + Math.random() * 3.8;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(ang) * horizSpd, upSpd, Math.sin(ang) * horizSpd),
        life: 0,
        maxLife: 0.42 + Math.random() * 0.4,
        gravity: 14.5,
        scale0,
        baseOpacity: 0.95,
        stretchAlongVel: 1.8 + Math.random() * 1.0,
        groundBounce: -0.08,
      });
    }

    // 3. Blood mist aerosol cloud (14 puffs)
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x7d0d13 : 0x52070b,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.dustGeo, mat);
      const ang = Math.random() * Math.PI * 2;
      const r = Math.random() * 0.48;
      mesh.position.set(
        pos.x + Math.cos(ang) * r,
        0.4 + Math.random() * 0.85,
        pos.z + Math.sin(ang) * r,
      );
      const scale0 = 0.9 + Math.random() * 0.75;
      mesh.scale.setScalar(scale0);
      this.scene.add(mesh);

      const out = 1.4 + Math.random() * 2.0;
      const dirBias = 1.4 + Math.random() * 1.6;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          Math.cos(ang) * out + dir.x * dirBias,
          0.9 + Math.random() * 1.2,
          Math.sin(ang) * out + dir.z * dirBias,
        ),
        life: 0,
        maxLife: 0.55 + Math.random() * 0.4,
        gravity: 1.1,
        scale0,
        expandRate: 2.1,
        baseOpacity: 0.62,
      });
    }

    // 4. Stone/wood shatter dust (8 puffs)
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x63594d : 0x4a433b,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.dustGeo, mat);
      const ang = Math.random() * Math.PI * 2;
      const r = Math.random() * 0.45;
      mesh.position.set(
        pos.x + Math.cos(ang) * r,
        0.2 + Math.random() * 1.1,
        pos.z + Math.sin(ang) * r,
      );
      const scale0 = 0.7 + Math.random() * 0.65;
      mesh.scale.setScalar(scale0);
      this.scene.add(mesh);

      const out = 1.6 + Math.random() * 1.8;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(ang) * out, 0.8 + Math.random() * 1.1, Math.sin(ang) * out),
        life: 0,
        maxLife: 0.55 + Math.random() * 0.35,
        gravity: 1.4,
        scale0,
        expandRate: 1.9,
        baseOpacity: 0.4,
      });
    }

    // 5. Dual crimson ground splash shockwaves
    this.spawnShockwave(pos.clone().setY(0.08), 0xa81218, 3.0, 0.34, 0.28);
    this.spawnShockwave(pos.clone().setY(0.07), 0x5c070b, 4.2, 0.52, 0.45);
  }

  /**
   * Spawns rising, swirling, twinkling dust motes and soft ash wisps along dissolving body points.
   */
  spawnDissolveDust(
    points: THREE.Vector3[],
    style: 'kurbads' | 'trisgalvis',
    finalBurst = false,
  ): void {
    if (points.length === 0) return;

    const sparkleColors =
      style === 'kurbads'
        ? [0xfff6dc, 0xffd685, 0xdce8ff, 0xffe4a8]
        : [0xffe89e, 0xffb347, 0xff7828, 0xfff5cc];
    const ashColor = style === 'kurbads' ? 0x9b9284 : 0x6b5c4d;
    const sizeScale = style === 'kurbads' ? 1.0 : 1.45;
    const jitterRadius = style === 'kurbads' ? 0.28 : 0.65;

    const moteCount = finalBurst ? (style === 'kurbads' ? 32 : 52) : style === 'kurbads' ? 5 : 9;
    const ashCount = finalBurst ? (style === 'kurbads' ? 8 : 14) : style === 'kurbads' ? 1 : 3;

    for (let i = 0; i < moteCount; i++) {
      const origin = points[Math.floor(Math.random() * points.length)];
      const color = sparkleColors[i % sparkleColors.length];
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.sharedGeo, mat);
      const ang = Math.random() * Math.PI * 2;
      const r = Math.random() * jitterRadius;
      mesh.position.set(
        origin.x + Math.cos(ang) * r,
        Math.max(0.06, origin.y + (Math.random() - 0.3) * 0.25),
        origin.z + Math.sin(ang) * r,
      );
      mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
      const scale0 = (0.38 + Math.random() * 0.56) * sizeScale;
      mesh.scale.setScalar(scale0);
      this.scene.add(mesh);

      const outSpd = (finalBurst ? 1.25 : 0.48) * (0.35 + Math.random() * 0.9);
      const riseSpd = (finalBurst ? 1.15 : 0.65) + Math.random() * 1.0;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(ang) * outSpd, riseSpd, Math.sin(ang) * outSpd),
        life: 0,
        maxLife: 1.1 + Math.random() * 1.1,
        gravity: -0.45,
        scale0,
        baseOpacity: 0.92,
        twinkleFreq: 12 + Math.random() * 12,
        twinklePhase: Math.random() * Math.PI * 2,
        swirlAmp: 0.35 + Math.random() * 0.5,
        swirlFreq: 2.8 + Math.random() * 2.4,
        spinSpeed: 4 + Math.random() * 5,
        softFadeIn: true,
      });
    }

    for (let i = 0; i < ashCount; i++) {
      const origin = points[Math.floor(Math.random() * points.length)];
      const mat = new THREE.MeshBasicMaterial({
        color: ashColor,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.dustGeo, mat);
      const ang = Math.random() * Math.PI * 2;
      const r = Math.random() * jitterRadius * 0.85;
      mesh.position.set(
        origin.x + Math.cos(ang) * r,
        Math.max(0.1, origin.y + 0.08),
        origin.z + Math.sin(ang) * r,
      );
      const scale0 = (0.45 + Math.random() * 0.55) * sizeScale;
      mesh.scale.setScalar(scale0);
      this.scene.add(mesh);

      const drift = 0.25 + Math.random() * 0.55;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          Math.cos(ang) * drift,
          0.42 + Math.random() * 0.65,
          Math.sin(ang) * drift,
        ),
        life: 0,
        maxLife: 1.05 + Math.random() * 0.75,
        gravity: -0.22,
        scale0,
        expandRate: 1.4,
        baseOpacity: 0.24,
        softFadeIn: true,
      });
    }
  }

  /**
   * Spawns a fiery hoof-impact burst (and arterial/cauterize explosion when a head is torn off).
   */
  spawnMareHeadKickImpact(pos: THREE.Vector3, kickDir: THREE.Vector3, headSevered: boolean): void {
    this.impactLight.color.setHex(headSevered ? 0xffa638 : 0xffbe66);
    this.impactLight.position.copy(pos);
    this.impactLightMax = headSevered ? 0.24 : 0.14;
    this.impactLightPeak = headSevered ? 36 : 24;
    this.impactLight.intensity = this.impactLightPeak;
    this.impactLightTimer = this.impactLightMax;

    this.spawnShockwave(
      new THREE.Vector3(pos.x, 0.1, pos.z),
      headSevered ? 0xff8c2b : 0xffae38,
      headSevered ? 6.2 : 4.2,
      headSevered ? 0.46 : 0.36,
      0.55,
    );

    const sparkCount = headSevered ? 32 : 18;
    for (let i = 0; i < sparkCount; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0xfff3b8 : i % 2 === 0 ? 0xffae38 : 0xff621f,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.sharedGeo, mat);
      mesh.position.copy(pos);
      const scale0 = (headSevered ? 1.35 : 1.05) + Math.random() * 0.55;
      mesh.scale.setScalar(scale0);
      this.scene.add(mesh);

      const spread = new THREE.Vector3(
        (Math.random() - 0.5) * 0.9,
        0.15 + Math.random() * 0.65,
        (Math.random() - 0.5) * 0.9,
      );
      const vel = kickDir
        .clone()
        .multiplyScalar(4.8 + Math.random() * 5.8)
        .addScaledVector(spread, 4.2);

      this.particles.push({
        mesh,
        vel,
        life: 0,
        maxLife: 0.32 + Math.random() * 0.28,
        gravity: 9.5,
        scale0,
      });
    }

    if (headSevered) {
      this.spawnHeadSeverBloodSpray(pos, kickDir);
      this.spawnDustCloud(pos, 12, 2.6, 1.8);
    }
  }

  /**
   * Launches a severed Trīsgalvis head in a prominent arc with trailing arterial blood spray,
   * then bounces, rolls across the ground (inside or beyond the stone ring), and settles.
   */
  spawnSeveredHead(
    pos: THREE.Vector3,
    quat: THREE.Quaternion,
    kickDir: THREE.Vector3,
    scale: number,
    hornSpread: number,
  ): void {
    const { group: headMesh, eyeMat } = createSeveredHeadMesh(scale, hornSpread);
    headMesh.position.set(0, -0.24 * scale, 0);

    const pivot = new THREE.Group();
    pivot.add(headMesh);
    pivot.scale.setScalar(1.6);
    pivot.quaternion.copy(quat);

    _headOffset.set(0, 0.24 * scale * 1.6, 0).applyQuaternion(quat);
    pivot.position.copy(pos).add(_headOffset);
    this.scene.add(pivot);

    _headDir.set(kickDir.x, 0, kickDir.z);
    if (_headDir.lengthSq() > 1e-4) {
      _headDir.normalize();
    } else {
      _headDir.set(0, 0, -1);
    }

    const horizSpd = 9.6 + Math.random() * 2.2;
    const sideJitter = (Math.random() - 0.5) * 2.0;
    const vel = new THREE.Vector3(
      _headDir.x * horizSpd - _headDir.z * sideJitter,
      9.2 + Math.random() * 1.6,
      _headDir.z * horizSpd + _headDir.x * sideJitter,
    );

    const pitchSpd = 6.5 + Math.random() * 2.5;
    const angVel = new THREE.Vector3(
      -_headDir.z * pitchSpd + (Math.random() - 0.5) * 2.8,
      (Math.random() - 0.5) * 4.5,
      _headDir.x * pitchSpd + (Math.random() - 0.5) * 2.8,
    );

    this.severedHeads.push({
      group: pivot,
      eyeMat,
      vel,
      angVel,
      radius: 0.32 * (scale / 0.76),
      rolling: false,
      settled: false,
      age: 0,
      settledAge: 0,
      trailAccum: 0,
      mistAccum: 0,
      smokeAccum: 0,
    });
  }

  /**
   * Emits a subtle rising cauterized ember & ash wisp from a severed Trīsgalvis neck stump.
   */
  spawnStumpEmber(pos: THREE.Vector3): void {
    const isEmber = Math.random() < 0.65;
    const mat = new THREE.MeshBasicMaterial({
      color: isEmber ? (Math.random() < 0.5 ? 0xff9a38 : 0xff5a18) : 0x4b443c,
      transparent: true,
      opacity: isEmber ? 0.92 : 0.42,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(isEmber ? this.sharedGeo : this.dustGeo, mat);
    mesh.position.set(
      pos.x + (Math.random() - 0.5) * 0.22,
      pos.y,
      pos.z + (Math.random() - 0.5) * 0.22,
    );
    const scale0 = isEmber ? 0.55 + Math.random() * 0.35 : 0.36 + Math.random() * 0.25;
    mesh.scale.setScalar(scale0);
    this.scene.add(mesh);

    this.particles.push({
      mesh,
      vel: new THREE.Vector3(
        (Math.random() - 0.5) * 0.6,
        1.1 + Math.random() * 1.0,
        (Math.random() - 0.5) * 0.6,
      ),
      life: 0,
      maxLife: isEmber ? 0.45 + Math.random() * 0.3 : 0.7 + Math.random() * 0.35,
      gravity: isEmber ? -0.35 : -0.2,
      scale0,
      expandRate: isEmber ? undefined : 1.5,
      baseOpacity: isEmber ? 0.92 : 0.42,
    });
  }

  /**
   * Removes and disposes all live particles, shockwaves, and slam indicators on run reset.
   */
  clear(): void {
    for (const p of this.particles) {
      this.scene.remove(p.mesh);
      (p.mesh.material as THREE.Material).dispose();
    }
    this.particles.length = 0;

    for (const sw of this.shockwaves) {
      this.scene.remove(sw.mesh);
      sw.mesh.geometry.dispose();
      (sw.mesh.material as THREE.Material).dispose();
    }
    this.shockwaves.length = 0;

    for (const head of this.severedHeads) {
      this.scene.remove(head.group);
      const disposedMats = new Set<THREE.Material>();
      head.group.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!disposedMats.has(m)) {
            disposedMats.add(m);
            if (m instanceof THREE.MeshStandardMaterial && m.map) {
              m.map.dispose();
            }
            m.dispose();
          }
        }
      });
    }
    this.severedHeads.length = 0;

    this.impactLightTimer = 0;
    this.impactLight.intensity = 0;
    this.warningRing.visible = false;
  }

  update(dt: number): void {
    if (this.impactLightTimer > 0) {
      this.impactLightTimer = Math.max(0, this.impactLightTimer - dt);
      this.impactLight.intensity =
        this.impactLightPeak * (this.impactLightTimer / this.impactLightMax);
    } else {
      this.impactLight.intensity = 0;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }

      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.swirlAmp && p.swirlFreq) {
        const ph = p.life * p.swirlFreq + (p.twinklePhase ?? 0);
        p.mesh.position.x += Math.cos(ph) * p.swirlAmp * dt;
        p.mesh.position.z += Math.sin(ph) * p.swirlAmp * dt;
      }
      if (p.spinSpeed) {
        p.mesh.rotation.x += p.spinSpeed * dt;
        p.mesh.rotation.y += p.spinSpeed * 0.73 * dt;
      }
      if (p.gravity > 0 && p.mesh.position.y < 0.05) {
        p.mesh.position.y = 0.05;
        p.vel.y *= p.groundBounce ?? -0.3;
        if (p.stretchAlongVel) {
          p.vel.x *= 0.3;
          p.vel.z *= 0.3;
        }
      }

      const lifeFrac = p.life / p.maxLife;
      const k = 1 - lifeFrac;
      const fadeIn = p.softFadeIn ? Math.min(1, lifeFrac / 0.12) : 1;
      const twinkle = p.twinkleFreq
        ? 0.42 + 0.58 * (0.5 + 0.5 * Math.sin(p.life * p.twinkleFreq + (p.twinklePhase ?? 0)))
        : 1;
      const scaleMult = p.expandRate
        ? 1 + (1 - k) * p.expandRate
        : p.twinkleFreq
          ? Math.max(0.25, Math.pow(k, 0.7) * (0.75 + 0.25 * twinkle))
          : k;
      const baseS = p.scale0 * (p.stretchAlongVel ? Math.pow(k, 0.55) : scaleMult);
      if (p.stretchAlongVel) {
        const speedSq = p.vel.lengthSq();
        if (speedSq > 0.08 && p.mesh.position.y > 0.06) {
          p.mesh.lookAt(
            p.mesh.position.x + p.vel.x,
            p.mesh.position.y + p.vel.y,
            p.mesh.position.z + p.vel.z,
          );
          p.mesh.scale.set(
            baseS * 0.72,
            baseS * 0.72,
            baseS * p.stretchAlongVel * (0.65 + Math.min(1.6, Math.sqrt(speedSq) / 5.2)),
          );
        } else {
          p.mesh.scale.set(baseS * 1.55, baseS * 0.3, baseS * 1.55);
        }
      } else {
        p.mesh.scale.setScalar(baseS);
      }
      const fadeOut = p.twinkleFreq || p.softFadeIn ? Math.pow(k, 1.35) : k;
      (p.mesh.material as THREE.MeshBasicMaterial).opacity =
        fadeIn * fadeOut * twinkle * (p.baseOpacity ?? 1);
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life += dt;
      if (sw.life >= sw.maxLife) {
        this.scene.remove(sw.mesh);
        sw.mesh.geometry.dispose();
        (sw.mesh.material as THREE.Material).dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      const k = sw.life / sw.maxLife;
      const s = THREE.MathUtils.lerp(sw.minRadius, sw.maxRadius, k);
      sw.mesh.scale.setScalar(s);
      (sw.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - k * 0.8) * 0.85;
    }

    for (const head of this.severedHeads) {
      head.age += dt;
      head.eyeMat.emissiveIntensity = Math.max(0, 1.4 * (1 - head.age / 1.8));

      if (!head.rolling && !head.settled) {
        head.vel.y -= 14.5 * dt;
        head.group.position.addScaledVector(head.vel, dt);

        const angSpeed = head.angVel.length();
        if (angSpeed > 1e-4) {
          _headAxis.copy(head.angVel).divideScalar(angSpeed);
          _headQuat.setFromAxisAngle(_headAxis, angSpeed * dt);
          head.group.quaternion.premultiply(_headQuat);
        }

        head.trailAccum += dt;
        if (head.trailAccum >= 0.02) {
          head.trailAccum = 0;
          const backAng = Math.atan2(-head.vel.z, -head.vel.x) + Math.sin(head.age * 11.5) * 0.85;
          this.emitBloodDroplets(head.group.position, 3, {
            baseAngle: backAng,
            halfConeRad: 0.55,
            jitterRadius: 0.14,
            yMinOffset: -0.1,
            ySpan: 0.2,
            horizMin: 1.4,
            horizSpan: 2.8,
            upMin: 0.4,
            upSpan: 1.8,
            gravity: 13.5,
            lifeMin: 0.48,
            lifeSpan: 0.36,
            scaleMin: 1.0,
            scaleSpan: 0.75,
            stretchMin: 2.3,
            stretchSpan: 1.4,
            groundBounce: -0.06,
          });
        }

        head.mistAccum += dt;
        if (head.mistAccum >= 0.055) {
          head.mistAccum = 0;
          _headDir.set(-head.vel.x, 0, -head.vel.z);
          if (_headDir.lengthSq() > 1e-4) {
            _headDir.normalize();
          } else {
            _headDir.set(0, 0, -1);
          }
          this.emitBloodMist(head.group.position, 1, _headDir, {
            jitterRadius: 0.16,
            yMinOffset: -0.1,
            ySpan: 0.2,
            scaleMin: 0.85,
            scaleSpan: 0.45,
            outMin: 0.5,
            outSpan: 0.7,
            dirBiasMin: 0.9,
            dirBiasSpan: 1.0,
            upMin: 0.3,
            upSpan: 0.6,
            lifeMin: 0.38,
            lifeSpan: 0.22,
            expandRate: 1.85,
            baseOpacity: 0.52,
          });
          if (Math.random() < 0.45) {
            this.spawnBurst(head.group.position, 0xff9232, 1, 1.8, 7.0, 0.7);
          }
        }

        if (head.group.position.y <= head.radius) {
          head.group.position.y = head.radius;
          if (head.vel.y < -1.8) {
            head.vel.y = -head.vel.y * 0.38;
            head.vel.x *= 0.76;
            head.vel.z *= 0.76;
            head.angVel.multiplyScalar(0.72);
            this.spawnDustCloud(head.group.position, 5, 1.1, 0.55);
            this.emitBloodDroplets(head.group.position, 10, {
              baseAngle: 0,
              halfConeRad: Math.PI,
              jitterRadius: 0.2,
              yMinOffset: 0.05,
              ySpan: 0.15,
              horizMin: 1.8,
              horizSpan: 2.6,
              upMin: 1.4,
              upSpan: 2.0,
              gravity: 14.5,
              lifeMin: 0.42,
              lifeSpan: 0.3,
              scaleMin: 0.95,
              scaleSpan: 0.6,
              stretchMin: 1.7,
              stretchSpan: 1.0,
              groundBounce: -0.06,
            });
          } else {
            head.rolling = true;
            head.vel.y = 0;
          }
        }
      } else if (head.rolling && !head.settled) {
        head.group.position.y = head.radius;
        head.group.position.x += head.vel.x * dt;
        head.group.position.z += head.vel.z * dt;

        const drag = Math.exp(-2.1 * dt);
        head.vel.x *= drag;
        head.vel.z *= drag;

        const speed = Math.hypot(head.vel.x, head.vel.z);
        if (speed > 0.02) {
          _headAxis.set(head.vel.z / speed, 0, -head.vel.x / speed);
          const rollAngle = (speed / Math.max(0.28, head.radius)) * dt;
          _headQuat.setFromAxisAngle(_headAxis, rollAngle);
          head.group.quaternion.premultiply(_headQuat);

          _headAxis.set(0, 1, 0);
          _headQuat.setFromAxisAngle(_headAxis, Math.sin(head.age * 16) * 0.22 * dt);
          head.group.quaternion.premultiply(_headQuat);
        }

        if (speed > 0.65) {
          head.trailAccum += dt;
          if (head.trailAccum >= 0.065) {
            head.trailAccum = 0;
            this.emitBloodDroplets(head.group.position, 2, {
              baseAngle: Math.atan2(-head.vel.z, -head.vel.x),
              halfConeRad: 0.9,
              jitterRadius: 0.15,
              yMinOffset: 0.02,
              ySpan: 0.12,
              horizMin: 0.6,
              horizSpan: 1.1,
              upMin: 0.4,
              upSpan: 0.8,
              gravity: 14.5,
              lifeMin: 0.35,
              lifeSpan: 0.25,
              scaleMin: 0.8,
              scaleSpan: 0.45,
              stretchMin: 1.4,
              stretchSpan: 0.8,
              groundBounce: -0.05,
            });
          }
        }

        if (speed < 0.14) {
          head.vel.set(0, 0, 0);
          head.angVel.set(0, 0, 0);
          head.rolling = false;
          head.settled = true;
        }
      } else {
        head.settledAge += dt;
        if (head.settledAge < 6.0) {
          head.smokeAccum += dt;
          if (head.smokeAccum >= 0.26) {
            head.smokeAccum = 0;
            this.spawnStumpEmber(head.group.position);
          }
        }
      }

      if (!head.settled) {
        const maxWorldR = 58;
        const radial = Math.hypot(head.group.position.x, head.group.position.z);
        if (radial > maxWorldR) {
          const s = maxWorldR / radial;
          head.group.position.x *= s;
          head.group.position.z *= s;
          head.vel.set(0, 0, 0);
          head.angVel.set(0, 0, 0);
          head.rolling = false;
          head.settled = true;
        }
      }
    }
  }
}
