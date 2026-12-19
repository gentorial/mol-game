import * as THREE from 'three';
import type { BuildingInstance, OsmRoadsData, Point2, TeleportLocation } from '@/types/world';
import type { HighPolyModelMap } from '@/world/AssetLoader';
import type { TerrainSystem } from '@/world/TerrainSystem';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';
import { ToonMaterials } from '@/render/ToonMaterials';
import { ModelLoader } from '@/render/ModelLoader';
import { polyBBox, polyClosestOnBoundary, polyContains, transformPolygon } from '@/world/CoordinateSystem';
import { createPitchedRoofGeometry, createSolidPrismGeometry } from '@/world/PolygonGeometry';

/**
 * Buildings that receive fully bespoke, vr.shouxi360.com & map.ustc.edu.cn-verified architectural models
 * (or Blender 5.3 high-poly hero .glb assemblies) instead of generic extruded polygons.
 */
export const SIGNATURE_CUSTOM_IDS = new Set<string>([
  'east_water_report_hall',
  'east_library',
  'east_old_library',
  'east_great_hall',
  'east_history_museum',
  'east_admin218',
  'east_teach_admin',
  'east_management_science',
  'east_material_science_b',
  'east_canteen',
  'west_library',
  'west_student_center',
  'skl_synchrotron',
  'west_life_science',
  'west_canteen',
  'west_student_canteen',
  'mid_student_activity',
  'mid_training_hall',
  'swim',
  'dorm_mid',
  'mid_dorm2',
  'mid_dorm3',
  'mid_dorm4',
  'mid_dorm5',
  'mid_osm_1135310372_268',
  'mid_osm_1135842423_320',
  'west_osm_259958053_30',
  'east_osm_1135310350_257',
  'east_osm_298813543_157',
]);

export function isInstancedEastDormHero(b: BuildingInstance): boolean {
  if (b.campus !== 'east' || b.type !== 'dorm') return false;
  if (b.hasInterior || SIGNATURE_CUSTOM_IDS.has(b.id) || SIGNATURE_CUSTOM_IDS.has(b.mapId)) return false;
  if (b.bbox.w < 28 || b.bbox.w > 86 || b.bbox.d < 9.5 || b.bbox.d > 26.5) return false;
  if (b.bbox.w < b.bbox.d * 1.45) return false;
  let area = 0;
  for (let i = 0; i < b.polygon.length; i++) {
    const [x1, z1] = b.polygon[i];
    const [x2, z2] = b.polygon[(i + 1) % b.polygon.length];
    area += x1 * z2 - x2 * z1;
  }
  const fill = Math.abs(area) * 0.5 / (b.bbox.w * b.bbox.d || 1);
  return fill >= 0.60;
}

export interface BuiltSignatureLandmarks {
  group: THREE.Group;
  teleports: TeleportLocation[];
}

/**
 * Photo-Accurate Bespoke USTC Landmark Models verified from https://vr.shouxi360.com/c/pNiHHxiHjPg.html:
 *  - 东区水上报告厅 (Pure-white 2F modernist box elevated over lake on round white pilotis stilts)
 *  - 东区图书馆 (Terracotta + off-white vertical piers + monumental stepped portal & 2F exterior stairs)
 *  - 郭沫若广场 (Red-brown striped granite grid + central reflecting pool + bronze Guo Moruo statue)
 *  - 西区图书馆 (Red-brown brick podium + semicircular barrel-vaulted glass atrium arch + 12F stepped tower)
 *  - 中区综合训练馆 (Charcoal radial metal dome + outward-leaning ribs + terracotta/cream checkered base)
 *  - 中区游泳馆 (Pale grey-white vertical-striped box + recessed terracotta-orange portal frame)
 *  - 中区体育馆 (Flared terracotta-red butterfly wing roof + angled diagonal fins + cyan glass wall)
 *  - 中区学生公寓 1#-5# & 连体天桥 (2-3F butter-yellow podium + upper terracotta-brown tower + 创寰宇学府 bridge)
 *  - 西区严济慈广场水池与太湖石
 */
export function buildSignatureLandmarks(
  buildings: BuildingInstance[],
  plazaPolys: Array<{ id: string; name: string; polygon: Point2[] }>,
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
  osmRoads?: OsmRoadsData,
  waterPolys: Array<{ id: string; name: string; polygon: Point2[] }> = [],
  v21ReplacedIds?: Set<string>,
  v21Flags?: { hasGuoMoruoPlaza?: boolean; hasMidGymShell?: boolean },
): BuiltSignatureLandmarks {
  const root = new THREE.Group();
  root.name = 'ustc-signature-landmarks';
  const teleports: TeleportLocation[] = [];

  const findB = (id: string) => buildings.find((b) => b.id === id || b.mapId === id);
  const hasV21 = (b?: BuildingInstance | null) =>
    Boolean(b && v21ReplacedIds && (v21ReplacedIds.has(b.id) || v21ReplacedIds.has(b.mapId)));

  // 1. 西区图书馆
  const westLib = findB('west_library');
  if (westLib) {
    if (hasV21(westLib)) {
      // Face the south portico from the far edge of the original stone plaza.
      const tpX = -494.96;
      const tpZ = -198.9;
      teleports.push({
        id: 'west_library_tower',
        label: '西区图书馆',
        campus: 'west',
        x: tpX,
        y: terrain.heightAt(tpX, tpZ) + 0.3,
        z: tpZ,
        yaw: -0.02,
        note: 'V21 实景建筑：西区图书馆主塔 + 折弧夹层玻璃雨棚 + 双花坛',
      });
    } else {
      teleports.push(buildWestLibrarySignature(root, westLib, terrain, materials, physics, models));
    }
  }

  // 2. 西区学生活动中心
  const westAct = findB('west_student_center');
  if (westAct) {
    if (hasV21(westAct)) {
      const tpZ = westAct.bbox.maxz + 18;
      teleports.push({
        id: 'west_student_center_tp',
        label: '西区学生活动中心',
        campus: 'west',
        x: westAct.bbox.cx,
        y: terrain.heightAt(westAct.bbox.cx, tpZ) + 0.3,
        z: tpZ,
        yaw: 0,
      });
    } else {
      teleports.push(buildWestStudentCenter(root, westAct, terrain, materials, physics, models));
    }
  }

  // 3. 西区严济慈广场（严济慈铜像 + 高模自行车/电动车/长椅/路灯）
  const t3a = findB('teach3a');
  if (t3a) {
    buildYanjiciPlaza(root, t3a, terrain, materials, physics, models, osmRoads, waterPolys);
  }

  // 4. 西区第二批实景高模
  const syncB = findB('skl_synchrotron');
  if (syncB) {
    if (hasV21(syncB)) {
      const tpZ = syncB.bbox.maxz + 22;
      teleports.push({
        id: 'west_synchrotron_tp',
        label: '国家同步辐射实验室',
        campus: 'west',
        x: syncB.bbox.cx,
        y: terrain.heightAt(syncB.bbox.cx, tpZ) + 0.3,
        z: tpZ,
        yaw: 0,
      });
    } else {
      teleports.push(buildWestSynchrotron(root, syncB, terrain, materials, physics, models));
    }
  }
  const lifeB = findB('west_life_science');
  if (lifeB && !hasV21(lifeB)) {
    buildWestLifeScience(root, lifeB, materials, physics, models);
  }
  for (const cid of ['west_canteen', 'west_student_canteen']) {
    const cb = findB(cid);
    if (cb && !hasV21(cb)) buildWestCanteen(root, cb, materials, physics, models);
  }
  if (!v21ReplacedIds || v21ReplacedIds.size === 0) {
    buildWestAcademicRefits(root, buildings, materials);
  }

  // 4b. 中区桃李苑食堂 / 学生生活活动中心
  const taoB = findB('mid_student_activity');
  if (taoB) {
    if (hasV21(taoB)) {
      const tpZ = taoB.bbox.maxz + 24;
      teleports.push({
        id: 'mid_taoliyuan_tp',
        label: '中区桃李苑食堂',
        campus: 'mid',
        x: taoB.bbox.cx,
        y: terrain.heightAt(taoB.bbox.cx, tpZ) + 0.25,
        z: tpZ,
        yaw: 0,
      });
    } else {
      teleports.push(buildMidTaoliyuan(root, taoB, terrain, materials, physics, models));
    }
  }

  // 5. 中区综合体育中心三件套
  const trainHall = findB('mid_training_hall');
  if (trainHall && !hasV21(trainHall)) {
    buildMidTrainingHall(root, trainHall, materials, physics, models);
  }
  const swimHall = findB('swim');
  if (swimHall && !hasV21(swimHall)) {
    buildMidSwimHall(root, swimHall, materials, physics, models);
  }
  const gymHall = findB('gym');
  if (gymHall) {
    if (!v21Flags?.hasMidGymShell) {
      buildMidGymWingRoof(root, gymHall, materials, models);
    }
    const gymTpX = 46.0;
    const gymTpZ = -34.0;
    teleports.push({
      id: 'mid_sports_complex',
      label: '中区体育中心',
      campus: 'mid',
      x: gymTpX,
      y: terrain.heightAt(gymTpX, gymTpZ) + 0.25,
      z: gymTpZ,
      yaw: 0,
      note: 'V21 实景体育馆红折边顶、训练馆圆顶、游泳馆、二层环台与可步入室内球场',
    });
  }

  // 6. 中区学生公寓 1#-5#（仅在未被 V21 替代时构建）
  if (!hasV21(findB('dorm_mid'))) {
    buildMidDormsAndConnectors(root, buildings, terrain, materials, physics, models);
  }

  // 7. 东区水上报告厅
  const waterHall = findB('east_water_report_hall');
  if (waterHall) {
    if (hasV21(waterHall)) {
      const tpX = waterHall.bbox.minx - 16;
      teleports.push({
        id: 'east_water_report_hall_tp',
        label: '东区水上报告厅',
        campus: 'east',
        x: tpX,
        y: terrain.heightAt(tpX, waterHall.bbox.cz) + 0.3,
        z: waterHall.bbox.cz,
        yaw: -Math.PI * 0.5,
      });
    } else {
      teleports.push(buildWaterReportHall(root, waterHall, terrain, materials, physics, models));
    }
  }

  // 8. 东区图书馆 & 东区老图书馆
  const eastLib = findB('east_library');
  if (eastLib) {
    if (hasV21(eastLib)) {
      const tpZ = eastLib.bbox.maxz + 18;
      teleports.push({
        id: 'east_library_tp',
        label: '东区图书馆',
        campus: 'east',
        x: eastLib.bbox.cx,
        y: terrain.heightAt(eastLib.bbox.cx, tpZ) + 0.3,
        z: tpZ,
        yaw: 0,
      });
    } else {
      teleports.push(buildEastLibrary(root, eastLib, terrain, materials, physics, models));
    }
  }
  const eastOldLib = findB('east_old_library');
  if (eastOldLib && !hasV21(eastOldLib)) {
    buildEastOldLibrary(root, eastOldLib, materials, physics, models);
  }

  // 9. 东区大礼堂 D331 + 校史馆/老行政楼 + 双塔 + 物质科学B + 东区食堂 + 东区宿舍坡顶
  const eastHall = findB('east_great_hall');
  if (eastHall) {
    if (hasV21(eastHall)) {
      const tpZ = eastHall.bbox.maxz + 20;
      teleports.push({
        id: 'east_great_hall_tp',
        label: '东区大礼堂',
        campus: 'east',
        x: eastHall.bbox.cx,
        y: terrain.heightAt(eastHall.bbox.cx, tpZ) + 0.3,
        z: tpZ,
        yaw: 0,
      });
    } else {
      teleports.push(buildEastGreatHall(root, eastHall, terrain, materials, physics, models));
    }
  }
  const histB = findB('east_history_museum');
  if (histB) {
    if (hasV21(histB)) {
      const tpZ = histB.bbox.maxz + 16;
      teleports.push({
        id: 'east_history_museum_tp',
        label: '东区校史馆',
        campus: 'east',
        x: histB.bbox.cx,
        y: terrain.heightAt(histB.bbox.cx, tpZ) + 0.3,
        z: tpZ,
        yaw: 0,
      });
    } else {
      teleports.push(buildEastHistoryBuilding(root, histB, terrain, materials, physics, models, '校 史 馆'));
    }
  }
  const adm218 = findB('east_admin218');
  if (adm218 && !hasV21(adm218)) {
    buildEastHistoryBuilding(root, adm218, terrain, materials, physics, models, '老 行 政 楼');
  }
  for (const tid of ['east_teach_admin', 'east_management_science']) {
    const tb = findB(tid);
    if (tb && !hasV21(tb)) buildEastTower16(root, tb, materials, physics, models);
  }
  const matB = findB('east_material_science_b');
  if (matB && !hasV21(matB)) {
    buildEastMaterialB(root, matB, buildings, materials, physics, models);
  }
  const eCant = findB('east_canteen');
  if (eCant && !hasV21(eCant)) {
    buildEastCanteen(root, eCant, materials, physics, models);
  }
  if (!v21ReplacedIds || v21ReplacedIds.size === 0) {
    buildEastDormPitchedRoofsAndYouth(root, buildings, materials);
  }

  // 10. 郭沫若广场
  const gmr = plazaPolys.find((p) => p.id === 'plaza_guomoruo' || p.name.includes('郭沫若'));
  if (gmr) {
    if (v21Flags?.hasGuoMoruoPlaza) {
      const bb = polyBBox(gmr.polygon);
      const gy = terrain.heightAt(bb.cx, bb.cz);
      teleports.push({
        id: 'plaza_guomoruo_tp',
        label: '东区郭沫若广场',
        campus: 'east',
        x: bb.cx,
        y: gy + 0.35,
        z: bb.maxz - 6,
        yaw: 0,
        note: 'V21 实景郭沫若铜像、邓小平题字石座、踏石镜面水池与三旗杆',
      });
    } else {
      teleports.push(buildGuoMoruoPlaza(root, gmr.polygon, terrain, materials, physics, models));
    }
  }

  return { group: root, teleports };
}

