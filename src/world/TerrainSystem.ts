import * as THREE from 'three';
import type { BuildingInstance, Point2, RawPolygonFeature, WestGradeData } from '@/types/world';
import {
  K_SCALE,
  METERS_PER_PX,
  WORLD_DEPTH_M,
  WORLD_WIDTH_M,
  clamp,
  lerp,
  polyBBox,
  polyClosestOnBoundary,
  polyContains,
  smoothstep,
  transformPolygon,
  worldX,
  worldZ,
} from '@/world/CoordinateSystem';
import { ANIME_PALETTE, ToonMaterials } from '@/render/ToonMaterials';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';

export interface UnderpassInfo {
  centerMid: THREE.Vector3;
  westPortal: THREE.Vector3;
  eastPortal: THREE.Vector3;
  length: number;
}

/**
 * USTC 3-Campus Terrain Heightfield + West A/B/C Elevation + Mid AI Hill + East Slope
 * + Jinzhai Road 380m Underpass (with real Rapier3D Trimesh colliders).
 */
export class TerrainSystem {
  readonly gridStep = 2 * K_SCALE; // ~4.72m
  readonly gridNX = Math.ceil(WORLD_WIDTH_M / this.gridStep) + 1;
  readonly gridNZ = Math.ceil(WORLD_DEPTH_M / this.gridStep) + 1;
  readonly heightGrid: Float32Array;
  readonly originX = -WORLD_WIDTH_M / 2;
  readonly originZ = -WORLD_DEPTH_M / 2;

  readonly group = new THREE.Group();
  underpass: UnderpassInfo | null = null;
  waterLevels = new Map<string, number>();

  private openCutRects: Array<{ poly: Point2[]; minx: number; maxx: number; minz: number; maxz: number }> = [];

  constructor() {
    this.heightGrid = new Float32Array(this.gridNX * this.gridNZ);
    this.group.name = 'campus-terrain';
  }

  private rawBaseHeight(x: number, z: number): number {
    const ux = x / K_SCALE;
    const uz = z / K_SCALE;
    let h = 0;

    // West campus base plateau (+1m over Feixi Road)
    const westZ = smoothstep(-310, -285, uz) * (1 - smoothstep(190, 220, uz));
    const westX = 1 - smoothstep(-124.8 - 5.2 / K_SCALE, -124.8, ux);
    h += 1.0 * westZ * westX;

    // East campus gentle relief
    const eastZ = smoothstep(-285, -260, uz) * (1 - smoothstep(290, 320, uz));
    const eastX = smoothstep(125, 155, ux) * (1 - smoothstep(530, 560, ux));
    if (eastX * eastZ > 0) {
      const central =
        1.0 * Math.exp(-Math.pow((uz + 30) / 85, 2)) * Math.exp(-Math.pow((ux - 310) / 240, 2));
      const southLow = -1.0 * smoothstep(20, 270, uz);
      const northLow =
        -1.0 * Math.exp(-Math.pow((uz + 195) / 45, 2)) * Math.exp(-Math.pow((ux - 448) / 80, 2));
      h += eastX * eastZ * (central + southLow + northLow);
    }
    return h;
  }

