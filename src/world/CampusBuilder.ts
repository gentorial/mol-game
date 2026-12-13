import * as THREE from 'three';
import type {
  BuildingInstance,
  Point2,
  TeleportLocation,
} from '@/types/world';
import type { HighPolyModelMap, LoadedCampusAssets } from '@/world/AssetLoader';
import { ModelLoader } from '@/render/ModelLoader';
import {
  outwardNormal,
  polyBBox,
  polyCentroid,
  polyContains,
  transformPolygon,
  worldX,
  worldZ,
} from '@/world/CoordinateSystem';
import { ANIME_PALETTE, ToonMaterials } from '@/render/ToonMaterials';
import { batchStaticGroup } from '@/render/StaticBatcher';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';
import { TerrainSystem, normalizeRawFeatures } from '@/world/TerrainSystem';
import { EXTERIOR_ONLY_RESTRICTED_IDS } from '@/gameplay/GameData';
import { buildMidDorm6, type BuiltMidDorm6 } from '@/world/interiors/MidDorm6Builder';
import { buildTeach3 } from '@/world/interiors/Teach3Builder';
import { buildPlanBuilding } from '@/world/interiors/PlanBuildingBuilder';
import {
  buildCampusFacadeDetails,
  buildCampusSkybridges,
} from '@/world/landmarks/FacadeDetailBuilder';
import { buildCafe1958 } from '@/world/landmarks/Cafe1958Builder';
import { buildAllCampusGates } from '@/world/landmarks/CampusGatesBuilder';
import { buildNatureLandmarks } from '@/world/landmarks/NatureLandmarksBuilder';
import { buildSportsAndStreets } from '@/world/landmarks/SportsAndStreetsBuilder';
import {
  buildSignatureLandmarks,
  buildYexiZigZagBridge,
  SIGNATURE_CUSTOM_IDS,
} from '@/world/landmarks/SignatureLandmarksBuilder';
import {
  buildExternalCityAndEntities,
  type CampusInteractable,
} from '@/world/landmarks/ExternalCityBuilder';

export interface BuiltCampusWorld {
  group: THREE.Group;
  terrain: TerrainSystem;
  buildings: BuildingInstance[];
  waterPolys: Array<{ id: string; name: string; polygon: Point2[] }>;
  roadPolys: Array<{ id: string; name: string; polygon: Point2[] }>;
  teleports: TeleportLocation[];
  interactables: CampusInteractable[];
  updateExternal: (dt: number, elapsed: number) => void;
  midDorm6: BuiltMidDorm6 | null;
  interiorCount: number;
}

const SEAMLESS_PLAN_IDS = new Set(['teach1', 'teach2', 'teach5', 'gym', 'art']);
const TEACH3_IDS = new Set(['teach3a', 'teach3b', 'teach3c']);

/**
 * Master USTC 3-Campus World Assembler (East / Mid / West).
 * Cleanly replaces the 27-file legacy monkey-patch chain with a structured anime cel-shaded +
 * Rapier3D physics pipeline, preserving all exact coordinate registrations & compliance rules.
 */