function addOutlinedBox(
  parent: THREE.Group,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: number,
  materials: ToonMaterials,
  physics?: PhysicsWorld,
  rotY = 0,
  isGlass = false,
): THREE.Mesh {
  const mat = isGlass ? materials.getGlass() : materials.getToon(color);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.y = rotY;
  mesh.castShadow = !isGlass;
  mesh.receiveShadow = true;
  materials.addOutline(mesh, 26, isGlass ? 0x456982 : materials.inkColor);
  parent.add(mesh);
  if (physics) {
    physics.addBoxCollider(x, y, z, w * 0.5, h * 0.5, d * 0.5, rotY);
  }
  return mesh;
}

function addCanvasPlaque(
  parent: THREE.Group,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  text: string,
  bg: string,
  fg: string,
  rotY = 0,
): void {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 112;
  const ctx = cv.getContext('2d');
  if (!ctx) return;
  if (bg !== 'transparent') {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 112);
  }
  ctx.fillStyle = fg;
  ctx.font = 'bold 56px "STKaiti", "KaiTi", "Microsoft YaHei", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 58);
  const tex = new THREE.CanvasTexture(cv);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide }),
  );
  mesh.position.set(x, y, z);
  mesh.rotation.y = rotY;
  parent.add(mesh);
}

/**
 * 1. 东区水上报告厅 — Crisp pure-white 2F modernist box elevated over water on round white pilotis stilts!
 */
function buildWaterReportHall(
  root: THREE.Group,
  b: BuildingInstance,
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
): TeleportLocation {
  const g = new THREE.Group();
  g.name = 'signature-water-report-hall';
  const bb = b.bbox;
  const w = Math.max(20, bb.w);
  const d = Math.max(16, bb.d);
  const baseY = b.baseY;

  const hero = models?.get('east_water_hall_hero');
  if (hero) {
    const inst = hero.clone(true);
    inst.position.set(bb.cx, baseY, bb.cz);
    inst.scale.set(w / 32.0, 1.04, d / 28.1);
    g.add(inst);
    physics.addBoxCollider(bb.cx, baseY + 5.2, bb.cz, w * 0.48, 5.2, d * 0.48);
    root.add(g);
    const tpX = bb.minx - 16;
    const tpZ = bb.cz - 4;
    return {
      id: 'east_water_report_hall_tp',
      label: '东区水上报告厅',
      campus: 'east',
      x: tpX,
      y: terrain.heightAt(tpX, tpZ) + 0.25,
      z: tpZ,
      yaw: -Math.PI * 0.5,
      note: 'Blender 5.3高模：纯白圆柱架空水面 + 环廊栏杆 + 落地窗 + 木栈引桥',
    };
  }

  const white = 0xf7f9fb;
  const railDark = 0x2f3640;

  // Round white concrete pilotis stilts supporting the pavilion directly over the water!
  const stiltH = 4.2;
  const colsX = 5;
  const colsZ = 4;
  for (let ix = 0; ix < colsX; ix++) {
    for (let iz = 0; iz < colsZ; iz++) {
      const px = bb.minx + 1.8 + (ix * (w - 3.6)) / (colsX - 1);
      const pz = bb.minz + 1.8 + (iz * (d - 3.6)) / (colsZ - 1);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, stiltH + 3.0, 12), materials.getToon(white));
      col.position.set(px, baseY + stiltH * 0.5 - 1.5, pz);
      col.castShadow = true;
      materials.addOutline(col, 30);
      g.add(col);
      physics.addBoxCollider(px, baseY + stiltH * 0.5, pz, 0.34, stiltH * 0.5, 0.34);
    }
  }

  // Recessed dark-glass central lobby core under the pilotis
  addOutlinedBox(g, bb.cx, baseY + stiltH * 0.5, bb.cz, w * 0.56, stiltH, d * 0.52, 0x5c8fa8, materials, physics, 0, true);

  // Cantilevered 2F wrap-around balcony deck slab
  addOutlinedBox(g, bb.cx, baseY + stiltH + 0.2, bb.cz, w + 2.4, 0.4, d + 2.4, white, materials, physics);

  // Thin dark metal perimeter railings wrapping the 2F balcony
  const railY = baseY + stiltH + 1.35;
  const halfW = (w + 2.2) * 0.5;
  const halfD = (d + 2.2) * 0.5;
  addOutlinedBox(g, bb.cx, railY, bb.cz + halfD, w + 2.2, 0.08, 0.08, railDark, materials);
  addOutlinedBox(g, bb.cx, railY, bb.cz - halfD, w + 2.2, 0.08, 0.08, railDark, materials);
  addOutlinedBox(g, bb.cx + halfW, railY, bb.cz, 0.08, 0.08, d + 2.2, railDark, materials);
  addOutlinedBox(g, bb.cx - halfW, railY, bb.cz, 0.08, 0.08, d + 2.2, railDark, materials);

  // 2F continuous floor-to-ceiling glass curtain wall pavilion + inner lecture core
  const hallH = 4.6;
  addOutlinedBox(g, bb.cx, baseY + stiltH + 0.4 + hallH * 0.5, bb.cz, w - 1.6, hallH, d - 1.6, 0x6ea8c7, materials, physics, 0, true);
  addOutlinedBox(g, bb.cx, baseY + stiltH + 0.4 + hallH * 0.5, bb.cz, w * 0.7, hallH - 0.3, d * 0.65, 0xf2eee6, materials);

  // Crisp flat overhanging modernist white slab roof
  addOutlinedBox(g, bb.cx, baseY + stiltH + 0.4 + hallH + 0.25, bb.cz, w + 3.4, 0.5, d + 3.4, white, materials, physics);

  // Sign on south fascia
  addCanvasPlaque(g, bb.cx, baseY + stiltH + 0.4 + hallH + 0.25, bb.cz + (d + 3.4) * 0.5 + 0.05, 6.2, 1.1, '水 上 报 告 厅', 'transparent', '#24354a', 0);

  root.add(g);
  // Place teleport on the open west/northwest lakeside bank (never south inside Teach 2!)
  const tpX = bb.minx - 16;
  const tpZ = bb.cz - 4;
  return {
    id: 'east_water_report_hall_tp',
    label: '东区水上报告厅',
    campus: 'east',
    x: tpX,
    y: terrain.heightAt(tpX, tpZ) + 0.25,
    z: tpZ,
    yaw: -Math.PI * 0.5,
    note: '照全景实景建模：纯白圆柱架空水面 + 悬挑环廊 + 落地玻璃幕墙 + 薄挑檐平顶',
  };
}

/**
 * 2. 东区图书馆 — Warm terracotta upper panels + thick off-white vertical concrete piers
 *    + monumental stepped square portal frame with wide angled 2F exterior staircases!
 */
function buildEastLibrary(
  root: THREE.Group,
  b: BuildingInstance,
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
): TeleportLocation {
  const g = new THREE.Group();
  g.name = 'signature-east-library';
  const bb = b.bbox;
  const baseY = b.baseY;
  const totalH = Math.max(21, b.height);

  const hero = models?.get('east_library_hero');
  if (hero) {
    const inst = hero.clone(true);
    inst.position.set(bb.cx, baseY, bb.cz);
    inst.scale.set(bb.w / 116.0, totalH / 24.68, bb.d / 36.1);
    g.add(inst);
    physics.addBoxCollider(bb.cx, baseY + totalH * 0.5, bb.cz, bb.w * 0.48, totalH * 0.5, bb.d * 0.48);
    root.add(g);
    const tpX = bb.cx;
    const tpZ = bb.maxz + 20;
    return {
      id: 'east_library_tp',
      label: '东区图书馆',
      campus: 'east',
      x: tpX,
      y: terrain.heightAt(tpX, tpZ) + 0.2,
      z: tpZ,
      yaw: 0,
      note: 'Blender 5.3高模：陶红白柱立面 + 14级室外礼仪台阶 + 屋顶阅览采光亭',
    };
  }

  const stoneWhite = 0xeee8dc;

  // Main stepped terracotta & white-pier body preserving exact footprint with 100% SOLID ROOF!
  const geo = createSolidPrismGeometry(b.polygon, baseY - 4, baseY + totalH, { uvScale: 0.14 });
  const mainMesh = new THREE.Mesh(geo, materials.getTexturedToon('terracottaBrick', 1, 1, 0xffebe0));
  mainMesh.castShadow = true;
  mainMesh.receiveShadow = true;
  materials.addOutline(mainMesh, 26);
  g.add(mainMesh);

  // Exact-polygon solid parapet roof cap + horizontal white stone floor bands (NEVER overhangs courtyards!)
  const roofCap = new THREE.Mesh(
    createSolidPrismGeometry(b.polygon, baseY + totalH, baseY + totalH + 0.55, { uvScale: 0.14 }),
    materials.getToon(stoneWhite),
  );
  roofCap.receiveShadow = true;
  materials.addOutline(roofCap, 26);
  g.add(roofCap);

  // Stepped rooftop mechanical towers (strictly anchored inside building center)
  addOutlinedBox(g, bb.cx - bb.w * 0.16, baseY + totalH + 2.2, bb.cz, Math.min(14, bb.w * 0.24), 4.4, Math.min(12, bb.d * 0.28), stoneWhite, materials);
  addOutlinedBox(g, bb.cx + bb.w * 0.16, baseY + totalH + 1.8, bb.cz, Math.min(12, bb.w * 0.2), 3.6, Math.min(11, bb.d * 0.26), stoneWhite, materials);

  // Monumental off-white stepped square portal frame on South face + recessed 2F dark-glass lobby
  const portalW = Math.min(20, bb.w * 0.38);
  const portalH = 12.5;
  const pz = bb.maxz + 2.4;
  addOutlinedBox(g, bb.cx - portalW * 0.5, baseY + portalH * 0.5, pz, 2.2, portalH, 4.6, stoneWhite, materials, physics);
  addOutlinedBox(g, bb.cx + portalW * 0.5, baseY + portalH * 0.5, pz, 2.2, portalH, 4.6, stoneWhite, materials, physics);
  addOutlinedBox(g, bb.cx, baseY + portalH, pz, portalW + 2.6, 2.0, 5.0, stoneWhite, materials, physics);
  addOutlinedBox(g, bb.cx, baseY + 6.8, pz - 1.2, portalW - 2.4, 7.6, 0.3, 0x3f657d, materials, undefined, 0, true);
  addCanvasPlaque(g, bb.cx, baseY + portalH, pz + 2.55, 8.5, 1.4, '东 区 图 书 馆', 'transparent', '#3a2d28', 0);

  // Wide exterior concrete staircases climbing straight up to the elevated 2F lobby!
  const steps = 14;
  const stairRise = 3.8;
  for (let s = 0; s < steps; s++) {
    const sy = baseY + ((s + 0.5) * stairRise) / steps;
    const sz = pz + 5.8 - (s * 5.2) / steps;
    addOutlinedBox(g, bb.cx, sy, sz, portalW - 3.6, stairRise / steps + 0.06, 0.48, 0xe2dcd2, materials, physics);
  }
  // 2F landing terrace
  addOutlinedBox(g, bb.cx, baseY + stairRise - 0.15, pz - 0.2, portalW - 2.0, 0.3, 2.4, 0xe2dcd2, materials, physics);

  // Register collider for main library mass
  physics.addBoxCollider(bb.cx, baseY + totalH * 0.5, bb.cz, bb.w * 0.48, totalH * 0.5, bb.d * 0.48);

  root.add(g);
  const tpX = bb.cx;
  const tpZ = pz + 18;
  return {
    id: 'east_library_tp',
    label: '东区图书馆',
    campus: 'east',
    x: tpX,
    y: terrain.heightAt(tpX, tpZ) + 0.2,
    z: tpZ,
    yaw: 0,
    note: '照全景实景建模：陶橙墙+灰白竖壁柱 + 阶梯式方形巨型门框 + 直上2层大台阶',
  };
}

/**
 * 2b. 东区老图书馆 (South of Guo Moruo Plaza — Blender 5.3 Hero GLB with 4F wings + stepped central tower!)
 */