  build(
    buildings: BuildingInstance[],
    waterPolys: Array<{ id: string; name: string; polygon: Point2[] }>,
    roadPolys: Array<{ name: string; polygon: Point2[] }>,
    plazaPolys: Point2[][],
    fieldPolys: Point2[][],
    westGrade: WestGradeData,
    materials: ToonMaterials,
    physics: PhysicsWorld,
  ): void {
    const { gridNX: nx, gridNZ: nz, gridStep: step, originX: x0, originZ: z0, heightGrid: g } = this;

    // 1. Base elevation
    for (let iz = 0; iz < nz; iz++) {
      const z = z0 + iz * step;
      for (let ix = 0; ix < nx; ix++) {
        g[iz * nx + ix] = this.rawBaseHeight(x0 + ix * step, z);
      }
    }

    // 2. Water beds (depressed ~3.5m below bank) + Yexi Lake Island
    for (const w of waterPolys) {
      if (w.polygon.length < 3) continue;
      const bb = polyBBox(w.polygon);
      const bank = this.rawBaseHeight(bb.cx, bb.cz);
      const isYexi = w.name.includes('也西湖');
      const level = bank - (isYexi ? 0.65 : 0.2);
      this.waterLevels.set(w.id, level);
      const bottom = level - 3.6;

      const minI = Math.max(0, Math.floor((bb.minx - x0 - 6) / step));
      const maxI = Math.min(nx - 1, Math.ceil((bb.maxx - x0 + 6) / step));
      const minJ = Math.max(0, Math.floor((bb.minz - z0 - 6) / step));
      const maxJ = Math.min(nz - 1, Math.ceil((bb.maxz - z0 + 6) / step));
      for (let iz = minJ; iz <= maxJ; iz++) {
        for (let ix = minI; ix <= maxI; ix++) {
          const x = x0 + ix * step;
          const z = z0 + iz * step;
          if (polyContains(w.polygon, x, z)) {
            const d = Math.sqrt(polyClosestOnBoundary(w.polygon, x, z).d2);
            g[iz * nx + ix] = lerp(level, bottom, smoothstep(0, 8, d));
          }
        }
      }

      // Yexi Lake central island
      if (isYexi && !w.name.includes('北段')) {
        const islandX = -316 * K_SCALE;
        const islandZ = -108 * K_SCALE;
        const rx = 16 * K_SCALE;
        const rz = 11 * K_SCALE;
        const peak = bank + 3.8;
        const i0 = Math.max(0, Math.floor((islandX - rx * 1.7 - x0) / step));
        const i1 = Math.min(nx - 1, Math.ceil((islandX + rx * 1.7 - x0) / step));
        const j0 = Math.max(0, Math.floor((islandZ - rz * 1.7 - z0) / step));
        const j1 = Math.min(nz - 1, Math.ceil((islandZ + rz * 1.7 - z0) / step));
        for (let iz = j0; iz <= j1; iz++) {
          for (let ix = i0; ix <= i1; ix++) {
            const x = x0 + ix * step;
            const z = z0 + iz * step;
            const q = Math.hypot((x - islandX) / rx, (z - islandZ) / rz);
            if (q < 1.5) {
              const dome = Math.cos((q / 1.5) * Math.PI * 0.5);
              g[iz * nx + ix] = Math.max(g[iz * nx + ix], lerp(bottom, peak, dome * dome));
            }
          }
        }
      }
    }

    // 3. Apply approved West-campus A/B/C elevation lift (+10m / +14m)
    this.applyWestGrade(westGrade, waterPolys, roadPolys);

    // 4. Apply East-campus NE gentle slope (-10m across NE corner)
    this.applyEastSlope(waterPolys);

    // 5. Flatten major roads (except Feixi Road slope), plazas, and sports fields
    const flattenPoly = (poly: Point2[], blend: number) => {
      if (poly.length < 3) return;
      const bb = polyBBox(poly);
      const pad = this.heightAt(bb.cx, bb.cz);
      const minI = Math.max(0, Math.floor((bb.minx - x0 - blend) / step));
      const maxI = Math.min(nx - 1, Math.ceil((bb.maxx - x0 + blend) / step));
      const minJ = Math.max(0, Math.floor((bb.minz - z0 - blend) / step));
      const maxJ = Math.min(nz - 1, Math.ceil((bb.maxz - z0 + blend) / step));
      for (let iz = minJ; iz <= maxJ; iz++) {
        for (let ix = minI; ix <= maxI; ix++) {
          const x = x0 + ix * step;
          const z = z0 + iz * step;
          if (polyContains(poly, x, z)) {
            g[iz * nx + ix] = pad;
          } else {
            const d = Math.sqrt(polyClosestOnBoundary(poly, x, z).d2);
            if (d < blend) {
              g[iz * nx + ix] = lerp(pad, g[iz * nx + ix], smoothstep(0, blend, d));
            }
          }
        }
      }
    };
    for (const p of plazaPolys) flattenPoly(p, 5);
    for (const f of fieldPolys) flattenPoly(f, 6);

    // 6. Compute level foundation padY for every building (lowest terrain vertex under footprint -> zero floating!)
    // For Teaching 3, grade the ground up to its finished floor datum smoothly so no hidden plinth shows.
    for (const b of buildings) {
      const bb = b.bbox;
      const isTeach3 = b.id === 'teach3a' || b.id === 'teach3b' || b.id === 'teach3c';
      let minH = Infinity;
      let maxH = -Infinity;
      for (const [px, pz] of b.polygon) {
        const h = this.heightAt(px, pz);
        if (h < minH) minH = h;
        if (h > maxH) maxH = h;
      }
      const centerH = this.heightAt(bb.cx, bb.cz);
      minH = Math.min(minH, centerH);
      maxH = Math.max(maxH, centerH);

      if (isTeach3 || b.hasInterior) {
        // Level terrain smoothly to the building pad so entrance thresholds meet ground cleanly
        const targetPad = isTeach3 ? maxH : centerH;
        b.baseY = targetPad;
        const padBlend = 8;
        const minI = Math.max(0, Math.floor((bb.minx - x0 - padBlend) / step));
        const maxI = Math.min(nx - 1, Math.ceil((bb.maxx - x0 + padBlend) / step));
        const minJ = Math.max(0, Math.floor((bb.minz - z0 - padBlend) / step));
        const maxJ = Math.min(nz - 1, Math.ceil((bb.maxz - z0 + padBlend) / step));
        for (let iz = minJ; iz <= maxJ; iz++) {
          for (let ix = minI; ix <= maxI; ix++) {
            const x = x0 + ix * step;
            const z = z0 + iz * step;
            if (polyContains(b.polygon, x, z)) {
              g[iz * nx + ix] = targetPad;
            } else {
              const d = Math.sqrt(polyClosestOnBoundary(b.polygon, x, z).d2);
              if (d < padBlend) {
                g[iz * nx + ix] = lerp(targetPad, g[iz * nx + ix], smoothstep(0, padBlend, d));
              }
            }
          }
        }
      } else {
        b.baseY = minH;
      }
    }

    // 7. Build Jinzhai Road 380m Underpass FIRST so we know open approach cut cells
    this.buildJinzhaiUnderpass(materials, physics);

    // 8. Build Mid Campus AI Hill (+6m) adjacent to tunnel portal
    this.buildMidAiHill(materials, physics);

    // 9. Build stylized anime terrain mesh (cutting out open tunnel approaches) + Rapier trimesh collider
    this.buildTerrainMesh(roadPolys, waterPolys, materials, physics);
  }