export function buildCampusWorld(
  assets: LoadedCampusAssets,
  materials: ToonMaterials,
  physics: PhysicsWorld,
): BuiltCampusWorld {
  const root = new THREE.Group();
  root.name = 'ustc-campus-world';

  const { campusMap, floorplans, teach3Plans, blueRoads, eastAxes, westGrade, facadeRefs, models } = assets;

  // 1. Parse East / Mid / West buildings (strictly excluding North & South campuses per handover doc)
  const buildings: BuildingInstance[] = [];
  const canonMap: Record<string, string> = {
    west_teach3a: 'teach3a',
    west_teach3b: 'teach3b',
    west_teach3c: 'teach3c',
    mid_gym: 'gym',
    mid_art_center: 'art',
    mid_swim_hall: 'swim',
  };

  for (const raw of campusMap.buildings) {
    if (raw.id === 'west_bldg_054') continue; // Superseded by Teach 3 C wing
    const rawCampus = (raw.campus ?? '').toLowerCase();
    if (rawCampus !== 'east' && rawCampus !== 'mid' && rawCampus !== 'west') continue;

    const id = canonMap[raw.id] ?? raw.id;
    const rawPoly = raw.polygon ?? raw.footprint ?? [];
    if (rawPoly.length < 3) continue;

    let poly = transformPolygon(rawPoly);
    // Align Teaching 3 footprints directly with teach3_plans.json
    if (id === 'teach3a' && teach3Plans.A) poly = transformPolygon(teach3Plans.A);
    else if (id === 'teach3b' && teach3Plans.B) poly = transformPolygon(teach3Plans.B);
    else if (id === 'teach3c' && teach3Plans.C?.[0]?.outer) poly = transformPolygon(teach3Plans.C[0].outer);

    const bb = polyBBox(poly);
    const [cx, cz] = polyCentroid(poly);
    const planKey = raw.plan === 'teach3b' ? 'teach3a' : (raw.plan ?? null);
    const isRestrictedExteriorOnly = EXTERIOR_ONLY_RESTRICTED_IDS.has(id) || EXTERIOR_ONLY_RESTRICTED_IDS.has(raw.id);

    const hasInterior =
      !isRestrictedExteriorOnly &&
      (id === 'mid_dorm6' || TEACH3_IDS.has(id) || SEAMLESS_PLAN_IDS.has(id));

    const floors =
      id === 'mid_dorm6'
        ? 11
        : id === 'teach3a'
          ? 5
          : id === 'teach3b'
            ? 2
            : id === 'teach3c'
              ? 3
              : id === 'east_teach_admin' || id === 'east_management_science'
                ? 16
                : id === 'west_library'
                  ? 12
                  : raw.floors ?? 4;

    const baseHeightM =
      id === 'east_teach_admin'
        ? 63.8
        : id === 'east_management_science'
          ? 64.4
          : id === 'teach3a'
            ? 19.2
            : id === 'teach3b'
              ? 7.8
              : id === 'teach3c'
                ? 12.0
                : (raw.height_m ?? raw.meters?.height ?? floors * 3.6);

    const doorDir = ((raw.door ?? 'S').toLowerCase() as 'n' | 's' | 'e' | 'w');
    const doorOut = outwardNormal(poly, 0);

    buildings.push({
      id,
      mapId: raw.id,
      name: raw.name || raw.short || id,
      short: raw.short || raw.name || id,
      campus: rawCampus,
      type: raw.type ?? 'other',
      polygon: poly,
      bbox: bb,
      center: { x: cx, z: cz },
      baseY: 0,
      height: Math.max(4.5, baseHeightM),
      floors,
      planKey: isRestrictedExteriorOnly ? null : planKey,
      hasInterior,
      restricted: Boolean(raw.restricted),
      doorDir,
      doorPoint: { x: doorOut.mx, z: doorOut.mz },
      doorNormal: { x: doorOut.nx, z: doorOut.nz },
      mapColor: raw.map_color ?? '#e8c4bc',
    });
  }

  // 2. Transform environmental polygons
  const waterPolys = normalizeRawFeatures(campusMap.water);
  const roadPolys = normalizeRawFeatures(campusMap.roads);
  const fieldPolys = normalizeRawFeatures(campusMap.fields);
  const plazaPolys = normalizeRawFeatures(campusMap.plaza);

  // 3. Build 3-Campus Terrain + West A/B/C Grade + East Slope + Mid AI Hill + Jinzhai 380m Underpass
  const terrain = new TerrainSystem();
  terrain.build(
    buildings,
    waterPolys,
    roadPolys,
    plazaPolys.map((p) => p.polygon),
    fieldPolys.map((f) => f.polygon),
    westGrade,
    materials,
    physics,
  );
  root.add(terrain.group);

  // 4. Build Water Surfaces (Also Yexi Lake wooden footbridge!)
  buildWaterAndBridges(root, waterPolys, terrain, materials, physics);

  // 5. Build Plazas, Sports Tracks/Courts, and Anime Campus Road Ribbons (from blue_roads.json)
  buildGroundFeatures(root, fieldPolys, plazaPolys, blueRoads.loops ?? [], terrain, materials);

  // 6. Build Seamless In-World Interiors + Exterior Anime Shells
  const teleports: TeleportLocation[] = [];
  let midDorm6: BuiltMidDorm6 | null = null;
  let interiorCount = 0;

  // 6a. Mid Campus Dorm 6# (from uploaded 11F floorplan + Blender loft beds!)
  const dorm6Bldg = buildings.find((b) => b.id === 'mid_dorm6');
  if (dorm6Bldg) {
    midDorm6 = buildMidDorm6(dorm6Bldg, materials, physics, models);
    root.add(midDorm6.group);
    teleports.push(midDorm6.spawnRoom1114, midDorm6.lobbyEntrance);
    interiorCount++;
  }

  // 6b. West Campus Teaching 3 (3A / 3B / 3C seamless in-world + 1F breezeway + 2F bridge + Blender desks!)
  const t3List = buildings.filter((b) => TEACH3_IDS.has(b.id));
  if (t3List.length > 0) {
    const builtT3 = buildTeach3(t3List, teach3Plans, materials, physics, models, terrain);
    builtT3.southEntrance.y = Math.max(
      builtT3.southEntrance.y,
      terrain.heightAt(builtT3.southEntrance.x, builtT3.southEntrance.z) + 0.3,
    );
    root.add(builtT3.group);
    teleports.push(
      builtT3.southEntrance,
      builtT3.bridge2F,
      builtT3.wing3B1F,
      builtT3.insideRoom3A101,
      builtT3.cWingEntrance,
    );
    interiorCount += t3List.length;
  }

  // 6c. East & Mid Seamless Floorplan Buildings (一教 / 二教 / 五教 / 中区体育馆 / 中区艺教)
  for (const b of buildings) {
    if (!SEAMLESS_PLAN_IDS.has(b.id)) continue;
    const plan = floorplans.plans[b.id];
    if (!plan) continue;
    const built = buildPlanBuilding(b, plan, materials, physics, models);
    root.add(built.group);
    teleports.push(built.entrance);
    interiorCount++;
  }

  // 6d. Photo-accurate bespoke USTC signature landmarks (Blender 5.3 hero GLBs + vr.shouxi360 verified!)
  const signatures = buildSignatureLandmarks(buildings, plazaPolys, terrain, materials, physics, models);
  root.add(signatures.group);
  teleports.push(...signatures.teleports);

  // 6e. All remaining exterior campus buildings (textured anime walls!) + batched 3D facades + skybridges
  buildExteriorBuildings(root, buildings, facadeRefs, materials, physics);
  root.add(buildCampusFacadeDetails(buildings, facadeRefs, terrain, materials));
  root.add(buildCampusSkybridges(buildings, materials, physics));

  // 7. Precision Landmarks: East USTC1958 Cafe, 7 Active Gates + Old North Gate, Yexi Pavilion & Metasequoia, Sports & Streets
  const cafe1958 = buildCafe1958(terrain, materials, physics);
  root.add(cafe1958.group);
  teleports.push(cafe1958.entrance);
  interiorCount++;

  const allGates = buildAllCampusGates(eastAxes, terrain, materials, physics, models);
  root.add(allGates.group);
  teleports.push(...allGates.teleports);

  const nature = buildNatureLandmarks(buildings, waterPolys, terrain, materials, physics, models);
  root.add(nature.group);
  teleports.push(nature.yexiPavilionTeleport);

  const sports = buildSportsAndStreets(buildings, fieldPolys, roadPolys, terrain, materials, models);
  root.add(sports.group);
  if (sports.eastTrackTeleport) teleports.push(sports.eastTrackTeleport);

  buildAnimePlantings(root, buildings, waterPolys, roadPolys, terrain, materials, models);
  buildCampusStreetLife(root, buildings, terrain, models);

  // 8. Stage 2 & 3: Jinzhai Road Elevated Viaduct, Hefei Urban Skyline, Perimeter Fences, Shuttle Bus, NPCs & Cats!
  const external = buildExternalCityAndEntities(buildings, terrain, materials, physics, models);
  root.add(external.group);
  teleports.push(...external.teleports);

  // 9. Stage 6 Performance: Batch static exterior buildings, details, landmarks, gates & nature outlines
  //    into merged geometry per material (~5x draw-call reduction for smooth 60+ FPS!)
  for (const child of root.children) {
    if (
      child.name === 'campus-exterior-buildings' ||
      child.name === 'campus-facade-details' ||
      child.name === 'campus-skybridges' ||
      child.name === 'campus-signature-landmarks' ||
      child.name === 'ustc-all-campus-gates' ||
      child.name === 'campus-nature-landmarks'
    ) {
      batchStaticGroup(child);
    }
  }
  // Also register USTC1958 Coffee Bar interactable
  external.interactables.push({
    id: 'cafe_1958_coffee',
    kind: 'coffee',
    label: '在 USTC1958 买一杯咖啡（满精神力+冲刺加速）',
    x: cafe1958.entrance.x,
    y: cafe1958.entrance.y + 0.8,
    z: cafe1958.entrance.z - 5.0,
    radius: 6.0,
  });

  // Add Jinzhai Underpass teleport
  if (terrain.underpass) {
    teleports.push({
      id: 'jinzhai_underpass',
      label: '金寨路下穿通道（中区↔东区）',
      campus: 'mid',
      x: terrain.underpass.westPortal.x,
      y: terrain.underpass.westPortal.y + 0.3,
      z: terrain.underpass.westPortal.z,
      yaw: -Math.PI * 0.5,
      note: '380m × 14.5m 矩形下穿通道，支持 Rapier3D 直接步行穿越',
    });
  }

  // Prioritize West Campus Core hero landmarks right at the top of the quick-teleport drawer!
  const priorityOrder = [
    'teach3_south',
    'teach3_2f_bridge',
    'teach3_3b_1f',
    'teach3_3a101',
    'west_library_tower',
    'yexi_island_pavilion',
    'west_student_center_tp',
    'west_synchrotron_tp',
    'gate_west_north',
    'teach3_c',
    'jinzhai_viaduct_tp',
    'jinzhai_underpass',
    'mid_sports_complex',
    'mid_taoliyuan_tp',
    'mid_dorm6_1114',
    'mid_dorm6_1f',
    'east_great_hall_tp',
    'east_history_museum_tp',
    'plaza_guomoruo_tp',
    'old_north_gate',
  ];
  teleports.sort((a, b) => {
    const ia = priorityOrder.indexOf(a.id);
    const ib = priorityOrder.indexOf(b.id);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return 0;
  });

  return {
    group: root,
    terrain,
    buildings,
    waterPolys,
    roadPolys,
    teleports,
    interactables: external.interactables,
    updateExternal: external.update,
    midDorm6,
    interiorCount,
  };
}