function buildEastOldLibrary(
  root: THREE.Group,
  b: BuildingInstance,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
): void {
  const g = new THREE.Group();
  g.name = 'signature-east-old-library';
  const bb = b.bbox;
  const baseY = b.baseY;
  const totalH = Math.max(17.5, b.height);
  const hero = models?.get('east_old_library_hero');
  if (hero) {
    const inst = hero.clone(true);
    inst.position.set(bb.cx, baseY, bb.cz);
    inst.scale.set(bb.w / 108.6, totalH / 18.06, bb.d / 35.1);
    g.add(inst);
  } else {
    const mesh = new THREE.Mesh(
      createSolidPrismGeometry(b.polygon, baseY - 3, baseY + totalH, { uvScale: 0.14 }),
      materials.getTexturedToon('sandyStone', 1, 1, 0xeee4d0),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    materials.addOutline(mesh, 26);
    g.add(mesh);
  }
  physics.addBoxCollider(bb.cx, baseY + totalH * 0.5, bb.cz, bb.w * 0.48, totalH * 0.5, bb.d * 0.48);
  root.add(g);
}

/**
 * 3. 东区郭沫若广场 — Geometric granite grid striped with dark red-brown stone bands,
 *    long narrow reflecting pool with stepping stones, tiered steps, bronze Guo Moruo statue & 3 flagpoles!
 */
function buildGuoMoruoPlaza(
  root: THREE.Group,
  poly: Point2[],
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
): TeleportLocation {
  const g = new THREE.Group();
  g.name = 'signature-guomoruo-plaza';
  const bb = polyBBox(poly);
  const gy = terrain.heightAt(bb.cx, bb.cz);

  // Long central-axis granite-rimmed reflecting pool + stepping stones (grounded skirt prevents slope floating!)
  const poolLen = Math.min(34, bb.d * 0.44);
  const poolW = 7.2;
  const poolZ = bb.cz + 6;
  const poolY = terrain.heightAt(bb.cx, poolZ);
  addOutlinedBox(g, bb.cx, poolY - 0.6, poolZ, poolW + 0.9, 1.9, poolLen + 0.9, 0xd8d2c6, materials);
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(poolW, poolLen),
    materials.waterMat,
  );
  water.rotation.x = -Math.PI * 0.5;
  water.position.set(bb.cx, poolY + 0.36, poolZ);
  g.add(water);
  for (let i = -2; i <= 2; i++) {
    addOutlinedBox(g, bb.cx, poolY + 0.34, poolZ + i * 5.2, 1.8, 0.14, 1.4, 0xeae5db, materials, physics);
  }

  // North tiered granite platform + sculpted Blender bronze standing Guo Moruo statue (deep grounded skirt!)
  const statueZ = bb.minz + 14;
  const stY = terrain.heightAt(bb.cx, statueZ);
  addOutlinedBox(g, bb.cx, stY - 0.5, statueZ, 12.0, 2.2, 8.5, 0xdfd9cd, materials, physics);
  addOutlinedBox(g, bb.cx, stY + 0.8, statueZ, 8.4, 0.5, 5.8, 0xe8e2d6, materials, physics);

  const statueModel = models?.get('statue_bronze');
  if (statueModel) {
    const st = statueModel.clone(true);
    st.position.set(bb.cx, stY + 1.04, statueZ);
    st.scale.setScalar(1.18);
    g.add(st);
    physics.addBoxCollider(bb.cx, stY + 2.4, statueZ, 1.3, 1.4, 1.2);
    addCanvasPlaque(g, bb.cx, stY + 2.55, statueZ + 0.92, 1.85, 0.55, '郭沫若像', 'transparent', '#f5d484', 0);
  } else {
    addOutlinedBox(g, bb.cx, stY + 2.05, statueZ, 2.2, 2.1, 2.0, 0x262a30, materials, physics);
    addCanvasPlaque(g, bb.cx, stY + 2.15, statueZ + 1.03, 1.9, 0.6, '郭沫若像', 'transparent', '#f2cf7c', 0);
    const bronze = 0x47382e;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.58, 2.4, 10), materials.getToon(bronze));
    body.position.set(bb.cx, stY + 4.3, statueZ);
    materials.addOutline(body, 28);
    g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 8), materials.getToon(bronze));
    head.position.set(bb.cx, stY + 5.75, statueZ);
    materials.addOutline(head, 28);
    g.add(head);
  }

  // 3 Flagpoles behind the statue (each sampled at its own exact terrain height!)
  for (const dx of [-4.5, 0, 4.5]) {
    const poleH = dx === 0 ? 11.5 : 10.2;
    const fy = terrain.heightAt(bb.cx + dx, statueZ - 8);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, poleH, 8), materials.getToon(0xdce2e8));
    pole.position.set(bb.cx + dx, fy + poleH * 0.5, statueZ - 8);
    g.add(pole);
    const flag = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 1.15, 0.05),
      materials.getToon(dx === 0 ? 0xd93832 : 0x3b74c7),
    );
    flag.position.set(bb.cx + dx + 0.9, fy + poleH - 0.8, statueZ - 8);
    g.add(flag);
  }

  root.add(g);
  return {
    id: 'plaza_guomoruo_tp',
    label: '东区郭沫若广场',
    campus: 'east',
    x: bb.cx,
    y: gy + 0.35,
    z: bb.maxz - 6,
    yaw: 0,
    note: '照全景实景建模：红褐石带方格广场 + 中轴镜面水池汀步 + 郭沫若铜像 + 三旗杆',
  };
}

/**
 * 4. 西区图书馆 — Warm terracotta/red-brown brick broad 4F podium with pale-grey bands,
 *    wide granite steps climbing to a dramatic SEMICIRCULAR BARREL-VAULTED GLAZED ATRIUM ARCH,
 *    backed by the symmetric stepped terracotta-pier 12F book-stack tower!
 */
function buildWestLibrarySignature(
  root: THREE.Group,
  b: BuildingInstance,
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
): TeleportLocation {
  const g = new THREE.Group();
  g.name = 'signature-west-library';
  const bb = b.bbox;
  const baseY = b.baseY;
  const podiumH = 14.4; // 4F horizontal podium

  const heroModel = models?.get('west_library_hero');
  if (heroModel) {
    // Wide granite entrance plaza forecourt cleanly in front of the Blender grand stairs (native stairs end at +33.9m)
    const sx = (bb.w * 0.96) / 85.94;
    const sz = (bb.d * 0.96) / 62.47;
    const sy = Math.max(0.96, b.height / 52.10);

    const forecourt = new THREE.Mesh(
      new THREE.BoxGeometry(bb.w * 0.88, 0.30, 30.0),
      materials.getTexturedToon('granitePlaza', 8, 4, 0xe8e2d8),
    );
    forecourt.position.set(bb.cx, baseY - 0.14, bb.cz + 33.9 * sz + 14.5);
    forecourt.receiveShadow = true;
    g.add(forecourt);

    // Mount upgraded Blender 5.3 Cruciform 16F West Library (native 85.94 x 62.47 x 52.10m, South arch +Z)
    const inst = heroModel.clone(true);
    inst.position.set(bb.cx, baseY, bb.cz);
    inst.scale.set(sx, sy, sz);
    g.add(inst);

    // Crisp gold-on-stone calligraphy fascia plaque over the arched entrance canopy
    const plaqueZ = bb.cz + 32.8 * sz;
    addCanvasPlaque(g, bb.cx, baseY + 5.0 * sy, plaqueZ, 11.5, 1.8, '西 区 图 书 馆', 'transparent', '#fff7e6', 0);

    // Rapier colliders matching 3F broad podium + upper cruciform 16F tower
    physics.addBoxCollider(bb.cx, baseY + 5.7 * sy, bb.cz, bb.w * 0.45, 5.7 * sy, bb.d * 0.36);
    physics.addBoxCollider(bb.cx, baseY + 28.0 * sy, bb.cz - 3.2 * sz, 15.0 * sx, 22.0 * sy, 14.0 * sz);

    root.add(g);
    const tpZ = bb.cz + 34.5 * sz + 32;
    return {
      id: 'west_library_tower',
      label: '西区图书馆',
      campus: 'west',
      x: bb.cx,
      y: terrain.heightAt(bb.cx, tpZ) + 0.2,
      z: tpZ,
      yaw: 0,
      note: 'Blender高模精雕：红褐砖墙宽基座 + 9肋钢拱桶形玻璃中庭 + 实景十字形退台16F主塔',
    };
  }

  const brickCol = 0xc26c52; // Real warm terracotta / red-brown brick from vr.shouxi360
  const trimCol = 0xece6dc;

  // 4F horizontal podium matching campus footprint (100% solid roof!)
  const podGeo = createSolidPrismGeometry(b.polygon, baseY - 5, baseY + podiumH, { uvScale: 0.14 });
  const podMesh = new THREE.Mesh(podGeo, materials.getToon(brickCol));
  podMesh.castShadow = true;
  podMesh.receiveShadow = true;
  materials.addOutline(podMesh, 26);
  g.add(podMesh);

  // Horizontal pale-grey concrete trim bands across the 4F podium
  for (const fy of [3.6, 7.2, 10.8, podiumH]) {
    addOutlinedBox(g, bb.cx, baseY + fy, bb.cz, bb.w + 0.4, 0.38, bb.d + 0.4, trimCol, materials);
  }

  // Dramatic centered SEMICIRCULAR / BARREL-VAULTED GLAZED ATRIUM ARCH on South plaza face!
  const archR = Math.min(9.5, bb.w * 0.22);
  const archDepth = 10.0;
  const archZ = bb.maxz - 1.5;
  const vaultGeo = new THREE.CylinderGeometry(archR, archR, archDepth, 20, 1, false, 0, Math.PI);
  vaultGeo.rotateZ(Math.PI / 2);
  vaultGeo.rotateY(Math.PI / 2);
  const vaultGlass = new THREE.Mesh(
    vaultGeo,
    materials.getToon(0x5289a8, { doubleSide: true, transparent: true, opacity: 0.82 }),
  );
  vaultGlass.position.set(bb.cx, baseY + podiumH - 1.2, archZ);
  materials.addOutline(vaultGlass, 22, 0x2a3644);
  g.add(vaultGlass);

  // Off-white arched portal rim framing the glass barrel vault
  const rimGeo = new THREE.TorusGeometry(archR + 0.35, 0.55, 8, 22, Math.PI);
  const rim = new THREE.Mesh(rimGeo, materials.getToon(trimCol));
  rim.position.set(bb.cx, baseY + podiumH - 1.2, archZ + archDepth * 0.5);
  materials.addOutline(rim, 25);
  g.add(rim);

  // Recessed dark-glass central lobby wall beneath the arch
  addOutlinedBox(g, bb.cx, baseY + (podiumH - 1.2) * 0.5, archZ + archDepth * 0.42, archR * 1.9, podiumH - 1.4, 0.35, 0x446d87, materials, undefined, 0, true);
  addCanvasPlaque(g, bb.cx, baseY + podiumH + 0.8, archZ + archDepth * 0.55, 9.0, 1.45, '西 区 图 书 馆', 'transparent', '#fff7e6', 0);

  // Wide granite approach steps climbing to the arched atrium entrance
  for (let s = 0; s < 6; s++) {
    addOutlinedBox(g, bb.cx, baseY + s * 0.22, archZ + archDepth * 0.5 + 4.8 - s * 0.72, archR * 2.1, 0.26, 0.78, 0xded8cc, materials, physics);
  }

  // Symmetric Step-Shouldered 12F Book-Stack Main Tower behind the arch (8 stories above 4F podium = +28.8m!)
  const ringPx: Point2[] = [
    [480, 513], [493, 505], [501, 513], [498, 522], [487, 526], [481, 522],
  ];
  const ring = transformPolygon(ringPx);
  const rbb = polyBBox(ring);
  const towerH = 28.8;
  addOutlinedBox(g, rbb.cx, baseY + podiumH + towerH * 0.5, rbb.cz, rbb.w * 1.02, towerH, rbb.d * 0.94, brickCol, materials, physics);
  // Step shoulders on lower 4 stories of the upper tower
  addOutlinedBox(g, rbb.cx, baseY + podiumH + 7.2, rbb.cz, rbb.w * 1.28, 14.4, rbb.d * 0.74, brickCol, materials, physics);
  // Tight vertical terracotta piers & dark-glass window bays on front & back of tower
  const bays = 6;
  for (let i = 0; i < bays; i++) {
    const bx = rbb.minx + ((i + 0.5) * rbb.w) / bays;
    addOutlinedBox(g, bx, baseY + podiumH + towerH * 0.5, rbb.maxz + 0.08, 1.55, towerH - 2.2, 0.16, 0x5d90ad, materials, undefined, 0, true);
    addOutlinedBox(g, bx, baseY + podiumH + towerH * 0.5, rbb.minz - 0.08, 1.55, towerH - 2.2, 0.16, 0x5d90ad, materials, undefined, 0, true);
  }
  // Light-grey cornice + symmetric rooftop mechanical penthouse
  addOutlinedBox(g, rbb.cx, baseY + podiumH + towerH + 0.45, rbb.cz, rbb.w * 1.06, 0.9, rbb.d * 0.98, trimCol, materials);
  addOutlinedBox(g, rbb.cx, baseY + podiumH + towerH + 2.6, rbb.cz, rbb.w * 0.52, 3.6, rbb.d * 0.52, trimCol, materials);

  physics.addBoxCollider(bb.cx, baseY + podiumH * 0.5, bb.cz, bb.w * 0.48, podiumH * 0.5, bb.d * 0.48);

  root.add(g);
  const tpZ = bb.maxz + 38; // Stepped back cleanly so full 12F arched tower + podium fits in view!
  return {
    id: 'west_library_tower',
    label: '西区图书馆',
    campus: 'west',
    x: bb.cx,
    y: terrain.heightAt(bb.cx, tpZ) + 0.2,
    z: tpZ,
    yaw: 0,
    note: '照全景实景重构：红褐砖墙 + 正面半圆桶拱玻璃中庭 + 阶梯退台书库主塔',
  };
}

/**
 * 5a. 中区综合训练馆 — Low-slung dark charcoal radial standing-seam metal dome
 *     ringed by outward-leaning faceted glass/concrete ribs over a terracotta/cream checkered podium!
 */
