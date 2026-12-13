import * as THREE from 'three';
import type { BuildingInstance, Point2, TeleportLocation } from '@/types/world';
import type { HighPolyModelMap } from '@/world/AssetLoader';
import type { TerrainSystem } from '@/world/TerrainSystem';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';
import { ToonMaterials } from '@/render/ToonMaterials';
import { ModelLoader } from '@/render/ModelLoader';
import { K_SCALE, polyBBox, polyContains, transformPolygon } from '@/world/CoordinateSystem';

/**
 * Buildings that receive fully bespoke, vr.shouxi360.com & map.ustc.edu.cn-verified architectural models
 * (or Blender 5.3 high-poly hero .glb assemblies) instead of generic extruded polygons.
 */
export const SIGNATURE_CUSTOM_IDS = new Set<string>([
  'east_water_report_hall',
  'east_library',
  'east_great_hall',
  'east_history_museum',
  'east_admin218',
  'east_teach_admin',
  'east_management_science',
  'east_material_science_b',
  'skl_microscale',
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
]);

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
): BuiltSignatureLandmarks {
  const root = new THREE.Group();
  root.name = 'ustc-signature-landmarks';
  const teleports: TeleportLocation[] = [];

  const findB = (id: string) => buildings.find((b) => b.id === id || b.mapId === id);

  // 1. 西区图书馆 (Blender 5.3 Hero GLB: Beveled Brick Podium + Steel-Ribbed Barrel-Vault Glass Arch + 12F Tower!)
  const westLib = findB('west_library');
  if (westLib) {
    teleports.push(buildWestLibrarySignature(root, westLib, terrain, materials, physics, models));
  }

  // 2. 西区学生活动中心 (Blender 5.3 Hero GLB: Curved Cream Multi-Wing + Glazed Drum + Dark Pyramidal Roof!)
  const westAct = findB('west_student_center');
  if (westAct) {
    teleports.push(buildWestStudentCenter(root, westAct, terrain, materials, physics, models));
  }

  // 3. 西区严济慈广场（教三前高模严济慈铜像 + 花岗岩水池与太湖石 + 高模自行车/电动车/长椅/路灯！）
  const t3a = findB('teach3a');
  if (t3a) {
    buildYanjiciPlaza(root, t3a, terrain, materials, physics, models);
  }

  // 4. 西区第二批实景高模：国家同步辐射实验室（环大厅+烟囱）+ 生命科学楼 + 西区食堂群 + 电一/力一楼实景细化
  const syncB = findB('skl_synchrotron');
  if (syncB) {
    teleports.push(buildWestSynchrotron(root, syncB, terrain, materials, physics, models));
  }
  const lifeB = findB('west_life_science');
  if (lifeB) {
    buildWestLifeScience(root, lifeB, materials, physics, models);
  }
  for (const cid of ['west_canteen', 'west_student_canteen']) {
    const cb = findB(cid);
    if (cb) buildWestCanteen(root, cb, materials, physics, models);
  }
  buildWestAcademicRefits(root, buildings, materials);

  // 4b. 中区桃李苑食堂 / 学生生活活动中心（Blender高模竖百叶+陶红核心塔+室外大台阶）
  const taoB = findB('mid_student_activity');
  if (taoB) {
    teleports.push(buildMidTaoliyuan(root, taoB, terrain, materials, physics, models));
  }

  // 5. 中区综合体育中心三件套 (Blender 4-Petal Hypar Gym Roof + 32-Rib Radial Charcoal Dome + Swim Portal!)
  const trainHall = findB('mid_training_hall');
  if (trainHall) {
    buildMidTrainingHall(root, trainHall, materials, physics, models);
  }
  const swimHall = findB('swim');
  if (swimHall) {
    buildMidSwimHall(root, swimHall, materials, physics);
  }
  const gymHall = findB('gym');
  if (gymHall) {
    buildMidGymWingRoof(root, gymHall, materials, models);
    // Open avenue plaza cleanly WEST of Gym & Training Hall (ZERO building/tree obstruction!)
    const gymTpX = gymHall.bbox.minx - 36;
    const gymTpZ = gymHall.center.z + 14;
    teleports.push({
      id: 'mid_sports_complex',
      label: '中区综合体育中心（高模曲顶+32肋穹顶）',
      campus: 'mid',
      x: gymTpX,
      y: terrain.heightAt(gymTpX, gymTpZ) + 0.25,
      z: gymTpZ,
      yaw: -Math.PI * 0.42,
      note: 'Blender高模：四瓣双曲抛物面陶红体育馆顶 + 32肋深灰放射穹顶训练馆 + 陶红框游泳馆',
    });
  }

  // 6. 中区学生公寓 1#-5# 双色质感外观 + 创寰宇学府空中连廊 + 屋顶太阳能阵列
  buildMidDormsAndConnectors(root, buildings, terrain, materials, physics);

  // 7. 东区水上报告厅 (Lakeside Lecture Hall on white concrete pilotis stilts!)
  const waterHall = findB('east_water_report_hall');
  if (waterHall) {
    teleports.push(buildWaterReportHall(root, waterHall, terrain, materials, physics));
  }

  // 8. 东区图书馆 (Terracotta + thick off-white piers + monumental 2F staircase portal)
  const eastLib = findB('east_library');
  if (eastLib) {
    teleports.push(buildEastLibrary(root, eastLib, terrain, materials, physics));
  }

  // 9. 东区大礼堂 D331 + 校史馆/老行政楼 + 16F 教学行政/管理科学双塔 + 物质科学教研楼B(仅外观) + 东区食堂 + 东区宿舍红瓦坡顶
  const eastHall = findB('east_great_hall');
  if (eastHall) {
    teleports.push(buildEastGreatHall(root, eastHall, terrain, materials, physics, models));
  }
  const histB = findB('east_history_museum');
  if (histB) {
    teleports.push(buildEastHistoryBuilding(root, histB, terrain, materials, physics, models, '校 史 馆'));
  }
  const adm218 = findB('east_admin218');
  if (adm218) {
    buildEastHistoryBuilding(root, adm218, terrain, materials, physics, models, '老 行 政 楼');
  }
  for (const tid of ['east_teach_admin', 'east_management_science']) {
    const tb = findB(tid);
    if (tb) buildEastTower16(root, tb, materials, physics, models);
  }
  const matB = findB('east_material_science_b');
  if (matB) {
    buildEastMaterialB(root, matB, buildings, materials, physics, models);
  }
  const eCant = findB('east_canteen');
  if (eCant) {
    buildEastCanteen(root, eCant, materials, physics, models);
  }
  buildEastDormPitchedRoofsAndYouth(root, buildings, materials);

  // 10. 郭沫若广场 (Granite grid, reflecting pool, tiered steps, sculpted bronze statue & 3 flagpoles)
  const gmr = plazaPolys.find((p) => p.id === 'plaza_guomoruo' || p.name.includes('郭沫若'));
  if (gmr) {
    teleports.push(buildGuoMoruoPlaza(root, gmr.polygon, terrain, materials, physics, models));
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
): TeleportLocation {
  const g = new THREE.Group();
  g.name = 'signature-water-report-hall';
  const bb = b.bbox;
  const w = Math.max(20, bb.w);
  const d = Math.max(16, bb.d);
  const baseY = b.baseY;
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
    label: '东区水上报告厅（纯白架空玻璃亭）',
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
): TeleportLocation {
  const g = new THREE.Group();
  g.name = 'signature-east-library';
  const bb = b.bbox;
  const baseY = b.baseY;
  const totalH = Math.max(21, b.height);
  const stoneWhite = 0xeee8dc;

  // Main stepped terracotta & white-pier body preserving exact footprint
  const shape = new THREE.Shape();
  b.polygon.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, -z) : shape.lineTo(x, -z)));
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: totalH + 4, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, baseY - 4, 0);
  const mainMesh = new THREE.Mesh(geo, materials.getTexturedToon('terracottaBrick', 0.14, 0.14, 0xffebe0));
  mainMesh.castShadow = true;
  mainMesh.receiveShadow = true;
  materials.addOutline(mainMesh, 26);
  g.add(mainMesh);

  // Off-white horizontal fascia bands & vertical piers across front & sides
  const floors = 5;
  for (let f = 1; f <= floors; f++) {
    const fy = baseY + (f * totalH) / floors;
    addOutlinedBox(g, bb.cx, fy, bb.cz, bb.w + 0.5, 0.45, bb.d + 0.5, stoneWhite, materials);
  }
  const pierCount = Math.max(4, Math.floor(bb.w / 8));
  for (let i = 0; i <= pierCount; i++) {
    const px = bb.minx + (i * bb.w) / pierCount;
    addOutlinedBox(g, px, baseY + totalH * 0.5, bb.maxz + 0.15, 0.85, totalH, 0.75, stoneWhite, materials);
    addOutlinedBox(g, px, baseY + totalH * 0.5, bb.minz - 0.15, 0.85, totalH, 0.75, stoneWhite, materials);
  }

  // Stepped rooftop mechanical towers
  addOutlinedBox(g, bb.cx - bb.w * 0.22, baseY + totalH + 2.2, bb.cz, bb.w * 0.28, 4.4, bb.d * 0.36, stoneWhite, materials);
  addOutlinedBox(g, bb.cx + bb.w * 0.22, baseY + totalH + 1.8, bb.cz, bb.w * 0.24, 3.6, bb.d * 0.34, stoneWhite, materials);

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
    label: '东区图书馆（陶橙白柱+2F室外大台阶）',
    campus: 'east',
    x: tpX,
    y: terrain.heightAt(tpX, tpZ) + 0.2,
    z: tpZ,
    yaw: 0,
    note: '照全景实景建模：陶橙墙+灰白竖壁柱 + 阶梯式方形巨型门框 + 直上2层大台阶',
  };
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

  // Geometric dark red-brown stone grid bands across the granite plaza
  for (let x = bb.minx + 8; x < bb.maxx - 6; x += 12) {
    addOutlinedBox(g, x, gy + 0.12, bb.cz, 0.7, 0.04, bb.d - 4, 0x7a483c, materials);
  }
  for (let z = bb.minz + 8; z < bb.maxz - 6; z += 12) {
    addOutlinedBox(g, bb.cx, gy + 0.12, z, bb.w - 4, 0.04, 0.7, 0x7a483c, materials);
  }

  // Long central-axis granite-rimmed reflecting pool + stepping stones
  const poolLen = Math.min(34, bb.d * 0.44);
  const poolW = 7.2;
  const poolZ = bb.cz + 6;
  addOutlinedBox(g, bb.cx, gy + 0.22, poolZ, poolW + 0.9, 0.34, poolLen + 0.9, 0xd8d2c6, materials);
  const water = new THREE.Mesh(
    new THREE.BoxGeometry(poolW, 0.26, poolLen),
    materials.getToon(0x63b2d9, { transparent: true, opacity: 0.85 }),
  );
  water.position.set(bb.cx, gy + 0.28, poolZ);
  g.add(water);
  for (let i = -2; i <= 2; i++) {
    addOutlinedBox(g, bb.cx, gy + 0.34, poolZ + i * 5.2, 1.8, 0.14, 1.4, 0xeae5db, materials, physics);
  }

  // North tiered granite platform + sculpted Blender bronze standing Guo Moruo statue!
  const statueZ = bb.minz + 14;
  addOutlinedBox(g, bb.cx, gy + 0.3, statueZ, 12.0, 0.6, 8.5, 0xdfd9cd, materials, physics);
  addOutlinedBox(g, bb.cx, gy + 0.8, statueZ, 8.4, 0.5, 5.8, 0xe8e2d6, materials, physics);

  const statueModel = models?.get('statue_bronze');
  if (statueModel) {
    const st = statueModel.clone(true);
    st.position.set(bb.cx, gy + 1.04, statueZ);
    st.scale.setScalar(1.18);
    g.add(st);
    physics.addBoxCollider(bb.cx, gy + 2.4, statueZ, 1.3, 1.4, 1.2);
    addCanvasPlaque(g, bb.cx, gy + 2.55, statueZ + 0.92, 1.85, 0.55, '郭沫若像', 'transparent', '#f5d484', 0);
  } else {
    addOutlinedBox(g, bb.cx, gy + 2.05, statueZ, 2.2, 2.1, 2.0, 0x262a30, materials, physics);
    addCanvasPlaque(g, bb.cx, gy + 2.15, statueZ + 1.03, 1.9, 0.6, '郭沫若像', 'transparent', '#f2cf7c', 0);
    const bronze = 0x47382e;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.58, 2.4, 10), materials.getToon(bronze));
    body.position.set(bb.cx, gy + 4.3, statueZ);
    materials.addOutline(body, 28);
    g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 8), materials.getToon(bronze));
    head.position.set(bb.cx, gy + 5.75, statueZ);
    materials.addOutline(head, 28);
    g.add(head);
  }

  // 3 Flagpoles behind the statue
  for (const dx of [-4.5, 0, 4.5]) {
    const poleH = dx === 0 ? 11.5 : 10.2;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, poleH, 8), materials.getToon(0xdce2e8));
    pole.position.set(bb.cx + dx, gy + poleH * 0.5, statueZ - 8);
    g.add(pole);
    const flag = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 1.15, 0.05),
      materials.getToon(dx === 0 ? 0xd93832 : 0x3b74c7),
    );
    flag.position.set(bb.cx + dx + 0.9, gy + poleH - 0.8, statueZ - 8);
    g.add(flag);
  }

  root.add(g);
  return {
    id: 'plaza_guomoruo_tp',
    label: '东区郭沫若广场（水池+铜像+旗杆）',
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
    // Solid granite foundation plinth + wide granite entrance plaza forecourt (ZERO bare grass under stairs!)
    addOutlinedBox(g, bb.cx, baseY - 2.4, bb.cz + 4, bb.w * 0.92, 5.0, bb.d * 0.96, 0xd8d2c6, materials);
    const forecourt = new THREE.Mesh(
      new THREE.BoxGeometry(bb.w * 0.86, 0.32, 34.0),
      materials.getTexturedToon('granitePlaza', 8, 4, 0xe8e2d8),
    );
    forecourt.position.set(bb.cx, baseY - 0.14, bb.maxz + 18.0);
    forecourt.receiveShadow = true;
    g.add(forecourt);

    // Mount Blender 5.3 high-poly West Library (native 56 x 44 x 49m, South arch facing +Z)
    const sx = (bb.w * 0.86) / 56.0;
    const sz = (bb.d * 0.82) / 44.0;
    const sy = 1.12;
    const inst = heroModel.clone(true);
    inst.position.set(bb.cx, baseY - 0.05, bb.cz);
    inst.scale.set(sx, sy, sz);
    g.add(inst);

    // Crisp gold-on-stone calligraphy fascia plaque over the arched glass atrium
    const plaqueZ = bb.cz + (22 + 1.5 + 6.0) * sz + 0.35;
    addCanvasPlaque(g, bb.cx, baseY + (podiumH + 0.9) * sy, plaqueZ, 12.5, 2.0, '西 区 图 书 馆', 'transparent', '#fff7e6', 0);

    // Rapier colliders matching podium + upper 12F tower
    physics.addBoxCollider(bb.cx, baseY + podiumH * sy * 0.5, bb.cz, bb.w * 0.44, podiumH * sy * 0.5, bb.d * 0.42);
    physics.addBoxCollider(bb.cx, baseY + (podiumH + 14.4) * sy, bb.cz - 4 * sz, 13.5 * sx, 14.4 * sy, 11.5 * sz);

    root.add(g);
    const tpZ = bb.maxz + 44;
    return {
      id: 'west_library_tower',
      label: '西区图书馆（Blender高模拱券+12F主塔）',
      campus: 'west',
      x: bb.cx,
      y: terrain.heightAt(bb.cx, tpZ) + 0.2,
      z: tpZ,
      yaw: 0,
      note: 'Blender高模精雕：红褐砖墙基座 + 7肋钢拱桶形玻璃中庭 + 阶梯退台12F主塔 + 顶部采光穹顶',
    };
  }

  const brickCol = 0xc26c52; // Real warm terracotta / red-brown brick from vr.shouxi360
  const trimCol = 0xece6dc;

  // 4F horizontal podium matching campus footprint
  const shape = new THREE.Shape();
  b.polygon.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, -z) : shape.lineTo(x, -z)));
  shape.closePath();
  const podGeo = new THREE.ExtrudeGeometry(shape, { depth: podiumH + 5, bevelEnabled: false });
  podGeo.rotateX(-Math.PI / 2);
  podGeo.translate(0, baseY - 5, 0);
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
    label: '西区图书馆（红砖拱券玻璃中庭+12F主塔）',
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

  // Checkered terracotta-orange & cream-stone podium base
  addOutlinedBox(g, bb.cx, baseY + podH * 0.5, bb.cz, bb.w, podH, bb.d, 0xebe2d2, materials, physics);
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
): void {
  const g = new THREE.Group();
  g.name = 'signature-mid-swim-hall';
  const bb = b.bbox;
  const baseY = b.baseY;
  const H = Math.max(12.5, b.height);

  // Pale grey-white box
  addOutlinedBox(g, bb.cx, baseY + H * 0.5, bb.cz, bb.w, H, bb.d, 0xeef1f4, materials, physics);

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

  // Blender 5.3 true 4-petal hyperbolic-paraboloid terracotta shell + central gridded skylight!
  const hyparModel = models?.get('mid_gym_roof_hero');
  if (hyparModel) {
    const roof = hyparModel.clone(true);
    roof.position.set(bb.cx, roofY, bb.cz);
    roof.scale.set((bb.w + 7.0) / 88.0, 1.12, (bb.d + 7.5) / 32.0);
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

  // Angled diagonal bright terracotta-red structural fins along south & north facades
  const finCount = 7;
  for (let i = 0; i < finCount; i++) {
    const fx = bb.minx + 4 + (i * (bb.w - 8)) / (finCount - 1);
    for (const sz of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.55, 13.5, 2.2), materials.getToon(terraRed));
      fin.position.set(fx, baseY + 6.4, bb.cz + sz * (bb.d * 0.5 + 1.2));
      fin.rotation.x = sz * 0.16;
      materials.addOutline(fin, 25);
      g.add(fin);
    }
  }

  // Tall cyan-blue glass curtain accent tucked cleanly between the structural terracotta columns
  addOutlinedBox(g, bb.cx, baseY + 7.2, bb.maxz + 0.28, bb.w * 0.72, 5.8, 0.16, 0x5ab2d9, materials, undefined, 0, true);
  root.add(g);
}