function buildWaterAndBridges(
  root: THREE.Group,
  waterPolys: Array<{ id: string; name: string; polygon: Point2[] }>,
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
): void {
  const waterGroup = new THREE.Group();
  waterGroup.name = 'campus-water';

  for (const w of waterPolys) {
    if (w.polygon.length < 3) continue;
    const level = terrain.waterLevels.get(w.id) ?? -0.25;
    const shape = new THREE.Shape();
    w.polygon.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, -z) : shape.lineTo(x, -z)));
    shape.closePath();

    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(
      geo,
      materials.getToon(ANIME_PALETTE.water, { doubleSide: true, transparent: true, opacity: 0.84 }),
    );
    mesh.position.y = level;
    mesh.receiveShadow = true;
    waterGroup.add(mesh);
  }

  // Real Yexi Lake multi-angle zig-zag wooden bridge (九曲桥) linking east shore to island & 一心亭!
  waterGroup.add(buildYexiZigZagBridge(terrain, materials, physics));

  root.add(waterGroup);
}

function buildGroundFeatures(
  root: THREE.Group,
  fields: Array<{ id: string; name: string; polygon: Point2[] }>,
  plazas: Array<{ id: string; name: string; polygon: Point2[] }>,
  blueRoadLoops: Point2[][],
  terrain: TerrainSystem,
  materials: ToonMaterials,
): void {
  const featGroup = new THREE.Group();
  featGroup.name = 'campus-ground-features';

  const makeConformingPoly = (
    poly: Point2[],
    mat: THREE.Material,
    yLift: number,
  ) => {
    const shape = new THREE.Shape();
    poly.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, -z) : shape.lineTo(x, -z)));
    shape.closePath();
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, terrain.heightAt(x, z) + yLift);
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    materials.addOutline(mesh, 40, materials.inkSoftColor);
    featGroup.add(mesh);
  };

  for (const f of fields) {
    if (f.polygon.length < 3) continue;
    const isTrack = f.name.includes('运动') || f.name.includes('田径');
    makeConformingPoly(
      f.polygon,
      materials.getToon(isTrack ? ANIME_PALETTE.trackRed : ANIME_PALETTE.courtGreen, { doubleSide: true }),
      0.08,
    );
  }
  const plazaMat = materials.getTexturedToon('granitePlaza', 0.16, 0.16, 0xf8f4ec, { doubleSide: true });
  for (const p of plazas) {
    if (p.polygon.length < 3) continue;
    makeConformingPoly(p.polygon, plazaMat, 0.09);
  }

  // Campus inner road edge accents from blue_roads.json (subtle crisp sidewalk curbs, depth-tested!)
  const roadLinePos: number[] = [];
  for (const loop of blueRoadLoops) {
    if (loop.length < 3) continue;
    const worldPts = transformPolygon(loop);
    for (let i = 0; i < worldPts.length; i++) {
      const a = worldPts[i];
      const b = worldPts[(i + 1) % worldPts.length];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 80) continue;
      roadLinePos.push(
        a[0], terrain.heightAt(a[0], a[1]) + 0.12, a[1],
        b[0], terrain.heightAt(b[0], b[1]) + 0.12, b[1],
      );
    }
  }
  if (roadLinePos.length > 0) {
    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadLinePos, 3));
    const rLines = new THREE.LineSegments(rGeo, materials.getLine(0x636b78));
    rLines.renderOrder = 3;
    featGroup.add(rLines);
  }

  root.add(featGroup);
}

