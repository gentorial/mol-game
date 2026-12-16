import * as THREE from 'three';
import type { BuildingInstance, CampusMapData, OsmRoadsData, Point2, TeleportLocation } from '@/types/world';
import type { HighPolyModelMap } from '@/world/AssetLoader';
import type { TerrainSystem } from '@/world/TerrainSystem';
import { ToonMaterials } from '@/render/ToonMaterials';
import { ModelLoader } from '@/render/ModelLoader';
import { polyBBox, polyClosestOnBoundary, polyContains, worldX, worldZ } from '@/world/CoordinateSystem';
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
  waterPolys: Array<{ id: string; name: string; polygon: Point2[] }> = [],
): BuiltSportsAndStreets {
  const group = new THREE.Group();
  group.name = 'sports-and-anime-streets';

  const waterBounds = waterPolys
    .filter((w) => w.polygon.length >= 3)
    .map((w) => ({ poly: w.polygon, bb: polyBBox(w.polygon) }));

  const hitsWater = (x: number, z: number, pad = 0.5): boolean => {
    for (const wb of waterBounds) {
      if (x < wb.bb.minx - pad || x > wb.bb.maxx + pad || z < wb.bb.minz - pad || z > wb.bb.maxz + pad) continue;
      if (polyContains(wb.poly, x, z)) return true;
      if (pad > 0 && polyClosestOnBoundary(wb.poly, x, z).d2 < pad * pad) return true;
    }
    return false;
  };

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

  // 2b. High-Res Mitered 3D OSM Campus Roads, Granite-Slab Footpaths, Intersection-Trimmed Curbs & Markings!
  // Clean mitered bends + rounded junction disks + zero curbs/lines crossing intersections (~5 draw calls total!)
  if (osmRoads?.roads?.length) {
    const roadPos: number[] = [];
    const roadUv: number[] = [];
    const footPos: number[] = [];
    const footUv: number[] = [];
    const curbPos: number[] = [];
    const curbUv: number[] = [];
    const markPos: number[] = [];
    const yellowPos: number[] = [];
    const manholeSpots: Array<[number, number, number]> = [];

    const pushRibbonQuad = (
      posArr: number[],
      uvArr: number[],
      a: [number, number, number],
      b: [number, number, number],
      c: [number, number, number],
      d: [number, number, number],
      u0: number,
      v0: number,
      u1: number,
      v1: number,
    ) => {
      posArr.push(...a, ...b, ...c, ...a, ...c, ...d);
      uvArr.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
    };

    const pushCapDisk = (
      posArr: number[],
      uvArr: number[],
      cx: number,
      cz: number,
      radius: number,
      yLift: number,
      tileScale: number,
    ) => {
      if (terrain.isInUnderpassCut(cx, cz, 1.4)) return;
      const segs = 10;
      const cy = terrain.heightAt(cx, cz) + yLift;
      for (let s = 0; s < segs; s++) {
        const a0 = (s * Math.PI * 2) / segs;
        const a1 = ((s + 1) * Math.PI * 2) / segs;
        const x0 = cx + Math.cos(a0) * radius;
        const z0 = cz + Math.sin(a0) * radius;
        const x1 = cx + Math.cos(a1) * radius;
        const z1 = cz + Math.sin(a1) * radius;
        const y0 = terrain.heightAt(x0, z0) + yLift;
        const y1 = terrain.heightAt(x1, z1) + yLift;
        posArr.push(cx, cy, cz, x0, y0, z0, x1, y1, z1);
        uvArr.push(
          cx / tileScale,
          cz / tileScale,
          x0 / tileScale,
          z0 / tileScale,
          x1 / tileScale,
          z1 / tileScale,
        );
      }
    };

    const isFootway = (hw: string) =>
      hw === 'footway' || hw === 'path' || hw === 'steps' || hw === 'pedestrian' || hw === 'cycleway';
    const isMajorWay = (hw: string) =>
      hw === 'trunk' || hw === 'primary' || hw === 'secondary' || hw === 'tertiary' || hw === 'motorway';

    const surfaceRoads = osmRoads.roads.filter(
      (r) => !r.isTunnel && !(r.isBridge && r.layer >= 1) && r.points.length >= 2,
    );

    // Pre-index all vehicular road segments for exact intersection curb/line/footpath trimming!
    interface VehSeg {
      roadId: string;
      ax: number;
      az: number;
      bx: number;
      bz: number;
      hw: number;
      minx: number;
      maxx: number;
      minz: number;
      maxz: number;
    }
    const vehSegs: VehSeg[] = [];
    for (const r of surfaceRoads) {
      if (isFootway(r.highway)) continue;
      const hw = Math.max(4.6, r.widthM) * 0.5;
      for (let i = 0; i < r.points.length - 1; i++) {
        const a = r.points[i];
        const b = r.points[i + 1];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.4) continue;
        vehSegs.push({
          roadId: r.id,
          ax: a[0],
          az: a[1],
          bx: b[0],
          bz: b[1],
          hw,
          minx: Math.min(a[0], b[0]) - hw - 1.5,
          maxx: Math.max(a[0], b[0]) + hw + 1.5,
          minz: Math.min(a[1], b[1]) - hw - 1.5,
          maxz: Math.max(a[1], b[1]) + hw + 1.5,
        });
      }
    }

    const hitsVehRoad = (x: number, z: number, skipRoadId: string | null, extraPad: number): boolean => {
      for (const s of vehSegs) {
        if (skipRoadId !== null && s.roadId === skipRoadId) continue;
        if (x < s.minx - extraPad || x > s.maxx + extraPad || z < s.minz - extraPad || z > s.maxz + extraPad) {
          continue;
        }
        const dx = s.bx - s.ax;
        const dz = s.bz - s.az;
        const l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2));
        const px = s.ax + t * dx;
        const pz = s.az + t * dz;
        const lim = s.hw + extraPad;
        if ((x - px) * (x - px) + (z - pz) * (z - pz) < lim * lim) return true;
      }
      return false;
    };

    const resamplePolyline = (pts: Point2[], maxStep: number): Point2[] => {
      const out: Point2[] = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 0.35) continue;
        const n = Math.max(1, Math.ceil(len / maxStep));
        for (let k = 1; k <= n; k++) {
          const u = k / n;
          out.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]);
        }
      }
      return out;
    };

    for (const r of surfaceRoads) {
      const foot = isFootway(r.highway);
      const major = isMajorWay(r.highway);
      // Skip closed-loop OSM pedestrian plaza outlines (area=yes polygons like Teach 3 courtyard plaza) —
      // extruding a 5m ribbon around an indented plaza perimeter causes ugly overlapping granite spikes!
      const isClosedLoop =
        r.points.length >= 4 &&
        Math.hypot(
          r.points[0][0] - r.points[r.points.length - 1][0],
          r.points[0][1] - r.points[r.points.length - 1][1],
        ) < 1.2;
      if (foot && isClosedLoop && r.highway === 'pedestrian') continue;

      const w = foot ? Math.max(2.2, Math.min(3.6, r.widthM)) : Math.max(4.6, r.widthM);
      const hw = w * 0.5;
      // Clean vertical layering + polygonOffset so vehicular roads always sit cleanly above footpaths & terrain ridges!
      const yLift = foot ? 0.036 : 0.082 + Math.min(0.024, w * 0.0011);
      const tileScale = foot ? 3.2 : 4.2;

      const subPts = resamplePolyline(r.points, 2.6);
      if (subPts.length < 2) continue;

      // Compute smooth mitered left/right vertex normals; break cleanly at bends (dot < 0.78) with circular cap disks
      // so NO quad ever twists across a corner or opens a white sliver gap!
      const nPts = subPts.length;
      const segDirs: Array<[number, number]> = [];
      const segNorms: Array<[number, number]> = [];
      for (let i = 0; i < nPts - 1; i++) {
        const dx = subPts[i + 1][0] - subPts[i][0];
        const dz = subPts[i + 1][1] - subPts[i][1];
        const len = Math.hypot(dx, dz) || 1;
        const ux = dx / len;
        const uz = dz / len;
        segDirs.push([ux, uz]);
        segNorms.push([-uz, ux]);
      }

      const miterN: Array<[number, number]> = [];
      const isCorner: boolean[] = new Array(nPts).fill(false);
      for (let i = 0; i < nPts; i++) {
        const dPrev = segDirs[Math.max(0, i - 1)];
        const dNext = segDirs[Math.min(segDirs.length - 1, i)];
        const nPrev = segNorms[Math.max(0, i - 1)];
        const nNext = segNorms[Math.min(segNorms.length - 1, i)];
        const dot = dPrev[0] * dNext[0] + dPrev[1] * dNext[1];
        let mx = nPrev[0] + nNext[0];
        let mz = nPrev[1] + nNext[1];
        const mLen = Math.hypot(mx, mz);
        if (i > 0 && i < nPts - 1 && (mLen < 0.25 || dot < 0.78)) {
          isCorner[i] = true;
          miterN.push([nNext[0], nNext[1]]);
        } else if (mLen < 0.15) {
          miterN.push([nNext[0], nNext[1]]);
        } else {
          mx /= mLen;
          mz /= mLen;
          const denom = Math.max(0.82, mx * nNext[0] + mz * nNext[1]);
          const scale = Math.min(1.18, 1 / denom);
          miterN.push([mx * scale, mz * scale]);
        }
      }

      // Rounded asphalt caps at start/end junctions (100% eliminates corner wedge gaps!)
      if (!foot) {
        pushCapDisk(roadPos, roadUv, subPts[0][0], subPts[0][1], hw, yLift - 0.002, tileScale);
        pushCapDisk(roadPos, roadUv, subPts[nPts - 1][0], subPts[nPts - 1][1], hw, yLift - 0.002, tileScale);
      }

      let distAccum = 0;
      const curbW = major ? 0.42 : 0.28;
      const curbH = major ? 0.13 : 0.10;

      for (let i = 0; i < nPts - 1; i++) {
        const p0 = subPts[i];
        const p1 = subPts[i + 1];
        const stepLen = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        if (stepLen < 0.2) continue;

        const mx = (p0[0] + p1[0]) * 0.5;
        const mz = (p0[1] + p1[1]) * 0.5;
        if (terrain.isInUnderpassCut(mx, mz, 1.4)) {
          distAccum += stepLen;
          continue;
        }
        // Trim footpaths cleanly right at vehicular road curbs AND keep non-bridge footpaths out of ponds/lakes!
        if (
          foot &&
          (hitsVehRoad(mx, mz, null, hw * 0.65 + 0.5) ||
            (hitsVehRoad(p0[0], p0[1], null, 0.45) && hitsVehRoad(p1[0], p1[1], null, 0.45)) ||
            (!r.isBridge && (hitsWater(mx, mz, 0.35) || hitsWater(p0[0], p0[1], 0.1) || hitsWater(p1[0], p1[1], 0.1))))
        ) {
          distAccum += stepLen;
          continue;
        }

        if (isCorner[i]) {
          if (foot) {
            pushCapDisk(footPos, footUv, p0[0], p0[1], hw, yLift - 0.002, tileScale);
          } else {
            pushCapDisk(roadPos, roadUv, p0[0], p0[1], hw, yLift - 0.002, tileScale);
          }
        }

        // Non-twisting normals at broken corners: segment i uses its own true perpendicular at corner endpoints!
        const n0 = isCorner[i] ? segNorms[i] : miterN[i];
        const n1 = isCorner[i + 1] ? segNorms[i] : miterN[i + 1];
        const ax = p0[0] - n0[0] * hw, az = p0[1] - n0[1] * hw;
        const bx = p0[0] + n0[0] * hw, bz = p0[1] + n0[1] * hw;
        const cx = p1[0] + n1[0] * hw, cz = p1[1] + n1[1] * hw;
        const dx2 = p1[0] - n1[0] * hw, dz2 = p1[1] - n1[1] * hw;

        // Transverse convex-ridge guard: if terrain centerline sits above left/right chord, lift edges cleanly above ridge!
        const rawYa = terrain.heightAt(ax, az);
        const rawYb = terrain.heightAt(bx, bz);
        const rawYc = terrain.heightAt(cx, cz);
        const rawYd = terrain.heightAt(dx2, dz2);
        const ridge0 = Math.max(0, terrain.heightAt(p0[0], p0[1]) - 0.5 * (rawYa + rawYb));
        const ridge1 = Math.max(0, terrain.heightAt(p1[0], p1[1]) - 0.5 * (rawYc + rawYd));
        const ya = rawYa + ridge0 + yLift;
        const yb = rawYb + ridge0 + yLift;
        const yc = rawYc + ridge1 + yLift;
        const yd = rawYd + ridge1 + yLift;

        const v0 = distAccum / tileScale;
        const v1 = (distAccum + stepLen) / tileScale;
        const uSpan = w / tileScale;

        if (foot) {
          pushRibbonQuad(footPos, footUv, [ax, ya, az], [bx, yb, bz], [cx, yc, cz], [dx2, yd, dz2], 0, v0, uSpan, v1);
        } else {
          pushRibbonQuad(roadPos, roadUv, [ax, ya, az], [bx, yb, bz], [cx, yc, cz], [dx2, yd, dz2], 0, v0, uSpan, v1);

          // Intersection-trimmed raised 3D granite curbs & crisp white shoulder lines (ZERO bars crossing junctions!)
          for (const side of [-1, 1] as const) {
            const in0x = p0[0] + n0[0] * side * hw, in0z = p0[1] + n0[1] * side * hw;
            const in1x = p1[0] + n1[0] * side * hw, in1z = p1[1] + n1[1] * side * hw;
            const cmx = (in0x + in1x) * 0.5;
            const cmz = (in0z + in1z) * 0.5;

            if (
              hitsVehRoad(cmx, cmz, r.id, 0.72) ||
              hitsVehRoad(in0x, in0z, r.id, 0.42) ||
              hitsVehRoad(in1x, in1z, r.id, 0.42)
            ) {
              continue;
            }

            const out0x = p0[0] + n0[0] * side * (hw + curbW), out0z = p0[1] + n0[1] * side * (hw + curbW);
            const out1x = p1[0] + n1[0] * side * (hw + curbW), out1z = p1[1] + n1[1] * side * (hw + curbW);
            const yi0 = terrain.heightAt(in0x, in0z) + yLift;
            const yi1 = terrain.heightAt(in1x, in1z) + yLift;
            const yo0 = terrain.heightAt(out0x, out0z) + yLift;
            const yo1 = terrain.heightAt(out1x, out1z) + yLift;
            const yt0 = Math.max(yi0, yo0) + curbH;
            const yt1 = Math.max(yi1, yo1) + curbH;
            pushRibbonQuad(curbPos, curbUv, [in0x, yt0, in0z], [out0x, yt0, out0z], [out1x, yt1, out1z], [in1x, yt1, in1z], 0, v0, 0.25, v1);
            pushRibbonQuad(curbPos, curbUv, [in0x, yi0 - 0.02, in0z], [in0x, yt0, in0z], [in1x, yt1, in1z], [in1x, yi1 - 0.02, in1z], 0, v0, 0.12, v1);

            if (w >= 7.0) {
              const lOff = side * (hw - 0.34);
              const lHalf = 0.07;
              const yL0 = terrain.heightAt(p0[0] + n0[0] * lOff, p0[1] + n0[1] * lOff) + yLift + 0.018;
              const yL1 = terrain.heightAt(p1[0] + n1[0] * lOff, p1[1] + n1[1] * lOff) + yLift + 0.018;
              const p0a: [number, number, number] = [p0[0] + n0[0] * (lOff - lHalf), yL0, p0[1] + n0[1] * (lOff - lHalf)];
              const p0b: [number, number, number] = [p0[0] + n0[0] * (lOff + lHalf), yL0, p0[1] + n0[1] * (lOff + lHalf)];
              const p1b: [number, number, number] = [p1[0] + n1[0] * (lOff + lHalf), yL1, p1[1] + n1[1] * (lOff + lHalf)];
              const p1a: [number, number, number] = [p1[0] + n1[0] * (lOff - lHalf), yL1, p1[1] + n1[1] * (lOff - lHalf)];
              markPos.push(...p0a, ...p0b, ...p1b, ...p0a, ...p1b, ...p1a);
            }
          }

          // Double-yellow median stripes on major municipal boulevards (trimmed at intersections!)
          if (major && w >= 12.0 && !hitsVehRoad(mx, mz, r.id, 0.35)) {
            for (const yOff of [-0.18, 0.18]) {
              const lh = 0.065;
              const y0 = terrain.heightAt(p0[0], p0[1]) + yLift + 0.020;
              const y1 = terrain.heightAt(p1[0], p1[1]) + yLift + 0.020;
              yellowPos.push(
                p0[0] + n0[0] * (yOff - lh), y0, p0[1] + n0[1] * (yOff - lh),
                p0[0] + n0[0] * (yOff + lh), y0, p0[1] + n0[1] * (yOff + lh),
                p1[0] + n1[0] * (yOff + lh), y1, p1[1] + n1[1] * (yOff + lh),
                p0[0] + n0[0] * (yOff - lh), y0, p0[1] + n0[1] * (yOff - lh),
                p1[0] + n1[0] * (yOff + lh), y1, p1[1] + n1[1] * (yOff + lh),
                p1[0] + n1[0] * (yOff - lh), y1, p1[1] + n1[1] * (yOff - lh),
              );
            }
          }

          // Periodic cast-iron circular manhole covers along campus roads (every ~42m!)
          if (
            manholeSpots.length < 220 &&
            Math.floor(distAccum / 42) !== Math.floor((distAccum + stepLen) / 42)
          ) {
            const mhOff = (manholeSpots.length % 2 === 0 ? 1 : -1) * Math.min(2.0, hw * 0.42);
            const mhx = mx + n0[0] * mhOff;
            const mhz = mz + n0[1] * mhOff;
            if (!hitsVehRoad(mhx, mhz, r.id, 0.4)) {
              manholeSpots.push([mhx, terrain.heightAt(mhx, mhz) + yLift + 0.016, mhz]);
            }
          }
        }
        distAccum += stepLen;
      }
    }

    if (roadPos.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUv, 2));
      geo.computeVertexNormals();
      const mat = materials.getTexturedToon('asphaltRoad', 1, 1, 0xcad0da, { doubleSide: true }).clone();
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = -2;
      mat.polygonOffsetUnits = -2;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      mesh.name = 'highres-osm-asphalt-roads';
      group.add(mesh);
    }

    if (footPos.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(footPos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(footUv, 2));
      geo.computeVertexNormals();
      const mat = materials.getTexturedToon('granitePlaza', 1, 1, 0xeee9df, { doubleSide: true }).clone();
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = -1;
      mat.polygonOffsetUnits = -1;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      mesh.name = 'highres-osm-granite-footpaths';
      group.add(mesh);
    }

    if (curbPos.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(curbPos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(curbUv, 2));
      geo.computeVertexNormals();
      const mat = materials.getTexturedToon('granitePlaza', 1, 1, 0xded9cf, { doubleSide: true });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      mesh.name = 'highres-osm-road-curbs';
      group.add(mesh);
    }

    if (markPos.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(markPos, 3));
      geo.computeVertexNormals();
      const markMat = materials.getToon(0xf4f6f9, { doubleSide: true }).clone();
      markMat.polygonOffset = true;
      markMat.polygonOffsetFactor = -4;
      markMat.polygonOffsetUnits = -4;
      const mesh = new THREE.Mesh(geo, markMat);
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    if (yellowPos.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(yellowPos, 3));
      geo.computeVertexNormals();
      const yellowMat = materials.getToon(0xe8be4a, { doubleSide: true }).clone();
      yellowMat.polygonOffset = true;
      yellowMat.polygonOffsetFactor = -4;
      yellowMat.polygonOffsetUnits = -4;
      const mesh = new THREE.Mesh(geo, yellowMat);
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    if (manholeSpots.length > 0) {
      const mhInst = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.42, 0.44, 0.025, 14),
        materials.getToon(0x474f5b),
        manholeSpots.length,
      );
      mhInst.receiveShadow = true;
      const dummy = new THREE.Object3D();
      manholeSpots.forEach(([x, y, z], idx) => {
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mhInst.setMatrixAt(idx, dummy.matrix);
      });
      mhInst.instanceMatrix.needsUpdate = true;
      group.add(mhInst);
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

      // Place anime triple-globe street lamps every 48m along outer roadside curbs (strictly outside buildings, water & underpass!)
      if (i % 3 === 0) {
        const edgeOff = road.widthM * 0.5 + 1.8;
        const lx = road.start[0] + ux * s0 + rx * edgeOff;
        const lz = road.start[1] + uz * s0 + rz * edgeOff;
        if (
          !terrain.isInUnderpassCut(lx, lz, 6.0) &&
          !hitsWater(lx, lz, 2.6) &&
          !buildings.some((b) => polyContains(b.polygon, lx, lz))
        ) {
          lampSpots.push([lx, terrain.heightAt(lx, lz), lz]);
        }
      }
      // Sparse anime orange-white traffic cones (Concept Art Image 1 detail!)
      if (i % 9 === 2) {
        const edgeOff = road.widthM * 0.44;
        const cx = road.start[0] + ux * s0 - rx * edgeOff;
        const cz = road.start[1] + uz * s0 - rz * edgeOff;
        if (
          !terrain.isInUnderpassCut(cx, cz, 6.0) &&
          !hitsWater(cx, cz, 1.8) &&
          !buildings.some((b) => polyContains(b.polygon, cx, cz))
        ) {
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
