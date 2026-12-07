import * as THREE from 'three';
import {
  createCorruptedRibbonTexture,
  createLielvardeBeltTexture,
  createWeatheredOakTexture,
} from '../art/textures.ts';
import {
  isHitInMeleeArc,
  resolveShrineAction,
  type ShrineAction,
  type ShrineKind,
  type ShrineResolution,
} from '../combat/combatMath.ts';

const WORLD_UP = new THREE.Vector3(0, 1, 0);

export type ShrineStatus = 'intact' | 'claimed' | 'exposed' | 'sprung' | 'sealed';

interface ShatterPiece {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  restY: number;
  restitution: number;
  settled: boolean;
}

export interface WaysideShrine {
  id: 'left' | 'right';
  kind: ShrineKind;
  status: ShrineStatus;
  position: THREE.Vector3;
  group: THREE.Group;
  structureGroup: THREE.Group;
  bloodPool: THREE.Group;
  bloodPoolMat: THREE.MeshStandardMaterial;
  exposeElapsed: number;
  light: THREE.PointLight;
  ribbonMat: THREE.MeshStandardMaterial;
  charmMesh: THREE.Mesh;
  wisps: THREE.Mesh[];
}

function createPuddleGeometry(
  baseRadius: number,
  segments: number,
  seed: number,
): THREE.CircleGeometry {
  const geo = new THREE.CircleGeometry(baseRadius, segments);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 1; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const r = Math.hypot(x, y);
    if (r < 1e-5) continue;
    const angle = Math.atan2(y, x);
    const wobble =
      1 +
      0.16 * Math.sin(angle * 3 + seed) +
      0.11 * Math.cos(angle * 5 - seed * 1.7) +
      0.06 * Math.sin(angle * 7 + seed * 2.3);
    pos.setXY(i, (x / r) * baseRadius * wobble, (y / r) * baseRadius * wobble);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

export class ShrinesManager {
  readonly group = new THREE.Group();
  readonly shrines: WaysideShrine[] = [];

  private readonly shatterGroup = new THREE.Group();
  private readonly shatterPieces: ShatterPiece[] = [];
  private readonly mareRibbonTex = createLielvardeBeltTexture();
  private readonly witchRibbonTex = createCorruptedRibbonTexture();
  private readonly oakTex = createWeatheredOakTexture();

  private readonly shatterOakMat = new THREE.MeshStandardMaterial({
    color: 0x4b3828,
    map: this.oakTex,
    roughness: 0.88,
    flatShading: true,
  });
  private readonly shatterBloodOakMat = new THREE.MeshStandardMaterial({
    color: 0x471210,
    map: this.oakTex,
    roughness: 0.65,
    flatShading: true,
  });
  private readonly shatterStoneMat = new THREE.MeshStandardMaterial({
    color: 0x4e524e,
    roughness: 0.92,
    flatShading: true,
  });
  private readonly shatterRibbonMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: this.witchRibbonTex,
    roughness: 0.82,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  private readonly shatterCharmMat = new THREE.MeshStandardMaterial({
    color: 0xb8a378,
    emissive: 0x3b120e,
    emissiveIntensity: 0.35,
    roughness: 0.55,
    flatShading: true,
  });

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    this.group.add(this.shatterGroup);
    this.shrines.push(this.buildShrine('left', new THREE.Vector3(-3.8, 0, 25.0)));
    this.shrines.push(this.buildShrine('right', new THREE.Vector3(3.8, 0, 25.0)));
    this.reset(true);
  }

  getOccluders(): THREE.Object3D[] {
    return this.shrines.map((s) => s.structureGroup);
  }

  private buildShrine(id: 'left' | 'right', pos: THREE.Vector3): WaysideShrine {
    const sGroup = new THREE.Group();
    sGroup.position.copy(pos);
    sGroup.rotation.y = id === 'left' ? 0.55 : -0.55;
    this.group.add(sGroup);

    const oakMat = new THREE.MeshStandardMaterial({
      color: 0x4b3828,
      map: this.oakTex,
      roughness: 0.88,
      flatShading: true,
    });
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0x4e524e,
      roughness: 0.92,
      flatShading: true,
    });

    const structureGroup = new THREE.Group();
    sGroup.add(structureGroup);

    // Stone plinth & carved wayside pillar
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.68, 0.34, 7), stoneMat);
    plinth.position.y = 0.17;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    structureGroup.add(plinth);

    const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.55, 0.32), oakMat);
    post.position.y = 1.05;
    post.castShadow = true;
    structureGroup.add(post);

    // Pitched wayside roof
    for (const side of [-1, 1] as const) {
      const roof = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.09, 0.72), oakMat);
      roof.position.set(side * 0.22, 1.98, 0);
      roof.rotation.z = -side * 0.55;
      roof.castShadow = true;
      structureGroup.add(roof);
    }

    // Woven ribbon wrapped around shrine pillar
    const ribbonMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.mareRibbonTex,
      roughness: 0.82,
      flatShading: true,
    });
    const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.22, 8), ribbonMat);
    ribbon.position.y = 1.18;
    structureGroup.add(ribbon);

    // Carved wooden horse charm / offering plate
    const charmMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.18, 0),
      new THREE.MeshStandardMaterial({
        color: 0xd19f52,
        emissive: 0x6b3e12,
        emissiveIntensity: 0.65,
        roughness: 0.55,
        flatShading: true,
      }),
    );
    charmMesh.position.set(0, 1.54, 0.18);
    structureGroup.add(charmMesh);

    // Glossy crimson blood pool revealed when the disguised witch shrine is struck
    const seed = id === 'left' ? 0.7 : 3.4;
    const bloodPool = new THREE.Group();
    bloodPool.visible = false;
    sGroup.add(bloodPool);

    const bloodPoolMat = new THREE.MeshStandardMaterial({
      color: 0x520609,
      emissive: 0x260204,
      emissiveIntensity: 0.45,
      roughness: 0.1,
      metalness: 0.18,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const bloodCoreMat = new THREE.MeshStandardMaterial({
      color: 0x260204,
      emissive: 0x140102,
      emissiveIntensity: 0.35,
      roughness: 0.07,
      metalness: 0.22,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });

    const mainPool = new THREE.Mesh(createPuddleGeometry(1.55, 24, seed), bloodPoolMat);
    mainPool.rotation.x = -Math.PI / 2;
    mainPool.position.y = 0.036;
    bloodPool.add(mainPool);

    const corePool = new THREE.Mesh(createPuddleGeometry(0.92, 18, seed + 2.1), bloodCoreMat);
    corePool.rotation.x = -Math.PI / 2;
    corePool.position.y = 0.041;
    bloodPool.add(corePool);

    const satelliteSpecs = [
      { angle: 0.4, dist: 1.45, rad: 0.32, s: 1.1 },
      { angle: 2.0, dist: 1.72, rad: 0.24, s: 2.6 },
      { angle: 3.6, dist: 1.38, rad: 0.28, s: 4.1 },
      { angle: 5.1, dist: 1.85, rad: 0.2, s: 5.3 },
      { angle: 0.95, dist: 2.15, rad: 0.16, s: 6.2 },
      { angle: 1.55, dist: 2.45, rad: 0.12, s: 7.4 },
      { angle: 2.75, dist: 2.02, rad: 0.19, s: 8.1 },
      { angle: 3.25, dist: 2.62, rad: 0.11, s: 9.5 },
      { angle: 4.45, dist: 2.28, rad: 0.15, s: 10.3 },
      { angle: 5.75, dist: 1.7, rad: 0.21, s: 11.7 },
    ];
    for (const sat of satelliteSpecs) {
      const satMesh = new THREE.Mesh(createPuddleGeometry(sat.rad, 12, sat.s + seed), bloodPoolMat);
      satMesh.rotation.x = -Math.PI / 2;
      satMesh.position.set(Math.cos(sat.angle) * sat.dist, 0.036, Math.sin(sat.angle) * sat.dist);
      bloodPool.add(satMesh);
    }

    const light = new THREE.PointLight(0xffaa44, 4.2, 8.5, 1.8);
    light.position.set(0, 1.65, 0.3);
    sGroup.add(light);

    // Orbiting wisps (golden fireflies for Mare, dark buzzing flies for Witch)
    const wisps: THREE.Mesh[] = [];
    for (let i = 0; i < 9; i++) {
      const wisp = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.036, 0),
        new THREE.MeshBasicMaterial({ color: 0xffd27a }),
      );
      sGroup.add(wisp);
      wisps.push(wisp);
    }

    return {
      id,
      kind: 'mare',
      status: 'intact',
      position: pos.clone(),
      group: sGroup,
      structureGroup,
      bloodPool,
      bloodPoolMat,
      exposeElapsed: 0,
      light,
      ribbonMat,
      charmMesh,
      wisps,
    };
  }

  private clearShatterPieces(): void {
    for (const piece of this.shatterPieces) {
      this.shatterGroup.remove(piece.mesh);
      piece.mesh.geometry.dispose();
    }
    this.shatterPieces.length = 0;
  }

  private spawnShrineShatter(shrine: WaysideShrine, impactDir?: THREE.Vector3): void {
    const shrineYaw = shrine.group.rotation.y;
    const dir = new THREE.Vector3();
    if (impactDir) {
      dir.set(impactDir.x, 0, impactDir.z);
    }
    if (dir.lengthSq() > 1e-4) {
      dir.normalize();
    } else {
      dir.set(Math.sin(shrineYaw), 0, Math.cos(shrineYaw));
    }

    const addPiece = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      lx: number,
      ly: number,
      lz: number,
      rx: number,
      ry: number,
      rz: number,
      radialSpeed: number,
      dirKick: number,
      upSpeed: number,
      spinRate: number,
      restY: number,
      restitution: number,
      castShadow = false,
      scale?: [number, number, number],
    ): void => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = castShadow;
      if (scale) {
        mesh.scale.set(scale[0], scale[1], scale[2]);
      }

      const worldPos = new THREE.Vector3(lx, ly, lz)
        .applyAxisAngle(WORLD_UP, shrineYaw)
        .add(shrine.position);
      mesh.position.copy(worldPos);
      mesh.rotation.set(rx, ry + shrineYaw, rz, 'YXZ');
      this.shatterGroup.add(mesh);

      const out = new THREE.Vector3(
        worldPos.x - shrine.position.x,
        0,
        worldPos.z - shrine.position.z,
      );
      if (out.lengthSq() < 1e-4) {
        const ang = Math.random() * Math.PI * 2;
        out.set(Math.cos(ang), 0, Math.sin(ang));
      } else {
        out.normalize();
      }

      const vel = new THREE.Vector3(
        out.x * radialSpeed + dir.x * dirKick + (Math.random() - 0.5) * 1.1,
        upSpeed,
        out.z * radialSpeed + dir.z * dirKick + (Math.random() - 0.5) * 1.1,
      );
      const angVel = new THREE.Vector3(
        (Math.random() > 0.5 ? 1 : -1) * spinRate * (0.65 + Math.random() * 0.55),
        (Math.random() - 0.5) * spinRate * 1.4,
        (Math.random() - 0.5) * spinRate * 1.3,
      );

      this.shatterPieces.push({
        mesh,
        vel,
        angVel,
        restY,
        restitution,
        settled: false,
      });
    };

    // 1. 4 pitched roof halves
    for (const side of [-1, 1] as const) {
      for (const zHalf of [-0.18, 0.18] as const) {
        addPiece(
          new THREE.BoxGeometry(0.62, 0.09, 0.33),
          this.shatterOakMat,
          side * 0.22,
          1.98,
          zHalf,
          0,
          0,
          -side * 0.55,
          2.6 + Math.random() * 1.6,
          3.0 + Math.random() * 1.8,
          4.0 + Math.random() * 2.0,
          5.0 + Math.random() * 6.0,
          0.065,
          0.38,
          true,
        );
      }
    }

    // 2. 5 broken oak post chunks
    const postHeights = [0.45, 0.76, 1.08, 1.38, 1.66];
    for (let i = 0; i < postHeights.length; i++) {
      const y = postHeights[i];
      const kickFactor = 0.7 + (i / (postHeights.length - 1)) * 0.5;
      addPiece(
        new THREE.BoxGeometry(
          0.22 + Math.random() * 0.08,
          0.26 + Math.random() * 0.08,
          0.2 + Math.random() * 0.08,
        ),
        i % 2 === 0 ? this.shatterOakMat : this.shatterBloodOakMat,
        (Math.random() - 0.5) * 0.12,
        y,
        (Math.random() - 0.5) * 0.12,
        (Math.random() - 0.5) * 0.3,
        (Math.random() - 0.5) * 0.5,
        (Math.random() - 0.5) * 0.3,
        2.4 + Math.random() * 2.0,
        (2.0 + Math.random() * 2.2) * kickFactor,
        2.6 + Math.random() * 2.6,
        5.0 + Math.random() * 7.0,
        0.11,
        0.36,
        true,
      );
    }

    // 3. 5 jagged wood splinters
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2 + Math.random() * 0.5;
      const y = 0.55 + Math.random() * 1.17;
      addPiece(
        new THREE.BoxGeometry(
          0.06 + Math.random() * 0.03,
          0.32 + Math.random() * 0.16,
          0.05 + Math.random() * 0.03,
        ),
        i < 3 ? this.shatterBloodOakMat : this.shatterOakMat,
        Math.cos(ang) * 0.14,
        y,
        Math.sin(ang) * 0.14,
        (Math.random() - 0.5) * 0.6,
        ang,
        (Math.random() - 0.5) * 0.6,
        3.0 + Math.random() * 2.4,
        2.6 + Math.random() * 2.4,
        3.4 + Math.random() * 3.2,
        8.0 + Math.random() * 8.0,
        0.045,
        0.4,
      );
    }

    // 4. 6 heavy stone plinth chunks
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      addPiece(
        new THREE.DodecahedronGeometry(0.18 + Math.random() * 0.05, 0),
        this.shatterStoneMat,
        Math.cos(ang) * 0.36,
        0.17,
        Math.sin(ang) * 0.36,
        Math.random() * Math.PI,
        Math.random() * Math.PI,
        Math.random() * Math.PI,
        2.3 + Math.random() * 1.7,
        1.1 + Math.random() * 1.3,
        1.8 + Math.random() * 1.6,
        3.0 + Math.random() * 4.0,
        0.12,
        0.26,
        true,
        [1.15, 0.72, 1.0],
      );
    }

    // 5. 3 torn corrupted ribbon scraps
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2 + 0.4;
      addPiece(
        new THREE.BoxGeometry(0.24, 0.11, 0.025),
        this.shatterRibbonMat,
        Math.cos(ang) * 0.24,
        1.18,
        Math.sin(ang) * 0.24,
        (Math.random() - 0.5) * 0.5,
        ang,
        (Math.random() - 0.5) * 0.5,
        2.4 + Math.random() * 1.8,
        2.2 + Math.random() * 1.6,
        3.0 + Math.random() * 2.2,
        7.0 + Math.random() * 7.0,
        0.035,
        0.18,
      );
    }

    // 6. 3 broken charm shards
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2 + 0.2;
      addPiece(
        new THREE.TetrahedronGeometry(0.085, 0),
        this.shatterCharmMat,
        Math.cos(ang) * 0.08,
        1.54 + (Math.random() - 0.5) * 0.08,
        0.18 + Math.sin(ang) * 0.08,
        Math.random() * Math.PI,
        Math.random() * Math.PI,
        Math.random() * Math.PI,
        2.8 + Math.random() * 2.0,
        2.8 + Math.random() * 2.0,
        3.6 + Math.random() * 2.2,
        9.0 + Math.random() * 7.0,
        0.05,
        0.44,
      );
    }
  }

  reset(randomize = true): void {
    this.clearShatterPieces();
    const mareOnLeft = randomize ? Math.random() < 0.5 : true;
    this.shrines[0].kind = mareOnLeft ? 'mare' : 'witch';
    this.shrines[1].kind = mareOnLeft ? 'witch' : 'mare';

    for (const s of this.shrines) {
      s.status = 'intact';
      s.exposeElapsed = 0;
      s.group.visible = true;
      s.structureGroup.visible = true;
      s.structureGroup.scale.set(1, 1, 1);
      s.structureGroup.position.set(0, 0, 0);
      s.bloodPool.visible = false;
      s.bloodPool.scale.set(1, 1, 1);
      s.charmMesh.visible = true;

      const charmMat = s.charmMesh.material as THREE.MeshStandardMaterial;
      if (s.kind === 'mare') {
        s.ribbonMat.map = this.mareRibbonTex;
        s.ribbonMat.color.setHex(0xffffff);
        s.light.color.setHex(0xffa844);
        s.light.intensity = 4.5;
        charmMat.color.setHex(0xd6a456);
        charmMat.emissive.setHex(0x884e12);
        charmMat.emissiveIntensity = 0.7;
        for (let i = 0; i < s.wisps.length; i++) {
          s.wisps[i].visible = i < 4; // 4 gentle golden fireflies
          (s.wisps[i].material as THREE.MeshBasicMaterial).color.setHex(0xffd27a);
          s.wisps[i].scale.setScalar(1.0);
        }
      } else {
        // Witch's Disguise: inviting from afar, subtly wrong up close
        s.ribbonMat.map = this.witchRibbonTex;
        s.ribbonMat.color.setHex(0xffffff);
        s.light.color.setHex(0xf2a44c);
        s.light.intensity = 4.2;
        charmMat.color.setHex(0xb8a378);
        charmMat.emissive.setHex(0x554218);
        charmMat.emissiveIntensity = 0.45;
        for (let i = 0; i < s.wisps.length; i++) {
          s.wisps[i].visible = true; // 9 dark nervous buzzing flies
          (s.wisps[i].material as THREE.MeshBasicMaterial).color.setHex(0x161914);
          s.wisps[i].scale.setScalar(0.95);
        }
      }
      s.ribbonMat.needsUpdate = true;
    }
  }

  getNearestInteractable(playerPos: THREE.Vector3, maxDist = 2.4): WaysideShrine | null {
    let best: WaysideShrine | null = null;
    let bestDistSq = maxDist * maxDist;
    for (const s of this.shrines) {
      if (s.status !== 'intact') continue;
      const dx = s.position.x - playerPos.x;
      const dz = s.position.z - playerPos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 <= bestDistSq) {
        best = s;
        bestDistSq = d2;
      }
    }
    return best;
  }

  /**
   * Returns proximity [0..1] to an intact Witch shrine for spatial audio cues.
   */
  getWitchProximity(playerPos: THREE.Vector3): number {
    for (const s of this.shrines) {
      if (s.kind !== 'witch' || s.status !== 'intact') continue;
      const dist = Math.hypot(s.position.x - playerPos.x, s.position.z - playerPos.z);
      if (dist < 6.0) {
        return Math.max(0, 1 - dist / 6.0);
      }
    }
    return 0;
  }

  resolveAction(
    shrine: WaysideShrine,
    action: ShrineAction,
    impactDir?: THREE.Vector3,
  ): ShrineResolution | null {
    if (shrine.status !== 'intact') return null;

    const resolution = resolveShrineAction(shrine.kind, action);
    if (resolution.outcome === 'mare_blessed') {
      shrine.status = 'claimed';
      shrine.light.color.setHex(0xffe099);
      shrine.light.intensity = 2.4;
    } else if (resolution.outcome === 'witch_trap') {
      shrine.status = 'sprung';
      shrine.light.color.setHex(0x4a8c52);
      shrine.light.intensity = 1.2;
      shrine.charmMesh.visible = false;
    } else if (resolution.outcome === 'witch_exposed') {
      shrine.status = 'exposed';
      shrine.exposeElapsed = 0;
      shrine.structureGroup.visible = false;
      shrine.light.color.setHex(0x8f1116);
      shrine.light.intensity = 3.6;
      shrine.charmMesh.visible = false;
      shrine.bloodPool.visible = true;
      shrine.bloodPool.scale.set(0.16, 1, 0.16);
      this.spawnShrineShatter(shrine, impactDir);
    } else if (resolution.outcome === 'mare_desecrated') {
      shrine.status = 'sealed';
      shrine.light.intensity = 0.15;
      shrine.charmMesh.visible = false;
    }

    for (const w of shrine.wisps) {
      w.visible = false;
    }

    if (resolution.closeOtherShrine) {
      for (const other of this.shrines) {
        if (other !== shrine && other.status === 'intact') {
          other.status = 'sealed';
          other.light.intensity = 0.35;
          other.charmMesh.visible = false;
          for (const w of other.wisps) w.visible = false;
        }
      }
    }

    return resolution;
  }

  checkStrikeHit(
    attackerPos: THREE.Vector3,
    attackerYaw: number,
    range: number,
    halfAngleRad: number,
  ): { shrine: WaysideShrine; resolution: ShrineResolution } | null {
    for (const s of this.shrines) {
      if (s.status !== 'intact') continue;
      if (
        isHitInMeleeArc(
          { x: attackerPos.x, z: attackerPos.z },
          attackerYaw,
          { x: s.position.x, z: s.position.z },
          range,
          halfAngleRad,
          0.6,
        )
      ) {
        const impactDir = new THREE.Vector3(
          s.position.x - attackerPos.x,
          0,
          s.position.z - attackerPos.z,
        );
        if (impactDir.lengthSq() < 1e-4) {
          impactDir.set(Math.sin(attackerYaw), 0, Math.cos(attackerYaw));
        } else {
          impactDir.normalize();
        }
        const res = this.resolveAction(s, 'strike', impactDir);
        if (res) {
          return { shrine: s, resolution: res };
        }
      }
    }
    return null;
  }

  update(time: number, dt = 0.016): void {
    for (const s of this.shrines) {
      if (s.status === 'exposed') {
        s.exposeElapsed += dt;

        const poolT = Math.min(1, s.exposeElapsed / 0.65);
        const poolEase = 1 - Math.pow(1 - poolT, 3);
        const poolScale = THREE.MathUtils.lerp(0.16, 1.0, poolEase);
        s.bloodPool.scale.set(poolScale, 1, poolScale);

        const lightFade = Math.min(1, s.exposeElapsed / 1.1);
        s.light.intensity = THREE.MathUtils.lerp(3.6, 0.55, lightFade);
        s.bloodPoolMat.emissiveIntensity = 0.42 + Math.sin(time * 2.2) * 0.06;
        continue;
      }

      if (s.status !== 'intact') continue;

      if (s.kind === 'mare') {
        s.light.intensity = 4.4 + Math.sin(time * 2.5) * 0.35;
        s.charmMesh.rotation.y = time * 0.7;
        for (let i = 0; i < s.wisps.length; i++) {
          if (!s.wisps[i].visible) continue;
          const a = time * 1.1 + i * 1.57;
          s.wisps[i].position.set(
            Math.cos(a) * 0.48,
            1.35 + Math.sin(time * 1.8 + i) * 0.2,
            Math.sin(a) * 0.48,
          );
        }
      } else {
        // Periodic cold marsh-green flicker every ~2.4s (visible up close!)
        const pulse = Math.sin((time * Math.PI * 2) / 2.4);
        if (pulse > 0.78) {
          s.light.color.setHex(0x6da665);
          s.light.intensity = 2.9;
        } else {
          s.light.color.setHex(0xf2a44c);
          s.light.intensity = 4.1 + Math.sin(time * 6.5) * 0.4;
        }
        s.charmMesh.rotation.y = Math.sin(time * 1.4) * 0.15;
        for (let i = 0; i < s.wisps.length; i++) {
          const a = time * (5.2 + (i % 3)) + i * 0.72;
          const rad = 0.32 + Math.sin(time * 4 + i) * 0.14;
          s.wisps[i].position.set(
            Math.cos(a) * rad,
            1.28 + Math.sin(time * 8.5 + i * 1.9) * 0.22,
            Math.sin(a) * rad,
          );
        }
      }
    }

    for (const piece of this.shatterPieces) {
      if (piece.settled) continue;
      piece.vel.y -= 18.5 * dt;
      piece.mesh.position.addScaledVector(piece.vel, dt);
      piece.mesh.rotation.x += piece.angVel.x * dt;
      piece.mesh.rotation.y += piece.angVel.y * dt;
      piece.mesh.rotation.z += piece.angVel.z * dt;

      if (piece.mesh.position.y < piece.restY) {
        piece.mesh.position.y = piece.restY;
        if (piece.vel.y < -0.9) {
          piece.vel.y = -piece.vel.y * piece.restitution;
        } else {
          piece.vel.y = 0;
        }
        piece.vel.x *= 0.58;
        piece.vel.z *= 0.58;
        piece.angVel.multiplyScalar(0.6);

        if (
          piece.mesh.position.y <= piece.restY + 0.002 &&
          Math.hypot(piece.vel.x, piece.vel.z) < 0.16 &&
          Math.abs(piece.vel.y) < 0.12
        ) {
          piece.vel.set(0, 0, 0);
          piece.angVel.set(0, 0, 0);
          piece.settled = true;
        }
      }
    }
  }
}