function buildExteriorBuildings(
  root: THREE.Group,
  buildings: BuildingInstance[],
  facadeRefs: LoadedCampusAssets['facadeRefs'],
  materials: ToonMaterials,
  physics: PhysicsWorld,
): void {
  const bGroup = new THREE.Group();
  bGroup.name = 'campus-exterior-buildings';

  for (const b of buildings) {
    if (b.hasInterior || SIGNATURE_CUSTOM_IDS.has(b.id) || SIGNATURE_CUSTOM_IDS.has(b.mapId)) continue; // Handled by interior or signature builder!
    if (b.polygon.length < 3) continue;

    const ref = facadeRefs[b.id] ?? facadeRefs[b.mapId];
    const wallMat = pickBuildingMaterial(b, ref?.category, materials);
    const skirtDepth = 5.5;
    const totalDepth = b.height + skirtDepth;

    const shape = new THREE.Shape();
    b.polygon.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, -z) : shape.lineTo(x, -z)));
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, { depth: totalDepth, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, b.baseY - skirtDepth, 0);

    const mesh = new THREE.Mesh(geo, wallMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    materials.addOutline(mesh, 28);
    bGroup.add(mesh);

    // Crisp anime parapet roof cap (all flat-roofed buildings get clean parapet caps)
    const capGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.42, bevelEnabled: false });
    capGeo.rotateX(-Math.PI / 2);
    capGeo.translate(0, b.baseY + b.height, 0);
    const roofCol =
      b.type === 'sports'
        ? ANIME_PALETTE.roofSlate
        : b.type === 'dorm' && b.campus !== 'west'
          ? ANIME_PALETTE.roofTerracotta
          : ANIME_PALETTE.roofTrim;
    const capMesh = new THREE.Mesh(capGeo, materials.getToon(roofCol));
    materials.addOutline(capMesh, 28, materials.inkSoftColor);
    bGroup.add(capMesh);

    // Physics collider: clean axis-aligned or extruded trimesh collider matching visual footprint
    const posAttr = geo.attributes.position;
    const verts = new Float32Array(posAttr.count * 3);
    for (let i = 0; i < posAttr.count; i++) {
      verts[i * 3] = posAttr.getX(i);
      verts[i * 3 + 1] = posAttr.getY(i);
      verts[i * 3 + 2] = posAttr.getZ(i);
    }
    const indices = new Uint32Array(posAttr.count);
    for (let i = 0; i < posAttr.count; i++) indices[i] = i;
    physics.addTrimeshCollider(verts, indices);
  }

  root.add(bGroup);
}