function buildMidTrainingHall(
  root: THREE.Group,
  b: BuildingInstance,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
): void {
  const g = new THREE.Group();
  g.name = 'signature-mid-training-hall';
  const bb = b.bbox;
  const baseY = b.baseY;
  const podH = 5.2;

  // Checkered terracotta-orange & cream-stone podium base (deep -4.5m foundation skirt prevents floating!)
  addOutlinedBox(g, bb.cx, baseY + (podH - 4.5) * 0.5, bb.cz, bb.w, podH + 4.5, bb.d, 0xebe2d2, materials, physics);
  const panelsX = 6;
  for (let i = 0; i < panelsX; i++) {
    if (i % 2 === 0) {
      const px = bb.minx + ((i + 0.5) * bb.w) / panelsX;
      addOutlinedBox(g, px, baseY + podH * 0.5, bb.maxz + 0.14, bb.w / panelsX - 0.3, podH - 0.4, 0.22, 0xd46b46, materials);
      addOutlinedBox(g, px, baseY + podH * 0.5, bb.minz - 0.14, bb.w / panelsX - 0.3, podH - 0.4, 0.22, 0xd46b46, materials);
    }
  }

  const R = Math.min(bb.w, bb.d) * 0.45;
  const domeModel = models?.get('mid_training_dome');
  if (domeModel) {
    const inst = domeModel.clone(true);
    const s = R / 24.0;
    inst.position.set(bb.cx, baseY + podH - 0.15, bb.cz);
    inst.scale.set(s, s * 0.84, s);
    g.add(inst);
    physics.addBoxCollider(bb.cx, baseY + podH + 4.5, bb.cz, R * 0.96, 4.5, R * 0.96);
    root.add(g);
    return;
  }

  const drumH = 6.2;
  const drum = new THREE.Mesh(
    new THREE.CylinderGeometry(R * 1.07, R * 0.94, drumH, 16),
    materials.getToon(0x5b8fa8, { transparent: true, opacity: 0.85 }),
  );
  drum.position.set(bb.cx, baseY + podH + drumH * 0.5, bb.cz);
  materials.addOutline(drum, 20, 0x2c3440);
  g.add(drum);

  for (let i = 0; i < 16; i++) {
    const ang = (i * Math.PI * 2) / 16;
    const rx = bb.cx + Math.cos(ang) * R * 1.02;
    const rz = bb.cz + Math.sin(ang) * R * 1.02;
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.45, drumH + 0.8, 0.9), materials.getToon(0xebe5da));
    rib.position.set(rx, baseY + podH + drumH * 0.5, rz);
    rib.rotation.y = -ang;
    rib.rotation.z = -0.14; // outward leaning!
    materials.addOutline(rib, 25);
    g.add(rib);
  }

  // Low-slung dark charcoal-grey radial standing-seam metal dome!
  const domeGeo = new THREE.SphereGeometry(R * 1.12, 24, 10, 0, Math.PI * 2, 0, Math.PI * 0.42);
  const dome = new THREE.Mesh(domeGeo, materials.getToon(0x454d58));
  dome.scale.set(1, 0.42, 1);
  dome.position.set(bb.cx, baseY + podH + drumH - R * 0.12, bb.cz);
  dome.castShadow = true;
  materials.addOutline(dome, 16, 0x232830);
  g.add(dome);

  physics.addBoxCollider(bb.cx, baseY + podH + drumH * 0.5, bb.cz, R, drumH * 0.5, R);
  root.add(g);
}

/**
 * 5b. 中区游泳馆 — Clean rectilinear pale grey-white vertical-striped box punctured
 *     by a recessed bright terracotta-orange portal frame and dark glass curtain wall!
 */
function buildMidSwimHall(
  root: THREE.Group,
  b: BuildingInstance,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
): void {
  const g = new THREE.Group();
  g.name = 'signature-mid-swim-hall';
  const bb = b.bbox;
  const baseY = b.baseY;
  const H = Math.max(12.5, b.height);

  const hero = models?.get('mid_swim_hall_hero');
  if (hero) {
    const inst = hero.clone(true);
    inst.position.set(bb.cx, baseY, bb.cz);
    inst.scale.set(bb.w / 50.0, H / 13.14, bb.d / 32.0);
    g.add(inst);
    physics.addBoxCollider(bb.cx, baseY + H * 0.5, bb.cz, bb.w * 0.48, H * 0.5, bb.d * 0.48);
    root.add(g);
    return;
  }

  // Pale grey-white box (deep -4.5m foundation skirt prevents floating on sloped Mid Campus terrain!)
  addOutlinedBox(g, bb.cx, baseY + (H - 4.5) * 0.5, bb.cz, bb.w, H + 4.5, bb.d, 0xeef1f4, materials, physics);

  // Crisp vertical facade stripe ribs
  const stripes = Math.max(8, Math.floor(bb.w / 4.2));
  for (let i = 1; i < stripes; i++) {
    const sx = bb.minx + (i * bb.w) / stripes;
    addOutlinedBox(g, sx, baseY + H * 0.5, bb.maxz + 0.12, 0.25, H - 0.6, 0.22, 0xcad2da, materials);
    addOutlinedBox(g, sx, baseY + H * 0.5, bb.minz - 0.12, 0.25, H - 0.6, 0.22, 0xcad2da, materials);
  }

  // Signature recessed bright terracotta-orange portal frame + dark glass curtain wall
  const pw = Math.min(22, bb.w * 0.34);
  const ph = H * 0.72;
  const pz = bb.maxz + 0.9;
  const terra = 0xd96643;
  addOutlinedBox(g, bb.cx - pw * 0.5, baseY + ph * 0.5, pz, 1.3, ph, 2.2, terra, materials);
  addOutlinedBox(g, bb.cx + pw * 0.5, baseY + ph * 0.5, pz, 1.3, ph, 2.2, terra, materials);
  addOutlinedBox(g, bb.cx, baseY + ph, pz, pw + 1.3, 1.3, 2.2, terra, materials);
  addOutlinedBox(g, bb.cx, baseY + ph * 0.48, pz - 0.5, pw - 1.4, ph - 0.8, 0.2, 0x3b6782, materials, undefined, 0, true);
  addCanvasPlaque(g, bb.cx, baseY + ph, pz + 1.15, 6.2, 1.0, '中 区 游 泳 馆', 'transparent', '#fff9ec', 0);

  root.add(g);
}

/**
 * 5c. 中区体育馆外立面升级 — Dramatic flared terracotta-red butterfly/wing curved roof
 *     supported by angled diagonal bright terracotta-red structural fins + cyan glass curtain wall!
 */
function buildMidGymWingRoof(
  root: THREE.Group,
  b: BuildingInstance,
  materials: ToonMaterials,
  models?: HighPolyModelMap,
): void {
  const g = new THREE.Group();
  g.name = 'signature-mid-gym-wing-roof';
  const bb = b.bbox;
  const baseY = b.baseY;
  const roofY = baseY + 11.4;
  const terraRed = 0xd95f42;

  // Blender 5.3 upgraded 4-petal sculpted terracotta hipped/hyperbolic wing roof + white fascia ribs + cyan skylight!
  const hyparModel = models?.get('mid_gym_roof_hero');
  if (hyparModel) {
    const roof = hyparModel.clone(true);
    roof.position.set(bb.cx, roofY, bb.cz);
    roof.scale.set((bb.w + 5.0) / 52.7, 1.04, (bb.d + 5.0) / 58.7);
    g.add(roof);
  } else {
    const leftWing = new THREE.Mesh(
      new THREE.BoxGeometry(bb.w * 0.58, 0.75, bb.d + 7.5),
      materials.getToon(terraRed),
    );
    leftWing.position.set(bb.cx - bb.w * 0.25, roofY + 2.2, bb.cz);
    leftWing.rotation.z = -0.14;
    leftWing.castShadow = true;
    materials.addOutline(leftWing, 24);
    g.add(leftWing);

    const rightWing = new THREE.Mesh(
      new THREE.BoxGeometry(bb.w * 0.58, 0.75, bb.d + 7.5),
      materials.getToon(terraRed),
    );
    rightWing.position.set(bb.cx + bb.w * 0.25, roofY + 2.2, bb.cz);
    rightWing.rotation.z = 0.14;
    rightWing.castShadow = true;
    materials.addOutline(rightWing, 24);
    g.add(rightWing);
  }

  // Angled diagonal bright terracotta-red structural fins along south & north facades (grounded -2.5m into plinth!)
  const finCount = 7;
  for (let i = 0; i < finCount; i++) {
    const fx = bb.minx + 4 + (i * (bb.w - 8)) / (finCount - 1);
    for (const sz of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.55, 14.5, 1.9), materials.getToon(terraRed));
      fin.position.set(fx, baseY + 5.4, bb.cz + sz * (bb.d * 0.5 + 0.95));
      fin.rotation.x = sz * 0.14;
      materials.addOutline(fin, 25);
      g.add(fin);
    }
  }
  root.add(g);
}

/**
 * 6. 中区学生公寓 1#-6# 实景围合拓扑重构（严格对照官方地图 + vr.shouxi360 航拍与中庭实拍！）
 *   - 5#/6#（东北）& 2#/4#（中）：两座完整「口字形」围合四合院——南北双 11F 陶红砖高层主楼 + 东西 3F 鹅黄玻璃幕墙裙房连翼（底层架空穿堂可直穿进入中心庭院！）
 *   - 1#（东南）：「凹字形」向北开口庭院——南侧 11F 陶红主楼（底层「青年之家」架空层）+ 东西 3F 鹅黄翼楼
 *   - 3#（西侧）：「L 形」——南侧 11F 陶红主楼 + 东侧向北伸出 3F 鹅黄裙房（「创寰宇学府」大玻璃幕墙 + 「3号楼 出入口」！）
 *   - 庭院：灰花岗岩+红砖条带铺装、中心草坪与「薪火相传·奉献爱心·服务社会」刻字景石 + 屋顶太阳能板阵！
 */