  private applyWestGrade(
    westGrade: WestGradeData,
    waterPolys: Array<{ id: string; name: string; polygon: Point2[] }>,
    roadPolys: Array<{ name: string; polygon: Point2[] }>,
  ): void {
    const rawStr = atob(westGrade.cm);
    const lift = new Float32Array(this.heightGrid.length);
    const { gridNX: nx, gridNZ: nz, gridStep: step, originX: x0, originZ: z0 } = this;

    for (let j = 0; j < westGrade.h; j++) {
      for (let i = 0; i < westGrade.w; i++) {
        const k = 2 * (j * westGrade.w + i);
        const cm = rawStr.charCodeAt(k) + 256 * rawStr.charCodeAt(k + 1);
        const gi = westGrade.i + i;
        const gj = westGrade.j + j;
        if (gi >= 0 && gi < nx && gj >= 0 && gj < nz) {
          lift[gj * nx + gi] = cm / 100;
        }
      }
    }

    // Protect Feixi Road cross-section so it slopes smoothly without twisting
    const feixi = roadPolys.find((r) => r.name.includes('肥西路'));
    if (feixi) {
      const bb = polyBBox(feixi.polygon);
      const minI = Math.max(0, Math.floor((bb.minx - x0 - 6 * step) / step));
      const maxI = Math.min(nx - 1, Math.ceil((bb.maxx - x0 + 6 * step) / step));
      const minJ = Math.max(0, Math.floor((bb.minz - z0 - 6 * step) / step));
      const maxJ = Math.min(nz - 1, Math.ceil((bb.maxz - z0 + 6 * step) / step));
      for (let iz = minJ; iz <= maxJ; iz++) {
        for (let ix = minI; ix <= maxI; ix++) {
          const x = x0 + ix * step;
          const z = z0 + iz * step;
          const d = polyContains(feixi.polygon, x, z)
            ? 0
            : Math.sqrt(polyClosestOnBoundary(feixi.polygon, x, z).d2);
          if (d < 6 * step) {
            const factor = smoothstep(1.5 * step, 6 * step, d);
            lift[iz * nx + ix] *= factor;
          }
        }
      }
    }

    // Raise west water bodies uniformly so lake surfaces stay level
    for (const w of waterPolys) {
      const bb = polyBBox(w.polygon);
      const ix = clamp(Math.round((bb.cx - x0) / step), 0, nx - 1);
      const iz = clamp(Math.round((bb.cz - z0) / step), 0, nz - 1);
      const dz = lift[iz * nx + ix];
      if (dz > 0.05) {
        this.waterLevels.set(w.id, (this.waterLevels.get(w.id) ?? 0) + dz);
      }
    }

    for (let k = 0; k < lift.length; k++) {
      this.heightGrid[k] += lift[k];
    }
  }

