import * as THREE from 'three';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';
import { SUBJECTS, calcElectromagnetismEvolution } from '@/gameplay/GameData';
import { ToonMaterials } from '@/render/ToonMaterials';

export type VehicleMode = 'none' | 'bike' | 'ebike';

/**
 * First-Person Player Controller backed by Rapier3D KinematicCharacterController.
 * Features:
 *  - Walking, Sprinting (Shift), Jumping (Space), automatic stair stepping & slope climbing
 *  - Rideable Campus Bicycle (13.5 m/s, 1 right-hand textbook) & E-Bike (18.5 m/s, 2 hands on bars) [B]
 *  - Electromagnetism low-gravity inertia glide
 *  - Dorm Wake-Up Camera Animation & Worship Hit Screen Shake + Knockback
 *  - Full Mobile Touch Controls API (virtual joystick + drag look + jump)
 *  - Pointer Lock mouse look + click-drag fallback
 */
export class PlayerController {
  readonly camera: THREE.PerspectiveCamera;
  private readonly physics: PhysicsWorld;
  private readonly domElement: HTMLElement;

  yaw = 0;
  pitch = 0;
  vy = 0;
  grounded = false;
  flyMode = false;
  pointerLocked = false;
  controlsEnabled = false;
  sensitivity = 1.0;

  activeBookIndex = 2; // Default Mechanics
  vehicle: VehicleMode = 'none';
  emLevitate = false;
  emGpa = 1.5;
  speedMultiplier = 1.0;

  private readonly keys = new Set<string>();
  private dragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;

  // Virtual mobile joystick (-1..+1)
  private virtualMoveX = 0;
  private virtualMoveY = 0;
  private virtualJumpQueued = false;

  // Smooth inertia velocity (for EM levitation & knockback impulses)
  private readonly horizVel = new THREE.Vector3();
  private readonly knockVel = new THREE.Vector3();
  private shakeTimer = 0;
  private shakeIntensity = 0;
  private wakeUpTimer = 0;
  private isMovingFlag = false;
  private lastMoveSpeed = 0;

  // First-person held open textbook + rideable handlebars
  private readonly handGroup = new THREE.Group();
  private readonly handlebarGroup = new THREE.Group();
  private bookCoverMesh: THREE.Mesh | null = null;
  private handlebarStem: THREE.Mesh | null = null;
  private bookMaterials: ToonMaterials;

  onToggleWireDebug?: () => void;
  onTogglePostProcess?: () => void;
  onPrimaryAction?: () => void;
  onSecondaryAction?: () => void;
  onClearRigidBodies?: () => void;
  onInteract?: () => void;
  onWorship?: () => void;
  onToggleVehicle?: () => void;
  onSpawnSquadAmbush?: () => void;
  onToggleMap?: () => void;
  onToggleTranscript?: () => void;
  onToggleSettings?: () => void;

  constructor(
    camera: THREE.PerspectiveCamera,
    physics: PhysicsWorld,
    materials: ToonMaterials,
    domElement: HTMLElement,
  ) {
    this.camera = camera;
    this.physics = physics;
    this.bookMaterials = materials;
    this.domElement = domElement;

    this.buildHandBookVisual();
    this.buildHandlebarVisual();
    this.bindEvents();
  }

  private buildHandBookVisual(): void {
    this.handGroup.position.set(0.38, -0.34, -0.58);
    this.handGroup.rotation.set(-0.28, -0.25, 0.08);

    const coverGeo = new THREE.BoxGeometry(0.32, 0.024, 0.22);
    const coverMat = this.bookMaterials.getToon(SUBJECTS[this.activeBookIndex].color);
    this.bookCoverMesh = new THREE.Mesh(coverGeo, coverMat);
    this.bookMaterials.addOutline(this.bookCoverMesh, 25);
    this.handGroup.add(this.bookCoverMesh);

    const pagesGeo = new THREE.BoxGeometry(0.29, 0.032, 0.20);
    const pages = new THREE.Mesh(pagesGeo, this.bookMaterials.getToon(0xfbf7ed));
    pages.position.y = 0.022;
    this.bookMaterials.addOutline(pages, 25, this.bookMaterials.inkSoftColor);
    this.handGroup.add(pages);

    const spineLine = new THREE.Mesh(
      new THREE.BoxGeometry(0.012, 0.036, 0.202),
      this.bookMaterials.getToon(0xd7ccb8),
    );
    spineLine.position.y = 0.024;
    this.handGroup.add(spineLine);

    this.camera.add(this.handGroup);
  }