function buildMidDormsAndConnectors(
  root: THREE.Group,
  buildings: BuildingInstance[],
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
): void {
  const g = new THREE.Group();
  g.name = 'signature-mid-dorms';

  const butterYellow = 0xecd28f; // Real 1-3F warm cream-ochre stone podium (vr.shouxi360 step_50!)
  const charcoal = 0x3b4450;     // Dark charcoal window mullions & 1F colonnade piers
  const roofSlate = 0x3e4c59;    // Sleek overhanging dark teal-slate 11F roof cap (step_54_shot_2!)
  const brickMat = materials.getTexturedToon('terracottaBrick', 1, 1, 0xe8b4a0);
  const podiumMat = materials.getTexturedToon('sandyStone', 1, 1, 0xfbe5ac);
  const glassMat = materials.getToon(0x4d7d9c, { doubleSide: true, transparent: true, opacity: 0.82 });

  const towerHero = models?.get('mid_dorm_tower_hero');
  const podiumHero = models?.get('mid_dorm_podium_wing');
  const towerTransforms: Array<{ pos: [number, number, number]; rotY?: number; scale: [number, number, number] }> = [];
  const podiumTransforms: Array<{ pos: [number, number, number]; rotY?: number; scale: [number, number, number] }> = [];
  const solarSpots: Array<[number, number, number]> = [];

  // Helper 1: Photo-accurate 11-Story (34.1m) E-W Terracotta Residential Tower Bar (Blender 5.3 Hero GLB!)
  const buildDormTower11F = (
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    baseY: number,
    groundSign?: string,
  ) => {
    const w = x1 - x0;
    const d = z1 - z0;
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const floorH = 3.1;
    const totalH = 11 * floorH; // 34.1m matching MidDorm6Builder!

    if (towerHero) {
      towerTransforms.push({
        pos: [cx, baseY, cz],
        scale: [w / 54.0, totalH / 37.5, d / 18.0],
      });
      if (groundSign) {
        addCanvasPlaque(g, cx, baseY + floorH + 1.15, z1 + 0.18, 7.6, 1.05, groundSign, 'transparent', '#5b401e', 0);
      }
      physics.addBoxCollider(cx, baseY + totalH * 0.5, cz, w * 0.48, totalH * 0.5, d * 0.44);
      return;
    }

    const podiumH = 2 * floorH; // 1F-2F butter-yellow base band (step_50!)

    // Deep grounded foundation skirt (-4.5m)
    addOutlinedBox(g, cx, baseY - 2.25, cz, w, 4.5, d, 0x8b8479, materials);

    // 1F Recessed open colonnade arcade (dark glass/shadow core + charcoal structural piers!)
    addOutlinedBox(g, cx, baseY + floorH * 0.5, cz, w - 2.2, floorH, d - 2.4, 0x45515e, materials, physics);
    const pierCols = Math.max(5, Math.round(w / 8.5));
    for (let i = 0; i <= pierCols; i++) {
      const px = x0 + 0.5 + (i * (w - 1.0)) / pierCols;
      for (const pz of [z0 + 0.45, z1 - 0.45]) {
        addOutlinedBox(g, px, baseY + floorH * 0.5, pz, 0.58, floorH, 0.58, charcoal, materials);
      }
    }
    // 2F Warm butter-yellow stone frieze band wrapping the tower above the 1F arcade
    const band2F = new THREE.Mesh(new THREE.BoxGeometry(w, floorH, d), podiumMat);
    band2F.position.set(cx, baseY + floorH * 1.5, cz);
    band2F.castShadow = true;
    band2F.receiveShadow = true;
    materials.addOutline(band2F, 26);
    g.add(band2F);

    // 3F-10F Warm terracotta-red brick main residential shaft
    const midH = 8 * floorH;
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(w, midH, d), brickMat);
    shaft.position.set(cx, baseY + podiumH + midH * 0.5, cz);
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    materials.addOutline(shaft, 26);
    g.add(shaft);

    // 11F Signature recessed top-floor glass/cream penthouse band + sleek dark overhanging roof slab!
    addOutlinedBox(g, cx, baseY + 10.5 * floorH, cz, w - 0.6, floorH, d - 0.6, 0x496d84, materials);
    addOutlinedBox(g, cx, baseY + totalH + 0.35, cz, w + 1.0, 0.7, d + 1.0, roofSlate, materials);
    // Rooftop elevator/stairhead bulkhead
    addOutlinedBox(g, x0 + w * 0.2, baseY + totalH + 1.85, cz, 7.2, 2.3, 5.4, 0xd8d3c9, materials);

    // Crisp recessed dark-charcoal gridded balcony-window bays across South & North facades!
    const winBays = Math.max(8, Math.floor((w - 4) / 5.2));
    const bayW = (w - 3.2) / winBays;
    for (let i = 0; i < winBays; i++) {
      const bx = x0 + 1.6 + (i + 0.5) * bayW;
      for (const faceZ of [z0 - 0.08, z1 + 0.08]) {
        const winCol = new THREE.Mesh(new THREE.BoxGeometry(bayW * 0.64, midH - 1.0, 0.14), glassMat);
        winCol.position.set(bx, baseY + podiumH + midH * 0.5, faceZ);
        materials.addOutline(winCol, 24, charcoal);
        g.add(winCol);
      }
    }
    // Horizontal terracotta spandrel dividers every 2 floors across windows
    for (const fl of [4, 6, 8, 10]) {
      addOutlinedBox(g, cx, baseY + fl * floorH, cz, w + 0.24, 0.28, d + 0.24, 0xc26c52, materials);
    }

    if (groundSign) {
      addCanvasPlaque(g, cx, baseY + floorH + 0.65, z1 + 0.14, 7.2, 1.05, groundSign, 'transparent', '#5b401e', 0);
    }

    // Physics collider for upper tower body (above 1F colonnade)
    physics.addBoxCollider(cx, baseY + podiumH + (totalH - podiumH) * 0.5, cz, w * 0.5, (totalH - podiumH) * 0.5, d * 0.5);

    // Collect rooftop solar array positions on top of this 11F slab
    for (let sx = x0 + 5.5; sx <= x1 - 5.5; sx += 6.6) {
      for (let sz = z0 + 3.8; sz <= z1 - 3.8; sz += 5.2) {
        solarSpots.push([sx, baseY + totalH + 0.72, sz]);
      }
    }
  };

  // Helper 2: Photo-accurate 3-Story (10.5m) Butter-Yellow Courtyard Podium Wing (step_50 & step_50_shot_2!)
  // Features an OPEN 1F walk-through colonnade archway + 2F-3F black-mullioned glass curtain wall + inscription frieze!
  const buildYellowPodiumWing3F = (
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    baseY: number,
    opts?: {
      portalCenterZ?: number;
      portalW?: number;
      plaqueFace?: 'west' | 'east';
      topTitle?: string;
      entrySign?: string;
    },
  ) => {
    const w = x1 - x0;
    const d = z1 - z0;
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const h1F = 3.8;
    const hUpper = 6.7; // 2F-3F -> total 10.5m!
    const totalH = h1F + hUpper;
    const portalZ = opts?.portalCenterZ ?? cz;
    const portalW = Math.min(opts?.portalW ?? 11.0, d * 0.44);

    if (podiumHero) {
      // Mount Blender 5.3 high-poly butter-yellow 3F entry pavilion matching the exact real USTC photo!
      podiumTransforms.push({
        pos: [cx, baseY, cz],
        scale: [w / 10.0, totalH / 11.2, d / 26.0],
      });
      physics.addBoxCollider(cx, baseY + totalH * 0.5, cz, w * 0.48, totalH * 0.5, d * 0.48);

      if (opts?.plaqueFace) {
        const isWest = opts.plaqueFace === 'west';
        const px = isWest ? x0 - 0.14 : x1 + 0.14;
        const rotY = isWest ? -Math.PI * 0.5 : Math.PI * 0.5;
        if (opts.topTitle) {
          addCanvasPlaque(g, px, baseY + totalH - 0.65, cz, Math.min(16.0, d * 0.48), 1.15, opts.topTitle, 'transparent', '#2b241d', rotY);
        }
        if (opts.entrySign) {
          addCanvasPlaque(g, px, baseY + h1F + 0.04, portalZ, 8.8, 0.88, opts.entrySign, 'transparent', '#241e18', rotY);
        }
      }
      return;
    }

    // 1F Solid north & south flanks leaving a WIDE OPEN walk-through archway into the central courtyard!
    const nEnd = portalZ - portalW * 0.5;
    const sStart = portalZ + portalW * 0.5;
    if (nEnd - z0 > 1.0) {
      const segD = nEnd - z0;
      const segCz = (z0 + nEnd) * 0.5;
      addOutlinedBox(g, cx, baseY + (h1F - 3.5) * 0.5, segCz, w, h1F + 3.5, segD, butterYellow, materials, physics);
      // Recessed 1F dark window band on wing flank
      addOutlinedBox(g, cx, baseY + 1.9, segCz, w + 0.12, 2.2, segD * 0.72, 0x3b4d5c, materials);
    }
    if (z1 - sStart > 1.0) {
      const segD = z1 - sStart;
      const segCz = (sStart + z1) * 0.5;
      addOutlinedBox(g, cx, baseY + (h1F - 3.5) * 0.5, segCz, w, h1F + 3.5, segD, butterYellow, materials, physics);
      addOutlinedBox(g, cx, baseY + 1.9, segCz, w + 0.12, 2.2, segD * 0.72, 0x3b4d5c, materials);
    }
    // Flanking charcoal colonnade piers inside the open ground archway (walkable clear passage!)
    for (const pz of [nEnd + 0.45, sStart - 0.45]) {
      for (const px of [x0 + 0.55, x1 - 0.55]) {
        addOutlinedBox(g, px, baseY + h1F * 0.5, pz, 0.55, h1F, 0.55, charcoal, materials);
      }
    }

    // 2F-3F Continuous butter-yellow podium body spanning cleanly over the 1F archway!
    const upMesh = new THREE.Mesh(new THREE.BoxGeometry(w, hUpper, d), podiumMat);
    upMesh.position.set(cx, baseY + h1F + hUpper * 0.5, cz);
    upMesh.castShadow = true;
    upMesh.receiveShadow = true;
    materials.addOutline(upMesh, 26);
    g.add(upMesh);
    physics.addBoxCollider(cx, baseY + h1F + hUpper * 0.5, cz, w * 0.5, hUpper * 0.5, d * 0.5);

    // Crisp cream parapet cap on 3F roof
    addOutlinedBox(g, cx, baseY + totalH + 0.25, cz, w + 0.4, 0.5, d + 0.4, 0xf2e4bc, materials);

    // Iconic 2F-3F black-mullioned double-height glass curtain walls on BOTH West & East faces (step_50!)
    const glassLen = Math.min(d - 4.0, Math.max(12.0, d * 0.58));
    for (const sideX of [x0 - 0.08, x1 + 0.08]) {
      const curtain = new THREE.Mesh(new THREE.BoxGeometry(0.14, hUpper - 1.35, glassLen), glassMat);
      curtain.position.set(sideX, baseY + h1F + (hUpper - 1.0) * 0.5, cz);
      materials.addOutline(curtain, 24, charcoal);
      g.add(curtain);
      // Dark vertical mullions across curtain wall
      const mCount = Math.max(4, Math.floor(glassLen / 2.8));
      for (let mi = 1; mi < mCount; mi++) {
        const mz = cz - glassLen * 0.5 + (mi * glassLen) / mCount;
        addOutlinedBox(g, sideX, baseY + h1F + (hUpper - 1.0) * 0.5, mz, 0.18, hUpper - 1.35, 0.08, charcoal, materials);
      }
    }

    // Signature gold/bronze "创 寰 宇 学 府" & "3号楼 出入口" frieze plaques!
    if (opts?.plaqueFace) {
      const isWest = opts.plaqueFace === 'west';
      const px = isWest ? x0 - 0.16 : x1 + 0.16;
      const rotY = isWest ? -Math.PI * 0.5 : Math.PI * 0.5;
      if (opts.topTitle) {
        addCanvasPlaque(g, px, baseY + totalH - 0.55, cz, Math.min(13.5, d * 0.45), 1.25, opts.topTitle, 'transparent', '#4e3717', rotY);
      }
      if (opts.entrySign) {
        addCanvasPlaque(g, px, baseY + h1F + 0.35, portalZ, 8.2, 0.9, opts.entrySign, 'transparent', '#3a2c18', rotY);
      }
    }
  };

  // Helper 3: Authentic Courtyard Paving (Grey Granite + Red-Brick Paver Stripes + Lawn + Carved Boulder Monument!)
  const buildDormCourtyard = (x0: number, x1: number, z0: number, z1: number, withMonument: boolean) => {
    const w = x1 - x0;
    const d = z1 - z0;
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const gy = terrain.heightAt(cx, cz);

    // Grey granite courtyard deck (subtle ground-conforming apron)
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(w - 0.6, 0.36, d - 0.6),
      materials.getTexturedToon('granitePlaza', Math.round(w / 6), Math.round(d / 6), 0xe2dfd7),
    );
    deck.position.set(cx, gy - 0.12, cz);
    deck.receiveShadow = true;
    g.add(deck);

    // Linear red-brick terracotta paver bands across the grey courtyard (exact vr.shouxi360 detail!)
    const stripes = Math.max(3, Math.floor(d / 9));
    for (let i = 0; i < stripes; i++) {
      const sz = z0 + 4.5 + (i * (d - 9)) / Math.max(1, stripes - 1);
      const band = new THREE.Mesh(new THREE.BoxGeometry(w - 2.4, 0.04, 1.35), materials.getToon(0xa9624e));
      band.position.set(cx, gy + 0.08, sz);
      band.receiveShadow = true;
      g.add(band);
    }

    // Lush manicured central courtyard green lawn + carved USTC stone monument ("薪火相传 奉献爱心 服务社会")
    const lawnW = w * 0.46;
    const lawnD = d * 0.48;
    const lawn = new THREE.Mesh(new THREE.BoxGeometry(lawnW, 0.14, lawnD), materials.getToon(0x78b85a));
    lawn.position.set(cx, gy + 0.09, cz);
    lawn.receiveShadow = true;
    materials.addOutline(lawn, 30, 0xcac3b6);
    g.add(lawn);

    if (withMonument) {
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(2.1, 1),
        materials.getTexturedToon('sandyStone', 2, 2, 0xc9beaa),
      );
      rock.scale.set(0.95, 1.65, 0.62);
      rock.position.set(cx, gy + 2.1, cz);
      rock.castShadow = true;
      materials.addOutline(rock, 26);
      g.add(rock);
      physics.addBoxCollider(cx, gy + 1.8, cz, 1.6, 1.8, 1.1);
      addCanvasPlaque(g, cx, gy + 2.35, cz + 1.36, 2.4, 0.85, '薪火相传 奉献爱心', 'transparent', '#a82622', 0);
    }
  };

  const findB = (id: string) => buildings.find((b) => b.id === id);
  const b1 = findB('dorm_mid');
  const b2 = findB('mid_dorm2');
  const b3 = findB('mid_dorm3');
  const b4 = findB('mid_dorm4');
  const b5 = findB('mid_dorm5');
  const b6 = findB('mid_dorm6');

  // --- GROUP A: 3号楼 (Westmost, ┛-shaped per OSM way/865992828 + way/1135310372: South 11F Tower + East 3F Entry Wing!) ---
  if (b3) {
    const y3 = terrain.heightAt(b3.center.x, b3.center.z);
    const tMinZ = b3.bbox.maxz - 17.5;
    buildDormTower11F(b3.bbox.minx, b3.bbox.maxx, tMinZ, b3.bbox.maxz, y3, '中区 3 号楼');
    // Real OSM way/1135310372 (创新实践基地 / 3号楼出入口 矮楼): flush into 3# North wall!
    const wingX0 = Math.max(b3.bbox.minx + 36.0, b3.bbox.maxx - 14.5);
    const wingMinZ = b3.bbox.minz - 25.0;
    buildYellowPodiumWing3F(wingX0, b3.bbox.maxx, wingMinZ, tMinZ + 0.4, y3, {
      portalCenterZ: (wingMinZ + tMinZ) * 0.5,
      portalW: 10.5,
      plaqueFace: 'west',
      topTitle: '創 寰 宇 學 府   育 天 下 英 才',
      entrySign: '3号楼   出入口   3号楼',
    });
  }

  // --- GROUP B: 2号楼 & 4号楼 (Middle, コ-shaped opening WEST per OSM way/1135310370 & amap_mid_satellite!) ---
  // ONE continuous shared butter-yellow 3F entry pavilion physically linking BOTH 4# (North) AND 2# (South)!
  if (b2 && b4) {
    const xL = Math.min(b2.bbox.minx, b4.bbox.minx);
    const xR = Math.min(b2.bbox.maxx, b4.bbox.maxx) + 1.2; // Clean aligned East face (~103.1) facing central avenue!
    const y24 = terrain.heightAt((xL + xR) * 0.5, (b2.center.z + b4.center.z) * 0.5);
    const z2Top = b2.bbox.maxz - 17.5;
    const z4Bot = b4.bbox.minz + 17.5;
    buildDormTower11F(xL, xR, z2Top, b2.bbox.maxz, y24, '中区 2 号楼 · 纯英书院');
    buildDormTower11F(xL, xR, b4.bbox.minz, z4Bot, y24, '中区 4 号楼');
    if (z2Top > z4Bot + 6) {
      // ONE continuous butter-yellow 3F pavilion flush along East face linking 4# North & 2# South (ZERO gap!)
      const wingW = 12.0;
      const wingX1 = xR;
      const wingX0 = wingX1 - wingW;
      const midZ = (z4Bot + z2Top) * 0.5;
      buildYellowPodiumWing3F(wingX0, wingX1, z4Bot - 0.5, z2Top + 0.5, y24, {
        portalCenterZ: midZ,
        portalW: Math.min(11.0, (z2Top - z4Bot) * 0.36),
        plaqueFace: 'east',
        topTitle: '創 寰 宇 學 府   育 天 下 英 才',
        entrySign: '2/4号楼   出入口   2/4号楼',
      });
      buildDormCourtyard(xL + 2.0, wingX0, z4Bot, z2Top, true);
    }
  }

  // --- GROUP C: 1号楼 (Southeast, ┗-shaped per OSM way/865992827 & amap_mid_satellite: South 11F Tower + West 3F Wing ONLY!) ---
  if (b1) {
    const y1 = terrain.heightAt(b1.center.x, b1.center.z);
    const tMinZ = b1.bbox.maxz - 17.5;
    buildDormTower11F(b1.bbox.minx, b1.bbox.maxx, tMinZ, b1.bbox.maxz, y1, '中区 1 号楼 · 青年之家');
    if (tMinZ > b1.bbox.minz + 6) {
      // Real OSM West wing only (x: 135.4..148.4, flush into 1# North wall!)
      const wingW = Math.min(13.0, b1.bbox.w * 0.24);
      const midZ = (b1.bbox.minz + tMinZ) * 0.5;
      buildYellowPodiumWing3F(b1.bbox.minx, b1.bbox.minx + wingW, b1.bbox.minz, tMinZ + 0.4, y1, {
        portalCenterZ: midZ,
        portalW: Math.min(9.5, (tMinZ - b1.bbox.minz) * 0.4),
        plaqueFace: 'west',
        topTitle: '青 年 之 家   1号楼',
        entrySign: '1号楼   出入口',
      });
      buildDormCourtyard(b1.bbox.minx + wingW, b1.bbox.maxx - 2.0, b1.bbox.minz, tMinZ, false);
    }
  }

  // --- GROUP D: 5号楼 & 6号楼 (Northeast, 匚-shaped opening EAST per OSM way/1135310373 & amap_mid_satellite!) ---
  // ONE continuous walkable West 3F Entry Pavilion built inside MidDorm6Builder.ts physically linking BOTH 6# & 5#!
  if (b5 && b6) {
    const xL = Math.min(b5.bbox.minx, b6.bbox.minx);
    const xR = Math.max(b5.bbox.maxx, b6.bbox.maxx);
    const y56 = b6.baseY - 0.42;
    const b6BarDepth = Math.min(14.2, Math.max(12.6, b6.bbox.d * 0.56));
    const z6Bot = b6.bbox.minz + b6BarDepth;
    const z5Top = b5.bbox.maxz - 17.5;
    buildDormTower11F(xL, xR, z5Top, b5.bbox.maxz, y56, '中区 5 号楼 · 悦动空间');
    if (z5Top > z6Bot + 6) {
      // Open East-facing courtyard directly East of the walkable West 3F Entry Pavilion
      const pavEastX = b6.bbox.minx + 12.6;
      buildDormCourtyard(pavEastX, xR - 2.0, z6Bot, z5Top, true);
    }

    const roof6Y = b6.baseY + b6.floors * 3.1 + 0.55;
    for (let sx = b6.bbox.minx + 4.5; sx <= b6.bbox.maxx - 4.5; sx += 6.2) {
      for (let sz = b6.bbox.minz + 2.5; sz <= z6Bot - 2.5; sz += 4.5) {
        solarSpots.push([sx, roof6Y, sz]);
      }
    }
  }

  // GPU-Instanced Blender 5.3 High-Poly Mid Dorm Towers (5x) & Butter-Yellow Colonnade Podium Wings (7x)!
  if (towerHero && towerTransforms.length > 0) {
    g.add(ModelLoader.createInstancedFromGroup(towerHero, towerTransforms));
  }
  if (podiumHero && podiumTransforms.length > 0) {
    g.add(ModelLoader.createInstancedFromGroup(podiumHero, podiumTransforms));
  }

  // Batched InstancedMesh rooftop solar panel arrays across all 6 Mid Dorms!
  if (solarSpots.length > 0) {
    const panelInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(3.8, 0.08, 2.1),
      materials.getToon(0x284366),
      solarSpots.length,
    );
    const dummy = new THREE.Object3D();
    solarSpots.forEach(([x, y, z], i) => {
      dummy.position.set(x, y + 0.45, z);
      dummy.rotation.set(0.32, 0, 0);
      dummy.updateMatrix();
      panelInst.setMatrixAt(i, dummy.matrix);
    });
    panelInst.instanceMatrix.needsUpdate = true;
    g.add(panelInst);
  }

  root.add(g);
}

