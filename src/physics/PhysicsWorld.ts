import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';

export interface DynamicBodyRecord {
  id: number;
  body: RAPIER.RigidBody;
  mesh: THREE.Mesh;
  halfExtents: [number, number, number];
  createdAt: number;
  mass: number;
  pierceLeft: number;
  armorBreak: boolean;
  hitCooldowns: Map<string, number>;
}

/**
 * Rapier3D WASM Physics Engine Wrapper.
 * Replaces legacy hand-written segment collisions with unified 3D trimesh/box colliders,
 * KinematicCharacterController (automatic stair stepping & slope climbing),
 * dynamic rigid bodies (for Mechanics textbook skill), and real-time F3 wireframe debug.
 */
export class PhysicsWorld {
  world!: RAPIER.World;
  private controller!: RAPIER.KinematicCharacterController;
  private playerBody!: RAPIER.RigidBody;
  private playerCollider!: RAPIER.Collider;

  readonly dynamicBodies: DynamicBodyRecord[] = [];
  private nextBodyId = 1;
  private debugLines: THREE.LineSegments | null = null;
  private debugEnabled = false;

  readonly playerRadius = 0.36;
  readonly playerHalfHeight = 0.52; // total capsule height = 2 * (0.52 + 0.36) = 1.76m
  readonly playerEyeOffset = 0.68;  // eye height above center => ~1.56m above ground

