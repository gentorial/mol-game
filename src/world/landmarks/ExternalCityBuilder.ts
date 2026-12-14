import * as THREE from 'three';
import type { BuildingInstance, CampusMapData, OsmRoadsData, Point2, TeleportLocation } from '@/types/world';
import type { HighPolyModelMap } from '@/world/AssetLoader';
import type { TerrainSystem } from '@/world/TerrainSystem';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';
import { ToonMaterials } from '@/render/ToonMaterials';
import { ModelLoader } from '@/render/ModelLoader';
import { batchStaticGroup } from '@/render/StaticBatcher';
import { polyContains } from '@/world/CoordinateSystem';
import { createSolidPrismGeometry } from '@/world/PolygonGeometry';

export interface CampusInteractable {
  id: string;
  kind: 'cat' | 'shuttle' | 'coffee' | 'professor' | 'bus_stop';
  label: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  targetTeleportId?: string;
}

export interface BuiltExternalAndEntities {
  group: THREE.Group;
  teleports: TeleportLocation[];
  interactables: CampusInteractable[];
  update: (dt: number, elapsed: number) => void;
}

interface MovingVehicle {
  mesh: THREE.Object3D;
  path: Array<[number, number]>;
  yOffset: number;
  speed: number;
  t: number;
  useTerrainY: boolean;
}

/**
 * Real-GPS External City & Living Entities Builder:
 *  - Curved multi-segment Jinzhai Road Elevated Viaduct (金寨路高架桥 — exact OSM way/568043833!)
 *  - Curved Hezuohua South Road Elevated Viaduct (合作化南路高架桥 — exact OSM way/131892088!)
 *  - 540+ REAL OSM + Overture Maps surrounding Hefei urban skyline buildings (0 fake random boxes!)
 *  - Real Huangshan Road campus perimeter fences & live boulevard traffic
 *  - Campus Micro-Environment (USTC bus stops, signposts, bins, flowerbeds) & Living Entities
 */
export function buildExternalCityAndEntities(
  buildings: BuildingInstance[],
  cityBuildings: BuildingInstance[],
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
  campusMeta?: CampusMapData['meta'],
  osmRoads?: OsmRoadsData,
): BuiltExternalAndEntities {
  const root = new THREE.Group();
  root.name = 'external-city-and-entities';
  const teleports: TeleportLocation[] = [];
  const interactables: CampusInteractable[] = [];
  const vehicles: MovingVehicle[] = [];

  // 1. Curved Jinzhai Road Elevated Viaduct (exact real OSM curve between Mid & East Campus!)
  const jzPts = campusMeta?.jinzhai_viaduct?.points ?? [
    [208, 494],
    [236, 265],
    [265, 120],
    [296, 20],
    [336, -76],
    [377, -161],
    [454, -284],
    [630, -573],
  ];
  buildCurvedViaduct(
    root,
    'jinzhai-road-elevated-viaduct',
    jzPts,
    campusMeta?.jinzhai_viaduct?.widthM ?? 18.4,
    Math.max(17.5, campusMeta?.jinzhai_viaduct?.deckY ?? 17.5),
    buildings,
    terrain,
    materials,
    physics,
    models,
    vehicles,
    teleports,
    true,
  );

  // 1b. Curved Hezuohua South Road Elevated Viaduct along the West border of West Campus!
  const hzPts = campusMeta?.hezuohua_viaduct?.points ?? [
    [-1094, -550],
    [-1082, -120],
    [-1068, 240],
    [-1056, 510],
  ];
  if (hzPts.length >= 2) {
    buildCurvedViaduct(
      root,
      'hezuohua-road-elevated-viaduct',
      hzPts,
      campusMeta?.hezuohua_viaduct?.widthM ?? 15.6,
      Math.max(15.0, campusMeta?.hezuohua_viaduct?.deckY ?? 15.0),
      buildings,
      terrain,
      materials,
      physics,
      models,
      vehicles,
      teleports,
      false,
    );
  }

  // 2. Real OSM+Overture Hefei Surrounding Skyline + Huangshan Road Fences & Traffic
  buildRealCitySkylineAndFences(root, cityBuildings, terrain, materials, models, vehicles, campusMeta, osmRoads);

  // 3. Campus Micro-Environment
  buildCampusMicroEnvironment(root, buildings, terrain, models, interactables);

  // 4. Campus Living Entities (Shuttle Bus, Guards, Professors, Campus Cats)
  buildCampusEntities(root, buildings, terrain, models, vehicles, interactables, campusMeta, osmRoads);

  // Precompute segment lengths for moving vehicles
  const pathMeta = vehicles.map((v) => {
    const segLens: number[] = [];
    let total = 0;
    for (let i = 0; i < v.path.length - 1; i++) {
      const a = v.path[i];
      const b = v.path[i + 1];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      segLens.push(L);
      total += L;
    }
    return { segLens, total: Math.max(1, total) };
  });

  const shuttleInteractable = interactables.find((it) => it.id === 'shuttle_bus_ride');

  const update = (dt: number, _elapsed: number) => {
    for (let vi = 0; vi < vehicles.length; vi++) {
      const v = vehicles[vi];
      const meta = pathMeta[vi];
      if (meta.segLens.length === 0) continue;
      v.t = (v.t + (v.speed * dt) / meta.total) % 1;
      let dist = v.t * meta.total;
      let idx = 0;
      while (idx < meta.segLens.length - 1 && dist > meta.segLens[idx]) {
        dist -= meta.segLens[idx];
        idx++;
      }
      const a = v.path[idx];
      const b = v.path[idx + 1];
      const L = Math.max(0.01, meta.segLens[idx]);
      const frac = dist / L;
      const x = a[0] + (b[0] - a[0]) * frac;
      const z = a[1] + (b[1] - a[1]) * frac;
      const y = v.useTerrainY ? terrain.heightAt(x, z) + v.yOffset : v.yOffset;
      v.mesh.position.set(x, y, z);
      v.mesh.rotation.y = Math.atan2(b[0] - a[0], b[1] - a[1]);

      if (vi === vehicles.length - 1 && shuttleInteractable) {
        shuttleInteractable.x = x;
        shuttleInteractable.y = y + 1.2;
        shuttleInteractable.z = z;
      }
    }
  };

  return { group: root, teleports, interactables, update };
}

