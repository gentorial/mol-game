import * as THREE from 'three';
import type { BuildingInstance, TeleportLocation } from '@/types/world';
import type { HighPolyModelMap } from '@/world/AssetLoader';
import type { TerrainSystem } from '@/world/TerrainSystem';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';
import { ToonMaterials } from '@/render/ToonMaterials';
import { ModelLoader } from '@/render/ModelLoader';
import { batchStaticGroup } from '@/render/StaticBatcher';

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
 * Stage 2 & Stage 3 Master Builder:
 *  - Jinzhai Road Elevated Expressway Viaduct (金寨路高架桥: Y-piers, 6-lane box girder,
 *    acoustic noise barriers, green/blue Chinese highway gantries, live cruising traffic!)
 *  - USTC Perimeter Stone-Pier & Wrought-Iron Campus Fences along Huangshan / Feixi / Taihu Roads
 *  - Stylized Hefei Urban Skyline Ring outside campus boundaries (batched InstancedMesh!)
 *  - Campus Micro-Environment: USTC Bus Stops (济慈路×英才路 etc.), Directional Signposts,
 *    Dual Recycling Bins, Sculpted Anime Flowerbeds
 *  - Living Entities: Animated USTC Campus Shuttle Bus, Lecturing Professors, Security Guards,
 *    and Interactive USTC Campus Cats!
 */
