import * as THREE from 'three';
import type {
  BBox2D,
  BuildingInstance,
  TeleportLocation,
  V21ManifestData,
  V21NodeManifest,
} from '@/types/world';
import type { HighPolyModelMap } from '@/world/AssetLoader';
import type { TerrainSystem } from '@/world/TerrainSystem';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';
import { batchStaticGroup } from '@/render/StaticBatcher';

export interface EnterableBuildingTarget {
  key: string;
  interiorGroup: THREE.Group;
  bbox: BBox2D;
  enterPad?: number;
  exitPad?: number;
}

export interface BuiltV21Campus {
  group: THREE.Group;
  teleports: TeleportLocation[];
  replacedIds: Set<string>;
  v21GateIds: Set<string>;
  hasGuoMoruoPlaza: boolean;
  hasPavilions: boolean;
  hasWestCafe1958: boolean;
  updateShells: (px: number, pz: number, forceExterior?: boolean) => void;
}

interface ShellBinding {
  key: string;
  shell: THREE.Object3D;
  interiorGroup: THREE.Group;
  bbox: BBox2D;
  enterPad: number;
  exitPad: number;
  showingInterior: boolean;
}

/**
 * Sample robust ground height for a V21 asset footprint on mol-game's terrain.
 * Using `mode = 'min'` embeds slopes slightly so large buildings never float;
 * using `mode = 'center'` keeps plazas, gates, and pavilions flush with walkways.
 */
function sampleFootprintY(
  terrain: TerrainSystem,
  cx: number,
  cz: number,
  w: number,
  d: number,
  mode: 'min' | 'center' | 'avg',
): number {
  const yc = terrain.heightAt(cx, cz);
  if (mode === 'center' || (w < 6 && d < 6)) return yc;
  const hx = Math.min(w * 0.36, 36);
  const hz = Math.min(d * 0.36, 36);
  const samples = [
    yc,
    terrain.heightAt(cx - hx, cz - hz),
    terrain.heightAt(cx + hx, cz - hz),
    terrain.heightAt(cx - hx, cz + hz),
    terrain.heightAt(cx + hx, cz + hz),
  ];
  if (mode === 'min') return Math.min(...samples);
  return samples.reduce((a, b) => a + b, 0) / samples.length;
}

/**
 * Compute shortest 2D Euclidean distance from point (px, pz) to an axis-aligned BBox2D (0 when inside).
 */
function distToBBox2D(px: number, pz: number, bb: BBox2D): number {
  const dx = px < bb.minx ? bb.minx - px : px > bb.maxx ? px - bb.maxx : 0;
  const dz = pz < bb.minz ? bb.minz - pz : pz > bb.maxz ? pz - bb.maxz : 0;
  return Math.hypot(dx, dz);
}

/**
 * Locate a named node inside a loaded multi-node glTF scene.
 * Blender glTF exporter keeps ASCII node names intact, or replaces punctuation with `_`.
 */
function findPackNode(packScene: THREE.Group, nodeName: string): THREE.Object3D | null {
  const exact = packScene.getObjectByName(nodeName);
  if (exact) return exact;
  const sanitized = nodeName.replace(/[^A-Za-z0-9_]/g, '_');
  const alt = packScene.getObjectByName(sanitized);
  if (alt) return alt;
  for (const ch of packScene.children) {
    if (ch.name === nodeName || ch.name.startsWith(nodeName) || ch.name.startsWith(sanitized)) {
      return ch;
    }
  }
  return null;
}

const STATIC_HERO_PACKS = [
  'v21_east_grandstand',
  'v21_west_cafe1958',
  'v21_west_bus_station',
  'v21_east_main_gate',
  'v21_mid_west_gate',
  'v21_west_east_gate',
  'v21_guomoruo_plaza',
  'v21_pavilions_lakes',
  'v21_west_library_plaza',
  'v21_mid_sports_complex',
] as const;

const CAMPUS_BUILDING_PACKS = [
  'v21_west_buildings',
  'v21_mid_buildings',
  'v21_east_buildings',
] as const;

