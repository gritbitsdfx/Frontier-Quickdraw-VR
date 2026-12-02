import * as THREE from 'three';
import * as xb from 'xrblocks';

import {WesternAudio} from '../audio/WesternAudio';
import {
  COMBO_WINDOW_SECONDS,
  MAX_COMBO_MULTIPLIER,
  ROUND_DURATION_SECONDS,
} from '../constants';
import {ParticleEffects} from '../entities/ParticleEffects';
import {TargetsManager} from '../entities/Targets';
import {PhysicsGallery} from '../physics/PhysicsGallery';
import type {EnvironmentId, GamePhase, ShootableMetadata} from '../types';
import {FrontierHUD} from '../ui/FrontierHUD';
import {RevolverRig} from '../weapons/RevolverRig';
import {FrontierEnvironment} from '../world/FrontierEnvironment';
import {
  createProceduralTextures,
  type ProceduralTextureSet,
} from '../world/ProceduralTextures';

const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _muzzlePos = new THREE.Vector3();
const _hitPoint = new THREE.Vector3();
const _farPoint = new THREE.Vector3();
const _forward = new THREE.Vector3(0, 0, -1);
const _quat = new THREE.Quaternion();

const BEST_SCORE_STORAGE_KEY = 'frontier_quickdraw_best_score';

/**
 * Main XR Blocks application script orchestrating the Cowboy & Bird VR Shoot-Em-Up.
 */
export class FrontierShooterApp extends xb.Script {
  private textures!: ProceduralTextureSet;
  private audio = new WesternAudio();
  private env!: FrontierEnvironment;
  private particles!: ParticleEffects;
  private revolver!: RevolverRig;
  private targets!: TargetsManager;
  private gallery!: PhysicsGallery;
  private hud!: FrontierHUD;

  private raycaster = new THREE.Raycaster();
  private elapsed = 0;
  private phase: GamePhase = 'ready';
  private score = 0;
  private bestScore = 0;
  private combo = 1;
  private comboTimer = 0;
  private roundTimer = ROUND_DURATION_SECONDS;
  private uiValidated = false;

  init() {
    const renderer = xb.core.renderer as THREE.WebGLRenderer;
    const maxAnisotropy = renderer?.capabilities?.getMaxAnisotropy?.() ?? 4;
    this.textures = createProceduralTextures(maxAnisotropy);

    try {
      const saved = window.localStorage.getItem(BEST_SCORE_STORAGE_KEY);
      if (saved) this.bestScore = Number(saved) || 0;
    } catch {
      // Ignore storage access errors in sandboxed frames.
    }

    this.env = new FrontierEnvironment(this.textures);
    this.env.attachToScene(xb.core.scene, renderer);
    this.add(this.env);

    this.particles = new ParticleEffects(this.textures);
    this.add(this.particles);

    this.revolver = new RevolverRig();
    this.add(this.revolver);

    this.targets = new TargetsManager({
      onBirdHit: (species, points, hitPoint, featherColor) => {
        this.audio.playBirdHit(species);
        this.particles.spawnFeathers(hitPoint, featherColor, 18);
        const label =
          species === 'condor'
            ? 'Golden Condor!'
            : species === 'hawk'
              ? 'Scarlet Hawk!'
              : 'Desert Crow!';
        this.awardPoints(points, label);
      },
      onCowboyHit: (role, points, hitPoint) => {
        this.audio.playCowboyHit(role === 'deputy');
        if (role === 'deputy') {
          this.particles.spawnSparks(hitPoint, 0xff4444, 14);
          this.applyPenalty(points, 'Deputy hit! Watch your fire (-100)');
        } else {
          this.particles.spawnWoodSplinters(hitPoint, 14);
          this.awardPoints(points, 'Outlaw down!');
        }
      },
      onOutlawDrawTimeout: (origin) => {
        this.particles.spawnFlash(origin, 0.55, 0xff4229);
        this.audio.playPenaltyBuzzer();
        if (this.combo > 1) {
          this.combo = 1;
          this.comboTimer = 0;
          this.hud.setCombo(1);
        }
        this.hud.setStatus('An outlaw outdrew you! Combo reset.');
      },
    });
    this.add(this.targets);

    this.gallery = new PhysicsGallery(this.textures, {
      onPropHit: (kind, points, hitPoint, colorHex) => {
        if (kind === 'bottle') {
          this.audio.playBottleBreak();
          this.particles.spawnGlassShatter(hitPoint, colorHex, 16);
          this.awardPoints(points, 'Bottle shattered!');
        } else if (kind === 'bell') {
          this.audio.playMetalClang(1.0);
          this.particles.spawnSparks(hitPoint, 0xffd24d, 14);
          this.awardPoints(points, 'Bullseye bell!');
        } else if (kind === 'can') {
          this.audio.playMetalClang(1.55);
          this.particles.spawnSparks(hitPoint, 0xd9e1ec, 8);
          this.awardPoints(points, 'Tin can!');
        } else if (kind === 'crate') {
          this.audio.playWoodHit();
          this.particles.spawnWoodSplinters(hitPoint, 10);
          this.awardPoints(points, 'Crate knocked!');
        } else if (kind === 'tnt') {
          this.audio.playExplosion();
          this.awardPoints(points, 'TNT BOOM!');
        }
      },
      onTntExplosion: (center) => {
        this.particles.spawnExplosion(center);
      },
    });
    this.add(this.gallery);

    this.hud = new FrontierHUD({
      onStartOrRestart: () => this.startRound(),
      onReload: () => this.triggerReload(),
      onResetProps: () => {
        this.gallery.resetProps();
        this.audio.playReload();
        this.hud.setStatus('Shooting gallery props restocked!');
      },
      onToggleMute: () => {
        this.audio.muted = !this.audio.muted;
        this.hud.setMuted(this.audio.muted);
      },
      onSelectEnvironment: (envId: EnvironmentId) => {
        this.env.setEnvironment(envId, xb.core.scene);
        this.hud.setActiveEnvironment(envId);
        this.audio.playBellChime(true);
        const label =
          envId === 'noon'
            ? 'High Noon Canyon'
            : envId === 'sunset'
              ? 'Sunset Gulch'
              : 'Starlit Frontier';
        this.hud.setStatus(`Environment: ${label}`);
      },
    });
    this.hud.setScore(0, this.bestScore);
    this.hud.setTimeRemaining(ROUND_DURATION_SECONDS);
    this.add(this.hud.card);
  }

