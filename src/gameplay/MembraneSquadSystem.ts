import * as THREE from 'three';
import type { BuildingInstance, Point2 } from '@/types/world';
import type { HighPolyModelMap } from '@/world/AssetLoader';
import type { TerrainSystem } from '@/world/TerrainSystem';
import type { ToonMaterials } from '@/render/ToonMaterials';
import type { AudioManager } from '@/audio/AudioManager';
import type { MembraneActor, MembranePrototype } from '@/gameplay/MembranePrototype';
import { polyClosestOnBoundary, polyContains } from '@/world/CoordinateSystem';

export type SquadPhase =
  | 'standby'
  | 'ebike_charge'
  | 'em_takeoff'
  | 'em_glide'
  | 'swarm_pounce'
  | 'flanker_roll'
  | 'mech_windup'
  | 'mech_push_bowl'
  | 'cooldown';

export interface ActiveSquadHud {
  id: string;
  label: string;
  phase: SquadPhase;
  phaseText: string;
  aliveCount: number;
  totalCount: number;
}

export interface SquadFormationSlot {
  lateral: number;
  forward: number;
  role: 'vanguard' | 'flanker';
}

export interface SquadMemberVisuals {
  actor: MembraneActor;
  role: 'vanguard' | 'flanker';
  slotIndex: number;
  ebikeMount: THREE.Group | null;
  emBook: THREE.Group | null;
  emRingGroup: THREE.Group | null;
  mechBook: THREE.Group | null;
  mechChargeRing: THREE.Mesh | null;
  pushAuraRing: THREE.Mesh | null;
  ridingEbike: boolean;
  pounceDelay: number;
  pounced: boolean;
  pushedBowling: boolean;
  rollAngle: number;
}

export interface TacticalSquad {
  id: string;
  label: string;
  isAmbush: boolean;
  homeX: number;
  homeZ: number;
  phase: SquadPhase;
  phaseTimer: number;
  cooldownTimer: number;
  chargeDir: THREE.Vector3;
  members: SquadMemberVisuals[];
  flankerBehindTarget: THREE.Vector3;
  flankerArcSign: number;
  pushVector: THREE.Vector3;
  mechPushFired: boolean;
}

interface CoastingScooter {
  mesh: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  tipSign: number;
  tipAngle: number;
  life: number;
  maxLife: number;
}

interface MechanicsBlastVfx {
  group: THREE.Group;
  ring: THREE.Mesh;
  cone: THREE.Mesh;
  life: number;
  maxLife: number;
}

const SQUAD_ROSTER: Array<{
  deptId: string;
  name: string;
  gpa: number;
  color: number;
  role: 'vanguard' | 'flanker';
}> = [
  { deptId: 'physics', name: '电驴电磁膜·1#', gpa: 2.7, color: 0x4caeff, role: 'vanguard' },
  { deptId: 'shaopin', name: '电驴电磁膜·2#', gpa: 3.0, color: 0xffa634, role: 'vanguard' },
  { deptId: 'math', name: '电驴电磁膜·3#', gpa: 2.7, color: 0xff7eb3, role: 'vanguard' },
  { deptId: 'info', name: '电驴电磁膜·4#', gpa: 2.7, color: 0x9f74ff, role: 'vanguard' },
  { deptId: 'chem', name: '绕后力学大推膜·5#', gpa: 3.3, color: 0x52d68a, role: 'flanker' },
];

/**
 * 5-scooter V-formation: 4 EM vanguards in a forward chevron + 1 mechanics flanker trailing behind!
 */
export function computeSquadVFormationOffsets(): SquadFormationSlot[] {
  return [
    { lateral: -3.25, forward: 0.0, role: 'vanguard' },
    { lateral: -1.15, forward: 0.95, role: 'vanguard' },
    { lateral: 1.15, forward: 0.95, role: 'vanguard' },
    { lateral: 3.25, forward: 0.0, role: 'vanguard' },
    { lateral: 0.0, forward: -4.8, role: 'flanker' },
  ];
}

/**
 * Pure geometric solver for the sneaky 5th membrane's rear positioning:
 * Computes the exact billiards-shot point BEHIND the vanguard cluster along the vector
 * pointing toward the fleeing player so a single 《力学》大推 launches all 4 front membranes
 * straight into the player's face!
 */
export function computeFlankerBehindPoint(
  vanguardPositions: Array<{ x: number; z: number }>,
  playerPos: { x: number; z: number },
  behindDist = 4.6,
): {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  centroidX: number;
  centroidZ: number;
} {
  let cx = 0;
  let cz = 0;
  if (vanguardPositions.length > 0) {
    for (const p of vanguardPositions) {
      cx += p.x;
      cz += p.z;
    }
    cx /= vanguardPositions.length;
    cz /= vanguardPositions.length;
  } else {
    cx = playerPos.x;
    cz = playerPos.z - 6;
  }

  let dx = playerPos.x - cx;
  let dz = playerPos.z - cz;
  const len = Math.hypot(dx, dz);
  if (len > 0.001) {
    dx /= len;
    dz /= len;
  } else {
    dx = 0;
    dz = 1;
  }

  return {
    x: cx - dx * behindDist,
    z: cz - dz * behindDist,
    dirX: dx,
    dirZ: dz,
    centroidX: cx,
    centroidZ: cz,
  };
}

/**
 * Tactical 5-Membrane Squad AI ("哈哈艺术" USTC Signature Ambush):
 *  1. Five colorful membranes roar down the campus avenue riding e-bikes in V-formation
 *  2. Within ~20m, all 4 vanguard membranes ditch their scooters, whip out glowing blue
 *     《电磁学》 textbooks + cyan levitation rings, shoot upward, fast-glide right into
 *     the player's face, and simultaneously dive-pounce!
 *  3. Just as the player tries to sprint away, the 5th rear membrane ditches its scooter,
 *     curls into a spinning ball, rolls directly BEHIND the 4 front membranes relative to
 *     the player's escape direction, hoists glowing orange 《力学》, and unleashes a massive
 *     radial Mechanics Mega-Push — catapulting all 4 front membranes like glowing bowling
 *     balls right back into the player's face!
 */
export class MembraneSquadSystem {
  readonly squads: TacticalSquad[] = [];
  private readonly vfxGroup = new THREE.Group();
  private readonly coastingScooters: CoastingScooter[] = [];
  private readonly blastVfxs: MechanicsBlastVfx[] = [];
  private readonly terrain: TerrainSystem;
  private readonly materials: ToonMaterials;
  private readonly membranes: MembranePrototype;
  private readonly audio: AudioManager;
  private readonly models?: HighPolyModelMap;
  private waterPolys: Array<{ id: string; name: string; polygon: Point2[] }> = [];

  onNotify?: (msg: string) => void;

  constructor(
    scene: THREE.Scene,
    terrain: TerrainSystem,
    materials: ToonMaterials,
    membranes: MembranePrototype,
    audio: AudioManager,
    models?: HighPolyModelMap,
    waterPolys: Array<{ id: string; name: string; polygon: Point2[] }> = [],
  ) {
    this.terrain = terrain;
    this.materials = materials;
    this.membranes = membranes;
    this.audio = audio;
    this.models = models;
    this.waterPolys = waterPolys;
    this.vfxGroup.name = 'membrane-squad-vfx';
    scene.add(this.vfxGroup);
  }

  clear(): void {
    for (const sq of this.squads) {
      this.membranes.removeActorsBySquad(sq.id);
    }
    this.squads.length = 0;
    for (const sc of this.coastingScooters) {
      this.vfxGroup.remove(sc.mesh);
    }
    this.coastingScooters.length = 0;
    for (const fx of this.blastVfxs) {
      this.vfxGroup.remove(fx.group);
    }
    this.blastVfxs.length = 0;
  }

