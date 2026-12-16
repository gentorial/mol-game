import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildingInstance, Point2 } from '@/types/world';
import type { HighPolyModelMap } from '@/world/AssetLoader';
import type { TerrainSystem } from '@/world/TerrainSystem';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';
import { ToonMaterials } from '@/render/ToonMaterials';
import {
  DEPTS,
  calcElectromagnetismEvolution,
  calcMechanicsEvolution,
  calcMechanicsKineticDamage,
  gpaIndex,
} from '@/gameplay/GameData';
import { polyClosestOnBoundary, polyContains } from '@/world/CoordinateSystem';

export type MembraneState = 'patrol' | 'chase' | 'windup' | 'jump_smash' | 'tumble' | 'glide' | 'defeated';

export type MembraneArchetype =
  | 'classic'
  | 'juanwang'
  | 'sprinter'
  | 'hover'
  | 'tank'
  | 'splitter'
  | 'bouncer'
  | 'sleeper'
  | 'coffee'
  | 'mimic'
  | 'cheerleader'
  | 'mini';

export interface MembraneArchetypeSpec {
  id: MembraneArchetype;
  label: string;
  color: number;
  defaultDept: string;
  hpMult: number;
  scaleMult: number;
  speedMult: number;
  jumpMult: number;
  aggroRange: number;
  gpaRange: [number, number];
}

export const MEMBRANE_ARCHETYPES: Record<MembraneArchetype, MembraneArchetypeSpec> = {
  classic: {
    id: 'classic',
    label: '院系膜',
    color: 0x58b8ff,
    defaultDept: 'physics',
    hpMult: 1.0,
    scaleMult: 1.0,
    speedMult: 1.0,
    jumpMult: 1.0,
    aggroRange: 24,
    gpaRange: [1.7, 3.3],
  },
  juanwang: {
    id: 'juanwang',
    label: '卷王膜',
    color: 0xffa834,
    defaultDept: 'shaopin',
    hpMult: 1.25,
    scaleMult: 1.12,
    speedMult: 1.16,
    jumpMult: 1.12,
    aggroRange: 32,
    gpaRange: [3.3, 4.0],
  },
  sprinter: {
    id: 'sprinter',
    label: '冲刺膜',
    color: 0xff5a6e,
    defaultDept: 'physics',
    hpMult: 0.72,
    scaleMult: 0.92,
    speedMult: 1.68,
    jumpMult: 1.42,
    aggroRange: 28,
    gpaRange: [2.0, 3.0],
  },
  hover: {
    id: 'hover',
    label: '浮空膜',
    color: 0x3ec8ff,
    defaultDept: 'physics',
    hpMult: 0.95,
    scaleMult: 1.0,
    speedMult: 1.25,
    jumpMult: 1.15,
    aggroRange: 29,
    gpaRange: [2.3, 3.7],
  },
  tank: {
    id: 'tank',
    label: '重装膜',
    color: 0x7a88a8,
    defaultDept: 'info',
    hpMult: 2.25,
    scaleMult: 1.36,
    speedMult: 0.72,
    jumpMult: 0.85,
    aggroRange: 24,
    gpaRange: [3.0, 3.7],
  },
  splitter: {
    id: 'splitter',
    label: '分裂膜',
    color: 0x7ce042,
    defaultDept: 'bio',
    hpMult: 1.05,
    scaleMult: 1.08,
    speedMult: 1.05,
    jumpMult: 1.0,
    aggroRange: 25,
    gpaRange: [2.0, 3.3],
  },
  bouncer: {
    id: 'bouncer',
    label: '跳跳膜',
    color: 0xffc83d,
    defaultDept: 'math',
    hpMult: 0.88,
    scaleMult: 0.96,
    speedMult: 1.22,
    jumpMult: 1.36,
    aggroRange: 26,
    gpaRange: [1.7, 3.0],
  },
  sleeper: {
    id: 'sleeper',
    label: '熬夜膜',
    color: 0x6b7fd4,
    defaultDept: 'info',
    hpMult: 0.92,
    scaleMult: 0.98,
    speedMult: 1.0,
    jumpMult: 1.08,
    aggroRange: 12,
    gpaRange: [1.5, 2.7],
  },
  coffee: {
    id: 'coffee',
    label: '咖啡膜',
    color: 0xc97b42,
    defaultDept: 'chem',
    hpMult: 0.85,
    scaleMult: 0.95,
    speedMult: 1.48,
    jumpMult: 1.2,
    aggroRange: 27,
    gpaRange: [2.3, 3.3],
  },
  mimic: {
    id: 'mimic',
    label: '摸鱼膜',
    color: 0xd8a868,
    defaultDept: 'shaopin',
    hpMult: 0.8,
    scaleMult: 0.92,
    speedMult: 1.35,
    jumpMult: 1.1,
    aggroRange: 18,
    gpaRange: [1.3, 2.0],
  },
  cheerleader: {
    id: 'cheerleader',
    label: '应援膜',
    color: 0xff78b8,
    defaultDept: 'math',
    hpMult: 0.9,
    scaleMult: 0.98,
    speedMult: 1.15,
    jumpMult: 1.0,
    aggroRange: 30,
    gpaRange: [2.0, 3.3],
  },
  mini: {
    id: 'mini',
    label: '小分裂膜',
    color: 0x9ef050,
    defaultDept: 'bio',
    hpMult: 0.42,
    scaleMult: 0.58,
    speedMult: 1.46,
    jumpMult: 0.82,
    aggroRange: 26,
    gpaRange: [1.3, 2.0],
  },
};

export const ROAMING_ARCHETYPE_POOL: MembraneArchetype[] = [
  'juanwang',
  'sprinter',
  'hover',
  'tank',
  'splitter',
  'bouncer',
  'sleeper',
  'coffee',
  'mimic',
  'cheerleader',
];

export const WILD_SPAWN_CONFIG = {
  targetActive: 30,
  maxTotal: 44,
  minRadius: 24,
  maxRadius: 72,
  despawnActiveRadius: 90,
  despawnDefeatedRadius: 58,
  tickIntervalSec: 0.6,
} as const;

/**
 * Ecological biome-aware wild membrane picker:
 * biases spawns naturally by nearby USTC campus buildings while keeping lively variety everywhere!
 */
export function pickWildArchetypeForSpot(
  x: number,
  z: number,
  buildings: BuildingInstance[],
  rand: () => number = Math.random,
): MembraneArchetype {
  // 35% pure global variety so any archetype can surprise you anywhere on campus
  if (rand() < 0.35) {
    return ROAMING_ARCHETYPE_POOL[Math.floor(rand() * ROAMING_ARCHETYPE_POOL.length)];
  }
  // East campus athletic track biome
  if (x >= 355 && x <= 470 && z >= -35 && z <= 145) {
    const trackPool: MembraneArchetype[] = ['sprinter', 'sprinter', 'bouncer', 'cheerleader', 'tank'];
    return trackPool[Math.floor(rand() * trackPool.length)];
  }
  let nearest: BuildingInstance | null = null;
  let bestD2 = 78 * 78;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const dx = x - b.center.x;
    const dz = z - b.center.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      nearest = b;
    }
  }
  if (nearest) {
    const tag = `${nearest.id} ${nearest.name}`.toLowerCase();
    if (/1958|cafe|canteen|食堂|桃李苑/.test(tag)) {
      const p: MembraneArchetype[] = ['coffee', 'coffee', 'sleeper', 'mimic', 'cheerleader'];
      return p[Math.floor(rand() * p.length)];
    }
    if (/life|bio|chem|生命|化/.test(tag)) {
      const p: MembraneArchetype[] = ['splitter', 'splitter', 'coffee', 'bouncer', 'tank'];
      return p[Math.floor(rand() * p.length)];
    }
    if (/dorm|公寓|宿舍/.test(tag)) {
      const p: MembraneArchetype[] = ['sleeper', 'sleeper', 'sprinter', 'mimic', 'coffee'];
      return p[Math.floor(rand() * p.length)];
    }
    if (/gym|sport|swim|体育|操场/.test(tag)) {
      const p: MembraneArchetype[] = ['sprinter', 'bouncer', 'cheerleader', 'tank', 'hover'];
      return p[Math.floor(rand() * p.length)];
    }
    if (/sync|dian|li1|li2|物理|电|同步辐射|teach2/.test(tag)) {
      const p: MembraneArchetype[] = ['hover', 'hover', 'juanwang', 'tank', 'sprinter'];
      return p[Math.floor(rand() * p.length)];
    }
    if (/library|teach|图书|教学/.test(tag)) {
      const p: MembraneArchetype[] = ['juanwang', 'juanwang', 'tank', 'mimic', 'cheerleader', 'sprinter'];
      return p[Math.floor(rand() * p.length)];
    }
  }
  return ROAMING_ARCHETYPE_POOL[Math.floor(rand() * ROAMING_ARCHETYPE_POOL.length)];
}

export interface MembraneActor {
  id: string;
  name: string;
  deptId: string;
  archetype: MembraneArchetype;
  gpa: number;
  group: THREE.Group;
  bodyPivot: THREE.Group;
  bodyMesh: THREE.Mesh | null;
  ringMesh: THREE.Mesh | null;
  animProp: THREE.Object3D | null;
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
  isWild: boolean;
  isFloatingBoss: boolean;
  bossKind?: 'shaoyuan' | 'dept' | 'track';
  speedMult: number;
  jumpMult: number;
  defeated: boolean;
  spawnAnimT: number;
  state: MembraneState;
  stateTimer: number;
  attackCooldown: number;
  worshipHitDelivered: boolean;
  // Archetype-specific AI states
  sleeping: boolean;
  panicTimer: number;
  comboCharges: number;
  cheerCooldown: number;
  cheerBuffTimer: number;
  flankSign: number;
  hasSplit: boolean;
  // Status effects from textbook skills
  heatLevel: number; // -1 (frozen blue) .. 0 .. +1 (heated red float)
  fragileTimer: number; // Deep-freeze brittle state (>=3.0 Chemistry): 1.5x damage taken + heavy slow!
  infectedTimer: number;
  infectedDps: number;
  infectedSpreadRadius: number;
  infectedCanRupture: boolean;
  infectedRuptureRadius: number;
  infectedRuptureDamage: number;
  infectionSpreadTimer: number;
  linearFrozenTimer: number;
  stuckCheckTimer: number;
  lastStuckPos: THREE.Vector3;
  provokedTimer: number;
  nameplate: THREE.Sprite | null;
  squadId?: string;
  squadControlled?: boolean;
  // Perf caches
  cachedGroundY: number;
  lastGroundX: number;
  lastGroundZ: number;
  hasStatusTint: boolean;
}

