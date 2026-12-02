import * as THREE from 'three';

import {MAX_CHAMBERS, RELOAD_DURATION_SECONDS} from '../constants';

const _targetPos = new THREE.Vector3();
const _targetQuat = new THREE.Quaternion();
const _rayDir = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();
const _lookMat = new THREE.Matrix4();
const _up = new THREE.Vector3(0, 1, 0);
const _camPos = new THREE.Vector3();
const _camQuat = new THREE.Quaternion();
const _hipOffset = new THREE.Vector3(0.24, -0.22, -0.45);
const _aimPoint = new THREE.Vector3();

/**
 * Composite 7-part procedural cowboy six-shooter revolver with cylinder rotation,
 * hammer snap, spring recoil, muzzle flash, and 6-chamber reload.
 */
export class RevolverRig extends THREE.Group {
  private gunModel = new THREE.Group();
  private cylinderGroup = new THREE.Group();
  private hammerPivot = new THREE.Group();
  private muzzlePoint = new THREE.Object3D();
  private muzzleFlashLight: THREE.PointLight;
  private muzzleFlashMesh: THREE.Mesh<
    THREE.OctahedronGeometry,
    THREE.MeshBasicMaterial
  >;
  private cartridgeMeshes: THREE.Mesh[] = [];
  private disposables: Array<{dispose: () => void}> = [];

  ammo = MAX_CHAMBERS;
  reloading = false;
  private reloadTimer = 0;
  private recoilKick = 0;
  private recoilPitch = 0;
  private flashDuration = 0;
  private cylinderAngle = 0;
  private targetCylinderAngle = 0;
  private hammerAngle = 0;
  private initializedPose = false;

  constructor() {
    super();
    this.name = 'CowboyRevolver';
    this.xb = {pointerEvents: 'none'};

    const bluedSteel = new THREE.MeshStandardMaterial({
      color: 0x2c3440,
      roughness: 0.28,
      metalness: 0.9,
    });
    const brushedSteel = new THREE.MeshStandardMaterial({
      color: 0x9aa3ad,
      roughness: 0.25,
      metalness: 0.92,
    });
    const walnutGrip = new THREE.MeshStandardMaterial({
      color: 0x5c3018,
      roughness: 0.68,
      metalness: 0.05,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd9a441,
      roughness: 0.24,
      metalness: 0.9,
    });
    this.disposables.push(bluedSteel, brushedSteel, walnutGrip, brassMat);

    // 1. Frame body
    const frameGeo = new THREE.BoxGeometry(0.032, 0.052, 0.13);
    const frame = new THREE.Mesh(frameGeo, bluedSteel);
    frame.position.set(0, 0, -0.02);
    this.gunModel.add(frame);

    // 2. Walnut grip (angled backward)
    const gripGeo = new THREE.BoxGeometry(0.028, 0.105, 0.04);
    const grip = new THREE.Mesh(gripGeo, walnutGrip);
    grip.position.set(0, -0.064, 0.034);
    grip.rotation.x = 0.36;
    this.gunModel.add(grip);

    const buttCapGeo = new THREE.BoxGeometry(0.03, 0.014, 0.044);
    const buttCap = new THREE.Mesh(buttCapGeo, brassMat);
    buttCap.position.set(0, -0.112, 0.052);
    buttCap.rotation.x = 0.36;
    this.gunModel.add(buttCap);

    // 3. Trigger guard + trigger
    const guardGeo = new THREE.TorusGeometry(0.018, 0.0035, 8, 16);
    const guard = new THREE.Mesh(guardGeo, brassMat);
    guard.rotation.y = Math.PI / 2;
    guard.position.set(0, -0.034, -0.008);
    this.gunModel.add(guard);

    const triggerGeo = new THREE.BoxGeometry(0.005, 0.02, 0.007);
    const trigger = new THREE.Mesh(triggerGeo, brushedSteel);
    trigger.position.set(0, -0.028, -0.005);
    trigger.rotation.x = 0.25;
    this.gunModel.add(trigger);

    // 4. Revolving 6-chamber cylinder
    const cylGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.052, 12);
    const cyl = new THREE.Mesh(cylGeo, brushedSteel);
    cyl.rotation.x = Math.PI / 2;
    this.cylinderGroup.add(cyl);

