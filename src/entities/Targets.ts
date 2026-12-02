import * as THREE from 'three';

import {SCORE_VALUES} from '../constants';
import type {BirdSpecies, CowboyRole, ShootableMetadata} from '../types';

export interface TargetCallbacks {
  onBirdHit: (
    species: BirdSpecies,
    points: number,
    hitPoint: THREE.Vector3,
    featherColor: number
  ) => void;
  onCowboyHit: (
    role: CowboyRole,
    points: number,
    hitPoint: THREE.Vector3
  ) => void;
  onOutlawDrawTimeout: (origin: THREE.Vector3) => void;
}

interface BirdFlight {
  group: THREE.Group;
  leftWing: THREE.Group;
  rightWing: THREE.Group;
  species: BirdSpecies;
  featherColor: number;
  points: number;
  active: boolean;
  falling: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  baseY: number;
  flapPhase: number;
  swoopPhase: number;
  dirSign: number;
  speed: number;
}

interface CowboyStand {
  group: THREE.Group;
  hinge: THREE.Group;
  drawRingMat: THREE.MeshBasicMaterial;
  drawRing: THREE.Mesh;
  role: CowboyRole;
  points: number;
  state: 'hidden' | 'rising' | 'up' | 'hit' | 'lowering';
  riseAmount: number;
  upTimer: number;
  upDuration: number;
  cooldown: number;
  hitSpin: number;
}

const _worldPos = new THREE.Vector3();

/**
 * Manages composite procedural flying birds (Crow, Scarlet Hawk, Golden Condor)
 * and pop-up Cowboy Outlaw / Deputy targets across the shooting range.
 */
export class TargetsManager extends THREE.Group {
  private birds: BirdFlight[] = [];
  private cowboys: CowboyStand[] = [];
  private callbacks: TargetCallbacks;
  private disposables: Array<{dispose: () => void}> = [];
  private birdSpawnTimer = 0.6;
  private cowboySpawnTimer = 1.4;
  private waveIntensity = 1;

  constructor(callbacks: TargetCallbacks) {
    super();
    this.name = 'TargetsManager';
    this.callbacks = callbacks;

    this.initBirdPool();
    this.initCowboyStands();
  }

  setWaveIntensity(intensity: number) {
    this.waveIntensity = intensity;
  }

  resetAll() {
    for (const b of this.birds) {
      b.active = false;
      b.falling = false;
      b.group.visible = false;
    }
    for (const c of this.cowboys) {
      c.state = 'hidden';
      c.riseAmount = 0;
      c.hinge.rotation.x = Math.PI / 2;
      c.hinge.rotation.y = 0;
      c.group.visible = false;
      c.cooldown = 0.5 + Math.random() * 1.5;
    }
    this.birdSpawnTimer = 0.4;
    this.cowboySpawnTimer = 1.0;
  }

  private initBirdPool() {
    const specs: Array<{species: BirdSpecies; scale: number}> = [
      {species: 'crow', scale: 1.0},
      {species: 'crow', scale: 0.95},
      {species: 'crow', scale: 1.05},
      {species: 'hawk', scale: 1.05},
      {species: 'hawk', scale: 1.0},
      {species: 'condor', scale: 1.32},
    ];

    specs.forEach((spec, idx) => {
      const built = this.createBirdModel(spec.species, spec.scale, idx);
      built.group.visible = false;
      this.add(built.group);
      this.birds.push(built);
    });
  }

