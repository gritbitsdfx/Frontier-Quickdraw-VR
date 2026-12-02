import type RAPIER from '@dimforge/rapier3d-simd-compat';
import * as THREE from 'three';
import type * as xb from 'xrblocks';

import {SCORE_VALUES} from '../constants';
import type {PropKind, ShootableMetadata} from '../types';
import type {StaticBoxColliderSpec} from '../world/FrontierEnvironment';
import type {ProceduralTextureSet} from '../world/ProceduralTextures';

interface DynamicProp {
  kind: PropKind;
  mesh: THREE.Object3D;
  body: RAPIER.RigidBody;
  broken: boolean;
  points: number;
  colorHex: number;
}

interface BulletBody {
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  age: number;
}

export interface PhysicsGalleryCallbacks {
  onPropHit: (
    kind: PropKind,
    points: number,
    hitPoint: THREE.Vector3,
    colorHex: number
  ) => void;
  onTntExplosion: (center: THREE.Vector3) => void;
}

const _impulse = {x: 0, y: 0, z: 0};

/**
 * Manages Rapier physics props on the shooting gallery benches:
 * breakable glass bottles, stacked tin cans, wooden crates, explosive TNT kegs,
 * a swinging steel pendulum bell target, and physical bullet spheres.
 */
export class PhysicsGallery extends THREE.Group {
  private rapier: typeof RAPIER | null = null;
  private world: RAPIER.World | null = null;
  private textures: ProceduralTextureSet;
  private callbacks: PhysicsGalleryCallbacks;
  private props: DynamicProp[] = [];
  private bullets: BulletBody[] = [];
  private disposables: Array<{dispose: () => void}> = [];

  // Swinging steel bell pendulum (spring physics)
  private bellPivot = new THREE.Group();
  private bellTargetMesh: THREE.Mesh;
  private bellSwingAngle = 0;
  private bellSwingVel = 0;

  // Shared geometries/materials for props & bullets
  private bulletGeo: THREE.SphereGeometry;
  private bulletMat: THREE.MeshStandardMaterial;

  constructor(
    textures: ProceduralTextureSet,
    callbacks: PhysicsGalleryCallbacks
  ) {
    super();
    this.name = 'PhysicsGallery';
    this.textures = textures;
    this.callbacks = callbacks;

    this.bulletGeo = new THREE.SphereGeometry(0.026, 8, 8);
    this.bulletMat = new THREE.MeshStandardMaterial({
      color: 0xf4c44e,
      metalness: 0.9,
      roughness: 0.2,
    });
    this.disposables.push(this.bulletGeo, this.bulletMat);

    // Build overhead swinging steel bell frame at center-back of gallery
    this.bellTargetMesh = this.buildSwingingBellFrame();
  }