function makeHighwaySign(textTop: string, textBot: string, bg = '#1b7a4a'): THREE.Group {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 160;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 144);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 52px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(textTop, 256, 56);
  ctx.font = 'bold 34px "Microsoft YaHei", sans-serif';
  ctx.fillStyle = '#e8f5ff';
  ctx.fillText(textBot, 256, 114);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  // True back-to-back double-sided sign board (NEVER mirrored from EITHER approaching direction!)
  const grp = new THREE.Group();
  const faceMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide });
  const backing = new THREE.Mesh(
    new THREE.BoxGeometry(14.6, 4.5, 0.14),
    new THREE.MeshBasicMaterial({ color: 0x2c3440 }),
  );
  grp.add(backing);
  const front = new THREE.Mesh(new THREE.PlaneGeometry(14.5, 4.4), faceMat);
  front.position.z = 0.085;
  grp.add(front);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(14.5, 4.4), faceMat);
  back.position.z = -0.085;
  back.rotation.y = Math.PI;
  grp.add(back);
  return grp;
}

/**
 * Builds a true smooth curved multi-segment concrete box-girder expressway viaduct following real OSM coordinates!
 */
function buildCurvedViaduct(
  root: THREE.Group,
  groupName: string,
  rawPts: Point2[],
  deckW: number,
  deckY: number,
  buildings: BuildingInstance[],
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models: HighPolyModelMap | undefined,
  vehicles: MovingVehicle[],
  teleports: TeleportLocation[],
  isJinzhaiPrimary: boolean,
): void {
  if (rawPts.length < 2) return;
  const vg = new THREE.Group();
  vg.name = groupName;

  const curve = new THREE.CatmullRomCurve3(
    rawPts.map(([x, z]) => new THREE.Vector3(x, deckY, z)),
    false,
    'centripetal',
  );
  curve.arcLengthDivisions = 600;
  const totalLen = curve.getLength();
  if (totalLen < 40) return;

  const segStep = 14;
  const segCount = Math.max(8, Math.ceil(totalLen / segStep));
  const halfW = deckW * 0.5;

  // Build continuous curved ribbon meshes for girder, asphalt, median, jersey barriers & acoustic shields!
  const girderVerts: number[] = [];
  const asphaltVerts: number[] = [];
  const medianVerts: number[] = [];
  const barrierVerts: number[] = [];
  const acousticLoVerts: number[] = [];
  const acousticHiVerts: number[] = [];
  const dashVerts: number[] = [];

  const pushStripQuad = (
    arr: number[],
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
  ) => {
    arr.push(...a, ...b, ...c, ...a, ...c, ...d);
  };

  const frameAt = (u: number) => {
    const p = curve.getPointAt(u);
    const t = curve.getTangentAt(u);
    const len = Math.hypot(t.x, t.z) || 1;
    const ux = t.x / len;
    const uz = t.z / len;
    return { x: p.x, z: p.z, ux, uz, rx: -uz, rz: ux, rotY: -Math.atan2(uz, ux) };
  };

  const frames = [];
  for (let i = 0; i <= segCount; i++) frames.push(frameAt(i / segCount));

  for (let i = 0; i < segCount; i++) {
    const f0 = frames[i];
    const f1 = frames[i + 1];
    const pt = (f: typeof f0, offR: number, y: number): [number, number, number] => [
      f.x + f.rx * offR,
      y,
      f.z + f.rz * offR,
    ];

    // Asphalt top deck
    pushStripQuad(asphaltVerts, pt(f0, -halfW, deckY + 0.12), pt(f0, halfW, deckY + 0.12), pt(f1, halfW, deckY + 0.12), pt(f1, -halfW, deckY + 0.12));

    // Concrete box girder bottom + sloped sides
    const gHalf = halfW - 1.1;
    pushStripQuad(girderVerts, pt(f0, -gHalf, deckY - 1.45), pt(f1, -gHalf, deckY - 1.45), pt(f1, gHalf, deckY - 1.45), pt(f0, gHalf, deckY - 1.45));
    pushStripQuad(girderVerts, pt(f0, -halfW, deckY + 0.12), pt(f1, -halfW, deckY + 0.12), pt(f1, -gHalf, deckY - 1.45), pt(f0, -gHalf, deckY - 1.45));
    pushStripQuad(girderVerts, pt(f0, halfW, deckY + 0.12), pt(f0, gHalf, deckY - 1.45), pt(f1, gHalf, deckY - 1.45), pt(f1, halfW, deckY + 0.12));

    // Central median barrier
    pushStripQuad(medianVerts, pt(f0, -0.32, deckY + 0.95), pt(f0, 0.32, deckY + 0.95), pt(f1, 0.32, deckY + 0.95), pt(f1, -0.32, deckY + 0.95));
    pushStripQuad(medianVerts, pt(f0, -0.32, deckY + 0.12), pt(f0, -0.32, deckY + 0.95), pt(f1, -0.32, deckY + 0.95), pt(f1, -0.32, deckY + 0.12));
    pushStripQuad(medianVerts, pt(f0, 0.32, deckY + 0.12), pt(f1, 0.32, deckY + 0.12), pt(f1, 0.32, deckY + 0.95), pt(f0, 0.32, deckY + 0.95));

    // Side Jersey barriers + acoustic noise shields (Jinzhai signature!)
    for (const side of [-1, 1]) {
      const e = side * (halfW - 0.18);
      pushStripQuad(barrierVerts, pt(f0, e, deckY + 0.12), pt(f1, e, deckY + 0.12), pt(f1, e, deckY + 1.15), pt(f0, e, deckY + 1.15));
      if (isJinzhaiPrimary) {
        pushStripQuad(acousticLoVerts, pt(f0, e, deckY + 1.15), pt(f1, e, deckY + 1.15), pt(f1, e, deckY + 2.2), pt(f0, e, deckY + 2.2));
        pushStripQuad(acousticHiVerts, pt(f0, e, deckY + 2.2), pt(f1, e, deckY + 2.2), pt(f1, e, deckY + 3.65), pt(f0, e, deckY + 3.65));
      }
    }

    // White dashed lane lines (every other segment)
    if (i % 2 === 0) {
      for (const laneOff of [-halfW * 0.56, halfW * 0.56]) {
        pushStripQuad(
          dashVerts,
          pt(f0, laneOff - 0.14, deckY + 0.16),
          pt(f0, laneOff + 0.14, deckY + 0.16),
          pt(f1, laneOff + 0.14, deckY + 0.16),
          pt(f1, laneOff - 0.14, deckY + 0.16),
        );
      }
    }

    // Walkable/flyable deck physics segment (every 3rd segment merged into clean OBBs)
    if (i % 3 === 0) {
      const fEnd = frames[Math.min(segCount, i + 3)];
      const sx = (f0.x + fEnd.x) * 0.5;
      const sz = (f0.z + fEnd.z) * 0.5;
      const segL = Math.hypot(fEnd.x - f0.x, fEnd.z - f0.z);
      const segRot = -Math.atan2(fEnd.z - f0.z, fEnd.x - f0.x);
      physics.addBoxCollider(sx, deckY - 0.5, sz, segL * 0.52, 0.62, halfW, segRot);
    }
  }

  const addRibbon = (verts: number[], mat: THREE.Material, castShadow = false) => {
    if (verts.length < 9) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = castShadow;
    m.receiveShadow = true;
    vg.add(m);
  };

  addRibbon(girderVerts, materials.getToon(0xd4d7dc, { doubleSide: true }), true);
  addRibbon(asphaltVerts, materials.getToon(0x525a66, { doubleSide: true }), false);
  addRibbon(medianVerts, materials.getToon(0xe6e8eb, { doubleSide: true }), false);
  addRibbon(barrierVerts, materials.getToon(0xdfe2e6, { doubleSide: true }), false);
  addRibbon(acousticLoVerts, materials.getToon(0x8899a6, { doubleSide: true }), false);
  addRibbon(
    acousticHiVerts,
    materials.getToon(0x9bd2ea, { transparent: true, opacity: 0.42, doubleSide: true }),
    false,
  );
  addRibbon(dashVerts, materials.getToon(0xf7f8fa, { doubleSide: true }), false);

  // 2. Sculpted Blender Y/T-shaped Concrete Viaduct Piers every 44m (skipping underpass & buildings!)
  const pierTransforms: Array<{ pos: [number, number, number]; rotY: number; scale: [number, number, number] }> = [];
  const lampTransforms: Array<{ pos: [number, number, number]; rotY: number }> = [];
  const underpassMid = terrain.underpass
    ? [terrain.underpass.centerMid.x, terrain.underpass.centerMid.z]
    : null;

  for (let s = 32; s < totalLen - 32; s += 44) {
    const f = frameAt(s / totalLen);
    if (underpassMid && Math.hypot(f.x - underpassMid[0], f.z - underpassMid[1]) < 36) continue;
    if (terrain.isInUnderpassCut(f.x, f.z, 10)) continue;
    const hitsBuilding = buildings.some(
      (b) => f.x >= b.bbox.minx - 5.5 && f.x <= b.bbox.maxx + 5.5 && f.z >= b.bbox.minz - 5.5 && f.z <= b.bbox.maxz + 5.5,
    );
    if (hitsBuilding) continue;

    const gy = terrain.heightAt(f.x, f.z);
    const pierH = Math.max(6.5, deckY - 0.65 - (gy - 0.6));
    pierTransforms.push({
      pos: [f.x, gy - 0.6, f.z],
      rotY: f.rotY + Math.PI * 0.5,
      scale: [deckW / 16.2, pierH / 9.2, 1.12],
    });
    physics.addBoxCollider(f.x, gy + pierH * 0.45, f.z, 1.35, pierH * 0.45, 1.15, f.rotY);
    // Keep street lamp poles cleanly clear of highway gantry sign spans!
    const fracNow = s / totalLen;
    const nearGantry =
      isJinzhaiPrimary && [0.22, 0.55, 0.84].some((gf) => Math.abs(fracNow - gf) * totalLen < 22);
    if (!nearGantry) {
      lampTransforms.push({ pos: [f.x, deckY + 0.85, f.z], rotY: f.rotY + Math.PI * 0.5 });
    }
  }

  const pierModel = models?.get('viaduct_pier');
  if (pierModel && pierTransforms.length > 0) {
    vg.add(ModelLoader.createInstancedFromGroup(pierModel, pierTransforms));
  }
  const lampModel = models?.get('street_lamp_ustc');
  if (lampModel && lampTransforms.length > 0) {
    vg.add(ModelLoader.createInstancedFromGroup(lampModel, lampTransforms));
  }

  // 3. Expressway Gantries & Skywalk Overlook (Jinzhai Viaduct signature!)
  if (isJinzhaiPrimary) {
    const gantrySpecs = [
      { frac: 0.22, top: '太湖路 / 南二环 出口', bot: '← 东区太湖路门   金寨路高架南向 ↓', bg: '#187544' },
      { frac: 0.55, top: '中国科学技术大学', bot: '← 中校区      金寨路高架      东校区 →', bg: '#1e5ba8' },
      { frac: 0.84, top: '黄山路 / 南一环 出口', bot: '↑ 金寨路高架北向   黄山路出口 500m →', bg: '#187544' },
    ];
    for (const gs of gantrySpecs) {
      const f = frameAt(gs.frac);
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 7.6, 8), materials.getToon(0xb8c0c8));
        post.position.set(f.x + f.rx * side * (halfW - 0.4), deckY + 3.8, f.z + f.rz * side * (halfW - 0.4));
        vg.add(post);
      }
      const crossBar = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.55, deckW), materials.getToon(0xb8c0c8));
      crossBar.position.set(f.x, deckY + 7.2, f.z);
      crossBar.rotation.y = f.rotY;
      vg.add(crossBar);

      const sign = makeHighwaySign(gs.top, gs.bot, gs.bg);
      sign.position.set(f.x, deckY + 6.9, f.z);
      sign.rotation.y = f.rotY + Math.PI * 0.5;
      vg.add(sign);
    }

    // Grounded viewing skywalk overlook attached cleanly next to Jinzhai Viaduct (overlooking East & Mid Campus!)
    const vf = frameAt(0.54);
    const vx = vf.x - vf.rx * (halfW + 2.4);
    const vz = vf.z - vf.rz * (halfW + 2.4);
    const overlookY = deckY + 2.3;
    const vGroundY = terrain.heightAt(vx, vz);
    const deckPad = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.42, 4.8), materials.getToon(0xdce2e8));
    deckPad.position.set(vx, overlookY - 0.21, vz);
    deckPad.rotation.y = vf.rotY;
    materials.addOutline(deckPad, 26);
    vg.add(deckPad);
    physics.addBoxCollider(vx, overlookY - 0.21, vz, 5.25, 0.21, 2.4, vf.rotY);

    const pierColH = Math.max(4.0, overlookY - 0.35 - (vGroundY - 1.5));
    for (const sOff of [-3.8, 3.8]) {
      const cx = vx + vf.ux * sOff;
      const cz = vz + vf.uz * sOff;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, pierColH, 10), materials.getToon(0xc8cdd4));
      col.position.set(cx, vGroundY - 1.5 + pierColH * 0.5, cz);
      col.castShadow = true;
      materials.addOutline(col, 28);
      vg.add(col);
      physics.addBoxCollider(cx, vGroundY + pierColH * 0.45, cz, 0.5, pierColH * 0.45, 0.5);
    }
    const railMat = materials.getToon(0x4c5868);
    const outerRail = new THREE.Mesh(new THREE.BoxGeometry(10.5, 1.08, 0.12), railMat);
    outerRail.position.set(vx - vf.rx * 2.32, overlookY + 0.54, vz - vf.rz * 2.32);
    outerRail.rotation.y = vf.rotY;
    vg.add(outerRail);

    const lookX = vf.ux * 0.85 + vf.rx * 0.52;
    const lookZ = vf.uz * 0.85 + vf.rz * 0.52;
    teleports.push({
      id: 'jinzhai_viaduct_tp',
      label: '金寨路高架桥观景天桥（东区↔中区实景高架）',
      campus: 'mid',
      x: vx,
      y: overlookY + 0.15,
      z: vz,
      yaw: Math.atan2(-lookX, -lookZ),
      note: '实景 OSM 曲线双向六车道高架 + Y型桥墩 + 亚克力隔音屏 + 龙门架路牌 + 动态车流',
    });
  }

  // 4. Live anime cars smoothly cruising along the real curved viaduct!
  const carModel = models?.get('traffic_car');
  if (carModel) {
    const carCount = isJinzhaiPrimary ? 14 : 6;
    const carColors = [0xf4f5f7, 0x3b78c2, 0xd85c48, 0x4aa67a, 0xe8b44c, 0x5c6675];
    for (let i = 0; i < carCount; i++) {
      const fwd = i % 2 === 0;
      const laneOff = fwd ? 2.8 + (i % 3) * 1.45 : -2.8 - (i % 3) * 1.45;
      const lanePts: Array<[number, number]> = frames.map((f) => [f.x + f.rx * laneOff, f.z + f.rz * laneOff]);
      if (!fwd) lanePts.reverse();
      const car = carModel.clone(true);
      car.userData.noBatch = true;
      const paintHex = carColors[i % carColors.length];
      car.traverse((ch) => {
        if (ch instanceof THREE.Mesh && (ch.name.includes('Chassis') || ch.name.includes('Cabin'))) {
          ch.material = materials.getToon(paintHex);
        }
      });
      vg.add(car);
      vehicles.push({
        mesh: car,
        path: lanePts,
        yOffset: deckY + 0.16,
        speed: 18 + (i % 4) * 3.5,
        t: i / carCount,
        useTerrainY: false,
      });
    }
  }

  batchStaticGroup(vg);
  root.add(vg);
}

