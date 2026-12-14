import * as THREE from 'three';
import type { BuildingInstance, CampusMapData, OsmRoadsData, Point2, TeleportLocation } from '@/types/world';
import type { HighPolyModelMap } from '@/world/AssetLoader';
import type { TerrainSystem } from '@/world/TerrainSystem';
import { ToonMaterials } from '@/render/ToonMaterials';
import { ModelLoader } from '@/render/ModelLoader';
import { polyBBox, polyContains, worldX, worldZ } from '@/world/CoordinateSystem';
import { MUNICIPAL_ROAD_CORRIDORS } from '@/world/PolygonGeometry';

interface SportsSite {
  campus: 'west' | 'mid' | 'east';
  id: string;
  type: 'basketball' | 'tennis' | 'volleyball';
  nx: number;
  nz: number;
  pix: Point2[];
}

const SPORTS_SITES: SportsSite[] = [
  { campus: 'west', id: 'west_track_south', type: 'basketball', nx: 2, nz: 1, pix: [[248, 768], [279, 768], [279, 794], [248, 794]] },
  { campus: 'west', id: 'west_synchrotron_east', type: 'basketball', nx: 2, nz: 1, pix: [[516, 982], [547, 981], [548, 1007], [517, 1008]] },
  { campus: 'mid', id: 'mid_training_north', type: 'basketball', nx: 3, nz: 1, pix: [[1028, 732], [1072, 732], [1071, 755], [1028, 755]] },
  { campus: 'mid', id: 'mid_parking_west', type: 'tennis', nx: 1, nz: 1, pix: [[1027, 792], [1039, 792], [1039, 815], [1027, 815]] },
  { campus: 'east', id: 'east_track_southwest', type: 'basketball', nx: 2, nz: 1, pix: [[1380, 1018], [1411, 1017], [1412, 1042], [1381, 1043]] },
  { campus: 'east', id: 'east_track_south', type: 'basketball', nx: 3, nz: 1, pix: [[1408, 1052], [1448, 1049], [1450, 1073], [1409, 1077]] },
  { campus: 'east', id: 'east_south_tennis', type: 'tennis', nx: 2, nz: 2, pix: [[1450, 1030], [1480, 1027], [1486, 1093], [1455, 1096]] },
  { campus: 'east', id: 'east_south_tennis_cross', type: 'tennis', nx: 1, nz: 1, pix: [[1450, 1078], [1452, 1092], [1419, 1095], [1418, 1080]] },
  { campus: 'east', id: 'east_track_north', type: 'volleyball', nx: 4, nz: 1, pix: [[1410, 839], [1452, 848], [1448, 866], [1406, 858]] },
];

export interface BuiltSportsAndStreets {
  group: THREE.Group;
  eastTrackTeleport: TeleportLocation | null;
}

/**
 * Builds measured USTC 3-campus outdoor sports facilities (2 running tracks + soccer pitches,
 * 12 basketball courts with hoops & backboards, 3 tennis courts, 4 volleyball courts)
 * AND Doubao-concept-inspired anime street details (dashed white road lines, triple-globe
 * street lamps, and orange-white traffic cones).
 */
