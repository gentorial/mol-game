import * as THREE from 'three';
import type { BuildingInstance } from '@/types/world';
import type { TerrainSystem } from '@/world/TerrainSystem';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';
import { ToonMaterials } from '@/render/ToonMaterials';
import { DEPTS, gpaIndex } from '@/gameplay/GameData';

export type MembraneState = 'patrol' | 'chase' | 'windup' | 'jump_smash' | 'tumble' | 'glide' | 'defeated';

export interface MembraneActor {
  id: string;
  name: string;
  deptId: string;
  gpa: number;
  group: THREE.Group;
  bodyPivot: THREE.Group;
  edgeMat: THREE.LineBasicMaterial;
  baseColorHex: number;
  home: THREE.Vector3;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  phase: number;
  baseScale: number;
  sizeRatio: number;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  isBoss: boolean;
  isFloatingBoss: boolean;
  bossKind?: 'shaoyuan' | 'dept' | 'track';
  speedMult: number;
  jumpMult: number;
  defeated: boolean;
  state: MembraneState;
  stateTimer: number;
  attackCooldown: number;
  worshipHitDelivered: boolean;
  // Status effects from textbook skills
  heatLevel: number; // -1 (frozen blue) .. 0 .. +1 (heated red float)
  infectedTimer: number;
  infectionSpreadTimer: number;
  linearFrozenTimer: number;
  stuckCheckTimer: number;
  lastStuckPos: THREE.Vector3;
  provokedTimer: number;
  nameplate: THREE.Sprite | null;
}

export interface WorshipHitEvent {
  membrane: MembraneActor;
  knockDir: THREE.Vector3;
}

/**
 * 3D Edge-Only Membrane Entities, 6 Iconic Persistent Bosses & Full Worship Combat AI.
 *
 * Strictly faithful to 《膜游戏想法》:
 *  - Real 3D edge-only silhouette (invisible depth occluder + crisp colored 3D edges, NOT billboards)
 *  - Nonlinear size scaling with GPA; color-coded by department (橙色少院苕皮膜, pink数院, blue物院, etc.)
 *  - ONLY worship jump-smash reduces player GPA; missed smashes cause rubbery tumble bounces
 *  - Defeated membranes NEVER vanish: they retreat and enter a non-colliding permanent respectful bow pose!
 *  - 6 Persistent 100% Bosses: 少院4.3 (二教上空), 数/生/化/信 4.3, and 东区操场 3.3 2× speed/jump boss!
 */
export class MembranePrototype {
  readonly group = new THREE.Group();
  readonly actors: MembraneActor[] = [];
  private readonly materials: ToonMaterials;
  private readonly physics: PhysicsWorld;
  private readonly terrain: TerrainSystem;
  private readonly scene: THREE.Scene;
  private buildings: BuildingInstance[] = [];

  onPlayerWorshipped?: (ev: WorshipHitEvent) => void;
  onMembraneDefeated?: (actor: MembraneActor) => void;

  constructor(
    scene: THREE.Scene,
    terrain: TerrainSystem,
    materials: ToonMaterials,
    physics: PhysicsWorld,
  ) {
    this.scene = scene;
    this.terrain = terrain;
    this.materials = materials;
    this.physics = physics;
    this.group.name = 'membranes-and-sandbox';
    scene.add(this.group);
  }

  private clearActors(): void {
    for (const a of this.actors) {
      this.group.remove(a.group);
      a.edgeMat.dispose();
    }
    this.actors.length = 0;
  }