function buildRealCitySkylineAndFences(
  root: THREE.Group,
  cityBuildings: BuildingInstance[],
  terrain: TerrainSystem,
  materials: ToonMaterials,
  models: HighPolyModelMap | undefined,
  vehicles: MovingVehicle[],
  campusMeta?: CampusMapData['meta'],
  osmRoads?: OsmRoadsData,
): void {
  const g = new THREE.Group();
  g.name = 'hefei-skyline-and-campus-fences';

  // 1. REAL OSM + Overture Maps Hefei Urban Skyline (540+ real surveyed buildings around USTC!)
  const cityPalette = [0xdde4ec, 0xe9e1d3, 0xdccbc2, 0xd2dde8, 0xe7e4dd];
  const roofMat = materials.getToon(0x738090);
  const wallMats = cityPalette.map((hex) => materials.getTexturedToon('whiteStucco', 0.12, 0.12, hex));

  for (let i = 0; i < cityBuildings.length; i++) {
    const b = cityBuildings[i];
    if (b.polygon.length < 3) continue;
    const baseY = terrain.heightAt(b.center.x, b.center.z);
    const h = Math.max(7.0, Math.min(72.0, b.height));
    const bodyGeo = createSolidPrismGeometry(b.polygon, baseY - 2.5, baseY + h, { uvScale: 1.0 });
    const body = new THREE.Mesh(bodyGeo, wallMats[i % wallMats.length]);
    body.receiveShadow = true;
    g.add(body);

    const capGeo = createSolidPrismGeometry(b.polygon, baseY + h, baseY + h + 0.45, { uvScale: 1.0 });
    const cap = new THREE.Mesh(capGeo, roofMat);
    g.add(cap);
  }

  // 2. USTC Campus Perimeter Stone-Pier & Wrought-Iron Fence along real Huangshan Road!
  const hsCorridor = osmRoads?.meta?.majorCorridors?.find((c) => c.id === 'road_huangshan');
  const gatePositions = (campusMeta?.gates ?? []).map((gt) => gt.pos);
  if (hsCorridor && hsCorridor.points.length >= 2) {
    const hsPts = hsCorridor.points.slice();
    if (hsPts[0][0] > hsPts[hsPts.length - 1][0]) hsPts.reverse();
    const pierSpots: Array<[number, number, number]> = [];
    const railSpots: Array<[number, number, number, number, number]> = [];

    for (let s = 0; s < hsPts.length - 1; s++) {
      const a = hsPts[s];
      const b = hsPts[s + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const L = Math.hypot(dx, dz);
      if (L < 8) continue;
      const ux = dx / L;
      const uz = dz / L;
      const rotY = -Math.atan2(dz, dx);
      // Offset +16m south of Huangshan Rd centerline onto campus north boundary
      const steps = Math.floor(L / 12);
      for (let k = 0; k < steps; k++) {
        const px = a[0] + ux * (k * 12);
        const pz = a[1] + uz * (k * 12) + 16.5;
        if (px < -1025 || px > 960) continue;
        // Skip Feixi Rd & Jinzhai Rd intersections and all North Gates
        if (px > -282 && px < -228) continue;
        if (px > 540 && px < 645) continue;
        if (gatePositions.some((gp) => Math.hypot(px - gp[0], pz - gp[1]) < 26)) continue;
        const gy = terrain.heightAt(px, pz);
        pierSpots.push([px, gy, pz]);
        const nx = px + ux * 12;
        const nz = pz + uz * 12;
        if (k + 1 < steps && !gatePositions.some((gp) => Math.hypot(nx - gp[0], nz - gp[1]) < 26)) {
          const gy2 = terrain.heightAt(nx, nz);
          railSpots.push([(px + nx) * 0.5, (gy + gy2) * 0.5, (pz + nz) * 0.5, rotY, Math.atan2(gy2 - gy, 12)]);
        }
      }
    }
    if (pierSpots.length > 0) {
      const pierInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 3.4, 0.55), materials.getToon(0xe2dcd0), pierSpots.length);
      const railInst = new THREE.InstancedMesh(new THREE.BoxGeometry(11.6, 1.85, 0.1), materials.getToon(0x3a4350), railSpots.length);
      const dummy = new THREE.Object3D();
      pierSpots.forEach(([x, y, z], i) => {
        dummy.position.set(x, y + 0.55, z);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        pierInst.setMatrixAt(i, dummy.matrix);
      });
      railSpots.forEach(([x, y, z, rotY, slopeZ], i) => {
        dummy.position.set(x, y + 1.05, z);
        dummy.rotation.set(0, rotY, slopeZ);
        dummy.updateMatrix();
        railInst.setMatrixAt(i, dummy.matrix);
      });
      pierInst.instanceMatrix.needsUpdate = true;
      railInst.instanceMatrix.needsUpdate = true;
      g.add(pierInst, railInst);
    }

    // 3. Huangshan Road East-West City Traffic following real OSM Huangshan Rd polyline!
    const carModel = models?.get('traffic_car');
    if (carModel) {
      const colors = [0xeaeef2, 0x4b89c8, 0xd4624c, 0x52a67a, 0xe8b44c];
      for (let i = 0; i < 10; i++) {
        const eastBound = i % 2 === 0;
        const laneOffZ = eastBound ? 4.5 : -4.5;
        const lanePath: Array<[number, number]> = hsPts.map(([x, z]) => [x, z + laneOffZ]);
        if (!eastBound) lanePath.reverse();
        const car = carModel.clone(true);
        car.userData.noBatch = true;
        const col = colors[i % colors.length];
        car.traverse((ch) => {
          if (ch instanceof THREE.Mesh && (ch.name.includes('Chassis') || ch.name.includes('Cabin'))) {
            ch.material = materials.getToon(col);
          }
        });
        g.add(car);
        vehicles.push({
          mesh: car,
          path: lanePath,
          yOffset: 0.14,
          speed: 14 + (i % 3) * 3,
          t: i / 10,
          useTerrainY: true,
        });
      }
    }
  }

  batchStaticGroup(g);
  root.add(g);
}