  private applyEastSlope(
    waterPolys: Array<{ id: string; name: string; polygon: Point2[] }>,
  ): void {
    // Simplified smooth SW-high / NE-low relief for East Campus NE sector
    const ringPx: Point2[] = [
      [1260, 331], [1260, 388], [1255, 437], [1264, 553], [1273, 636],
      [1337, 638], [1348, 735], [1354, 821], [1458, 822], [1456, 321],
    ];
    const dot = (x: number, y: number) => 0.38 * x - 0.92 * y;
    const lo = Math.min(...ringPx.map(([x, y]) => dot(x, y)));
    const hi = Math.max(...ringPx.map(([x, y]) => dot(x, y)));
    const { gridNX: nx, gridNZ: nz, gridStep: step, originX: x0, originZ: z0 } = this;

    const evalEastDelta = (px: number, py: number): number => {
      if (px < 1200 || px > 1500 || py < 280 || py > 880) return 0;
      const inside = polyContains(ringPx, px, py);
      const cp = polyClosestOnBoundary(ringPx, px, py);
      const distM = Math.sqrt(cp.d2) * METERS_PER_PX;
      const a = inside ? px : cp.x;
      const b = inside ? py : cp.z;
      const val = -7.5 * clamp((dot(a, b) - lo) / (hi - lo), 0, 1);
      return inside ? val : val * (1 - smoothstep(0, 48, distM));
    };

    for (let iz = 0; iz < nz; iz++) {
      const z = z0 + iz * step;
      const py = z / METERS_PER_PX + 640;
      if (py < 280 || py > 880) continue;
      for (let ix = 0; ix < nx; ix++) {
        const x = x0 + ix * step;
        const px = x / METERS_PER_PX + 787;
        if (px < 1200 || px > 1500) continue;
        this.heightGrid[iz * nx + ix] += evalEastDelta(px, py);
      }
    }

    for (const w of waterPolys) {
      const bb = polyBBox(w.polygon);
      const px = bb.cx / METERS_PER_PX + 787;
      const py = bb.cz / METERS_PER_PX + 640;
      const dz = evalEastDelta(px, py);
      if (Math.abs(dz) > 0.05) {
        this.waterLevels.set(w.id, (this.waterLevels.get(w.id) ?? 0) + dz);
      }
    }
  }

