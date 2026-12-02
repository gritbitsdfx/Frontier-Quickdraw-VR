import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';

import {ENVIRONMENT_PALETTES} from '../constants';
import type {EnvironmentId} from '../types';
import type {ProceduralTextureSet} from './ProceduralTextures';

export interface StaticBoxColliderSpec {
  halfExtents: [number, number, number];
  position: [number, number, number];
}

export class FrontierEnvironment extends THREE.Group {
  private textures: ProceduralTextureSet;
  private skyMesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private starsPoints: THREE.Points;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private lanternLights: THREE.PointLight[] = [];
  private lanternCores: THREE.MeshStandardMaterial[] = [];
  private windmillRotor: THREE.Group | null = null;
  private terrainMat: THREE.MeshStandardMaterial;
  private mesaMat: THREE.MeshStandardMaterial;
  private woodMat: THREE.MeshStandardMaterial;
  private darkWoodMat: THREE.MeshStandardMaterial;
  private ironMat: THREE.MeshStandardMaterial;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private currentId: EnvironmentId = 'noon';
  private disposables: Array<{dispose: () => void}> = [];

  /** Static boxes for Rapier world ground, shooting benches, and fence rails. */
  readonly staticColliders: StaticBoxColliderSpec[] = [
    // Main desert floor (top surface at y = 0)
    {halfExtents: [40, 0.5, 40], position: [0, -0.5, 0]},
    // Center wooden shooting counter (top at y = 0.88)
    {halfExtents: [1.35, 0.05, 0.38], position: [0, 0.83, -2.65]},
    // Left crate shelf bench (top at y = 0.82)
    {halfExtents: [0.85, 0.05, 0.38], position: [-2.15, 0.77, -2.35]},
    // Right crate shelf bench (top at y = 0.82)
    {halfExtents: [0.85, 0.05, 0.38], position: [2.15, 0.77, -2.35]},
    // Back wooden rail wall (stops runaway balls/crates)
    {halfExtents: [5.2, 0.45, 0.12], position: [0, 0.45, -4.4]},
  ];