/**
 * 6. 中区学生公寓 1#-5# 双色实景外观 + 6#↔5# / 4#↔2# 鹅黄「创寰宇学府」空中连廊 + 红砖条带庭院
 */
function buildMidDormsAndConnectors(
  root: THREE.Group,
  buildings: BuildingInstance[],
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
): void {
  const g = new THREE.Group();
  g.name = 'signature-mid-dorms';

  const butterYellow = 0xebcf88; // Real 2-3F cream-ochre/butter-yellow podium from vr.shouxi360!
  const charcoal = 0x454c57;

  const midDorms = buildings.filter((b) => b.id === 'dorm_mid' || /^mid_dorm[2-5]$/.test(b.id));
  for (const d of midDorms) {
    const bb = d.bbox;
    const baseY = d.baseY;
    const podiumH = 8.4; // 3F podium
    const totalH = Math.max(28, d.height);
    const upperH = totalH - podiumH;

    const shape = new THREE.Shape();
    d.polygon.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, -z) : shape.lineTo(x, -z)));
    shape.closePath();

    // Lower 3F butter-yellow textured stone podium (with foundation skirt)
    const podGeo = new THREE.ExtrudeGeometry(shape, { depth: podiumH + 4, bevelEnabled: false });
    podGeo.rotateX(-Math.PI / 2);
    podGeo.translate(0, baseY - 4, 0);
    const podMesh = new THREE.Mesh(podGeo, materials.getTexturedToon('sandyStone', 0.14, 0.14, 0xfae0a2));
    podMesh.castShadow = true;
    podMesh.receiveShadow = true;
    materials.addOutline(podMesh, 26);
    g.add(podMesh);

    // Upper terracotta-brown textured brick residential tower
    const upGeo = new THREE.ExtrudeGeometry(shape, { depth: upperH, bevelEnabled: false });
    upGeo.rotateX(-Math.PI / 2);
    upGeo.translate(0, baseY + podiumH, 0);
    const upMesh = new THREE.Mesh(upGeo, materials.getTexturedToon('terracottaBrick', 0.14, 0.14, 0xedd0c4));
    upMesh.castShadow = true;
    upMesh.receiveShadow = true;
    materials.addOutline(upMesh, 26);
    g.add(upMesh);

    // Dark-grey charcoal ground colonnade piers & roof parapet
    addOutlinedBox(g, bb.cx, baseY + totalH + 0.35, bb.cz, bb.w + 0.3, 0.7, bb.d + 0.3, 0xd9d4ca, materials);
    addOutlinedBox(g, bb.cx, baseY + podiumH, bb.cz, bb.w + 0.4, 0.45, bb.d + 0.4, charcoal, materials);

    physics.addBoxCollider(bb.cx, baseY + totalH * 0.5, bb.cz, bb.w * 0.48, totalH * 0.5, bb.d * 0.48);
  }

  // Iconic 3-story butter-yellow glass connector bridges ("创寰宇学府") linking 6#↔5# and 4#↔2#!
  const bridgePairs: Array<[string, string]> = [
    ['mid_dorm6', 'mid_dorm5'],
    ['mid_dorm4', 'mid_dorm2'],
  ];
  for (const [idA, idB] of bridgePairs) {
    const a = buildings.find((b) => b.id === idA);
    const b = buildings.find((x) => x.id === idB);
    if (!a || !b) continue;
    const midX = (a.center.x + b.center.x) * 0.5;
    const midZ = (a.center.z + b.center.z) * 0.5;
    const gy = terrain.heightAt(midX, midZ);
    const span = Math.max(8, Math.hypot(b.center.x - a.center.x, b.center.z - a.center.z) * 0.45);
    const rotY = -Math.atan2(b.center.z - a.center.z, b.center.x - a.center.x);

    // Open ground-level colonnade clearance (4.2m high) under the 2F–3F butter-yellow glass bridge!
    addOutlinedBox(g, midX, gy + 7.2, midZ, span, 5.2, 6.2, butterYellow, materials, physics, rotY);
    addOutlinedBox(g, midX, gy + 6.8, midZ, span * 0.8, 3.6, 6.36, 0x5288a8, materials, undefined, rotY, true);
    // Charcoal support piers on sides
    for (const end of [-span * 0.38, span * 0.38]) {
      const px = midX + Math.cos(rotY) * end;
      const pz = midZ - Math.sin(rotY) * end;
      addOutlinedBox(g, px, gy + 2.3, pz, 0.85, 4.6, 5.4, charcoal, materials, physics, rotY);
    }
    addCanvasPlaque(g, midX, gy + 9.1, midZ + 3.18, 6.4, 1.1, '创 寰 宇 学 府', 'transparent', '#634420', 0);

    // Linear red-brick terracotta paver stripes across the grey dorm courtyard!
    for (let k = -2; k <= 2; k++) {
      addOutlinedBox(g, midX + k * 7.5, gy + 0.08, midZ, 1.4, 0.04, 24, 0xa85844, materials);
    }
  }

  // Rooftop solar panel arrays across all Mid Dorms 1#-6# (verified on map.ustc.edu.cn!)
  const solarSpots: Array<[number, number, number]> = [];
  const allMidDorms = buildings.filter((b) => b.id === 'dorm_mid' || /^mid_dorm[2-6]$/.test(b.id));
  for (const d of allMidDorms) {
    const roofY = d.baseY + (d.id === 'mid_dorm6' ? d.floors * 3.1 + 0.55 : Math.max(28, d.height) + 0.72);
    const bb = d.bbox;
    for (let x = bb.minx + 4.5; x <= bb.maxx - 4.5; x += 6.2) {
      for (let z = bb.minz + 4.0; z <= bb.maxz - 4.0; z += 5.4) {
        if (polyContains(d.polygon, x, z)) {
          solarSpots.push([x, roofY, z]);
        }
      }
    }
  }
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

    const sXZ = Math.min((bb.w * 0.88) / 38.0, (bb.d * 0.88) / 28.0);
    const inst = actModel.clone(true);
    inst.position.set(bb.cx, baseY - 0.05, bb.cz);
    // Rotate +90° so the curved glazed lobby drum faces EAST (+X) onto the unobstructed plaza!
    inst.rotation.y = Math.PI * 0.5;
    inst.scale.set(sXZ, 1.28, sXZ);
    g.add(inst);
    addCanvasPlaque(g, bb.cx + 16.5 * sXZ, baseY + 6.4, bb.cz, 10.0, 1.5, '西区学生活动中心', 'transparent', '#3b352e', Math.PI * 0.5);
    physics.addBoxCollider(bb.cx, baseY + 7.5, bb.cz, 11 * sXZ, 7.5, 16 * sXZ);
  } else {
    addOutlinedBox(g, bb.cx, baseY + 6, bb.cz, bb.w * 0.85, 12, bb.d * 0.78, 0xf2ead9, materials, physics);
  }

  root.add(g);
  const tpX = bb.maxx + 28;
  const tpZ = bb.cz + 6;
  return {
    id: 'west_student_center_tp',
    label: '西区学生活动中心（Blender高模弧形翼楼）',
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
    label: '东区大礼堂 D331（Blender高模阶梯高窗顶）',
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
    label: `东区${plaqueText.replace(/\s+/g, '')}（Blender高模红瓦坡顶老建筑）`,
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
  // Elevated enclosed glass skybridges connecting A<->B and B<->C (verified on map.ustc.edu.cn!)
  for (const neighborId of ['east_material_science_a', 'east_material_science_c']) {
    const nb = buildings.find((x) => x.id === neighborId);
    if (!nb) continue;
    const mx = (b.center.x + nb.center.x) * 0.5;
    const mz = (b.center.z + nb.center.z) * 0.5;
    const dx = nb.center.x - b.center.x;
    const dz = nb.center.z - b.center.z;
    const span = Math.max(8, Math.hypot(dx, dz) * 0.36);
    const rotY = -Math.atan2(dz, dx);
    addOutlinedBox(g, mx, baseY + 11.2, mz, span, 3.8, 4.4, 0x4f89ad, materials, undefined, rotY, true);
    addOutlinedBox(g, mx, baseY + 9.2, mz, span, 0.4, 4.6, 0xe8eaed, materials, undefined, rotY);
    addOutlinedBox(g, mx, baseY + 13.2, mz, span, 0.4, 4.6, 0xe8eaed, materials, undefined, rotY);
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
    if (b.id === 'dorm_east' || /^east_(dorm3\d\d|graduated_dorm3\d\d)$/.test(b.id)) {
      const shape = new THREE.Shape();
      b.polygon.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, -z) : shape.lineTo(x, -z)));
      shape.closePath();
      const roofGeo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.35,
        bevelEnabled: true,
        bevelThickness: 2.4,
        bevelSize: 1.5,
        bevelSegments: 1,
      });
      roofGeo.rotateX(-Math.PI / 2);
      roofGeo.translate(0, b.baseY + b.height + 0.35, 0);
      const roofMesh = new THREE.Mesh(roofGeo, tileMat);
      roofMesh.castShadow = true;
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
    label: '西区国家同步辐射实验室（Blender高模环大厅）',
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
    label: '中区桃李苑食堂（Blender高模竖百叶+红塔）',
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
      // Twin tall 15F terracotta-red slab towers with crisp white horizontal concrete spandrel bands!
      const extraH = Math.max(0, 48 - b.height);
      if (extraH > 2) {
        const shape = new THREE.Shape();
        b.polygon.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, -z) : shape.lineTo(x, -z)));
        shape.closePath();
        const geo = new THREE.ExtrudeGeometry(shape, { depth: extraH, bevelEnabled: false });
        geo.rotateX(-Math.PI / 2);
        geo.translate(0, b.baseY + b.height, 0);
        const towerMesh = new THREE.Mesh(geo, materials.getTexturedToon('terracottaBrick', 0.14, 0.14, 0xf0aa94));
        towerMesh.castShadow = true;
        towerMesh.receiveShadow = true;
        materials.addOutline(towerMesh, 26);
        g.add(towerMesh);
        for (let fy = b.height + 4; fy <= 48; fy += 4.0) {
          addOutlinedBox(g, bb.cx, b.baseY + fy, bb.cz, bb.w + 0.5, 0.34, bb.d + 0.5, 0xf0eee8, materials);
        }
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
): void {
  const g = new THREE.Group();
  g.name = 'yanjici-plaza-showcase';
  // Keep the open asphalt approach directly SE of the 3A/3B breezeway clear (matching real photo!),
  // framing Yan Jici statue, reflecting pond & parked bikes cleanly along the south lawn of 3A's east wing!
  const px = t3a.center.x + 22;
  const pz = t3a.bbox.maxz + 24;
  const gy = terrain.heightAt(px, pz);

  // 7a. Granite-rimmed reflecting pond + sculptural Taihu scholar rock (east lawn of plaza)
  addOutlinedBox(g, px, gy + 0.2, pz, 11.4, 0.36, 7.6, 0xd8d3c9, materials, physics);
  const water = new THREE.Mesh(
    new THREE.BoxGeometry(10.2, 0.28, 6.4),
    materials.getToon(0x63b2d9, { transparent: true, opacity: 0.86 }),
  );
  water.position.set(px, gy + 0.26, pz);
  g.add(water);

  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.45, 2), materials.getTexturedToon('granitePlaza', 2, 2, 0xc8c4ba));
  rock.scale.set(1.2, 1.45, 0.85);
  rock.position.set(px, gy + 1.45, pz);
  materials.addOutline(rock, 24);
  g.add(rock);

  // 7b. Sculpted Blender Bronze Yan Jici Statue (严济慈铜像) on stepped plaza terrace south of 3A main wing
  const sx = t3a.center.x + 3;
  const sz = t3a.bbox.maxz + 24;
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

  // 7c. High-Poly Parked Campus Bicycles, E-Scooters, Slatted Benches & Triple-Globe Lamps
  const bikeModel = models?.get('bike_campus');
  if (bikeModel) {
    const bikeTransforms: Array<{ pos: [number, number, number]; rotY: number; scale: number }> = [];
    for (let i = 0; i < 10; i++) {
      const bx = t3a.center.x + 8 + i * 1.15;
      const bz = t3a.bbox.maxz - 5.5 + (i % 2) * 0.25;
      bikeTransforms.push({
        pos: [bx, terrain.heightAt(bx, bz), bz],
        rotY: Math.PI * 0.5 + ((i % 3) - 1) * 0.08,
        scale: 1.08,
      });
    }
    g.add(ModelLoader.createInstancedFromGroup(bikeModel, bikeTransforms));
  }

  const ebikeModel = models?.get('ebike_campus');
  if (ebikeModel) {
    const ebikeTransforms: Array<{ pos: [number, number, number]; rotY: number; scale: number }> = [];
    // Iconic pair of parked scooters tucked right beside the inside 3A elbow (just like the real photo!)
    ebikeTransforms.push(
      { pos: [-811.8, terrain.heightAt(-811.8, -85.8), -85.8], rotY: 0.4, scale: 1.08 },
      { pos: [-810.5, terrain.heightAt(-810.5, -86.4), -86.4], rotY: 0.2, scale: 1.06 },
    );
    for (let i = 0; i < 5; i++) {
      const ex = t3a.center.x + 22 + i * 1.35;
      const ez = t3a.bbox.maxz - 5.0 + (i % 2) * 0.2;
      ebikeTransforms.push({
        pos: [ex, terrain.heightAt(ex, ez), ez],
        rotY: Math.PI * 0.5 + ((i % 3) - 1) * 0.06,
        scale: 1.05,
      });
    }
    g.add(ModelLoader.createInstancedFromGroup(ebikeModel, ebikeTransforms));
  }

  const benchModel = models?.get('bench_campus');
  if (benchModel) {
    const benchSpots: Array<[number, number, number]> = [
      [px - 4.2, pz + 5.6, Math.PI],
      [px + 4.2, pz + 5.6, Math.PI],
      [sx - 4.8, sz + 2.2, Math.PI * 0.35],
      [sx + 4.8, sz + 2.2, -Math.PI * 0.35],
    ];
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

  const lampModel = models?.get('street_lamp_ustc');
  if (lampModel) {
    const lampSpots: Array<[number, number]> = [
      [sx - 6, sz - 6],
      [px + 8, pz - 6],
      [sx - 6, sz + 8],
      [px + 8, pz + 8],
    ];
    g.add(
      ModelLoader.createInstancedFromGroup(
        lampModel,
        lampSpots.map(([x, z]) => ({ pos: [x, terrain.heightAt(x, z), z] as [number, number, number], rotY: 0 })),
      ),
    );
  }

  root.add(g);
}