  initPhysics(physics: xb.Physics) {
    this.gallery.initPhysics(
      physics.RAPIER,
      physics.blendedWorld,
      this.env.staticColliders
    );
  }

  private startRound() {
    this.phase = 'playing';
    this.score = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.roundTimer = ROUND_DURATION_SECONDS;

    this.revolver.ammo = 6;
    this.revolver.reloading = false;
    this.targets.resetAll();
    this.gallery.resetProps();

    this.hud.setPhase('playing');
    this.hud.setScore(this.score, this.bestScore);
    this.hud.setCombo(1);
    this.hud.setTimeRemaining(this.roundTimer);
    this.hud.setAmmo(this.revolver.ammo, false);
    this.hud.setStatus('Round started! Shoot birds, outlaws & bottles!');
    this.audio.playBellChime(true);
  }

  private endRound() {
    this.phase = 'gameover';
    this.hud.setPhase('gameover');
    this.hud.setTimeRemaining(0);
    this.audio.playBellChime(false);
    this.hud.setStatus(
      `Time's up! Final Score: ${this.score} (Best: ${this.bestScore})`
    );
  }

  private triggerReload() {
    if (this.revolver.startReload()) {
      this.audio.playReload();
      this.hud.setAmmo(this.revolver.ammo, true);
      this.hud.setStatus('Reloading six-shooter...');
    }
  }

  private awardPoints(basePoints: number, callout: string) {
    if (this.phase === 'gameover') return;
    this.comboTimer = COMBO_WINDOW_SECONDS;
    const earned = basePoints * this.combo;
    this.score += earned;
    this.combo = Math.min(MAX_COMBO_MULTIPLIER, this.combo + 1);

    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      try {
        window.localStorage.setItem(
          BEST_SCORE_STORAGE_KEY,
          String(this.bestScore)
        );
      } catch {
        // Ignore storage errors.
      }
    }