function pickBuildingMaterial(
  b: BuildingInstance,
  refCat: string | undefined,
  materials: ToonMaterials,
): THREE.MeshToonMaterial {
  if (b.restricted) return materials.getTexturedToon('whiteStucco', 0.14, 0.14, ANIME_PALETTE.restrictedGrey);
  // Real-photo verified West Li 1-4 & Dian 1-4: cool off-white / light-grey stone cladding!
  if (/^west_(li|dian)[1-4]$/.test(b.id)) {
    return materials.getTexturedToon('whiteStucco', 0.14, 0.14, 0xeaecef);
  }
  // Real-photo verified West Tech Building twin 15F towers: terracotta-red brick!
  if (b.id === 'west_tech_building' || b.id === 'skl_particle_detection') {
    return materials.getTexturedToon('terracottaBrick', 0.14, 0.14, 0xf0aa94);
  }
  // Real-photo verified West Campus student dorms 1#-11#: crisp white/light-grey stucco!
  if (b.campus === 'west' && b.type === 'dorm') {
    return materials.getTexturedToon('whiteStucco', 0.14, 0.14, 0xf2f4f6);
  }
  if (b.type === 'dorm') return materials.getTexturedToon('sandyStone', 0.14, 0.14, 0xf8e0ad);
  if (b.type === 'teaching' || refCat === 'academic') {
    return materials.getTexturedToon('terracottaBrick', 0.14, 0.14, 0xf7dcd2);
  }
  if (b.type === 'library' || refCat === 'civic') {
    return materials.getTexturedToon('sandyStone', 0.14, 0.14, 0xf4ead8);
  }
  if (b.type === 'sports' || refCat === 'sports') {
    return materials.getTexturedToon('whiteStucco', 0.14, 0.14, ANIME_PALETTE.sportMint);
  }
  if (b.type === 'canteen') return materials.getTexturedToon('sandyStone', 0.14, 0.14, 0xf7dec2);
  if (b.type === 'lab' || refCat === 'research') {
    return materials.getTexturedToon('whiteStucco', 0.14, 0.14, ANIME_PALETTE.labBlue);
  }
  return materials.getTexturedToon('sandyStone', 0.14, 0.14, ANIME_PALETTE.teachCream);
}