  spawnCampusDemoMembranes(
    buildings: BuildingInstance[],
    defeatedBossIds: string[] = [],
    difficultyScale = 1.0,
  ): void {
    this.buildings = buildings;
    this.clearActors();
    const defeatedSet = new Set(defeatedBossIds);
    const findB = (id: string) => buildings.find((b) => b.id === id);

    // ─── 1. Six Iconic 100% Persistent Boss Membranes (per 《膜游戏想法》 Section 7) ───
    const t2 = findB('teach2');
    if (t2) {
      this.createMembrane({
        id: 'boss_shaoyuan',
        name: '少院巨佬膜 · 全科4.3',
        deptId: 'shaopin',
        gpa: 4.3,
        x: t2.center.x,
        y: t2.baseY + t2.height + 11.5,
        z: t2.center.z,
        color: 0xe8962e,
        scale: 3.1,
        hp: 360,
        isBoss: true,
        isFloatingBoss: true,
        bossKind: 'shaoyuan',
        defeated: defeatedSet.has('boss_shaoyuan'),
      });
    }

    const deptBossDefs: Array<{
      id: string;
      name: string;
      deptId: string;
      bldgId: string;
      offX: number;
      offZ: number;
    }> = [
      { id: 'boss_math', name: '数院巨佬膜 · 4.3', deptId: 'math', bldgId: 'teach5', offX: 16, offZ: 34 },
      { id: 'boss_bio', name: '生院巨佬膜 · 4.3', deptId: 'bio', bldgId: 'west_life_science', offX: -12, offZ: 28 },
      { id: 'boss_chem', name: '化院巨佬膜 · 4.3', deptId: 'chem', bldgId: 'mid_applied_chemistry', offX: 14, offZ: 24 },
      { id: 'boss_info', name: '信院巨佬膜 · 4.3', deptId: 'info', bldgId: 'west_dian1', offX: 16, offZ: 24 },
    ];
    for (const bd of deptBossDefs) {
      const b = findB(bd.bldgId);
      if (!b) continue;
      const wx = b.center.x + bd.offX;
      const wz = b.center.z + bd.offZ;
      const dept = DEPTS[bd.deptId];
      this.createMembrane({
        id: bd.id,
        name: bd.name,
        deptId: bd.deptId,
        gpa: 4.3,
        x: wx,
        y: this.terrain.heightAt(wx, wz),
        z: wz,
        color: dept?.hex ?? 0xc86b98,
        scale: 2.35,
        hp: 260,
        isBoss: true,
        isFloatingBoss: false,
        bossKind: 'dept',
        defeated: defeatedSet.has(bd.id),
      });
    }

    // East Campus Track Speed Boss: 3.3 GPA, 2× speed & jump, high HP!
    const t1 = findB('teach1');
    const trackX = t1 ? t1.center.x + 118 : 1045;
    const trackZ = t1 ? t1.center.z + 18 : 265;
    this.createMembrane({
      id: 'boss_track',
      name: '东区操场疾风膜 · 3.3',
      deptId: 'physics',
      gpa: 3.3,
      x: trackX,
      y: this.terrain.heightAt(trackX, trackZ),
      z: trackZ,
      color: 0xe6495c,
      scale: 1.75,
      hp: 310,
      speedMult: 2.0,
      jumpMult: 2.0,
      isBoss: true,
      isFloatingBoss: false,
      bossKind: 'track',
      defeated: defeatedSet.has('boss_track'),
    });

    // ─── 2. Randomized Campus Membranes across West, Mid & East Corridors ───
    const campusAnchors: Array<{
      bldgId: string;
      deptId: string;
      baseGpa: number;
      offX: number;
      offZ: number;
    }> = [
      // West Campus (Teach 3, West Library, Student Center, Yexi Lake)
      { bldgId: 'teach3a', deptId: 'physics', baseGpa: 2.3, offX: 12, offZ: 34 },
      { bldgId: 'teach3a', deptId: 'math', baseGpa: 1.7, offX: -14, offZ: 30 },
      { bldgId: 'teach3a', deptId: 'info', baseGpa: 2.0, offX: 28, offZ: 18 },
      { bldgId: 'west_library', deptId: 'shaopin', baseGpa: 3.3, offX: 10, offZ: 28 },
      { bldgId: 'west_student_center', deptId: 'chem', baseGpa: 2.0, offX: 34, offZ: 8 },
      { bldgId: 'west_li1', deptId: 'physics', baseGpa: 2.7, offX: -8, offZ: 24 },
      // Mid Campus (Dorm 6, Gym, Art Center, Taoliyuan)
      { bldgId: 'mid_dorm6', deptId: 'info', baseGpa: 1.5, offX: 6, offZ: 22 },
      { bldgId: 'mid_dorm6', deptId: 'chem', baseGpa: 1.7, offX: -14, offZ: 24 },
      { bldgId: 'gym', deptId: 'physics', baseGpa: 2.3, offX: -24, offZ: 28 },
      { bldgId: 'art', deptId: 'math', baseGpa: 2.7, offX: 12, offZ: 22 },
      { bldgId: 'mid_student_activity', deptId: 'bio', baseGpa: 2.0, offX: -16, offZ: 24 },
      // East Campus (Teach 1, Teach 2, Teach 5, East Library, Guo Moruo Plaza)
      { bldgId: 'teach5', deptId: 'math', baseGpa: 3.0, offX: -18, offZ: 34 },
      { bldgId: 'teach5', deptId: 'bio', baseGpa: 2.3, offX: 32, offZ: 30 },
      { bldgId: 'teach2', deptId: 'shaopin', baseGpa: 3.7, offX: 18, offZ: 30 },
      { bldgId: 'teach2', deptId: 'physics', baseGpa: 2.7, offX: -20, offZ: 28 },
      { bldgId: 'teach1', deptId: 'math', baseGpa: 3.3, offX: 8, offZ: 42 },
      { bldgId: 'teach1', deptId: 'info', baseGpa: 2.3, offX: -18, offZ: 38 },
      { bldgId: 'east_library', deptId: 'chem', baseGpa: 3.0, offX: 14, offZ: 26 },
    ];

    campusAnchors.forEach((a, idx) => {
      const b = findB(a.bldgId);
      if (!b) return;
      const jitterX = (Math.random() - 0.5) * 8;
      const jitterZ = (Math.random() - 0.5) * 8;
      const wx = b.center.x + a.offX + jitterX;
      const wz = b.center.z + a.offZ + jitterZ;
      const wy = this.terrain.heightAt(wx, wz);
      const dept = DEPTS[a.deptId] ?? DEPTS.physics;
      const gpa = Math.min(4.0, Number((a.baseGpa + (difficultyScale - 1) * 0.5).toFixed(1)));
      const norm = Math.max(0, (gpa - 1.0) / 3.3);
      // Nonlinear GPA growth curve per design doc
      const scale = 0.85 + norm * norm * 1.15;
      this.createMembrane({
        id: `m_campus_${idx}`,
        name: `${dept.name}膜 ${gpa.toFixed(1)}`,
        deptId: a.deptId,
        gpa,
        x: wx,
        y: wy,
        z: wz,
        color: dept.hex,
        scale,
        hp: Math.round((55 + norm * 95) * difficultyScale),
        isBoss: false,
        isFloatingBoss: false,
        defeated: false,
      });
    });
  }