  /**
   * Spawns two iconic 5-membrane tactical squads patrolling open West & East campus avenues.
   */
  spawnDefaultCampusSquads(buildings: BuildingInstance[], difficultyScale = 1.0): void {
    this.clear();
    const findB = (id: string) => buildings.find((b) => b.id === id);

    // 1. West Campus Main Avenue (east of Teach 3A)
    const t3a = findB('teach3a');
    if (t3a) {
      const spot = this.findClearAvenueSpot(t3a.bbox.maxx + 18, t3a.bbox.maxz + 24);
      this.createSquad('squad_west_ave', '西区电驴突击五膜队', spot.x, spot.z, -Math.PI * 0.5, false, difficultyScale);
    }

    // 2. West Library Avenue
    const wLib = findB('west_library');
    if (wLib) {
      const spot = this.findClearAvenueSpot(wLib.bbox.cx + 24, wLib.bbox.maxz + 32);
      this.createSquad('squad_west_lib', '西图电驴五膜队', spot.x, spot.z, Math.PI * 0.5, false, difficultyScale);
    }

    // 3. Mid Campus Sports & Dorm Avenue
    const gym = findB('gym');
    if (gym) {
      const spot = this.findClearAvenueSpot(gym.bbox.cx - 26, gym.bbox.maxz + 28);
      this.createSquad('squad_mid_ave', '中区电驴五膜队', spot.x, spot.z, 0, false, difficultyScale);
    }

    // 4. East Campus Main Avenue (south of Teach 5 heading toward Guo Moruo Plaza)
    const t5 = findB('teach5');
    if (t5) {
      const spot = this.findClearAvenueSpot(t5.center.x - 14, t5.bbox.maxz + 44);
      this.createSquad('squad_east_ave', '东区电驴突击五膜队', spot.x, spot.z, 0, false, difficultyScale);
    }
  }

  /**
   * On-demand [T] ambush: spawns a fresh 5-membrane e-bike squad ~32m directly ahead
   * of the player, already roaring toward them in V-formation!
   */
  spawnAmbushInFrontOfPlayer(
    playerPos: THREE.Vector3,
    playerYaw: number,
    difficultyScale = 1.0,
  ): TacticalSquad {
    // Clean up any previous dynamic ambush squad so [T] can be replayed cleanly
    const existingIdx = this.squads.findIndex((s) => s.id === 'squad_ambush');
    if (existingIdx !== -1) {
      this.membranes.removeActorsBySquad('squad_ambush');
      this.squads.splice(existingIdx, 1);
    }

    const fwdX = -Math.sin(playerYaw);
    const fwdZ = -Math.cos(playerYaw);
    const rawX = playerPos.x + fwdX * 33;
    const rawZ = playerPos.z + fwdZ * 33;
    const spot = this.findClearAvenueSpot(rawX, rawZ);

    // Face directly back toward the player!
    const faceYaw = Math.atan2(playerPos.x - spot.x, playerPos.z - spot.z);
    const squad = this.createSquad(
      'squad_ambush',
      '五膜小电车特攻队',
      spot.x,
      spot.z,
      faceYaw,
      true,
      difficultyScale,
    );
    this.beginEbikeCharge(squad, playerPos);
    return squad;
  }

  private isInWater(x: number, z: number, pad = 3.2): boolean {
    for (const w of this.waterPolys) {
      if (w.polygon.length < 3) continue;
      if (polyContains(w.polygon, x, z)) return true;
      if (polyClosestOnBoundary(w.polygon, x, z).d2 < pad * pad) return true;
    }
    return false;
  }

  private findClearAvenueSpot(x: number, z: number): { x: number; z: number } {
    const ok = (tx: number, tz: number) =>
      !this.membranes.isInsideBuilding(tx, tz) &&
      !this.terrain.isInUnderpassCut(tx, tz, 6) &&
      !this.isInWater(tx, tz, 3.5);
    if (ok(x, z)) return { x, z };
    const radii = [6, 12, 18, 24, 32];
    for (const r of radii) {
      for (let a = 0; a < 12; a++) {
        const ang = (a / 12) * Math.PI * 2;
        const tx = x + Math.cos(ang) * r;
        const tz = z + Math.sin(ang) * r;
        if (ok(tx, tz)) return { x: tx, z: tz };
      }
    }
    return { x, z };
  }

  private createSquad(
    id: string,
    label: string,
    centerX: number,
    centerZ: number,
    facingYaw: number,
    isAmbush: boolean,
    difficultyScale: number,
  ): TacticalSquad {
    const slots = computeSquadVFormationOffsets();
    const fwdX = Math.sin(facingYaw);
    const fwdZ = Math.cos(facingYaw);
    const rightX = Math.cos(facingYaw);
    const rightZ = -Math.sin(facingYaw);

    const members: SquadMemberVisuals[] = [];

    slots.forEach((slot, idx) => {
      const spec = SQUAD_ROSTER[idx];
      const wx = centerX + rightX * slot.lateral + fwdX * slot.forward;
      const wz = centerZ + rightZ * slot.lateral + fwdZ * slot.forward;
      const wy = this.terrain.heightAt(wx, wz);

      const actor = this.membranes.spawnActor({
        id: `${id}_m${idx}`,
        name: spec.name,
        deptId: spec.deptId,
        gpa: spec.gpa,
        x: wx,
        y: wy,
        z: wz,
        color: spec.color,
        scale: slot.role === 'flanker' ? 1.18 : 1.04,
        hp: Math.round((slot.role === 'flanker' ? 115 : 85) * difficultyScale),
        isBoss: false,
        isFloatingBoss: false,
        speedMult: 1.25,
        jumpMult: 1.15,
        defeated: false,
        squadId: id,
        squadControlled: true,
      });
      actor.yaw = facingYaw;
      actor.group.rotation.y = facingYaw;

      const ebikeMount = this.createMountedEbike(actor.bodyColorHex);
      actor.group.add(ebikeMount);

      let emBook: THREE.Group | null = null;
      let emRingGroup: THREE.Group | null = null;
      let mechBook: THREE.Group | null = null;
      let mechChargeRing: THREE.Mesh | null = null;
      let pushAuraRing: THREE.Mesh | null = null;

      if (slot.role === 'vanguard') {
        emBook = this.createAnimeTextbook('em');
        emBook.position.set(0, 1.38, 0.78);
        emBook.visible = false;
        actor.group.add(emBook);

        emRingGroup = this.createEmLevitationRings();
        emRingGroup.position.set(0, 0.14, 0);
        emRingGroup.visible = false;
        actor.group.add(emRingGroup);

        pushAuraRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.95, 0.085, 8, 22),
          new THREE.MeshBasicMaterial({
            color: 0xff8a24,
            transparent: true,
            opacity: 0.88,
          }),
        );
        pushAuraRing.position.set(0, 0.8, 0.1);
        pushAuraRing.visible = false;
        actor.group.add(pushAuraRing);
      } else {
        mechBook = this.createAnimeTextbook('mech');
        mechBook.position.set(0, 1.65, 0.65);
        mechBook.visible = false;
        actor.group.add(mechBook);

        const chargeGeo = new THREE.RingGeometry(0.95, 1.28, 28);
        chargeGeo.rotateX(-Math.PI * 0.5);
        mechChargeRing = new THREE.Mesh(
          chargeGeo,
          new THREE.MeshBasicMaterial({
            color: 0xff8224,
            transparent: true,
            opacity: 0.85,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        mechChargeRing.position.set(0, 0.14, 0);
        mechChargeRing.visible = false;
        actor.group.add(mechChargeRing);
      }

      const member: SquadMemberVisuals = {
        actor,
        role: slot.role,
        slotIndex: idx,
        ebikeMount,
        emBook,
        emRingGroup,
        mechBook,
        mechChargeRing,
        pushAuraRing,
        ridingEbike: true,
        pounceDelay: idx * 0.055,
        pounced: false,
        pushedBowling: false,
        rollAngle: 0,
      };
      this.applyEbikeRidingPose(member, 0);
      members.push(member);
    });

    const squad: TacticalSquad = {
      id,
      label,
      isAmbush,
      homeX: centerX,
      homeZ: centerZ,
      phase: 'standby',
      phaseTimer: 0,
      cooldownTimer: 0,
      chargeDir: new THREE.Vector3(fwdX, 0, fwdZ),
      members,
      flankerBehindTarget: new THREE.Vector3(centerX, 0, centerZ),
      flankerArcSign: 1,
      pushVector: new THREE.Vector3(fwdX, 0, fwdZ),
      mechPushFired: false,
    };

    this.squads.push(squad);
    return squad;
  }

  private createMountedEbike(accentHex: number): THREE.Group {
    const holder = new THREE.Group();
    const template = this.models?.get('ebike_campus');
    if (template) {
      const bike = template.clone(true);
      // ebike_campus.glb faces +X with CushionSeat at (-0.38, 0.84, 0).
      // Rotating -90 deg around Y makes it face +Z (matching membrane forward!),
      // and shifting +0.36 along Z aligns the cushion seat directly beneath the orb!
      bike.rotation.y = -Math.PI * 0.5;
      bike.position.set(0, 0, 0.36);
      bike.scale.setScalar(1.06);
      bike.traverse((ch) => {
        if (!(ch instanceof THREE.Mesh)) return;
        ch.castShadow = ch.name.includes('Body') || ch.name.includes('Shield') || ch.name.includes('Seat');
        ch.receiveShadow = true;
        if (
          (ch.name.includes('Accent') || ch.name.includes('FrontAccent') || ch.name.includes('RearAccent')) &&
          ch.material instanceof THREE.MeshToonMaterial
        ) {
          const mat = ch.material.clone();
          mat.color.setHex(accentHex);
          ch.material = mat;
        }
      });
      holder.add(bike);
    } else {
      // Headless/unit-test fallback scooter silhouette
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.45, 0.52, 1.35),
        this.materials.getToon(accentHex),
      );
      body.position.set(0, 0.42, 0.25);
      holder.add(body);
    }