const ENTERABLE_SHELL_PACK_TO_KEY: Array<{ packId: string; targetKey: string; shellNode?: string; alwaysNode?: string }> = [
  { packId: 'v21_shell_teach1', targetKey: 'teach1' },
  { packId: 'v21_shell_teach2', targetKey: 'teach2' },
  { packId: 'v21_shell_teach3', targetKey: 'teach3' },
  { packId: 'v21_shell_teach5', targetKey: 'teach5' },
  { packId: 'v21_shell_mid_dorm6', targetKey: 'mid_dorm6' },
  { packId: 'v21_shell_mid_gym', targetKey: 'gym' },
  { packId: 'v21_shell_mid_art', targetKey: 'art' },
  {
    packId: 'v21_shell_east_cafe1958',
    targetKey: 'east_ustc1958_cafe',
    shellNode: 'cafe_shell',
    alwaysNode: 'cafe_terrace',
  },
];

/**
 * Assembles ALL 22 USTC V21 Real-Architecture Blender GLB packs into mol-game:
 *  - ~245 individual West/Mid/East campus buildings snapped per-building to mol-game terrain
 *  - 10 bespoke V7-V21 hero landmarks (East Grandstand, West 1958 Cafe, West Bus Station,
 *    East Main Gate + 40th Anniv Monument, Mid West Gate, West East Gate, Guo Moruo Plaza + Bronze Statue,
 *    Yexi Pavilion + Bridge + Yijian Pavilion, West Library + South Plaza, Mid Sports Complex)
 *  - ALL 8 Enterable-Interior buildings' real-USTC V21 exterior shells with smooth proximity/interior switching
 *    so players see authentic V21 architecture from outside and walk seamlessly into full interiors!
 */