  private buildSwingingBellFrame(): THREE.Mesh {
    const frameGroup = new THREE.Group();
    frameGroup.position.set(0, 0, -3.15);

    const postGeo = new THREE.BoxGeometry(0.09, 2.35, 0.09);
    const beamGeo = new THREE.BoxGeometry(1.15, 0.09, 0.09);
    const woodMat = new THREE.MeshStandardMaterial({
      map: this.textures.woodPlank,
      color: 0x7d5333,
      roughness: 0.85,
    });
    const rodGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.56, 6);
    const plateGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.04, 24);
    const plateMat = new THREE.MeshStandardMaterial({
      map: this.textures.bullseye,
      roughness: 0.4,
      metalness: 0.35,
    });
    const ironMat = new THREE.MeshStandardMaterial({
      color: 0x2f343c,
      roughness: 0.35,
      metalness: 0.85,
    });
    this.disposables.push(
      postGeo,
      beamGeo,
      woodMat,
      rodGeo,
      plateGeo,
      plateMat,
      ironMat
    );

    for (const sx of [-0.52, 0.52]) {
      const post = new THREE.Mesh(postGeo, woodMat);
      post.position.set(sx, 1.175, 0);
      post.castShadow = true;
      post.xb = {pointerEvents: 'none'};
      frameGroup.add(post);
    }
    const beam = new THREE.Mesh(beamGeo, woodMat);
    beam.position.set(0, 2.32, 0);
    beam.castShadow = true;
    beam.xb = {pointerEvents: 'none'};
    frameGroup.add(beam);

    this.bellPivot.position.set(0, 2.28, 0);
    const rod = new THREE.Mesh(rodGeo, ironMat);
    rod.position.set(0, -0.28, 0);
    rod.xb = {pointerEvents: 'none'};
    this.bellPivot.add(rod);

    const plate = new THREE.Mesh(plateGeo, plateMat);
    plate.rotation.x = Math.PI / 2;
    plate.position.set(0, -0.58, 0);
    plate.castShadow = true;
    const bellMeta: ShootableMetadata = {
      kind: 'prop',
      id: 'swinging-bell',
      points: SCORE_VALUES.bell,
      onHit: (hitPoint) => {
        this.bellSwingVel += 9.5;
        this.callbacks.onPropHit(
          'bell',
          SCORE_VALUES.bell,
          hitPoint.clone(),
          0xf2c044
        );
      },
    };
    plate.userData.shootable = bellMeta;
    this.bellPivot.add(plate);

    frameGroup.add(this.bellPivot);
    this.add(frameGroup);
    return plate;
  }

  initPhysics(
    rapier: xb.RAPIERCompat,
    world: xb.RapierWorld,
    staticColliders: StaticBoxColliderSpec[]
  ) {
    this.rapier = rapier as unknown as typeof RAPIER;
    this.world = world as unknown as RAPIER.World;

    for (const spec of staticColliders) {
      const desc = this.rapier.RigidBodyDesc.fixed().setTranslation(
        spec.position[0],
        spec.position[1],
        spec.position[2]
      );
      const body = this.world.createRigidBody(desc);
      const collider = this.rapier.ColliderDesc.cuboid(
        spec.halfExtents[0],
        spec.halfExtents[1],
        spec.halfExtents[2]
      ).setFriction(0.8);
      this.world.createCollider(collider, body);
    }

    this.resetProps();
  }

  resetProps() {
    if (!this.rapier || !this.world) return;

    // Remove existing dynamic props cleanly
    for (const prop of this.props) {
      this.remove(prop.mesh);
      this.world.removeRigidBody(prop.body);
    }
    this.props.length = 0;

    // Center bench top is y = 0.88, z = -2.65
    // Spawn 5 glass bottles across the center counter
    const bottleColors = [0x3d8f44, 0xb86622, 0x3b8c52, 0xc77424, 0x2c7848];
    for (let i = 0; i < 5; i++) {
      const bx = -0.88 + i * 0.44;
      this.spawnBottle(bx, 0.88, -2.62, bottleColors[i]);
    }

    // Left bench top is y = 0.82, x = -2.15, z = -2.35 -> Pyramid of 6 tin cans + 1 TNT keg
    const canOffsets: Array<[number, number]> = [
      [-2.42, 0.82],
      [-2.24, 0.82],
      [-2.06, 0.82],
      [-2.33, 0.96],
      [-2.15, 0.96],
      [-2.24, 1.1],
    ];
    for (const [cx, cy] of canOffsets) {
      this.spawnCan(cx, cy, -2.32);
    }
    this.spawnTntKeg(-1.62, 0.82, -2.36);

    // Right bench top is y = 0.82, x = 2.15, z = -2.35 -> Stacked crates + bottle + TNT keg
    this.spawnCrate(2.02, 0.82, -2.32);
    this.spawnCrate(2.38, 0.82, -2.32);
    this.spawnCrate(2.2, 1.16, -2.32);
    this.spawnBottle(2.2, 1.5, -2.32, 0x4ca65a);
    this.spawnTntKeg(1.56, 0.82, -2.36);

    // Extra ground crates & TNT kegs at flank cover
    this.spawnCrate(-3.4, 0.0, -3.1);
    this.spawnCrate(3.4, 0.0, -3.1);
  }

  private spawnBottle(x: number, baseY: number, z: number, colorHex: number) {
    if (!this.rapier || !this.world) return;

    // Composite LatheGeometry bottle + neck + cork
    const profile = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.052, 0),
      new THREE.Vector2(0.055, 0.14),
      new THREE.Vector2(0.025, 0.2),
      new THREE.Vector2(0.022, 0.27),
      new THREE.Vector2(0.026, 0.285),
      new THREE.Vector2(0, 0.285),
    ];
    const bottleGeo = new THREE.LatheGeometry(profile, 14);
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: colorHex,
      roughness: 0.12,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1,
      transparent: true,
      opacity: 0.86,
    });
    const corkGeo = new THREE.CylinderGeometry(0.017, 0.015, 0.032, 8);
    const corkMat = new THREE.MeshStandardMaterial({
      color: 0xc2935b,
      roughness: 0.85,
    });
    const labelGeo = new THREE.CylinderGeometry(0.056, 0.056, 0.075, 14, 1, true);
    const labelMat = new THREE.MeshStandardMaterial({
      color: 0xf4e3be,
      roughness: 0.7,
    });
    this.disposables.push(
      bottleGeo,
      glassMat,
      corkGeo,
      corkMat,
      labelGeo,
      labelMat
    );

    const group = new THREE.Group();
    const bodyMesh = new THREE.Mesh(bottleGeo, glassMat);
    bodyMesh.position.y = -0.142;
    bodyMesh.castShadow = true;
    group.add(bodyMesh);

    const cork = new THREE.Mesh(corkGeo, corkMat);
    cork.position.y = 0.15;
    group.add(cork);

    const label = new THREE.Mesh(labelGeo, labelMat);
    label.position.y = -0.055;
    group.add(label);

    const centerY = baseY + 0.145;
    group.position.set(x, centerY, z);
    this.add(group);

    const rbDesc = this.rapier.RigidBodyDesc.dynamic()
      .setTranslation(x, centerY, z)
      .setLinearDamping(0.2)
      .setAngularDamping(0.3);
    const body = this.world.createRigidBody(rbDesc);
    const colDesc = this.rapier.ColliderDesc.cylinder(0.142, 0.054)
      .setRestitution(0.25)
      .setFriction(0.6)
      .setDensity(1.2);
    this.world.createCollider(colDesc, body);

    const prop: DynamicProp = {
      kind: 'bottle',
      mesh: group,
      body,
      broken: false,
      points: SCORE_VALUES.bottle,
      colorHex,
    };
    this.attachPropMetadata(prop, group);
    this.props.push(prop);
  }

  private spawnCan(x: number, baseY: number, z: number) {
    if (!this.rapier || !this.world) return;
    const canGeo = new THREE.CylinderGeometry(0.048, 0.048, 0.135, 14);
    const canMat = new THREE.MeshStandardMaterial({
      color: 0xd0d5dc,
      roughness: 0.28,
      metalness: 0.88,
    });
    const bandGeo = new THREE.CylinderGeometry(0.0495, 0.0495, 0.075, 14);
    const bandMat = new THREE.MeshStandardMaterial({
      color: 0xc2382b,
      roughness: 0.55,
      metalness: 0.15,
    });
    this.disposables.push(canGeo, canMat, bandGeo, bandMat);

    const group = new THREE.Group();
    const bodyMesh = new THREE.Mesh(canGeo, canMat);
    bodyMesh.castShadow = true;
    group.add(bodyMesh);
    const band = new THREE.Mesh(bandGeo, bandMat);
    group.add(band);

    const centerY = baseY + 0.068;
    group.position.set(x, centerY, z);
    this.add(group);

    const rbDesc = this.rapier.RigidBodyDesc.dynamic().setTranslation(
      x,
      centerY,
      z
    );
    const body = this.world.createRigidBody(rbDesc);
    const colDesc = this.rapier.ColliderDesc.cylinder(0.0675, 0.048)
      .setRestitution(0.35)
      .setFriction(0.55)
      .setDensity(0.8);
    this.world.createCollider(colDesc, body);

    const prop: DynamicProp = {
      kind: 'can',
      mesh: group,
      body,
      broken: false,
      points: SCORE_VALUES.can,
      colorHex: 0xd0d5dc,
    };
    this.attachPropMetadata(prop, group);
    this.props.push(prop);
  }

  private spawnCrate(x: number, baseY: number, z: number) {
    if (!this.rapier || !this.world) return;
    const size = 0.34;
    const boxGeo = new THREE.BoxGeometry(size, size, size);
    const boxMat = new THREE.MeshStandardMaterial({
      map: this.textures.woodPlank,
      color: 0xd4a472,
      roughness: 0.85,
      metalness: 0.05,
    });
    const trimGeo = new THREE.BoxGeometry(size + 0.012, 0.04, size + 0.012);
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x624024,
      roughness: 0.88,
    });
    this.disposables.push(boxGeo, boxMat, trimGeo, trimMat);

    const group = new THREE.Group();
    const box = new THREE.Mesh(boxGeo, boxMat);
    box.castShadow = true;
    box.receiveShadow = true;
    group.add(box);

    for (const ty of [-size * 0.42, size * 0.42]) {
      const trim = new THREE.Mesh(trimGeo, trimMat);
      trim.position.y = ty;
      group.add(trim);
    }

    const centerY = baseY + size * 0.5;
    group.position.set(x, centerY, z);
    this.add(group);

    const rbDesc = this.rapier.RigidBodyDesc.dynamic().setTranslation(
      x,
      centerY,
      z
    );
    const body = this.world.createRigidBody(rbDesc);
    const colDesc = this.rapier.ColliderDesc.cuboid(
      size * 0.5,
      size * 0.5,
      size * 0.5
    )
      .setRestitution(0.15)
      .setFriction(0.75)
      .setDensity(1.5);
    this.world.createCollider(colDesc, body);

    const prop: DynamicProp = {
      kind: 'crate',
      mesh: group,
      body,
      broken: false,
      points: SCORE_VALUES.crate,
      colorHex: 0xc89a64,
    };
    this.attachPropMetadata(prop, group);
    this.props.push(prop);
  }

  private spawnTntKeg(x: number, baseY: number, z: number) {
    if (!this.rapier || !this.world) return;
    const radius = 0.16;
    const height = 0.42;

    const kegGeo = new THREE.CylinderGeometry(radius, radius, height, 16);
    const kegMat = new THREE.MeshStandardMaterial({
      map: this.textures.tntLabel,
      roughness: 0.72,
      metalness: 0.1,
    });
    const hoopGeo = new THREE.TorusGeometry(radius + 0.006, 0.012, 8, 20);
    const hoopMat = new THREE.MeshStandardMaterial({
      color: 0x26282b,
      roughness: 0.35,
      metalness: 0.85,
    });
    const capGeo = new THREE.CylinderGeometry(
      radius * 0.96,
      radius * 0.96,
      0.02,
      16
    );
    const capMat = new THREE.MeshStandardMaterial({
      color: 0x6b3f24,
      roughness: 0.86,
    });
    this.disposables.push(kegGeo, kegMat, hoopGeo, hoopMat, capGeo, capMat);

    const group = new THREE.Group();
    const keg = new THREE.Mesh(kegGeo, kegMat);
    keg.castShadow = true;
    group.add(keg);

    for (const hy of [-height * 0.38, height * 0.38]) {
      const hoop = new THREE.Mesh(hoopGeo, hoopMat);
      hoop.rotation.x = Math.PI / 2;
      hoop.position.y = hy;
      group.add(hoop);
    }
    const topCap = new THREE.Mesh(capGeo, capMat);
    topCap.position.y = height * 0.5;
    group.add(topCap);

    const centerY = baseY + height * 0.5;
    group.position.set(x, centerY, z);
    this.add(group);

    const rbDesc = this.rapier.RigidBodyDesc.dynamic().setTranslation(
      x,
      centerY,
      z
    );
    const body = this.world.createRigidBody(rbDesc);
    const colDesc = this.rapier.ColliderDesc.cylinder(height * 0.5, radius)
      .setRestitution(0.2)
      .setFriction(0.75)
      .setDensity(1.8);
    this.world.createCollider(colDesc, body);

    const prop: DynamicProp = {
      kind: 'tnt',
      mesh: group,
      body,
      broken: false,
      points: SCORE_VALUES.tnt,
      colorHex: 0xff5522,
    };
    this.attachPropMetadata(prop, group);
    this.props.push(prop);
  }

  private attachPropMetadata(prop: DynamicProp, root: THREE.Object3D) {
    const meta: ShootableMetadata = {
      kind: 'prop',
      id: `prop-${prop.kind}-${this.props.length}`,
      points: prop.points,
      onHit: (hitPoint, rayDir) => {
        if (prop.broken) return;
        if (prop.kind === 'bottle') {
          prop.broken = true;
          prop.mesh.visible = false;
          prop.body.setTranslation({x: 0, y: -30, z: 0}, true);
          this.callbacks.onPropHit(
            'bottle',
            prop.points,
            hitPoint.clone(),
            prop.colorHex
          );
          return;
        }
        if (prop.kind === 'tnt') {
          this.detonateTnt(prop);
          return;
        }
        // Cans & crates get a snappy Rapier impulse!
        const forceScale = prop.kind === 'can' ? 2.4 : 5.5;
        _impulse.x = rayDir.x * forceScale;
        _impulse.y = Math.max(0.9, rayDir.y * forceScale + 1.1);
        _impulse.z = rayDir.z * forceScale;
        prop.body.applyImpulseAtPoint(
          _impulse,
          {x: hitPoint.x, y: hitPoint.y, z: hitPoint.z},
          true
        );
        this.callbacks.onPropHit(
          prop.kind,
          prop.points,
          hitPoint.clone(),
          prop.colorHex
        );
      },
    };
    root.traverse((obj) => {
      obj.userData.shootable = meta;
    });
  }

  private detonateTnt(tntProp: DynamicProp) {
    if (tntProp.broken) return;
    tntProp.broken = true;
    tntProp.mesh.visible = false;
    const t = tntProp.body.translation();
    const center = new THREE.Vector3(t.x, t.y, t.z);
    tntProp.body.setTranslation({x: 0, y: -30, z: 0}, true);

    // Apply radial Rapier blast impulse to all nearby props
    const blastRadius = 3.2;
    for (const other of this.props) {
      if (other.broken) continue;
      const ot = other.body.translation();
      const dx = ot.x - center.x;
      const dy = ot.y - center.y + 0.35;
      const dz = ot.z - center.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < blastRadius && dist > 0.001) {
        const strength = (1 - dist / blastRadius) * 8.5;
        other.body.applyImpulse(
          {
            x: (dx / dist) * strength,
            y: (dy / dist) * strength + 2.2,
            z: (dz / dist) * strength,
          },
          true
        );
      }
    }

    this.callbacks.onPropHit('tnt', tntProp.points, center, 0xff5522);
    this.callbacks.onTntExplosion(center);
  }

  /**
   * Launches a physical Rapier bullet sphere along the aim vector so dynamic crates/cans
   * physically react even on grazing shots.
   */
  spawnPhysicalBullet(origin: THREE.Vector3, dir: THREE.Vector3) {
    if (!this.rapier || !this.world) return;
    const speed = 28;
    const start = origin.clone().addScaledVector(dir, 0.12);
    const mesh = new THREE.Mesh(this.bulletGeo, this.bulletMat);
    mesh.position.copy(start);
    mesh.xb = {pointerEvents: 'none'};
    this.add(mesh);

    const rbDesc = this.rapier.RigidBodyDesc.dynamic()
      .setTranslation(start.x, start.y, start.z)
      .setLinvel(dir.x * speed, dir.y * speed, dir.z * speed)
      .setCcdEnabled(true);
    const body = this.world.createRigidBody(rbDesc);
    const colDesc = this.rapier.ColliderDesc.ball(0.03)
      .setDensity(3.0)
      .setRestitution(0.4);
    this.world.createCollider(colDesc, body);

    this.bullets.push({mesh, body, age: 0});
    if (this.bullets.length > 12) {
      const oldest = this.bullets.shift()!;
      this.remove(oldest.mesh);
      this.world.removeRigidBody(oldest.body);
    }
  }

  getShootableRoots(): THREE.Object3D[] {
    const roots: THREE.Object3D[] = [this.bellTargetMesh];
    for (const p of this.props) {
      if (!p.broken) roots.push(p.mesh);
    }
    return roots;
  }

  update(dt: number) {
    // Sync Rapier rigid bodies -> Three.js meshes
    for (const prop of this.props) {
      if (prop.broken) continue;
      const t = prop.body.translation();
      const r = prop.body.rotation();
      prop.mesh.position.set(t.x, t.y, t.z);
      prop.mesh.quaternion.set(r.x, r.y, r.z, r.w);
    }

    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.age += dt;
      if (b.age > 1.2) {
        this.remove(b.mesh);
        this.world?.removeRigidBody(b.body);
        this.bullets.splice(i, 1);
      } else {
        const t = b.body.translation();
        b.mesh.position.set(t.x, t.y, t.z);
      }
    }

    // Damped spring pendulum for the steel bell target
    const springK = 36;
    const damping = 3.2;
    const accel = -springK * this.bellSwingAngle - damping * this.bellSwingVel;
    this.bellSwingVel += accel * dt;
    this.bellSwingAngle += this.bellSwingVel * dt;
    this.bellPivot.rotation.x = this.bellSwingAngle;
  }

  dispose() {
    for (const b of this.bullets) {
      this.world?.removeRigidBody(b.body);
    }
    this.bullets.length = 0;
    for (const p of this.props) {
      this.world?.removeRigidBody(p.body);
    }
    this.props.length = 0;
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }
}