    const shellGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.056, 8);
    for (let i = 0; i < MAX_CHAMBERS; i++) {
      const a = (i / MAX_CHAMBERS) * Math.PI * 2;
      const shell = new THREE.Mesh(shellGeo, brassMat);
      shell.rotation.x = Math.PI / 2;
      shell.position.set(Math.sin(a) * 0.014, Math.cos(a) * 0.014, 0.001);
      this.cylinderGroup.add(shell);
      this.cartridgeMeshes.push(shell);
    }
    this.cylinderGroup.position.set(0, 0.01, -0.025);
    this.gunModel.add(this.cylinderGroup);

    // 5. Octagonal long barrel + ejector rod + front blade sight
    const barrelGeo = new THREE.CylinderGeometry(0.011, 0.013, 0.18, 8);
    const barrel = new THREE.Mesh(barrelGeo, bluedSteel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.02, -0.155);
    this.gunModel.add(barrel);

    const ejectorGeo = new THREE.CylinderGeometry(0.005, 0.005, 0.135, 8);
    const ejector = new THREE.Mesh(ejectorGeo, brushedSteel);
    ejector.rotation.x = Math.PI / 2;
    ejector.position.set(0, 0.004, -0.132);
    this.gunModel.add(ejector);

    const sightGeo = new THREE.BoxGeometry(0.004, 0.014, 0.012);
    const sight = new THREE.Mesh(sightGeo, brassMat);
    sight.position.set(0, 0.034, -0.232);
    this.gunModel.add(sight);

    // 6. Articulated Hammer
    const hammerGeo = new THREE.BoxGeometry(0.008, 0.024, 0.016);
    const hammer = new THREE.Mesh(hammerGeo, brushedSteel);
    hammer.position.set(0, 0.014, 0.006);
    this.hammerPivot.position.set(0, 0.018, 0.032);
    this.hammerPivot.add(hammer);
    this.gunModel.add(this.hammerPivot);

    // 7. Muzzle tip & flash
    this.muzzlePoint.position.set(0, 0.02, -0.255);
    this.gunModel.add(this.muzzlePoint);

    const flashGeo = new THREE.OctahedronGeometry(0.045, 0);
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffd269,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.muzzleFlashMesh = new THREE.Mesh(flashGeo, flashMat);
    this.muzzleFlashMesh.position.copy(this.muzzlePoint.position);
    this.muzzleFlashMesh.visible = false;
    this.gunModel.add(this.muzzleFlashMesh);

    this.muzzleFlashLight = new THREE.PointLight(0xffb84d, 0, 4.5, 2);
    this.muzzleFlashLight.position.copy(this.muzzlePoint.position);
    this.gunModel.add(this.muzzleFlashLight);

    this.disposables.push(
      frameGeo,
      gripGeo,
      buttCapGeo,
      guardGeo,
      triggerGeo,
      cylGeo,
      shellGeo,
      barrelGeo,
      ejectorGeo,
      sightGeo,
      hammerGeo,
      flashGeo,
      flashMat
    );

    this.gunModel.traverse((o) => {
      o.xb = {pointerEvents: 'none'};
    });
    this.add(this.gunModel);
  }

  tryFire(): boolean {
    if (this.reloading) return false;
    if (this.ammo <= 0) {
      this.startReload();
      return false;
    }

    this.ammo -= 1;
    const spentIdx = MAX_CHAMBERS - 1 - this.ammo;
    if (this.cartridgeMeshes[spentIdx]) {
      this.cartridgeMeshes[spentIdx].visible = false;
    }

    this.targetCylinderAngle += (Math.PI * 2) / MAX_CHAMBERS;
    this.recoilKick = 0.055;
    this.recoilPitch = 0.34;
    this.hammerAngle = 0.65;
    this.flashDuration = 0.06;
    this.muzzleFlashMesh.visible = true;
    this.muzzleFlashMesh.rotation.z = Math.random() * Math.PI;
    this.muzzleFlashLight.intensity = 3.5;
    return true;
  }

  startReload(): boolean {
    if (this.reloading || this.ammo === MAX_CHAMBERS) return false;
    this.reloading = true;
    this.reloadTimer = RELOAD_DURATION_SECONDS;
    return true;
  }

  getMuzzleWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.updateMatrixWorld(true);
    return this.muzzlePoint.getWorldPosition(out);
  }

  /**
   * Aligns the cowboy revolver with the active controller ray (XR or simulator hands)
   * or smoothly aims from hip position toward the pointer/camera ray.
   */
  updatePose(
    dt: number,
    camera: THREE.Camera,
    activeController: THREE.Object3D | null,
    aimIntersectionPoint: THREE.Vector3 | null,
    isXrPresenting: boolean
  ) {
    if (isXrPresenting && activeController) {
      activeController.getWorldPosition(_targetPos);
      activeController.getWorldQuaternion(_targetQuat);
      if (!this.initializedPose) {
        this.position.copy(_targetPos);
        this.quaternion.copy(_targetQuat);
        this.initializedPose = true;
      } else {
        const lambda = 1 - Math.exp(-26 * dt);
        this.position.lerp(_targetPos, lambda);
        this.quaternion.slerp(_targetQuat, lambda);
      }
    } else {
      // Desktop simulator or gaze fallback: carry gun comfortably at right hip and aim at target ray
      camera.getWorldPosition(_camPos);
      camera.getWorldQuaternion(_camQuat);
      _targetPos.copy(_hipOffset).applyQuaternion(_camQuat).add(_camPos);

      if (aimIntersectionPoint) {
        _aimPoint.copy(aimIntersectionPoint);
      } else {
        _rayOrigin.copy(_camPos);
        _rayDir.set(0, 0, -1).applyQuaternion(_camQuat);
        _aimPoint.copy(_rayOrigin).addScaledVector(_rayDir, 8);
      }
      _lookMat.lookAt(_targetPos, _aimPoint, _up);
      _targetQuat.setFromRotationMatrix(_lookMat);

      if (!this.initializedPose) {
        this.position.copy(_targetPos);
        this.quaternion.copy(_targetQuat);
        this.initializedPose = true;
      } else {
        const lambda = 1 - Math.exp(-22 * dt);
        this.position.lerp(_targetPos, lambda);
        this.quaternion.slerp(_targetQuat, lambda);
      }
    }

    // Recoil & hammer spring damping
    const decay = Math.exp(-16 * dt);
    this.recoilKick *= decay;
    this.recoilPitch *= decay;
    this.hammerAngle *= Math.exp(-20 * dt);

    this.gunModel.position.set(0, 0, this.recoilKick);
    this.gunModel.rotation.x = this.recoilPitch;
    this.hammerPivot.rotation.x = -this.hammerAngle;

    // Cylinder rotation or reload spin
    if (this.reloading) {
      this.reloadTimer -= dt;
      this.cylinderGroup.rotation.z += dt * 20;
      this.gunModel.rotation.z = Math.sin(this.reloadTimer * 8) * 0.45;
      if (this.reloadTimer <= 0) {
        this.reloading = false;
        this.ammo = MAX_CHAMBERS;
        this.gunModel.rotation.z = 0;
        for (const shell of this.cartridgeMeshes) {
          shell.visible = true;
        }
      }
    } else {
      this.gunModel.rotation.z = THREE.MathUtils.damp(
        this.gunModel.rotation.z,
        0,
        14,
        dt
      );
      this.cylinderAngle = THREE.MathUtils.damp(
        this.cylinderAngle,
        this.targetCylinderAngle,
        24,
        dt
      );
      this.cylinderGroup.rotation.z = this.cylinderAngle;
    }

    if (this.flashDuration > 0) {
      this.flashDuration -= dt;
      if (this.flashDuration <= 0) {
        this.muzzleFlashMesh.visible = false;
        this.muzzleFlashLight.intensity = 0;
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