    this.hud.setScore(this.score, this.bestScore);
    this.hud.setCombo(this.combo);
    this.hud.setStatus(
      `${callout} +${earned}${this.combo > 2 ? ` (${this.combo - 1}x)` : ''}`
    );
  }

  private applyPenalty(penalty: number, callout: string) {
    this.score = Math.max(0, this.score + penalty);
    this.combo = 1;
    this.comboTimer = 0;
    this.hud.setScore(this.score, this.bestScore);
    this.hud.setCombo(1);
    this.hud.setStatus(callout);
  }

  onKeyDown(event: xb.KeyEvent) {
    if (event.code === 'KeyR') {
      this.triggerReload();
    } else if (event.code === 'Space') {
      if (this.phase !== 'playing') {
        this.startRound();
      }
    }
  }

  onSqueezeStart() {
    this.triggerReload();
  }

  onSelectStart(event: xb.SelectEvent) {
    // Ignore shots if the user is clicking or dragging the spatial scoreboard UI
    if (
      event.target &&
      xb.objectIsDescendantOf(event.target, this.hud.card)
    ) {
      return;
    }

    if (this.revolver.reloading) {
      this.audio.playDryFire();
      return;
    }
    if (this.revolver.ammo <= 0) {
      this.audio.playDryFire();
      this.triggerReload();
      return;
    }

    if (!this.revolver.tryFire()) return;

    this.audio.playGunshot();
    this.hud.setAmmo(this.revolver.ammo, this.revolver.reloading);

    // Derive exact world ray from active controller (works for VR controllers, hand rays & desktop MouseController)
    const controller =
      event.source?.controller ?? xb.core.input.controllers[0] ?? null;
    if (controller) {
      controller.updateMatrixWorld(true);
      controller.getWorldPosition(_rayOrigin);
      controller.getWorldQuaternion(_quat);
      _rayDir.copy(_forward).applyQuaternion(_quat).normalize();
    } else {
      xb.core.camera.getWorldPosition(_rayOrigin);
      xb.core.camera.getWorldQuaternion(_quat);
      _rayDir.copy(_forward).applyQuaternion(_quat).normalize();
    }

    this.revolver.getMuzzleWorldPosition(_muzzlePos);

    // Raycast against all shootable targets & physics gallery props
    this.raycaster.set(_rayOrigin, _rayDir);
    this.raycaster.far = 50;
    const shootableRoots = [
      this.targets,
      ...this.gallery.getShootableRoots(),
    ];
    const hits = this.raycaster.intersectObjects(shootableRoots, true);

    let hitHandled = false;
    let tracerEnd = _farPoint.copy(_rayOrigin).addScaledVector(_rayDir, 22);

    for (const hit of hits) {
      const meta = this.findShootableMetadata(hit.object);
      if (meta) {
        _hitPoint.copy(hit.point);
        tracerEnd = _hitPoint;
        meta.onHit(_hitPoint, _rayDir);
        hitHandled = true;
        break;
      }
    }

    // Also launch a physical Rapier bullet sphere from muzzle toward target line
    const bulletDir = tracerEnd.clone().sub(_muzzlePos).normalize();
    this.gallery.spawnPhysicalBullet(_muzzlePos, bulletDir);
    this.particles.spawnTracer(_muzzlePos, tracerEnd);

    if (!hitHandled && this.combo > 1) {
      // Soft decay on miss during round
      this.comboTimer = Math.min(this.comboTimer, 1.0);
    }

    // Auto-reload after firing the 6th chamber for smooth arcade flow
    if (this.revolver.ammo === 0) {
      this.triggerReload();
    }
  }

  private findShootableMetadata(
    obj: THREE.Object3D | null
  ): ShootableMetadata | null {
    let curr: THREE.Object3D | null = obj;
    while (curr) {
      if (curr.userData?.shootable) {
        return curr.userData.shootable as ShootableMetadata;
      }
      curr = curr.parent;
    }
    return null;
  }

  update() {
    const dt = Math.min(xb.getDeltaTime(), 0.05);
    this.elapsed += dt;

    if (!this.uiValidated) {
      const report = xb.ui.validate(this.hud.card);
      if (report.ready) {
        this.uiValidated = true;
        if (!report.ok) {
          console.warn('HUD UI validation issues:', report.issues);
        }
      }
    }

    if (this.phase === 'playing') {
      this.roundTimer -= dt;
      if (this.roundTimer <= 0) {
        this.endRound();
      } else {
        this.hud.setTimeRemaining(this.roundTimer);
        const progress = 1 - this.roundTimer / ROUND_DURATION_SECONDS;
        this.targets.setWaveIntensity(1 + progress * 1.4);
      }

      if (this.combo > 1) {
        this.comboTimer -= dt;
        if (this.comboTimer <= 0) {
          this.combo = 1;
          this.hud.setCombo(1);
        }
      }
    } else {
      this.targets.setWaveIntensity(1);
    }

    // Track active input source for revolver pose
    const controllers = xb.core.input.controllers;
    const primaryController = controllers[0] ?? null;
    const isMouseController =
      (primaryController as {type?: string} | null)?.type ===
      'MouseController';
    const isXrPresenting = Boolean(xb.core.renderer?.xr?.isPresenting);

    let aimPoint: THREE.Vector3 | null = null;
    if (primaryController) {
      primaryController.getWorldPosition(_rayOrigin);
      primaryController.getWorldQuaternion(_quat);
      _rayDir.copy(_forward).applyQuaternion(_quat).normalize();
      const rayHit = xb.user.getRayIntersection(0);
      if (rayHit?.point) {
        aimPoint = rayHit.point;
      } else {
        aimPoint = _farPoint.copy(_rayOrigin).addScaledVector(_rayDir, 8);
      }
    }

    this.revolver.updatePose(
      dt,
      xb.core.camera,
      isMouseController ? null : primaryController,
      aimPoint,
      isXrPresenting && !isMouseController
    );
    this.hud.setAmmo(this.revolver.ammo, this.revolver.reloading);

    this.env.update(dt, this.elapsed);
    this.targets.update(dt, this.phase === 'playing');
    this.gallery.update(dt);
    this.particles.update(dt);
  }

  dispose() {
    this.audio.dispose();
    this.env.dispose();
    this.particles.dispose();
    this.revolver.dispose();
    this.targets.dispose();
    this.gallery.dispose();
    this.textures.dispose();
  }
}