  private createMembrane(opts: {
    id: string;
    name: string;
    deptId: string;
    gpa: number;
    x: number;
    y: number;
    z: number;
    color: number;
    scale: number;
    hp: number;
    isBoss: boolean;
    isFloatingBoss: boolean;
    bossKind?: 'shaoyuan' | 'dept' | 'track';
    speedMult?: number;
    jumpMult?: number;
    defeated: boolean;
  }): void {
    const root = new THREE.Group();
    const pivot = new THREE.Group();
    root.add(pivot);

    // Real 3D edge-only silhouette (occluded back-edges via invisible depth-writing core!)
    const occluderMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const edgeMat = new THREE.LineBasicMaterial({ color: opts.color });

    const addEdgePart = (geo: THREE.BufferGeometry, px: number, py: number, pz: number, rx = 0, rz = 0) => {
      const core = new THREE.Mesh(geo, occluderMat);
      core.position.set(px, py, pz);
      core.rotation.set(rx, 0, rz);
      core.renderOrder = 1;
      const wire = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 18), edgeMat);
      wire.renderOrder = 3;
      core.add(wire);
      pivot.add(core);
    };

    // Rounded torso + head + worshipping arms (no legs, explaining why membranes can't ride bicycles!)
    addEdgePart(new THREE.CapsuleGeometry(0.36, 0.55, 6, 10), 0, 0.62, 0);
    addEdgePart(new THREE.SphereGeometry(0.3, 12, 8), 0, 1.32, 0.06);
    addEdgePart(new THREE.CapsuleGeometry(0.11, 0.48, 4, 8), -0.42, 0.92, 0.25, 0.9, 0.2);
    addEdgePart(new THREE.CapsuleGeometry(0.11, 0.48, 4, 8), 0.42, 0.92, 0.25, 0.9, -0.2);

    // Boss crown halo so bosses are immediately recognizable from afar
    if (opts.isBoss) {
      const crownGeo = new THREE.TorusGeometry(0.46, 0.035, 6, 18);
      crownGeo.rotateX(Math.PI * 0.5);
      addEdgePart(crownGeo, 0, 1.78, 0);
    }

    const badge = this.makeNameplate(
      opts.defeated ? `${opts.name}（已膜服）` : opts.name,
      `#${opts.color.toString(16).padStart(6, '0')}`,
      opts.isBoss,
    );
    if (badge) {
      badge.position.set(0, 2.15, 0);
      root.add(badge);
    }

    root.scale.setScalar(opts.scale);
    root.position.set(opts.x, opts.y, opts.z);
    this.group.add(root);

    const actor: MembraneActor = {
      id: opts.id,
      name: opts.name,
      deptId: opts.deptId,
      gpa: opts.gpa,
      group: root,
      bodyPivot: pivot,
      edgeMat,
      baseColorHex: opts.color,
      home: new THREE.Vector3(opts.x, opts.y, opts.z),
      pos: new THREE.Vector3(opts.x, opts.y, opts.z),
      vel: new THREE.Vector3(),
      yaw: Math.random() * Math.PI * 2,
      phase: Math.random() * Math.PI * 2,
      baseScale: opts.scale,
      sizeRatio: 1.0,
      hp: opts.defeated ? 0 : opts.hp,
      maxHp: opts.hp,
      stamina: 100,
      maxStamina: 100,
      isBoss: opts.isBoss,
      isFloatingBoss: opts.isFloatingBoss,
      bossKind: opts.bossKind,
      speedMult: opts.speedMult ?? 1.0,
      jumpMult: opts.jumpMult ?? 1.0,
      defeated: opts.defeated,
      state: opts.defeated ? 'defeated' : 'patrol',
      stateTimer: 0,
      attackCooldown: 1.2 + Math.random() * 1.4,
      worshipHitDelivered: false,
      heatLevel: 0,
      infectedTimer: 0,
      infectionSpreadTimer: 0,
      linearFrozenTimer: 0,
      stuckCheckTimer: 0,
      lastStuckPos: new THREE.Vector3(opts.x, opts.y, opts.z),
      provokedTimer: 0,
      nameplate: badge,
    };

    if (opts.defeated) {
      this.applyDefeatedBowPose(actor);
    }
    this.actors.push(actor);
  }

  /**
   * Mechanics textbook skill: spawns a cel-shaded Rapier3D rigid box that deals velocity damage
   * to membranes and can be climbed onto!
   */
  spawnMechanicsRigidBody(origin: THREE.Vector3, forward: THREE.Vector3, power = 1.0): void {
    const palette = [0xd67c52, 0x5d8fd6, 0x62b07a, 0x9174d4, 0xdba54b];
    const col = palette[this.physics.dynamicBodies.length % palette.length];
    const hx = 0.36 + (this.physics.dynamicBodies.length % 3) * 0.12;
    const hy = 0.34 + (this.physics.dynamicBodies.length % 2) * 0.14;
    const hz = 0.36 + ((this.physics.dynamicBodies.length + 1) % 3) * 0.12;

    const geo = new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2);
    const mesh = new THREE.Mesh(geo, this.materials.getToon(col));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.materials.addOutline(mesh, 25);

    const spawnPos = origin.clone().addScaledVector(forward, 2.3);
    const vel = forward.clone().multiplyScalar(11.5 * power);
    vel.y += 2.6;
    mesh.position.copy(spawnPos);
    this.scene.add(mesh);

    this.physics.spawnDynamicBox(spawnPos, [hx, hy, hz], vel, mesh);

    if (this.physics.dynamicBodies.length > 32) {
      const oldest = this.physics.dynamicBodies.shift();
      if (oldest) {
        this.physics.world.removeRigidBody(oldest.body);
        this.scene.remove(oldest.mesh);
        oldest.mesh.geometry.dispose();
      }
    }
  }

  damageMembrane(actor: MembraneActor, amount: number, impulse?: THREE.Vector3): boolean {
    if (actor.defeated) return false;
    actor.provokedTimer = 18;
    if (amount < 0) {
      // Negative math sequence heals the membrane (exact spec!)
      actor.hp = Math.min(actor.maxHp, actor.hp - amount);
      return false;
    }
    actor.hp = Math.max(0, actor.hp - amount);
    if (impulse) {
      actor.vel.add(impulse);
    }
    if (actor.hp <= 0) {
      this.markDefeated(actor);
      return true;
    }
    return false;
  }

  shrinkMembrane(actor: MembraneActor, deltaRatio: number): boolean {
    if (actor.defeated) return false;
    actor.provokedTimer = 18;
    actor.sizeRatio = Math.max(0.28, actor.sizeRatio - deltaRatio);
    if (actor.sizeRatio <= 0.38) {
      this.markDefeated(actor);
      return true;
    }
    return false;
  }

  private markDefeated(actor: MembraneActor): void {
    if (actor.defeated) return;
    actor.defeated = true;
    actor.state = 'defeated';
    actor.hp = 0;
    // Retreat gently away from player into respectful non-colliding bow pose (never vanishes!)
    actor.pos.x -= Math.sin(actor.yaw) * 4.5;
    actor.pos.z -= Math.cos(actor.yaw) * 4.5;
    if (!actor.isFloatingBoss) {
      actor.pos.y = this.terrain.heightAt(actor.pos.x, actor.pos.z);
    }
    this.applyDefeatedBowPose(actor);
    if (actor.nameplate) {
      actor.group.remove(actor.nameplate);
      const newBadge = this.makeNameplate(`${actor.name}（已膜服）`, '#68a678', actor.isBoss);
      if (newBadge) {
        newBadge.position.set(0, 1.9, 0);
        actor.group.add(newBadge);
        actor.nameplate = newBadge;
      }
    }
    this.onMembraneDefeated?.(actor);
  }

  private applyDefeatedBowPose(actor: MembraneActor): void {
    actor.bodyPivot.rotation.set(1.25, 0, 0);
    actor.bodyPivot.position.y = -0.18;
    actor.edgeMat.color.setHex(0x78a885);
    actor.group.position.copy(actor.pos);
  }

  /**
   * Bike / E-bike ramming launches membranes harmlessly (per 《膜游戏想法》 Section 8).
   */
  applyVehicleBump(playerPos: THREE.Vector3, playerSpeed: number): number {
    if (playerSpeed < 4.0) return 0;
    let bumped = 0;
    for (const m of this.actors) {
      if (m.defeated || m.isFloatingBoss) continue;
      const dx = m.pos.x - playerPos.x;
      const dz = m.pos.z - playerPos.z;
      const dist = Math.hypot(dx, dz);
      const hitR = 1.6 + m.baseScale * 0.55;
      if (dist < hitR && dist > 0.01) {
        m.vel.set((dx / dist) * 14, 7.5, (dz / dist) * 14);
        m.state = 'tumble';
        m.stateTimer = 1.4;
        bumped++;
      }
    }
    return bumped;
  }

  getNearestWorshippable(playerPos: THREE.Vector3, maxDist = 6.2): MembraneActor | null {
    let best: MembraneActor | null = null;
    let bestD = maxDist;
    for (const m of this.actors) {
      const d = Math.hypot(m.pos.x - playerPos.x, m.pos.z - playerPos.z);
      if (d < bestD && Math.abs(m.pos.y - playerPos.y) < 18) {
        bestD = d;
        best = m;
      }
    }
    return best;
  }

  getNearestActiveBoss(playerPos: THREE.Vector3, maxDist = 75): MembraneActor | null {
    let best: MembraneActor | null = null;
    let bestD = maxDist;
    for (const m of this.actors) {
      if (!m.isBoss) continue;
      const d = Math.hypot(m.pos.x - playerPos.x, m.pos.z - playerPos.z);
      if (d < bestD) {
        bestD = d;
        best = m;
      }
    }
    return best;
  }

  update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    playerWeightedGpa: number,
    emFieldActive: boolean,
  ): void {
    // 1. Check fast-moving Rapier3D dynamic boxes colliding with membranes (Mechanics skill impact!)
    for (const rec of this.physics.dynamicBodies) {
      const lv = rec.body.linvel();
      const spd = Math.hypot(lv.x, lv.y, lv.z);
      if (spd < 3.2) continue;
      const bt = rec.body.translation();
      for (const m of this.actors) {
        if (m.defeated) continue;
        const d = Math.hypot(bt.x - m.pos.x, bt.y - (m.pos.y + 0.9 * m.baseScale), bt.z - m.pos.z);
        if (d < 1.2 + m.baseScale * 0.65) {
          const dmg = Math.min(48, spd * 2.8);
          this.damageMembrane(m, dmg, new THREE.Vector3(lv.x * 0.45, 3.5, lv.z * 0.45));
          rec.body.setLinvel({ x: -lv.x * 0.25, y: Math.abs(lv.y) * 0.3, z: -lv.z * 0.25 }, true);
        }
      }
    }

    const playerRank = gpaIndex(playerWeightedGpa);

    // 2. Update each membrane AI, status effects, & worship attack
    for (const m of this.actors) {
      if (m.defeated) {
        // Gentle breathing respectful bow
        m.bodyPivot.rotation.x = 1.22 + Math.sin(elapsed * 1.4 + m.phase) * 0.06;
        m.group.position.copy(m.pos);
        continue;
      }

      // Status decay & DoT
      if (m.provokedTimer > 0) m.provokedTimer = Math.max(0, m.provokedTimer - dt);
      if (m.attackCooldown > 0) m.attackCooldown = Math.max(0, m.attackCooldown - dt);
      if (m.linearFrozenTimer > 0) m.linearFrozenTimer = Math.max(0, m.linearFrozenTimer - dt);

      // Slow size recovery when not actively being shrunk by Math Axis
      if (m.sizeRatio < 1.0 && m.heatLevel <= 0) {
        m.sizeRatio = Math.min(1.0, m.sizeRatio + 0.025 * dt);
      }
      // Thermal level decays toward 0
      if (Math.abs(m.heatLevel) > 0.01) {
        m.heatLevel *= Math.max(0, 1 - 0.35 * dt);
      } else {
        m.heatLevel = 0;
      }

      // Bio infection DoT + contagion spread to nearby membranes!
      if (m.infectedTimer > 0) {
        m.infectedTimer = Math.max(0, m.infectedTimer - dt);
        m.infectionSpreadTimer -= dt;
        this.damageMembrane(m, 9.5 * dt);
        if (m.defeated) continue;
        if (m.infectionSpreadTimer <= 0 && m.infectedTimer > 2.2) {
          m.infectionSpreadTimer = 1.5;
          for (const other of this.actors) {
            if (other === m || other.defeated || other.infectedTimer > 0.5) continue;
            if (other.pos.distanceTo(m.pos) < 5.5) {
              other.infectedTimer = m.infectedTimer * 0.65;
            }
          }
        }
      }

      // Update tint & visual scale from heat/freeze/infection/shrink
      const targetColor = new THREE.Color(m.baseColorHex);
      if (m.heatLevel > 0.08) targetColor.lerp(new THREE.Color(0xff4a32), Math.min(1, m.heatLevel));
      else if (m.heatLevel < -0.08) targetColor.lerp(new THREE.Color(0x52c8ff), Math.min(1, -m.heatLevel));
      if (m.infectedTimer > 0) targetColor.lerp(new THREE.Color(0x66cc44), 0.55);
      if (m.linearFrozenTimer > 0) targetColor.lerp(new THREE.Color(0xa682ff), 0.6);
      m.edgeMat.color.copy(targetColor);

      const thermalScale = 1.0 + m.heatLevel * 0.32;
      m.group.scale.setScalar(m.baseScale * m.sizeRatio * thermalScale);

      // Frozen by Linear Algebra cube!
      if (m.linearFrozenTimer > 0) {
        m.group.scale.x *= 1 + Math.sin(elapsed * 18) * 0.14;
        m.group.position.copy(m.pos);
        continue;
      }

      // Floating 少院 4.3 Boss hovering above Teach 2
      if (m.isFloatingBoss) {
        m.pos.y = m.home.y + Math.sin(elapsed * 1.1 + m.phase) * 2.2 + Math.max(0, m.heatLevel) * 4;
        m.yaw += dt * 0.32;
        m.bodyPivot.rotation.x = 0.32 + Math.sin(elapsed * 0.85) * 0.28;
        m.group.position.copy(m.pos);
        m.group.rotation.y = m.yaw;
        continue;
      }

      // Apply knockback / tumble velocity + gravity
      const groundY = this.terrain.heightAt(m.pos.x, m.pos.z);
      if (m.heatLevel > 0.42) {
        // Heated red membranes float gently upward!
        m.vel.y = THREE.MathUtils.lerp(m.vel.y, 1.8, dt * 3);
      } else if (m.pos.y > groundY + 0.05 || m.vel.y > 0) {
        m.vel.y -= 18.0 * dt;
      }

      // EM 3.7 Blue Deflection Field pushes away jumping or airborne membranes!
      const dx = playerPos.x - m.pos.x;
      const dz = playerPos.z - m.pos.z;
      const distXZ = Math.hypot(dx, dz);
      if (emFieldActive && distXZ < 9.5 && (m.pos.y > groundY + 0.25 || m.state === 'jump_smash')) {
        const pushX = -(dx / Math.max(0.1, distXZ)) * 16 * dt;
        const pushZ = -(dz / Math.max(0.1, distXZ)) * 16 * dt;
        m.vel.x += pushX;
        m.vel.z += pushZ;
        m.vel.y += 4.5 * dt;
      }

      // State machine
      const slowFactor =
        (m.heatLevel < -0.1 ? 0.52 : 1.0) * (m.infectedTimer > 0 ? 0.65 : 1.0);
      const aggroAllowed =
        m.provokedTimer > 0 || m.isBoss || gpaIndex(m.gpa) <= playerRank + 2;
      const aggroRange = m.isBoss ? 34 : 24;

      if (m.state === 'tumble') {
        m.stateTimer -= dt;
        m.bodyPivot.rotation.x += dt * 8.5;
        m.vel.x *= Math.max(0, 1 - 2.2 * dt);
        m.vel.z *= Math.max(0, 1 - 2.2 * dt);
        if (m.stateTimer <= 0 && m.pos.y <= groundY + 0.2) {
          m.state = 'patrol';
          m.bodyPivot.rotation.x = 0.2;
        }
      } else if (m.state === 'windup') {
        m.stateTimer -= dt;
        // Crouch down preparing worship leap
        m.bodyPivot.rotation.x = -0.35;
        m.group.scale.y *= 0.84;
        if (m.stateTimer <= 0) {
          m.state = 'jump_smash';
          m.worshipHitDelivered = false;
          const jumpDist = Math.min(11, distXZ + 1.5);
          const dirX = dx / Math.max(0.01, distXZ);
          const dirZ = dz / Math.max(0.01, distXZ);
          m.vel.set(dirX * jumpDist * 1.15 * m.jumpMult, 7.6 * Math.min(1.45, m.jumpMult), dirZ * jumpDist * 1.15 * m.jumpMult);
        }
      } else if (m.state === 'jump_smash') {
        // Dramatic forward worship arc!
        m.bodyPivot.rotation.x = 1.15;
        if (!m.worshipHitDelivered && distXZ < 1.85 + m.baseScale * 0.45 && Math.abs(m.pos.y - playerPos.y) < 2.8) {
          m.worshipHitDelivered = true;
          m.attackCooldown = 2.6;
          const knockDir = new THREE.Vector3(dx, 0, dz).normalize();
          this.onPlayerWorshipped?.({ membrane: m, knockDir });
        }
        if (m.pos.y <= groundY + 0.08 && m.vel.y < 0) {
          // Missed or finished smash: rubbery ball tumble bounce (per spec!)
          m.vel.y = 3.2;
          m.vel.x *= 0.55;
          m.vel.z *= 0.55;
          m.state = 'tumble';
          m.stateTimer = 0.95;
          m.attackCooldown = Math.max(m.attackCooldown, 2.0);
        }
      } else {
        // Patrol or Chase with bounded turn rate (lets player circle to see real 3D side!)
        const chasing = aggroAllowed && distXZ < aggroRange;
        m.state = chasing ? 'chase' : 'patrol';

        const targetYaw = chasing
          ? Math.atan2(dx, dz)
          : Math.atan2(
              m.home.x + Math.cos(elapsed * 0.38 + m.phase) * 5.5 - m.pos.x,
              m.home.z + Math.sin(elapsed * 0.38 + m.phase) * 5.5 - m.pos.z,
            );

        let diff = targetYaw - m.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const maxTurn = (1.65 + (m.isBoss ? 0.4 : 0)) * slowFactor * dt;
        m.yaw += THREE.MathUtils.clamp(diff, -maxTurn, maxTurn);

        const moveSpd = (chasing ? 3.2 : 1.15) * m.speedMult * slowFactor;
        const nextX = m.pos.x + Math.sin(m.yaw) * moveSpd * dt;
        const nextZ = m.pos.z + Math.cos(m.yaw) * moveSpd * dt;
        if (!this.isInsideBuilding(nextX, nextZ)) {
          m.pos.x = nextX;
          m.pos.z = nextZ;
        } else {
          m.yaw += Math.PI * 0.75 * dt;
        }

        // Launch worship jump-smash when close & aligned!
        const jumpRange = 5.4 * m.jumpMult + m.baseScale * 0.6;
        if (chasing && distXZ < jumpRange && Math.abs(diff) < 0.75 && m.attackCooldown <= 0 && m.pos.y <= groundY + 0.5) {
          m.state = 'windup';
          m.stateTimer = 0.42;
        }

        const hop = m.heatLevel > 0.42 ? 0 : Math.abs(Math.sin(elapsed * 4.2 * m.speedMult + m.phase)) * 0.38;
        if (m.pos.y <= groundY + 0.5 && m.vel.y <= 0 && m.heatLevel <= 0.42) {
          m.pos.y = groundY + hop;
        }
        m.bodyPivot.rotation.x = 0.22 + Math.sin(elapsed * 4.2 + m.phase) * 0.25;

        // Stuck-detection escape hop (per spec Section 7)
        m.stuckCheckTimer += dt;
        if (m.stuckCheckTimer >= 2.2) {
          m.stuckCheckTimer = 0;
          if (chasing && m.pos.distanceTo(m.lastStuckPos) < 0.45) {
            m.vel.y = 5.2;
            m.yaw += (Math.random() - 0.5) * Math.PI;
          }
          m.lastStuckPos.copy(m.pos);
        }
      }

      // Integrate velocity & damp horizontal knockback
      const vxNext = m.pos.x + m.vel.x * dt;
      const vzNext = m.pos.z + m.vel.z * dt;
      if (!this.isInsideBuilding(vxNext, vzNext)) {
        m.pos.x = vxNext;
        m.pos.z = vzNext;
      } else {
        m.vel.x *= -0.3;
        m.vel.z *= -0.3;
      }
      m.pos.y += m.vel.y * dt;
      const newGround = this.terrain.heightAt(m.pos.x, m.pos.z);
      if (m.pos.y < newGround) {
        m.pos.y = newGround;
        if (m.vel.y < 0) m.vel.y = 0;
      }
      if (m.pos.y > newGround + 8.5 && m.heatLevel > 0) {
        m.pos.y = newGround + 8.5;
        m.vel.y = 0;
      }
      if (m.state !== 'jump_smash') {
        m.vel.x *= Math.max(0, 1 - 4.0 * dt);
        m.vel.z *= Math.max(0, 1 - 4.0 * dt);
      }

      m.group.position.copy(m.pos);
      m.group.rotation.y = m.yaw;
    }
  }

  private isInsideBuilding(x: number, z: number): boolean {
    for (const b of this.buildings) {
      if (x >= b.bbox.minx - 0.8 && x <= b.bbox.maxx + 0.8 && z >= b.bbox.minz - 0.8 && z <= b.bbox.maxz + 0.8) {
        return true;
      }
    }
    return false;
  }

  private makeNameplate(text: string, hexColor: string, isBoss = false): THREE.Sprite | null {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = isBoss ? 'rgba(34, 24, 18, 0.9)' : 'rgba(255, 252, 244, 0.9)';
    ctx.fillRect(4, 4, 312, 56);
    ctx.strokeStyle = hexColor;
    ctx.lineWidth = isBoss ? 5 : 4;
    ctx.strokeRect(4, 4, 312, 56);
    ctx.fillStyle = isBoss ? '#ffdf8c' : '#242d3d';
    ctx.font = 'bold 24px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text.slice(0, 14), 160, 33);
    const tex = new THREE.CanvasTexture(canvas);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true }));
    sp.scale.set(isBoss ? 2.4 : 1.9, isBoss ? 0.48 : 0.4, 1);
    return sp;
  }
}