  private buildHandlebarVisual(): void {
    // Positioned cleanly inside FOV 64° lower viewport (at z=-0.48, visible y spans -0.30..+0.30!)
    this.handlebarGroup.position.set(0, -0.23, -0.48);
    const bar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.58, 12),
      this.bookMaterials.getToon(0x2e3542),
    );
    bar.rotation.z = Math.PI * 0.5;
    this.bookMaterials.addOutline(bar, 25);
    this.handlebarGroup.add(bar);

    for (const sx of [-0.26, 0.26]) {
      const grip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028, 0.028, 0.14, 12),
        this.bookMaterials.getToon(0x1f252e),
      );
      grip.rotation.z = Math.PI * 0.5;
      grip.position.x = sx;
      this.handlebarGroup.add(grip);

      const lever = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 0.014, 0.03),
        this.bookMaterials.getToon(0xdce2ea),
      );
      lever.position.set(sx * 0.72, -0.02, -0.045);
      this.handlebarGroup.add(lever);
    }

    this.handlebarStem = new THREE.Mesh(
      new THREE.BoxGeometry(0.13, 0.065, 0.085),
      this.bookMaterials.getToon(0x3a7bd5),
    );
    this.handlebarStem.position.set(0, 0.022, -0.015);
    this.bookMaterials.addOutline(this.handlebarStem, 25);
    this.handlebarGroup.add(this.handlebarStem);

    const screen = new THREE.Mesh(
      new THREE.BoxGeometry(0.09, 0.035, 0.01),
      this.bookMaterials.getToon(0x7ef5ff, { emissive: 0x38bdf8, emissiveIntensity: 0.55 }),
    );
    screen.position.set(0, 0.03, 0.03);
    this.handlebarGroup.add(screen);

    this.handlebarGroup.visible = false;
    this.camera.add(this.handlebarGroup);
  }

  setVehicle(mode: VehicleMode): void {
    this.vehicle = mode;
    this.handlebarGroup.visible = mode !== 'none';
    if (this.handlebarStem) {
      this.handlebarStem.material = this.bookMaterials.getToon(
        mode === 'ebike' ? 0x3ec98c : 0x3a7bd5,
      );
    }
    // Per 《膜游戏想法》: E-bike uses both hands so book is stowed; Bicycle allows 1 right-hand book!
    this.handGroup.visible = this.controlsEnabled && mode !== 'ebike';
  }

  setFirstPersonVisible(visible: boolean): void {
    this.handGroup.visible = visible && this.vehicle !== 'ebike';
    this.handlebarGroup.visible = visible && this.vehicle !== 'none';
  }

  selectBook(index: number): void {
    if (index < 0 || index >= SUBJECTS.length) return;
    this.activeBookIndex = index;
    if (this.bookCoverMesh) {
      this.bookCoverMesh.material = this.bookMaterials.getToon(SUBJECTS[index].color);
    }
  }

  getActiveBookId(): string {
    return SUBJECTS[this.activeBookIndex]?.id ?? 'mechanics';
  }

  isMoving(): boolean {
    return this.isMovingFlag;
  }

  getCurrentSpeed(): number {
    return this.lastMoveSpeed;
  }

  playWakeUpAnimation(): void {
    this.wakeUpTimer = 1.35;
  }

  applyHitImpulse(dir: THREE.Vector3, shake = 0.45): void {
    this.knockVel.copy(dir).multiplyScalar(11.5);
    this.vy = Math.max(this.vy, 4.2);
    this.shakeTimer = shake;
    this.shakeIntensity = 0.08;
  }

  setVirtualMove(x: number, y: number): void {
    this.virtualMoveX = THREE.MathUtils.clamp(x, -1, 1);
    this.virtualMoveY = THREE.MathUtils.clamp(y, -1, 1);
  }

  addLookDelta(dx: number, dy: number): void {
    this.yaw -= dx * 0.0045 * this.sensitivity;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch - dy * 0.0045 * this.sensitivity,
      -1.46,
      1.46,
    );
  }

  triggerJump(): void {
    this.virtualJumpQueued = true;
  }

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

    if (e.code === 'KeyM' && this.controlsEnabled) {
      this.onToggleMap?.();
      return;
    }
    if (e.code === 'Tab' && this.controlsEnabled) {
      e.preventDefault();
      this.onToggleTranscript?.();
      return;
    }
    if (e.code === 'Escape' && this.controlsEnabled && !this.pointerLocked) {
      this.onToggleSettings?.();
      return;
    }

    if (!this.controlsEnabled) return;
    // Ignore OS / screenshot hotkey chords (Win+Shift+S, Ctrl+Alt+A, Alt+Tab, etc.) so keys never stick!
    if (e.metaKey || e.altKey) {
      this.clearInputState();
      return;
    }
    this.keys.add(e.code);

    if (e.code === 'KeyF') {
      this.flyMode = !this.flyMode;
      this.vy = 0;
    } else if (e.code === 'F3') {
      e.preventDefault();
      this.onToggleWireDebug?.();
    } else if (e.code === 'F4') {
      e.preventDefault();
      this.onTogglePostProcess?.();
    } else if (e.code === 'KeyG') {
      this.onPrimaryAction?.();
    } else if (e.code === 'KeyR') {
      this.onSecondaryAction?.();
    } else if (e.code === 'KeyX') {
      this.onClearRigidBodies?.();
    } else if (e.code === 'KeyE') {
      this.onInteract?.();
    } else if (e.code === 'KeyQ') {
      this.onWorship?.();
    } else if (e.code === 'KeyB') {
      this.onToggleVehicle?.();
    } else if (e.code === 'KeyT') {
      this.onSpawnSquadAmbush?.();
    } else if (e.code.startsWith('Digit')) {
      const idx = Number(e.code.slice(5)) - 1;
      if (idx >= 0 && idx < SUBJECTS.length) this.selectBook(idx);
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private readonly onMouseDown = (e: MouseEvent) => {
    if (!this.controlsEnabled || e.target !== this.domElement) return;
    if (e.button === 0) {
      if (this.pointerLocked) {
        this.onPrimaryAction?.();
      } else {
        this.dragging = true;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
      }
    } else if (e.button === 2 && this.pointerLocked) {
      this.onSecondaryAction?.();
    }
  };

  private readonly onMouseUp = () => {
    this.dragging = false;
  };

  private readonly onMouseMove = (e: MouseEvent) => {
    if (!this.controlsEnabled) return;
    if (this.pointerLocked) {
      this.yaw -= e.movementX * 0.0022 * this.sensitivity;
      this.pitch = THREE.MathUtils.clamp(
        this.pitch - e.movementY * 0.0022 * this.sensitivity,
        -1.46,
        1.46,
      );
    } else if (this.dragging) {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.yaw -= dx * 0.004 * this.sensitivity;
      this.pitch = THREE.MathUtils.clamp(
        this.pitch - dy * 0.004 * this.sensitivity,
        -1.46,
        1.46,
      );
    }
  };

  private readonly onContextMenu = (e: MouseEvent) => {
    if (this.pointerLocked) e.preventDefault();
  };

  private readonly onPointerLockChange = () => {
    const nextLocked = document.pointerLockElement === this.domElement;
    if (this.pointerLocked && !nextLocked) {
      // Clear held movement keys when pointer lock releases (e.g. screenshot tool or Esc)
      this.clearInputState();
    }
    this.pointerLocked = nextLocked;
  };

  private readonly onWindowBlur = () => {
    this.clearInputState();
  };

  private readonly onVisibilityChange = () => {
    if (document.hidden) this.clearInputState();
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  requestPointerLock(): void {
    if (document.pointerLockElement !== this.domElement) {
      this.domElement.requestPointerLock?.();
    }
  }

  exitPointerLock(): void {
    if (document.pointerLockElement === this.domElement) {
      document.exitPointerLock?.();
    }
  }

  clearInputState(): void {
    this.keys.clear();
    this.dragging = false;
    this.virtualMoveX = 0;
    this.virtualMoveY = 0;
    this.virtualJumpQueued = false;
  }

  teleport(x: number, footY: number, z: number, yaw = 0, pitch = -0.05): void {
    this.physics.setPlayerFootPosition(x, footY, z);
    this.yaw = yaw;
    this.pitch = pitch;
    this.vy = 0;
    this.horizVel.set(0, 0, 0);
    this.knockVel.set(0, 0, 0);
    this.syncCamera();
  }

  getForwardDir(): THREE.Vector3 {
    const dir = new THREE.Vector3(0, 0, -1);
    const euler = new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ');
    return dir.applyEuler(euler).normalize();
  }

  update(dt: number, elapsed: number): void {
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    if (this.wakeUpTimer > 0) this.wakeUpTimer = Math.max(0, this.wakeUpTimer - dt);

    if (!this.controlsEnabled) {
      this.isMovingFlag = false;
      this.lastMoveSpeed = 0;
      return;
    }

    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const move = new THREE.Vector3();

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) move.add(forward);
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) move.sub(forward);
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) move.add(right);
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) move.sub(right);

    if (Math.abs(this.virtualMoveY) > 0.05) move.addScaledVector(forward, this.virtualMoveY);
    if (Math.abs(this.virtualMoveX) > 0.05) move.addScaledVector(right, this.virtualMoveX);

    if (move.lengthSq() > 1) move.normalize();
    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    if (this.flyMode) {
      const flySpeed = sprint ? 62 : 28;
      const delta = move.multiplyScalar(flySpeed * dt);
      if (this.keys.has('Space') || this.virtualJumpQueued) delta.y += flySpeed * dt;
      // Only descend on standalone C or Ctrl (never when Shift is held during screenshot chords!)
      if ((this.keys.has('KeyC') || (this.keys.has('ControlLeft') && !sprint)) && !this.keys.has('MetaLeft')) {
        delta.y -= flySpeed * dt;
      }
      const cur = this.physics.getPlayerCenter();
      // Clamp fly altitude cleanly above ground (-0.2m minimum) so flying NEVER plunges under terrain!
      const nextFootY = Math.max(-0.2, this.physics.getPlayerFootY() + delta.y);
      this.physics.setPlayerFootPosition(
        cur.x + delta.x,
        nextFootY,
        cur.z + delta.z,
      );
      this.grounded = false;
      this.isMovingFlag = delta.lengthSq() > 1e-6;
      this.lastMoveSpeed = flySpeed;
    } else {
      const emEvo = this.emLevitate ? calcElectromagnetismEvolution(this.emGpa) : null;
      let baseSpeed = sprint ? 9.8 : 5.8;
      if (this.vehicle === 'bike') baseSpeed = sprint ? 15.5 : 12.2;
      else if (this.vehicle === 'ebike') baseSpeed = sprint ? 21.0 : 16.8;
      else if (emEvo) baseSpeed = sprint ? emEvo.sprintSpeed : emEvo.walkSpeed;

      baseSpeed *= this.speedMultiplier;

      if (this.emLevitate && emEvo) {
        // Smooth inertial glide evolving with Electromagnetism GPA!
        const targetVx = move.x * baseSpeed;
        const targetVz = move.z * baseSpeed;
        this.horizVel.x = THREE.MathUtils.lerp(this.horizVel.x, targetVx, Math.min(1, dt * emEvo.responsiveness));
        this.horizVel.z = THREE.MathUtils.lerp(this.horizVel.z, targetVz, Math.min(1, dt * emEvo.responsiveness));
        const wantsUp = this.keys.has('Space') || this.virtualJumpQueued;
        const wantsDown = this.keys.has('ControlLeft') || this.keys.has('KeyC');
        const targetVy = wantsUp ? 4.8 : wantsDown ? -4.2 : Math.sin(elapsed * 2.4) * 0.45;
        this.vy = THREE.MathUtils.lerp(this.vy, targetVy, Math.min(1, dt * 4.5));
      } else {
        this.horizVel.set(move.x * baseSpeed, 0, move.z * baseSpeed);
        const jumpPressed = this.keys.has('Space') || this.virtualJumpQueued;
        if (this.grounded && jumpPressed) {
          this.vy = this.vehicle !== 'none' ? 5.6 : 7.6;
          this.grounded = false;
        }
        this.vy = Math.max(-28, this.vy - 21.0 * dt);
      }
      this.virtualJumpQueued = false;

      // Combine movement + decaying worship knockback
      const vx = this.horizVel.x + this.knockVel.x;
      const vz = this.horizVel.z + this.knockVel.z;
      this.knockVel.multiplyScalar(Math.max(0, 1 - 6.5 * dt));

      const desired = new THREE.Vector3(vx * dt, this.vy * dt, vz * dt);
      const res = this.physics.movePlayer(desired);
      this.grounded = res.grounded;
      if (this.grounded && this.vy < 0 && !this.emLevitate) {
        this.vy = -0.35;
      }
      this.lastMoveSpeed = Math.hypot(vx, vz);
      this.isMovingFlag = this.lastMoveSpeed > 0.35;
    }

    // Subtle hand-held textbook / handlebar bob while moving
    const bobRate = this.vehicle !== 'none' ? 14 : 9.5;
    this.handGroup.position.y =
      -0.34 +
      (this.isMovingFlag && !this.flyMode
        ? Math.sin(elapsed * bobRate) * 0.014
        : Math.sin(elapsed * 2.0) * 0.004);
    this.handlebarGroup.position.y =
      -0.23 + (this.isMovingFlag ? Math.sin(elapsed * 16) * 0.007 : 0);
    this.handlebarGroup.rotation.z =
      (this.keys.has('KeyA') ? 0.06 : 0) - (this.keys.has('KeyD') ? 0.06 : 0);

    this.syncCamera();
  }

  syncCamera(): void {
    const c = this.physics.getPlayerCenter();
    let shakeX = 0;
    let shakeY = 0;
    let shakeRoll = 0;
    if (this.shakeTimer > 0) {
      const k = this.shakeTimer * 2.2;
      shakeX = (Math.random() - 0.5) * this.shakeIntensity * k;
      shakeY = (Math.random() - 0.5) * this.shakeIntensity * k;
      shakeRoll = (Math.random() - 0.5) * 0.09 * k;
    }

    // Smooth wake-up animation from dorm bed (pitch rises & roll levels out over 1.35s)
    let wakePitch = 0;
    let wakeRoll = 0;
    let wakeEyeDrop = 0;
    if (this.wakeUpTimer > 0) {
      const t = this.wakeUpTimer / 1.35;
      const ease = t * t;
      wakePitch = 0.65 * ease;
      wakeRoll = 0.35 * ease;
      wakeEyeDrop = -0.55 * ease;
    }

    this.camera.position.set(
      c.x + shakeX,
      c.y + this.physics.playerEyeOffset + wakeEyeDrop + shakeY,
      c.z,
    );
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = THREE.MathUtils.clamp(this.pitch + wakePitch, -1.48, 1.48);
    this.camera.rotation.z = shakeRoll + wakeRoll;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
  }
}
