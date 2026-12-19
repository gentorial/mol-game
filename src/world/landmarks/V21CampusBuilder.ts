import * as THREE from 'three';
import type {
  BBox2D,
  BuildingInstance,
  Point2,
  TeleportLocation,
  V21ManifestData,
  V21NodeManifest,
} from '@/types/world';
import type { HighPolyModelMap } from '@/world/AssetLoader';
import type { TerrainSystem } from '@/world/TerrainSystem';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';
import { batchStaticGroup } from '@/render/StaticBatcher';
import type { ToonMaterials } from '@/render/ToonMaterials';
import { BlueprintBuilder } from '@/world/BlueprintBuilder';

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

// Match the rotated hexagon of yexi_pavilion_v21. Its six corners span almost
// a metre of relief on the island, so a centre-height offset leaves a gap.
function seatYexiPavilion(
  group: THREE.Group, x: number, z: number, terrain: TerrainSystem, materials: ToonMaterials, physics: PhysicsWorld,
): number {
  const corners: Point2[] = [
    [2.278, 3.376], [4.063, -0.285], [1.785, -3.661],
    [-2.278, -3.376], [-4.063, 0.285], [-1.785, 3.661],
  ];
  const ground = corners.map(([dx, dz]) => terrain.heightAt(x + dx, z + dz));
  const floor = Math.max(...ground) + 0.06;
  const base = new BlueprintBuilder('yexi-pavilion-base', materials, physics);
  // Inset the supporting stonework just inside the original stone fascia.
  const footprint: Point2[] = corners.map(([dx, dz]) => [x + dx * 0.995, z + dz * 0.995]);
  base.addPolySlab(footprint, floor - 0.01, floor - Math.min(...ground) + 0.2, 0xbcb6ad);

  // The open southern bay faces the path from the bridge.
  const dx = (corners[0][0] + corners[5][0]) / 2;
  const dz = (corners[0][1] + corners[5][1]) / 2;
  const len = Math.hypot(dx, dz);
  const nx = dx / len;
  const nz = dz / len;
  const landing = terrain.heightAt(x + dx + nx * 1.4, z + dz + nz * 1.4);
  base.addEntranceSteps(x + dx - nx * 0.13, z + dz - nz * 0.13, nx, nz, Math.atan2(nx, nz),
    1.05, floor - 0.18, floor - landing - 0.18);
  group.add(base.group);
  return floor - 0.355;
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

// CampusGatesBuilder owns the two north gates, TerrainSystem owns the
// hilltop student exchange centre. Match source IDs because nearby CMAB
// buildings may share a fallback map ID with a gate.
const CUSTOM_OSM_IDS = new Set(['1135310350', '259958053', '1135842423']);

// Use the loaded mesh for open sheds and mismatched footprints. On the
// library, keep the large structural faces and build the low steps separately.
function addArchitectureCollider(obj: THREE.Object3D, physics: PhysicsWorld, structuralOnly = false): boolean {
  obj.updateWorldMatrix(true, true);
  const vertices: number[] = [];
  const indices: number[] = [];
  const tri = new THREE.Triangle();
  const point = new THREE.Vector3();
  obj.traverse((m) => {
    if (!(m instanceof THREE.Mesh)) return;
    const { index, attributes } = m.geometry;
    const pos = attributes.position;
    if (!pos) return;
    const remap = new Map<number, number>();
    for (let i = 0; i < (index?.count ?? pos.count); i += 3) {
      const a = index ? index.getX(i) : i;
      const b = index ? index.getX(i + 1) : i + 1;
      const c = index ? index.getX(i + 2) : i + 2;
      if (structuralOnly) {
        tri.setFromAttributeAndIndices(pos, a, b, c);
        const area = tri.getArea();
        if (area < 0.4) continue;
        const top = Math.max(tri.a.y, tri.b.y, tri.c.y);
        // The two ramps rise 0.60 m across 7.26 m. Keep their four large
        // sloping faces even though they sit below the entrance detail cutoff.
        const ramp = area >= 8 && top - Math.min(tri.a.y, tri.b.y, tri.c.y) >= 0.2;
        if (top < 1.1 && !ramp) continue;
      }
      for (const v of [a, b, c]) {
        let offset = remap.get(v);
        if (offset === undefined) {
          offset = vertices.length / 3;
          remap.set(v, offset);
          point.fromBufferAttribute(pos, v).applyMatrix4(m.matrixWorld);
          vertices.push(point.x, point.y, point.z);
        }
        indices.push(offset);
      }
    }
  });
  return indices.length > 0 && !!physics.addTrimeshCollider(new Float32Array(vertices), new Uint32Array(indices));
}

// The entrance axis sits 15 m west of the tower centre. Use the V19
// architectural coordinates so including the forecourt cannot shift the steps.
function seatWestLibrary(node: V21NodeManifest, terrain: TerrainSystem, physics: PhysicsWorld): number {
  const x = node.mol_xz[0] - node.v21_center[0] - 476.085;
  const z = node.mol_xz[1] + node.v21_center[1] - 218.23;
  const y = terrain.heightAt(x, z) + 0.02 - 0.162;
  const box = (dx: number, dz: number, w: number, d: number, top: number) =>
    physics.addBoxCollider(x + dx, y + top / 2, z + dz, w / 2, top / 2, d / 2, -0.02);
  box(-2.49, 8.15, 29.95, 23.02, 0.162);
  box(0, 0, 9.12, 5.74, 0.762);
  for (let i = 0; i < 4; i++) {
    box(-0.076 + i * 0.007, 3.834 - i * 0.35, 6.98, 0.352, 0.312 + i * 0.15);
  }
  // Plinths beside the steps, red stone planters and glass entrance wall.
  for (const side of [-1, 1]) {
    box(side * 4.014 - 0.069, 3.473 + side * 0.080, 1.085, 1.27, 1.007);
  }
  box(-8.607, 10.302, 8.4, 9.7, 0.536);
  box(8.19, 10.638, 8.4, 9.7, 0.536);
  box(0.075, -3.89, 10.4, 2, 14.8);
  return y;
}

// Preserve the ground-level passage between the two flights. All stair
// coordinates are relative to the centre of the upper landing in the GLB.
function seatEastLibrary(x: number, z: number, terrain: TerrainSystem, physics: PhysicsWorld): number {
  const y = terrain.heightAt(x, z + 22.5) - 0.02;
  const yaw = 0.06;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const box = (u: number, v: number, w: number, d: number, top: number, bottom = 0) =>
    physics.addBoxCollider(x + 0.371 + u * c + v * s, y + (top + bottom) / 2,
      z + 14.677 - u * s + v * c, w / 2, (top - bottom) / 2, d / 2, yaw);
  box(0, 0, 13.78, 2.7, 3.23, 2.77);
  box(0, -1.87, 13.78, 1, 10.56);
  for (const side of [-1, 1]) {
    box(side * 7.28, -0.1, 0.86, 1.65, 10.56);
    for (let i = 0; i < 19; i++) {
      const v = 7.60 - 0.345 * i;
      const top = 0.16 + 0.168 * i;
      box(side * 4.42, v, 4.21, 0.38, top);
      box(side * 2.45, v, 0.65, 0.38, top + 1.1);
      box(side * 6.48, v, 0.65, 0.38, top + 1.1);
    }
  }
  return y;
}

// The centre courtyard is open above the podium. Match the three upper wings
// independently instead of filling the void up to the highest roof.
function addMedicalCentre(physics: PhysicsWorld, x: number, y: number, z: number): void {
  const box = (dx: number, dz: number, w: number, d: number, bottom: number, top: number) =>
    physics.addBoxCollider(x + dx, y + (top + bottom) / 2, z + dz, w / 2, (top - bottom) / 2, d / 2, Math.PI / 180);
  box(0.072, 0.708, 151.2, 66, 0, 10.323);
  box(0.447, -18.781, 144, 23, 10.323, 50.323);
  box(0.447, -18.781, 5.1, 3.85, 50.323, 52.648);
  for (const dx of [-61.553, 61.447]) {
    box(dx, 11.219, 23, 41, 10.323, 50.323);
    box(dx, 11.219, 3.85, 5.1, 50.323, 52.648);
  }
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
  // Teach 3 and 5 keep their walkable facades even at a distance.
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

/** Place loaded V21 buildings, landmarks and compatible exterior shells. */
export function buildV21CampusAssets(
  buildings: BuildingInstance[],
  terrain: TerrainSystem,
  physics: PhysicsWorld,
  models: HighPolyModelMap,
  manifest: V21ManifestData | null | undefined,
  enterableTargets: Map<string, EnterableBuildingTarget>,
  materials: ToonMaterials,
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

  // The manifest also lists obsolete overlapping map footprints. Only hide
  // them when the pack containing their replacement actually loaded.
  const overlapOwners: Record<string, string> = {
    east_osm_265032063_58: 'v21_east_buildings',
    mid_ov_94: 'v21_mid_buildings',
    west_ov_287: 'v21_west_buildings',
    swim: 'v21_mid_sports_complex',
  };
  const replacementIds = new Set(manifest.replaced_mol_ids);
  for (const id of replacementIds) {
    const owner = overlapOwners[id];
    if (owner && models.has(owner) && manifest.packs[owner]) replacedIds.add(id);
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
      yOffset = -0.14;
    } else if (packId === 'v21_mid_sports_complex' || packId === 'v21_west_cafe1958') {
      seatMode = 'avg';
      yOffset = -0.35;
    }

    const gy = sampleFootprintY(terrain, mx, mz, w, d, seatMode);
    const targetChunk = mx < -250 ? westStatic : mx > 310 ? eastStatic : midStatic;
    let baseY = gy + yOffset;
    if (node.nodeName === 'yexi_pavilion_v21') {
      baseY = seatYexiPavilion(targetChunk, mx, mz, terrain, materials, physics);
    } else if (packId === 'v21_west_library_plaza') {
      baseY = seatWestLibrary(node, terrain, physics);
    } else if (node.molId === 'east_library') {
      baseY = seatEastLibrary(mx, mz, terrain, physics);
    } else if (node.molId === 'east_osm_1135725449_318') {
      // Observatory shares the physics building's foundation, not the terrain below it.
      const parent = manifest.packs[packId].nodes.find((n) => n.molId === 'east_osm_1135310341_252');
      if (!parent) return;
      const [px, pz] = parent.mol_xz;
      const [pw, , pd] = parent.size;
      baseY = sampleFootprintY(terrain, px, pz, pw, pd, 'min') - 0.22 + node.v21_z0 - parent.v21_z0;
    }
    obj.position.set(mx, baseY, mz);
    targetChunk.add(obj);
    if (node.molId && replacementIds.has(node.molId)) replacedIds.add(node.molId);

    if (addCollider && w > 1.5 && d > 1.5 && h > 1.2) {
      if (node.molId === 'west_osm_1135310331_246') {
        addMedicalCentre(physics, mx, baseY, mz);
        return;
      }
      if (packId === 'v21_west_library_plaza' && addArchitectureCollider(obj, physics, true)) return;

      // Some old map IDs refer to a neighbouring building or to an entire
      // compound. Do not place a solid box outside the rendered structure.
      let bb = node.molId ? buildingById.get(node.molId)?.bbox : undefined;
      if (node.molId === 'east_osm_1135725449_318') {
        physics.addBoxCollider(mx, baseY + h / 2, mz, w / 2, h / 2, d / 2);
        return;
      }
      const overhang = bb && (Math.abs(bb.cx - mx) + bb.w * 0.46 > w / 2 + 1 ||
        Math.abs(bb.cz - mz) + bb.d * 0.46 > d / 2 + 1);
      if (node.kind === 'building' && (overhang || node.molId === 'west_osm_260481657_56')) {
        if (addArchitectureCollider(obj, physics)) return;
        bb = undefined;
      }
      physics.addBoxCollider(bb?.cx ?? mx, baseY + h / 2, bb?.cz ?? mz,
        bb ? bb.w * 0.46 : w * 0.45, h / 2, bb ? bb.d * 0.46 : d * 0.45);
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
      // The boardwalk is positioned with its steps and colliders, above the water.
      if (node.nodeName === 'yexi_bridge_v21') continue;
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

  // 2. Ordinary buildings, excluding sites with dedicated models.
  for (const packId of CAMPUS_BUILDING_PACKS) {
    const packMeta = manifest.packs[packId];
    const packScene = models.get(packId);
    if (!packMeta || !packScene) continue;

    for (const node of packMeta.nodes) {
      const osm = node.v21Name?.match(/OSM (\d+)$/)?.[1];
      if (osm && CUSTOM_OSM_IDS.has(osm)) {
        if (node.molId) replacedIds.add(node.molId);
        continue;
      }
      const src = findPackNode(packScene, node.nodeName);
      if (!src) continue;
      const cloned = src.clone(true);
      placeStaticNode(cloned, node, packId, true);
    }
  }

  // 3. Pair compatible shells with the corresponding walkable buildings.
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
