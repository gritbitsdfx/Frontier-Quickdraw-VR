import * as THREE from 'three';

import type {ProceduralTextureSet} from '../world/ProceduralTextures';

interface Particle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  scale: THREE.Vector3;
  color: THREE.Color;
  age: number;
  maxAge: number;
  gravity: number;
  drag: number;
}

interface Tracer {
  mesh: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  age: number;
  maxAge: number;
}

const MAX_PARTICLES = 180;
const MAX_TRACERS = 10;

const _dummy = new THREE.Object3D();
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();

/**
 * Zero-GC pooled particle bursts (feathers, glass shards, splinters, sparks) and bullet tracers.
 */
export class ParticleEffects extends THREE.Group {
  private instanced: THREE.InstancedMesh<
    THREE.BoxGeometry,
    THREE.MeshStandardMaterial
  >;
  private particles: Particle[] = [];
  private tracers: Tracer[] = [];
  private nextParticle = 0;
  private nextTracer = 0;
  private flashSprite: THREE.Sprite;
  private flashTimer = 0;
  private disposables: Array<{dispose: () => void}> = [];

  constructor(textures: ProceduralTextureSet) {
    super();
    this.name = 'ParticleEffects';
    this.xb = {pointerEvents: 'none'};

    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.55,
      metalness: 0.15,
    });
    this.instanced = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
    this.instanced.frustumCulled = false;
    this.instanced.xb = {pointerEvents: 'none'};
    this.disposables.push(geo, mat);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(0, -50, 0),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        scale: new THREE.Vector3(0.01, 0.01, 0.01),
        color: new THREE.Color(0xffffff),
        age: 0,
        maxAge: 1,
        gravity: 9.8,
        drag: 0.98,
      });
      _dummy.position.set(0, -50, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.instanced.setMatrixAt(i, _dummy.matrix);
      this.instanced.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.instanced.instanceMatrix.needsUpdate = true;
    if (this.instanced.instanceColor) {
      this.instanced.instanceColor.needsUpdate = true;
    }
    this.add(this.instanced);

    // Tracer pool
    const tracerGeo = new THREE.CylinderGeometry(0.005, 0.009, 1, 6);
    this.disposables.push(tracerGeo);
    for (let i = 0; i < MAX_TRACERS; i++) {
      const tMat = new THREE.MeshBasicMaterial({
        color: 0xffd269,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(tracerGeo, tMat);
      mesh.visible = false;
      mesh.xb = {pointerEvents: 'none'};
      this.add(mesh);
      this.tracers.push({mesh, age: 0, maxAge: 0.11});
      this.disposables.push(tMat);
    }

    // Muzzle / explosion flash sprite
    const spriteMat = new THREE.SpriteMaterial({
      map: textures.softGlow,
      color: 0xffb347,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.flashSprite = new THREE.Sprite(spriteMat);
    this.flashSprite.visible = false;
    this.flashSprite.xb = {pointerEvents: 'none'};
    this.add(this.flashSprite);
    this.disposables.push(spriteMat);
  }

  spawnTracer(start: THREE.Vector3, end: THREE.Vector3) {
    const tracer = this.tracers[this.nextTracer];
    this.nextTracer = (this.nextTracer + 1) % MAX_TRACERS;

    _dir.subVectors(end, start);
    const length = Math.max(_dir.length(), 0.1);
    _dir.normalize();
    _mid.addVectors(start, end).multiplyScalar(0.5);

    tracer.mesh.position.copy(_mid);
    tracer.mesh.quaternion.setFromUnitVectors(_up, _dir);
    tracer.mesh.scale.set(1, length, 1);
    tracer.mesh.material.opacity = 0.92;
    tracer.mesh.visible = true;
    tracer.age = 0;
  }

  spawnFlash(position: THREE.Vector3, size = 0.35, colorHex = 0xffc04d) {
    this.flashSprite.position.copy(position);
    this.flashSprite.scale.setScalar(size);
    this.flashSprite.material.color.setHex(colorHex);
    this.flashSprite.material.opacity = 0.95;
    this.flashSprite.visible = true;
    this.flashTimer = 0.12;
  }

  spawnFeathers(position: THREE.Vector3, colorHex: number, count = 16) {
    for (let i = 0; i < count; i++) {
      this.emit({
        pos: position,
        velX: (Math.random() - 0.5) * 3.4,
        velY: 1.0 + Math.random() * 2.5,
        velZ: (Math.random() - 0.5) * 3.4,
        sx: 0.025,
        sy: 0.006,
        sz: 0.065,
        colorHex: i % 4 === 0 ? 0xf7eed7 : colorHex,
        maxAge: 1.0 + Math.random() * 0.6,
        gravity: 2.2,
        drag: 0.93,
      });
    }
  }

  spawnGlassShatter(position: THREE.Vector3, colorHex: number, count = 14) {
    for (let i = 0; i < count; i++) {
      this.emit({
        pos: position,
        velX: (Math.random() - 0.5) * 4.2,
        velY: 1.4 + Math.random() * 3.2,
        velZ: (Math.random() - 0.5) * 4.2,
        sx: 0.024,
        sy: 0.024,
        sz: 0.008,
        colorHex,
        maxAge: 0.75 + Math.random() * 0.35,
        gravity: 9.8,
        drag: 0.98,
      });
    }
  }

  spawnSparks(position: THREE.Vector3, colorHex = 0xffcc44, count = 12) {
    for (let i = 0; i < count; i++) {
      this.emit({
        pos: position,
        velX: (Math.random() - 0.5) * 4.5,
        velY: 0.8 + Math.random() * 3.0,
        velZ: (Math.random() - 0.5) * 4.5,
        sx: 0.016,
        sy: 0.016,
        sz: 0.016,
        colorHex,
        maxAge: 0.45 + Math.random() * 0.25,
        gravity: 8.5,
        drag: 0.96,
      });
    }
  }

  spawnWoodSplinters(position: THREE.Vector3, count = 12) {
    for (let i = 0; i < count; i++) {
      this.emit({
        pos: position,
        velX: (Math.random() - 0.5) * 3.6,
        velY: 1.0 + Math.random() * 2.8,
        velZ: (Math.random() - 0.5) * 3.6,
        sx: 0.018,
        sy: 0.014,
        sz: 0.07,
        colorHex: i % 2 === 0 ? 0x9c6b3f : 0xc89a64,
        maxAge: 0.8 + Math.random() * 0.35,
        gravity: 9.8,
        drag: 0.97,
      });
    }
  }

  spawnExplosion(position: THREE.Vector3) {
    this.spawnFlash(position, 2.2, 0xff7b29);
    for (let i = 0; i < 34; i++) {
      const isSmoke = i % 3 === 0;
      this.emit({
        pos: position,
        velX: (Math.random() - 0.5) * 8.5,
        velY: 2.0 + Math.random() * 6.5,
        velZ: (Math.random() - 0.5) * 8.5,
        sx: isSmoke ? 0.14 : 0.07,
        sy: isSmoke ? 0.14 : 0.07,
        sz: isSmoke ? 0.14 : 0.07,
        colorHex: isSmoke
          ? 0x3b3532
          : i % 2 === 0
            ? 0xff5a1f
            : 0xffcf40,
        maxAge: isSmoke ? 0.95 : 0.55 + Math.random() * 0.3,
        gravity: isSmoke ? -1.2 : 7.5,
        drag: 0.95,
      });
    }
  }

  private emit(cfg: {
    pos: THREE.Vector3;
    velX: number;
    velY: number;
    velZ: number;
    sx: number;
    sy: number;
    sz: number;
    colorHex: number;
    maxAge: number;
    gravity: number;
    drag: number;
  }) {
    const p = this.particles[this.nextParticle];
    this.nextParticle = (this.nextParticle + 1) % MAX_PARTICLES;

    p.active = true;
    p.pos.copy(cfg.pos);
    p.vel.set(cfg.velX, cfg.velY, cfg.velZ);
    p.rot.set(
      Math.random() * Math.PI,
      Math.random() * Math.PI,
      Math.random() * Math.PI
    );
    p.rotVel.set(
      (Math.random() - 0.5) * 12,
      (Math.random() - 0.5) * 12,
      (Math.random() - 0.5) * 12
    );
    p.scale.set(cfg.sx, cfg.sy, cfg.sz);
    p.color.setHex(cfg.colorHex);
    p.age = 0;
    p.maxAge = cfg.maxAge;
    p.gravity = cfg.gravity;
    p.drag = cfg.drag;
  }

  update(dt: number) {
    let anyDirty = false;
    const damp = Math.pow(0.99, dt * 60);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyDirty = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        _dummy.position.set(0, -50, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        this.instanced.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      p.vel.y -= p.gravity * dt;
      const frameDrag = Math.pow(p.drag, dt * 60) * damp;
      p.vel.multiplyScalar(frameDrag);
      p.pos.addScaledVector(p.vel, dt);
      if (p.pos.y < 0.02) {
        p.pos.y = 0.02;
        p.vel.y *= -0.25;
        p.vel.x *= 0.7;
        p.vel.z *= 0.7;
      }
      p.rot.x += p.rotVel.x * dt;
      p.rot.y += p.rotVel.y * dt;
      p.rot.z += p.rotVel.z * dt;

      const lifeT = 1 - p.age / p.maxAge;
      _dummy.position.copy(p.pos);
      _dummy.rotation.copy(p.rot);
      _dummy.scale.copy(p.scale).multiplyScalar(0.35 + 0.65 * lifeT);
      _dummy.updateMatrix();
      this.instanced.setMatrixAt(i, _dummy.matrix);
      this.instanced.setColorAt(i, p.color);
    }

    if (anyDirty) {
      this.instanced.instanceMatrix.needsUpdate = true;
      if (this.instanced.instanceColor) {
        this.instanced.instanceColor.needsUpdate = true;
      }
    }

    for (const tracer of this.tracers) {
      if (!tracer.mesh.visible) continue;
      tracer.age += dt;
      if (tracer.age >= tracer.maxAge) {
        tracer.mesh.visible = false;
      } else {
        tracer.mesh.material.opacity =
          0.92 * (1 - tracer.age / tracer.maxAge);
      }
    }

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        this.flashSprite.visible = false;
      } else {
        this.flashSprite.material.opacity = this.flashTimer / 0.12;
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