  async init(scene: THREE.Scene): Promise<void> {
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: -21.0, z: 0 });

    // Kinematic character controller tuned for campus stairs (0.14–0.22m risers) and ramps
    this.controller = this.world.createCharacterController(0.03);
    this.controller.enableAutostep(0.42, 0.22, true);
    this.controller.enableSnapToGround(0.35);
    this.controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    this.controller.setMinSlopeSlideAngle((58 * Math.PI) / 180);
    this.controller.setApplyImpulsesToDynamicBodies(true);

    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 20, 0);
    this.playerBody = this.world.createRigidBody(bodyDesc);
    const colDesc = RAPIER.ColliderDesc.capsule(this.playerHalfHeight, this.playerRadius);
    this.playerCollider = this.world.createCollider(colDesc, this.playerBody);

    // Optional F3 physics wireframe overlay directly sourced from Rapier debugRender()
    const geo = new THREE.BufferGeometry();
    const mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      depthTest: true,
      depthWrite: false,
      transparent: true,
      opacity: 0.9,
    });
    this.debugLines = new THREE.LineSegments(geo, mat);
    this.debugLines.visible = false;
    this.debugLines.frustumCulled = false;
    this.debugLines.renderOrder = 999;
    scene.add(this.debugLines);
  }

  addTrimeshCollider(vertices: Float32Array, indices: Uint32Array): RAPIER.Collider | null {
    if (vertices.length < 9 || indices.length < 3) return null;
    try {
      const desc = RAPIER.ColliderDesc.trimesh(vertices, indices);
      return this.world.createCollider(desc);
    } catch {
      return null;
    }
  }

  addBoxCollider(
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number,
    rotY = 0,
  ): RAPIER.Collider | null {
    if (hx <= 0.005 || hy <= 0.005 || hz <= 0.005) return null;
    const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(cx, cy, cz);
    if (Math.abs(rotY) > 1e-5) {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
      desc.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
    }
    return this.world.createCollider(desc);
  }

  /**
   * Creates a solid static wall segment from 2D points (ax,az)->(bx,bz) spanning y0..y1.
   */
  addWallSegment(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    y0: number,
    y1: number,
    thickness: number,
  ): RAPIER.Collider | null {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    const h = y1 - y0;
    if (len < 0.04 || h < 0.04) return null;
    const cx = (ax + bx) * 0.5;
    const cz = (az + bz) * 0.5;
    const cy = (y0 + y1) * 0.5;
    const rotY = -Math.atan2(dz, dx);
    return this.addBoxCollider(cx, cy, cz, len * 0.5, h * 0.5, thickness * 0.5, rotY);
  }

  /**
   * Spawns a throwable / climbable dynamic rigid body (Mechanics skill sandbox).
   */
  spawnDynamicBox(
    pos: THREE.Vector3,
    halfExtents: [number, number, number],
    velocity: THREE.Vector3,
    mesh: THREE.Mesh,
    opts?: { mass?: number; density?: number; pierceLeft?: number; armorBreak?: boolean },
  ): DynamicBodyRecord {
    const rbDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y, pos.z)
      .setLinvel(velocity.x, velocity.y, velocity.z)
      .setAngularDamping(0.6)
      .setLinearDamping(0.22);
    const body = this.world.createRigidBody(rbDesc);
    const colDesc = RAPIER.ColliderDesc.cuboid(halfExtents[0], halfExtents[1], halfExtents[2])
      .setRestitution(0.22)
      .setFriction(0.75)
      .setDensity(opts?.density ?? 1.4);
    this.world.createCollider(colDesc, body);

    const rec: DynamicBodyRecord = {
      id: this.nextBodyId++,
      body,
      mesh,
      halfExtents,
      createdAt: performance.now(),
      mass: opts?.mass ?? 1.0,
      pierceLeft: opts?.pierceLeft ?? 0,
      armorBreak: opts?.armorBreak ?? false,
      hitCooldowns: new Map(),
    };
    this.dynamicBodies.push(rec);
    return rec;
  }

  clearDynamicBodies(scene: THREE.Scene): void {
    for (const rec of this.dynamicBodies) {
      this.world.removeRigidBody(rec.body);
      scene.remove(rec.mesh);
      rec.mesh.geometry.dispose();
    }
    this.dynamicBodies.length = 0;
  }

  setPlayerFootPosition(x: number, footY: number, z: number): void {
    const cy = footY + this.playerHalfHeight + this.playerRadius;
    this.playerBody.setNextKinematicTranslation({ x, y: cy, z });
    this.playerBody.setTranslation({ x, y: cy, z }, true);
  }

  getPlayerCenter(): THREE.Vector3 {
    const t = this.playerBody.translation();
    return new THREE.Vector3(t.x, t.y, t.z);
  }

  getPlayerFootY(): number {
    return this.playerBody.translation().y - (this.playerHalfHeight + this.playerRadius);
  }

  movePlayer(desiredDelta: THREE.Vector3): {
    moved: THREE.Vector3;
    grounded: boolean;
  } {
    this.controller.computeColliderMovement(
      this.playerCollider,
      { x: desiredDelta.x, y: desiredDelta.y, z: desiredDelta.z },
    );
    const corr = this.controller.computedMovement();
    const cur = this.playerBody.translation();
    this.playerBody.setNextKinematicTranslation({
      x: cur.x + corr.x,
      y: cur.y + corr.y,
      z: cur.z + corr.z,
    });
    return {
      moved: new THREE.Vector3(corr.x, corr.y, corr.z),
      grounded: this.controller.computedGrounded(),
    };
  }

  step(dt: number): void {
    this.world.timestep = Math.min(dt, 1 / 30);
    this.world.step();

    for (const rec of this.dynamicBodies) {
      const t = rec.body.translation();
      const r = rec.body.rotation();
      rec.mesh.position.set(t.x, t.y, t.z);
      rec.mesh.quaternion.set(r.x, r.y, r.z, r.w);
    }

    if (this.debugEnabled && this.debugLines) {
      const buffers = this.world.debugRender();
      this.debugLines.geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(buffers.vertices, 3),
      );
      this.debugLines.geometry.setAttribute(
        'color',
        new THREE.BufferAttribute(buffers.colors, 4),
      );
      this.debugLines.geometry.computeBoundingSphere();
    }
  }

  setDebugVisible(visible: boolean): void {
    this.debugEnabled = visible;
    if (this.debugLines) {
      this.debugLines.visible = visible;
    }
  }

  isDebugVisible(): boolean {
    return this.debugEnabled;
  }

  dispose(): void {
    this.world?.free();
  }
}