  /**
   * Builds the 380m x 14.5m x 4.0m Jinzhai Road rectangular underpass connecting Mid & East Campus.
   * Registered from the exact reference centerline in 03d_tunnel.js.
   */
  private buildJinzhaiUnderpass(materials: ToonMaterials, physics: PhysicsWorld): void {
    const rawPts: Point2[] = [
      [96, 401], [141, 392], [355, 392], [391, 394.5], [452, 400], [482, 410.5],
      [505, 423], [541, 449], [580, 475], [617, 495], [650, 507], [680, 515],
      [715, 521], [733, 522], [808, 522], [825, 518], [856, 505], [896, 486],
      [927, 475], [954, 469], [996, 463], [1034, 461],
    ];

    const curve = new THREE.CatmullRomCurve3(
      rawPts.map(
        ([x, y]) =>
          new THREE.Vector3(
            worldX(938.7699 + 0.2052342 * x + 0.000014 * y),
            0,
            worldZ(470.5881 + 0.0002015 * x + 0.2056143 * y),
          ),
      ),
      false,
      'centripetal',
    );
    curve.arcLengthDivisions = 1200;
    const totalLen = curve.getLength();
    const halfWidth = 7.25; // 14.5m total: 8.5m road + 2 x 3.0m sidewalks
    const segCount = Math.ceil(totalLen / 3.0);
    const coveredStart = totalLen * (3 / (rawPts.length - 1));
    const coveredEnd = totalLen * (12 / (rawPts.length - 1));

    const knots: number[] = [];
    for (let i = 0; i <= segCount; i++) knots.push((totalLen * i) / segCount);

    let hDeep = Infinity;
    for (const s of knots) {
      if (s >= coveredStart && s <= coveredEnd) {
        const p = curve.getPointAt(s / totalLen);
        hDeep = Math.min(hDeep, this.heightAt(p.x, p.z));
      }
    }
    hDeep -= 6.5;

    const sample = (s: number, t: number) => {
      const u = clamp(s / totalLen, 0, 1);
      const pt = curve.getPointAt(u);
      const tan = curve.getTangentAt(u);
      const nx = -tan.z;
      const nz = tan.x;
      const x = pt.x + t * nx;
      const z = pt.z + t * nz;
      const grade = this.heightAt(x, z);
      const covered = s >= coveredStart && s <= coveredEnd;
      const ramp = smoothstep(0, 1, Math.min(s / coveredStart, (totalLen - s) / (totalLen - coveredEnd), 1));
      const roadFloor = lerp(grade, hDeep, ramp);
      const curb = 0.14 * smoothstep(0, 2.5, Math.min(s, totalLen - s));
      const floor = roadFloor + (Math.abs(t) > 4.25 ? curb : 0);
      const roof = covered ? roadFloor + 4.0 : grade;
      return { x, z, floor, roadFloor, roof, grade, covered };
    };

    const roadVerts: number[] = [];
    const walkVerts: number[] = [];
    const wallVerts: number[] = [];
    const allColliderVerts: number[] = [];

    const pushQuad = (arr: number[], a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number]) => {
      arr.push(...a, ...b, ...c, ...a, ...c, ...d);
      allColliderVerts.push(...a, ...b, ...c, ...a, ...c, ...d);
    };