    // Crisp bright anime headlight beam cone projecting forward (+Z)
    const beamGeo = new THREE.ConeGeometry(0.36, 2.1, 10, 1, true);
    beamGeo.rotateX(-Math.PI * 0.5);
    beamGeo.translate(0, 0.88, 1.98);
    const beam = new THREE.Mesh(
      beamGeo,
      new THREE.MeshBasicMaterial({
        color: 0xfff5b8,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    holder.add(beam);
    return holder;
  }

  private createAnimeTextbook(kind: 'em' | 'mech'): THREE.Group {
    const g = new THREE.Group();
    const isEm = kind === 'em';
    const coverHex = isEm ? 0x268cff : 0xff7620;
    const glowHex = isEm ? 0x56c6ff : 0xffa838;
    const emblemHex = isEm ? 0xffe85c : 0xfff3a8;

    const coverGeo = new THREE.BoxGeometry(0.48, 0.085, 0.64);
    const cover = new THREE.Mesh(
      coverGeo,
      this.materials.getToon(coverHex, { emissive: glowHex, emissiveIntensity: 0.45 }),
    );
    this.materials.addOutline(cover, 20);
    g.add(cover);

    // Crisp white textbook pages slightly protruding on fore-edge
    const pages = new THREE.Mesh(
      new THREE.BoxGeometry(0.44, 0.064, 0.60),
      this.materials.getToon(0xfaf8f0),
    );
    pages.position.set(0.03, 0, 0);
    g.add(pages);

    // Subject cover emblem: lightning chevron for 《电磁学》, vector starburst for 《力学》
    if (isEm) {
      const bolt1 = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.02, 0.28),
        new THREE.MeshBasicMaterial({ color: emblemHex }),
      );
      bolt1.position.set(-0.04, 0.052, -0.06);
      bolt1.rotation.y = 0.42;
      g.add(bolt1);
      const bolt2 = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.02, 0.28),
        new THREE.MeshBasicMaterial({ color: emblemHex }),
      );
      bolt2.position.set(0.04, 0.052, 0.07);
      bolt2.rotation.y = 0.42;
      g.add(bolt2);
    } else {
      const gear = new THREE.Mesh(
        new THREE.TorusGeometry(0.12, 0.032, 6, 8),
        new THREE.MeshBasicMaterial({ color: emblemHex }),
      );
      gear.rotation.x = Math.PI * 0.5;
      gear.position.set(0, 0.052, 0);
      g.add(gear);
    }

    g.rotation.x = 0.65;
    return g;
  }

  private createEmLevitationRings(): THREE.Group {
    const g = new THREE.Group();
    const outer = new THREE.Mesh(
      new THREE.TorusGeometry(0.92, 0.055, 8, 24),
      new THREE.MeshBasicMaterial({
        color: 0x48caff,
        transparent: true,
        opacity: 0.88,
      }),
    );
    outer.rotation.x = Math.PI * 0.5;
    g.add(outer);

    const inner = new THREE.Mesh(
      new THREE.TorusGeometry(0.58, 0.04, 6, 18),
      new THREE.MeshBasicMaterial({
        color: 0xc2f2ff,
        transparent: true,
        opacity: 0.92,
      }),
    );
    inner.rotation.x = Math.PI * 0.5;
    inner.position.y = -0.06;
    g.add(inner);

    return g;
  }

  private ditchEbike(member: SquadMemberVisuals, vx: number, vz: number): void {
    if (!member.ridingEbike) return;
    member.ridingEbike = false;
    let ghostBike: THREE.Group;
    if (member.ebikeMount) {
      // Reuse the mounted e-bike directly (zero extra GLB clone / zero draw-call spike!)
      member.actor.group.remove(member.ebikeMount);
      ghostBike = member.ebikeMount;
      member.ebikeMount = null;
    } else {
      ghostBike = this.createMountedEbike(member.actor.bodyColorHex);
    }

    const groundY = this.terrain.heightAt(member.actor.pos.x, member.actor.pos.z);
    ghostBike.visible = true;
    ghostBike.scale.setScalar(1);
    ghostBike.position.set(member.actor.pos.x, groundY, member.actor.pos.z);
    ghostBike.rotation.set(0, member.actor.yaw, 0);
    this.vfxGroup.add(ghostBike);

    // Slight outward veer so ditched scooters scatter dramatically to both sides!
    const veerSign = member.slotIndex % 2 === 0 ? -1 : 1;
    const sideX = Math.cos(member.actor.yaw) * veerSign * 2.2;
    const sideZ = -Math.sin(member.actor.yaw) * veerSign * 2.2;

    this.coastingScooters.push({
      mesh: ghostBike,
      pos: new THREE.Vector3(member.actor.pos.x, groundY, member.actor.pos.z),
      vel: new THREE.Vector3(vx * 0.72 + sideX, 0, vz * 0.72 + sideZ),
      yaw: member.actor.yaw,
      tipSign: veerSign,
      tipAngle: 0,
      life: 4.0,
      maxLife: 4.0,
    });
  }

  private spawnMechanicsBlastVfx(origin: THREE.Vector3, dirX: number, dirZ: number): void {
    const group = new THREE.Group();
    const gy = this.terrain.heightAt(origin.x, origin.z);
    group.position.set(origin.x, gy + 0.45, origin.z);
    const yaw = Math.atan2(dirX, dirZ);
    group.rotation.y = yaw;

    // Massive golden-orange radial shockwave ring
    const ringGeo = new THREE.RingGeometry(0.8, 1.55, 32);
    ringGeo.rotateX(-Math.PI * 0.5);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff8c24,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    group.add(ring);

    // Directional anime propulsion shock-cone flaring outward from Member 4 through the 4 vanguards!
    const coneGeo = new THREE.ConeGeometry(3.4, 9.5, 18, 1, true);
    coneGeo.rotateX(-Math.PI * 0.5);
    coneGeo.translate(0, 0.7, 4.75);
    const cone = new THREE.Mesh(
      coneGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffb84d,
        transparent: true,
        opacity: 0.52,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    group.add(cone);

    this.vfxGroup.add(group);
    this.blastVfxs.push({
      group,
      ring,
      cone,
      life: 0.72,
      maxLife: 0.72,
    });
  }

  private applyEbikeRidingPose(member: SquadMemberVisuals, elapsed: number): void {
    const a = member.actor;
    const bounce = Math.sin(elapsed * 22 + a.phase) * 0.03;
    // Perched adorably on top of the scooter's Y=0.84 cushion seat leaning eagerly forward!
    this.membranes.setOrbPose(
      a,
      0.24,
      0,
      1.02,
      0.96,
      1.02,
      -0.78 + bounce,
      -0.12,
      -0.78 - bounce,
      0.12,
      0.82 + bounce,
    );
  }

  private beginEbikeCharge(squad: TacticalSquad, playerPos: THREE.Vector3): void {
    squad.phase = 'ebike_charge';
    squad.phaseTimer = 0;
    squad.mechPushFired = false;

    const lead = this.getSquadCenter(squad);
    squad.chargeDir.set(playerPos.x - lead.x, 0, playerPos.z - lead.z);
    if (squad.chargeDir.lengthSq() < 0.01) squad.chargeDir.set(0, 0, 1);
    squad.chargeDir.normalize();

    for (const m of squad.members) {
      if (m.actor.defeated) continue;
      if (!m.ebikeMount) {
        m.ebikeMount = this.createMountedEbike(m.actor.bodyColorHex);
        m.actor.group.add(m.ebikeMount);
      }
      m.ridingEbike = true;
      m.pounced = false;
      m.pushedBowling = false;
      m.actor.worshipHitDelivered = false;
      m.ebikeMount.visible = true;
      if (m.emBook) m.emBook.visible = false;
      if (m.emRingGroup) m.emRingGroup.visible = false;
      if (m.mechBook) m.mechBook.visible = false;
      if (m.mechChargeRing) m.mechChargeRing.visible = false;
      if (m.pushAuraRing) m.pushAuraRing.visible = false;
    }

    this.audio.playSquadHorn();
    this.onNotify?.('🛵 警告！五人膜小队骑着小电车向你高速冲锋而来！');
  }

  private getSquadCenter(squad: TacticalSquad): THREE.Vector3 {
    let x = 0;
    let z = 0;
    let n = 0;
    for (const m of squad.members) {
      if (m.actor.defeated) continue;
      x += m.actor.pos.x;
      z += m.actor.pos.z;
      n++;
    }
    if (n === 0) return new THREE.Vector3(squad.homeX, 0, squad.homeZ);
    return new THREE.Vector3(x / n, 0, z / n);
  }

  private getAliveVanguards(squad: TacticalSquad): SquadMemberVisuals[] {
    return squad.members.filter((m) => m.role === 'vanguard' && !m.actor.defeated);
  }

  private getFlanker(squad: TacticalSquad): SquadMemberVisuals | null {
    const f = squad.members.find((m) => m.role === 'flanker');
    return f && !f.actor.defeated ? f : null;
  }

  update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    emFieldActive: boolean,
  ): void {
    // 1. Update ditched coasting scooters
    for (let i = this.coastingScooters.length - 1; i >= 0; i--) {
      const sc = this.coastingScooters[i];
      sc.life -= dt;
      sc.pos.x += sc.vel.x * dt;
      sc.pos.z += sc.vel.z * dt;
      sc.vel.multiplyScalar(Math.max(0, 1 - 1.9 * dt));
      sc.pos.y = this.terrain.heightAt(sc.pos.x, sc.pos.z);

      // Tip smoothly sideways as speed drops!
      const speed = Math.hypot(sc.vel.x, sc.vel.z);
      const targetTip = speed < 4.5 ? sc.tipSign * 1.15 : sc.tipSign * 0.22;
      sc.tipAngle = THREE.MathUtils.lerp(sc.tipAngle, targetTip, Math.min(1, dt * 4.2));
      sc.mesh.position.set(sc.pos.x, sc.pos.y + Math.abs(Math.sin(sc.tipAngle)) * 0.14, sc.pos.z);
      sc.mesh.rotation.set(0, sc.yaw, sc.tipAngle);

      if (sc.life < 0.75) {
        sc.mesh.scale.setScalar(Math.max(0.02, sc.life / 0.75));
      }
      if (sc.life <= 0) {
        this.vfxGroup.remove(sc.mesh);
        this.coastingScooters.splice(i, 1);
      }
    }

    // 2. Update Mechanics Mega-Push expanding shockwave & thrust cone VFX
    for (let i = this.blastVfxs.length - 1; i >= 0; i--) {
      const fx = this.blastVfxs[i];
      fx.life -= dt;
      const p = 1 - Math.max(0, fx.life / fx.maxLife);
      const ringScale = 1.0 + p * 11.5;
      fx.ring.scale.setScalar(ringScale);
      (fx.ring.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.92;
      fx.cone.scale.set(1 + p * 1.4, 1 + p * 1.4, 1 + p * 0.85);
      (fx.cone.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.56;
      if (fx.life <= 0) {
        this.vfxGroup.remove(fx.group);
        this.blastVfxs.splice(i, 1);
      }
    }

    // 3. Update every tactical squad!
    for (const squad of this.squads) {
      // Ensure defeated members immediately hide squad props & ditch bikes cleanly
      for (const m of squad.members) {
        if (m.actor.defeated) {
          if (m.ridingEbike) this.ditchEbike(m, 0, 0);
          if (m.ebikeMount) m.ebikeMount.visible = false;
          if (m.emBook) m.emBook.visible = false;
          if (m.emRingGroup) m.emRingGroup.visible = false;
          if (m.mechBook) m.mechBook.visible = false;
          if (m.mechChargeRing) m.mechChargeRing.visible = false;
          if (m.pushAuraRing) m.pushAuraRing.visible = false;
        }
      }

      const alive = squad.members.filter((m) => !m.actor.defeated);
      if (alive.length === 0) {
        squad.phase = 'cooldown';
        squad.cooldownTimer = 999;
        continue;
      }

      squad.phaseTimer += dt;
      const slots = computeSquadVFormationOffsets();

      if (squad.phase === 'standby') {
        const center = this.getSquadCenter(squad);
        const dist = Math.hypot(playerPos.x - center.x, playerPos.z - center.z);
        for (const m of alive) {
          if (m.actor.linearFrozenTimer > 0) continue;
          const gy = this.membranes.groundHeightForActor(m.actor.pos.x, m.actor.pos.z, m.actor.baseScale);
          m.actor.pos.y = gy;
          if (dist < 62) {
            m.actor.yaw = Math.atan2(playerPos.x - m.actor.pos.x, playerPos.z - m.actor.pos.z);
          }
          this.applyEbikeRidingPose(m, elapsed * 0.45);
          m.actor.group.position.copy(m.actor.pos);
          m.actor.group.rotation.y = m.actor.yaw;
        }
        if (dist < 42) {
          this.beginEbikeCharge(squad, playerPos);
        }
        continue;
      }

      if (squad.phase === 'ebike_charge') {
        const center = this.getSquadCenter(squad);
        const toPlayerX = playerPos.x - center.x;
        const toPlayerZ = playerPos.z - center.z;
        const distToPlayer = Math.hypot(toPlayerX, toPlayerZ);

        if (distToPlayer > 0.1) {
          const desX = toPlayerX / distToPlayer;
          const desZ = toPlayerZ / distToPlayer;
          squad.chargeDir.x = THREE.MathUtils.lerp(squad.chargeDir.x, desX, Math.min(1, dt * 3.4));
          squad.chargeDir.z = THREE.MathUtils.lerp(squad.chargeDir.z, desZ, Math.min(1, dt * 3.4));
          squad.chargeDir.normalize();
        }

        const fwdX = squad.chargeDir.x;
        const fwdZ = squad.chargeDir.z;
        const rightX = fwdZ;
        const rightZ = -fwdX;
        const chargeSpeed = 14.2;

        // Advance squad virtual anchor straight toward player
        const nextAnchorX = center.x + fwdX * chargeSpeed * dt;
        const nextAnchorZ = center.z + fwdZ * chargeSpeed * dt;

        let minVanguardDist = Infinity;
        for (const m of alive) {
          if (m.actor.linearFrozenTimer > 0) continue;
          const slot = slots[m.slotIndex];
          const targetX = nextAnchorX + rightX * slot.lateral + fwdX * slot.forward;
          const targetZ = nextAnchorZ + rightZ * slot.lateral + fwdZ * slot.forward;
          const stepX = THREE.MathUtils.lerp(m.actor.pos.x, targetX, Math.min(1, dt * 5.2));
          const stepZ = THREE.MathUtils.lerp(m.actor.pos.z, targetZ, Math.min(1, dt * 5.2));

          if (!this.membranes.isInsideBuilding(stepX, stepZ)) {
            m.actor.pos.x = stepX;
            m.actor.pos.z = stepZ;
          }
          m.actor.pos.y = this.membranes.groundHeightForActor(m.actor.pos.x, m.actor.pos.z, m.actor.baseScale);
          m.actor.yaw = Math.atan2(fwdX, fwdZ);
          this.applyEbikeRidingPose(m, elapsed);
          m.actor.group.position.copy(m.actor.pos);
          m.actor.group.rotation.y = m.actor.yaw;

          if (m.role === 'vanguard') {
            minVanguardDist = Math.min(
              minVanguardDist,
              Math.hypot(playerPos.x - m.actor.pos.x, playerPos.z - m.actor.pos.z),
            );
          }
        }

        // Within 19.5m (or 2.6s): DITCH SCOOTERS & LAUNCH WITH 《电磁学》!!
        if (minVanguardDist < 19.5 || squad.phaseTimer > 2.6) {
          squad.phase = 'em_takeoff';
          squad.phaseTimer = 0;
          const vanguards = this.getAliveVanguards(squad);
          for (const v of vanguards) {
            this.ditchEbike(v, fwdX * chargeSpeed, fwdZ * chargeSpeed);
            if (v.emBook) v.emBook.visible = true;
            if (v.emRingGroup) v.emRingGroup.visible = true;
            v.actor.vel.set(fwdX * 5.5, 9.2, fwdZ * 5.5);
          }
          this.audio.playSkillCast('electromagnetism');
          this.onNotify?.('⚡ 五膜人手一本《电磁学》原地起飞！正在极速滑向你脸上！');
        }
        continue;
      }

      if (squad.phase === 'em_takeoff') {
        const vanguards = this.getAliveVanguards(squad);
        for (const v of vanguards) {
          if (v.actor.linearFrozenTimer > 0) continue;
          const gy = this.membranes.groundHeightForActor(v.actor.pos.x, v.actor.pos.z, v.actor.baseScale);
          const targetY = gy + 4.1;
          v.actor.pos.y = THREE.MathUtils.lerp(v.actor.pos.y, targetY, Math.min(1, dt * 6.5));
          const dx = playerPos.x - v.actor.pos.x;
          const dz = playerPos.z - v.actor.pos.z;
          v.actor.yaw = Math.atan2(dx, dz);

          // Joyful cheering takeoff pose with 《电磁学》 raised & cyan levitation ring spinning!
          this.membranes.setOrbPose(v.actor, -0.26, 0, 0.96, 1.08, 0.96, -1.04, -0.2, -1.04, 0.2, 0.08);
          if (v.emRingGroup) {
            v.emRingGroup.rotation.y += dt * 11;
          }
          if (v.emBook) {
            v.emBook.position.set(0, 1.5 + Math.sin(elapsed * 18) * 0.06, 0.78);
            v.emBook.rotation.x = 0.55;
          }
          v.actor.group.position.copy(v.actor.pos);
          v.actor.group.rotation.y = v.actor.yaw;
        }

        // Flanker #5 stays poised on scooter ~15m behind observing!
        const flanker = this.getFlanker(squad);
        if (flanker && flanker.actor.linearFrozenTimer <= 0) {
          flanker.actor.pos.y = this.membranes.groundHeightForActor(
            flanker.actor.pos.x,
            flanker.actor.pos.z,
            flanker.actor.baseScale,
          );
          flanker.actor.yaw = Math.atan2(
            playerPos.x - flanker.actor.pos.x,
            playerPos.z - flanker.actor.pos.z,
          );
          this.applyEbikeRidingPose(flanker, elapsed * 0.6);
          flanker.actor.group.position.copy(flanker.actor.pos);
          flanker.actor.group.rotation.y = flanker.actor.yaw;
        }

        if (squad.phaseTimer >= 0.58) {
          squad.phase = 'em_glide';
          squad.phaseTimer = 0;
        }
        continue;
      }

      if (squad.phase === 'em_glide') {
        const vanguards = this.getAliveVanguards(squad);
        let minDist = Infinity;

        for (const v of vanguards) {
          if (v.actor.linearFrozenTimer > 0) continue;
          const dx = playerPos.x - v.actor.pos.x;
          const dz = playerPos.z - v.actor.pos.z;
          const dist = Math.hypot(dx, dz);
          minDist = Math.min(minDist, dist);

          const dirX = dx / Math.max(0.05, dist);
          const dirZ = dz / Math.max(0.05, dist);
          const sideX = dirZ;
          const sideZ = -dirX;
          // Converging fan spread right toward the player's face!
          const spreadFactor = THREE.MathUtils.clamp((dist - 5) / 14, 0.15, 1.0);
          const lat = (v.slotIndex - 1.5) * 1.15 * spreadFactor;
          const aimX = playerPos.x + sideX * lat - v.actor.pos.x;
          const aimZ = playerPos.z + sideZ * lat - v.actor.pos.z;
          const aimLen = Math.max(0.05, Math.hypot(aimX, aimZ));

          const glideSpd = 19.5;
          let moveX = (aimX / aimLen) * glideSpd;
          let moveZ = (aimZ / aimLen) * glideSpd;

          // Respect player's [4] 《电磁》 3.7 Lorentz Deflection Field!
          if (emFieldActive && dist < 9.5) {
            moveX = -dirX * 12 + sideX * (v.slotIndex % 2 === 0 ? 10 : -10);
            moveZ = -dirZ * 12 + sideZ * (v.slotIndex % 2 === 0 ? 10 : -10);
          }

          const nx = v.actor.pos.x + moveX * dt;
          const nz = v.actor.pos.z + moveZ * dt;
          if (!this.membranes.isInsideBuilding(nx, nz)) {
            v.actor.pos.x = nx;
            v.actor.pos.z = nz;
          }
          const gy = this.membranes.groundHeightForActor(v.actor.pos.x, v.actor.pos.z, v.actor.baseScale);
          const glideH = THREE.MathUtils.lerp(4.0, 2.5, THREE.MathUtils.clamp(squad.phaseTimer / 0.85, 0, 1));
          v.actor.pos.y = THREE.MathUtils.lerp(v.actor.pos.y, gy + glideH, Math.min(1, dt * 8));
          v.actor.yaw = Math.atan2(dirX, dirZ);

          // Aerodynamic forward EM glide pose!
          this.membranes.setOrbPose(v.actor, 0.56, 0, 1.04, 0.92, 1.08, -0.95, -0.18, -0.95, 0.18, 0.08);
          if (v.emRingGroup) v.emRingGroup.rotation.y += dt * 16;
          if (v.emBook) {
            v.emBook.position.set(0, 1.28, 0.92);
            v.emBook.rotation.x = 0.95;
          }
          v.actor.group.position.copy(v.actor.pos);
          v.actor.group.rotation.y = v.actor.yaw;
        }

        // Flanker #5 eases forward slightly to stay ~13m behind vanguards
        const flanker = this.getFlanker(squad);
        if (flanker && flanker.actor.linearFrozenTimer <= 0) {
          const dx = playerPos.x - flanker.actor.pos.x;
          const dz = playerPos.z - flanker.actor.pos.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 14.5) {
            const nx = flanker.actor.pos.x + (dx / dist) * 7.5 * dt;
            const nz = flanker.actor.pos.z + (dz / dist) * 7.5 * dt;
            if (!this.membranes.isInsideBuilding(nx, nz)) {
              flanker.actor.pos.x = nx;
              flanker.actor.pos.z = nz;
            }
          }
          flanker.actor.pos.y = this.membranes.groundHeightForActor(
            flanker.actor.pos.x,
            flanker.actor.pos.z,
            flanker.actor.baseScale,
          );
          flanker.actor.yaw = Math.atan2(dx, dz);
          this.applyEbikeRidingPose(flanker, elapsed * 0.9);
          flanker.actor.group.position.copy(flanker.actor.pos);
          flanker.actor.group.rotation.y = flanker.actor.yaw;
        }

        if (minDist < 7.2 || squad.phaseTimer >= 1.1) {
          squad.phase = 'swarm_pounce';
          squad.phaseTimer = 0;
          for (const v of vanguards) {
            v.pounced = false;
            v.actor.worshipHitDelivered = false;
          }
        }
        continue;
      }

      if (squad.phase === 'swarm_pounce') {
        const vanguards = this.getAliveVanguards(squad);
        let allLanded = true;

        for (const v of vanguards) {
          if (v.actor.linearFrozenTimer > 0) continue;
          const gy = this.membranes.groundHeightForActor(v.actor.pos.x, v.actor.pos.z, v.actor.baseScale);

          if (!v.pounced && squad.phaseTimer >= v.pounceDelay) {
            v.pounced = true;
            if (v.emRingGroup) v.emRingGroup.visible = false;
            if (v.emBook) v.emBook.visible = false;
            const dx = playerPos.x - v.actor.pos.x;
            const dz = playerPos.z - v.actor.pos.z;
            const dist = Math.max(0.2, Math.hypot(dx, dz));
            const lungeSpd = THREE.MathUtils.clamp(dist * 1.65, 8.5, 16.5);
            v.actor.vel.set((dx / dist) * lungeSpd, 2.4, (dz / dist) * lungeSpd);
          }

          if (v.pounced) {
            // Apply gravity & forward pounce motion
            v.actor.vel.y -= 21.0 * dt;
            const nx = v.actor.pos.x + v.actor.vel.x * dt;
            const nz = v.actor.pos.z + v.actor.vel.z * dt;
            if (!this.membranes.isInsideBuilding(nx, nz)) {
              v.actor.pos.x = nx;
              v.actor.pos.z = nz;
            }
            v.actor.pos.y += v.actor.vel.y * dt;

            if (v.actor.pos.y <= gy) {
              v.actor.pos.y = gy;
              v.actor.vel.y = 0;
              v.actor.vel.x *= Math.max(0, 1 - 6.5 * dt);
              v.actor.vel.z *= Math.max(0, 1 - 6.5 * dt);
              // Plump kowtow landing squish!
              this.membranes.setOrbPose(v.actor, 1.16, 0, 1.12, 0.78, 1.1, -0.58, 0.24, -0.58, -0.24, 0.05);
            } else {
              allLanded = false;
              // Mid-air dive-pounce!
              this.membranes.setOrbPose(v.actor, 1.05, 0, 1.06, 0.86, 1.1, -0.56, 0.22, -0.56, -0.22, 0.04);
              this.tryDeliverSquadWorshipHit(v.actor, playerPos);
            }
          } else {
            allLanded = false;
          }
          v.actor.group.position.copy(v.actor.pos);
          v.actor.group.rotation.y = v.actor.yaw;
        }

        // Once the 4 vanguards slam down (or 0.85s passes), LAUNCH PHASE 4: FLANKER ROLL + MECHANICS MEGA-PUSH!!
        if ((allLanded && squad.phaseTimer > 0.45) || squad.phaseTimer >= 1.05) {
          const flanker = this.getFlanker(squad);
          if (flanker && flanker.actor.linearFrozenTimer <= 0 && vanguards.length > 0) {
            squad.phase = 'flanker_roll';
            squad.phaseTimer = 0;
            // Flanker #5 ditches its scooter and curls into a high-speed rolling ball!
            this.ditchEbike(flanker, 3.0 * Math.sin(flanker.actor.yaw), 3.0 * Math.cos(flanker.actor.yaw));
            flanker.rollAngle = 0;
            const behind = computeFlankerBehindPoint(
              vanguards.map((v) => v.actor.pos),
              playerPos,
              4.4,
            );
            squad.flankerBehindTarget.set(behind.x, 0, behind.z);
            // Choose left or right flanking arc depending on which side avoids the player
            const cross =
              (flanker.actor.pos.x - behind.centroidX) * behind.dirZ -
              (flanker.actor.pos.z - behind.centroidZ) * behind.dirX;
            squad.flankerArcSign = cross >= 0 ? 1 : -1;
          } else {
            squad.phase = 'cooldown';
            squad.cooldownTimer = 16;
          }
        }
        continue;
      }

      if (squad.phase === 'flanker_roll') {
        const vanguards = this.getAliveVanguards(squad);
        const flanker = this.getFlanker(squad);

        // Keep vanguards clustered in recovering kowtow pose facing player
        for (const v of vanguards) {
          if (v.actor.linearFrozenTimer > 0) continue;
          const gy = this.membranes.groundHeightForActor(v.actor.pos.x, v.actor.pos.z, v.actor.baseScale);
          v.actor.pos.y = gy;
          v.actor.yaw = Math.atan2(playerPos.x - v.actor.pos.x, playerPos.z - v.actor.pos.z);
          this.membranes.applyWorshipCyclePose(v.actor, 0.72 + Math.sin(elapsed * 4 + v.actor.phase) * 0.06);
          v.actor.group.position.copy(v.actor.pos);
          v.actor.group.rotation.y = v.actor.yaw;
        }

        if (!flanker || flanker.actor.linearFrozenTimer > 0 || vanguards.length === 0) {
          if (flanker && flanker.actor.linearFrozenTimer > 0) {
            this.onNotify?.('★ 线性变换冻结了殿后膜，成功打断《力学》大推配合！');
          }
          squad.phase = 'cooldown';
          squad.cooldownTimer = 16;
          continue;
        }

        // Continuously recompute behind-point as the player tries to run away!!
        const behind = computeFlankerBehindPoint(
          vanguards.map((v) => v.actor.pos),
          playerPos,
          4.4,
        );
        squad.flankerBehindTarget.set(behind.x, 0, behind.z);

        const toTargetX = behind.x - flanker.actor.pos.x;
        const toTargetZ = behind.z - flanker.actor.pos.z;
        const distTarget = Math.hypot(toTargetX, toTargetZ);

        // High-speed comedic rolling-ball motion around behind the 4 vanguards!
        const rollSpeed = 21.5;
        if (distTarget > 0.2) {
          let moveX = toTargetX / distTarget;
          let moveZ = toTargetZ / distTarget;
          // Gentle sideways swing if the straight line crosses close to the player
          const flankDistPlayer = Math.hypot(
            playerPos.x - flanker.actor.pos.x,
            playerPos.z - flanker.actor.pos.z,
          );
          if (flankDistPlayer < 5.5 && distTarget > 3.0) {
            moveX += behind.dirZ * squad.flankerArcSign * 0.55;
            moveZ -= behind.dirX * squad.flankerArcSign * 0.55;
            const ml = Math.hypot(moveX, moveZ);
            moveX /= ml;
            moveZ /= ml;
          }
          const step = Math.min(distTarget, rollSpeed * dt);
          const nx = flanker.actor.pos.x + moveX * step;
          const nz = flanker.actor.pos.z + moveZ * step;
          if (!this.membranes.isInsideBuilding(nx, nz)) {
            flanker.actor.pos.x = nx;
            flanker.actor.pos.z = nz;
          }
          flanker.actor.yaw = Math.atan2(moveX, moveZ);
        }

        flanker.actor.pos.y = this.membranes.groundHeightForActor(
          flanker.actor.pos.x,
          flanker.actor.pos.z,
          flanker.actor.baseScale,
        );
        // Spinning bowling-ball roll strictly ABOVE ground!
        flanker.rollAngle += 18.0 * dt;
        flanker.actor.bodyPivot.rotation.set(flanker.rollAngle, 0, 0);
        flanker.actor.bodyPivot.scale.set(1.06, 0.94, 0.98);
        flanker.actor.bodyPivot.position.y = 0.78;
        flanker.actor.group.position.copy(flanker.actor.pos);
        flanker.actor.group.rotation.y = flanker.actor.yaw;

        if (distTarget <= 1.65 || squad.phaseTimer >= 1.15) {
          squad.phase = 'mech_windup';
          squad.phaseTimer = 0;
          squad.pushVector.set(behind.dirX, 0, behind.dirZ);
          if (flanker.mechBook) flanker.mechBook.visible = true;
          if (flanker.mechChargeRing) flanker.mechChargeRing.visible = true;
          this.onNotify?.('💥 艺术！后排膜滚到背后掏出《力学》蓄力大推——快躲开！！');
        }
        continue;
      }

      if (squad.phase === 'mech_windup') {
        const vanguards = this.getAliveVanguards(squad);
        const flanker = this.getFlanker(squad);

        if (!flanker || flanker.actor.linearFrozenTimer > 0 || vanguards.length === 0) {
          if (flanker?.mechBook) flanker.mechBook.visible = false;
          if (flanker?.mechChargeRing) flanker.mechChargeRing.visible = false;
          squad.phase = 'cooldown';
          squad.cooldownTimer = 16;
          continue;
        }

        // Re-lock aim right through the 4 front membranes toward the fleeing player!
        const behind = computeFlankerBehindPoint(
          vanguards.map((v) => v.actor.pos),
          playerPos,
          4.4,
        );
        squad.pushVector.set(behind.dirX, 0, behind.dirZ);
        flanker.actor.yaw = Math.atan2(behind.dirX, behind.dirZ);
        flanker.actor.pos.y = this.membranes.groundHeightForActor(
          flanker.actor.pos.x,
          flanker.actor.pos.z,
          flanker.actor.baseScale,
        );

        // Dramatic windup crouch hoisting glowing orange 《力学》 book!
        const w = Math.min(1, squad.phaseTimer / 0.36);
        this.membranes.setOrbPose(
          flanker.actor,
          -0.34,
          0,
          1.08 + w * 0.08,
          0.9 - w * 0.08,
          1.08 + w * 0.08,
          -1.12,
          -0.18,
          -1.12,
          0.18,
          0.05,
        );
        if (flanker.mechChargeRing) {
          const shrink = THREE.MathUtils.lerp(2.4, 0.85, w);
          flanker.mechChargeRing.scale.setScalar(shrink);
          flanker.mechChargeRing.rotation.z += dt * 9;
        }
        if (flanker.mechBook) {
          flanker.mechBook.position.set(0, 1.65 + Math.sin(elapsed * 26) * 0.06, 0.65);
        }
        flanker.actor.group.position.copy(flanker.actor.pos);
        flanker.actor.group.rotation.y = flanker.actor.yaw;

        // Keep vanguards in place waiting to be catapulted!
        for (const v of vanguards) {
          v.actor.pos.y = this.membranes.groundHeightForActor(v.actor.pos.x, v.actor.pos.z, v.actor.baseScale);
          v.actor.group.position.copy(v.actor.pos);
        }

        if (squad.phaseTimer >= 0.38) {
          // ─── BOOM!! UNLEASH 《力学》大推 — BOWLING-BLAST ALL 4 FRONT MEMBRANES INTO PLAYER'S FACE!! ───
          squad.phase = 'mech_push_bowl';
          squad.phaseTimer = 0;
          squad.mechPushFired = true;
          if (flanker.mechChargeRing) flanker.mechChargeRing.visible = false;

          this.audio.playMechanicsMegaPush();
          this.spawnMechanicsBlastVfx(flanker.actor.pos, behind.dirX, behind.dirZ);

          for (const v of vanguards) {
            if (v.actor.linearFrozenTimer > 0) continue;
            const aimX = playerPos.x - v.actor.pos.x;
            const aimZ = playerPos.z - v.actor.pos.z;
            const aimDist = Math.max(0.2, Math.hypot(aimX, aimZ));
            const dirX = aimX / aimDist;
            const dirZ = aimZ / aimDist;
            const launchSpeed = THREE.MathUtils.clamp(aimDist * 2.15 + 7.5, 20.0, 29.0);
            v.actor.vel.set(dirX * launchSpeed, 4.4, dirZ * launchSpeed);
            v.actor.yaw = Math.atan2(dirX, dirZ);
            v.actor.worshipHitDelivered = false;
            v.pushedBowling = true;
            if (v.pushAuraRing) v.pushAuraRing.visible = true;
          }
        }
        continue;
      }

      if (squad.phase === 'mech_push_bowl') {
        const vanguards = this.getAliveVanguards(squad);
        const flanker = this.getFlanker(squad);

        if (flanker) {
          if (squad.phaseTimer > 0.75 && flanker.mechBook) flanker.mechBook.visible = false;
          // Proud post-blast follow-through lean!
          this.membranes.setOrbPose(flanker.actor, 0.35, 0, 1.06, 0.94, 1.06, -0.5, 0.2, -0.5, -0.2, 0.05);
          flanker.actor.group.position.copy(flanker.actor.pos);
          flanker.actor.group.rotation.y = flanker.actor.yaw;
        }

        for (const v of vanguards) {
          if (v.actor.linearFrozenTimer > 0) continue;
          const gy = this.membranes.groundHeightForActor(v.actor.pos.x, v.actor.pos.z, v.actor.baseScale);

          // Respect player's [4] 《电磁》 3.7 Lorentz Deflection Field against airborne bowling balls!
          const dx = playerPos.x - v.actor.pos.x;
          const dz = playerPos.z - v.actor.pos.z;
          const dist = Math.hypot(dx, dz);
          if (emFieldActive && dist < 9.5 && v.actor.pos.y > gy + 0.2) {
            v.actor.vel.x -= (dx / Math.max(0.1, dist)) * 34 * dt;
            v.actor.vel.z -= (dz / Math.max(0.1, dist)) * 34 * dt;
          }

          v.actor.vel.y -= 17.5 * dt;
          const nx = v.actor.pos.x + v.actor.vel.x * dt;
          const nz = v.actor.pos.z + v.actor.vel.z * dt;
          if (!this.membranes.isInsideBuilding(nx, nz)) {
            v.actor.pos.x = nx;
            v.actor.pos.z = nz;
          } else {
            v.actor.vel.x *= -0.35;
            v.actor.vel.z *= -0.35;
          }
          v.actor.pos.y += v.actor.vel.y * dt;

          if (v.actor.pos.y <= gy) {
            v.actor.pos.y = gy;
            // Energetic rubbery bowling bounce on first touchdown!
            if (Math.abs(v.actor.vel.y) > 3.2) {
              v.actor.vel.y = Math.abs(v.actor.vel.y) * 0.35;
              v.actor.vel.x *= 0.65;
              v.actor.vel.z *= 0.65;
            } else {
              v.actor.vel.y = 0;
              v.actor.vel.x *= Math.max(0, 1 - 5.5 * dt);
              v.actor.vel.z *= Math.max(0, 1 - 5.5 * dt);
            }
          }

          const spd = Math.hypot(v.actor.vel.x, v.actor.vel.z);
          if (spd > 5.5) {
            // High-speed glowing orange bowling-ball slam toward the player's face!
            this.membranes.setOrbPose(v.actor, 1.18, 0, 1.14, 0.82, 1.18, -0.52, 0.25, -0.52, -0.25, 0.05);
            if (v.pushAuraRing) {
              v.pushAuraRing.visible = true;
              v.pushAuraRing.rotation.z += dt * 16;
            }
            this.tryDeliverSquadWorshipHit(v.actor, playerPos);
          } else {
            if (v.pushAuraRing) v.pushAuraRing.visible = false;
            this.membranes.applyWorshipCyclePose(v.actor, 0.72);
          }

          v.actor.group.position.copy(v.actor.pos);
          v.actor.group.rotation.y = v.actor.yaw;
        }

        if (squad.phaseTimer >= 1.7) {
          for (const m of squad.members) {
            if (m.pushAuraRing) m.pushAuraRing.visible = false;
            if (m.mechBook) m.mechBook.visible = false;
            if (m.emBook) m.emBook.visible = false;
            if (m.emRingGroup) m.emRingGroup.visible = false;
          }
          squad.phase = 'cooldown';
          squad.cooldownTimer = 18;
        }
        continue;
      }

      // Cooldown: surviving members cheerfully loop iconic 趴下↔起来 worship cycle before regrouping!
      if (squad.phase === 'cooldown') {
        squad.cooldownTimer -= dt;
        for (const m of alive) {
          if (m.actor.linearFrozenTimer > 0) continue;
          const gy = this.membranes.groundHeightForActor(m.actor.pos.x, m.actor.pos.z, m.actor.baseScale);
          m.actor.pos.y = gy;
          m.actor.yaw = Math.atan2(playerPos.x - m.actor.pos.x, playerPos.z - m.actor.pos.z);
          this.membranes.applyWorshipCyclePose(m.actor, (elapsed * 0.48 + m.actor.phase * 0.2) % 1);
          m.actor.group.position.copy(m.actor.pos);
          m.actor.group.rotation.y = m.actor.yaw;
        }
        const center = this.getSquadCenter(squad);
        const dist = Math.hypot(playerPos.x - center.x, playerPos.z - center.z);
        if (squad.cooldownTimer <= 0 && alive.length >= 2 && dist < 38) {
          this.beginEbikeCharge(squad, playerPos);
        }
      }
    }
  }

  private tryDeliverSquadWorshipHit(actor: MembraneActor, playerPos: THREE.Vector3): void {
    if (actor.worshipHitDelivered || actor.defeated) return;
    const dx = playerPos.x - actor.pos.x;
    const dz = playerPos.z - actor.pos.z;
    const distXZ = Math.hypot(dx, dz);
    if (distXZ < 2.0 + actor.baseScale * 0.48 && Math.abs(actor.pos.y - playerPos.y) < 3.0) {
      actor.worshipHitDelivered = true;
      const knockDir = new THREE.Vector3(dx, 0, dz).normalize();
      this.membranes.emitWorshipHit(actor, knockDir);
    }
  }

  getActiveSquadHud(playerPos: THREE.Vector3): ActiveSquadHud | null {
    for (const sq of this.squads) {
      if (sq.phase === 'standby' || sq.phase === 'cooldown') continue;
      const center = this.getSquadCenter(sq);
      if (Math.hypot(playerPos.x - center.x, playerPos.z - center.z) > 95) continue;
      const aliveCount = sq.members.filter((m) => !m.actor.defeated).length;
      if (aliveCount === 0) continue;

      const phaseMap: Record<SquadPhase, string> = {
        standby: '待命中',
        ebike_charge: '🛵 骑小电车五人冲锋中！',
        em_takeoff: '⚡ 人手一本《电磁学》起飞！',
        em_glide: '⚡ 电磁滑翔直扑你脸上！',
        swarm_pounce: '💥 全体扑脸膜拜！',
        flanker_roll: '🌀 后排膜正在滚向背后绕后！',
        mech_windup: '⚙ 后排膜掏出《力学》蓄力大推！',
        mech_push_bowl: '💥 《力学》大推把全队推向你脸上！',
        cooldown: '休整中',
      };
      return {
        id: sq.id,
        label: sq.label,
        phase: sq.phase,
        phaseText: phaseMap[sq.phase],
        aliveCount,
        totalCount: sq.members.length,
      };
    }
    return null;
  }

  getDebugState(): Array<{
    id: string;
    phase: SquadPhase;
    phaseTimer: number;
    alive: number;
    coastingScooters: number;
    blastVfxs: number;
    members: Array<{ id: string; role: string; x: number; y: number; z: number; riding: boolean; defeated: boolean }>;
  }> {
    return this.squads.map((sq) => ({
      id: sq.id,
      phase: sq.phase,
      phaseTimer: Number(sq.phaseTimer.toFixed(2)),
      alive: sq.members.filter((m) => !m.actor.defeated).length,
      coastingScooters: this.coastingScooters.length,
      blastVfxs: this.blastVfxs.length,
      members: sq.members.map((m) => ({
        id: m.actor.id,
        role: m.role,
        x: Number(m.actor.pos.x.toFixed(1)),
        y: Number(m.actor.pos.y.toFixed(1)),
        z: Number(m.actor.pos.z.toFixed(1)),
        riding: m.ridingEbike,
        defeated: m.actor.defeated,
      })),
    }));
  }
}