/**
 * Real West Campus 九曲桥 (Multi-Angle Zig-Zag Dark Reddish-Brown Wooden Boardwalk Bridge)
 * connecting Yexi Lake east stone embankment to the island & 一心亭!
 */
export function buildYexiZigZagBridge(
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'yexi-jiuqu-zigzag-bridge';

  const ix = -316 * K_SCALE;
  const iz = -108 * K_SCALE;
  // Multi-angle zig-zag waypoints from east granite shore onto the island path toward 一心亭
  const pts: Point2[] = [
    [ix + 38, iz + 4],
    [ix + 29, iz - 2.5],
    [ix + 21, iz + 3.2],
    [ix + 13.5, iz - 1.5],
    [ix + 6.2, iz + 0.8],
  ];

  const woodDark = 0x784333; // Real dark reddish-brown boardwalk wood from vr.shouxi360!
  const railDark = 0x5c3226;
  const pierStone = 0xc9c5bc;

  const waterY = terrain.heightAt(ix + 24, iz) + 1.25;
  const deckY = Math.max(waterY, terrain.heightAt(ix + 38, iz + 4) + 0.35);

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    const mx = (a[0] + b[0]) * 0.5;
    const mz = (a[1] + b[1]) * 0.5;
    const rotY = -Math.atan2(dz, dx);
    const width = 2.6;

    // Walkable boardwalk deck + Rapier collider
    addOutlinedBox(g, mx, deckY, mz, len + 0.45, 0.24, width, woodDark, materials, physics, rotY);

    // Stone piers descending into Yexi Lake
    addOutlinedBox(g, a[0], deckY - 1.5, a[1], 0.8, 3.0, 1.8, pierStone, materials, undefined, rotY);

    // Low dark-brown wooden post-and-railings neatly inset from segment corners (zero corner rail clipping!)
    const nx = -dz / len;
    const nz = dx / len;
    const railLen = Math.max(1.0, len - 0.55);
    for (const side of [-1, 1]) {
      const rx = mx + nx * (width * 0.45) * side;
      const rz = mz + nz * (width * 0.45) * side;
      addOutlinedBox(g, rx, deckY + 0.52, rz, railLen, 0.09, 0.09, railDark, materials, undefined, rotY);
      for (const frac of [0.18, 0.5, 0.82]) {
        const px = a[0] + dx * frac + nx * (width * 0.45) * side;
        const pz = a[1] + dz * frac + nz * (width * 0.45) * side;
        addOutlinedBox(g, px, deckY + 0.3, pz, 0.09, 0.56, 0.09, railDark, materials, undefined, rotY);
      }
    }
  }

  return g;
}