export interface WorshipHitEvent {
  membrane: MembraneActor;
  knockDir: THREE.Vector3;
}

interface CheerWaveVfx {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

const DEPT_ORB_COLORS: Record<string, number> = {
  shaopin: 0xffa834,
  math: 0xff80b5,
  physics: 0x58b8ff,
  chem: 0x52d68a,
  info: 0xa47cff,
  bio: 0xc6e842,
};

// Module-level scratch objects (ZERO per-frame GC allocation across 250+ actors!)
const _scratchStatusTint = new THREE.Color();
const _scratchRingTint = new THREE.Color();
const _colHeat = new THREE.Color(0xff4a2e);
const _colHeatRing = new THREE.Color(0xff4a32);
const _colCold = new THREE.Color(0x52d4ff);
const _colColdRing = new THREE.Color(0x52c8ff);
const _colBio = new THREE.Color(0x64db44);
const _colBioRing = new THREE.Color(0x66cc44);
const _colFrozen = new THREE.Color(0xb288ff);
const _colFrozenRing = new THREE.Color(0xa682ff);
const _colCheer = new THREE.Color(0xffe066);

// Module-level shared geometries for all 10 membrane archetypes (created once!)
interface SharedPropGeos {
  ring: THREE.RingGeometry;
  bossRing: THREE.RingGeometry;
  crown: THREE.TorusGeometry;
  glassesLens: THREE.BoxGeometry;
  glassesBridge: THREE.BoxGeometry;
  book: THREE.BoxGeometry;
  headband: THREE.TorusGeometry;
  fin: THREE.ConeGeometry;
  emRing: THREE.TorusGeometry;
  shield: THREE.CylinderGeometry;
  mortarBoard: THREE.BoxGeometry;
  mortarCap: THREE.CylinderGeometry;
  bubble: THREE.SphereGeometry;
  springCoil: THREE.TorusGeometry;
  antennaRod: THREE.CylinderGeometry;
  antennaTip: THREE.SphereGeometry;
  nightcapCone: THREE.ConeGeometry;
  nightcapPom: THREE.SphereGeometry;
  sleepMask: THREE.BoxGeometry;
  cupBody: THREE.CylinderGeometry;
  cupLid: THREE.CylinderGeometry;
  openBookPage: THREE.BoxGeometry;
  pom: THREE.SphereGeometry;
  star: THREE.OctahedronGeometry;
  waveRing: THREE.RingGeometry;
}

let _sharedGeos: SharedPropGeos | null = null;
const _mergedArchetypeGeos = new Map<string, THREE.BufferGeometry>();

function getMergedArchetypeGeo(
  key: string,
  parts: Array<{
    geo: THREE.BufferGeometry;
    color: number;
    pos?: [number, number, number];
    rot?: [number, number, number];
  }>,
): THREE.BufferGeometry {
  const cached = _mergedArchetypeGeos.get(key);
  if (cached) return cached;
  const geos: THREE.BufferGeometry[] = [];
  const mat4 = new THREE.Matrix4();
  const euler = new THREE.Euler();
  const posV = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const col = new THREE.Color();

  for (const p of parts) {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    for (const attr of Object.keys(g.attributes)) {
      if (attr !== 'position' && attr !== 'normal') g.deleteAttribute(attr);
    }
    posV.set(p.pos?.[0] ?? 0, p.pos?.[1] ?? 0, p.pos?.[2] ?? 0);
    euler.set(p.rot?.[0] ?? 0, p.rot?.[1] ?? 0, p.rot?.[2] ?? 0);
    quat.setFromEuler(euler);
    mat4.compose(posV, quat, one);
    g.applyMatrix4(mat4);

    col.setHex(p.color);
    const vCount = g.attributes.position.count;
    const cols = new Float32Array(vCount * 3);
    for (let i = 0; i < vCount; i++) {
      cols[i * 3] = col.r;
      cols[i * 3 + 1] = col.g;
      cols[i * 3 + 2] = col.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geos.push(g);
  }
  const merged = mergeGeometries(geos, false) ?? geos[0];
  for (const g of geos) if (g !== merged) g.dispose();
  _mergedArchetypeGeos.set(key, merged);
  return merged;
}
function getSharedGeos(): SharedPropGeos {
  if (_sharedGeos) return _sharedGeos;
  const shield = new THREE.CylinderGeometry(0.66, 0.66, 0.08, 6);
  shield.rotateX(Math.PI * 0.5);
  const waveRing = new THREE.RingGeometry(0.75, 1.0, 24);
  waveRing.rotateX(-Math.PI * 0.5);
  _sharedGeos = {
    ring: new THREE.RingGeometry(0.64, 0.76, 20),
    bossRing: new THREE.RingGeometry(0.64, 0.84, 28),
    crown: new THREE.TorusGeometry(0.46, 0.045, 8, 20),
    glassesLens: new THREE.BoxGeometry(0.32, 0.20, 0.06),
    glassesBridge: new THREE.BoxGeometry(0.14, 0.05, 0.05),
    book: new THREE.BoxGeometry(0.66, 0.11, 0.48),
    headband: new THREE.TorusGeometry(0.66, 0.055, 6, 18),
    fin: new THREE.ConeGeometry(0.16, 0.52, 6),
    emRing: new THREE.TorusGeometry(0.95, 0.036, 6, 20),
    shield,
    mortarBoard: new THREE.BoxGeometry(0.96, 0.06, 0.96),
    mortarCap: new THREE.CylinderGeometry(0.42, 0.52, 0.24, 10),
    bubble: new THREE.SphereGeometry(0.26, 10, 8),
    springCoil: new THREE.TorusGeometry(0.42, 0.055, 6, 14),
    antennaRod: new THREE.CylinderGeometry(0.025, 0.03, 0.48, 6),
    antennaTip: new THREE.SphereGeometry(0.10, 8, 6),
    nightcapCone: new THREE.ConeGeometry(0.42, 0.82, 10),
    nightcapPom: new THREE.SphereGeometry(0.12, 8, 6),
    sleepMask: new THREE.BoxGeometry(0.76, 0.22, 0.10),
    cupBody: new THREE.CylinderGeometry(0.24, 0.17, 0.52, 10),
    cupLid: new THREE.CylinderGeometry(0.26, 0.26, 0.10, 10),
    openBookPage: new THREE.BoxGeometry(0.42, 0.34, 0.04),
    pom: new THREE.SphereGeometry(0.28, 8, 6),
    star: new THREE.OctahedronGeometry(0.20, 0),
    waveRing,
  };
  return _sharedGeos;
}

/**
 * 3D Membrane Entities, 6 Persistent Bosses, 10 Distinct USTC Archetypes & ~240+ Campus Population
 * with Distance-LOD Visibility & Nameplate Culling for smooth 60 FPS across all 3 campuses.
 */
export class MembranePrototype {
  readonly group = new THREE.Group();
  readonly actors: MembraneActor[] = [];
  private readonly materials: ToonMaterials;
  private readonly physics: PhysicsWorld;
  private readonly terrain: TerrainSystem;
  private readonly scene: THREE.Scene;
  private readonly models?: HighPolyModelMap;
  private buildings: BuildingInstance[] = [];
  private waterPolys: Array<{ id: string; name: string; polygon: Point2[] }> = [];
  private campusBounds: Point2[][] = [];
  private difficultyScale = 1.0;
  private wildSpawnCounter = 0;
  private wildSpawnTimer = 0;
  private readonly lastSpawnCheckPos = new THREE.Vector3(99999, 0, 99999);
  private readonly prevPlayerPos = new THREE.Vector3(99999, 0, 99999);
  private readonly nameplateCache = new Map<string, THREE.CanvasTexture>();
  private readonly cheerWaves: CheerWaveVfx[] = [];
  private readonly mergedPropMat: THREE.MeshToonMaterial;
  private readonly mergedEmissivePropMat: THREE.MeshToonMaterial;
  private miniSpawnCounter = 0;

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
    this.mergedPropMat = materials.getToon(0xffffff, { steps: 4 }).clone();
    this.mergedPropMat.vertexColors = true;
    this.mergedEmissivePropMat = materials.getToon(0xffffff, { steps: 4, emissive: 0x38bdf8, emissiveIntensity: 0.45 }).clone();
    this.mergedEmissivePropMat.vertexColors = true;
    this.group.name = 'membranes-and-sandbox';
    scene.add(this.group);
  }

  private disposeActorAt(index: number): void {
    const a = this.actors[index];
    if (!a) return;
    this.group.remove(a.group);
    a.edgeMat.dispose();
    a.ringMat?.dispose();
    for (const bm of a.bodyMats) bm.dispose();
    if (a.nameplate) {
      (a.nameplate.material as THREE.SpriteMaterial).dispose();
    }
    this.actors.splice(index, 1);
  }

  private clearActors(): void {
    for (let i = this.actors.length - 1; i >= 0; i--) {
      this.disposeActorAt(i);
    }
    for (const w of this.cheerWaves) {
      this.group.remove(w.mesh);
      (w.mesh.material as THREE.Material).dispose();
    }
    this.cheerWaves.length = 0;
    this.miniSpawnCounter = 0;
    this.wildSpawnCounter = 0;
    this.wildSpawnTimer = 0;
    this.lastSpawnCheckPos.set(99999, 0, 99999);
    this.prevPlayerPos.set(99999, 0, 99999);
  }

  removeActorsBySquad(squadId: string): void {
    for (let i = this.actors.length - 1; i >= 0; i--) {
      if (this.actors[i].squadId === squadId) {
        this.disposeActorAt(i);
      }
    }
  }

  emitWorshipHit(actor: MembraneActor, knockDir: THREE.Vector3): void {
    this.onPlayerWorshipped?.({ membrane: actor, knockDir });
  }

  /**
   * Initializes the 6 Persistent Boss / Elite Membranes at their signature campus landmarks
   * and configures the dynamic ecological spawner for all wild campus membranes!
   */
  spawnCampusDemoMembranes(
    buildings: BuildingInstance[],
    defeatedBossIds: string[] = [],
    difficultyScale = 1.0,
    waterPolys: Array<{ id: string; name: string; polygon: Point2[] }> = [],
    campusBounds?: Point2[][],
  ): void {
    this.buildings = buildings;
    this.waterPolys = waterPolys;
    this.campusBounds = campusBounds ?? [];
    this.difficultyScale = difficultyScale;
    this.clearActors();
    const defeatedSet = new Set(defeatedBossIds);
    const findB = (id: string) => buildings.find((b) => b.id === id);

    // ─── Persistent Elite / Boss Membranes (anchored to signature USTC landmarks) ───
    const t2 = findB('teach2');
    if (t2) {
      this.createMembrane({
        id: 'boss_shaoyuan',
        name: '少院巨佬膜 4.3',
        deptId: 'shaopin',
        archetype: 'juanwang',
        gpa: 4.3,
        x: t2.center.x,
        y: t2.baseY + t2.height + 11.5,
        z: t2.center.z,
        color: 0xe8962e,
        scale: 3.1,
        hp: 360,
        isBoss: true,
        isWild: false,
        isFloatingBoss: true,
        bossKind: 'shaoyuan',
        defeated: defeatedSet.has('boss_shaoyuan'),
      });
    }

    const deptBossDefs: Array<{
      id: string;
      name: string;
      deptId: string;
      archetype: MembraneArchetype;
      bldgId: string;
      offX: number;
      offZ: number;
    }> = [
      { id: 'boss_math', name: '数院巨佬膜 4.3', deptId: 'math', archetype: 'juanwang', bldgId: 'teach5', offX: 16, offZ: 34 },
      { id: 'boss_bio', name: '生院巨佬膜 4.3', deptId: 'bio', archetype: 'splitter', bldgId: 'west_life_science', offX: -12, offZ: 28 },
      { id: 'boss_chem', name: '化院巨佬膜 4.3', deptId: 'chem', archetype: 'coffee', bldgId: 'mid_applied_chemistry', offX: 14, offZ: 24 },
      { id: 'boss_info', name: '信院巨佬膜 4.3', deptId: 'info', archetype: 'tank', bldgId: 'west_dian1', offX: 16, offZ: 24 },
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
        archetype: bd.archetype,
        gpa: 4.3,
        x: wx,
        y: this.terrain.heightAt(wx, wz),
        z: wz,
        color: dept?.hex ?? 0xc86b98,
        scale: 2.35,
        hp: 260,
        isBoss: true,
        isWild: false,
        isFloatingBoss: false,
        bossKind: 'dept',
        defeated: defeatedSet.has(bd.id),
      });
    }