    for (let i = 0; i < knots.length - 1; i++) {
      const s0 = knots[i];
      const s1 = knots[i + 1];
      const covered = sample((s0 + s1) * 0.5, 0).covered;
      const p0 = [-halfWidth, -4.25, 4.25, halfWidth].map((t) => sample(s0, t));
      const p1 = [-halfWidth, -4.25, 4.25, halfWidth].map((t) => sample(s1, t));

      // Roadway & sidewalks
      for (let j = 0; j < 3; j++) {
        const target = j === 1 ? roadVerts : walkVerts;
        const a: [number, number, number] = [p0[j].x, p0[j].floor, p0[j].z];
        const b: [number, number, number] = [p0[j + 1].x, p0[j + 1].floor, p0[j + 1].z];
        const c: [number, number, number] = [p1[j + 1].x, p1[j + 1].floor, p1[j + 1].z];
        const d: [number, number, number] = [p1[j].x, p1[j].floor, p1[j].z];
        pushQuad(target, a, b, c, d);
      }

      // Open approach cut cell (so ground terrain doesn't block tunnel entrances)
      if (!covered) {
        const poly: Point2[] = [
          [p0[0].x, p0[0].z],
          [p1[0].x, p1[0].z],
          [p1[3].x, p1[3].z],
          [p0[3].x, p0[3].z],
        ];
        const bb = polyBBox(poly);
        this.openCutRects.push({ poly, minx: bb.minx, maxx: bb.maxx, minz: bb.minz, maxz: bb.maxz });
      }

      // Retaining / tunnel side walls
      for (const [a0, a1] of [
        [p0[0], p1[0]],
        [p0[3], p1[3]],
      ]) {
        const top0 = covered ? a0.roof : Math.max(a0.floor + 0.5, a0.grade + 0.35);
        const top1 = covered ? a1.roof : Math.max(a1.floor + 0.5, a1.grade + 0.35);
        pushQuad(
          wallVerts,
          [a0.x, a0.floor, a0.z],
          [a1.x, a1.floor, a1.z],
          [a1.x, top1, a1.z],
          [a0.x, top0, a0.z],
        );
      }

      // Rectangular flat ceiling in covered middle section
      if (covered) {
        pushQuad(
          wallVerts,
          [p0[0].x, p0[0].roof, p0[0].z],
          [p0[3].x, p0[3].roof, p0[3].z],
          [p1[3].x, p1[3].roof, p1[3].z],
          [p1[0].x, p1[0].roof, p1[0].z],
        );
      }
    }