function isClearPropSpot(x: number, z: number, buildings: BuildingInstance[], terrain: TerrainSystem, pad = 2.6): boolean {
  if (terrain.isInUnderpassCut(x, z, 6.0)) return false;
  for (const b of buildings) {
    if (x >= b.bbox.minx - pad && x <= b.bbox.maxx + pad && z >= b.bbox.minz - pad && z <= b.bbox.maxz + pad) {
      if (polyContains(b.polygon, x, z)) return false;
      if (pad > 0 && x >= b.bbox.minx - 1.2 && x <= b.bbox.maxx + 1.2 && z >= b.bbox.minz - 1.2 && z <= b.bbox.maxz + 1.2 && b.hasInterior) {
        return false;
      }
    }
  }
  return true;
}

function buildCampusMicroEnvironment(
  root: THREE.Group,
  buildings: BuildingInstance[],
  terrain: TerrainSystem,
  models: HighPolyModelMap | undefined,
  interactables: CampusInteractable[],
): void {
  if (!models || models.size === 0) return;
  const g = new THREE.Group();
  g.name = 'campus-micro-props';

  const findB = (id: string) => buildings.find((b) => b.id === id);
  const t3a = findB('teach3a');
  const wLib = findB('west_library');
  const gym = findB('gym');
  const eLib = findB('east_library');
  const t2 = findB('teach2');
  const t5 = findB('teach5');

  const busStopModel = models.get('bus_stop_ustc');
  const stopDefs: Array<{ id: string; label: string; x: number; z: number; rotY: number; dest: string }> = [
    {
      id: 'stop_west_jici',
      label: '济慈路×英才路校车站（乘校车去中区）',
      x: t3a ? t3a.center.x - 14 : -705,
      z: t3a ? t3a.bbox.minz - 16 : -215,
      rotY: 0,
      dest: 'mid_sports_complex',
    },
    {
      id: 'stop_mid_sports',
      label: '中区体育中心校车站（乘校车去东区）',
      x: gym ? gym.bbox.minx - 18 : 42,
      z: gym ? gym.bbox.minz - 12 : -178,
      rotY: Math.PI,
      dest: 'east_library_tp',
    },
    {
      id: 'stop_east_lib',
      label: '东区图书馆校车站（乘校车回西区三教）',
      x: eLib ? eLib.center.x + 22 : 655,
      z: eLib ? eLib.bbox.maxz + 16 : 36,
      rotY: Math.PI,
      dest: 'teach3_south',
    },
  ].filter((s) => isClearPropSpot(s.x, s.z, buildings, terrain, 2.0));

  if (busStopModel && stopDefs.length > 0) {
    g.add(
      ModelLoader.createInstancedFromGroup(
        busStopModel,
        stopDefs.map((s) => ({
          pos: [s.x, terrain.heightAt(s.x, s.z), s.z] as [number, number, number],
          rotY: s.rotY,
          scale: 1.08,
        })),
      ),
    );
  }
  for (const s of stopDefs) {
    interactables.push({
      id: s.id,
      kind: 'bus_stop',
      label: s.label,
      x: s.x,
      y: terrain.heightAt(s.x, s.z) + 1.2,
      z: s.z,
      radius: 4.5,
      targetTeleportId: s.dest,
    });
  }

  const plazaAnchors: Array<[number, number]> = [];
  for (const b of [wLib, gym, eLib, t2, t5]) {
    if (!b) continue;
    for (const cand of [
      [b.center.x - 14, b.bbox.maxz + 12] as [number, number],
      [b.center.x + 14, b.bbox.maxz + 12] as [number, number],
    ]) {
      if (isClearPropSpot(cand[0], cand[1], buildings, terrain, 3.0)) plazaAnchors.push(cand);
    }
  }

  const signModel = models.get('signpost_ustc');
  if (signModel && plazaAnchors.length > 0) {
    g.add(
      ModelLoader.createInstancedFromGroup(
        signModel,
        plazaAnchors.map(([x, z], i) => ({ pos: [x, terrain.heightAt(x, z), z] as [number, number, number], rotY: i * 0.9, scale: 1.05 })),
      ),
    );
  }

  const binModel = models.get('trash_bin_recycle');
  const binSpots = plazaAnchors.map(([x, z]) => [x + 2.8, z + 1.4] as [number, number]).filter(([x, z]) => isClearPropSpot(x, z, buildings, terrain, 2.0));
  if (binModel && binSpots.length > 0) {
    g.add(
      ModelLoader.createInstancedFromGroup(
        binModel,
        binSpots.map(([x, z], i) => ({ pos: [x, terrain.heightAt(x, z), z] as [number, number, number], rotY: i * 0.7, scale: 1.05 })),
      ),
    );
  }

  const flowerModel = models.get('flowerbed_anime');
  const flowerSpots = plazaAnchors.filter((_, i) => i % 2 === 0).map(([x, z]) => [x - 5.5, z + 4.5] as [number, number]).filter(([x, z]) => isClearPropSpot(x, z, buildings, terrain, 3.2));
  if (flowerModel && flowerSpots.length > 0) {
    g.add(
      ModelLoader.createInstancedFromGroup(
        flowerModel,
        flowerSpots.map(([x, z], i) => ({ pos: [x, terrain.heightAt(x, z), z] as [number, number, number], rotY: i * 1.1, scale: 1.15 })),
      ),
    );
  }

  root.add(g);
}

