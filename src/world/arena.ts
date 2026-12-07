import * as THREE from 'three';
import {
  createBirchBarkTexture,
  createGroundTexture,
  createWeatheredOakTexture,
} from '../art/textures.ts';

export type AtmosphereMode = 'day' | 'night';

export interface BrazierFlicker {
  light: THREE.PointLight;
  flame: THREE.Mesh;
  baseIntensity: number;
  phase: number;
}

export interface ArenaScene {
  group: THREE.Group;
  mistBarrier: THREE.Mesh;
  braziers: BrazierFlicker[];
  occluders: THREE.Object3D[];
  setAtmosphere(mode: AtmosphereMode, renderer: THREE.WebGLRenderer): void;
  update(time: number, arenaLocked: boolean, dt: number): void;
}

/**
 * Builds "The Threshold" — a misty Baltic birch/pine clearing with an approach path,
 * a carved Latvian timber threshold gate (vārti with crossed zirgu galvas),
 * 6 flickering iron braziers, and the circular stone-ring boss arena.
 */
export function createArena(scene: THREE.Scene): ArenaScene {
  scene.background = new THREE.Color(0x101c22);
  scene.fog = new THREE.FogExp2(0x101c22, 0.024);

  const group = new THREE.Group();
  scene.add(group);
  const occluders: THREE.Object3D[] = [];

  // Lighting: cool Baltic twilight sky + warm earth bounce + crisp moonlight + warm braziers
  const hemi = new THREE.HemisphereLight(0x7088a0, 0x2c241d, 1.05);
  group.add(hemi);

  const moon = new THREE.DirectionalLight(0xbfd4e8, 1.35);
  moon.position.set(18, 30, 16);
  moon.castShadow = true;
  moon.shadow.mapSize.set(1024, 1024);
  moon.shadow.camera.near = 2;
  moon.shadow.camera.far = 85;
  const d = 34;
  moon.shadow.camera.left = -d;
  moon.shadow.camera.right = d;
  moon.shadow.camera.top = d;
  moon.shadow.camera.bottom = -d;
  moon.shadow.bias = -0.0005;
  group.add(moon);

  // Soft cool rim fill from opposite side so dark silhouettes stay readable
  const rim = new THREE.DirectionalLight(0x526b84, 0.52);
  rim.position.set(-18, 12, -16);
  group.add(rim);

  // Ground plane
  const groundTex = createGroundTexture();
  const groundMat = new THREE.MeshStandardMaterial({
    map: groundTex,
    roughness: 0.96,
    metalness: 0.02,
  });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(64, 48), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  // Compacted earth & wet-slate cobble circle for the boss ring
  const ringDiscMat = new THREE.MeshStandardMaterial({
    color: 0x2c3334,
    map: groundTex,
    roughness: 0.72,
    metalness: 0.12,
  });
  const ringDisc = new THREE.Mesh(new THREE.CylinderGeometry(18.2, 18.4, 0.08, 42), ringDiscMat);
  ringDisc.position.y = -0.02;
  ringDisc.receiveShadow = true;
  group.add(ringDisc);

  // Approach dirt path from spawn (z=30) to threshold gate (z=19.0)
  const pathMat = new THREE.MeshStandardMaterial({
    color: 0x3a3228,
    map: groundTex,
    roughness: 0.94,
  });
  const path = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.06, 16.0), pathMat);
  path.position.set(0, -0.01, 26.0);
  path.receiveShadow = true;
  group.add(path);

  // Low scattered paving stones & grass tufts inside the ring for crisp speed perception
  const tuftMat = new THREE.MeshStandardMaterial({
    color: 0x3b4933,
    roughness: 0.95,
    flatShading: true,
  });
  const pebbleMat = new THREE.MeshStandardMaterial({
    color: 0x5c605a,
    roughness: 0.9,
    flatShading: true,
  });
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2 + (i % 3) * 0.14;
    const rad = 6.5 + ((i * 19) % 10);
    const sx = Math.sin(a) * rad;
    const sz = Math.cos(a) * rad;
    if (i % 2 === 0) {
      const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.22, 4), tuftMat);
      tuft.position.set(sx, 0.1, sz);
      tuft.rotation.y = a;
      group.add(tuft);
    } else {
      const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16, 0), pebbleMat);
      stone.position.set(sx, 0.04, sz);
      stone.scale.set(1.4, 0.45, 1.1);
      group.add(stone);
    }
  }

  // Shared materials for Baltic stone & timber
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x525754,
    roughness: 0.92,
    flatShading: true,
  });
  const mossStoneMat = new THREE.MeshStandardMaterial({
    color: 0x454f41,
    roughness: 0.94,
    flatShading: true,
  });
  const oakTex = createWeatheredOakTexture();
  const timberMat = new THREE.MeshStandardMaterial({
    color: 0x483628,
    map: oakTex,
    roughness: 0.88,
    flatShading: true,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x2f3237,
    roughness: 0.55,
    metalness: 0.72,
    flatShading: true,
  });

  // Stone ring boundary boulders (dižakmeņi) leaving gateway open around z = +19.0
  const stoneCount = 30;
  for (let i = 0; i < stoneCount; i++) {
    const angle = (i / stoneCount) * Math.PI * 2;
    const bx = Math.sin(angle) * 18.8;
    const bz = Math.cos(angle) * 18.8;
    // Leave entrance gap facing +Z
    if (bz > 16.5 && Math.abs(bx) < 4.2) continue;

    const scale = 1.0 + ((i * 17) % 10) * 0.11;
    const boulder = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.95 * scale, 0),
      i % 2 === 0 ? stoneMat : mossStoneMat,
    );
    boulder.position.set(bx, 0.48 * scale, bz);
    boulder.rotation.set(i * 0.7, i * 1.1, i * 0.4);
    boulder.scale.set(1.25, 0.85, 1.1);
    boulder.castShadow = true;
    boulder.receiveShadow = true;
    group.add(boulder);
    occluders.push(boulder);
  }

  // Carved Latvian timber threshold gate (Vārti) at z = 19.0 (posts 5.4m so Trīsgalvis towers above)
  const gateZ = 19.0;
  for (const side of [-1, 1] as const) {
    const postGroup = new THREE.Group();
    group.add(postGroup);

    const post = new THREE.Mesh(new THREE.BoxGeometry(0.62, 5.4, 0.62), timberMat);
    post.position.set(side * 3.2, 2.7, gateZ);
    post.castShadow = true;
    post.receiveShadow = true;
    postGroup.add(post);

    // Carved post base stone
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.5, 0.84), stoneMat);
    plinth.position.set(side * 3.2, 0.25, gateZ);
    plinth.castShadow = true;
    postGroup.add(plinth);

    occluders.push(postGroup);
  }

  // Gate lintel & pitched roof rafters
  const gateRoofGroup = new THREE.Group();
  group.add(gateRoofGroup);

  const lintel = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.52, 0.68), timberMat);
  lintel.position.set(0, 5.2, gateZ);
  lintel.castShadow = true;
  gateRoofGroup.add(lintel);

  for (const side of [-1, 1] as const) {
    const rafter = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.26, 0.72), timberMat);
    rafter.position.set(side * 1.75, 6.15, gateZ);
    rafter.rotation.z = -side * 0.48;
    rafter.castShadow = true;
    gateRoofGroup.add(rafter);

    // Crossed horse-head finials (zirgu galvas) at gable peak
    const finialNeck = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.95, 0.22), timberMat);
    finialNeck.position.set(-side * 0.25, 7.15, gateZ);
    finialNeck.rotation.z = side * 0.46;
    finialNeck.castShadow = true;
    gateRoofGroup.add(finialNeck);

    const finialHead = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.22, 0.2), timberMat);
    finialHead.position.set(-side * 0.5, 7.52, gateZ);
    finialHead.rotation.z = -side * 0.2;
    gateRoofGroup.add(finialHead);
  }
  occluders.push(gateRoofGroup);

  // Bog-mist threshold barrier (inactive until player crosses into the ring)
  const mistMat = new THREE.MeshBasicMaterial({
    color: 0x6f8fa0,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mistBarrier = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 4.9), mistMat);
  mistBarrier.position.set(0, 2.45, gateZ);
  mistBarrier.visible = false;
  group.add(mistBarrier);

  // 6 Iron Braziers ringing the boss arena (brighter to illuminate Bridge-Golem-scale Trīsgalvis)
  const braziers: BrazierFlicker[] = [];
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xff9a36 });
  const brazierCount = 6;
  for (let i = 0; i < brazierCount; i++) {
    const angle = (i / brazierCount) * Math.PI * 2 + 0.52;
    const x = Math.sin(angle) * 16.5;
    const z = Math.cos(angle) * 16.5;

    const brazierGroup = new THREE.Group();
    group.add(brazierGroup);

    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 1.55, 6), ironMat);
    stand.position.set(x, 0.77, z);
    stand.castShadow = true;
    brazierGroup.add(stand);

    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.2, 0.3, 7), ironMat);
    bowl.position.set(x, 1.6, z);
    bowl.castShadow = true;
    brazierGroup.add(bowl);

    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.65, 5), flameMat);
    flame.position.set(x, 1.98, z);
    brazierGroup.add(flame);

    occluders.push(brazierGroup);

    const light = new THREE.PointLight(0xff8c38, 16, 22, 1.6);
    light.position.set(x, 2.25, z);
    group.add(light);

    braziers.push({
      light,
      flame,
      baseIntensity: 16,
      phase: i * 1.37,
    });
  }

  // Baltic Silver Birch (bērzi) and Dark Spruce/Pine (egles) encircling approach & clearing
  const birchTex = createBirchBarkTexture();
  const birchMat = new THREE.MeshStandardMaterial({
    map: birchTex,
    roughness: 0.9,
    flatShading: true,
  });
  const birchCanopyMat = new THREE.MeshStandardMaterial({
    color: 0x3b4d37,
    roughness: 0.95,
    flatShading: true,
  });
  const pineTrunkMat = new THREE.MeshStandardMaterial({
    color: 0x2f251d,
    roughness: 0.95,
    flatShading: true,
  });
  const pineNeedlesMat = new THREE.MeshStandardMaterial({
    color: 0x1c2b22,
    roughness: 0.95,
    flatShading: true,
  });

  const addBirch = (x: number, z: number, scale: number) => {
    const t = new THREE.Group();
    t.position.set(x, 0, z);
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14 * scale, 0.22 * scale, 5.2 * scale, 6),
      birchMat,
    );
    trunk.position.y = 2.6 * scale;
    trunk.castShadow = true;
    t.add(trunk);

    const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(1.45 * scale, 0), birchCanopyMat);
    crown.position.set(0.15 * scale, 5.3 * scale, 0);
    crown.scale.set(1.1, 1.25, 1.0);
    crown.castShadow = true;
    t.add(crown);
    group.add(t);
    occluders.push(t);
  };

  const addSpruce = (x: number, z: number, scale: number) => {
    const t = new THREE.Group();
    t.position.set(x, 0, z);
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18 * scale, 0.28 * scale, 3.2 * scale, 6),
      pineTrunkMat,
    );
    trunk.position.y = 1.6 * scale;
    trunk.castShadow = true;
    t.add(trunk);

    for (let layer = 0; layer < 3; layer++) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry((1.8 - layer * 0.38) * scale, 2.5 * scale, 6),
        pineNeedlesMat,
      );
      cone.position.y = (2.6 + layer * 1.45) * scale;
      cone.castShadow = true;
      t.add(cone);
    }
    group.add(t);
    occluders.push(t);
  };

  // Flanking approach corridor trees
  const corridorTrees: [number, number, number, boolean][] = [
    [-7.2, 30.5, 1.05, true],
    [7.4, 29.5, 1.1, false],
    [-7.5, 25.0, 0.95, false],
    [7.0, 24.4, 1.0, true],
    [-6.8, 20.6, 1.15, true],
    [6.8, 20.4, 1.05, false],
  ];
  for (const [x, z, s, isBirch] of corridorTrees) {
    if (isBirch) addBirch(x, z, s);
    else addSpruce(x, z, s);
  }

  // Outer perimeter Baltic forest wall
  for (let i = 0; i < 42; i++) {
    const angle = (i / 42) * Math.PI * 2;
    const radius = 23.0 + ((i * 7) % 6) * 1.4;
    const x = Math.sin(angle) * radius;
    const z = Math.cos(angle) * radius;
    if (z > 17 && Math.abs(x) < 7.0) continue;
    const scale = 1.0 + ((i * 13) % 7) * 0.1;
    if (i % 3 === 0) addBirch(x, z, scale);
    else addSpruce(x, z, scale);
  }

  return {
    group,
    mistBarrier,
    braziers,
    occluders,
    setAtmosphere(mode: AtmosphereMode, renderer: THREE.WebGLRenderer) {
      if (mode === 'day') {
        // Ominous Baltic storm overcast: pale slate mist throws dark silhouettes into crisp contrast
        scene.background = new THREE.Color(0x4e646a);
        scene.fog = new THREE.FogExp2(0x4e646a, 0.017);
        hemi.color.setHex(0xb4cbd2);
        hemi.groundColor.setHex(0x3b352d);
        hemi.intensity = 1.3;
        moon.color.setHex(0xe2eef2);
        moon.intensity = 2.2;
        rim.color.setHex(0x90b4c2);
        rim.intensity = 0.95;
        ringDiscMat.color.setHex(0x626b69);
        ringDiscMat.roughness = 0.68;
        ringDiscMat.metalness = 0.12;
        pathMat.color.setHex(0x5b5144);
        groundMat.color.setHex(0xd4dcd6);
        mistMat.color.setHex(0x9bb5ba);
        for (const b of braziers) b.baseIntensity = 12;
        renderer.toneMappingExposure = 1.28;
      } else {
        // High-contrast silver-moon twilight so silhouettes never mud into black
        scene.background = new THREE.Color(0x1b2c38);
        scene.fog = new THREE.FogExp2(0x1b2c38, 0.019);
        hemi.color.setHex(0x8fb0cc);
        hemi.groundColor.setHex(0x352c24);
        hemi.intensity = 1.2;
        moon.color.setHex(0xd4e6fa);
        moon.intensity = 1.95;
        rim.color.setHex(0x7ca6cc);
        rim.intensity = 0.95;
        ringDiscMat.color.setHex(0x455054);
        ringDiscMat.roughness = 0.66;
        ringDiscMat.metalness = 0.14;
        pathMat.color.setHex(0x443b30);
        groundMat.color.setHex(0xb4c0be);
        mistMat.color.setHex(0x6f8fa0);
        for (const b of braziers) b.baseIntensity = 18;
        renderer.toneMappingExposure = 1.26;
      }
    },
    update(time: number, arenaLocked: boolean, dt: number) {
      for (const b of braziers) {
        const flicker =
          Math.sin(time * 9.3 + b.phase) * 1.4 + Math.sin(time * 17.1 + b.phase * 2) * 0.7;
        b.light.intensity = b.baseIntensity + flicker;
        const s = 1 + Math.sin(time * 13 + b.phase) * 0.12;
        b.flame.scale.set(1, s, 1);
      }

      if (arenaLocked) {
        mistBarrier.visible = true;
        mistMat.opacity = THREE.MathUtils.lerp(
          mistMat.opacity,
          0.34 + Math.sin(time * 2.5) * 0.06,
          1 - Math.exp(-6 * dt),
        );
      } else {
        mistMat.opacity = THREE.MathUtils.lerp(mistMat.opacity, 0, 1 - Math.exp(-8 * dt));
        if (mistMat.opacity < 0.01) mistBarrier.visible = false;
      }
    },
  };
}