export function buildV21CampusAssets(
  buildings: BuildingInstance[],
  terrain: TerrainSystem,
  physics: PhysicsWorld,
  models: HighPolyModelMap,
  manifest: V21ManifestData | null | undefined,
  enterableTargets: Map<string, EnterableBuildingTarget>,
): BuiltV21Campus {
  const root = new THREE.Group();
  root.name = 'ustc-v21-real-campus';

  // Spatial campus chunks so Three.js frustum-culls the other 2 campuses in Color, G-Buffer & Shadow passes!
  const westStatic = new THREE.Group();
  westStatic.name = 'ustc-v21-static-west';
  const midStatic = new THREE.Group();
  midStatic.name = 'ustc-v21-static-mid';
  const eastStatic = new THREE.Group();
  eastStatic.name = 'ustc-v21-static-east';
  root.add(westStatic, midStatic, eastStatic);

  const shellsGroup = new THREE.Group();
  shellsGroup.name = 'ustc-v21-enterable-shells';
  root.add(shellsGroup);

  const teleports: TeleportLocation[] = [];
  const replacedIds = new Set<string>();
  const v21GateIds = new Set<string>();
  const shellBindings: ShellBinding[] = [];

  if (!manifest?.packs) {
    return {
      group: root,
      teleports,
      replacedIds,
      v21GateIds,
      hasGuoMoruoPlaza: false,
      hasPavilions: false,
      hasWestCafe1958: false,
      updateShells: () => {},
    };
  }

  for (const rid of manifest.replaced_mol_ids ?? []) {
    replacedIds.add(rid);
  }

  const buildingById = new Map<string, BuildingInstance>();
  for (const b of buildings) {
    buildingById.set(b.id, b);
    buildingById.set(b.mapId, b);
  }

  const placeStaticNode = (
    obj: THREE.Object3D,
    node: V21NodeManifest,
    packId: string,
    addCollider: boolean,
  ) => {
    const [mx, mz] = node.mol_xz;
    const [w, h, d] = node.size;

    let seatMode: 'min' | 'center' | 'avg' = 'min';
    let yOffset = -0.22;
    if (
      node.kind === 'gate' ||
      node.kind === 'plaza' ||
      packId === 'v21_west_bus_station' ||
      node.nodeName === 'cafe_terrace'
    ) {
      seatMode = 'center';
      yOffset = -0.06;
    } else if (node.kind === 'pavilion') {
      seatMode = 'center';
      yOffset = node.nodeName === 'yexi_bridge_v21' ? 0.08 : -0.14;
    } else if (packId === 'v21_mid_sports_complex' || packId === 'v21_west_cafe1958') {
      seatMode = 'avg';
      yOffset = -0.35;
    }

    const gy = sampleFootprintY(terrain, mx, mz, w, d, seatMode);
    obj.position.set(mx, gy + yOffset, mz);
    const targetChunk = mx < -250 ? westStatic : mx > 310 ? eastStatic : midStatic;
    targetChunk.add(obj);

    if (addCollider && w > 1.5 && d > 1.5 && h > 1.2) {
      // Never block open roadways, bridges, plazas, or gate passages
      const matched = node.molId ? buildingById.get(node.molId) : undefined;
      if (matched) {
        const bb = matched.bbox;
        physics.addBoxCollider(
          bb.cx,
          gy + Math.max(h, matched.height) * 0.5,
          bb.cz,
          Math.max(1.2, bb.w * 0.46),
          Math.max(2.0, Math.max(h, matched.height) * 0.5),
          Math.max(1.2, bb.d * 0.46),
        );
      } else {
        physics.addBoxCollider(
          mx,
          gy + h * 0.5,
          mz,
          Math.max(1.2, w * 0.45),
          Math.max(2.0, h * 0.5),
          Math.max(1.2, d * 0.45),
        );
      }
    }
  };

  // 1. Place all 10 Bespoke Hero Landmark / Gate / Plaza / Pavilion Packs
  for (const packId of STATIC_HERO_PACKS) {
    const packMeta = manifest.packs[packId];
    const packScene = models.get(packId);
    if (!packMeta || !packScene) continue;

    if (packId === 'v21_east_main_gate') v21GateIds.add('east_west');
    if (packId === 'v21_mid_west_gate') v21GateIds.add('mid_west');
    if (packId === 'v21_west_east_gate') v21GateIds.add('west_east');

    for (const node of packMeta.nodes) {
      const src = packMeta.nodes.length === 1 ? packScene : findPackNode(packScene, node.nodeName);
      if (!src) continue;
      const cloned = src.clone(true);
      const shouldCollide =
        packId === 'v21_east_grandstand' ||
        packId === 'v21_west_library_plaza' ||
        packId === 'v21_west_cafe1958';
      placeStaticNode(cloned, node, packId, shouldCollide);

      // Special lightweight pedestal collider for Guo Moruo bronze statue (plaza stays 100% walkable!)
      if (packId === 'v21_guomoruo_plaza') {
        const stX = 613.2;
        const stZ = -170.3;
        const stY = terrain.heightAt(stX, stZ);
        physics.addBoxCollider(stX, stY + 2.0, stZ, 2.4, 2.0, 2.2);
      }
    }
  }

  // 2. Place ALL ~245 Individual West / Mid / East Campus Buildings (each individually snapped to terrain!)
  for (const packId of CAMPUS_BUILDING_PACKS) {
    const packMeta = manifest.packs[packId];
    const packScene = models.get(packId);
    if (!packMeta || !packScene) continue;

    for (const node of packMeta.nodes) {
      const src = findPackNode(packScene, node.nodeName);
      if (!src) continue;
      const cloned = src.clone(true);
      placeStaticNode(cloned, node, packId, true);
    }
  }

  // 3. Place ALL 8 Enterable-Building V21 Exterior Shells + Dynamic Proximity/Interior Switcher
  for (const spec of ENTERABLE_SHELL_PACK_TO_KEY) {
    const packMeta = manifest.packs[spec.packId];
    const packScene = models.get(spec.packId);
    if (!packMeta || !packScene) continue;

    // Optional always-visible companion node (e.g. East 1958 Cafe outdoor wooden deck, umbrellas & tables)
    if (spec.alwaysNode) {
      const alwaysMeta = packMeta.nodes.find((n) => n.nodeName === spec.alwaysNode);
      const alwaysSrc = findPackNode(packScene, spec.alwaysNode);
      if (alwaysMeta && alwaysSrc) {
        placeStaticNode(alwaysSrc.clone(true), alwaysMeta, spec.packId, false);
      }
    }

    const target = enterableTargets.get(spec.targetKey);
    if (!target) continue;

    const shellMeta = spec.shellNode
      ? packMeta.nodes.find((n) => n.nodeName === spec.shellNode)
      : packMeta.nodes[0];
    const shellSrc = spec.shellNode ? findPackNode(packScene, spec.shellNode) : packScene;
    if (!shellMeta || !shellSrc) continue;

    const shellObj = shellSrc.clone(true);
    const [mx, mz] = shellMeta.mol_xz;
    const [w, , d] = shellMeta.size;
    const gy = sampleFootprintY(terrain, mx, mz, w, d, spec.targetKey === 'east_ustc1958_cafe' ? 'center' : 'min');
    shellObj.position.set(mx, gy - 0.14, mz);
    shellObj.name = `v21_shell_${spec.targetKey}`;
    shellsGroup.add(shellObj);

    shellBindings.push({
      key: spec.targetKey,
      shell: shellObj,
      interiorGroup: target.interiorGroup,
      bbox: target.bbox,
      enterPad: target.enterPad ?? 4.8,
      exitPad: target.exitPad ?? 7.8,
      showingInterior: false,
    });
  }

  // 4. Merge static V21 buildings per campus chunk (~30-45 DC per campus, 100% frustum-cullable!)
  batchStaticGroup(westStatic);
  batchStaticGroup(midStatic);
  batchStaticGroup(eastStatic);

  // 5. Add Showcase Quick-Teleports for newly added V21 landmarks!
  const gsMeta = manifest.packs.v21_east_grandstand?.nodes[0];
  if (gsMeta && models.has('v21_east_grandstand')) {
    const tx = gsMeta.mol_xz[0] + 34;
    const tz = gsMeta.mol_xz[1];
    teleports.push({
      id: 'v21_east_grandstand_tp',
      label: '东区运动场主席台',
      campus: 'east',
      x: tx,
      y: terrain.heightAt(tx, tz) + 0.3,
      z: tz,
      yaw: Math.PI * 0.5,
      note: 'V21 实景还原：红底挑檐主席台 + 南北四段 24 排黄褐/青绿露天看台与折返梯',
    });
  }

  const wcMeta = manifest.packs.v21_west_cafe1958?.nodes[0];
  if (wcMeta && models.has('v21_west_cafe1958')) {
    const tx = wcMeta.mol_xz[0] - 8;
    const tz = wcMeta.mol_xz[1] + 22;
    teleports.push({
      id: 'v21_west_cafe1958_tp',
      label: '西区 1958 咖啡馆',
      campus: 'west',
      x: tx,
      y: terrain.heightAt(tx, tz) + 0.3,
      z: tz,
      yaw: 0,
      note: 'V21 实景双弧学术交流空间、亲水木露台、紫藤花架与济慈路西区校车站',
    });
  }

  const yjMeta = manifest.packs.v21_pavilions_lakes?.nodes.find((n) => n.nodeName === 'yijian_pavilion_v21');
  if (yjMeta && models.has('v21_pavilions_lakes')) {
    const tx = yjMeta.mol_xz[0] - 12;
    const tz = yjMeta.mol_xz[1] + 10;
    teleports.push({
      id: 'v21_yijian_pavilion_tp',
      label: '眼镜湖 · 一鉴亭',
      campus: 'east',
      x: tx,
      y: terrain.heightAt(tx, tz) + 0.3,
      z: tz,
      yaw: -Math.PI * 0.75,
      note: 'V21 眼镜湖畔一鉴亭实景高模',
    });
  }

  // Smooth proximity & interior-entry switcher with 3m hysteresis (ZERO flicker, ZERO Z-fighting!)
  let initialized = false;
  const updateShells = (px: number, pz: number, forceExterior = false) => {
    for (const b of shellBindings) {
      let wantInterior = false;
      if (!forceExterior) {
        const dist = distToBBox2D(px, pz, b.bbox);
        if (!initialized) {
          wantInterior = dist <= b.enterPad;
        } else if (b.showingInterior) {
          wantInterior = dist < b.exitPad;
        } else {
          wantInterior = dist <= b.enterPad;
        }
      }
      b.showingInterior = wantInterior;
      b.shell.visible = !wantInterior;
      b.interiorGroup.visible = wantInterior;
    }
    initialized = true;
  };

  return {
    group: root,
    teleports,
    replacedIds,
    v21GateIds,
    hasGuoMoruoPlaza: Boolean(models.has('v21_guomoruo_plaza') && manifest.packs.v21_guomoruo_plaza),
    hasPavilions: Boolean(models.has('v21_pavilions_lakes') && manifest.packs.v21_pavilions_lakes),
    hasWestCafe1958: Boolean(models.has('v21_west_cafe1958') && manifest.packs.v21_west_cafe1958),
    updateShells,
  };
}