    const trackX = 405;
    const trackZ = 57;
    this.createMembrane({
      id: 'boss_track',
      name: '操场疾风膜 3.3',
      deptId: 'physics',
      archetype: 'sprinter',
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
      isWild: false,
      isFloatingBoss: false,
      bossKind: 'track',
      defeated: defeatedSet.has('boss_track'),
    });
  }

  private isValidWildSpawnSpot(x: number, z: number, minActorSpacing = 4.6): boolean {
    if (this.campusBounds.length > 0 && !this.campusBounds.some((poly) => polyContains(poly, x, z))) {
      return false;
    }
    if (this.terrain.isInUnderpassCut(x, z, 7.5)) return false;
    if (this.isInsideBuilding(x, z, 2.3)) return false;
    for (let i = 0; i < this.waterPolys.length; i++) {
      const poly = this.waterPolys[i].polygon;
      if (polyContains(poly, x, z)) return false;
      if (polyClosestOnBoundary(poly, x, z).d2 < 6.25) return false;
    }
    const minD2 = minActorSpacing * minActorSpacing;
    for (let i = 0; i < this.actors.length; i++) {
      const a = this.actors[i];
      const dx = x - a.pos.x;
      const dz = z - a.pos.z;
      if (dx * dx + dz * dz < minD2) return false;
    }
    return true;
  }

  private spawnWildMembraneAt(x: number, z: number, archetype: MembraneArchetype): MembraneActor {
    const spec = MEMBRANE_ARCHETYPES[archetype];
    const [gMin, gMax] = spec.gpaRange;
    const eastBias = x > 310 ? 0.2 : 0;
    const rawGpa = gMin + Math.random() * (gMax - gMin) + eastBias;
    const gpa = Math.min(4.0, Math.max(1.3, Number((rawGpa + (this.difficultyScale - 1) * 0.35).toFixed(1))));
    const norm = Math.max(0, (gpa - 1.0) / 3.3);
    const scale = (0.82 + norm * norm * 0.92) * spec.scaleMult;
    const hp = Math.round((52 + norm * 88) * spec.hpMult * this.difficultyScale);
    const wy = this.terrain.heightAt(x, z);
    return this.createMembrane({
      id: `m_wild_${this.wildSpawnCounter++}`,
      name: `${spec.label} ${gpa.toFixed(1)}`,
      deptId: spec.defaultDept,
      archetype,
      gpa,
      x,
      y: archetype === 'hover' ? wy + 1.85 : wy,
      z,
      color: spec.color,
      scale,
      hp,
      speedMult: spec.speedMult,
      jumpMult: spec.jumpMult,
      isBoss: false,
      isWild: true,
      isFloatingBoss: false,
      defeated: false,
    });
  }

  private trySpawnWildPack(
    playerPos: THREE.Vector3,
    moveDirX: number,
    moveDirZ: number,
    hasMoveDir: boolean,
    minR: number,
    maxR: number,
    maxPackSize: number,
  ): number {
    for (let attempt = 0; attempt < 14; attempt++) {
      let ang: number;
      if (hasMoveDir && Math.random() < 0.7) {
        const baseAng = Math.atan2(moveDirZ, moveDirX);
        ang = baseAng + (Math.random() - 0.5) * Math.PI * 0.95;
      } else {
        ang = Math.random() * Math.PI * 2;
      }
      const rad = minR + Math.random() * (maxR - minR);
      const ax = playerPos.x + Math.cos(ang) * rad;
      const az = playerPos.z + Math.sin(ang) * rad;
      if (!this.isValidWildSpawnSpot(ax, az, 5.0)) continue;

      const leadArch = pickWildArchetypeForSpot(ax, az, this.buildings);
      this.spawnWildMembraneAt(ax, az, leadArch);
      let spawned = 1;

      const packSize = Math.min(maxPackSize, Math.random() < 0.45 ? 3 : Math.random() < 0.78 ? 2 : 1);
      for (let k = 1; k < packSize; k++) {
        for (let ca = 0; ca < 6; ca++) {
          const cAng = Math.random() * Math.PI * 2;
          const cRad = 3.8 + Math.random() * 5.2;
          const cx = ax + Math.cos(cAng) * cRad;
          const cz = az + Math.sin(cAng) * cRad;
          if (!this.isValidWildSpawnSpot(cx, cz, 3.8)) continue;
          const compArch =
            Math.random() < 0.45 ? leadArch : pickWildArchetypeForSpot(cx, cz, this.buildings);
          this.spawnWildMembraneAt(cx, cz, compArch);
          spawned++;
          break;
        }
      }
      return spawned;
    }
    return 0;
  }

  /**
   * Dynamic Open-World Spawner & Despawner:
   *  - Despawns far-away wild membranes cleanly (>90m active, >58m defeated)
   *  - Instant burst-populates on initial load or teleport so plazas are immediately lively
   *  - Continuously spawns diverse ecological mini-packs in the 24m-72m ring around the player!
   */
  private tickDynamicSpawner(dt: number, playerPos: THREE.Vector3): void {
    const despawnActiveSq = WILD_SPAWN_CONFIG.despawnActiveRadius ** 2;
    const despawnDefeatedSq = WILD_SPAWN_CONFIG.despawnDefeatedRadius ** 2;

    let activeWild = 0;
    let totalWild = 0;
    for (let i = this.actors.length - 1; i >= 0; i--) {
      const a = this.actors[i];
      if (!a.isWild || a.isBoss || a.squadControlled) continue;
      const dx = a.pos.x - playerPos.x;
      const dz = a.pos.z - playerPos.z;
      const d2 = dx * dx + dz * dz;
      if ((!a.defeated && d2 > despawnActiveSq) || (a.defeated && d2 > despawnDefeatedSq)) {
        this.disposeActorAt(i);
        continue;
      }
      totalWild++;
      if (!a.defeated) activeWild++;
    }

    // Detect initial start or teleport (>42m jump) -> immediate ecological burst!
    const jumpSq = this.lastSpawnCheckPos.distanceToSquared(playerPos);
    if (jumpSq > 42 * 42) {
      this.lastSpawnCheckPos.copy(playerPos);
      this.prevPlayerPos.copy(playerPos);
      const burstTarget = Math.min(24, WILD_SPAWN_CONFIG.targetActive);
      let tries = 0;
      while (activeWild < burstTarget && totalWild < WILD_SPAWN_CONFIG.maxTotal && tries < 18) {
        const added = this.trySpawnWildPack(
          playerPos,
          0,
          0,
          false,
          18,
          WILD_SPAWN_CONFIG.maxRadius,
          Math.min(3, burstTarget - activeWild),
        );
        activeWild += added;
        totalWild += added;
        tries++;
      }
      this.wildSpawnTimer = 0.4;
      return;
    }

    // Periodic live refill around moving/roaming player
    this.wildSpawnTimer -= dt;
    if (this.wildSpawnTimer > 0) return;
    this.wildSpawnTimer = WILD_SPAWN_CONFIG.tickIntervalSec;

    const mvX = playerPos.x - this.prevPlayerPos.x;
    const mvZ = playerPos.z - this.prevPlayerPos.z;
    const mvLen = Math.hypot(mvX, mvZ);
    const hasMoveDir = mvLen > 0.35;
    const dirX = hasMoveDir ? mvX / mvLen : 0;
    const dirZ = hasMoveDir ? mvZ / mvLen : 0;
    this.prevPlayerPos.copy(playerPos);
    this.lastSpawnCheckPos.copy(playerPos);

    if (activeWild < WILD_SPAWN_CONFIG.targetActive && totalWild < WILD_SPAWN_CONFIG.maxTotal) {
      const deficit = Math.min(3, WILD_SPAWN_CONFIG.targetActive - activeWild);
      this.trySpawnWildPack(
        playerPos,
        dirX,
        dirZ,
        hasMoveDir,
        WILD_SPAWN_CONFIG.minRadius,
        WILD_SPAWN_CONFIG.maxRadius,
        deficit,
      );
    }
  }

  spawnActor(opts: {
    id: string;
    name: string;
    deptId: string;
    archetype?: MembraneArchetype;
    gpa: number;
    x: number;
    y: number;
    z: number;
    color: number;
    scale: number;
    hp: number;
    isBoss: boolean;
    isWild?: boolean;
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

  private attachArchetypeProps(
    archetype: MembraneArchetype,
    pivot: THREE.Group,
    handLeft: THREE.Object3D | null,
    handRight: THREE.Object3D | null,
    isBoss: boolean,
  ): THREE.Object3D | null {
    const geos = getSharedGeos();
    const makeProp = (geo: THREE.BufferGeometry, color: number, opts?: { emissive?: number; emissiveIntensity?: number; opacity?: number }) => {
      const m = new THREE.Mesh(
        geo,
        this.materials.getToon(color, {
          emissive: opts?.emissive,
          emissiveIntensity: opts?.emissiveIntensity,
          transparent: opts?.opacity !== undefined && opts.opacity < 1,
          opacity: opts?.opacity ?? 1,
          doubleSide: opts?.opacity !== undefined && opts.opacity < 1,
        }),
      );
      m.castShadow = false;
      m.receiveShadow = false;
      return m;
    };

    const makeMerged = (
      key: string,
      parts: Array<{ geo: THREE.BufferGeometry; color: number; pos?: [number, number, number]; rot?: [number, number, number] }>,
      emissive = false,
    ) => {
      const m = new THREE.Mesh(
        getMergedArchetypeGeo(key, parts),
        emissive ? this.mergedEmissivePropMat : this.mergedPropMat,
      );
      m.castShadow = false;
      m.receiveShadow = false;
      return m;
    };

    if (isBoss) {
      const crown = makeProp(geos.crown, 0xffd242, { emissive: 0xffa81e, emissiveIntensity: 0.48 });
      crown.rotation.x = Math.PI * 0.5;
      crown.position.set(0, 0.92, 0);
      pivot.add(crown);
    }

    switch (archetype) {
      case 'juanwang': {
        // Single 1-DC merged glasses + stack of 3 colored textbooks!
        const mesh = makeMerged('juanwang', [
          { geo: geos.glassesLens, color: 0x1e2636, pos: [-0.22, 0.14, 0.68] },
          { geo: geos.glassesLens, color: 0x1e2636, pos: [0.22, 0.14, 0.68] },
          { geo: geos.glassesBridge, color: 0x1e2636, pos: [0, 0.16, 0.69] },
          { geo: geos.book, color: 0x3b78d8, pos: [-0.03, 0.74, 0], rot: [0, -0.18, 0] },
          { geo: geos.book, color: 0xd85648, pos: [0, 0.86, 0], rot: [0, 0, 0] },
          { geo: geos.book, color: 0x4ca866, pos: [0.03, 0.98, 0], rot: [0, 0.18, 0] },
        ]);
        pivot.add(mesh);
        return null;
      }
      case 'sprinter': {
        const mesh = makeMerged('sprinter', [
          { geo: geos.headband, color: 0xe83b48, pos: [0, 0.36, 0.02], rot: [Math.PI * 0.5 - 0.18, 0, 0] },
          { geo: geos.fin, color: 0xffd84d, pos: [0, 0.48, -0.64], rot: [-0.95, 0, 0] },
        ]);
        pivot.add(mesh);
        return null;
      }
      case 'hover': {
        const rings = makeMerged(
          'hover',
          [
            { geo: geos.emRing, color: 0x4ad8ff, rot: [Math.PI * 0.42, 0.25, 0] },
            { geo: geos.emRing, color: 0x7ae6ff, rot: [Math.PI * 0.58, -0.35, 0.4] },
          ],
          true,
        );
        pivot.add(rings);
        return rings;
      }
      case 'tank': {
        const cap = makeMerged('tank_cap', [
          { geo: geos.mortarCap, color: 0x242c3c, pos: [0, 0.72, 0] },
          { geo: geos.mortarBoard, color: 0x1e2533, pos: [0, 0.86, 0], rot: [0, Math.PI * 0.25, 0] },
          { geo: geos.antennaTip, color: 0xf5b82e, pos: [0.46, 0.76, 0.12] },
        ]);
        const shield = makeProp(geos.shield, 0x62d6e8, { emissive: 0x38bdf8, emissiveIntensity: 0.35, opacity: 0.46 });
        shield.position.set(0, 0.05, 0.96);
        pivot.add(cap, shield);
        return shield;
      }
      case 'splitter': {
        const bubbles = makeMerged('splitter', [
          { geo: geos.bubble, color: 0x9ef050, pos: [-0.24, 0, 0] },
          { geo: geos.bubble, color: 0x72db48, pos: [0.24, 0.04, 0] },
        ]);
        bubbles.position.set(0, 0.80, 0);
        pivot.add(bubbles);
        return bubbles;
      }
      case 'bouncer': {
        const springs = makeMerged('bouncer', [
          { geo: geos.springCoil, color: 0xf2b730, pos: [0, -0.58, 0], rot: [Math.PI * 0.5, 0, 0] },
          { geo: geos.springCoil, color: 0xe09b1e, pos: [0, -0.44, 0], rot: [Math.PI * 0.5, 0, 0] },
          { geo: geos.antennaRod, color: 0xe0a224, pos: [-0.24, 0.88, 0], rot: [0, 0, 0.28] },
          { geo: geos.antennaTip, color: 0xff6242, pos: [-0.34, 1.12, 0] },
          { geo: geos.antennaRod, color: 0xe0a224, pos: [0.24, 0.88, 0], rot: [0, 0, -0.28] },
          { geo: geos.antennaTip, color: 0xff6242, pos: [0.34, 1.12, 0] },
        ]);
        pivot.add(springs);
        return null;
      }
      case 'sleeper': {
        const cap = makeMerged('sleeper', [
          { geo: geos.nightcapCone, color: 0x354878, pos: [0.14, 0.86, -0.06], rot: [0, 0, -0.42] },
          { geo: geos.nightcapPom, color: 0xf6f8fc, pos: [0.32, 1.24, -0.06] },
          { geo: geos.sleepMask, color: 0x222c44, pos: [0, 0.14, 0.67] },
        ]);
        pivot.add(cap);
        return null;
      }
      case 'coffee': {
        const cup = makeMerged('coffee', [
          { geo: geos.cupBody, color: 0x9c5a32, pos: [0, 0.90, 0] },
          { geo: geos.cupLid, color: 0xf8f6f0, pos: [0, 1.18, 0] },
        ]);
        pivot.add(cup);
        return null;
      }
      case 'mimic': {
        const book = makeMerged('mimic', [
          { geo: geos.openBookPage, color: 0xfaf2e2, pos: [-0.20, -0.02, 0.86], rot: [0, 0.35, 0] },
          { geo: geos.openBookPage, color: 0xfaf2e2, pos: [0.20, -0.02, 0.86], rot: [0, -0.35, 0] },
        ]);
        pivot.add(book);
        return null;
      }
      case 'cheerleader': {
        const star = makeProp(geos.star, 0xffe04a, { emissive: 0xffb81e, emissiveIntensity: 0.55 });
        star.position.set(0, 1.06, 0);
        pivot.add(star);
        const pL = makeProp(geos.pom, 0xff5fa8, { emissive: 0xff4090, emissiveIntensity: 0.35 });
        const pR = makeProp(geos.pom, 0xffd242, { emissive: 0xffa81e, emissiveIntensity: 0.35 });
        if (handLeft && handRight) {
          pL.position.set(0, 0.08, 0.22);
          pR.position.set(0, 0.08, 0.22);
          handLeft.add(pL);
          handRight.add(pR);
        } else {
          pL.position.set(-0.74, 0.2, 0.32);
          pR.position.set(0.74, 0.2, 0.32);
          pivot.add(pL, pR);
        }
        return star;
      }
      default:
        return null;
    }
  }

  private createMembrane(opts: {
    id: string;
    name: string;
    deptId: string;
    archetype?: MembraneArchetype;
    gpa: number;
    x: number;
    y: number;
    z: number;
    color: number;
    scale: number;
    hp: number;
    isBoss: boolean;
    isWild?: boolean;
    isFloatingBoss: boolean;
    bossKind?: 'shaoyuan' | 'dept' | 'track';
    speedMult?: number;
    jumpMult?: number;
    defeated: boolean;
    squadId?: string;
    squadControlled?: boolean;
  }): MembraneActor {
    const archetype = opts.archetype ?? 'classic';
    const geos = getSharedGeos();
    const root = new THREE.Group();
    const pivot = new THREE.Group();
    root.add(pivot);

    const edgeMat = new THREE.LineBasicMaterial({ color: opts.color });
    const bodyMats: THREE.MeshToonMaterial[] = [];
    let ringMat: THREE.MeshBasicMaterial | null = null;
    let ringMesh: THREE.Mesh | null = null;
    let bodyMesh: THREE.Mesh | null = null;
    let handLeft: THREE.Object3D | null = null;
    let handRight: THREE.Object3D | null = null;

    const bodyColorHex =
      opts.bossKind === 'track'
        ? 0xff5c6c
        : archetype !== 'classic'
          ? MEMBRANE_ARCHETYPES[archetype].color
          : (DEPT_ORB_COLORS[opts.deptId] ?? opts.color ?? 0xffe048);

    const orbTemplate = this.models?.get('membrane_orb');
    if (orbTemplate) {
      const orb = orbTemplate.clone(true);
      orb.position.set(0, -0.70, 0);
      // Share ONE cloned bodyMat across OrbBody + HandLeft + HandRight (3x fewer material instances!)
      let sharedActorBodyMat: THREE.MeshToonMaterial | null = null;
      orb.traverse((ch) => {
        if (!(ch instanceof THREE.Mesh)) return;
        const isOrb = ch.name.includes('OrbBody');
        const isHand = ch.name.includes('HandLeft') || ch.name.includes('HandRight');
        if (ch.name.includes('HandLeft')) handLeft = ch;
        else if (ch.name.includes('HandRight')) handRight = ch;
        if (isOrb) bodyMesh = ch;

        ch.castShadow = isOrb; // Only main orb casts shadow (and dynamically distance-culled in update!)
        ch.receiveShadow = false;

        if ((isOrb || isHand) && ch.material instanceof THREE.MeshToonMaterial) {
          if (!sharedActorBodyMat) {
            sharedActorBodyMat = ch.material.clone();
            sharedActorBodyMat.color.setHex(bodyColorHex);
            sharedActorBodyMat.emissive.setHex(bodyColorHex);
            sharedActorBodyMat.emissiveIntensity = 0.14;
            bodyMats.push(sharedActorBodyMat);
          }
          ch.material = sharedActorBodyMat;
        }
      });
      pivot.position.set(0, 0.73, 0);
      pivot.add(orb);

      ringMat = new THREE.MeshBasicMaterial({
        color: bodyColorHex,
        transparent: true,
        opacity: opts.isBoss ? 0.75 : 0.44,
        side: THREE.DoubleSide,
      });
      ringMesh = new THREE.Mesh(opts.isBoss ? geos.bossRing : geos.ring, ringMat);
      ringMesh.rotation.x = -Math.PI * 0.5;
      ringMesh.position.y = 0.05;
      root.add(ringMesh);
    } else {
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
      addEdgePart(new THREE.SphereGeometry(0.72, 14, 10), 0, 0.72, 0);
      addEdgePart(new THREE.CapsuleGeometry(0.14, 0.36, 4, 6), -0.62, 0.68, 0.25, 0.8, 0.25);
      addEdgePart(new THREE.CapsuleGeometry(0.14, 0.36, 4, 6), 0.62, 0.68, 0.25, 0.8, -0.25);
    }

    const animProp = this.attachArchetypeProps(archetype, pivot, handLeft, handRight, opts.isBoss);

    const badge = this.makeNameplate(
      opts.defeated ? `★ ${opts.name}` : opts.name,
      `#${bodyColorHex.toString(16).padStart(6, '0')}`,
      opts.isBoss,
    );
    if (badge) {
      badge.position.set(0, opts.isBoss ? 2.08 : 1.92, 0);
      root.add(badge);
    }

    root.scale.setScalar(opts.scale);
    root.position.set(opts.x, opts.y, opts.z);
    this.group.add(root);

    const initGroundY = opts.isFloatingBoss
      ? opts.y
      : this.groundHeightForActor(opts.x, opts.z, opts.scale);

    const actor: MembraneActor = {
      id: opts.id,
      name: opts.name,
      deptId: opts.deptId,
      archetype,
      gpa: opts.gpa,
      group: root,
      bodyPivot: pivot,
      bodyMesh,
      ringMesh,
      animProp,
      edgeMat,
      bodyMats,
      ringMat,
      handLeft,
      handRight,
      baseColorHex: opts.color,
      bodyColorHex,
      home: new THREE.Vector3(opts.x, opts.y, opts.z),
      pos: new THREE.Vector3(opts.x, opts.isFloatingBoss ? opts.y : initGroundY, opts.z),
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
      isWild: opts.isWild ?? false,
      isFloatingBoss: opts.isFloatingBoss,
      bossKind: opts.bossKind,
      speedMult: opts.speedMult ?? MEMBRANE_ARCHETYPES[archetype].speedMult,
      jumpMult: opts.jumpMult ?? MEMBRANE_ARCHETYPES[archetype].jumpMult,
      defeated: opts.defeated,
      spawnAnimT: opts.isWild ? 0 : 1,
      state: opts.defeated ? 'defeated' : 'patrol',
      stateTimer: 0,
      attackCooldown: 1.0 + Math.random() * 1.4,
      worshipHitDelivered: false,
      sleeping: archetype === 'sleeper' && !opts.defeated,
      panicTimer: 0,
      comboCharges: archetype === 'juanwang' ? 1 : 0,
      cheerCooldown: 1.5 + Math.random() * 2.5,
      cheerBuffTimer: 0,
      flankSign: Math.random() < 0.5 ? 1 : -1,
      hasSplit: false,
      heatLevel: 0,
      fragileTimer: 0,
      infectedTimer: 0,
      infectedDps: 11.5,
      infectedSpreadRadius: 5.2,
      infectedCanRupture: false,
      infectedRuptureRadius: 6.0,
      infectedRuptureDamage: 22,
      infectionSpreadTimer: 0,
      linearFrozenTimer: 0,
      stuckCheckTimer: 0,
      lastStuckPos: new THREE.Vector3(opts.x, initGroundY, opts.z),
      provokedTimer: 0,
      nameplate: badge,
      squadId: opts.squadId,
      squadControlled: opts.squadControlled,
      cachedGroundY: initGroundY,
      lastGroundX: opts.x,
      lastGroundZ: opts.z,
      hasStatusTint: false,
    };

    if (archetype === 'hover' && !opts.defeated) {
      actor.pos.y = initGroundY + 1.85;
    }
    if (opts.defeated) {
      this.applyDefeatedBowPose(actor);
    } else if (actor.sleeping) {
      this.setOrbPose(actor, 0.96, 0.14, 1.08, 0.80, 1.08, -0.58, 0.22, -0.58, -0.22, 0.04);
      actor.group.position.copy(actor.pos);
    } else {
      this.setOrbPose(actor, -0.10, 0, 1, 1, 1, -0.66, -0.16, -0.66, 0.16, 0.04);
      actor.group.position.copy(actor.pos);
    }
    this.actors.push(actor);
    return actor;
  }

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

  private getGroundY(actor: MembraneActor): number {
    const dx = actor.pos.x - actor.lastGroundX;
    const dz = actor.pos.z - actor.lastGroundZ;
    if (dx * dx + dz * dz > 0.015) {
      actor.cachedGroundY = this.groundHeightForActor(
        actor.pos.x,
        actor.pos.z,
        actor.baseScale * actor.sizeRatio,
      );
      actor.lastGroundX = actor.pos.x;
      actor.lastGroundZ = actor.pos.z;
    }
    return actor.cachedGroundY;
  }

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
   * Evolved Mechanics textbook skill: higher Mechanics GPA spawns heavier, larger, faster rigid bodies
   * with true kinetic-energy scaling (E_k ~ m*v^2), piercing (>=3.0) & tank shield-shatter!
   */
  spawnMechanicsRigidBody(origin: THREE.Vector3, forward: THREE.Vector3, subGpa = 1.5): void {
    const evo = calcMechanicsEvolution(subGpa);
    const tierPalettes: Record<number, number[]> = {
      1: [0xd67c52, 0x5d8fd6, 0x62b07a, 0xdba54b],
      2: [0x4c5f7a, 0x3b6e8c, 0x5b6a82, 0x6f7d91],
      3: [0x263144, 0x2f3b52, 0x38455e, 0x433859],
    };
    const pal = tierPalettes[evo.tier] ?? tierPalettes[1];
    const col = pal[this.physics.dynamicBodies.length % pal.length];
    const sc = evo.blockScale;
    const hx = (0.36 + (this.physics.dynamicBodies.length % 3) * 0.08) * sc;
    const hy = (0.34 + (this.physics.dynamicBodies.length % 2) * 0.09) * sc;
    const hz = (0.36 + ((this.physics.dynamicBodies.length + 1) % 3) * 0.08) * sc;

    const geo = new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2);
    const mat =
      evo.tier >= 3
        ? this.materials.getToon(col, { emissive: 0xf59e0b, emissiveIntensity: 0.24 })
        : evo.tier === 2
          ? this.materials.getToon(col, { emissive: 0x38bdf8, emissiveIntensity: 0.14 })
          : this.materials.getToon(col);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.materials.addOutline(mesh, 25, evo.tier >= 3 ? 0xffc848 : this.materials.inkColor);

    const spawnPos = origin.clone().addScaledVector(forward, 2.1 + hx);
    const vel = forward.clone().multiplyScalar(evo.launchSpeed);
    vel.y += 2.2 + evo.tier * 0.45;
    mesh.position.copy(spawnPos);
    this.scene.add(mesh);

    this.physics.spawnDynamicBox(spawnPos, [hx, hy, hz], vel, mesh, {
      mass: evo.mass,
      density: 1.2 + evo.mass * 0.65,
      pierceLeft: evo.pierceCount,
      armorBreak: evo.armorBreak,
    });

    if (this.physics.dynamicBodies.length > 32) {
      const oldest = this.physics.dynamicBodies.shift();
      if (oldest) {
        this.physics.world.removeRigidBody(oldest.body);
        this.scene.remove(oldest.mesh);
        oldest.mesh.geometry.dispose();
      }
    }
  }

  damageMembrane(
    actor: MembraneActor,
    amount: number,
    impulse?: THREE.Vector3,
    ignoreShield = false,
  ): boolean {
    if (actor.defeated) return false;
    actor.provokedTimer = 18;
    if (actor.sleeping) {
      actor.sleeping = false;
      actor.panicTimer = 7.5;
    }
    if (amount < 0) {
      actor.hp = Math.min(actor.maxHp, actor.hp - amount);
      return false;
    }
    // Deep-freeze brittle state (>=3.0 Chemistry Freeze): 1.5x damage from all sources!
    let finalAmt = actor.fragileTimer > 0 ? amount * 1.5 : amount;
    // Tank frontal hex-shield halves frontal impact unless breached by evolved Mechanics / AoE / Bio DoT!
    if (
      !ignoreShield &&
      actor.archetype === 'tank' &&
      impulse &&
      impulse.x * impulse.x + impulse.z * impulse.z > 0.25
    ) {
      const fwdX = Math.sin(actor.yaw);
      const fwdZ = Math.cos(actor.yaw);
      const impLen = Math.hypot(impulse.x, impulse.z);
      const dot = (impulse.x * fwdX + impulse.z * fwdZ) / Math.max(0.01, impLen);
      if (dot < -0.25) {
        finalAmt *= 0.45;
      }
    }
    actor.hp = Math.max(0, actor.hp - finalAmt);
    if (impulse) {
      const knockScale = !ignoreShield && actor.archetype === 'tank' ? 0.45 : 1.0;
      actor.vel.addScaledVector(impulse, knockScale);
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
    if (actor.sleeping) {
      actor.sleeping = false;
      actor.panicTimer = 7.5;
    }
    actor.sizeRatio = Math.max(0.28, actor.sizeRatio - deltaRatio);
    if (actor.sizeRatio <= 0.38) {
      this.markDefeated(actor);
      return true;
    }
    return false;
  }

  private spawnMitosisChildren(parent: MembraneActor): void {
    if (parent.hasSplit || this.miniSpawnCounter >= 40) return;
    parent.hasSplit = true;
    const perpX = Math.cos(parent.yaw);
    const perpZ = -Math.sin(parent.yaw);
    for (const side of [-1, 1] as const) {
      const mx = parent.pos.x + perpX * side * 1.6;
      const mz = parent.pos.z + perpZ * side * 1.6;
      if (this.isInsideBuilding(mx, mz, 0.8)) continue;
      const my = this.terrain.heightAt(mx, mz);
      const child = this.createMembrane({
        id: `m_mini_${this.miniSpawnCounter++}`,
        name: '小分裂膜 1.5',
        deptId: 'bio',
        archetype: 'mini',
        gpa: 1.5,
        x: mx,
        y: my + 0.3,
        z: mz,
        color: MEMBRANE_ARCHETYPES.mini.color,
        scale: 0.62,
        hp: 28,
        speedMult: 1.48,
        jumpMult: 0.85,
        isBoss: false,
        isWild: true,
        isFloatingBoss: false,
        defeated: false,
      });
      child.provokedTimer = 16;
      child.vel.set(perpX * side * 6.5, 5.5, perpZ * side * 6.5);
      child.state = 'tumble';
      child.stateTimer = 0.45;
    }
  }

  private emitCheerPulse(actor: MembraneActor): void {
    const geos = getSharedGeos();
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffd242,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(geos.waveRing, mat);
    ring.position.set(actor.pos.x, actor.pos.y + 0.16, actor.pos.z);
    this.group.add(ring);
    this.cheerWaves.push({ mesh: ring, life: 0.65, maxLife: 0.65 });

    // Buff nearby active membranes within 14m!
    for (const other of this.actors) {
      if (other === actor || other.defeated) continue;
      const dx = other.pos.x - actor.pos.x;
      const dz = other.pos.z - actor.pos.z;
      if (dx * dx + dz * dz <= 14 * 14) {
        other.cheerBuffTimer = Math.max(other.cheerBuffTimer, 3.8);
        other.hp = Math.min(other.maxHp, other.hp + 8);
      }
    }
  }

  private emitBioRupture(actor: MembraneActor): void {
    const geos = getSharedGeos();
    const mat = new THREE.MeshBasicMaterial({
      color: 0x6ce844,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(geos.waveRing, mat);
    ring.position.set(actor.pos.x, actor.pos.y + 0.24, actor.pos.z);
    this.group.add(ring);
    this.cheerWaves.push({ mesh: ring, life: 0.55, maxLife: 0.55 });

    const rSq = actor.infectedRuptureRadius * actor.infectedRuptureRadius;
    for (const other of this.actors) {
      if (other === actor || other.defeated || !other.group.visible) continue;
      const dx = other.pos.x - actor.pos.x;
      const dz = other.pos.z - actor.pos.z;
      if (dx * dx + dz * dz <= rSq) {
        other.infectedTimer = Math.max(other.infectedTimer, 5.5);
        other.infectedDps = Math.max(other.infectedDps, actor.infectedDps);
        other.infectedSpreadRadius = Math.max(other.infectedSpreadRadius, actor.infectedSpreadRadius);
        other.infectedCanRupture = actor.infectedCanRupture;
        other.infectedRuptureRadius = actor.infectedRuptureRadius;
        other.infectedRuptureDamage = actor.infectedRuptureDamage;
        this.damageMembrane(other, actor.infectedRuptureDamage, undefined, true);
      }
    }
  }

  private markDefeated(actor: MembraneActor): void {
    if (actor.defeated) return;
    actor.defeated = true;
    actor.state = 'defeated';
    actor.hp = 0;

    if (actor.infectedTimer > 0 && actor.infectedCanRupture) {
      this.emitBioRupture(actor);
    }
    if (actor.archetype === 'splitter' && !actor.isBoss) {
      this.spawnMitosisChildren(actor);
    }

    actor.pos.x -= Math.sin(actor.yaw) * 4.2;
    actor.pos.z -= Math.cos(actor.yaw) * 4.2;
    if (!actor.isFloatingBoss) {
      actor.pos.y = this.groundHeightForActor(actor.pos.x, actor.pos.z, actor.baseScale);
      actor.cachedGroundY = actor.pos.y;
      actor.lastGroundX = actor.pos.x;
      actor.lastGroundZ = actor.pos.z;
    }
    this.applyDefeatedBowPose(actor);
    if (actor.nameplate) {
      actor.group.remove(actor.nameplate);
      (actor.nameplate.material as THREE.SpriteMaterial).dispose();
      const newBadge = this.makeNameplate(`★ ${actor.name}`, '#68a678', actor.isBoss);
      if (newBadge) {
        newBadge.position.set(0, 1.9, 0);
        actor.group.add(newBadge);
        actor.nameplate = newBadge;
      }
    }
    this.onMembraneDefeated?.(actor);
  }

  private applyDefeatedBowPose(actor: MembraneActor): void {
    this.setOrbPose(actor, 1.16, 0, 1.10, 0.78, 1.08, -0.60, 0.24, -0.60, -0.24, 0.05);
    actor.edgeMat.color.setHex(0x78a885);
    actor.ringMat?.color.setHex(0x68b878);
    const calm = new THREE.Color(actor.bodyColorHex).lerp(new THREE.Color(0xf6f2e2), 0.32);
    for (const bm of actor.bodyMats) {
      bm.color.copy(calm);
      bm.emissive.copy(calm);
      bm.emissiveIntensity = 0.08;
    }
    actor.group.position.copy(actor.pos);
  }

  applyWorshipCyclePose(actor: MembraneActor, cycle01: number): void {
    const t = ((cycle01 % 1) + 1) % 1;
    if (t < 0.44) {
      const u = t / 0.44;
      const syncWave = Math.sin(u * Math.PI * 3.0);
      const rx = -0.22 - Math.abs(syncWave) * 0.08;
      const handPitch = -0.82 + syncWave * 0.24;
      this.setOrbPose(actor, rx, 0, 1.0, 1.0, 1.0, handPitch, -0.22, handPitch, 0.22, 0.04);
    } else if (t < 0.56) {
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

  applyVehicleBump(playerPos: THREE.Vector3, playerSpeed: number): number {
    if (playerSpeed < 4.0) return 0;
    let bumped = 0;
    for (const m of this.actors) {
      if (m.defeated || m.isFloatingBoss) continue;
      const dx = m.pos.x - playerPos.x;
      const dz = m.pos.z - playerPos.z;
      const distSq = dx * dx + dz * dz;
      const hitR = 1.6 + m.baseScale * 0.55;
      if (distSq < hitR * hitR && distSq > 1e-4) {
        const dist = Math.sqrt(distSq);
        m.sleeping = false;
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
    let bestDSq = maxDist * maxDist;
    for (const m of this.actors) {
      const dx = m.pos.x - playerPos.x;
      const dz = m.pos.z - playerPos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDSq && Math.abs(m.pos.y - playerPos.y) < 18) {
        bestDSq = dSq;
        best = m;
      }
    }
    return best;
  }

  getNearestActiveBoss(playerPos: THREE.Vector3, maxDist = 75): MembraneActor | null {
    let best: MembraneActor | null = null;
    let bestDSq = maxDist * maxDist;
    for (const m of this.actors) {
      if (!m.isBoss) continue;
      const dx = m.pos.x - playerPos.x;
      const dz = m.pos.z - playerPos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDSq) {
        bestDSq = dSq;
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
    emGpa = 3.7,
  ): void {
    const emEvo = emFieldActive ? calcElectromagnetismEvolution(emGpa) : null;
    // Dynamic ecological wild spawner & despawner (persistent bosses & squads stay anchored!)
    this.tickDynamicSpawner(dt, playerPos);

    // 0. Animate expanding cheerleader / bio-rupture aura rings
    for (let i = this.cheerWaves.length - 1; i >= 0; i--) {
      const w = this.cheerWaves[i];
      w.life -= dt;
      const t = 1 - Math.max(0, w.life / w.maxLife);
      const sc = 1 + t * 13.5;
      w.mesh.scale.set(sc, 1, sc);
      (w.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.72 * (1 - t));
      if (w.life <= 0) {
        this.group.remove(w.mesh);
        (w.mesh.material as THREE.Material).dispose();
        this.cheerWaves.splice(i, 1);
      }
    }

    // 1. Check fast-moving Rapier3D dynamic boxes colliding with nearby active membranes (true kinetic energy!)
    const nowMs = performance.now();
    for (const rec of this.physics.dynamicBodies) {
      const lv = rec.body.linvel();
      const spd = Math.hypot(lv.x, lv.y, lv.z);
      if (spd < 3.0) continue;
      const bt = rec.body.translation();
      const boxRadius = Math.max(rec.halfExtents[0], rec.halfExtents[1], rec.halfExtents[2]);
      for (const m of this.actors) {
        if (m.defeated || !m.group.visible) continue;
        const lastHit = rec.hitCooldowns.get(m.id);
        if (lastHit !== undefined && nowMs - lastHit < 220) continue;
        const hitR = 0.85 + boxRadius + m.baseScale * 0.65;
        const dx = bt.x - m.pos.x;
        const dz = bt.z - m.pos.z;
        if (dx * dx + dz * dz > hitR * hitR) continue;
        const d = Math.hypot(dx, bt.y - (m.pos.y + 0.9 * m.baseScale), dz);
        if (d < hitR) {
          rec.hitCooldowns.set(m.id, nowMs);
          const dmg = calcMechanicsKineticDamage(rec.mass, spd);
          const kbScale = 0.42 + rec.mass * 0.14;
          this.damageMembrane(
            m,
            dmg,
            new THREE.Vector3(lv.x * kbScale, 3.4 + rec.mass * 0.9, lv.z * kbScale),
            rec.armorBreak,
          );
          if (rec.pierceLeft > 0) {
            rec.pierceLeft--;
            rec.body.setLinvel({ x: lv.x * 0.72, y: Math.max(1.5, lv.y * 0.7), z: lv.z * 0.72 }, true);
          } else {
            rec.body.setLinvel({ x: -lv.x * 0.25, y: Math.abs(lv.y) * 0.3, z: -lv.z * 0.25 }, true);
          }
        }
      }
    }

    const playerRank = gpaIndex(playerWeightedGpa);

    // 2. Update each membrane with Distance-LOD Culling (silky FPS even at 250+ membranes!)
    for (let i = 0; i < this.actors.length; i++) {
      const m = this.actors[i];
      const dx = playerPos.x - m.pos.x;
      const dz = playerPos.z - m.pos.z;
      const distSq = dx * dx + dz * dz;

      // Hard distance visibility cull (squad-controlled members always stay active!)
      const visRadius = m.isBoss ? 240 : 78;
      if (!m.squadControlled && distSq > visRadius * visRadius) {
        if (m.group.visible) m.group.visible = false;
        continue;
      }
      if (!m.group.visible) m.group.visible = true;

      // Nameplate, Ground-Ring & Shadow LOD
      if (m.nameplate) {
        const npRad = m.isBoss ? 85 : 24;
        m.nameplate.visible = distSq < npRad * npRad;
      }
      if (m.ringMesh) {
        m.ringMesh.visible = m.isBoss || distSq < 34 * 34;
      }
      if (m.bodyMesh) {
        m.bodyMesh.castShadow = m.isBoss || distSq < 38 * 38;
      }

      if (m.defeated) {
        const breath = Math.sin(elapsed * 1.6 + m.phase) * 0.03;
        this.setOrbPose(
          m,
          1.16 + breath,
          0,
          1.10 + breath * 0.3,
          0.78 - breath * 0.25,
          1.08 + breath * 0.3,
          -0.60,
          0.24,
          -0.60,
          -0.24,
          0.05,
        );
        m.group.position.copy(m.pos);
        continue;
      }

      // Status timers
      if (m.provokedTimer > 0) m.provokedTimer = Math.max(0, m.provokedTimer - dt);
      if (m.attackCooldown > 0) m.attackCooldown = Math.max(0, m.attackCooldown - dt);
      if (m.linearFrozenTimer > 0) m.linearFrozenTimer = Math.max(0, m.linearFrozenTimer - dt);
      if (m.panicTimer > 0) m.panicTimer = Math.max(0, m.panicTimer - dt);
      if (m.cheerBuffTimer > 0) m.cheerBuffTimer = Math.max(0, m.cheerBuffTimer - dt);
      if (m.fragileTimer > 0) m.fragileTimer = Math.max(0, m.fragileTimer - dt);

      if (m.sizeRatio < 1.0 && m.heatLevel <= 0) {
        m.sizeRatio = Math.min(1.0, m.sizeRatio + 0.025 * dt);
      }
      if (Math.abs(m.heatLevel) > 0.01) {
        m.heatLevel *= Math.max(0, 1 - 0.35 * dt);
      } else {
        m.heatLevel = 0;
      }

      // Bio infection DoT (scales with Biology GPA & ignores frontal armor!) + contagion spread
      if (m.infectedTimer > 0) {
        m.infectedTimer = Math.max(0, m.infectedTimer - dt);
        m.infectionSpreadTimer -= dt;
        this.damageMembrane(m, m.infectedDps * dt, undefined, true);
        if (m.defeated) continue;
        if (m.infectionSpreadTimer <= 0 && m.infectedTimer > 1.8) {
          m.infectionSpreadTimer = 1.35;
          const spR2 = m.infectedSpreadRadius * m.infectedSpreadRadius;
          for (const other of this.actors) {
            if (other === m || other.defeated || other.infectedTimer > 0.5 || !other.group.visible) continue;
            const odx = other.pos.x - m.pos.x;
            const odz = other.pos.z - m.pos.z;
            if (odx * odx + odz * odz < spR2) {
              other.infectedTimer = m.infectedTimer * 0.72;
              other.infectedDps = Math.max(other.infectedDps, m.infectedDps);
              other.infectedSpreadRadius = Math.max(other.infectedSpreadRadius, m.infectedSpreadRadius);
              other.infectedCanRupture = m.infectedCanRupture;
              other.infectedRuptureRadius = m.infectedRuptureRadius;
              other.infectedRuptureDamage = m.infectedRuptureDamage;
            }
          }
        }
      }

      // Dirty-flagged status tinting (zero work for normal untinted membranes!)
      const needsTint =
        Math.abs(m.heatLevel) > 0.08 ||
        m.fragileTimer > 0 ||
        m.infectedTimer > 0 ||
        m.linearFrozenTimer > 0 ||
        m.cheerBuffTimer > 0;
      if (needsTint || m.hasStatusTint) {
        _scratchStatusTint.setHex(m.bodyColorHex);
        _scratchRingTint.setHex(m.bodyColorHex);
        if (m.heatLevel > 0.08) {
          const k = Math.min(1, m.heatLevel);
          _scratchStatusTint.lerp(_colHeat, k * 0.78);
          _scratchRingTint.lerp(_colHeatRing, k);
        } else if (m.heatLevel < -0.08 || m.fragileTimer > 0) {
          const k = m.fragileTimer > 0 ? 0.92 : Math.min(1, -m.heatLevel);
          _scratchStatusTint.lerp(_colCold, k * 0.82);
          _scratchRingTint.lerp(_colColdRing, k);
        }
        if (m.infectedTimer > 0) {
          _scratchStatusTint.lerp(_colBio, 0.58);
          _scratchRingTint.lerp(_colBioRing, 0.7);
        }
        if (m.linearFrozenTimer > 0) {
          _scratchStatusTint.lerp(_colFrozen, 0.62);
          _scratchRingTint.lerp(_colFrozenRing, 0.7);
        }
        if (m.cheerBuffTimer > 0) {
          _scratchStatusTint.lerp(_colCheer, 0.32);
          _scratchRingTint.lerp(_colCheer, 0.65);
        }
        m.edgeMat.color.copy(_scratchRingTint);
        m.ringMat?.color.copy(_scratchRingTint);
        for (const bm of m.bodyMats) {
          bm.color.copy(_scratchStatusTint);
          bm.emissive.copy(_scratchStatusTint);
          bm.emissiveIntensity = m.cheerBuffTimer > 0 ? 0.28 : 0.14;
        }
        m.hasStatusTint = needsTint;
      }

      // Animate distinct archetype accessory props!
      if (m.animProp) {
        if (m.archetype === 'hover') {
          m.animProp.rotation.y += dt * 2.6;
        } else if (m.archetype === 'splitter') {
          const p = 1 + Math.sin(elapsed * 5.5 + m.phase) * 0.14;
          m.animProp.scale.set(p, 1 / p, p);
        } else if (m.archetype === 'cheerleader') {
          m.animProp.rotation.y += dt * 3.2;
          m.animProp.position.y = 1.06 + Math.sin(elapsed * 6 + m.phase) * 0.1;
        } else if (m.archetype === 'bouncer') {
          m.animProp.rotation.z = Math.sin(elapsed * 8 + m.phase) * 0.16;
        }
      }

      if (m.spawnAnimT < 1) {
        m.spawnAnimT = Math.min(1, m.spawnAnimT + dt * 2.8);
      }
      const popEase = m.spawnAnimT >= 1 ? 1 : 0.15 + 0.85 * (1 - (1 - m.spawnAnimT) ** 3);
      const thermalScale = 1.0 + m.heatLevel * 0.32;
      m.group.scale.setScalar(m.baseScale * m.sizeRatio * thermalScale * popEase);

      if (m.linearFrozenTimer > 0) {
        m.group.scale.x *= 1 + Math.sin(elapsed * 18) * 0.14;
        m.group.position.copy(m.pos);
        continue;
      }

      if (m.squadControlled) {
        continue;
      }

      // Floating 少院 4.3 Boss hovering above Teach 2
      if (m.isFloatingBoss) {
        m.pos.y = m.home.y + Math.sin(elapsed * 1.1 + m.phase) * 2.0 + Math.max(0, m.heatLevel) * 4;
        const bossTargetYaw = Math.atan2(dx, dz);
        let bDiff = bossTargetYaw - m.yaw;
        while (bDiff > Math.PI) bDiff -= Math.PI * 2;
        while (bDiff < -Math.PI) bDiff += Math.PI * 2;
        m.yaw += THREE.MathUtils.clamp(bDiff, -0.8 * dt, 0.8 * dt);
        this.applyWorshipCyclePose(m, (elapsed * 0.36 + m.phase * 0.15) % 1);
        m.group.position.copy(m.pos);
        m.group.rotation.y = m.yaw;
        continue;
      }

      const distXZ = Math.sqrt(distSq);
      const groundY = this.getGroundY(m);
      const isHover = m.archetype === 'hover';
      const hoverTargetY = groundY + 1.85 + Math.sin(elapsed * 2.5 + m.phase) * 0.42;

      // Vertical physics (Hover archetype smoothly levitates unless dive-smashing!)
      if (m.heatLevel > 0.42) {
        m.vel.y = THREE.MathUtils.lerp(m.vel.y, 1.8, dt * 3);
      } else if (isHover && m.state !== 'jump_smash' && m.state !== 'tumble') {
        m.vel.y = THREE.MathUtils.lerp(m.vel.y, (hoverTargetY - m.pos.y) * 4.2, dt * 5);
      } else if (m.pos.y > groundY + 0.05 || m.vel.y > 0) {
        m.vel.y -= 18.0 * dt;
      }

      // EM 3.7 Blue Deflection Field blasts, shocks & stuns airborne / hovering / jumping membranes!
      if (
        emEvo &&
        distXZ < emEvo.fieldRadius &&
        (isHover || m.archetype === 'bouncer' || m.pos.y > groundY + 0.25 || m.state === 'jump_smash')
      ) {
        const pushScale = isHover ? emEvo.fieldPush * 1.35 : emEvo.fieldPush;
        m.vel.x += -(dx / Math.max(0.1, distXZ)) * pushScale * dt;
        m.vel.z += -(dz / Math.max(0.1, distXZ)) * pushScale * dt;
        m.vel.y += (isHover ? 7.5 : 4.8) * dt;
        this.damageMembrane(m, emEvo.fieldShockDps * dt, undefined, true);
        if (m.state === 'jump_smash') {
          m.state = 'tumble';
          m.stateTimer = 0.85;
        }
      }

      // Sleeper ambush wake-up check
      if (m.sleeping) {
        if (distXZ < 11.5 || m.provokedTimer > 0) {
          m.sleeping = false;
          m.panicTimer = 7.0;
          m.vel.y = 5.4; // Startled jump awake!
        } else {
          const snore = Math.sin(elapsed * 2.1 + m.phase) * 0.04;
          this.setOrbPose(
            m,
            0.96 + snore,
            0.14,
            1.08 + snore * 0.4,
            0.80 - snore * 0.4,
            1.08,
            -0.58,
            0.22,
            -0.58,
            -0.22,
            0.04,
          );
          m.pos.y = groundY;
          m.group.position.copy(m.pos);
          m.group.rotation.y = m.yaw;
          continue;
        }
      }

      const cheerMult = m.cheerBuffTimer > 0 ? 1.35 : 1.0;
      const panicMult = m.panicTimer > 0 ? 1.52 : 1.0;
      const effSpeedMult = m.speedMult * cheerMult * panicMult;
      const slowFactor =
        (m.fragileTimer > 0 ? 0.34 : m.heatLevel < -0.1 ? 0.52 : 1.0) *
        (m.infectedTimer > 0 ? 0.65 : 1.0);
      const spec = MEMBRANE_ARCHETYPES[m.archetype];
      const aggroAllowed =
        m.archetype === 'mimic'
          ? m.provokedTimer > 0
          : m.provokedTimer > 0 || m.isBoss || m.panicTimer > 0 || gpaIndex(m.gpa) <= playerRank + 2;
      const aggroRange = m.isBoss ? 34 : spec.aggroRange;

      if (m.state === 'tumble') {
        m.stateTimer -= dt;
        const recU = THREE.MathUtils.clamp(1 - m.stateTimer / 0.95, 0, 1);
        this.applyWorshipCyclePose(m, 0.65 + recU * 0.35);
        m.vel.x *= Math.max(0, 1 - 2.6 * dt);
        m.vel.z *= Math.max(0, 1 - 2.6 * dt);
        if (m.stateTimer <= 0 && (isHover || m.pos.y <= groundY + 0.25)) {
          m.state = 'patrol';
          this.applyWorshipCyclePose(m, 0.05);
        }
      } else if (m.state === 'windup') {
        m.stateTimer -= dt;
        const w = Math.sin(elapsed * 18 + m.phase);
        this.setOrbPose(m, -0.32, 0, 1.08, 0.88, 1.08, -0.96 + w * 0.22, -0.22, -0.96 + w * 0.22, 0.22, 0.04);
        if (m.stateTimer <= 0) {
          m.state = 'jump_smash';
          m.worshipHitDelivered = false;
          const jumpDist = Math.min(12.5, distXZ + 1.6);
          const dirX = dx / Math.max(0.01, distXZ);
          const dirZ = dz / Math.max(0.01, distXZ);
          const vy = isHover ? 2.4 : 7.6 * Math.min(1.48, m.jumpMult);
          m.vel.set(dirX * jumpDist * 1.15 * m.jumpMult, vy, dirZ * jumpDist * 1.15 * m.jumpMult);
        }
      } else if (m.state === 'jump_smash') {
        this.setOrbPose(m, 1.08, 0, 1.08, 0.84, 1.10, -0.56, 0.24, -0.56, -0.24, 0.04);
        const hitRadius = (m.archetype === 'tank' ? 2.55 : 1.85) + m.baseScale * 0.45;
        if (!m.worshipHitDelivered && distXZ < hitRadius && Math.abs(m.pos.y - playerPos.y) < 3.0) {
          m.worshipHitDelivered = true;
          m.attackCooldown = m.archetype === 'coffee' ? 1.35 : 2.5;
          const knockDir = new THREE.Vector3(dx, 0, dz).normalize();
          this.onPlayerWorshipped?.({ membrane: m, knockDir });
        }
        if (m.pos.y <= groundY + 0.08 && m.vel.y < 0) {
          // Juanwang double-hop combo if first smash missed!
          if (m.archetype === 'juanwang' && !m.worshipHitDelivered && m.comboCharges > 0 && distXZ < 10.5) {
            m.comboCharges--;
            m.state = 'windup';
            m.stateTimer = 0.22;
            m.vel.set(0, 2.2, 0);
          } else {
            m.vel.y = 2.6;
            m.vel.x *= 0.45;
            m.vel.z *= 0.45;
            m.state = 'tumble';
            m.stateTimer = m.archetype === 'coffee' ? 0.55 : 0.92;
            m.attackCooldown = Math.max(m.attackCooldown, m.archetype === 'coffee' ? 1.35 : 2.0);
          }
        }
      } else {
        const chasing = aggroAllowed && distXZ < aggroRange;
        m.state = chasing ? 'chase' : 'patrol';
        if (chasing && m.archetype === 'juanwang' && m.attackCooldown <= 0) {
          m.comboCharges = 1;
        }

        // Cheerleader emits buff waves when near player/combat!
        if (m.archetype === 'cheerleader' && distXZ < 34) {
          m.cheerCooldown -= dt;
          if (m.cheerCooldown <= 0) {
            m.cheerCooldown = 4.2;
            this.emitCheerPulse(m);
          }
        }

        const lookAtPlayer = chasing || distXZ < 40;
        if (lookAtPlayer) {
          // Mimic flees AWAY from player when provoked; Coffee orbits/flanks; Sprinter weaves!
          let desiredYaw = Math.atan2(dx, dz);
          if (m.archetype === 'mimic' && chasing) {
            desiredYaw += Math.PI;
          } else if (m.archetype === 'coffee' && chasing && distXZ > 4.5) {
            desiredYaw += m.flankSign * 0.48;
          } else if (m.archetype === 'sprinter' && chasing && distXZ > 5.0) {
            desiredYaw += Math.sin(elapsed * 5.2 + m.phase) * 0.36;
          } else if (m.archetype === 'cheerleader' && chasing && distXZ < 9.0) {
            // Back off slightly to keep support spacing
            desiredYaw += Math.PI;
          }

          let diff = desiredYaw - m.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const maxTurn = (chasing ? 2.4 : 1.1) * slowFactor * dt;
          m.yaw += THREE.MathUtils.clamp(diff, -maxTurn, maxTurn);

          if (chasing) {
            const holdSupport = m.archetype === 'cheerleader' && distXZ >= 9.0 && distXZ <= 15.0;
            if (!holdSupport) {
              const cycleT = (elapsed * 0.62 * effSpeedMult + m.phase * 0.2) % 1;
              const strideFactor =
                isHover || m.archetype === 'sprinter' || m.archetype === 'coffee' || m.archetype === 'bouncer'
                  ? 1.0
                  : cycleT < 0.46 || cycleT > 0.86
                    ? 1.0
                    : 0.28;
              const moveSpd = 3.5 * effSpeedMult * slowFactor * strideFactor;
              const nextX = m.pos.x + Math.sin(m.yaw) * moveSpd * dt;
              const nextZ = m.pos.z + Math.cos(m.yaw) * moveSpd * dt;
              if (!this.isInsideBuilding(nextX, nextZ)) {
                m.pos.x = nextX;
                m.pos.z = nextZ;
              }
            }

            // Launch worship jump-smash (Mimic & Cheerleader don't suicide-pounce!)
            if (m.archetype !== 'mimic' && m.archetype !== 'cheerleader') {
              const jumpRange = 5.4 * m.jumpMult + m.baseScale * 0.6;
              const canJump = isHover || m.pos.y <= groundY + 0.6;
              if (distXZ < jumpRange && Math.abs(diff) < 0.82 && m.attackCooldown <= 0 && canJump) {
                m.state = 'windup';
                m.stateTimer = m.archetype === 'juanwang' || m.archetype === 'coffee' ? 0.28 : 0.40;
              }
            }
          }
        }

        // Bouncer continuously boing-boing hops even during patrol & chase!
        if (m.archetype === 'bouncer' && m.pos.y <= groundY + 0.08 && m.vel.y <= 0.1) {
          m.vel.y = chasing ? 10.2 : 8.2;
        }

        const cycleSpeed =
          m.archetype === 'cheerleader'
            ? 0.95
            : m.archetype === 'coffee'
              ? 0.85
              : chasing
                ? 0.62 * effSpeedMult
                : 0.44;
        const cycleT = (elapsed * cycleSpeed + m.phase * 0.2) % 1;
        this.applyWorshipCyclePose(m, cycleT);

        if (!isHover && m.archetype !== 'bouncer' && m.pos.y <= groundY + 0.5 && m.vel.y <= 0 && m.heatLevel <= 0.42) {
          const risePop = cycleT >= 0.88 ? Math.sin(((cycleT - 0.88) / 0.12) * Math.PI) * 0.16 : 0;
          m.pos.y = groundY + risePop;
        }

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
      if (Math.abs(m.vel.x) > 0.01 || Math.abs(m.vel.z) > 0.01) {
        const vxNext = m.pos.x + m.vel.x * dt;
        const vzNext = m.pos.z + m.vel.z * dt;
        if (!this.isInsideBuilding(vxNext, vzNext)) {
          m.pos.x = vxNext;
          m.pos.z = vzNext;
        } else {
          m.vel.x *= -0.3;
          m.vel.z *= -0.3;
        }
      }
      m.pos.y += m.vel.y * dt;
      const newGround = this.getGroundY(m);
      if (m.pos.y < newGround) {
        m.pos.y = newGround;
        if (m.vel.y < 0) m.vel.y = 0;
      }
      if (m.pos.y > newGround + 9.0 && (m.heatLevel > 0 || isHover)) {
        m.pos.y = newGround + 9.0;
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

  isInsideBuilding(x: number, z: number, pad = 0.8): boolean {
    for (let i = 0; i < this.buildings.length; i++) {
      const bb = this.buildings[i].bbox;
      if (x >= bb.minx - pad && x <= bb.maxx + pad && z >= bb.minz - pad && z <= bb.maxz + pad) {
        return true;
      }
    }
    return false;
  }

  private makeNameplate(text: string, hexColor: string, isBoss = false): THREE.Sprite | null {
    if (typeof document === 'undefined') return null;
    const cacheKey = `${text}|${hexColor}|${isBoss ? 1 : 0}`;
    let tex = this.nameplateCache.get(cacheKey);
    if (!tex) {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 56;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = isBoss ? 'rgba(34, 24, 18, 0.9)' : 'rgba(255, 252, 244, 0.9)';
      ctx.fillRect(4, 4, 248, 48);
      ctx.strokeStyle = hexColor;
      ctx.lineWidth = isBoss ? 5 : 4;
      ctx.strokeRect(4, 4, 248, 48);
      ctx.fillStyle = isBoss ? '#ffdf8c' : '#242d3d';
      ctx.font = 'bold 22px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text.slice(0, 12), 128, 29);
      tex = new THREE.CanvasTexture(canvas);
      this.nameplateCache.set(cacheKey, tex);
    }
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true }));
    sp.scale.set(isBoss ? 2.3 : 1.75, isBoss ? 0.48 : 0.38, 1);
    return sp;
  }
}
