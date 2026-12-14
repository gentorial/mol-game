import * as THREE from 'three';
import type { BuildingInstance } from '@/types/world';
import type { HighPolyModelMap } from '@/world/AssetLoader';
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
  bodyMats: THREE.MeshToonMaterial[];
  ringMat: THREE.MeshBasicMaterial | null;
  handLeft: THREE.Object3D | null;
  handRight: THREE.Object3D | null;
  baseColorHex: number;
  bodyColorHex: number;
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
  squadId?: string;
  squadControlled?: boolean;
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
const DEPT_ORB_COLORS: Record<string, number> = {
  shaopin: 0xffa834, // 少院 · 活力橙金
  math: 0xff80b5,    // 数院 · 樱花粉
  physics: 0x58b8ff, // 物院 · 天青蓝
  chem: 0x52d68a,    // 化院 · 薄荷翠绿
  info: 0xa47cff,    // 信院 · 电光薰衣紫
  bio: 0xc6e842,     // 生院 · 青柠黄绿
};

export class MembranePrototype {
  readonly group = new THREE.Group();
  readonly actors: MembraneActor[] = [];
  private readonly materials: ToonMaterials;
  private readonly physics: PhysicsWorld;
  private readonly terrain: TerrainSystem;
  private readonly scene: THREE.Scene;
  private readonly models?: HighPolyModelMap;
  private buildings: BuildingInstance[] = [];

  onPlayerWorshipped?: (ev: WorshipHitEvent) => void;
  onMembraneDefeated?: (actor: MembraneActor) => void;

  constructor(
    scene: THREE.Scene,
    terrain: TerrainSystem,
    materials: ToonMaterials,
    physics: PhysicsWorld,
    models?: HighPolyModelMap,
  ) {
    this.scene = scene;
    this.terrain = terrain;
    this.materials = materials;
    this.physics = physics;
    this.models = models;
    this.group.name = 'membranes-and-sandbox';
    scene.add(this.group);
  }

  private clearActors(): void {
    for (const a of this.actors) {
      this.group.remove(a.group);
      a.edgeMat.dispose();
      a.ringMat?.dispose();
      for (const bm of a.bodyMats) bm.dispose();
    }
    this.actors.length = 0;
  }

  removeActorsBySquad(squadId: string): void {
    for (let i = this.actors.length - 1; i >= 0; i--) {
      const a = this.actors[i];
      if (a.squadId === squadId) {
        this.group.remove(a.group);
        a.edgeMat.dispose();
        a.ringMat?.dispose();
        for (const bm of a.bodyMats) bm.dispose();
        this.actors.splice(i, 1);
      }
    }
  }

