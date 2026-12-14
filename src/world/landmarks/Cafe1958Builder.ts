import * as THREE from 'three';
import type { Point2, TeleportLocation } from '@/types/world';
import type { TerrainSystem } from '@/world/TerrainSystem';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';
import { ToonMaterials } from '@/render/ToonMaterials';
import { polySignedArea, worldX, worldZ } from '@/world/CoordinateSystem';
import { createSolidPrismGeometry } from '@/world/PolygonGeometry';

export interface BuiltCafe1958 {
  group: THREE.Group;
  entrance: TeleportLocation;
}

/**
 * USTC1958 Cafe (East Campus, original 260 m² footprint from published 1080x770 architectural plan).
 * Features:
 *  - Curved North facade with 100 vertical transparent glass tubes (InstancedMesh)
 *  - South facade with 5 folding glass bays + walkable open pivot entrance door
 *  - 70-tube vertical screen behind the wood bar counter + espresso machine
 *  - Wheeled timber meeting booth, West glazed conference box, and 11 cafe tables + chairs
 *  - Curved sloped anime gable roof & full Rapier3D walk-in physics colliders
 */
export function buildCafe1958(
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  centerPos?: Point2,
): BuiltCafe1958 {
  const group = new THREE.Group();
  group.name = 'ustc1958-east-cafe';

  const north: Point2[] = [
    [234, 247], [349, 247], [380, 245], [410, 240], [438, 234], [466, 226],
    [500, 208], [540, 184], [580, 159], [615, 145], [658, 131], [695, 123],
    [736, 116], [775, 112], [809, 110], [926, 110],
  ];
  const outline: Point2[] = [
    ...north,
    [926, 550], [234, 550], [234, 473], [143, 473], [143, 296], [234, 296],
  ];

  const m = Math.sqrt(260 / Math.abs(polySignedArea(outline)));
  const rot = -0.044;
  const cs = Math.cos(rot);
  const sn = Math.sin(rot);
  const cx = centerPos ? centerPos[0] : worldX(1181.4);
  const cz = centerPos ? centerPos[1] : worldZ(571.3);

  const toWorld = (u: number, v: number): Point2 => [
    cx + ((u - 552) * cs - (v - 354) * sn) * m,
    cz + ((u - 552) * sn + (v - 354) * cs) * m,
  ];

  const worldPoly = outline.map(([u, v]) => toWorld(u, v));
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, z] of worldPoly) {
    const y = terrain.heightAt(x, z);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const baseY = minY - 0.05;
  const floorY = maxY + 0.06;
  const f = floorY - baseY;

  const stoneCol = 0xebe3d5;
  const woodCol = 0xc99666;
  const darkWoodCol = 0x8f6644;
  const metalCol = 0x4b5563;
  const glassCol = 0x8cd0e8;

  // Floor platform + foundation skirt (100% solid floor cap, prevents floating on East Campus slope)
  const floorDepth = Math.max(0.45, f + 0.5);
  const floorGeo = createSolidPrismGeometry(worldPoly, floorY - floorDepth, floorY, { uvScale: 0.25 });
  const floorMesh = new THREE.Mesh(floorGeo, materials.getToon(0xdcd3c2));
  floorMesh.receiveShadow = true;
  materials.addOutline(floorMesh, 28, materials.inkSoftColor);
  group.add(floorMesh);

  // Wooden outdoor south terrace deck
  const deckA = toWorld(220, 550);
  const deckB = toWorld(930, 550);
  const deckLen = Math.hypot(deckB[0] - deckA[0], deckB[1] - deckA[1]);
  const deckCenter = toWorld(575, 588);
  const deckMesh = new THREE.Mesh(
    new THREE.BoxGeometry(deckLen, 0.25, 3.8),
    materials.getToon(0xbe8b5b),
  );
  deckMesh.position.set(deckCenter[0], floorY - 0.14, deckCenter[1]);
  deckMesh.rotation.y = -rot;
  deckMesh.receiveShadow = true;
  materials.addOutline(deckMesh, 25);
  group.add(deckMesh);
  physics.addBoxCollider(deckCenter[0], floorY - 0.14, deckCenter[1], deckLen * 0.5, 0.14, 1.9, -rot);

  // Register floor trimesh collider
  const fAttr = floorGeo.attributes.position;
  const fVerts = new Float32Array(fAttr.count * 3);
  for (let i = 0; i < fAttr.count; i++) {
    fVerts[i * 3] = fAttr.getX(i);
    fVerts[i * 3 + 1] = fAttr.getY(i);
    fVerts[i * 3 + 2] = fAttr.getZ(i);
  }
  const fIdx = new Uint32Array(fAttr.count);
  for (let i = 0; i < fAttr.count; i++) fIdx[i] = i;
  physics.addTrimeshCollider(fVerts, fIdx);

  // Helper: plan-space wall segment -> world box + Rapier collider
  const addWall = (
    a: Point2,
    b: Point2,
    yLo: number,
    yHi: number,
    thick: number,
    color: number,
    isGlass = false,
    collide = true,
  ) => {
    const wa = toWorld(a[0], a[1]);
    const wb = toWorld(b[0], b[1]);
    const dx = wb[0] - wa[0];
    const dz = wb[1] - wa[1];
    const len = Math.hypot(dx, dz);
    const h = yHi - yLo;
    if (len < 0.04 || h < 0.04) return;
    const midX = (wa[0] + wb[0]) * 0.5;
    const midZ = (wa[1] + wb[1]) * 0.5;
    const midY = baseY + (yLo + yHi) * 0.5;
    const yaw = -Math.atan2(dz, dx);

    const mat = isGlass ? materials.getGlass() : materials.getToon(color);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, h, thick), mat);
    mesh.position.set(midX, midY, midZ);
    mesh.rotation.y = yaw;
    mesh.castShadow = !isGlass;
    mesh.receiveShadow = true;
    materials.addOutline(mesh, 26, isGlass ? 0x4b778e : materials.inkColor);
    group.add(mesh);

    if (collide) {
      physics.addBoxCollider(midX, midY, midZ, len * 0.5, h * 0.5, thick * 0.5, yaw);
    }
  };

  const addPlanBox = (
    u: number,
    v: number,
    wPx: number,
    dPx: number,
    yLo: number,
    yHi: number,
    color: number,
    collide = true,
  ) => {
    const [wx, wz] = toWorld(u, v);
    const w = wPx * m;
    const d = dPx * m;
    const h = yHi - yLo;
    const cy = baseY + (yLo + yHi) * 0.5;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), materials.getToon(color));
    mesh.position.set(wx, cy, wz);
    mesh.rotation.y = -rot;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    materials.addOutline(mesh, 28, materials.inkSoftColor);
    group.add(mesh);
    if (collide) {
      physics.addBoxCollider(wx, cy, wz, w * 0.5, h * 0.5, d * 0.5, -rot);
    }
  };

  // 1. Curved North wall: 100 transparent vertical glass tubes (InstancedMesh)
  const northSegLens = north.slice(1).map((q, i) => Math.hypot(q[0] - north[i][0], q[1] - north[i][1]));
  const totalNorthLen = northSegLens.reduce((a, b) => a + b, 0);
  const tubeRadius = Math.max(0.06, (totalNorthLen * m) / 200);
  const tubeH = 3.05 - f;
  const northTubes = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(tubeRadius, tubeRadius, tubeH, 8),
    materials.getToon(glassCol, { transparent: true, opacity: 0.45 }),
    100,
  );
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 100; i++) {
    let s = (i / 99) * totalNorthLen;
    let j = 0;
    while (j < northSegLens.length - 1 && s > northSegLens[j]) s -= northSegLens[j++];
    const a = north[j];
    const b = north[j + 1];
    const r = s / (northSegLens[j] || 1);
    const [tx, tz] = toWorld(a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r);
    dummy.position.set(tx, floorY + tubeH * 0.5, tz);
    dummy.updateMatrix();
    northTubes.setMatrixAt(i, dummy.matrix);
  }
  group.add(northTubes);
  // Colliders along curved north glass perimeter
  for (let i = 0; i < north.length - 1; i++) {
    const wa = toWorld(north[i][0], north[i][1]);
    const wb = toWorld(north[i + 1][0], north[i + 1][1]);
    physics.addWallSegment(wa[0], wa[1], wb[0], wb[1], floorY, baseY + 3.05, 0.16);
  }

  // 2. South facade: 5 folding glass bays + open revolving door at [591..684]
  const bays: Array<[number, number, boolean]> = [
    [242, 342, false],
    [359, 456, false],
    [475, 571, false],
    [591, 684, true], // Main walkable entrance!
    [705, 802, false],
    [820, 917, false],
  ];
  let cursorU = 234;
  for (const [a, b, isEntry] of bays) {
    addWall([cursorU, 550], [a, 550], 0, 3.05, 0.28, stoneCol);
    addWall([a, 550], [b, 550], 2.75, 3.05, 0.28, stoneCol);
    if (!isEntry) {
      addWall([a, 550], [b, 550], 0, f + 0.58, 0.28, stoneCol);
      addWall([a, 550], [b, 550], f + 0.58, 2.75, 0.05, glassCol, true, true);
    }
    cursorU = b;
  }
  addWall([cursorU, 550], [926, 550], 0, 3.05, 0.28, stoneCol);
  // Open central pivot door leaf (clear walkable passage on both sides!)
  addWall([637, 528], [637, 572], f, 2.35, 0.06, glassCol, true, false);

  // East, West & Flex Meeting Box walls
  addWall([926, 110], [926, 550], 0, 3.05, 0.28, stoneCol);
  addWall([234, 247], [234, 296], 0, 3.05, 0.28, stoneCol);
  addWall([234, 473], [234, 550], 0, 3.05, 0.28, stoneCol);
  addWall([143, 296], [234, 296], 0, 3.05, 0.28, stoneCol);
  addWall([143, 473], [234, 473], 0, 3.05, 0.28, stoneCol);
  addWall([143, 296], [143, 473], f, 3.05, 0.06, glassCol, true, true);

  // 3. 70-Tube Bar Screen (InstancedMesh) + Timber Bar Counter & Espresso Machine
  const screenH = 2.6 - f;
  const screenTubes = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.042, 0.042, screenH, 6),
    materials.getToon(0xdce5e2),
    70,
  );
  for (let i = 0; i < 70; i++) {
    const [tx, tz] = toWorld(811, 283 + (i * 208) / 69);
    dummy.position.set(tx, floorY + screenH * 0.5, tz);
    dummy.updateMatrix();
    screenTubes.setMatrixAt(i, dummy.matrix);
  }
  group.add(screenTubes);

  // Service partition walls
  const serviceWalls: Array<[Point2, Point2]> = [
    [[810, 151], [810, 213]],
    [[850, 274], [926, 274]],
    [[850, 388], [926, 388]],
    [[850, 472], [926, 472]],
  ];
  for (const [a, b] of serviceWalls) addWall(a, b, f, 2.65, 0.16, stoneCol);

  // Bar counters, island, espresso machine, window counter
  addPlanBox(810, 512, 199, 23, f, f + 1.06, woodCol);
  addPlanBox(700, 499, 21, 50, f, f + 1.06, woodCol);
  addPlanBox(757, 362, 33, 84, f, f + 0.9, stoneCol);
  addPlanBox(866, 508, 35, 15, f + 1.06, f + 1.45, metalCol, false);
  addPlanBox(400, 540, 284, 12, f + 0.96, f + 1.03, woodCol, false);

  // 4. Wheeled Timber Meeting Booth ([593..684, 253..327])
  addWall([593, 253], [593, 327], f + 0.12, 2.42, 0.1, darkWoodCol);
  addWall([593, 253], [684, 253], f + 0.12, 2.42, 0.1, darkWoodCol);
  addWall([684, 253], [684, 327], f + 0.12, 2.42, 0.1, darkWoodCol);
  addPlanBox(638.5, 290, 91, 74, 2.42, 2.52, darkWoodCol, false);

  // 5. Tables & Chairs (West conference table + 11 cafe seating groups)
  addPlanBox(193, 384, 32, 94, f + 0.68, f + 0.76, woodCol);
  const tableCoords: Point2[] = [
    [311, 303], [407, 303], [520, 303], [640, 208], [734, 208],
    [311, 387], [407, 387], [520, 387], [637, 387], [311, 473], [407, 473],
  ];
  for (const [tu, tv] of tableCoords) {
    addPlanBox(tu, tv, 22, 22, f + 0.69, f + 0.76, woodCol, true);
    addPlanBox(tu, tv, 4, 4, f, f + 0.69, metalCol, false);
    for (const sx of [-18, 18]) {
      addPlanBox(tu + sx, tv, 12, 12, f + 0.42, f + 0.48, darkWoodCol, false);
      // Solid chair support legs down to cafe floor (ZERO floating seats!)
      addPlanBox(tu + sx, tv, 3, 3, f, f + 0.42, metalCol, false);
    }
  }

  // 6. Sculpted Sloped Anime Roof (matching the iconic double-pitch gable of USTC1958!)
  const roofPos: number[] = [];
  const p3 = (u: number, v: number, h: number): [number, number, number] => {
    const [x, z] = toWorld(u, v);
    return [x, baseY + h, z];
  };
  const cross = (u: number, v: number) => [
    p3(u, v, 3.05),
    p3(u, (v + 280) * 0.5, 3.05 + 1.38 * Math.min(1, (280 - v) / 155)),
    p3(u, 280, 3.05),
    p3(u, 385, 4.65),
    p3(u, 490, 3.05),
    p3(u, 550, 3.05),
  ];
  let prevRow: Array<[number, number, number]> | null = null;
  for (const [u, v] of north) {
    const row = cross(u, v);
    if (prevRow) {
      for (let j = 0; j < 5; j++) {
        roofPos.push(
          ...prevRow[j], ...row[j], ...row[j + 1],
          ...prevRow[j], ...row[j + 1], ...prevRow[j + 1],
        );
      }
    }
    prevRow = row;
  }
  const roofGeo = new THREE.BufferGeometry();
  roofGeo.setAttribute('position', new THREE.Float32BufferAttribute(roofPos, 3));
  roofGeo.computeVertexNormals();
  const roofMesh = new THREE.Mesh(roofGeo, materials.getToon(0x7c93a3, { doubleSide: true }));
  roofMesh.castShadow = true;
  materials.addOutline(roofMesh, 22);
  group.add(roofMesh);

  // West wing flat roof
  addPlanBox(188.5, 384.5, 91, 177, 3.0, 3.16, 0x7c93a3, false);

  // Floating "USTC 1958 咖啡馆" sign over south revolving entrance
  const [sx, sz] = toWorld(637, 558);
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 84;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#3b2c24';
    ctx.fillRect(0, 0, 384, 84);
    ctx.strokeStyle = '#e7c391';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 376, 76);
    ctx.fillStyle = '#fff5e4';
    ctx.font = 'bold 34px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('USTC 1958 咖啡馆', 192, 44);
    const tex = new THREE.CanvasTexture(canvas);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 0.74),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
    );
    sign.position.set(sx, baseY + 3.45, sz);
    sign.rotation.y = -rot;
    group.add(sign);
  }

  const [ex, ez] = toWorld(637, 710);
  return {
    group,
    entrance: {
      id: 'east_cafe_1958',
      label: '东区 USTC1958 咖啡馆（全室内）',
      campus: 'east',
      x: ex,
      y: terrain.heightAt(ex, ez) + 0.18,
      z: ez,
      yaw: -rot,
      note: '原址 260㎡：北侧100根玻璃管、南侧5折叠窗+旋转门、70根吧台屏风、木质会议盒',
    },
  };
}