    const addPart = (verts: number[], color: number, outline = false) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, materials.getToon(color, { doubleSide: true }));
      mesh.receiveShadow = true;
      if (outline) materials.addOutline(mesh, 32);
      this.group.add(mesh);
    };

    addPart(roadVerts, ANIME_PALETTE.roadAsphalt, false);
    addPart(walkVerts, ANIME_PALETTE.sidewalk, false);
    addPart(wallVerts, 0xe7dfd1, true);

    // Register full underpass trimesh collider in Rapier3D
    const colVerts = new Float32Array(allColliderVerts);
    const colIdx = new Uint32Array(colVerts.length / 3);
    for (let i = 0; i < colIdx.length; i++) colIdx[i] = i;
    physics.addTrimeshCollider(colVerts, colIdx);

    const midPt = sample((coveredStart + coveredEnd) * 0.5, 0);
    const westPt = sample(12, 0);
    const eastPt = sample(totalLen - 12, 0);
    this.underpass = {
      centerMid: new THREE.Vector3(midPt.x, midPt.floor + 0.1, midPt.z),
      westPortal: new THREE.Vector3(westPt.x, westPt.floor + 0.1, westPt.z),
      eastPortal: new THREE.Vector3(eastPt.x, eastPt.floor + 0.1, eastPt.z),
      length: totalLen,
    };
  }

  private buildMidAiHill(materials: ToonMaterials, physics: PhysicsWorld): void {
    // Mid Campus AI Center hill (+6m knoll) using approved local polygon registration
    const yellowLocal: Point2[] = [
      [613, 570], [624, 563], [655, 562], [675, 568], [681, 577],
      [696, 582], [703, 592], [686, 601], [669, 645], [654, 651],
      [633, 643], [622, 644], [612, 639],
    ];
    const reg = ([u, v]: Point2): Point2 => [
      895.603346 + 0.201783731 * u + 0.000005449 * v,
      433.675913 - 0.000005449 * u + 0.201783731 * v,
    ];
    const aiPoly = transformPolygon(yellowLocal.map(reg));
    const bb = polyBBox(aiPoly);
    const baseY = this.heightAt(bb.cx, bb.cz);

    // Subtle green anime mound under AI Center
    const hillGeo = new THREE.CylinderGeometry(Math.max(bb.w, bb.d) * 0.65, Math.max(bb.w, bb.d) * 1.45, 5.2, 18);
    const hillMesh = new THREE.Mesh(hillGeo, materials.getToon(ANIME_PALETTE.grassLight));
    hillMesh.position.set(bb.cx, baseY + 2.4, bb.cz);
    hillMesh.receiveShadow = true;
    materials.addOutline(hillMesh, 38, materials.inkSoftColor);
    this.group.add(hillMesh);

    // AI Center pavilion on crest
    const shape = new THREE.Shape();
    aiPoly.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x - bb.cx, -(z - bb.cz)) : shape.lineTo(x - bb.cx, -(z - bb.cz))));
    shape.closePath();
    const bGeo = new THREE.ExtrudeGeometry(shape, { depth: 8.45, bevelEnabled: false });
    bGeo.rotateX(-Math.PI / 2);
    const bMesh = new THREE.Mesh(bGeo, materials.getToon(0xd7dfd8));
    bMesh.position.set(bb.cx, baseY + 5.0, bb.cz);
    bMesh.castShadow = true;
    bMesh.receiveShadow = true;
    materials.addOutline(bMesh, 24);
    this.group.add(bMesh);

    physics.addBoxCollider(bb.cx, baseY + 5.0 + 4.2, bb.cz, bb.w * 0.48, 4.2, bb.d * 0.48);
  }

  private buildTerrainMesh(
    roadPolys: Array<{ name: string; polygon: Point2[] }>,
    waterPolys: Array<{ id: string; name: string; polygon: Point2[] }>,
    materials: ToonMaterials,
    physics: PhysicsWorld,
  ): void {
    // Subsample step by 2 for crisp yet lightweight terrain (~315 x 256 grid -> ~160k tris, fast in WebGL & Rapier)
    const stride = 2;
    const vxCount = Math.floor((this.gridNX - 1) / stride) + 1;
    const vzCount = Math.floor((this.gridNZ - 1) / stride) + 1;
    const positions = new Float32Array(vxCount * vzCount * 3);
    const colors = new Float32Array(vxCount * vzCount * 3);
    const uvs = new Float32Array(vxCount * vzCount * 2);

    const grassCol = new THREE.Color(ANIME_PALETTE.grass);
    const campusCol = new THREE.Color(0xcfd9b2);
    const roadCol = new THREE.Color(ANIME_PALETTE.roadAsphalt);
    const sandCol = new THREE.Color(0xd5c9a8);

    const roadBBoxes = roadPolys.map((r) => ({ poly: r.polygon, bb: polyBBox(r.polygon) }));
    const waterBBoxes = waterPolys.map((w) => ({ poly: w.polygon, bb: polyBBox(w.polygon) }));

    for (let j = 0; j < vzCount; j++) {
      const gj = Math.min(this.gridNZ - 1, j * stride);
      const z = this.originZ + gj * this.gridStep;
      for (let i = 0; i < vxCount; i++) {
        const gi = Math.min(this.gridNX - 1, i * stride);
        const x = this.originX + gi * this.gridStep;
        const y = this.heightGrid[gj * this.gridNX + gi];

        const idx = (j * vxCount + i) * 3;
        positions[idx] = x;
        positions[idx + 1] = y;
        positions[idx + 2] = z;

        const uvIdx = (j * vxCount + i) * 2;
        uvs[uvIdx] = (x - this.originX) / WORLD_WIDTH_M;
        uvs[uvIdx + 1] = (z - this.originZ) / WORLD_DEPTH_M;

        // Anime vertex-colored terrain
        let col = grassCol;
        let isRoad = false;
        for (const r of roadBBoxes) {
          if (x >= r.bb.minx && x <= r.bb.maxx && z >= r.bb.minz && z <= r.bb.maxz && polyContains(r.poly, x, z)) {
            isRoad = true;
            break;
          }
        }
        if (isRoad) {
          col = roadCol;
        } else {
          let isWater = false;
          for (const w of waterBBoxes) {
            if (x >= w.bb.minx && x <= w.bb.maxx && z >= w.bb.minz && z <= w.bb.maxz && polyContains(w.poly, x, z)) {
              isWater = true;
              break;
            }
          }
          if (isWater) {
            col = sandCol;
          } else {
            // Subtle anime grass checkerboard/patch variation
            const patch = Math.sin(x * 0.015) * Math.cos(z * 0.015);
            col = patch > 0.25 ? grassCol : campusCol;
          }
        }
        colors[idx] = col.r;
        colors[idx + 1] = col.g;
        colors[idx + 2] = col.b;
      }
    }

    const indices: number[] = [];
    const isCutCell = (cx: number, cz: number): boolean => {
      for (const r of this.openCutRects) {
        if (cx >= r.minx - 2 && cx <= r.maxx + 2 && cz >= r.minz - 2 && cz <= r.maxz + 2) {
          if (polyContains(r.poly, cx, cz)) return true;
        }
      }
      return false;
    };

    for (let j = 0; j < vzCount - 1; j++) {
      for (let i = 0; i < vxCount - 1; i++) {
        const a = j * vxCount + i;
        const b = a + 1;
        const c = a + vxCount;
        const d = c + 1;
        const cx = (positions[a * 3] + positions[d * 3]) * 0.5;
        const cz = (positions[a * 3 + 2] + positions[d * 3 + 2]) * 0.5;
        if (isCutCell(cx, cz)) continue;
        indices.push(a, c, b, b, c, d);
      }
    }

    const idxArray = new Uint32Array(indices);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(idxArray, 1));
    geo.computeVertexNormals();

    const mat = materials.getTexturedToon('animeGrass', 120, 100, 0xffffff).clone();
    mat.vertexColors = true;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = 'campus-ground-mesh';
    this.group.add(mesh);

    // Register exact ground trimesh into Rapier3D physics
    physics.addTrimeshCollider(positions, idxArray);
  }

  heightAt(x: number, z: number): number {
    const fx = (x - this.originX) / this.gridStep;
    const fz = (z - this.originZ) / this.gridStep;
    const ix = clamp(Math.floor(fx), 0, this.gridNX - 2);
    const iz = clamp(Math.floor(fz), 0, this.gridNZ - 2);
    const tx = clamp(fx - ix, 0, 1);
    const tz = clamp(fz - iz, 0, 1);
    const g = this.heightGrid;
    const h00 = g[iz * this.gridNX + ix];
    const h10 = g[iz * this.gridNX + ix + 1];
    const h01 = g[(iz + 1) * this.gridNX + ix];
    const h11 = g[(iz + 1) * this.gridNX + ix + 1];
    return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz);
  }
}

export function normalizeRawFeatures(features: RawPolygonFeature[] | undefined): Array<{ id: string; name: string; polygon: Point2[] }> {
  return (features ?? [])
    .filter((f) => Array.isArray(f.polygon) && f.polygon.length >= 3)
    .map((f) => ({
      id: f.id,
      name: f.name ?? f.id,
      polygon: transformPolygon(f.polygon),
    }));
}