export function buildExternalCityAndEntities(
  buildings: BuildingInstance[],
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
): BuiltExternalAndEntities {
  const root = new THREE.Group();
  root.name = 'external-city-and-entities';
  const teleports: TeleportLocation[] = [];
  const interactables: CampusInteractable[] = [];
  const vehicles: MovingVehicle[] = [];

  // 1. 金寨路高架桥 (Jinzhai Road Elevated Viaduct — East↔Mid corridor!)
  buildJinzhaiViaduct(root, buildings, terrain, materials, physics, models, vehicles, teleports);

  // 2. 黄山路车流与校外合肥城市天际线 (Huangshan Rd Traffic + Surrounding Hefei Anime Skyline)
  buildSurroundingSkylineAndFences(root, terrain, materials, models, vehicles);

  // 3. 校内微环境 (济慈路×英才路等公交站、路标指示牌、垃圾桶、立体花坛)
  buildCampusMicroEnvironment(root, buildings, terrain, models, interactables);

  // 4. 校园活体实体 (移动科大校车、教室授课教授、校门/重点楼保安、可互动校猫!)
  buildCampusEntities(root, buildings, terrain, models, vehicles, interactables);

  // Precompute segment lengths for moving vehicles
  const pathMeta = vehicles.map((v) => {
    const segLens: number[] = [];
    let total = 0;
    for (let i = 0; i < v.path.length; i++) {
      const a = v.path[i];
      const b = v.path[(i + 1) % v.path.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      segLens.push(L);
      total += L;
    }
    return { segLens, total: Math.max(1, total) };
  });

  let shuttleInteractable = interactables.find((it) => it.id === 'shuttle_bus_ride');

  const update = (dt: number, _elapsed: number) => {
    for (let vi = 0; vi < vehicles.length; vi++) {
      const v = vehicles[vi];
      const meta = pathMeta[vi];
      v.t = (v.t + (v.speed * dt) / meta.total) % 1;
      let dist = v.t * meta.total;
      let idx = 0;
      while (idx < meta.segLens.length - 1 && dist > meta.segLens[idx]) {
        dist -= meta.segLens[idx];
        idx++;
      }
      const a = v.path[idx];
      const b = v.path[(idx + 1) % v.path.length];
      const L = Math.max(0.01, meta.segLens[idx]);
      const frac = dist / L;
      const x = a[0] + (b[0] - a[0]) * frac;
      const z = a[1] + (b[1] - a[1]) * frac;
      const y = v.useTerrainY ? terrain.heightAt(x, z) + v.yOffset : v.yOffset;
      v.mesh.position.set(x, y, z);
      // Blender vehicle front is -Y -> +Z in Three.js, so heading (dx, dz) uses atan2(dx, dz)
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

function makeHighwaySign(textTop: string, textBot: string, bg = '#1b7a4a'): THREE.Mesh {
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
  return new THREE.Mesh(
    new THREE.PlaneGeometry(14.5, 4.4),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
  );
}

function buildJinzhaiViaduct(
  root: THREE.Group,
  buildings: BuildingInstance[],
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models: HighPolyModelMap | undefined,
  vehicles: MovingVehicle[],
  teleports: TeleportLocation[],
): void {
  const vg = new THREE.Group();
  vg.name = 'jinzhai-road-elevated-viaduct';

  // Exact registered Jinzhai Road centerline from campus_map.json road_4, nudged 5.2m west so ZERO East roadside buildings clip the deck!
  const rawSouth: [number, number] = [292, 682];
  const rawNorth: [number, number] = [693, -590];
  const dx = rawNorth[0] - rawSouth[0];
  const dz = rawNorth[1] - rawSouth[1];
  const totalLen = Math.hypot(dx, dz); // ~1334m
  const ux = dx / totalLen;
  const uz = dz / totalLen;
  // Perpendicular right vector (East-southeast)
  const rx = -uz;
  const rz = ux;
  const rotY = -Math.atan2(dz, dx);

  const westNudge = -5.2;
  const southPt: [number, number] = [rawSouth[0] + rx * westNudge, rawSouth[1] + rz * westNudge];
  const northPt: [number, number] = [rawNorth[0] + rx * westNudge, rawNorth[1] + rz * westNudge];

  const deckY = 10.6;
  const deckW = 18.4;
  const midX = (southPt[0] + northPt[0]) * 0.5;
  const midZ = (southPt[1] + northPt[1]) * 0.5;

  // 1. Continuous 6-lane concrete box-girder viaduct deck + dark asphalt surface
  const girder = new THREE.Mesh(
    new THREE.BoxGeometry(totalLen, 1.55, deckW - 1.8),
    materials.getToon(0xd4d7dc),
  );
  girder.position.set(midX, deckY - 0.9, midZ);
  girder.rotation.y = rotY;
  girder.castShadow = true;
  girder.receiveShadow = true;
  materials.addOutline(girder, 28, materials.inkSoftColor);
  vg.add(girder);

  const asphalt = new THREE.Mesh(
    new THREE.BoxGeometry(totalLen, 0.24, deckW),
    materials.getTexturedToon('asphaltRoad', 90, 3, 0x737982),
  );
  asphalt.position.set(midX, deckY, midZ);
  asphalt.rotation.y = rotY;
  asphalt.receiveShadow = true;
  vg.add(asphalt);
  // Walkable/flyable deck collider
  physics.addBoxCollider(midX, deckY - 0.5, midZ, totalLen * 0.5, 0.65, deckW * 0.5, rotY);

  // Sloped Jersey side barriers + central median divider + acoustic noise barriers (opaque lower + frosted acrylic upper!)
  const median = new THREE.Mesh(new THREE.BoxGeometry(totalLen, 0.9, 0.65), materials.getToon(0xe6e8eb));
  median.position.set(midX, deckY + 0.52, midZ);
  median.rotation.y = rotY;
  vg.add(median);

  for (const side of [-1, 1]) {
    const ox = midX + rx * side * (deckW * 0.5 - 0.25);
    const oz = midZ + rz * side * (deckW * 0.5 - 0.25);
    const jersey = new THREE.Mesh(new THREE.BoxGeometry(totalLen, 1.15, 0.52), materials.getToon(0xdfe2e6));
    jersey.position.set(ox, deckY + 0.62, oz);
    jersey.rotation.y = rotY;
    vg.add(jersey);

    // Lower opaque corrugated metallic acoustic panel
    const acousticLo = new THREE.Mesh(new THREE.BoxGeometry(totalLen, 1.1, 0.14), materials.getToon(0x8899a6));
    acousticLo.position.set(ox, deckY + 1.65, oz);
    acousticLo.rotation.y = rotY;
    vg.add(acousticLo);

    // Upper translucent frosted acrylic acoustic shield (real Jinzhai Viaduct signature!)
    const acousticHi = new THREE.Mesh(
      new THREE.BoxGeometry(totalLen, 1.55, 0.1),
      materials.getToon(0x9bd2ea, { transparent: true, opacity: 0.42, doubleSide: true }),
    );
    acousticHi.position.set(ox, deckY + 2.95, oz);
    acousticHi.rotation.y = rotY;
    vg.add(acousticHi);
  }

  // White dashed lane markings along viaduct deck
  const dashCount = 65;
  const dashInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(7.5, 0.04, 0.24),
    materials.getToon(0xf7f8fa),
    dashCount * 2,
  );
  const dummy = new THREE.Object3D();
  let di = 0;
  for (let i = 0; i < dashCount; i++) {
    const s = 24 + (i * (totalLen - 48)) / dashCount;
    for (const laneOff of [-5.8, 5.8]) {
      dummy.position.set(southPt[0] + ux * s + rx * laneOff, deckY + 0.14, southPt[1] + uz * s + rz * laneOff);
      dummy.rotation.set(0, rotY, 0);
      dummy.updateMatrix();
      dashInst.setMatrixAt(di++, dummy.matrix);
    }
  }
  dashInst.instanceMatrix.needsUpdate = true;
  vg.add(dashInst);

  // Terrain-conforming ground-level Jinzhai Road asphalt avenue directly beneath the viaduct (NEVER buried under green grass!)
  const roadGeo = new THREE.PlaneGeometry(totalLen, deckW + 14.0, 72, 4);
  roadGeo.rotateX(-Math.PI / 2);
  const rPos = roadGeo.attributes.position;
  const cosR = Math.cos(rotY);
  const sinR = Math.sin(rotY);
  for (let i = 0; i < rPos.count; i++) {
    const lx = rPos.getX(i);
    const lz = rPos.getZ(i);
    const wx = midX + lx * cosR + lz * sinR;
    const wz = midZ - lx * sinR + lz * cosR;
    rPos.setY(i, terrain.heightAt(wx, wz) + 0.13);
  }
  roadGeo.computeVertexNormals();
  const surfaceRoad = new THREE.Mesh(
    roadGeo,
    materials.getTexturedToon('asphaltRoad', 90, 4, 0x6a717c, { doubleSide: true }),
  );
  surfaceRoad.position.set(midX, 0, midZ);
  surfaceRoad.rotation.y = rotY;
  surfaceRoad.receiveShadow = true;
  vg.add(surfaceRoad);

  // 2. Sculpted Blender Y/T-shaped Concrete Viaduct Piers every 42m (skipping underpass & any building footprints!)
  const pierTransforms: Array<{ pos: [number, number, number]; rotY: number; scale: [number, number, number] }> = [];
  const lampTransforms: Array<{ pos: [number, number, number]; rotY: number }> = [];
  const underpassCenter = terrain.underpass
    ? [
        (terrain.underpass.westPortal.x + terrain.underpass.eastPortal.x) * 0.5,
        (terrain.underpass.westPortal.z + terrain.underpass.eastPortal.z) * 0.5,
      ]
    : null;

  for (let s = 30; s < totalLen - 30; s += 42) {
    const px = southPt[0] + ux * s;
    const pz = southPt[1] + uz * s;
    // Keep clear of Mid↔East Jinzhai Underpass cut
    if (underpassCenter && Math.hypot(px - underpassCenter[0], pz - underpassCenter[1]) < 32) continue;
    // Keep strictly clear of ALL nearby campus buildings (prevents Y-pier clipping!)
    const hitsBuilding = buildings.some(
      (b) =>
        px >= b.bbox.minx - 6.0 &&
        px <= b.bbox.maxx + 6.0 &&
        pz >= b.bbox.minz - 6.0 &&
        pz <= b.bbox.maxz + 6.0,
    );
    if (hitsBuilding) continue;

    const gy = terrain.heightAt(px, pz);
    // Extend Y-pier cleanly UP INTO box-girder soffit (deckY - 0.65) so zero gap ever appears under deck!
    const pierH = Math.max(6.5, deckY - 0.65 - (gy - 0.6));
    pierTransforms.push({
      pos: [px, gy - 0.6, pz],
      rotY: rotY + Math.PI * 0.5,
      scale: [1.14, pierH / 9.2, 1.12],
    });
    physics.addBoxCollider(px, gy + pierH * 0.45, pz, 1.4, pierH * 0.45, 1.2, rotY);

    // Overhead highway light pole along median
    lampTransforms.push({ pos: [px, deckY + 0.8, pz], rotY: rotY + Math.PI * 0.5 });
  }

  const pierModel = models?.get('viaduct_pier');
  if (pierModel && pierTransforms.length > 0) {
    vg.add(ModelLoader.createInstancedFromGroup(pierModel, pierTransforms));
  }
  const lampModel = models?.get('street_lamp_ustc');
  if (lampModel && lampTransforms.length > 0) {
    vg.add(ModelLoader.createInstancedFromGroup(lampModel, lampTransforms));
  }

  // 3. Overhead Chinese Expressway Steel Gantry Signs at Huangshan Rd & Taihu Rd exits!
  const gantrySpecs = [
    { frac: 0.24, top: '太湖路 / 南二环 出口', bot: '← 东区太湖路门   金寨路高架南向 ↓', bg: '#187544' },
    { frac: 0.56, top: '中国科学技术大学', bot: '← 中校区      金寨路高架      东校区 →', bg: '#1e5ba8' },
    { frac: 0.84, top: '黄山路 / 南一环 出口', bot: '↑ 金寨路高架北向   黄山路出口 500m →', bg: '#187544' },
  ];
  for (const gs of gantrySpecs) {
    const gx = southPt[0] + ux * totalLen * gs.frac;
    const gz = southPt[1] + uz * totalLen * gs.frac;
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 7.6, 8), materials.getToon(0xb8c0c8));
      post.position.set(gx + rx * side * (deckW * 0.5 - 0.4), deckY + 3.8, gz + rz * side * (deckW * 0.5 - 0.4));
      vg.add(post);
    }
    const crossBar = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.55, deckW), materials.getToon(0xb8c0c8));
    crossBar.position.set(gx, deckY + 7.2, gz);
    crossBar.rotation.y = rotY;
    vg.add(crossBar);

    const sign = makeHighwaySign(gs.top, gs.bot, gs.bg);
    sign.position.set(gx, deckY + 6.9, gz);
    sign.rotation.y = rotY + Math.PI * 0.5;
    vg.add(sign);
  }

  // 4. Live stylized anime traffic cruising along both carriageways of Jinzhai Viaduct!
  const carModel = models?.get('traffic_car');
  if (carModel) {
    const carColors = [0xf4f5f7, 0x3b78c2, 0xd85c48, 0x4aa67a, 0xe8b44c, 0x5c6675];
    for (let i = 0; i < 16; i++) {
      const northBound = i % 2 === 0;
      const laneOff = northBound ? 3.2 + (i % 3) * 1.45 : -3.2 - (i % 3) * 1.45;
      const a: [number, number] = [southPt[0] + rx * laneOff, southPt[1] + rz * laneOff];
      const b: [number, number] = [northPt[0] + rx * laneOff, northPt[1] + rz * laneOff];
      const car = carModel.clone(true);
      car.userData.noBatch = true;
      const paintHex = carColors[i % carColors.length];
      car.traverse((ch) => {
        if (ch instanceof THREE.Mesh && ch.name.includes('Chassis') || (ch instanceof THREE.Mesh && ch.name.includes('Cabin'))) {
          ch.material = materials.getToon(paintHex);
        }
      });
      vg.add(car);
      vehicles.push({
        mesh: car,
        path: northBound ? [a, b] : [b, a],
        yOffset: deckY + 0.16,
        speed: 18 + (i % 4) * 3.5,
        t: i / 16,
        useTerrainY: false,
      });
    }
  }

  // Elevated viewing skywalk overlook right beside Jinzhai Viaduct (above acoustic barrier, aimed directly down the 6 lanes + gantry!)
  const viewS = totalLen * 0.50;
  const vx = southPt[0] + ux * viewS - rx * (deckW * 0.5 + 3.2);
  const vz = southPt[1] + uz * viewS - rz * (deckW * 0.5 + 3.2);
  const overlookY = deckY + 2.3;
  const deckPad = new THREE.Mesh(
    new THREE.BoxGeometry(10.5, 0.35, 4.6),
    materials.getToon(0xdce2e8),
  );
  deckPad.position.set(vx, overlookY - 0.18, vz);
  deckPad.rotation.y = rotY;
  vg.add(deckPad);
  physics.addBoxCollider(vx, overlookY - 0.18, vz, 5.25, 0.2, 2.3, rotY);

  // Batch static viaduct concrete girders/barriers/gantries cleanly (skipping live moving cars!)
  batchStaticGroup(vg);
  root.add(vg);

  const lookX = ux * 0.88 + rx * 0.48;
  const lookZ = uz * 0.88 + rz * 0.48;
  teleports.push({
    id: 'jinzhai_viaduct_tp',
    label: '金寨路高架桥观景天桥（东区↔中区实景高架）',
    campus: 'mid',
    x: vx,
    y: overlookY + 0.15,
    z: vz,
    yaw: Math.atan2(-lookX, -lookZ),
    note: '双向六车道混凝土箱梁高架 + Y型桥墩 + 亚克力隔音屏 + 龙门架路牌 + 动态车流',
  });
}