/**
 * 6b. 西区学生活动中心高模 (Curved Cream Multi-Wing + Glazed Drum + Dark Pyramidal Cap)
 */
function buildWestStudentCenter(
  root: THREE.Group,
  b: BuildingInstance,
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
): TeleportLocation {
  const g = new THREE.Group();
  g.name = 'signature-west-student-center';
  const bb = b.bbox;
  const baseY = b.baseY;

  const actModel = models?.get('west_activity_hero');
  if (actModel) {
    // Anchor plinth + granite east plaza apron facing the open West Campus avenue (clear of west_bldg_051 to the south!)
    addOutlinedBox(g, bb.cx, baseY - 2.2, bb.cz, bb.w * 0.88, 4.6, bb.d * 0.82, 0xd8d2c6, materials);
    const apron = new THREE.Mesh(
      new THREE.BoxGeometry(26.0, 0.28, bb.d * 0.82),
      materials.getTexturedToon('granitePlaza', 4, 6, 0xe6e0d4),
    );
    apron.position.set(bb.maxx + 12.0, baseY - 0.12, bb.cz);
    apron.receiveShadow = true;
    g.add(apron);

    const sxRot = Math.min(2.3, (bb.d * 0.62) / 38.0);
    const szRot = Math.min(1.9, (bb.w * 0.86) / 28.0);
    const inst = actModel.clone(true);
    inst.position.set(bb.cx, baseY - 0.05, bb.cz);
    // Rotate +90° so the curved glazed lobby drum faces EAST (+X) onto the unobstructed plaza!
    inst.rotation.y = Math.PI * 0.5;
    inst.scale.set(sxRot, 1.32, szRot);
    g.add(inst);
    addCanvasPlaque(g, bb.cx + 18.2 * szRot, baseY + 6.4, bb.cz, 10.0, 1.5, '西区学生活动中心', 'transparent', '#3b352e', Math.PI * 0.5);
    physics.addBoxCollider(bb.cx, baseY + 7.5, bb.cz, 13 * szRot, 7.5, 18 * sxRot);
  } else {
    addOutlinedBox(g, bb.cx, baseY + 6, bb.cz, bb.w * 0.85, 12, bb.d * 0.78, 0xf2ead9, materials, physics);
  }

  root.add(g);
  const tpX = bb.maxx + 28;
  const tpZ = bb.cz + 6;
  return {
    id: 'west_student_center_tp',
    label: '西区学生活动中心',
    campus: 'west',
    x: tpX,
    y: terrain.heightAt(tpX, tpZ) + 0.25,
    z: tpZ,
    yaw: Math.PI * 0.5, // Facing West (-X) straight at the unobstructed East plaza frontage!
    note: 'Blender高模：米白弧翼主楼 + 圆形玻璃大厅雨棚 + 标志性深灰金字塔冠顶',
  };
}

/**
 * 6c. 东区大礼堂 D331 高模 (Light-Beige Stone Hall + Tall Vertical Piers + Stepped Clerestory Roof)
 */
function buildEastGreatHall(
  root: THREE.Group,
  b: BuildingInstance,
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
): TeleportLocation {
  const g = new THREE.Group();
  g.name = 'signature-east-great-hall';
  const bb = b.bbox;
  const baseY = b.baseY;

  const hallModel = models?.get('east_auditorium_hero');
  if (hallModel) {
    addOutlinedBox(g, bb.cx, baseY - 2.2, bb.cz, bb.w * 0.94, 4.6, bb.d * 0.92, 0xd8d2c6, materials);
    const sx = (bb.w * 0.92) / 34.0;
    const sz = (bb.d * 0.86) / 38.0;
    const sy = 1.15;
    const inst = hallModel.clone(true);
    inst.position.set(bb.cx, baseY - 0.05, bb.cz);
    inst.scale.set(sx, sy, sz);
    g.add(inst);
    addCanvasPlaque(g, bb.cx, baseY + 5.6, bb.cz + 21.4 * sz, 10.5, 1.6, '东 区 大 礼 堂', 'transparent', '#322b25', 0);
    physics.addBoxCollider(bb.cx, baseY + 8.5, bb.cz, bb.w * 0.46, 8.5, bb.d * 0.43);
  } else {
    addOutlinedBox(g, bb.cx, baseY + 7.5, bb.cz, bb.w * 0.9, 15, bb.d * 0.85, 0xe8e0d0, materials, physics);
  }

  root.add(g);
  const tpZ = bb.maxz + 28;
  return {
    id: 'east_great_hall_tp',
    label: '东区大礼堂',
    campus: 'east',
    x: bb.cx,
    y: terrain.heightAt(bb.cx, tpZ) + 0.25,
    z: tpZ,
    yaw: 0,
    note: 'Blender高模：浅米石材礼堂 + 竖向高柱廊 + 阶梯挑高采光屋顶',
  };
}

/**
 * 6c-2. 东区校史馆 / 老行政楼高模 (3F Historic Cream Stucco + Traditional Pitched Red Tile Roof + 4 Red Columns + Ivy!)
 */
function buildEastHistoryBuilding(
  root: THREE.Group,
  b: BuildingInstance,
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models: HighPolyModelMap | undefined,
  plaqueText: string,
): TeleportLocation {
  const g = new THREE.Group();
  g.name = `signature-${b.id}`;
  const bb = b.bbox;
  const baseY = b.baseY;
  const model = models?.get('east_history_hero');
  if (model) {
    addOutlinedBox(g, bb.cx, baseY - 2.2, bb.cz, bb.w * 0.9, 4.6, bb.d * 0.85, 0xd8d2c6, materials);
    const sx = (bb.w * 0.88) / 56.0;
    const sz = (bb.d * 0.82) / 24.0;
    const inst = model.clone(true);
    inst.position.set(bb.cx, baseY - 0.05, bb.cz);
    inst.scale.set(sx, 1.08, sz);
    g.add(inst);
    addCanvasPlaque(g, bb.cx, baseY + 5.1, bb.cz + 15.6 * sz, 7.5, 1.2, plaqueText, 'transparent', '#ffe082', 0);
    physics.addBoxCollider(bb.cx, baseY + 6.5, bb.cz, bb.w * 0.44, 6.5, bb.d * 0.42);
  }
  root.add(g);
  const tpZ = bb.maxz + 32;
  return {
    id: `${b.id}_tp`,
    label: `东区${plaqueText.replace(/\s+/g, '')}`,
    campus: 'east',
    x: bb.cx,
    y: terrain.heightAt(bb.cx, tpZ) + 0.25,
    z: tpZ,
    yaw: 0,
    note: '实景核验：暖米灰粉刷墙 + 经典四坡红瓦顶 + 四方红柱门廊 + 爬山虎藤蔓',
  };
}

/**
 * 6c-3. 东区教学行政楼 & 管理科学楼 16F 标志性双塔（陶橙网格 + 深炭灰实墙核 + 阶梯平顶冠）
 */
function buildEastTower16(
  root: THREE.Group,
  b: BuildingInstance,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
): void {
  const g = new THREE.Group();
  g.name = `signature-${b.id}`;
  const bb = b.bbox;
  const baseY = b.baseY;
  const model = models?.get('east_tower16_hero');
  if (model) {
    addOutlinedBox(g, bb.cx, baseY - 2.4, bb.cz, bb.w * 0.92, 5.0, bb.d * 0.88, 0xd8d2c6, materials);
    const sx = (bb.w * 0.9) / 54.0;
    const sz = (bb.d * 0.86) / 26.0;
    const inst = model.clone(true);
    inst.position.set(bb.cx, baseY - 0.05, bb.cz);
    inst.scale.set(sx, 1.04, sz);
    g.add(inst);
    physics.addBoxCollider(bb.cx, baseY + 30, bb.cz, bb.w * 0.45, 30, bb.d * 0.42);
  }
  root.add(g);
}

/**
 * 6c-4. 东区物质科学教研楼 B楼（仅外观）+ A↔B↔C 封闭玻璃空中连廊
 */