export function buildSportsAndStreets(
  buildings: BuildingInstance[],
  fieldPolys: Array<{ id: string; name: string; polygon: Point2[] }>,
  roadPolys: Array<{ id: string; name: string; polygon: Point2[] }>,
  terrain: TerrainSystem,
  materials: ToonMaterials,
  models?: HighPolyModelMap,
  campusMeta?: CampusMapData['meta'],
  osmRoads?: OsmRoadsData,
): BuiltSportsAndStreets {
  const group = new THREE.Group();
  group.name = 'sports-and-anime-streets';

  const linePos: number[] = [];
  const lineCol: number[] = [];
  const surfacePos: number[] = [];
  const surfaceCol: number[] = [];

  const cWhite = new THREE.Color(0xf6f7f2);
  const cBlue = new THREE.Color(0x5288ba);
  const cOrange = new THREE.Color(0xeb7e3f);
  const cNet = new THREE.Color(0xd5e3e8);
  const cCourtGreen = new THREE.Color(0x639e72);
  const cCourtBlue = new THREE.Color(0x6c9dc2);
  const cSoccerGreen = new THREE.Color(0x74b85e);

  let activeColor = cWhite;
  const localFrame = (center: Point2, axis: Point2) => {
    const [a, b] = axis;
    return (x: number, z: number, y = 0): [number, number, number] => {
      const X = center[0] + a * x - b * z;
      const Z = center[1] + b * x + a * z;
      return [X, terrain.heightAt(X, Z) + 0.14 + y, Z];
    };
  };

  const drawPolyline = (
    F: (x: number, z: number, y?: number) => [number, number, number],
    pts: Array<[number, number, number?]>,
  ) => {
    for (let j = 1; j < pts.length; j++) {
      const p = pts[j - 1];
      const q = pts[j];
      const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 3));
      let A = F(p[0], p[1], p[2] ?? 0);
      for (let i = 1; i <= n; i++) {
        const t = i / n;
        const B = F(
          p[0] + (q[0] - p[0]) * t,
          p[1] + (q[1] - p[1]) * t,
          (p[2] ?? 0) + ((q[2] ?? 0) - (p[2] ?? 0)) * t,
        );
        linePos.push(...A, ...B);
        lineCol.push(activeColor.r, activeColor.g, activeColor.b, activeColor.r, activeColor.g, activeColor.b);
        A = B;
      }
    }
  };

  const pushSurfaceQuad = (
    F: (x: number, z: number, y?: number) => [number, number, number],
    hw: number,
    hl: number,
    col: THREE.Color,
    yOff = 0.04,
  ) => {
    // Subdivide court/pitch surface into an 8x8 terrain-conforming grid with clean vertical layering (ZERO z-fighting!)
    const segs = 8;
    for (let j = 0; j < segs; j++) {
      const v0 = -hl + (2 * hl * j) / segs;
      const v1 = -hl + (2 * hl * (j + 1)) / segs;
      for (let i = 0; i < segs; i++) {
        const u0 = -hw + (2 * hw * i) / segs;
        const u1 = -hw + (2 * hw * (i + 1)) / segs;
        const a = F(u0, v0, yOff);
        const b = F(u1, v0, yOff);
        const c = F(u1, v1, yOff);
        const d = F(u0, v1, yOff);
        surfacePos.push(...a, ...b, ...c, ...a, ...c, ...d);
        for (let k = 0; k < 6; k++) surfaceCol.push(col.r, col.g, col.b);
      }
    }
  };

  const drawRect = (F: (x: number, z: number, y?: number) => [number, number, number], hw: number, hl: number) =>
    drawPolyline(F, [[-hw, -hl, 0.11], [hw, -hl, 0.11], [hw, hl, 0.11], [-hw, hl, 0.11], [-hw, -hl, 0.11]]);

  const drawArc = (
    F: (x: number, z: number, y?: number) => [number, number, number],
    x: number,
    z: number,
    r: number,
    a0: number,
    a1: number,
    y = 0,
  ) => {
    const pts: Array<[number, number, number]> = [];
    for (let i = 0; i <= 28; i++) {
      const ang = a0 + ((a1 - a0) * i) / 28;
      pts.push([x + r * Math.cos(ang), z + r * Math.sin(ang), y]);
    }
    drawPolyline(F, pts);
  };

  const hiMap = ([x, z]: Point2): Point2 => [
    worldX((x - 0.05849) / 1.30110212),
    worldZ((z - 0.05436) / 1.30080212),
  ];

  // 1. Basketball, Tennis & Volleyball Courts across all 3 campuses (directly from real OSM courts!)
  const hoops: Array<{ pos: [number, number, number]; rotY: number }> = [];
  const realCourts = campusMeta?.courts ?? [];
  const resolvedSites: Array<{ type: 'basketball' | 'tennis' | 'volleyball'; nx: number; nz: number; quad: Point2[] }> =
    realCourts.length > 0
      ? realCourts
          .filter((c) => c.sport === 'basketball' || c.sport === 'tennis' || c.sport === 'volleyball')
          .map((c) => {
            const bb = polyBBox(c.polygon);
            const sport = c.sport as 'basketball' | 'tennis' | 'volleyball';
            const nx = Math.max(1, Math.min(3, Math.floor(bb.w / (sport === 'basketball' ? 18 : 14))));
            const nz = Math.max(1, Math.min(2, Math.floor(bb.d / (sport === 'basketball' ? 30 : 24))));
            return {
              type: sport,
              nx,
              nz,
              quad: [
                [bb.minx, bb.minz],
                [bb.maxx, bb.minz],
                [bb.maxx, bb.maxz],
                [bb.minx, bb.maxz],
              ] as Point2[],
            };
          })
      : SPORTS_SITES.map((s) => ({ type: s.type, nx: s.nx, nz: s.nz, quad: s.pix.map(hiMap) }));

  for (const site of resolvedSites) {
    const poly = site.quad;
    const at = (u: number, v: number): Point2 => [
      (1 - v) * ((1 - u) * poly[0][0] + u * poly[1][0]) + v * ((1 - u) * poly[3][0] + u * poly[2][0]),
      (1 - v) * ((1 - u) * poly[0][1] + u * poly[1][1]) + v * ((1 - u) * poly[3][1] + u * poly[2][1]),
    ];

    for (let j = 0; j < site.nz; j++) {
      for (let i = 0; i < site.nx; i++) {
        const l = at(i / site.nx, (j + 0.5) / site.nz);
        const r = at((i + 1) / site.nx, (j + 0.5) / site.nz);
        const t = at((i + 0.5) / site.nx, j / site.nz);
        const b = at((i + 0.5) / site.nx, (j + 1) / site.nz);
        const c = at((i + 0.5) / site.nx, (j + 0.5) / site.nz);

        const L = Math.hypot(b[0] - t[0], b[1] - t[1]);
        const A = Math.hypot(r[0] - l[0], r[1] - l[1]);
        const axX = (b[1] - t[1]) / (L || 1);
        const axZ = -(b[0] - t[0]) / (L || 1);
        const F = localFrame(c, [axX, axZ]);

        const len = site.type === 'basketball' ? 28 : site.type === 'tennis' ? 23.77 : 18;
        const wid = site.type === 'basketball' ? 15 : site.type === 'tennis' ? 10.97 : 9;
        const s = Math.min(1, (L - 1.5) / len, (A - 0.8) / wid);
        if (s <= 0.15) continue;

        const blocked = buildings.some((o) => polyContains(o.polygon, c[0], c[1]));
        if (blocked) continue;

        if (site.type === 'basketball') {
          // Layered heights (+0.04 outer green, +0.075 inner blue lane, +0.11 white lines) -> ZERO Z-fighting!
          pushSurfaceQuad(F, 7.5 * s, 14 * s, cCourtGreen, 0.04);
          pushSurfaceQuad(F, 2.45 * s, 14 * s, cCourtBlue, 0.075);
          activeColor = cWhite;
          drawRect(F, 7.5 * s, 14 * s);
          drawPolyline(F, [[-7.5 * s, 0, 0.11], [7.5 * s, 0, 0.11]]);
          drawArc(F, 0, 0, 1.8 * s, 0, Math.PI * 2, 0.11);
          const rotY = Math.atan2(axX, axZ);
          for (const d of [-1, 1]) {
            drawPolyline(F, [[-2.45 * s, 14 * d * s], [-2.45 * s, 8.2 * d * s], [2.45 * s, 8.2 * d * s], [2.45 * s, 14 * d * s]]);
            drawArc(F, 0, 12.4 * d * s, 6.2 * s, d > 0 ? Math.PI : 0, d > 0 ? Math.PI * 2 : Math.PI);
            activeColor = cBlue;
            drawPolyline(F, [[0, 14.5 * d * s, 0], [0, 14.5 * d * s, 3.45], [0, 12.8 * d * s, 3.45]]);
            activeColor = cOrange;
            drawArc(F, 0, 12.4 * d * s, 0.24, 0, Math.PI * 2, 3.05);
            activeColor = cWhite;
            hoops.push({ pos: F(0, 12.8 * d * s, 3.35), rotY: rotY + (d > 0 ? 0 : Math.PI) });
          }
        } else {
          const isTennis = site.type === 'tennis';
          const hw = (isTennis ? 5.485 : 4.5) * s;
          const hl = (isTennis ? 11.885 : 9) * s;
          pushSurfaceQuad(F, hw + 0.8, hl + 0.8, isTennis ? cCourtBlue : cCourtGreen);
          activeColor = cWhite;
          drawRect(F, hw, hl);
          drawPolyline(F, [[-hw, 0], [hw, 0]]);
          activeColor = cNet;
          const netH = isTennis ? 1.07 : 2.43;
          drawPolyline(F, [[-hw - 0.3, 0, 0], [-hw - 0.3, 0, netH], [hw + 0.3, 0, netH], [hw + 0.3, 0, 0]]);
        }
      }
    }
  }

  // Instanced 3D anime basketball backboards for all 12 courts
  if (hoops.length > 0) {
    const boardInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.85, 1.1, 0.08),
      materials.getToon(0xf7f9fc),
      hoops.length,
    );
    const dummy = new THREE.Object3D();
    hoops.forEach((h, i) => {
      dummy.position.set(h.pos[0], h.pos[1], h.pos[2]);
      dummy.rotation.set(0, h.rotY, 0);
      dummy.updateMatrix();
      boardInst.setMatrixAt(i, dummy.matrix);
    });
    group.add(boardInst);
  }

  // 2. East & West Athletic Tracks (8 lanes + green soccer pitch + 3D goal frames!)
  let eastTrackTeleport: TeleportLocation | null = null;
  for (const f of fieldPolys) {
    if (f.id !== 'field_2' && f.id !== 'field_3') continue;
    const bb = polyBBox(f.polygon);
    const ax = f.id === 'field_2' ? 0 : 0.047;
    const c: Point2 = [bb.cx + (f.id === 'field_3' ? 3 : 0), bb.cz];
    const F = localFrame(c, [Math.sqrt(1 - ax * ax), -ax]);

    // Inner bright anime green soccer field
    pushSurfaceQuad(F, 33, 51, cSoccerGreen);

    activeColor = cWhite;
    for (let lane = 0; lane <= 8; lane += 2) {
      const R = 36.5 + lane * 1.22;
      const S = 42.195;
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= 32; i++) {
        const a = (i * Math.PI) / 32;
        pts.push([R * Math.cos(a), S + R * Math.sin(a)]);
      }
      for (let i = 0; i <= 32; i++) {
        const a = Math.PI + (i * Math.PI) / 32;
        pts.push([R * Math.cos(a), -S + R * Math.sin(a)]);
      }
      pts.push(pts[0]);
      drawPolyline(F, pts);
    }
    drawRect(F, 32, 50);
    drawPolyline(F, [[-32, 0], [32, 0]]);
    drawArc(F, 0, 0, 9.15, 0, Math.PI * 2);
    for (const d of [-1, 1]) {
      drawPolyline(F, [[-20.16, 50 * d], [-20.16, 33.5 * d], [20.16, 33.5 * d], [20.16, 50 * d]]);
      drawPolyline(F, [[-3.66, 50 * d, 0], [-3.66, 50 * d, 2.44], [3.66, 50 * d, 2.44], [3.66, 50 * d, 0]]);
    }

    if (f.id === 'field_3') {
      const tp = F(0, 62, 0.3);
      eastTrackTeleport = {
        id: 'east_sports_field',
        label: '东区运动场与篮球场群',
        campus: 'east',
        x: tp[0],
        y: tp[1],
        z: tp[2],
        yaw: 0,
        note: '8 跑道田径场 + 足球门 + 周边篮球/网球/排球场',
      };
    }
  }

  // 3. Major Avenue White Dashed Lane Markings (aligned strictly to real curved multi-point OSM corridors!) + Street Lamps & Cones
  const lampSpots: Array<[number, number, number]> = [];
  const coneSpots: Array<[number, number, number]> = [];
  void roadPolys;

  const corridorSegments: Array<{ start: Point2; end: Point2; widthM: number }> = [];
  if (osmRoads?.meta?.majorCorridors?.length) {
    for (const c of osmRoads.meta.majorCorridors) {
      for (let i = 0; i < c.points.length - 1; i++) {
        corridorSegments.push({ start: c.points[i], end: c.points[i + 1], widthM: c.widthM });
      }
    }
  } else {
    for (const r of MUNICIPAL_ROAD_CORRIDORS) corridorSegments.push(r);
  }

  for (const road of corridorSegments) {
    const dx = road.end[0] - road.start[0];
    const dz = road.end[1] - road.start[1];
    const span = Math.hypot(dx, dz);
    if (span < 18) continue;
    const ux = dx / span;
    const uz = dz / span;
    const rx = -uz;
    const rz = ux;
    const dashStep = 16;
    const count = Math.floor(span / dashStep);

    for (let i = 1; i < count; i++) {
      const s0 = i * dashStep;
      const s1 = s0 + 6.5;
      // Twin lane white dashes offset on left & right carriageways (skipping Jinzhai Underpass open cuts!)
      for (const laneOff of [-road.widthM * 0.25, road.widthM * 0.25]) {
        const ax = road.start[0] + ux * s0 + rx * laneOff;
        const az = road.start[1] + uz * s0 + rz * laneOff;
        const bx = road.start[0] + ux * s1 + rx * laneOff;
        const bz = road.start[1] + uz * s1 + rz * laneOff;
        if (terrain.isInUnderpassCut(ax, az, 6.0) || terrain.isInUnderpassCut(bx, bz, 6.0)) continue;
        linePos.push(
          ax, terrain.heightAt(ax, az) + 0.12, az,
          bx, terrain.heightAt(bx, bz) + 0.12, bz,
        );
        lineCol.push(1, 1, 1, 1, 1, 1);
      }

      // Place anime triple-globe street lamps every 48m along outer roadside curbs (strictly outside buildings & underpass!)
      if (i % 3 === 0) {
        const edgeOff = road.widthM * 0.5 + 1.8;
        const lx = road.start[0] + ux * s0 + rx * edgeOff;
        const lz = road.start[1] + uz * s0 + rz * edgeOff;
        if (!terrain.isInUnderpassCut(lx, lz, 6.0) && !buildings.some((b) => polyContains(b.polygon, lx, lz))) {
          lampSpots.push([lx, terrain.heightAt(lx, lz), lz]);
        }
      }
      // Sparse anime orange-white traffic cones (Concept Art Image 1 detail!)
      if (i % 9 === 2) {
        const edgeOff = road.widthM * 0.44;
        const cx = road.start[0] + ux * s0 - rx * edgeOff;
        const cz = road.start[1] + uz * s0 - rz * edgeOff;
        if (!terrain.isInUnderpassCut(cx, cz, 6.0) && !buildings.some((b) => polyContains(b.polygon, cx, cz))) {
          coneSpots.push([cx, terrain.heightAt(cx, cz), cz]);
        }
      }
    }
  }

  // Commit batched court surfaces & white lines
  if (surfacePos.length > 0) {
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.Float32BufferAttribute(surfacePos, 3));
    sGeo.setAttribute('color', new THREE.Float32BufferAttribute(surfaceCol, 3));
    sGeo.computeVertexNormals();
    const sMat = materials.getToon(0xffffff, { doubleSide: true });
    sMat.vertexColors = true;
    const sMesh = new THREE.Mesh(sGeo, sMat);
    sMesh.receiveShadow = true;
    group.add(sMesh);
  }

  if (linePos.length > 0) {
    const lGeo = new THREE.BufferGeometry();
    lGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
    lGeo.setAttribute('color', new THREE.Float32BufferAttribute(lineCol, 3));
    const lines = new THREE.LineSegments(
      lGeo,
      new THREE.LineBasicMaterial({ vertexColors: true, depthTest: true, depthWrite: false }),
    );
    lines.renderOrder = 4;
    group.add(lines);
  }

  // Instanced high-poly Blender triple-globe scrolled street lamps (Doubao Image 1!)
  if (lampSpots.length > 0) {
    const lampModel = models?.get('street_lamp_ustc');
    if (lampModel) {
      group.add(
        ModelLoader.createInstancedFromGroup(
          lampModel,
          lampSpots.map(([x, y, z], i) => ({ pos: [x, y, z] as [number, number, number], rotY: (i % 2) * Math.PI * 0.5 })),
        ),
      );
    } else {
      const poleInst = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.08, 0.12, 5.2, 6),
        materials.getToon(0x4b5563),
        lampSpots.length,
      );
      const globeInst = new THREE.InstancedMesh(
        new THREE.SphereGeometry(0.32, 8, 6),
        materials.getToon(0xfff5d4, { emissive: 0xffe4a0, emissiveIntensity: 0.35 }),
        lampSpots.length * 3,
      );
      const dummy = new THREE.Object3D();
      lampSpots.forEach(([x, y, z], i) => {
        dummy.position.set(x, y + 2.6, z);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poleInst.setMatrixAt(i, dummy.matrix);
        const offsets: Array<[number, number, number]> = [[0, 5.45, 0], [-0.38, 5.1, 0], [0.38, 5.1, 0]];
        offsets.forEach(([ox, oy, oz], k) => {
          dummy.position.set(x + ox, y + oy, z + oz);
          dummy.updateMatrix();
          globeInst.setMatrixAt(i * 3 + k, dummy.matrix);
        });
      });
      group.add(poleInst, globeInst);
    }
  }

  // Instanced anime orange traffic cones
  if (coneSpots.length > 0) {
    const coneInst = new THREE.InstancedMesh(
      new THREE.ConeGeometry(0.22, 0.68, 8),
      materials.getToon(0xf06d3a),
      coneSpots.length,
    );
    const dummy = new THREE.Object3D();
    coneSpots.forEach(([x, y, z], i) => {
      dummy.position.set(x, y + 0.36, z);
      dummy.updateMatrix();
      coneInst.setMatrixAt(i, dummy.matrix);
    });
    group.add(coneInst);
  }

  return { group, eastTrackTeleport };
}