function buildSurroundingSkylineAndFences(
  root: THREE.Group,
  terrain: TerrainSystem,
  materials: ToonMaterials,
  models: HighPolyModelMap | undefined,
  vehicles: MovingVehicle[],
): void {
  const g = new THREE.Group();
  g.name = 'hefei-skyline-and-campus-fences';

  // 1. Stylized Hefei Urban Skyline Blocks ringing outside Huangshan Rd, Cooperation Rd, Taihu Rd & Suzhou Rd
  //    (Batched into just 2 InstancedMeshes for ~0 FPS cost!)
  const cityBlocks: Array<{ x: number; y: number; z: number; w: number; h: number; d: number; col: number }> = [];
  let seed = 551023;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const palette = [0xdce3ec, 0xe8dfd0, 0xd8c8be, 0xcfdbe6, 0xe6e3dc];

  // North side of Huangshan Road (z = -645..-760)
  for (let x = -1320; x <= 1320; x += 88) {
    if (Math.abs(x - 650) < 95) continue; // Clear of Jinzhai Viaduct!
    const w = 36 + rand() * 32;
    const d = 24 + rand() * 24;
    const h = 28 + rand() * 58;
    const z = -645 - rand() * 75;
    cityBlocks.push({ x, y: terrain.heightAt(x, z), z, w, h, d, col: palette[Math.floor(rand() * palette.length)] });
  }
  // West of Cooperation Road (x = -1375..-1480)
  for (let z = -520; z <= 460; z += 92) {
    const w = 28 + rand() * 26;
    const d = 38 + rand() * 28;
    const h = 24 + rand() * 48;
    const x = -1385 - rand() * 75;
    cityBlocks.push({ x, y: terrain.heightAt(x, z), z, w, h, d, col: palette[Math.floor(rand() * palette.length)] });
  }
  // East of Suzhou Road (x = 1365..1475)
  for (let z = -500; z <= 680; z += 95) {
    const w = 28 + rand() * 28;
    const d = 36 + rand() * 26;
    const h = 24 + rand() * 52;
    const x = 1375 + rand() * 75;
    cityBlocks.push({ x, y: terrain.heightAt(x, z), z, w, h, d, col: palette[Math.floor(rand() * palette.length)] });
  }
  // South of Taihu Road (z = 765..880 on East, 465..580 on West)
  for (let x = -1220; x <= -400; x += 98) {
    const w = 38 + rand() * 28;
    const d = 24 + rand() * 22;
    const h = 22 + rand() * 44;
    const z = 475 + rand() * 75;
    cityBlocks.push({ x, y: terrain.heightAt(x, z), z, w, h, d, col: palette[Math.floor(rand() * palette.length)] });
  }
  for (let x = 390; x <= 1250; x += 96) {
    const w = 38 + rand() * 28;
    const d = 24 + rand() * 22;
    const h = 26 + rand() * 52;
    const z = 765 + rand() * 75;
    cityBlocks.push({ x, y: terrain.heightAt(x, z), z, w, h, d, col: palette[Math.floor(rand() * palette.length)] });
  }

  if (cityBlocks.length > 0) {
    const blockInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      materials.getTexturedToon('whiteStucco', 2, 4, 0xffffff),
      cityBlocks.length,
    );
    const roofInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.03, 0.8, 1.03),
      materials.getToon(0x6d7888),
      cityBlocks.length,
    );
    const dummy = new THREE.Object3D();
    const c = new THREE.Color();
    cityBlocks.forEach((b, i) => {
      dummy.position.set(b.x, b.y + b.h * 0.5 - 2, b.z);
      dummy.scale.set(b.w, b.h + 4, b.d);
      dummy.updateMatrix();
      blockInst.setMatrixAt(i, dummy.matrix);
      c.setHex(b.col);
      blockInst.setColorAt(i, c);

      dummy.position.set(b.x, b.y + b.h + 0.4, b.z);
      dummy.scale.set(b.w, 1, b.d);
      dummy.updateMatrix();
      roofInst.setMatrixAt(i, dummy.matrix);
    });
    blockInst.instanceMatrix.needsUpdate = true;
    if (blockInst.instanceColor) blockInst.instanceColor.needsUpdate = true;
    roofInst.instanceMatrix.needsUpdate = true;
    g.add(blockInst, roofInst);
  }

  // 2. USTC Campus Perimeter Stone-Pier & Wrought-Iron Fence along Huangshan Road (leaving wide gate openings!)
  const pierSpots: Array<[number, number, number]> = [];
  const railSpots: Array<[number, number, number, number]> = [];
  const gateOpenXs = [-631, 200, 910]; // Approximate world X of West/Mid/East North Gates
  const fenceZ = -504;
  for (let x = -1190; x <= 1190; x += 12) {
    if (x > -365 && x < -220) continue; // Feixi Rd intersection
    if (x > 550 && x < 790) continue;   // Jinzhai Rd intersection
    if (gateOpenXs.some((gx) => Math.abs(x - gx) < 28)) continue;
    const gy = terrain.heightAt(x, fenceZ);
    pierSpots.push([x, gy, fenceZ]);
    if (!gateOpenXs.some((gx) => Math.abs(x + 6 - gx) < 28)) {
      railSpots.push([x + 6, gy, fenceZ, 0]);
    }
  }
  if (pierSpots.length > 0) {
    const pierInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.55, 2.3, 0.55),
      materials.getToon(0xe2dcd0),
      pierSpots.length,
    );
    const railInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(11.6, 1.85, 0.1),
      materials.getToon(0x3a4350),
      railSpots.length,
    );
    const dummy = new THREE.Object3D();
    pierSpots.forEach(([x, y, z], i) => {
      dummy.position.set(x, y + 1.1, z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      pierInst.setMatrixAt(i, dummy.matrix);
    });
    railSpots.forEach(([x, y, z, rot], i) => {
      dummy.position.set(x, y + 1.05, z);
      dummy.rotation.set(0, rot, 0);
      dummy.updateMatrix();
      railInst.setMatrixAt(i, dummy.matrix);
    });
    pierInst.instanceMatrix.needsUpdate = true;
    railInst.instanceMatrix.needsUpdate = true;
    g.add(pierInst, railInst);
  }

  // 3. Huangshan Road East-West City Traffic (10 stylized cars!)
  const carModel = models?.get('traffic_car');
  if (carModel) {
    const colors = [0xeaeef2, 0x4b89c8, 0xd4624c, 0x52a67a, 0xe8b44c];
    for (let i = 0; i < 10; i++) {
      const eastBound = i % 2 === 0;
      const laneZ = eastBound ? -538 : -556;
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
        path: eastBound ? [[-1220, laneZ], [1220, laneZ]] : [[1220, laneZ], [-1220, laneZ]],
        yOffset: 0.14,
        speed: 14 + (i % 3) * 3,
        t: i / 10,
        useTerrainY: true,
      });
    }
  }

  root.add(g);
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

  // 1. USTC Bus Stops (济慈路×英才路公交站 + 中区体育中心站 + 东区图书馆站)
  const busStopModel = models.get('bus_stop_ustc');
  const stopDefs: Array<{ id: string; label: string; x: number; z: number; rotY: number; dest: string }> = [
    {
      id: 'stop_west_jici',
      label: '济慈路×英才路校车站（乘校车去中区）',
      x: t3a ? t3a.center.x - 18 : -840,
      z: t3a ? t3a.bbox.minz - 22 : -170,
      rotY: 0,
      dest: 'mid_sports_complex',
    },
    {
      id: 'stop_mid_sports',
      label: '中区体育中心校车站（乘校车去东区）',
      x: gym ? gym.center.x - 42 : 120,
      z: gym ? gym.bbox.maxz + 24 : -30,
      rotY: Math.PI,
      dest: 'east_library_tp',
    },
    {
      id: 'stop_east_lib',
      label: '东区图书馆校车站（乘校车回西区三教）',
      x: eLib ? eLib.center.x + 28 : 845,
      z: eLib ? eLib.bbox.maxz + 18 : 110,
      rotY: Math.PI,
      dest: 'teach3_south',
    },
  ];
  if (busStopModel) {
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

  // 2. Directional Signposts, Recycling Bins & Sculpted Flowerbeds around key campus plazas!
  const plazaAnchors: Array<[number, number]> = [];
  for (const b of [t3a, wLib, gym, eLib, t2, t5]) {
    if (!b) continue;
    plazaAnchors.push([b.center.x - 16, b.bbox.maxz + 14]);
    plazaAnchors.push([b.center.x + 16, b.bbox.maxz + 14]);
  }

  const signModel = models.get('signpost_ustc');
  if (signModel && plazaAnchors.length > 0) {
    g.add(
      ModelLoader.createInstancedFromGroup(
        signModel,
        plazaAnchors.map(([x, z], i) => ({
          pos: [x, terrain.heightAt(x, z), z] as [number, number, number],
          rotY: i * 0.9,
          scale: 1.05,
        })),
      ),
    );
  }

  const binModel = models.get('trash_bin_recycle');
  if (binModel && plazaAnchors.length > 0) {
    g.add(
      ModelLoader.createInstancedFromGroup(
        binModel,
        plazaAnchors.map(([x, z], i) => ({
          pos: [x + 2.8, terrain.heightAt(x + 2.8, z), z + 1.4] as [number, number, number],
          rotY: i * 0.7,
          scale: 1.05,
        })),
      ),
    );
  }

  const flowerModel = models.get('flowerbed_anime');
  if (flowerModel && plazaAnchors.length > 0) {
    g.add(
      ModelLoader.createInstancedFromGroup(
        flowerModel,
        plazaAnchors
          .filter((_, i) => i % 2 === 0)
          .map(([x, z], i) => ({
            pos: [x - 5.5, terrain.heightAt(x - 5.5, z + 4.5), z + 4.5] as [number, number, number],
            rotY: i * 1.1,
            scale: 1.15,
          })),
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
): void {
  if (!models || models.size === 0) return;
  const g = new THREE.Group();
  g.name = 'campus-living-entities';

  const findB = (id: string) => buildings.find((b) => b.id === id);

  // 1. Animated USTC Campus Shuttle Bus cruising smoothly around West Campus main loop!
  const busModel = models.get('campus_shuttle_bus');
  if (busModel) {
    const bus = busModel.clone(true);
    g.add(bus);
    const shuttlePath: Array<[number, number]> = [
      [-650, -370],
      [-650, -165],
      [-760, -165],
      [-940, -165],
      [-940, -370],
    ];
    vehicles.push({
      mesh: bus,
      path: shuttlePath,
      yOffset: 0.08,
      speed: 8.5,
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

  // 2. Campus Security Guards outside key restricted labs & gates
  const guardModel = models.get('security_guard_npc');
  if (guardModel) {
    const guardSpots: Array<[number, number, number]> = [];
    for (const id of ['skl_synchrotron', 'east_material_science_a']) {
      const b = findB(id);
      if (b) guardSpots.push([b.center.x + 8, b.bbox.maxz + 10, 0]);
    }
    if (guardSpots.length > 0) {
      g.add(
        ModelLoader.createInstancedFromGroup(
          guardModel,
          guardSpots.map(([x, z, rotY]) => ({
            pos: [x, terrain.heightAt(x, z), z] as [number, number, number],
            rotY,
            scale: 1.05,
          })),
        ),
      );
    }
  }

  // 3. Lecturing Professors stationed near key teaching building foyers/halls
  const profModel = models.get('professor_npc');
  if (profModel) {
    const profSpots: Array<[number, number, number]> = [];
    for (const id of ['teach3a', 'teach1', 'teach2', 'teach5']) {
      const b = findB(id);
      if (b) profSpots.push([b.center.x - 4, b.bbox.maxz + 6.5, 0]);
    }
    if (profSpots.length > 0) {
      g.add(
        ModelLoader.createInstancedFromGroup(
          profModel,
          profSpots.map(([x, z, rotY]) => ({
            pos: [x, terrain.heightAt(x, z), z] as [number, number, number],
            rotY,
            scale: 1.05,
          })),
        ),
      );
    }
  }

  // 4. Interactive Adorable USTC Campus Cats (科大校猫 — pet with [E] for +stamina boost!)
  const catModel = models.get('campus_cat');
  const catDefs: Array<{ id: string; name: string; x: number; z: number; rotY: number }> = [];
  const t3a = findB('teach3a');
  if (t3a) catDefs.push({ id: 'cat_teach3', name: '三教大橘校猫（摸猫回精神力）', x: -813.0, z: -84.0, rotY: 0.7 });
  const wLib = findB('west_library');
  if (wLib) catDefs.push({ id: 'cat_west_lib', name: '西图学霸橘猫（摸猫回精神力）', x: wLib.center.x + 12, z: wLib.bbox.maxz + 12, rotY: -0.4 });
  const dorm6 = findB('mid_dorm6');
  if (dorm6) catDefs.push({ id: 'cat_dorm6', name: '中区六号楼宿管猫（摸猫回精神力）', x: dorm6.center.x + 6, z: dorm6.bbox.maxz + 5.5, rotY: 0.2 });
  // Yexi Lake pavilion cat sitting cleanly on the island grass right beside 一心亭 steps!
  catDefs.push({ id: 'cat_yexi', name: '也西湖一心亭湖猫（摸猫回精神力）', x: -741.2, z: -250.8, rotY: 1.1 });

  if (catModel && catDefs.length > 0) {
    g.add(
      ModelLoader.createInstancedFromGroup(
        catModel,
        catDefs.map((c) => ({
          pos: [c.x, terrain.heightAt(c.x, c.z), c.z] as [number, number, number],
          rotY: c.rotY,
          scale: 1.25,
        })),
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