function buildEastMaterialB(
  root: THREE.Group,
  b: BuildingInstance,
  buildings: BuildingInstance[],
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
): void {
  const g = new THREE.Group();
  g.name = 'signature-east-material-b';
  const bb = b.bbox;
  const baseY = b.baseY;
  const model = models?.get('east_material_b_hero');
  if (model) {
    addOutlinedBox(g, bb.cx, baseY - 2.4, bb.cz, bb.w * 0.9, 5.0, bb.d * 0.86, 0xd8d2c6, materials);
    const sx = (bb.w * 0.88) / 64.0;
    const sz = (bb.d * 0.84) / 46.0;
    const inst = model.clone(true);
    inst.position.set(bb.cx, baseY - 0.05, bb.cz);
    inst.scale.set(sx, 1.02, sz);
    g.add(inst);
    physics.addBoxCollider(bb.cx, baseY + 26, bb.cz, bb.w * 0.44, 26, bb.d * 0.42);
  }
  // Elevated enclosed glass skybridges connecting A<->B and B<->C wall-to-wall (ZERO floating gap!)
  for (const neighborId of ['east_material_science_a', 'east_material_science_c']) {
    const nb = buildings.find((x) => x.id === neighborId);
    if (!nb) continue;
    let bestD2 = Infinity;
    let ptA: Point2 = [b.center.x, b.center.z];
    let ptB: Point2 = [nb.center.x, nb.center.z];
    for (const va of b.polygon) {
      const cp = polyClosestOnBoundary(nb.polygon, va[0], va[1]);
      if (cp.d2 < bestD2) { bestD2 = cp.d2; ptA = va; ptB = [cp.x, cp.z]; }
    }
    for (const vb of nb.polygon) {
      const cp = polyClosestOnBoundary(b.polygon, vb[0], vb[1]);
      if (cp.d2 < bestD2) { bestD2 = cp.d2; ptA = [cp.x, cp.z]; ptB = vb; }
    }
    const gap = Math.hypot(ptB[0] - ptA[0], ptB[1] - ptA[1]);
    if (gap < 1.0 || gap > 55) continue;
    const mx = (ptA[0] + ptB[0]) * 0.5;
    const mz = (ptA[1] + ptB[1]) * 0.5;
    const span = gap + 3.4;
    const rotY = -Math.atan2(ptB[1] - ptA[1], ptB[0] - ptA[0]);
    const bridgeY = Math.max(baseY, nb.baseY) + 11.2;
    addOutlinedBox(g, mx, bridgeY, mz, span, 3.8, 4.4, 0x4f89ad, materials, undefined, rotY, true);
    addOutlinedBox(g, mx, bridgeY - 2.0, mz, span, 0.4, 4.6, 0xe8eaed, materials, undefined, rotY);
    addOutlinedBox(g, mx, bridgeY + 2.0, mz, span, 0.4, 4.6, 0xe8eaed, materials, undefined, rotY);
  }
  root.add(g);
}

/**
 * 6c-5. 东区食堂 / 美食广场高模（陶红双翼 + 浅灰内退中央门厅 + 平挑檐雨棚）
 */
function buildEastCanteen(
  root: THREE.Group,
  b: BuildingInstance,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
): void {
  const g = new THREE.Group();
  g.name = 'signature-east-canteen';
  const bb = b.bbox;
  const baseY = b.baseY;
  const model = models?.get('east_canteen_hero');
  if (model) {
    addOutlinedBox(g, bb.cx, baseY - 2.2, bb.cz, bb.w * 0.9, 4.6, bb.d * 0.86, 0xd8d2c6, materials);
    const sx = (bb.w * 0.88) / 56.0;
    const sz = (bb.d * 0.82) / 42.0;
    const inst = model.clone(true);
    inst.position.set(bb.cx, baseY - 0.05, bb.cz);
    inst.scale.set(sx, 1.05, sz);
    g.add(inst);
    addCanvasPlaque(g, bb.cx, baseY + 5.1, bb.cz + 17.5 * sz, 9.5, 1.4, '东区美食广场 · 食堂', 'transparent', '#332a25', 0);
    physics.addBoxCollider(bb.cx, baseY + 6.2, bb.cz, bb.w * 0.44, 6.2, bb.d * 0.42);
  }
  root.add(g);
}

/**
 * 6c-6. 东区学生公寓 318#-325# 红瓦坡屋顶 + 少年班学院焦橙核心筒（map.ustc.edu.cn 核验）
 */
function buildEastDormPitchedRoofsAndYouth(
  root: THREE.Group,
  buildings: BuildingInstance[],
  materials: ToonMaterials,
): void {
  const g = new THREE.Group();
  g.name = 'east-dorms-pitched-roofs';
  const tileMat = materials.getTexturedToon('terracottaBrick', 0.2, 0.2, 0xe87b5e);

  for (const b of buildings) {
    if (
      b.campus === 'east' &&
      b.type === 'dorm' &&
      !b.hasInterior &&
      !SIGNATURE_CUSTOM_IDS.has(b.id) &&
      !isInstancedEastDormHero(b)
    ) {
      // Watertight hipped red-tile roof seated CLEANLY ON TOP of the parapet for non-rectangular East dorms!
      const roofGeo = createPitchedRoofGeometry(b.polygon, b.baseY + b.height + 0.42, 2.6, 0.18);
      const roofMesh = new THREE.Mesh(roofGeo, tileMat);
      roofMesh.castShadow = true;
      roofMesh.receiveShadow = true;
      materials.addOutline(roofMesh, 26, materials.inkSoftColor);
      g.add(roofMesh);
    } else if (b.id === 'east_youth_class') {
      // 少年班学院焦橙色竖向核心筒
      const bb = b.bbox;
      addOutlinedBox(g, bb.cx, b.baseY + b.height * 0.5 + 1.2, bb.maxz + 0.8, 9.5, b.height + 2.4, 3.8, 0xd46a3a, materials);
      addCanvasPlaque(g, bb.cx, b.baseY + 4.4, bb.maxz + 2.75, 7.2, 1.1, '少年班学院', 'transparent', '#fff7e6', 0);
    }
  }
  root.add(g);
}

/**
 * 6d. 西区实景第二批高模：国家同步辐射实验室（银白圆环大厅+红砖直线加速器+红砖高烟囱）
 */
function buildWestSynchrotron(
  root: THREE.Group,
  b: BuildingInstance,
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
): TeleportLocation {
  const g = new THREE.Group();
  g.name = 'signature-west-synchrotron';
  const bb = b.bbox;
  const baseY = b.baseY;

  const model = models?.get('west_synchrotron_hero');
  if (model) {
    addOutlinedBox(g, bb.cx, baseY - 2.4, bb.cz, bb.w * 0.9, 5.0, bb.d * 0.85, 0xd4d0c8, materials);
    const sx = (bb.w * 0.88) / 96.0;
    const sz = (bb.d * 0.88) / 56.0;
    const inst = model.clone(true);
    inst.position.set(bb.cx, baseY - 0.05, bb.cz);
    inst.scale.set(sx, 1.18, sz);
    g.add(inst);
    addCanvasPlaque(g, bb.cx + 12 * sx, baseY + 11.2, bb.cz + 26 * sz, 15.0, 2.0, '国家同步辐射实验室', 'transparent', '#2a384c', 0);
    physics.addBoxCollider(bb.cx, baseY + 8, bb.cz, bb.w * 0.44, 8, bb.d * 0.42);
  } else {
    addOutlinedBox(g, bb.cx, baseY + 7, bb.cz, bb.w * 0.8, 14, bb.d * 0.75, 0xdce2e8, materials, physics);
  }

  root.add(g);
  const tpX = bb.cx + 16;
  const tpZ = bb.maxz + 36;
  return {
    id: 'west_synchrotron_tp',
    label: '国家同步辐射实验室',
    campus: 'west',
    x: tpX,
    y: terrain.heightAt(tpX, tpZ) + 0.25,
    z: tpZ,
    yaw: 0,
    note: 'map.ustc.edu.cn 实景核验：银白圆形储存环大厅 + 径向金属穹顶 + 红砖直线加速器翼楼 + 红砖烟囱',
  };
}

/**
 * 6e. 西区生命科学楼高模 (10F Light-Beige Stone Slab Split by Recessed Vertical Dark-Glass Atrium)
 */
function buildWestLifeScience(
  root: THREE.Group,
  b: BuildingInstance,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
): void {
  const g = new THREE.Group();
  g.name = 'signature-west-life-science';
  const bb = b.bbox;
  const baseY = b.baseY;
  const model = models?.get('west_life_science_hero');
  if (model) {
    addOutlinedBox(g, bb.cx, baseY - 2.4, bb.cz, bb.w * 0.86, 5.0, bb.d * 0.82, 0xd8d2c6, materials);
    const sx = (bb.w * 0.84) / 54.0;
    const sz = (bb.d * 0.65) / 36.0;
    const inst = model.clone(true);
    inst.position.set(bb.cx, baseY - 0.05, bb.cz);
    inst.scale.set(sx, 1.05, sz);
    g.add(inst);
    physics.addBoxCollider(bb.cx, baseY + 18, bb.cz, bb.w * 0.42, 18, bb.d * 0.34);
  }
  root.add(g);
}

/**
 * 6f. 西区食堂群高模 (西区学生食堂 / 新学生食堂·芳华·西苑餐厅)
 */
function buildWestCanteen(
  root: THREE.Group,
  b: BuildingInstance,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
): void {
  const g = new THREE.Group();
  g.name = `signature-${b.id}`;
  const bb = b.bbox;
  const baseY = b.baseY;
  const model = models?.get('west_canteen_hero');
  if (model) {
    addOutlinedBox(g, bb.cx, baseY - 2.2, bb.cz, bb.w * 0.88, 4.6, bb.d * 0.84, 0xd8d2c6, materials);
    const sx = (bb.w * 0.86) / 46.0;
    const sz = (bb.d * 0.78) / 34.0;
    const inst = model.clone(true);
    inst.position.set(bb.cx, baseY - 0.05, bb.cz);
    inst.scale.set(sx, 1.08, sz);
    g.add(inst);
    addCanvasPlaque(
      g,
      bb.cx,
      baseY + 5.6,
      bb.cz + 18.8 * sz,
      11.0,
      1.6,
      b.id === 'west_canteen' ? '西 区 学 生 食 堂' : '芳华 · 西苑餐厅',
      'transparent',
      '#c42c24',
      0,
    );
    physics.addBoxCollider(bb.cx, baseY + 6.2, bb.cz, bb.w * 0.43, 6.2, bb.d * 0.39);
  }
  root.add(g);
}

/**
 * 6g. 中区桃李苑食堂 / 学生生活活动中心高模 (White Vertical Fins + Terracotta Core Tower + Grand Steps!)
 */
function buildMidTaoliyuan(
  root: THREE.Group,
  b: BuildingInstance,
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
): TeleportLocation {
  const g = new THREE.Group();
  g.name = 'signature-mid-taoliyuan';
  const bb = b.bbox;
  const baseY = b.baseY;
  const model = models?.get('mid_taoliyuan_hero');
  if (model) {
    addOutlinedBox(g, bb.cx, baseY - 2.2, bb.cz, bb.w * 0.9, 4.6, bb.d * 0.84, 0xd8d2c6, materials);
    const sx = (bb.w * 0.88) / 56.0;
    const sz = (bb.d * 0.8) / 40.0;
    const inst = model.clone(true);
    inst.position.set(bb.cx, baseY - 0.05, bb.cz);
    inst.scale.set(sx, 1.05, sz);
    g.add(inst);
    addCanvasPlaque(g, bb.cx - 6 * sx, baseY + 8.4, bb.cz + 19.2 * sz, 9.5, 1.5, '中 区 桃 李 苑', 'transparent', '#8a3520', 0);
    physics.addBoxCollider(bb.cx, baseY + 8.5, bb.cz, bb.w * 0.44, 8.5, bb.d * 0.4);
  }
  root.add(g);
  const tpZ = bb.maxz + 24;
  return {
    id: 'mid_taoliyuan_tp',
    label: '中区桃李苑食堂',
    campus: 'mid',
    x: bb.cx,
    y: terrain.heightAt(bb.cx, tpZ) + 0.25,
    z: tpZ,
    yaw: 0,
    note: '实景核验：纯白竖百叶立面 + 亮陶红核心塔楼 + 双层玻璃餐厅与大台阶',
  };
}

/**
 * 6h. 西区力 1-4 / 电 1-4 楼与科技实验楼双塔实景细化（map.ustc.edu.cn 核验：平屋顶机房+电一玻璃入口中庭+红砖双塔白腰线）
 */