/**
 * Deterministic anime campus trees & hedges using High-Poly Blender GLBs + InstancedMesh for silky 60 FPS!
 */
function buildAnimePlantings(
  root: THREE.Group,
  buildings: BuildingInstance[],
  waterPolys: Array<{ id: string; name: string; polygon: Point2[] }>,
  roadPolys: Array<{ id: string; name: string; polygon: Point2[] }>,
  terrain: TerrainSystem,
  materials: ToonMaterials,
  models?: HighPolyModelMap,
): void {
  const spots: Array<{ x: number; y: number; z: number; scale: number; isBush: boolean }> = [];
  let seed = 19580920;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Sample campus greenery spots cleanly outside buildings, roads, and water
  const ranges: Array<[number, number, number, number]> = [
    [135, 620, 390, 810],  // West campus
    [665, 965, 420, 680],  // Mid campus
    [1060, 1455, 385, 825], // East campus
  ];

  const isBlocked = (x: number, z: number): boolean => {
    for (const b of buildings) {
      if (x >= b.bbox.minx - 3 && x <= b.bbox.maxx + 3 && z >= b.bbox.minz - 3 && z <= b.bbox.maxz + 3) {
        if (polyContains(b.polygon, x, z)) return true;
      }
    }
    for (const w of waterPolys) {
      if (polyContains(w.polygon, x, z)) return true;
    }
    for (const r of roadPolys) {
      if (polyContains(r.polygon, x, z)) return true;
    }
    return false;
  };

  for (const [x0, x1, y0, y1] of ranges) {
    for (let k = 0; k < 220; k++) {
      const px = x0 + rand() * (x1 - x0);
      const py = y0 + rand() * (y1 - y0);
      const wx = worldX(px);
      const wz = worldZ(py);
      if (isBlocked(wx, wz)) continue;
      spots.push({
        x: wx,
        y: terrain.heightAt(wx, wz),
        z: wz,
        scale: 0.78 + rand() * 0.55,
        isBush: rand() < 0.25,
      });
    }
  }

  const trees = spots.filter((s) => !s.isBush);
  const bushes = spots.filter((s) => s.isBush);

  if (trees.length > 0) {
    const treeModel = models?.get('tree_deciduous');
    if (treeModel) {
      root.add(
        ModelLoader.createInstancedFromGroup(
          treeModel,
          trees.map((t, i) => ({
            pos: [t.x, t.y - 0.08, t.z] as [number, number, number],
            rotY: (i * 1.93) % (Math.PI * 2),
            scale: t.scale * 1.15,
          })),
        ),
      );
    } else {
      const trunkMesh = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.18, 0.28, 3.2, 6),
        materials.getToon(ANIME_PALETTE.treeTrunk),
        trees.length,
      );
      const crownMesh = new THREE.InstancedMesh(
        new THREE.IcosahedronGeometry(2.15, 1),
        materials.getToon(ANIME_PALETTE.treeLeaf1),
        trees.length,
      );
      crownMesh.castShadow = true;
      const dummy = new THREE.Object3D();
      trees.forEach((t, i) => {
        dummy.position.set(t.x, t.y + 1.6 * t.scale, t.z);
        dummy.scale.set(t.scale, t.scale, t.scale);
        dummy.updateMatrix();
        trunkMesh.setMatrixAt(i, dummy.matrix);

        dummy.position.set(t.x, t.y + 4.1 * t.scale, t.z);
        dummy.scale.set(t.scale * 1.15, t.scale * 0.95, t.scale * 1.15);
        dummy.updateMatrix();
        crownMesh.setMatrixAt(i, dummy.matrix);
      });
      root.add(trunkMesh, crownMesh);
    }
  }

  if (bushes.length > 0) {
    const hedgeModel = models?.get('hedge_trimmed');
    if (hedgeModel) {
      root.add(
        ModelLoader.createInstancedFromGroup(
          hedgeModel,
          bushes.map((b, i) => ({
            pos: [b.x, b.y - 0.04, b.z] as [number, number, number],
            rotY: (i * 0.73) % Math.PI,
            scale: b.scale * 1.05,
          })),
        ),
      );
    } else {
      const bushMesh = new THREE.InstancedMesh(
        new THREE.BoxGeometry(2.4, 1.15, 1.35),
        materials.getToon(ANIME_PALETTE.bushBrown),
        bushes.length,
      );
      const dummy = new THREE.Object3D();
      bushes.forEach((b, i) => {
        dummy.position.set(b.x, b.y + 0.55, b.z);
        dummy.rotation.set(0, (i * 0.73) % Math.PI, 0);
        dummy.scale.set(b.scale, b.scale, b.scale);
        dummy.updateMatrix();
        bushMesh.setMatrixAt(i, dummy.matrix);
      });
      root.add(bushMesh);
    }
  }
}