function buildCampusEntities(
  root: THREE.Group,
  buildings: BuildingInstance[],
  terrain: TerrainSystem,
  models: HighPolyModelMap | undefined,
  vehicles: MovingVehicle[],
  interactables: CampusInteractable[],
  campusMeta?: CampusMapData['meta'],
  osmRoads?: OsmRoadsData,
): void {
  if (!models || models.size === 0) return;
  const g = new THREE.Group();
  g.name = 'campus-living-entities';

  const findB = (id: string) => buildings.find((b) => b.id === id);

  // 1. Animated USTC Campus Shuttle Bus cruising cleanly along real OSM Huangshan Rd boulevard!
  const busModel = models.get('campus_shuttle_bus');
  const hsCorridor = osmRoads?.meta?.majorCorridors?.find((c) => c.id === 'road_huangshan');
  if (busModel) {
    const bus = busModel.clone(true);
    g.add(bus);
    const hsFwd = (hsCorridor?.points ?? [[-950, -490], [920, -540]]).slice();
    if (hsFwd[0][0] > hsFwd[hsFwd.length - 1][0]) hsFwd.reverse();
    const shuttlePath: Array<[number, number]> = [
      ...hsFwd.map(([x, z]) => [x, z + 3.8] as [number, number]),
      ...hsFwd.slice().reverse().map(([x, z]) => [x, z - 3.8] as [number, number]),
      [hsFwd[0][0], hsFwd[0][1] + 3.8],
    ];
    vehicles.push({
      mesh: bus,
      path: shuttlePath,
      yOffset: 0.08,
      speed: 11.5,
      t: 0.15,
      useTerrainY: true,
    });
    interactables.push({
      id: 'shuttle_bus_ride',
      kind: 'shuttle',
      label: '搭乘科大校园班车（直达东区/中区）',
      x: shuttlePath[0][0],
      y: terrain.heightAt(shuttlePath[0][0], shuttlePath[0][1]) + 1.2,
      z: shuttlePath[0][1],
      radius: 6.5,
      targetTeleportId: 'east_library_tp',
    });
  }

  // 2. Campus Security Guards
  const guardModel = models.get('security_guard_npc');
  if (guardModel) {
    const guardSpots: Array<[number, number, number]> = [];
    for (const id of ['skl_synchrotron', 'east_material_science_a']) {
      const b = findB(id);
      if (b && isClearPropSpot(b.center.x + 8, b.bbox.maxz + 10, buildings, terrain, 2.0)) {
        guardSpots.push([b.center.x + 8, b.bbox.maxz + 10, 0]);
      }
    }
    if (guardSpots.length > 0) {
      g.add(
        ModelLoader.createInstancedFromGroup(
          guardModel,
          guardSpots.map(([x, z, rotY]) => ({ pos: [x, terrain.heightAt(x, z), z] as [number, number, number], rotY, scale: 1.05 })),
        ),
      );
    }
  }

  // 3. Lecturing Professors
  const profModel = models.get('professor_npc');
  if (profModel) {
    const profSpots: Array<[number, number, number]> = [];
    for (const id of ['teach1', 'teach2', 'teach5']) {
      const b = findB(id);
      if (b && isClearPropSpot(b.center.x - 5, b.bbox.maxz + 10, buildings, terrain, 2.2)) {
        profSpots.push([b.center.x - 5, b.bbox.maxz + 10, 0]);
      }
    }
    if (profSpots.length > 0) {
      g.add(
        ModelLoader.createInstancedFromGroup(
          profModel,
          profSpots.map(([x, z, rotY]) => ({ pos: [x, terrain.heightAt(x, z), z] as [number, number, number], rotY, scale: 1.05 })),
        ),
      );
    }
  }

  // 4. Interactive Adorable USTC Campus Cats (real GPS coordinates!)
  const catModel = models.get('campus_cat');
  const catDefs: Array<{ id: string; name: string; x: number; z: number; rotY: number }> = [];
  const wLib = findB('west_library');
  if (wLib && isClearPropSpot(wLib.center.x + 10, wLib.bbox.maxz + 12, buildings, terrain, 1.5)) {
    catDefs.push({ id: 'cat_west_lib', name: '西图学霸橘猫（摸猫回精神力）', x: wLib.center.x + 10, z: wLib.bbox.maxz + 12, rotY: -0.4 });
  }
  const dorm6 = findB('mid_dorm6');
  if (dorm6 && isClearPropSpot(dorm6.center.x + 6, dorm6.bbox.maxz + 5.5, buildings, terrain, 1.5)) {
    catDefs.push({ id: 'cat_dorm6', name: '中区六号楼宿管猫（摸猫回精神力）', x: dorm6.center.x + 6, z: dorm6.bbox.maxz + 5.5, rotY: 0.2 });
  }
  const [yexiIx, yexiIz] = campusMeta?.yexi_island_center ?? [-665.4, -279.8];
  catDefs.push({ id: 'cat_yexi', name: '也西湖一心亭湖猫（摸猫回精神力）', x: yexiIx + 5.2, z: yexiIz + 2.4, rotY: 1.1 });

  if (catModel && catDefs.length > 0) {
    g.add(
      ModelLoader.createInstancedFromGroup(
        catModel,
        catDefs.map((c) => ({ pos: [c.x, terrain.heightAt(c.x, c.z), c.z] as [number, number, number], rotY: c.rotY, scale: 1.25 })),
      ),
    );
  }
  for (const c of catDefs) {
    interactables.push({
      id: c.id,
      kind: 'cat',
      label: `抚摸 ${c.name}`,
      x: c.x,
      y: terrain.heightAt(c.x, c.z) + 0.5,
      z: c.z,
      radius: 3.4,
    });
  }

  root.add(g);
}