function buildWestAcademicRefits(
  root: THREE.Group,
  buildings: BuildingInstance[],
  materials: ToonMaterials,
): void {
  const g = new THREE.Group();
  g.name = 'west-academic-real-refits';

  for (const b of buildings) {
    const bb = b.bbox;
    if (/^west_(li|dian)[1-4]$/.test(b.id)) {
      // Verified flat parapet mechanical penthouse (NO guessed pitched roofs!)
      addOutlinedBox(g, bb.cx, b.baseY + b.height + 1.4, bb.cz, Math.min(18, bb.w * 0.24), 2.8, Math.min(14, bb.d * 0.26), 0xe6e8eb, materials);
      if (b.id === 'west_dian1') {
        // 电一楼 verified stepped 2F-3F central grid-mullioned glass entrance lobby + wide flat cornice!
        const lobW = Math.min(26, bb.w * 0.34);
        addOutlinedBox(g, bb.cx, b.baseY + 5.2, bb.maxz + 2.2, lobW, 10.4, 4.4, 0x528cb0, materials, undefined, 0, true);
        addOutlinedBox(g, bb.cx, b.baseY + 10.6, bb.maxz + 2.6, lobW + 2.4, 0.55, 5.4, 0xf2f3f5, materials);
        addCanvasPlaque(g, bb.cx, b.baseY + 10.6, bb.maxz + 5.35, 7.5, 1.1, '电 一 楼', 'transparent', '#2e3846', 0);
      }
    } else if (b.id === 'west_tech_building' || b.id === 'skl_particle_detection') {
      // Twin tall 15F terracotta-red slab towers with 100% solid roof & exact-polygon cap!
      const extraH = Math.max(0, 48 - b.height);
      if (extraH > 2) {
        const geo = createSolidPrismGeometry(b.polygon, b.baseY + b.height, b.baseY + 48, { uvScale: 0.14 });
        const towerMesh = new THREE.Mesh(geo, materials.getTexturedToon('terracottaBrick', 1, 1, 0xf0aa94));
        towerMesh.castShadow = true;
        towerMesh.receiveShadow = true;
        materials.addOutline(towerMesh, 26);
        g.add(towerMesh);
        const capMesh = new THREE.Mesh(
          createSolidPrismGeometry(b.polygon, b.baseY + 48, b.baseY + 48.6, { uvScale: 0.14 }),
          materials.getToon(0xf0eee8),
        );
        materials.addOutline(capMesh, 26);
        g.add(capMesh);
      }
    }
  }
  root.add(g);
}

/**
 * 7. 西区严济慈广场（教三前高模严济慈铜像 + 花岗岩水池太湖石 + 高模自行车/电动车/公园长椅/三球路灯！）
 */
function buildYanjiciPlaza(
  root: THREE.Group,
  t3a: BuildingInstance,
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
  osmRoads?: OsmRoadsData,
  waterPolys: Array<{ id: string; name: string; polygon: Point2[] }> = [],
): void {
  const g = new THREE.Group();
  g.name = 'yanjici-plaza-showcase';

  const isNearRoad = (x: number, z: number, pad = 2.6): boolean => {
    if (!osmRoads?.roads?.length) return false;
    for (const r of osmRoads.roads) {
      if (r.isTunnel || r.isBridge) continue;
      // Closed-loop pedestrian plaza outlines are open plaza areas, not vehicle roads
      const isClosedPed =
        r.highway === 'pedestrian' &&
        r.points.length >= 4 &&
        Math.hypot(
          r.points[0][0] - r.points[r.points.length - 1][0],
          r.points[0][1] - r.points[r.points.length - 1][1],
        ) < 1.2;
      if (isClosedPed) continue;
      const hw = r.widthM * 0.5 + pad;
      for (let i = 0; i < r.points.length - 1; i++) {
        const a = r.points[i];
        const b = r.points[i + 1];
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
        const px = a[0] + t * dx;
        const pz = a[1] + t * dz;
        if ((x - px) * (x - px) + (z - pz) * (z - pz) < hw * hw) return true;
      }
    }
    return false;
  };

  const isNearWater = (x: number, z: number, pad = 2.8): boolean => {
    for (const w of waterPolys) {
      if (w.polygon.length < 3) continue;
      if (polyContains(w.polygon, x, z)) return true;
      if (polyClosestOnBoundary(w.polygon, x, z).d2 < pad * pad) return true;
    }
    return false;
  };

  // Real OSM courtyard pond water_260255340 sits right SE of Teach 3A — NEVER place a duplicate synthetic pond box over it!
  // Anchor sculpted bronze Yan Jici Statue cleanly on the dry granite plaza west of the pond (strictly off roads & water!).
  const sx = t3a.center.x + 3;
  const sz = t3a.bbox.maxz + 24;
  if (!isNearWater(sx, sz, 3.6) && !isNearRoad(sx, sz, 2.2)) {
    const sgy = terrain.heightAt(sx, sz);
    addOutlinedBox(g, sx, sgy + 0.16, sz, 6.6, 0.32, 5.4, 0xe2dcd0, materials, physics);
    const statueModel = models?.get('statue_bronze');
    if (statueModel) {
      const st = statueModel.clone(true);
      st.position.set(sx, sgy + 0.32, sz);
      st.scale.setScalar(1.02);
      g.add(st);
      physics.addBoxCollider(sx, sgy + 1.6, sz, 1.1, 1.3, 1.0);
      addCanvasPlaque(g, sx, sgy + 1.62, sz + 0.80, 1.75, 0.48, '严济慈先生像', 'transparent', '#f5d484', 0);
    }
  }

  // High-Poly Parked Campus Bicycles, E-Scooters, Slatted Benches & Triple-Globe Lamps (strictly off BOTH roads AND water!)
  const bikeModel = models?.get('bike_campus');
  if (bikeModel) {
    const bikeTransforms: Array<{ pos: [number, number, number]; rotY: number; scale: number }> = [];
    for (let i = 0; i < 10; i++) {
      const bx = t3a.center.x + 8 + i * 1.15;
      const bz = t3a.bbox.maxz - 5.5 + (i % 2) * 0.15;
      if (isNearRoad(bx, bz, 2.6) || isNearWater(bx, bz, 2.5)) continue;
      bikeTransforms.push({
        pos: [bx, terrain.heightAt(bx, bz), bz],
        rotY: -Math.PI * 0.5, // Front basket facing neatly South toward plaza!
        scale: 1.08,
      });
    }
    if (bikeTransforms.length > 0) g.add(ModelLoader.createInstancedFromGroup(bikeModel, bikeTransforms));
  }

  const ebikeModel = models?.get('ebike_campus');
  if (ebikeModel) {
    const ebikeTransforms: Array<{ pos: [number, number, number]; rotY: number; scale: number }> = [];
    const ex0 = t3a.center.x - 16.0;
    const ez0 = t3a.bbox.maxz - 10.0;
    if (!isNearRoad(ex0, ez0, 2.4) && !isNearWater(ex0, ez0, 2.5)) {
      ebikeTransforms.push(
        { pos: [ex0, terrain.heightAt(ex0, ez0), ez0], rotY: -Math.PI * 0.5 + 0.18, scale: 1.08 },
        { pos: [ex0 + 1.3, terrain.heightAt(ex0 + 1.3, ez0 - 0.5), ez0 - 0.5], rotY: -Math.PI * 0.5 + 0.1, scale: 1.06 },
      );
    }
    for (let i = 0; i < 5; i++) {
      const ex = t3a.center.x + 22 + i * 1.35;
      const ez = t3a.bbox.maxz - 5.0 + (i % 2) * 0.15;
      if (isNearRoad(ex, ez, 2.6) || isNearWater(ex, ez, 2.5)) continue;
      ebikeTransforms.push({
        pos: [ex, terrain.heightAt(ex, ez), ez],
        rotY: -Math.PI * 0.5,
        scale: 1.05,
      });
    }
    if (ebikeTransforms.length > 0) g.add(ModelLoader.createInstancedFromGroup(ebikeModel, ebikeTransforms));
  }

  const benchModel = models?.get('bench_campus');
  if (benchModel) {
    const benchSpots: Array<[number, number, number]> = (
      [
        [sx - 4.8, sz + 2.2, -Math.PI * 0.35],
        [sx + 4.8, sz + 2.2, Math.PI * 0.35],
      ] as Array<[number, number, number]>
    ).filter(([x, z]) => !isNearRoad(x, z, 2.8) && !isNearWater(x, z, 2.8));
    if (benchSpots.length > 0) {
      g.add(
        ModelLoader.createInstancedFromGroup(
          benchModel,
          benchSpots.map(([x, z, rotY]) => ({
            pos: [x, terrain.heightAt(x, z), z] as [number, number, number],
            rotY,
            scale: 1.1,
          })),
        ),
      );
    }
  }

  const lampModel = models?.get('street_lamp_ustc');
  if (lampModel) {
    // Keep lamps cleanly south of Teach 3's custom asphalt forecourt & strictly outside roads/water!
    const lampSpots: Array<[number, number]> = (
      [
        [sx - 5.5, sz + 8.5],
        [sx + 6.5, sz + 8.5],
      ] as Array<[number, number]>
    ).filter(([x, z]) => !isNearRoad(x, z, 2.4) && !isNearWater(x, z, 3.2) && z > t3a.bbox.maxz + 28);
    if (lampSpots.length > 0) {
      g.add(
        ModelLoader.createInstancedFromGroup(
          lampModel,
          lampSpots.map(([x, z]) => ({ pos: [x, terrain.heightAt(x, z), z] as [number, number, number], rotY: 0 })),
        ),
      );
    }
  }

  root.add(g);
}

// Intersect adjacent offset lines at each bend so the outside edges meet.
function boardwalkEdge(path: Point2[], offset: number): Point2[] {
  const normals = path.slice(1).map(([x, z], i) =>
    new THREE.Vector2(path[i][1] - z, x - path[i][0]).normalize(),
  );
  return path.map(([x, z], i) => {
    const a = normals[i - 1] ?? normals[0];
    const b = normals[i] ?? a;
    const scale = offset / (1 + a.dot(b));
    return [x + (a.x + b.x) * scale, z + (a.y + b.y) * scale];
  });
}

/** The V21 boardwalk follows five surveyed spans from 一心亭 to the southwest shore. */
export function buildYexiZigZagBridge(
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  osmRoads: OsmRoadsData,
  bridge?: THREE.Object3D,
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'yexi-jiuqu-zigzag-bridge';
  const pts = osmRoads.roads.find((r) => r.id === 'osm_road_260582455')?.points;
  if (!pts || pts.length < 2) return g;

  const island = pts[0];
  const shore = pts[pts.length - 1];
  const steps = osmRoads.roads.find((r) => r.id === 'osm_road_260582454');
  const end = steps && steps.points.length >= 2 ? steps.points.at(-1) : undefined;
  const waterY = terrain.waterLevels.get('water_yexi') ?? terrain.heightAt(...island) - 0.65;
  const deckY = Math.max(terrain.heightAt(...island), waterY + 0.65);
  // Measured on yexi_bridge_v21: planks are 2.384 m wide, 0.193 m above the origin.
  const width = 2.38;
  const thickness = 0.193;
  if (bridge) {
    bridge.position.set((island[0] + shore[0]) / 2, deckY - thickness, (island[1] + shore[1]) / 2);
    g.add(bridge);
  }

  // The GLB has thin individual planks. Join them to the piers with a continuous
  // timber base, including the angled joint underneath the first stone tread.
  const course = pts.slice();
  if (end) {
    course.push([shore[0] + (end[0] - shore[0]) * 0.1, shore[1] + (end[1] - shore[1]) * 0.1]);
  }
  const outline = [...boardwalkEdge(course, width / 2), ...boardwalkEdge(course, -width / 2).reverse()];
  const deck = new THREE.Mesh(
    createSolidPrismGeometry(outline, deckY - thickness, deckY - (bridge ? 0.007 : 0)),
    materials.getToon(bridge ? 0x56372b : 0x784333),
  );
  deck.castShadow = deck.receiveShadow = true;
  g.add(deck);

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    const mx = (a[0] + b[0]) / 2;
    const mz = (a[1] + b[1]) / 2;
    const rotY = -Math.atan2(dz, dx);
    const cy = deckY - thickness / 2;

    // Overlap the collision slabs slightly so the capsule stays grounded at bends.
    physics.addBoxCollider(mx, cy, mz, len / 2 + 0.13, thickness / 2, width / 2, rotY);
    // The GLB includes the railings but no piers. Seat each pier in the actual lakebed.
    const bottom = terrain.heightAt(...b) - 0.55;
    const top = deckY - 0.09;
    if (top > bottom) {
      addOutlinedBox(g, b[0], (bottom + top) / 2, b[1], 0.72, top - bottom, 1.86, 0xc9c5bc, materials, undefined, rotY);
    }
    for (const side of [-1, 1]) {
      const rx = mx - (dz / len) * 1.09 * side;
      const rz = mz + (dx / len) * 1.09 * side;
      physics.addBoxCollider(rx, deckY + 0.48, rz, len / 2, 0.48, 0.045, rotY);
      if (bridge) continue;
      addOutlinedBox(g, rx, deckY + 0.92, rz, len, 0.09, 0.09, 0x5c3226, materials, undefined, rotY);
      for (const t of [-0.46, 0, 0.46]) {
        addOutlinedBox(g, rx + dx * t, deckY + 0.45, rz + dz * t, 0.09, 0.94, 0.09, 0x5c3226, materials);
      }
    }
  }

  // The last span ends above the bank. Follow the mapped approach down to dry land.
  if (steps && end) {
    const dx = end[0] - shore[0];
    const dz = end[1] - shore[1];
    const ground = terrain.heightAt(...end);
    const count = Math.max(1, Math.ceil(Math.abs(deckY - ground) / 0.18));
    const tread = Math.hypot(dx, dz) / count;
    const base = Math.min(terrain.heightAt(...shore), ground) - 0.35;
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const y = deckY + (ground - deckY) * i / count;
      addOutlinedBox(
        g, shore[0] + t * dx, (y + base) / 2, shore[1] + t * dz,
        tread + 0.05, y - base, steps.widthM, 0xc9c5bc, materials, physics, -Math.atan2(dz, dx),
      );
    }
  }
  return g;
}