  emitWorshipHit(actor: MembraneActor, knockDir: THREE.Vector3): void {
    this.onPlayerWorshipped?.({ membrane: actor, knockDir });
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
      const b =
        findB(bd.bldgId) ??
        (bd.bldgId === 'mid_applied_chemistry'
          ? buildings.find((x) => x.name.includes('应用化学'))
          : undefined);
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

    // East Campus Track Speed Boss: 3.3 GPA, 2× speed & jump, high HP (anchored on real OSM East Track!)
    const trackX = 405;
    const trackZ = 57;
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

  spawnActor(opts: {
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
    squadId?: string;
    squadControlled?: boolean;
  }): MembraneActor {
    return this.createMembrane(opts);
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
    squadId?: string;
    squadControlled?: boolean;
  }): MembraneActor {
    const root = new THREE.Group();
    const pivot = new THREE.Group();
    root.add(pivot);

    const edgeMat = new THREE.LineBasicMaterial({ color: opts.color });
    const bodyMats: THREE.MeshToonMaterial[] = [];
    let ringMat: THREE.MeshBasicMaterial | null = null;
    let handLeft: THREE.Object3D | null = null;
    let handRight: THREE.Object3D | null = null;

    const bodyColorHex =
      opts.bossKind === 'track'
        ? 0xff5c6c
        : (DEPT_ORB_COLORS[opts.deptId] ?? opts.color ?? 0xffe048);

    const orbTemplate = this.models?.get('membrane_orb');
    if (orbTemplate) {
      // Iconic Blender 5.3 Worshipping Emoji Orb (膜) centered around its true ellipsoid center (0, 0.70, 0)
      // so rotating & squashing NEVER plunges the orb or hands below ground!
      const orb = orbTemplate.clone(true);
      orb.position.set(0, -0.70, 0);
      orb.traverse((ch) => {
        if (!(ch instanceof THREE.Mesh)) return;
        ch.castShadow = true;
        ch.receiveShadow = true;
        if (ch.name.includes('HandLeft')) handLeft = ch;
        else if (ch.name.includes('HandRight')) handRight = ch;

        if (
          (ch.name.includes('OrbBody') || ch.name.includes('HandLeft') || ch.name.includes('HandRight')) &&
          ch.material instanceof THREE.MeshToonMaterial
        ) {
          const clonedMat = ch.material.clone();
          clonedMat.color.setHex(bodyColorHex);
          clonedMat.emissive.setHex(bodyColorHex);
          clonedMat.emissiveIntensity = 0.14;
          ch.material = clonedMat;
          bodyMats.push(clonedMat);
        }
      });
      pivot.position.set(0, 0.73, 0);
      pivot.add(orb);

      // Subtle department-colored ground halo ring resting cleanly above ground
      ringMat = new THREE.MeshBasicMaterial({
        color: bodyColorHex,
        transparent: true,
        opacity: opts.isBoss ? 0.75 : 0.48,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.64, opts.isBoss ? 0.84 : 0.76, 28), ringMat);
      ring.rotation.x = -Math.PI * 0.5;
      ring.position.y = 0.05;
      root.add(ring);

      if (opts.isBoss) {
        const crown = new THREE.Mesh(
          new THREE.TorusGeometry(0.46, 0.045, 8, 24),
          this.materials.getToon(0xffd242, { emissive: 0xffa81e, emissiveIntensity: 0.48 }),
        );
        crown.rotation.x = Math.PI * 0.5;
        crown.position.set(0, 0.92, 0); // Relative to orb center (+0.70 + 0.92 = 1.62m!)
        pivot.add(crown);
      }
    } else {
      // Headless/fallback silhouette when GLB assets are unavailable
      const occluderMat = new THREE.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: true,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      });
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
      addEdgePart(new THREE.SphereGeometry(0.72, 16, 12), 0, 0.72, 0);
      addEdgePart(new THREE.CapsuleGeometry(0.14, 0.36, 4, 8), -0.62, 0.68, 0.25, 0.8, 0.25);
      addEdgePart(new THREE.CapsuleGeometry(0.14, 0.36, 4, 8), 0.62, 0.68, 0.25, 0.8, -0.25);
    }

    const badge = this.makeNameplate(
      opts.defeated ? `${opts.name}（已膜服）` : opts.name,
      `#${opts.color.toString(16).padStart(6, '0')}`,
      opts.isBoss,
    );
    if (badge) {
      badge.position.set(0, opts.isBoss ? 2.05 : 1.88, 0);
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
      bodyMats,
      ringMat,
      handLeft,
      handRight,
      baseColorHex: opts.color,
      bodyColorHex,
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
      squadId: opts.squadId,
      squadControlled: opts.squadControlled,
    };

    if (!actor.isFloatingBoss) {
      actor.pos.y = this.groundHeightForActor(actor.pos.x, actor.pos.z, actor.baseScale);
    }
    if (opts.defeated) {
      this.applyDefeatedBowPose(actor);
    } else {
      this.setOrbPose(actor, -0.10, 0, 1, 1, 1, -0.66, -0.16, -0.66, 0.16, 0.04);
      actor.group.position.copy(actor.pos);
    }
    this.actors.push(actor);
    return actor;
  }

  /**
   * Samples the max terrain elevation across the orb's circular footprint so
   * NO part of the membrane ever clips underneath sloped terrain!
   */
  groundHeightForActor(x: number, z: number, scale: number): number {
    const r = Math.min(1.6, 0.68 * scale);
    return Math.max(
      this.terrain.heightAt(x, z),
      this.terrain.heightAt(x + r, z),
      this.terrain.heightAt(x - r, z),
      this.terrain.heightAt(x, z + r),
      this.terrain.heightAt(x, z - r),
    );
  }

  /**
   * Sets orb center-pivoted pose and computes exact vertical bottom clearance
   * `halfExtentY = hypot(0.70*sy*cos(rx), 0.72*sz*sin(rx)) + clearance` so the orb
   * ALWAYS rests 100% ABOVE the ground in EVERY pose (including defeated kowtow!).
   */
  setOrbPose(
    actor: MembraneActor,
    rx: number,
    rz: number,
    sx: number,
    sy: number,
    sz: number,
    hlX: number,
    hlY: number,
    hrX: number,
    hrY: number,
    extraLift = 0.04,
  ): void {
    actor.bodyPivot.rotation.set(rx, 0, rz);
    actor.bodyPivot.scale.set(sx, sy, sz);
    const halfY = Math.hypot(0.70 * sy * Math.cos(rx), 0.72 * sz * Math.sin(rx));
    actor.bodyPivot.position.y = halfY + extraLift;
    if (actor.handLeft) actor.handLeft.rotation.set(hlX, hlY, 0);
    if (actor.handRight) actor.handRight.rotation.set(hrX, hrY, 0);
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
      actor.pos.y = this.groundHeightForActor(actor.pos.x, actor.pos.z, actor.baseScale);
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
    // Frames 9-15 of the worshipping sprite: respectful squashed kowtow bow strictly ABOVE ground!
    // Hands angled at -0.60 relative to +1.16 body pitch -> net +0.56 rad resting neatly forward above ground!
    this.setOrbPose(actor, 1.16, 0, 1.10, 0.78, 1.08, -0.60, 0.24, -0.60, -0.24, 0.05);
    actor.edgeMat.color.setHex(0x78a885);
    actor.ringMat?.color.setHex(0x68b878);
    // Keep department identity recognizable while softened gently into respectful pastel tint
    const calm = new THREE.Color(actor.bodyColorHex).lerp(new THREE.Color(0xf6f2e2), 0.32);
    for (const bm of actor.bodyMats) {
      bm.color.copy(calm);
      bm.emissive.copy(calm);
      bm.emissiveIntensity = 0.08;
    }
    actor.group.position.copy(actor.pos);
  }

  /**
   * Exact synchronized 16-frame worshipping emoji orb cycle (0..1 loop):
   *  - 0.00..0.44 (Frames 1-6): upright cheering, BOTH chubby mittens waving IN SYNC!
   *  - 0.44..0.56 (Frames 7-8): smooth forward lean, mittens tucking neatly under cheeks
   *  - 0.56..0.88 (Frames 9-15): full plump squashed kowtow bow strictly ABOVE ground!
   *  - 0.88..1.00 (Frame 16): smooth spring right back upright!
   */
  applyWorshipCyclePose(actor: MembraneActor, cycle01: number): void {
    const t = ((cycle01 % 1) + 1) % 1;
    if (t < 0.44) {
      // Frames 1-6: synchronized double-hand cheer wave (2 gentle pulses across frames 1-6!)
      const u = t / 0.44;
      const syncWave = Math.sin(u * Math.PI * 3.0);
      const rx = -0.22 - Math.abs(syncWave) * 0.08;
      const handPitch = -0.82 + syncWave * 0.24;
      this.setOrbPose(actor, rx, 0, 1.0, 1.0, 1.0, handPitch, -0.22, handPitch, 0.22, 0.04);
    } else if (t < 0.56) {
      // Frames 7-8: smooth dip forward into kowtow bow
      const u = (t - 0.44) / 0.12;
      const su = u * u * (3 - 2 * u);
      this.setOrbPose(
        actor,
        THREE.MathUtils.lerp(-0.22, 1.18, su),
        0,
        THREE.MathUtils.lerp(1.0, 1.12, su),
        THREE.MathUtils.lerp(1.0, 0.76, su),
        THREE.MathUtils.lerp(1.0, 1.10, su),
        THREE.MathUtils.lerp(-0.82, -0.60, su),
        THREE.MathUtils.lerp(-0.22, 0.26, su),
        THREE.MathUtils.lerp(-0.82, -0.60, su),
        THREE.MathUtils.lerp(0.22, -0.26, su),
        0.04,
      );
    } else if (t < 0.88) {
      // Frames 9-15: plump squashed kowtow bow flat on ground (ZERO underground clipping!)
      const u = (t - 0.56) / 0.32;
      const squish = Math.sin(u * Math.PI) * 0.04;
      this.setOrbPose(
        actor,
        1.18 + squish * 0.3,
        0,
        1.12 + squish,
        0.76 - squish,
        1.10 + squish,
        -0.60,
        0.26,
        -0.60,
        -0.26,
        0.05,
      );
    } else {
      // Frame 16: smooth spring right back up!
      const u = (t - 0.88) / 0.12;
      const su = u * u * (3 - 2 * u);
      this.setOrbPose(
        actor,
        THREE.MathUtils.lerp(1.18, -0.22, su),
        0,
        THREE.MathUtils.lerp(1.12, 1.0, su),
        THREE.MathUtils.lerp(0.76, 1.0, su),
        THREE.MathUtils.lerp(1.10, 1.0, su),
        THREE.MathUtils.lerp(-0.60, -0.82, su),
        THREE.MathUtils.lerp(0.26, -0.22, su),
        THREE.MathUtils.lerp(-0.60, -0.82, su),
        THREE.MathUtils.lerp(-0.26, 0.22, su),
        0.04,
      );
    }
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
        // Gentle breathing respectful kowtow bow strictly ABOVE ground (ZERO clipping into terrain!)
        const breath = Math.sin(elapsed * 1.6 + m.phase) * 0.03;
        if (!m.isFloatingBoss) {
          m.pos.y = this.groundHeightForActor(m.pos.x, m.pos.z, m.baseScale);
        }
        this.setOrbPose(m, 1.16 + breath, 0, 1.10 + breath * 0.3, 0.78 - breath * 0.25, 1.08 + breath * 0.3, -0.60, 0.24, -0.60, -0.24, 0.05);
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

      // Distinct academy department color per membrane + clean status-effect tinting!
      const statusTint = new THREE.Color(m.bodyColorHex);
      const ringColor = new THREE.Color(m.bodyColorHex);
      if (m.heatLevel > 0.08) {
        const k = Math.min(1, m.heatLevel);
        statusTint.lerp(new THREE.Color(0xff4a2e), k * 0.78);
        ringColor.lerp(new THREE.Color(0xff4a32), k);
      } else if (m.heatLevel < -0.08) {
        const k = Math.min(1, -m.heatLevel);
        statusTint.lerp(new THREE.Color(0x52d4ff), k * 0.78);
        ringColor.lerp(new THREE.Color(0x52c8ff), k);
      }
      if (m.infectedTimer > 0) {
        statusTint.lerp(new THREE.Color(0x64db44), 0.58);
        ringColor.lerp(new THREE.Color(0x66cc44), 0.7);
      }
      if (m.linearFrozenTimer > 0) {
        statusTint.lerp(new THREE.Color(0xb288ff), 0.62);
        ringColor.lerp(new THREE.Color(0xa682ff), 0.7);
      }
      m.edgeMat.color.copy(ringColor);
      m.ringMat?.color.copy(ringColor);
      for (const bm of m.bodyMats) {
        bm.color.copy(statusTint);
        bm.emissive.copy(statusTint);
        bm.emissiveIntensity = 0.14;
      }

      const thermalScale = 1.0 + m.heatLevel * 0.32;
      m.group.scale.setScalar(m.baseScale * m.sizeRatio * thermalScale);

      // Frozen by Linear Algebra cube!
      if (m.linearFrozenTimer > 0) {
        m.group.scale.x *= 1 + Math.sin(elapsed * 18) * 0.14;
        m.group.position.copy(m.pos);
        continue;
      }

      // Tactical 5-membrane squad members delegate locomotion & choreography to MembraneSquadSystem
      if (m.squadControlled) {
        continue;
      }

      // Floating 少院 4.3 Boss hovering above Teach 2 — faces gently toward player & loops iconic bow-rise cycle (NO spinning!)
      if (m.isFloatingBoss) {
        m.pos.y = m.home.y + Math.sin(elapsed * 1.1 + m.phase) * 2.0 + Math.max(0, m.heatLevel) * 4;
        const bossTargetYaw = Math.atan2(playerPos.x - m.pos.x, playerPos.z - m.pos.z);
        let bDiff = bossTargetYaw - m.yaw;
        while (bDiff > Math.PI) bDiff -= Math.PI * 2;
        while (bDiff < -Math.PI) bDiff += Math.PI * 2;
        m.yaw += THREE.MathUtils.clamp(bDiff, -0.8 * dt, 0.8 * dt);
        this.applyWorshipCyclePose(m, (elapsed * 0.36 + m.phase * 0.15) % 1);
        m.group.position.copy(m.pos);
        m.group.rotation.y = m.yaw;
        continue;
      }

      // Apply knockback / tumble velocity + gravity (5-point footprint max height -> ZERO slope clipping!)
      const groundY = this.groundHeightForActor(m.pos.x, m.pos.z, m.baseScale * m.sizeRatio);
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
        // Post-smash recovery: stays in squashed kowtow bow briefly then springs right back up (NO head-over-heels spinning!)
        const recU = THREE.MathUtils.clamp(1 - m.stateTimer / 0.95, 0, 1);
        this.applyWorshipCyclePose(m, 0.65 + recU * 0.35);
        m.vel.x *= Math.max(0, 1 - 2.6 * dt);
        m.vel.z *= Math.max(0, 1 - 2.6 * dt);
        if (m.stateTimer <= 0 && m.pos.y <= groundY + 0.2) {
          m.state = 'patrol';
          this.applyWorshipCyclePose(m, 0.05);
        }
      } else if (m.state === 'windup') {
        m.stateTimer -= dt;
        // Frames 1-4 joyful synchronized double-hand cheer windup before worship leap!
        const w = Math.sin(elapsed * 16 + m.phase);
        this.setOrbPose(m, -0.32, 0, 1.08, 0.88, 1.08, -0.96 + w * 0.22, -0.22, -0.96 + w * 0.22, 0.22, 0.04);
        if (m.stateTimer <= 0) {
          m.state = 'jump_smash';
          m.worshipHitDelivered = false;
          const jumpDist = Math.min(11, distXZ + 1.5);
          const dirX = dx / Math.max(0.01, distXZ);
          const dirZ = dz / Math.max(0.01, distXZ);
          m.vel.set(dirX * jumpDist * 1.15 * m.jumpMult, 7.6 * Math.min(1.45, m.jumpMult), dirZ * jumpDist * 1.15 * m.jumpMult);
        }
      } else if (m.state === 'jump_smash') {
        // Frames 7-12 clean forward worship dive-smash!
        this.setOrbPose(m, 1.08, 0, 1.08, 0.84, 1.10, -0.56, 0.24, -0.56, -0.24, 0.04);
        if (!m.worshipHitDelivered && distXZ < 1.85 + m.baseScale * 0.45 && Math.abs(m.pos.y - playerPos.y) < 2.8) {
          m.worshipHitDelivered = true;
          m.attackCooldown = 2.6;
          const knockDir = new THREE.Vector3(dx, 0, dz).normalize();
          this.onPlayerWorshipped?.({ membrane: m, knockDir });
        }
        if (m.pos.y <= groundY + 0.08 && m.vel.y < 0) {
          // Missed or finished smash: brief rubbery bounce into kowtow recovery
          m.vel.y = 2.6;
          m.vel.x *= 0.45;
          m.vel.z *= 0.45;
          m.state = 'tumble';
          m.stateTimer = 0.95;
          m.attackCooldown = Math.max(m.attackCooldown, 2.0);
        }
      } else {
        // Patrol or Chase: NO random circling!
        // Idle membranes stay anchored at their campus spot facing the player/plaza and looping
        // the iconic 16-frame 趴下叩拜 ↔ 抬头举手欢呼 cycle!
        const chasing = aggroAllowed && distXZ < aggroRange;
        m.state = chasing ? 'chase' : 'patrol';

        // Gently face player when within view (45m), otherwise hold calm initial plaza facing (ZERO spinning!)
        const lookAtPlayer = chasing || distXZ < 42;
        if (lookAtPlayer) {
          const targetYaw = Math.atan2(dx, dz);
          let diff = targetYaw - m.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const maxTurn = (chasing ? 1.85 : 1.1) * slowFactor * dt;
          m.yaw += THREE.MathUtils.clamp(diff, -maxTurn, maxTurn);

          if (chasing) {
            // Advance straight toward player only during the upright/rising phase of the bow-rise loop!
            const cycleT = (elapsed * 0.62 * m.speedMult + m.phase * 0.2) % 1;
            const strideFactor = cycleT < 0.46 || cycleT > 0.86 ? 1.0 : 0.25;
            const moveSpd = 3.4 * m.speedMult * slowFactor * strideFactor;
            const nextX = m.pos.x + Math.sin(m.yaw) * moveSpd * dt;
            const nextZ = m.pos.z + Math.cos(m.yaw) * moveSpd * dt;
            if (!this.isInsideBuilding(nextX, nextZ)) {
              m.pos.x = nextX;
              m.pos.z = nextZ;
            }

            // Launch worship jump-smash when close & aligned!
            const jumpRange = 5.4 * m.jumpMult + m.baseScale * 0.6;
            if (distXZ < jumpRange && Math.abs(diff) < 0.75 && m.attackCooldown <= 0 && m.pos.y <= groundY + 0.5) {
              m.state = 'windup';
              m.stateTimer = 0.42;
            }
          }
        }

        // Pure iconic 16-frame 抬头举手欢呼 ↔ 趴下叩拜 ↔ 起来 loop!
        const cycleSpeed = chasing ? 0.62 * m.speedMult : 0.44;
        const cycleT = (elapsed * cycleSpeed + m.phase * 0.2) % 1;
        this.applyWorshipCyclePose(m, cycleT);

        // Keep seated cleanly on terrain when not airborne/heated
        if (m.pos.y <= groundY + 0.5 && m.vel.y <= 0 && m.heatLevel <= 0.42) {
          // Small cheerful pop right as it springs upright from the bow!
          const risePop = cycleT >= 0.88 ? Math.sin(((cycleT - 0.88) / 0.12) * Math.PI) * 0.16 : 0;
          m.pos.y = groundY + risePop;
        }

        // Stuck-detection escape hop
        m.stuckCheckTimer += dt;
        if (m.stuckCheckTimer >= 2.2) {
          m.stuckCheckTimer = 0;
          if (chasing && m.pos.distanceTo(m.lastStuckPos) < 0.45) {
            m.vel.y = 5.2;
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
      const newGround = this.groundHeightForActor(m.pos.x, m.pos.z, m.baseScale * m.sizeRatio);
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

  isInsideBuilding(x: number, z: number): boolean {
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