/**
 * Instanced high-poly USTC campus street life: bicycle parking bays, electric scooters,
 * and slatted wood benches around West Library, West Student Center, Mid Dorms & East Teach 1/2/5!
 */
function buildCampusStreetLife(
  root: THREE.Group,
  buildings: BuildingInstance[],
  terrain: TerrainSystem,
  models?: HighPolyModelMap,
): void {
  if (!models || models.size === 0) return;
  const lifeGroup = new THREE.Group();
  lifeGroup.name = 'campus-street-life-props';

  const bikeTransforms: Array<{ pos: [number, number, number]; rotY: number; scale: number }> = [];
  const ebikeTransforms: Array<{ pos: [number, number, number]; rotY: number; scale: number }> = [];
  const benchTransforms: Array<{ pos: [number, number, number]; rotY: number; scale: number }> = [];

  const hubs = [
    { id: 'west_library', bikes: 12, ebikes: 8, benches: 4, offsetZ: 22 },
    { id: 'west_student_center', bikes: 8, ebikes: 6, benches: 3, offsetZ: 14 },
    { id: 'mid_dorm6', bikes: 10, ebikes: 8, benches: 2, offsetZ: 10 },
    { id: 'teach1', bikes: 8, ebikes: 5, benches: 2, offsetZ: 12 },
    { id: 'teach2', bikes: 10, ebikes: 6, benches: 3, offsetZ: 12 },
    { id: 'teach5', bikes: 10, ebikes: 6, benches: 3, offsetZ: 14 },
  ];

  for (const hub of hubs) {
    const b = buildings.find((x) => x.id === hub.id);
    if (!b) continue;
    const baseZ = b.bbox.maxz + hub.offsetZ;

    // West-side bicycle parking rack row
    for (let i = 0; i < hub.bikes; i++) {
      const bx = b.bbox.minx + 4 + i * 1.18;
      const bz = baseZ + (i % 2) * 0.25;
      bikeTransforms.push({
        pos: [bx, terrain.heightAt(bx, bz), bz],
        rotY: Math.PI * 0.5 + ((i % 3) - 1) * 0.09,
        scale: 1.06,
      });
    }
    // East-side e-bike parking row
    for (let i = 0; i < hub.ebikes; i++) {
      const ex = b.bbox.maxx - 4 - i * 1.42;
      const ez = baseZ + (i % 2) * 0.22;
      ebikeTransforms.push({
        pos: [ex, terrain.heightAt(ex, ez), ez],
        rotY: Math.PI * 0.5 + ((i % 3) - 1) * 0.06,
        scale: 1.04,
      });
    }
    // Park benches flanking the plaza approach
    for (let i = 0; i < hub.benches; i++) {
      const frac = hub.benches === 1 ? 0.5 : i / (hub.benches - 1);
      const px = b.bbox.minx + 12 + frac * Math.max(10, b.bbox.w - 24);
      const pz = baseZ + 6.5;
      benchTransforms.push({
        pos: [px, terrain.heightAt(px, pz), pz],
        rotY: Math.PI,
        scale: 1.08,
      });
    }
  }

  const bikeModel = models.get('bike_campus');
  if (bikeModel && bikeTransforms.length > 0) {
    lifeGroup.add(ModelLoader.createInstancedFromGroup(bikeModel, bikeTransforms));
  }
  const ebikeModel = models.get('ebike_campus');
  if (ebikeModel && ebikeTransforms.length > 0) {
    lifeGroup.add(ModelLoader.createInstancedFromGroup(ebikeModel, ebikeTransforms));
  }
  const benchModel = models.get('bench_campus');
  if (benchModel && benchTransforms.length > 0) {
    lifeGroup.add(ModelLoader.createInstancedFromGroup(benchModel, benchTransforms));
  }

  root.add(lifeGroup);
}