  constructor(textures: ProceduralTextureSet) {
    super();
    this.name = 'FrontierEnvironment';
    this.textures = textures;
    this.xb = {pointerEvents: 'none'};

    // Shared PBR materials
    this.terrainMat = new THREE.MeshStandardMaterial({
      map: textures.desertSand,
      color: ENVIRONMENT_PALETTES.noon.sandTint,
      roughness: 0.92,
      metalness: 0.02,
    });
    this.mesaMat = new THREE.MeshStandardMaterial({
      map: textures.canyonRock,
      color: ENVIRONMENT_PALETTES.noon.mesaTint,
      roughness: 0.88,
      metalness: 0.04,
    });
    this.woodMat = new THREE.MeshStandardMaterial({
      map: textures.woodPlank,
      color: 0xc89b72,
      roughness: 0.82,
      metalness: 0.05,
    });
    this.darkWoodMat = new THREE.MeshStandardMaterial({
      map: textures.woodPlank,
      color: 0x6b452a,
      roughness: 0.86,
      metalness: 0.05,
    });
    this.ironMat = new THREE.MeshStandardMaterial({
      color: 0x2c2b29,
      roughness: 0.38,
      metalness: 0.82,
    });
    this.disposables.push(
      this.terrainMat,
      this.mesaMat,
      this.woodMat,
      this.darkWoodMat,
      this.ironMat
    );

    // 1. Sky Dome
    const skyGeo = new THREE.SphereGeometry(95, 32, 24);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: true,
      fog: false,
      uniforms: {
        uTopColor: {value: new THREE.Color(ENVIRONMENT_PALETTES.noon.skyTop)},
        uHorizonColor: {
          value: new THREE.Color(ENVIRONMENT_PALETTES.noon.skyHorizon),
        },
        uBottomColor: {
          value: new THREE.Color(ENVIRONMENT_PALETTES.noon.skyBottom),
        },
        uSunDir: {value: new THREE.Vector3(0.4, 0.7, -0.4).normalize()},
        uSunColor: {value: new THREE.Color(0xfff2cc)},
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uBottomColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        varying vec3 vWorldDir;
        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = dir.y;
          vec3 col = h >= 0.0
            ? mix(uHorizonColor, uTopColor, pow(clamp(h, 0.0, 1.0), 0.6))
            : mix(uHorizonColor, uBottomColor, pow(clamp(-h * 3.0, 0.0, 1.0), 0.7));
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          col += uSunColor * (pow(sunDot, 48.0) * 0.65 + pow(sunDot, 6.0) * 0.14);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.skyMesh.renderOrder = -100;
    this.add(this.skyMesh);
    this.disposables.push(skyGeo, skyMat);

    // 2. Starfield for Starlit Frontier
    this.starsPoints = this.createStarfield();
    this.starsPoints.visible = false;
    this.add(this.starsPoints);

    // 3. Lights
    this.hemiLight = new THREE.HemisphereLight(
      ENVIRONMENT_PALETTES.noon.hemiSky,
      ENVIRONMENT_PALETTES.noon.hemiGround,
      ENVIRONMENT_PALETTES.noon.hemiIntensity
    );
    this.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(
      ENVIRONMENT_PALETTES.noon.sunColor,
      ENVIRONMENT_PALETTES.noon.sunIntensity
    );
    this.sunLight.position.set(...ENVIRONMENT_PALETTES.noon.sunPosition);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 55;
    const d = 11;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.025;
    this.add(this.sunLight);

    // 4. Terrain, Mesas, Cacti, Rocks, Saloon Gallery & Windmill
    this.buildTerrain();
    this.buildCanyonMesas();
    this.buildDesertFoliageAndRocks();
    this.buildShootingGalleryDeck();
    this.buildWindmill();

    // Mark all environment children non-pointer-blocking for clean UI/target hits
    this.traverse((obj) => {
      obj.xb = {pointerEvents: 'none'};
    });
  }

  /**
   * Configures PBR studio IBL reflections and horizon fog on the active XR Blocks scene/renderer.
   */
  attachToScene(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envRenderTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = this.envRenderTarget.texture;
    pmrem.dispose();

    this.applyEnvironment(this.currentId, scene);
  }

  setEnvironment(id: EnvironmentId, scene?: THREE.Scene) {
    this.currentId = id;
    this.applyEnvironment(id, scene);
  }

  getEnvironmentId(): EnvironmentId {
    return this.currentId;
  }

  private applyEnvironment(id: EnvironmentId, scene?: THREE.Scene) {
    const p = ENVIRONMENT_PALETTES[id];
    const uniforms = this.skyMesh.material.uniforms;
    uniforms.uTopColor.value.setHex(p.skyTop);
    uniforms.uHorizonColor.value.setHex(p.skyHorizon);
    uniforms.uBottomColor.value.setHex(p.skyBottom);
    uniforms.uSunColor.value.setHex(p.sunColor);
    uniforms.uSunDir.value.set(...p.sunPosition).normalize();

    this.sunLight.color.setHex(p.sunColor);
    this.sunLight.intensity = p.sunIntensity;
    this.sunLight.position.set(...p.sunPosition);

    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity;

    this.terrainMat.color.setHex(p.sandTint);
    this.mesaMat.color.setHex(p.mesaTint);

    this.starsPoints.visible = p.starsVisible;

    for (const light of this.lanternLights) {
      light.intensity = p.lanternIntensity;
    }
    for (const core of this.lanternCores) {
      core.emissiveIntensity = 0.6 + p.lanternIntensity * 0.9;
    }

    if (scene) {
      scene.fog = new THREE.FogExp2(p.fogColor, p.fogDensity);
    }
  }

  private createStarfield(): THREE.Points {
    const count = 550;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(0.12 + Math.random() * 0.88); // Upper hemisphere
      const r = 84;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xfff5dc,
      size: 0.45,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.92,
      fog: false,
    });
    this.disposables.push(geo, mat);
    return new THREE.Points(geo, mat);
  }

  private buildTerrain() {
    const geo = new THREE.PlaneGeometry(160, 160, 48, 48);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const dist = Math.hypot(x, z);
      // Keep central shooting range flat; roll dunes smoothly outside 9m
      if (dist > 9) {
        const blend = Math.min((dist - 9) / 14, 1);
        const h =
          (Math.sin(x * 0.14) * Math.cos(z * 0.12) * 1.1 +
            Math.sin(x * 0.05 + z * 0.07) * 1.6) *
          blend;
        pos.setY(i, h);
      }
    }
    geo.computeVertexNormals();
    const ground = new THREE.Mesh(geo, this.terrainMat);
    ground.receiveShadow = true;
    this.add(ground);
    this.disposables.push(geo);
  }

  private buildCanyonMesas() {
    const mesaConfigs = [
      {x: -18, z: -26, r: 6.5, h: 11},
      {x: -4, z: -32, r: 8.5, h: 14},
      {x: 13, z: -28, r: 7.2, h: 12.5},
      {x: 26, z: -18, r: 6.0, h: 9.5},
      {x: -27, z: -12, r: 6.8, h: 10.2},
      {x: -28, z: 10, r: 7.5, h: 11},
      {x: 27, z: 12, r: 8.0, h: 10.5},
      {x: 0, z: 30, r: 9.0, h: 12},
      {x: -17, z: 26, r: 6.5, h: 9},
      {x: 19, z: 25, r: 7.0, h: 10},
    ];

    for (const cfg of mesaConfigs) {
      const mesa = new THREE.Group();
      mesa.position.set(cfg.x, -0.2, cfg.z);
      // 3-tier stratified butte
      for (let tier = 0; tier < 3; tier++) {
        const scale = 1 - tier * 0.24;
        const tierH = cfg.h * (tier === 0 ? 0.42 : tier === 1 ? 0.35 : 0.28);
        const geo = new THREE.CylinderGeometry(
          cfg.r * scale * 0.78,
          cfg.r * scale,
          tierH,
          9
        );
        const mesh = new THREE.Mesh(geo, this.mesaMat);
        mesh.position.y =
          tier === 0
            ? tierH * 0.5
            : tier === 1
              ? cfg.h * 0.42 + tierH * 0.5
              : cfg.h * 0.74 + tierH * 0.5;
        mesh.rotation.y = tier * 0.45 + cfg.x * 0.1;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesa.add(mesh);
        this.disposables.push(geo);
      }
      this.add(mesa);
    }
  }

  private buildDesertFoliageAndRocks() {
    const cactusMat = new THREE.MeshStandardMaterial({
      color: 0x4b7740,
      roughness: 0.78,
      metalness: 0.03,
    });
    const flowerMat = new THREE.MeshStandardMaterial({
      color: 0xf4a836,
      roughness: 0.5,
    });
    this.disposables.push(cactusMat, flowerMat);

    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.17, 1.9, 10);
    const armGeo = new THREE.CylinderGeometry(0.1, 0.11, 0.65, 8);
    const jointGeo = new THREE.SphereGeometry(0.11, 8, 8);
    const blossomGeo = new THREE.ConeGeometry(0.08, 0.14, 6);
    this.disposables.push(trunkGeo, armGeo, jointGeo, blossomGeo);

    const cactusPositions: Array<[number, number, number]> = [
      [-6.5, -5.8, 1.05],
      [6.2, -6.4, 0.92],
      [-9.2, -11.5, 1.25],
      [9.5, -11.0, 1.15],
      [-4.2, -14.5, 0.95],
      [3.8, -15.5, 1.1],
      [-12.0, -3.0, 1.0],
      [11.5, -2.5, 1.2],
      [-7.5, 7.5, 1.0],
      [8.0, 8.2, 1.1],
    ];

    cactusPositions.forEach(([x, z, scale], idx) => {
      const cactus = new THREE.Group();
      cactus.position.set(x, 0, z);
      cactus.rotation.y = idx * 1.1;
      cactus.scale.setScalar(scale);

      const trunk = new THREE.Mesh(trunkGeo, cactusMat);
      trunk.position.y = 0.95;
      trunk.castShadow = true;
      cactus.add(trunk);

      const cap = new THREE.Mesh(jointGeo, cactusMat);
      cap.position.y = 1.9;
      cap.scale.setScalar(1.25);
      cactus.add(cap);

      const blossom = new THREE.Mesh(blossomGeo, flowerMat);
      blossom.position.y = 2.06;
      cactus.add(blossom);

      // Left arm
      const armH1 = new THREE.Mesh(armGeo, cactusMat);
      armH1.rotation.z = Math.PI / 2;
      armH1.scale.set(1, 0.6, 1);
      armH1.position.set(-0.26, 1.1, 0);
      armH1.castShadow = true;
      cactus.add(armH1);

      const elbow1 = new THREE.Mesh(jointGeo, cactusMat);
      elbow1.position.set(-0.44, 1.1, 0);
      cactus.add(elbow1);

      const armV1 = new THREE.Mesh(armGeo, cactusMat);
      armV1.position.set(-0.44, 1.4, 0);
      armV1.castShadow = true;
      cactus.add(armV1);

      // Right arm
      const armH2 = new THREE.Mesh(armGeo, cactusMat);
      armH2.rotation.z = Math.PI / 2;
      armH2.scale.set(1, 0.55, 1);
      armH2.position.set(0.24, 0.85, 0);
      armH2.castShadow = true;
      cactus.add(armH2);

      const elbow2 = new THREE.Mesh(jointGeo, cactusMat);
      elbow2.position.set(0.41, 0.85, 0);
      cactus.add(elbow2);

      const armV2 = new THREE.Mesh(armGeo, cactusMat);
      armV2.position.set(0.41, 1.15, 0);
      armV2.castShadow = true;
      cactus.add(armV2);

      this.add(cactus);
    });

    // Instanced desert rocks around perimeter
    const rockGeo = new THREE.DodecahedronGeometry(0.45, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0.04,
    });
    const rockCount = 48;
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    for (let i = 0; i < rockCount; i++) {
      const angle = (i / rockCount) * Math.PI * 2 + (i % 3) * 0.18;
      const dist = 6.5 + ((i * 3.7) % 16);
      const sx = 0.7 + ((i * 0.29) % 1.4);
      const sy = 0.5 + ((i * 0.17) % 0.9);
      const sz = 0.7 + ((i * 0.31) % 1.3);
      dummy.position.set(Math.cos(angle) * dist, sy * 0.18, Math.sin(angle) * dist);
      dummy.rotation.set(i * 0.4, i * 1.3, i * 0.2);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);

      tint.setHSL(0.06 + (i % 5) * 0.01, 0.45, 0.34 + (i % 4) * 0.06);
      rocks.setColorAt(i, tint);
    }
    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    rocks.computeBoundingSphere();
    this.add(rocks);
    this.disposables.push(rockGeo, rockMat);
  }

  private buildShootingGalleryDeck() {
    const gallery = new THREE.Group();

    // Wooden boardwalk deck under player & counter
    const deckGeo = new THREE.BoxGeometry(6.4, 0.06, 2.2);
    const deck = new THREE.Mesh(deckGeo, this.darkWoodMat);
    deck.position.set(0, 0.03, -2.5);
    deck.receiveShadow = true;
    gallery.add(deck);
    this.disposables.push(deckGeo);

    // Center shooting counter table (top at y = 0.88)
    this.buildWoodenBench(gallery, 0, -2.65, 2.7, 0.88, 0.76);
    // Left & right tiered prop benches (top at y = 0.82)
    this.buildWoodenBench(gallery, -2.15, -2.35, 1.7, 0.82, 0.76);
    this.buildWoodenBench(gallery, 2.15, -2.35, 1.7, 0.82, 0.76);

    // Back wooden corral fence behind shooting benches (z = -4.4)
    const postGeo = new THREE.BoxGeometry(0.14, 1.35, 0.14);
    const railGeo = new THREE.BoxGeometry(10.4, 0.11, 0.08);
    this.disposables.push(postGeo, railGeo);
    for (let x = -5; x <= 5; x += 2.5) {
      const post = new THREE.Mesh(postGeo, this.darkWoodMat);
      post.position.set(x, 0.675, -4.4);
      post.castShadow = true;
      post.receiveShadow = true;
      gallery.add(post);
    }
    for (const ry of [0.48, 0.95]) {
      const rail = new THREE.Mesh(railGeo, this.woodMat);
      rail.position.set(0, ry, -4.4);
      rail.castShadow = true;
      rail.receiveShadow = true;
      gallery.add(rail);
    }

    // Two hitching-post lanterns flanking the shooting gallery
    this.buildSaloonLantern(gallery, -1.65, -2.65);
    this.buildSaloonLantern(gallery, 1.65, -2.65);

    // Wanted poster mounted on wooden sign post to the right
    this.buildWantedSign(gallery, 3.25, -2.9);

    // Decorative leaning wagon wheel on the left
    this.buildWagonWheel(gallery, -3.45, 0.48, -2.75);

    this.add(gallery);
  }

  private buildWoodenBench(
    parent: THREE.Group,
    cx: number,
    cz: number,
    width: number,
    topY: number,
    depth: number
  ) {
    const topGeo = new THREE.BoxGeometry(width, 0.1, depth);
    const top = new THREE.Mesh(topGeo, this.woodMat);
    top.position.set(cx, topY - 0.05, cz);
    top.castShadow = true;
    top.receiveShadow = true;
    parent.add(top);

    const legH = topY - 0.1;
    const legGeo = new THREE.BoxGeometry(0.12, legH, 0.12);
    const ox = width * 0.5 - 0.14;
    const oz = depth * 0.5 - 0.12;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(legGeo, this.darkWoodMat);
        leg.position.set(cx + sx * ox, legH * 0.5, cz + sz * oz);
        leg.castShadow = true;
        leg.receiveShadow = true;
        parent.add(leg);
      }
    }
    this.disposables.push(topGeo, legGeo);
  }

  private buildSaloonLantern(parent: THREE.Group, x: number, z: number) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const poleGeo = new THREE.CylinderGeometry(0.05, 0.065, 2.25, 8);
    const armGeo = new THREE.BoxGeometry(0.32, 0.06, 0.06);
    const capGeo = new THREE.ConeGeometry(0.12, 0.1, 6);
    const coreGeo = new THREE.CylinderGeometry(0.06, 0.05, 0.16, 8);
    this.disposables.push(poleGeo, armGeo, capGeo, coreGeo);

    const pole = new THREE.Mesh(poleGeo, this.darkWoodMat);
    pole.position.y = 1.125;
    pole.castShadow = true;
    group.add(pole);

    const dir = x < 0 ? 1 : -1;
    const arm = new THREE.Mesh(armGeo, this.ironMat);
    arm.position.set(dir * 0.14, 2.18, 0);
    group.add(arm);

    const cap = new THREE.Mesh(capGeo, this.ironMat);
    cap.position.set(dir * 0.24, 2.08, 0);
    group.add(cap);

    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xffd27a,
      emissive: 0xff9a2e,
      emissiveIntensity: 1.2,
      roughness: 0.2,
    });
    this.lanternCores.push(coreMat);
    this.disposables.push(coreMat);

    const core = new THREE.Mesh(coreGeo, coreMat);
    core.position.set(dir * 0.24, 1.95, 0);
    group.add(core);

    const light = new THREE.PointLight(0xff9e3d, 0.4, 7.5, 1.6);
    light.position.set(dir * 0.24, 1.92, 0);
    group.add(light);
    this.lanternLights.push(light);

    parent.add(group);
  }

  private buildWantedSign(parent: THREE.Group, x: number, z: number) {
    const sign = new THREE.Group();
    sign.position.set(x, 0, z);
    sign.rotation.y = -0.35;

    const postGeo = new THREE.BoxGeometry(0.09, 1.65, 0.09);
    const boardGeo = new THREE.BoxGeometry(0.68, 0.82, 0.05);
    const posterGeo = new THREE.PlaneGeometry(0.54, 0.68);
    const posterMat = new THREE.MeshStandardMaterial({
      map: this.textures.wantedPoster,
      roughness: 0.88,
    });
    this.disposables.push(postGeo, boardGeo, posterGeo, posterMat);

    const post = new THREE.Mesh(postGeo, this.darkWoodMat);
    post.position.y = 0.825;
    post.castShadow = true;
    sign.add(post);

    const board = new THREE.Mesh(boardGeo, this.woodMat);
    board.position.set(0, 1.45, 0.04);
    board.castShadow = true;
    sign.add(board);

    const poster = new THREE.Mesh(posterGeo, posterMat);
    poster.position.set(0, 1.45, 0.068);
    sign.add(poster);

    parent.add(sign);
  }

  private buildWagonWheel(
    parent: THREE.Group,
    x: number,
    y: number,
    z: number
  ) {
    const wheel = new THREE.Group();
    wheel.position.set(x, y, z);
    wheel.rotation.set(-0.18, 0.45, 0.14);

    const rimGeo = new THREE.TorusGeometry(0.46, 0.045, 8, 24);
    const hubGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.14, 10);
    const spokeGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.86, 6);
    this.disposables.push(rimGeo, hubGeo, spokeGeo);

    const rim = new THREE.Mesh(rimGeo, this.darkWoodMat);
    rim.castShadow = true;
    wheel.add(rim);

    const hub = new THREE.Mesh(hubGeo, this.ironMat);
    hub.rotation.x = Math.PI / 2;
    wheel.add(hub);

    for (let i = 0; i < 4; i++) {
      const spoke = new THREE.Mesh(spokeGeo, this.woodMat);
      spoke.rotation.z = (i * Math.PI) / 4;
      spoke.castShadow = true;
      wheel.add(spoke);
    }
    parent.add(wheel);
  }

  private buildWindmill() {
    const tower = new THREE.Group();
    tower.position.set(6.8, 0, -13.5);
    tower.rotation.y = -0.3;

    const legGeo = new THREE.CylinderGeometry(0.06, 0.09, 5.2, 6);
    const hubGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.35, 10);
    const bladeGeo = new THREE.BoxGeometry(0.28, 1.35, 0.03);
    const vaneGeo = new THREE.BoxGeometry(0.04, 0.5, 0.9);
    const metalBladeMat = new THREE.MeshStandardMaterial({
      color: 0x9aa2a8,
      roughness: 0.42,
      metalness: 0.72,
    });
    this.disposables.push(legGeo, hubGeo, bladeGeo, vaneGeo, metalBladeMat);

    const offsets: Array<[number, number, number, number]> = [
      [-0.55, -0.55, -0.1, 0.1],
      [0.55, -0.55, -0.1, -0.1],
      [-0.55, 0.55, 0.1, 0.1],
      [0.55, 0.55, 0.1, -0.1],
    ];
    for (const [ox, oz, rx, rz] of offsets) {
      const leg = new THREE.Mesh(legGeo, this.darkWoodMat);
      leg.position.set(ox * 0.7, 2.5, oz * 0.7);
      leg.rotation.set(rx, 0, rz);
      leg.castShadow = true;
      tower.add(leg);
    }

    const rotor = new THREE.Group();
    rotor.position.set(0, 5.05, 0.28);
    const hub = new THREE.Mesh(hubGeo, this.ironMat);
    hub.rotation.x = Math.PI / 2;
    rotor.add(hub);

    for (let i = 0; i < 8; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI) / 4;
      const blade = new THREE.Mesh(bladeGeo, metalBladeMat);
      blade.position.y = 0.85;
      blade.rotation.y = 0.32;
      arm.add(blade);
      rotor.add(arm);
    }
    this.windmillRotor = rotor;
    tower.add(rotor);

    const vane = new THREE.Mesh(vaneGeo, metalBladeMat);
    vane.position.set(0, 5.05, -0.75);
    tower.add(vane);

    this.add(tower);
  }

  update(dt: number, elapsed: number) {
    if (this.windmillRotor) {
      this.windmillRotor.rotation.z += dt * 0.9;
    }
    if (this.currentId !== 'noon') {
      this.lanternLights.forEach((light, idx) => {
        const base = ENVIRONMENT_PALETTES[this.currentId].lanternIntensity;
        light.intensity =
          base * (0.9 + Math.sin(elapsed * 9.5 + idx * 2.1) * 0.12);
      });
    }
  }

  dispose() {
    if (this.envRenderTarget) {
      this.envRenderTarget.dispose();
      this.envRenderTarget = null;
    }
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }
}