  private createBirdModel(
    species: BirdSpecies,
    scale: number,
    idx: number
  ): BirdFlight {
    const group = new THREE.Group();
    group.scale.setScalar(scale);

    const palette =
      species === 'condor'
        ? {body: 0xe6b43c, wing: 0xffd666, beak: 0x2e261f, metal: 0.72, rough: 0.25}
        : species === 'hawk'
          ? {body: 0x9b2a1e, wing: 0xc94a32, beak: 0xf2b544, metal: 0.08, rough: 0.65}
          : {body: 0x232836, wing: 0x384159, beak: 0xdfa234, metal: 0.12, rough: 0.62};

    const bodyMat = new THREE.MeshStandardMaterial({
      color: palette.body,
      roughness: palette.rough,
      metalness: palette.metal,
    });
    const wingMat = new THREE.MeshStandardMaterial({
      color: palette.wing,
      roughness: palette.rough + 0.1,
      metalness: palette.metal * 0.8,
    });
    const beakMat = new THREE.MeshStandardMaterial({
      color: palette.beak,
      roughness: 0.4,
      metalness: 0.1,
    });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: species === 'condor' ? 0xffe48f : 0xffcc44,
      emissiveIntensity: 0.35,
    });
    this.disposables.push(bodyMat, wingMat, beakMat, eyeMat);

    // 1. Sculpted body fuselage
    const bodyGeo = new THREE.SphereGeometry(0.11, 12, 10);
    bodyGeo.scale(0.85, 0.78, 1.65);
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.castShadow = true;
    group.add(body);

    // 2. Head
    const headGeo = new THREE.SphereGeometry(0.068, 10, 8);
    const head = new THREE.Mesh(headGeo, bodyMat);
    head.position.set(0, 0.045, 0.18);
    group.add(head);

    // 3. Hooked beak
    const beakGeo = new THREE.ConeGeometry(0.026, 0.09, 6);
    const beak = new THREE.Mesh(beakGeo, beakMat);
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, 0.038, 0.27);
    group.add(beak);

    // 4. Eyes
    const eyeGeo = new THREE.SphereGeometry(0.013, 6, 6);
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(sx * 0.046, 0.062, 0.215);
      group.add(eye);
    }

    // 5. Tail fan
    const tailGeo = new THREE.BoxGeometry(0.14, 0.014, 0.15);
    const tail = new THREE.Mesh(tailGeo, wingMat);
    tail.position.set(0, 0.015, -0.22);
    tail.rotation.x = 0.18;
    group.add(tail);

    // 6-7. Hinged Left & Right Wings (with inner + outer feather tip)
    const innerWingGeo = new THREE.BoxGeometry(0.24, 0.016, 0.13);
    const outerWingGeo = new THREE.BoxGeometry(0.18, 0.012, 0.095);

    const leftWing = new THREE.Group();
    leftWing.position.set(-0.07, 0.02, 0.02);
    const lInner = new THREE.Mesh(innerWingGeo, wingMat);
    lInner.position.set(-0.11, 0, 0);
    lInner.castShadow = true;
    const lOuter = new THREE.Mesh(outerWingGeo, bodyMat);
    lOuter.position.set(-0.29, 0.01, -0.02);
    lOuter.rotation.y = 0.2;
    leftWing.add(lInner, lOuter);
    group.add(leftWing);

    const rightWing = new THREE.Group();
    rightWing.position.set(0.07, 0.02, 0.02);
    const rInner = new THREE.Mesh(innerWingGeo, wingMat);
    rInner.position.set(0.11, 0, 0);
    rInner.castShadow = true;
    const rOuter = new THREE.Mesh(outerWingGeo, bodyMat);
    rOuter.position.set(0.29, 0.01, -0.02);
    rOuter.rotation.y = -0.2;
    rightWing.add(rInner, rOuter);
    group.add(rightWing);

    // Invisible generous hit sphere so fast-flying birds feel crisp to shoot in VR & simulator
    const hitGeo = new THREE.SphereGeometry(0.32, 8, 8);
    const hitMat = new THREE.MeshBasicMaterial({visible: false});
    const hitProxy = new THREE.Mesh(hitGeo, hitMat);
    group.add(hitProxy);

    this.disposables.push(
      bodyGeo,
      headGeo,
      beakGeo,
      eyeGeo,
      tailGeo,
      innerWingGeo,
      outerWingGeo,
      hitGeo,
      hitMat
    );

    const points =
      species === 'condor'
        ? SCORE_VALUES.condor
        : species === 'hawk'
          ? SCORE_VALUES.hawk
          : SCORE_VALUES.crow;

    const bird: BirdFlight = {
      group,
      leftWing,
      rightWing,
      species,
      featherColor: palette.wing,
      points,
      active: false,
      falling: false,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      baseY: 2.5,
      flapPhase: idx * 1.3,
      swoopPhase: idx * 0.9,
      dirSign: 1,
      speed: 2.4,
    };

    const meta: ShootableMetadata = {
      kind: 'bird',
      id: `bird-${species}-${idx}`,
      points,
      onHit: (hitPoint) => {
        if (!bird.active || bird.falling) return;
        bird.falling = true;
        bird.vel.set(
          bird.vel.x * 0.35,
          1.4,
          -1.5 + (Math.random() - 0.5) * 1.2
        );
        this.callbacks.onBirdHit(
          bird.species,
          bird.points,
          hitPoint.clone(),
          bird.featherColor
        );
      },
    };

    group.traverse((obj) => {
      obj.userData.shootable = meta;
    });

    return bird;
  }

  private initCowboyStands() {
    // 5 cover positions behind benches, barrels, and rocks
    const standPositions: Array<[number, number, number]> = [
      [-2.9, 0, -3.5],
      [-1.35, 0, -3.75],
      [0.0, 0, -3.95],
      [1.35, 0, -3.75],
      [2.9, 0, -3.5],
    ];

    standPositions.forEach(([x, y, z], idx) => {
      const stand = this.createCowboyStand(x, y, z, idx);
      this.add(stand.group);
      this.cowboys.push(stand);
    });
  }

  private createCowboyStand(
    x: number,
    y: number,
    z: number,
    idx: number
  ): CowboyStand {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.lookAt(0, y, 0);
    group.visible = false;

    const hinge = new THREE.Group();
    hinge.rotation.x = Math.PI / 2;
    group.add(hinge);

    const woodMat = new THREE.MeshStandardMaterial({
      color: 0x70482b,
      roughness: 0.85,
    });
    const vestMat = new THREE.MeshStandardMaterial({
      color: 0x4b3324,
      roughness: 0.72,
    });
    const shirtMat = new THREE.MeshStandardMaterial({
      color: 0xdcc7a1,
      roughness: 0.78,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xe3b189,
      roughness: 0.68,
    });
    const hatMat = new THREE.MeshStandardMaterial({
      color: 0x3b2618,
      roughness: 0.8,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0xb82420,
      roughness: 0.55,
      metalness: 0.15,
    });
    const darkMetal = new THREE.MeshStandardMaterial({
      color: 0x2c333d,
      roughness: 0.3,
      metalness: 0.85,
    });
    this.disposables.push(
      woodMat,
      vestMat,
      shirtMat,
      skinMat,
      hatMat,
      accentMat,
      darkMetal
    );

    // 1. Wooden target post base
    const baseGeo = new THREE.BoxGeometry(0.45, 0.08, 0.14);
    const base = new THREE.Mesh(baseGeo, woodMat);
    base.position.set(0, 0.04, 0);
    hinge.add(base);

    // 2. Boots / legs
    const legGeo = new THREE.BoxGeometry(0.12, 0.48, 0.1);
    for (const sx of [-0.1, 0.1]) {
      const leg = new THREE.Mesh(legGeo, hatMat);
      leg.position.set(sx, 0.3, 0);
      leg.castShadow = true;
      hinge.add(leg);
    }

    // 3. Torso + vest
    const torsoGeo = new THREE.BoxGeometry(0.36, 0.44, 0.15);
    const torso = new THREE.Mesh(torsoGeo, vestMat);
    torso.position.set(0, 0.76, 0);
    torso.castShadow = true;
    hinge.add(torso);

    // 4. Bandana / Sheriff badge (swapped color on spawn for outlaw vs deputy)
    const badgeGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.025, 6);
    const badge = new THREE.Mesh(badgeGeo, accentMat);
    badge.rotation.x = Math.PI / 2;
    badge.position.set(0.09, 0.84, 0.085);
    hinge.add(badge);

    // 5. Head + face bandana
    const headGeo = new THREE.SphereGeometry(0.115, 12, 10);
    const head = new THREE.Mesh(headGeo, skinMat);
    head.position.set(0, 1.09, 0);
    head.castShadow = true;
    hinge.add(head);

    const bandanaGeo = new THREE.CylinderGeometry(0.118, 0.1, 0.09, 10);
    const bandana = new THREE.Mesh(bandanaGeo, accentMat);
    bandana.position.set(0, 1.045, 0.01);
    hinge.add(bandana);

    // 6. Stetson Hat (brim + crown)
    const brimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.02, 16);
    const brim = new THREE.Mesh(brimGeo, hatMat);
    brim.position.set(0, 1.18, 0);
    brim.castShadow = true;
    hinge.add(brim);

    const crownGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.12, 12);
    const crown = new THREE.Mesh(crownGeo, hatMat);
    crown.position.set(0, 1.24, 0);
    crown.castShadow = true;
    hinge.add(crown);

    // 7. Gun arm & mini revolver
    const armGeo = new THREE.BoxGeometry(0.1, 0.3, 0.1);
    const armL = new THREE.Mesh(armGeo, shirtMat);
    armL.position.set(-0.24, 0.76, 0.03);
    armL.rotation.z = 0.15;
    hinge.add(armL);

    const armR = new THREE.Mesh(armGeo, shirtMat);
    armR.position.set(0.24, 0.82, 0.12);
    armR.rotation.x = -Math.PI / 2.2;
    hinge.add(armR);

    const miniGunGeo = new THREE.BoxGeometry(0.03, 0.05, 0.14);
    const miniGun = new THREE.Mesh(miniGunGeo, darkMetal);
    miniGun.position.set(0.24, 0.85, 0.3);
    hinge.add(miniGun);

    // 8. Draw countdown ring above head
    const ringGeo = new THREE.RingGeometry(0.075, 0.1, 20);
    const drawRingMat = new THREE.MeshBasicMaterial({
      color: 0xff3b30,
      side: THREE.DoubleSide,
    });
    const drawRing = new THREE.Mesh(ringGeo, drawRingMat);
    drawRing.position.set(0, 1.44, 0.02);
    drawRing.xb = {pointerEvents: 'none'};
    hinge.add(drawRing);

    this.disposables.push(
      baseGeo,
      legGeo,
      torsoGeo,
      badgeGeo,
      headGeo,
      bandanaGeo,
      brimGeo,
      crownGeo,
      armGeo,
      miniGunGeo,
      ringGeo,
      drawRingMat
    );

    const stand: CowboyStand = {
      group,
      hinge,
      drawRingMat,
      drawRing,
      role: 'outlaw',
      points: SCORE_VALUES.outlaw,
      state: 'hidden',
      riseAmount: 0,
      upTimer: 0,
      upDuration: 4.5,
      cooldown: 1.0 + idx * 0.6,
      hitSpin: 0,
    };

    const assignAppearance = (role: CowboyRole) => {
      stand.role = role;
      if (role === 'deputy') {
        vestMat.color.setHex(0x214a7a);
        accentMat.color.setHex(0xf7c948);
        bandana.visible = false;
        drawRing.visible = false;
        stand.points = SCORE_VALUES.deputyPenalty;
      } else {
        vestMat.color.setHex(0x4b3324);
        accentMat.color.setHex(0xc42520);
        bandana.visible = true;
        drawRing.visible = true;
        stand.points = SCORE_VALUES.outlaw;
      }
    };
    group.userData.assignAppearance = assignAppearance;

    const meta: ShootableMetadata = {
      kind: 'cowboy',
      id: `cowboy-${idx}`,
      points: SCORE_VALUES.outlaw,
      onHit: (hitPoint) => {
        if (stand.state !== 'rising' && stand.state !== 'up') return;
        stand.state = 'hit';
        stand.hitSpin = 14;
        this.callbacks.onCowboyHit(stand.role, stand.points, hitPoint.clone());
      },
    };

    hinge.traverse((obj) => {
      if (obj !== drawRing) {
        obj.userData.shootable = meta;
      }
    });

    return stand;
  }

  private spawnBird() {
    const available = this.birds.filter((b) => !b.active);
    if (available.length === 0) return;

    // Prefer regular birds, occasional hawk or golden condor
    const bird = available[Math.floor(Math.random() * available.length)];
    const fromLeft = Math.random() < 0.5;
    bird.dirSign = fromLeft ? 1 : -1;
    const zDepth = -5.5 - Math.random() * 6.5;
    bird.baseY = 2.2 + Math.random() * 2.4;
    bird.speed =
      (bird.species === 'condor' ? 3.8 : bird.species === 'hawk' ? 3.3 : 2.35) *
      (0.9 + this.waveIntensity * 0.2);

    bird.pos.set(fromLeft ? -9.5 : 9.5, bird.baseY, zDepth);
    bird.vel.set(bird.dirSign * bird.speed, 0, 0);
    bird.active = true;
    bird.falling = false;
    bird.swoopPhase = Math.random() * Math.PI * 2;
    bird.group.position.copy(bird.pos);
    bird.group.rotation.set(0, fromLeft ? Math.PI / 2 : -Math.PI / 2, 0);
    bird.group.visible = true;
  }

  private spawnCowboy() {
    const hidden = this.cowboys.filter((c) => c.state === 'hidden');
    if (hidden.length === 0) return;
    const stand = hidden[Math.floor(Math.random() * hidden.length)];

    const isDeputy = Math.random() < 0.22;
    const assign = stand.group.userData.assignAppearance as (
      r: CowboyRole
    ) => void;
    assign(isDeputy ? 'deputy' : 'outlaw');

    stand.state = 'rising';
    stand.riseAmount = 0;
    stand.upDuration = Math.max(2.6, 4.6 - this.waveIntensity * 0.65);
    stand.upTimer = stand.upDuration;
    stand.hinge.rotation.y = 0;
    stand.group.visible = true;
  }

  update(dt: number, isPlaying: boolean) {
    // 1. Update Birds (fly continuously even in attract/ready mode for lively sky!)
    this.birdSpawnTimer -= dt;
    const maxBirds = isPlaying ? 5 : 3;
    const activeBirdCount = this.birds.filter((b) => b.active).length;
    if (this.birdSpawnTimer <= 0 && activeBirdCount < maxBirds) {
      this.spawnBird();
      this.birdSpawnTimer = isPlaying
        ? Math.max(0.75, 1.65 - this.waveIntensity * 0.25)
        : 1.8;
    }

    for (const b of this.birds) {
      if (!b.active) continue;
      if (b.falling) {
        b.vel.y -= 11.5 * dt;
        b.pos.addScaledVector(b.vel, dt);
        b.group.position.copy(b.pos);
        b.group.rotation.z += dt * 9;
        b.group.rotation.x += dt * 6;
        if (b.pos.y <= 0.12) {
          b.active = false;
          b.falling = false;
          b.group.visible = false;
        }
        continue;
      }

      b.flapPhase += dt * (b.species === 'hawk' ? 14 : 10);
      b.swoopPhase += dt * (b.species === 'hawk' ? 2.8 : 1.7);

      const flapAngle = Math.sin(b.flapPhase) * 0.62;
      b.leftWing.rotation.z = flapAngle;
      b.rightWing.rotation.z = -flapAngle;

      b.pos.x += b.vel.x * dt;
      b.pos.y =
        b.baseY +
        Math.sin(b.swoopPhase) * (b.species === 'hawk' ? 0.85 : 0.45);
      b.pos.z += Math.cos(b.swoopPhase * 0.7) * dt * 0.65;

      b.group.position.copy(b.pos);
      b.group.rotation.z = Math.cos(b.swoopPhase) * 0.18 * b.dirSign;

      if (Math.abs(b.pos.x) > 11.5) {
        b.active = false;
        b.group.visible = false;
      }
    }

    // 2. Update Pop-up Cowboys
    if (isPlaying) {
      this.cowboySpawnTimer -= dt;
      const activeCowboys = this.cowboys.filter(
        (c) => c.state !== 'hidden'
      ).length;
      if (this.cowboySpawnTimer <= 0 && activeCowboys < 3) {
        this.spawnCowboy();
        this.cowboySpawnTimer = Math.max(1.0, 2.2 - this.waveIntensity * 0.35);
      }
    }

    for (const c of this.cowboys) {
      if (c.state === 'hidden') continue;

      if (c.state === 'rising') {
        c.riseAmount = Math.min(1, c.riseAmount + dt * 5.2);
        c.hinge.rotation.x = THREE.MathUtils.lerp(
          Math.PI / 2,
          0,
          c.riseAmount
        );
        if (c.riseAmount >= 1) {
          c.state = 'up';
        }
      } else if (c.state === 'up') {
        if (!isPlaying) {
          c.state = 'lowering';
          continue;
        }
        c.upTimer -= dt;
        const pct = Math.max(0, c.upTimer / c.upDuration);
        if (c.role === 'outlaw') {
          c.drawRing.scale.setScalar(0.55 + 0.65 * pct);
          c.drawRingMat.color.setHex(pct < 0.3 ? 0xff2222 : 0xffaa2b);
        }
        if (c.upTimer <= 0) {
          if (c.role === 'outlaw') {
            c.group.getWorldPosition(_worldPos);
            _worldPos.y += 1.05;
            this.callbacks.onOutlawDrawTimeout(_worldPos);
          }
          c.state = 'lowering';
        }
      } else if (c.state === 'hit') {
        c.hinge.rotation.y += c.hitSpin * dt;
        c.hitSpin *= Math.exp(-5 * dt);
        c.riseAmount = Math.max(0, c.riseAmount - dt * 3.4);
        c.hinge.rotation.x = THREE.MathUtils.lerp(
          Math.PI / 2,
          0,
          c.riseAmount
        );
        if (c.riseAmount <= 0) {
          c.state = 'hidden';
          c.group.visible = false;
        }
      } else if (c.state === 'lowering') {
        c.riseAmount = Math.max(0, c.riseAmount - dt * 3.8);
        c.hinge.rotation.x = THREE.MathUtils.lerp(
          Math.PI / 2,
          0,
          c.riseAmount
        );
        if (c.riseAmount <= 0) {
          c.state = 'hidden';
          c.group.visible = false;
        }
      }
    }
  }

  dispose() {
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }
}
