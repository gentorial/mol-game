import * as THREE from 'three';
import type {
  BuildingInstance,
  CampusMapData,
  OsmRoadsData,
  Point2,
  RawPolygonFeature,
  WestGradeData,
} from '@/types/world';
import type { HighPolyModelMap } from '@/world/AssetLoader';
import {
  K_SCALE,
  WORLD_DEPTH_M,
  WORLD_WIDTH_M,
  clamp,
  lerp,
  polyBBox,
  polyClosestOnBoundary,
  polyContains,
  smoothstep,
  transformPolygon,
} from '@/world/CoordinateSystem';
import { ANIME_PALETTE, ToonMaterials } from '@/render/ToonMaterials';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';
import { createSolidPrismGeometry, MUNICIPAL_ROAD_CORRIDORS } from '@/world/PolygonGeometry';

export interface UnderpassInfo {
  centerMid: THREE.Vector3;
  westPortal: THREE.Vector3;
  eastPortal: THREE.Vector3;
  length: number;
}

/**
 * USTC 3-Campus Real-GPS Terrain Heightfield + Yexi Lake & Island + Mid AI@USTC Hill
 * + Real OSM Jinzhai Road Underpass + 4096x3072 Real OSM Road & Campus Ground Texture
 * (with 0.000mm Three.js / Rapier3D mesh-surface placement parity!).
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

  private openCutZones: Array<{
    sx: number;
    sz: number;
    ux: number;
    uz: number;
    nx: number;
    nz: number;
    len: number;
    halfWidth: number;
    minx: number;
    maxx: number;
    minz: number;
    maxz: number;
  }> = [];
  private readonly meshStride = 2;
  private useMeshGrid = false;

  private isPointInOpenCut(x: number, z: number, padW = 0, padStart = 0, padEnd = 0): boolean {
    for (const c of this.openCutZones) {
      const m = Math.max(Math.abs(padW), Math.abs(padStart), Math.abs(padEnd)) + 2.0;
      if (x < c.minx - m || x > c.maxx + m || z < c.minz - m || z > c.maxz + m) continue;
      const dx = x - c.sx;
      const dz = z - c.sz;
      const s = dx * c.ux + dz * c.uz;
      const t = dx * c.nx + dz * c.nz;
      if (s >= 0.8 - padStart && s <= c.len - 0.15 + padEnd && Math.abs(t) <= c.halfWidth + padW) {
        return true;
      }
    }
    return false;
  }

  isInUnderpassCut(x: number, z: number, pad = 2.0): boolean {
    return this.isPointInOpenCut(x, z, pad, pad, pad);
  }

  constructor() {
    this.heightGrid = new Float32Array(this.gridNX * this.gridNZ);
    this.group.name = 'campus-terrain';
  }

  private rawBaseHeight(x: number, z: number): number {
    // Gentle, authentic Hefei USTC micro-relief:
    // West Campus slightly higher (+0.6m) across Feixi Rd, East Campus very gentle central rise (+0.4m).
    const westLift = 0.55 * (1 - smoothstep(-300, -245, x)) * (1 - smoothstep(230, 310, z));
    const eastCenter =
      0.45 *
      Math.exp(-Math.pow((x - 630) / 260, 2)) *
      Math.exp(-Math.pow((z + 80) / 240, 2));
    return westLift + eastCenter;
  }

  build(
    buildings: BuildingInstance[],
    waterPolys: Array<{ id: string; name: string; polygon: Point2[] }>,
    roadPolys: Array<{ name: string; polygon: Point2[] }>,
    plazaPolys: Point2[][],
    fieldPolys: Array<{ id: string; name: string; polygon: Point2[] }>,
    _westGrade: WestGradeData,
    materials: ToonMaterials,
    physics: PhysicsWorld,
    campusMeta?: CampusMapData['meta'],
    osmRoads?: OsmRoadsData,
    models?: HighPolyModelMap,
  ): void {
    void roadPolys;
    const { gridNX: nx, gridNZ: nz, gridStep: step, originX: x0, originZ: z0, heightGrid: g } = this;

    // 1. Base elevation
    for (let iz = 0; iz < nz; iz++) {
      const z = z0 + iz * step;
      for (let ix = 0; ix < nx; ix++) {
        g[iz * nx + ix] = this.rawBaseHeight(x0 + ix * step, z);
      }
    }

    // 2. Water beds (depressed ~3.4m below bank) + Real OSM Yexi Lake Central Island!
    const islandCenter: Point2 = campusMeta?.yexi_island_center ?? [-665.4, -279.8];
    const islandPoly: Point2[] | undefined = campusMeta?.yexi_island_poly;
    for (const w of waterPolys) {
      if (w.polygon.length < 3) continue;
      const bb = polyBBox(w.polygon);
      const bank = this.rawBaseHeight(bb.cx, bb.cz);
      const isYexi = w.id === 'water_yexi' || w.name.includes('也西湖');
      const level = bank - (isYexi ? 0.55 : 0.25);
      this.waterLevels.set(w.id, level);
      const bottom = level - 3.4;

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
            g[iz * nx + ix] = lerp(level, bottom, smoothstep(0, 7, d));
          }
        }
      }

      // Real OSM Yexi Lake Central Island dome rising cleanly out of Yexi Lake!
      if (isYexi) {
        const ibb = islandPoly ? polyBBox(islandPoly) : { cx: islandCenter[0], cz: islandCenter[1], w: 32, d: 24 };
        const rx = Math.max(14, ibb.w * 0.62);
        const rz = Math.max(12, ibb.d * 0.62);
        const peak = bank + 2.4;
        const i0 = Math.max(0, Math.floor((ibb.cx - rx * 1.7 - x0) / step));
        const i1 = Math.min(nx - 1, Math.ceil((ibb.cx + rx * 1.7 - x0) / step));
        const j0 = Math.max(0, Math.floor((ibb.cz - rz * 1.7 - z0) / step));
        const j1 = Math.min(nz - 1, Math.ceil((ibb.cz + rz * 1.7 - z0) / step));
        for (let iz = j0; iz <= j1; iz++) {
          for (let ix = i0; ix <= i1; ix++) {
            const x = x0 + ix * step;
            const z = z0 + iz * step;
            const q = Math.hypot((x - ibb.cx) / rx, (z - ibb.cz) / rz);
            if (q < 1.45) {
              const dome = Math.cos((q / 1.45) * Math.PI * 0.5);
              g[iz * nx + ix] = Math.max(g[iz * nx + ix], lerp(bottom, peak, dome * dome));
            }
          }
        }
      }
    }

    // 3. Flatten plazas and athletic fields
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
    for (const f of fieldPolys) flattenPoly(f.polygon, 6);

    // 3b. Integrate authentic +6.5m Mid Campus AI@USTC Hill & twin uphill side-path embankments BEFORE building pads!
    const aiHillMeta = this.applyMidAiHillGrade(buildings, campusMeta);

    // 4. Compute level foundation padY for every building (ZERO grass bleeding through any 1F floor!)
    const t3abMax = buildings
      .filter((b) => b.id === 'teach3a' || b.id === 'teach3b')
      .reduce((acc, b) => {
        let m = Math.max(acc, this.heightAt(b.bbox.cx, b.bbox.cz));
        for (const [px, pz] of b.polygon) m = Math.max(m, this.heightAt(px, pz));
        return m;
      }, -Infinity);

    for (const b of buildings) {
      const bb = b.bbox;
      const isTeach3AB = b.id === 'teach3a' || b.id === 'teach3b';
      const isTeach3 = isTeach3AB || b.id === 'teach3c';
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
        const groundDatum = isTeach3AB ? t3abMax : isTeach3 ? maxH : Math.max(centerH, maxH - 0.12);
        b.baseY = groundDatum + 0.42;
        const interiorDepression = groundDatum - 0.22;
        const padBlend = 8.0;
        const minI = Math.max(0, Math.floor((bb.minx - x0 - padBlend) / step));
        const maxI = Math.min(nx - 1, Math.ceil((bb.maxx - x0 + padBlend) / step));
        const minJ = Math.max(0, Math.floor((bb.minz - z0 - padBlend) / step));
        const maxJ = Math.min(nz - 1, Math.ceil((bb.maxz - z0 + padBlend) / step));
        for (let iz = minJ; iz <= maxJ; iz++) {
          for (let ix = minI; ix <= maxI; ix++) {
            const x = x0 + ix * step;
            const z = z0 + iz * step;
            if (polyContains(b.polygon, x, z)) {
              g[iz * nx + ix] = Math.min(g[iz * nx + ix], interiorDepression);
            } else {
              const d = Math.sqrt(polyClosestOnBoundary(b.polygon, x, z).d2);
              if (d < 2.2) {
                g[iz * nx + ix] = lerp(interiorDepression, groundDatum, d / 2.2);
              } else if (d < padBlend) {
                g[iz * nx + ix] = lerp(groundDatum, g[iz * nx + ix], smoothstep(2.2, padBlend, d));
              }
            }
          }
        }
      } else {
        b.baseY = minH;
      }
    }

    // 5. Build Real OSM Jinzhai Road Underpass FIRST so we know exact open approach cut zones
    this.buildJinzhaiUnderpass(campusMeta, materials, physics);

    // 6. Build 4096x3072 anime terrain mesh with watertight 8x8 (1.18m) local subdivided cut around BOTH ramps!
    this.buildTerrainMesh(buildings, waterPolys, plazaPolys, fieldPolys, campusMeta, osmRoads, materials, physics);

    // 7. Lock heightAt() to sample the EXACT rendered & collided mesh (0.000mm parity!)
    this.useMeshGrid = true;

    // 8. Build architectural Mid Campus AI@USTC Pavilion seated cleanly on the +6.5m hilltop crest right above the West portal!
    this.buildMidAiHillPavilion(aiHillMeta, materials, physics, models);
  }

  /**
   * Builds the authentic Real-OSM Jinzhai Road Underpass (金寨路下穿通道):
   *  - Straight West open ramp departing 科学大道 [287, -191.4] -> [332.5, -192.4] right between the two real OSM uphill side paths!
   *  - Covered underground tunnel box passing beneath the +6.5m AI@USTC Hill & flat Jinzhai Road [332.5,-192.4] -> [420.4,-153.5]
   *  - Straight East open ramp emerging onto East Campus [420.4,-153.5] -> [462.5,-163.8]
   *  - Solid watertight portal headwalls + 1.6m coping caps + sloped tubular handrails (ZERO sky holes, ZERO sawtooth!)
   */
  private buildJinzhaiUnderpass(
    _campusMeta: CampusMapData['meta'] | undefined,
    materials: ToonMaterials,
    physics: PhysicsWorld,
  ): void {
    const W0: Point2 = [287.0, -191.4];
    const W1: Point2 = [332.5, -192.4];
    const E0: Point2 = [420.4, -153.5];
    const E1: Point2 = [462.5, -163.8];

    const halfWidth = 3.9; // Authentic 7.8m USTC campus bike/pedestrian tunnel (leaves generous space for BOTH uphill side paths!)
    const roadHalf = 2.65;
    const hDeep = -4.6;
    const clearHeight = 4.25; // Ceiling at -0.35m (safely below flat 0.0m Jinzhai Road & +6.5m AI@USTC Hill!)

    interface TunnelStation {
      x: number;
      z: number;
      ux: number;
      uz: number;
      nx: number;
      nz: number;
      s: number;
      covered: boolean;
      rampFactor: number; // 0 = flush with surface, 1 = full underground depth hDeep
    }

    const stations: TunnelStation[] = [];
    const pushLinearSeg = (a: Point2, b: Point2, nSteps: number, covered: boolean, isWestRamp: boolean) => {
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      const nx = -uz;
      const nz = ux;
      const sBase = stations.length > 0 ? stations[stations.length - 1].s : 0;
      const startK = stations.length > 0 ? 1 : 0;
      for (let k = startK; k <= nSteps; k++) {
        const u = k / nSteps;
        const rampFactor = covered ? 1.0 : isWestRamp ? smoothstep(0, 1, u) : smoothstep(0, 1, 1 - u);
        stations.push({
          x: a[0] + dx * u,
          z: a[1] + dz * u,
          ux,
          uz,
          nx,
          nz,
          s: sBase + len * u,
          covered,
          rampFactor,
        });
      }
      return { sx: a[0], sz: a[1], ux, uz, nx, nz, len };
    };

    // 1. Straight West Open Approach Ramp (12 segments)
    const westSeg = pushLinearSeg(W0, W1, 12, false, true);
    const westPortalIdx = stations.length - 1;

    // 2. Covered Underground Tunnel smoothly following real OSM way/264872429 under AI@USTC Hill & Jinzhai Road
    const buriedCurve = new THREE.CatmullRomCurve3(
      [
        W1,
        [346.5, -186.4],
        [365.0, -176.8],
        [396.5, -158.7],
        [410.3, -153.9],
        E0,
      ].map(([x, z]) => new THREE.Vector3(x, 0, z)),
    );
    const buriedSteps = 22;
    const buriedLen = buriedCurve.getLength();
    const sBuriedBase = stations[stations.length - 1].s;
    for (let k = 1; k <= buriedSteps; k++) {
      const u = k / buriedSteps;
      const pt = buriedCurve.getPointAt(u);
      const tan = buriedCurve.getTangentAt(u).normalize();
      stations.push({
        x: pt.x,
        z: pt.z,
        ux: tan.x,
        uz: tan.z,
        nx: -tan.z,
        nz: tan.x,
        s: sBuriedBase + buriedLen * u,
        covered: true,
        rampFactor: 1.0,
      });
    }
    const eastPortalIdx = stations.length - 1;

    // 3. Straight East Open Exit Ramp (12 segments)
    const eastSeg = pushLinearSeg(E0, E1, 12, false, false);
    const totalLen = stations[stations.length - 1].s;

    // Register exact open-cut descriptors for 1.18m fine subdivided terrain mesh & tree/bike clearance
    this.openCutZones = [];
    for (const seg of [westSeg, eastSeg]) {
      const corners: Point2[] = [
        [seg.sx - seg.nx * halfWidth, seg.sz - seg.nz * halfWidth],
        [seg.sx + seg.nx * halfWidth, seg.sz + seg.nz * halfWidth],
        [seg.sx + seg.ux * seg.len + seg.nx * halfWidth, seg.sz + seg.uz * seg.len + seg.nz * halfWidth],
        [seg.sx + seg.ux * seg.len - seg.nx * halfWidth, seg.sz + seg.uz * seg.len - seg.nz * halfWidth],
      ];
      const bb = polyBBox(corners);
      this.openCutZones.push({
        ...seg,
        halfWidth,
        minx: bb.minx,
        maxx: bb.maxx,
        minz: bb.minz,
        maxz: bb.maxz,
      });
    }

    const w0Grade = this.heightAt(W0[0], W0[1]);
    const e1Grade = this.heightAt(E1[0], E1[1]);
    const sampleStation = (st: TunnelStation, t: number) => {
      const x = st.x + st.nx * t;
      const z = st.z + st.nz * t;
      const grade = this.heightAt(x, z);
      const endGrade = st.s < totalLen * 0.5 ? w0Grade : e1Grade;
      const roadFloor = lerp(endGrade + 0.04, hDeep, st.rampFactor);
      const curb = 0.14 * smoothstep(0, 3.0, Math.min(st.s, totalLen - st.s));
      const floor = roadFloor + (Math.abs(t) > roadHalf ? curb : 0);
      const roof = roadFloor + clearHeight;
      return { x, z, floor, roadFloor, roof, grade };
    };

    const roadVerts: number[] = [];
    const walkVerts: number[] = [];
    const wallVerts: number[] = [];
    const copingVerts: number[] = [];
    const portalVerts: number[] = [];
    const ledVerts: number[] = [];
    const dashVerts: number[] = [];
    const allColliderVerts: number[] = [];

    const pushQuad = (
      arr: number[],
      a: [number, number, number],
      b: [number, number, number],
      c: [number, number, number],
      d: [number, number, number],
      collide = true,
    ) => {
      arr.push(...a, ...b, ...c, ...a, ...c, ...d);
      if (collide) allColliderVerts.push(...a, ...b, ...c, ...a, ...c, ...d);
    };

    const railPostGroup = new THREE.Group();
    railPostGroup.name = 'underpass-tubular-rails';
    const railMetalMat = materials.getToon(0x6d7a89);

    for (let i = 0; i < stations.length - 1; i++) {
      const st0 = stations[i];
      const st1 = stations[i + 1];
      const isCoveredSeg = i >= westPortalIdx && i < eastPortalIdx;
      const p0 = [-halfWidth, -roadHalf, roadHalf, halfWidth].map((t) => sampleStation(st0, t));
      const p1 = [-halfWidth, -roadHalf, roadHalf, halfWidth].map((t) => sampleStation(st1, t));

      for (let j = 0; j < 3; j++) {
        const target = j === 1 ? roadVerts : walkVerts;
        pushQuad(
          target,
          [p0[j].x, p0[j].floor, p0[j].z],
          [p0[j + 1].x, p0[j + 1].floor, p0[j + 1].z],
          [p1[j + 1].x, p1[j + 1].floor, p1[j + 1].z],
          [p1[j].x, p1[j].floor, p1[j].z],
        );
      }

      for (const [sideSign, a0, a1] of [
        [-1, p0[0], p1[0]],
        [1, p0[3], p1[3]],
      ] as const) {
        const cap0 = sampleStation(st0, sideSign * (halfWidth + 1.55));
        const cap1 = sampleStation(st1, sideSign * (halfWidth + 1.55));
        const top0 = isCoveredSeg ? a0.roof : Math.max(a0.floor + 0.35, Math.max(a0.grade, cap0.grade) + 0.24);
        const top1 = isCoveredSeg ? a1.roof : Math.max(a1.floor + 0.35, Math.max(a1.grade, cap1.grade) + 0.24);

        // Smooth architectural retaining wall inner face (skirted -0.28m below floor to eliminate any base sliver!)
        pushQuad(
          wallVerts,
          [a0.x, a0.floor - 0.28, a0.z],
          [a1.x, a1.floor - 0.28, a1.z],
          [a1.x, top1, a1.z],
          [a0.x, top0, a0.z],
        );

        if (!isCoveredSeg) {
          // Wide 1.6m light-granite coping cap overlapping intact 1.18m terrain cleanly (ZERO holes or sawtooth!)
          const in0 = sampleStation(st0, sideSign * (halfWidth - 0.08));
          const in1 = sampleStation(st1, sideSign * (halfWidth - 0.08));
          pushQuad(
            copingVerts,
            [in0.x, top0, in0.z],
            [in1.x, top1, in1.z],
            [cap1.x, top1, cap1.z],
            [cap0.x, top0, cap0.z],
          );
          // Deep outer retaining skirt burying 1.1m into the hillside embankment (100% watertight seal!)
          pushQuad(
            wallVerts,
            [cap0.x, Math.min(cap0.grade - 1.1, top0 - 1.1), cap0.z],
            [cap1.x, Math.min(cap1.grade - 1.1, top1 - 1.1), cap1.z],
            [cap1.x, top1, cap1.z],
            [cap0.x, top0, cap0.z],
            false,
          );

          // Properly sloped sleek metallic tubular handrail along the coping edge!
          const r0x = (in0.x + cap0.x) * 0.5;
          const r0z = (in0.z + cap0.z) * 0.5;
          const r1x = (in1.x + cap1.x) * 0.5;
          const r1z = (in1.z + cap1.z) * 0.5;
          const dxR = r1x - r0x;
          const dyR = top1 - top0;
          const dzR = r1z - r0z;
          const barLen = Math.hypot(dxR, dyR, dzR);
          const barDir = new THREE.Vector3(dxR, dyR, dzR).normalize();
          const barQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), barDir);
          for (const hOff of [0.96, 0.52]) {
            const bar = new THREE.Mesh(
              new THREE.BoxGeometry(barLen + 0.06, hOff > 0.7 ? 0.06 : 0.04, hOff > 0.7 ? 0.06 : 0.04),
              railMetalMat,
            );
            bar.position.set((r0x + r1x) * 0.5, (top0 + top1) * 0.5 + hOff, (r0z + r1z) * 0.5);
            bar.quaternion.copy(barQuat);
            railPostGroup.add(bar);
          }
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.98, 0.06), railMetalMat);
          post.position.set(r0x, top0 + 0.49, r0z);
          railPostGroup.add(post);
        }
      }

      // Crisp dashed centerline paint
      if (i % 2 === 0) {
        const c0L = sampleStation(st0, -0.11);
        const c0R = sampleStation(st0, 0.11);
        const c1L = sampleStation(st1, -0.11);
        const c1R = sampleStation(st1, 0.11);
        pushQuad(
          dashVerts,
          [c0L.x, c0L.floor + 0.03, c0L.z],
          [c0R.x, c0R.floor + 0.03, c0R.z],
          [c1R.x, c1R.floor + 0.03, c1R.z],
          [c1L.x, c1L.floor + 0.03, c1L.z],
          false,
        );
      }

      if (isCoveredSeg) {
        pushQuad(
          wallVerts,
          [p0[0].x, p0[0].roof, p0[0].z],
          [p0[3].x, p0[3].roof, p0[3].z],
          [p1[3].x, p1[3].roof, p1[3].z],
          [p1[0].x, p1[0].roof, p1[0].z],
        );
        for (const lt of [-1.8, 1.8]) {
          const l0a = sampleStation(st0, lt - 0.16);
          const l0b = sampleStation(st0, lt + 0.16);
          const l1a = sampleStation(st1, lt - 0.16);
          const l1b = sampleStation(st1, lt + 0.16);
          pushQuad(
            ledVerts,
            [l0a.x, l0a.roof - 0.06, l0a.z],
            [l0b.x, l0b.roof - 0.06, l0b.z],
            [l1b.x, l1b.roof - 0.06, l1b.z],
            [l1a.x, l1a.roof - 0.06, l1a.z],
            false,
          );
        }
      }
    }

    // SOLID ARCHITECTURAL CONCRETE PORTAL HEADWALLS AT BOTH WEST (UNDER AI@USTC HILL!) & EAST PORTALS
    const addPortalHeadwall = (st: TunnelStation, inwardDir: number, signTitle: string) => {
      const spanHalf = halfWidth + 2.1;
      const pL = sampleStation(st, -spanHalf);
      const pM = sampleStation(st, 0);
      const pR = sampleStation(st, spanHalf);
      const soffitY = pM.roof - 0.05;
      const topY = Math.max(pL.grade, pM.grade, pR.grade) + 0.34;
      const backX = st.ux * inwardDir * 3.2;
      const backZ = st.uz * inwardDir * 3.2;
      // Front portal concrete facade rising from tunnel soffit cleanly up to hilltop terrace parapet!
      pushQuad(
        portalVerts,
        [pL.x, soffitY, pL.z],
        [pR.x, soffitY, pR.z],
        [pR.x, topY, pR.z],
        [pL.x, topY, pL.z],
        true,
      );
      // Deep top terrace cap extending 3.2m back into the intact hilltop terrain (100% seals portal roof!)
      pushQuad(
        copingVerts,
        [pL.x, topY, pL.z],
        [pR.x, topY, pR.z],
        [pR.x + backX, topY, pR.z + backZ],
        [pL.x + backX, topY, pL.z + backZ],
        true,
      );
      // Left & right side return wing cheeks burying cleanly into the embankment
      for (const pSide of [pL, pR]) {
        pushQuad(
          portalVerts,
          [pSide.x, pM.floor - 0.5, pSide.z],
          [pSide.x + backX, pM.floor - 0.5, pSide.z + backZ],
          [pSide.x + backX, topY, pSide.z + backZ],
          [pSide.x, topY, pSide.z],
          false,
        );
      }
      // Protective top balustrade railing across the portal crest overlooking the descending ramp
      const yawPortal = Math.atan2(st.ux * -inwardDir, st.uz * -inwardDir);
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(spanHalf * 2, 0.08, 0.08), railMetalMat);
      topRail.position.set(pM.x, topY + 0.96, pM.z);
      topRail.rotation.y = yawPortal;
      railPostGroup.add(topRail);
      const midRail = new THREE.Mesh(new THREE.BoxGeometry(spanHalf * 2, 0.05, 0.05), railMetalMat);
      midRail.position.set(pM.x, topY + 0.50, pM.z);
      midRail.rotation.y = yawPortal;
      railPostGroup.add(midRail);
      for (let k = -3; k <= 3; k++) {
        const pk = sampleStation(st, (k / 3) * (spanHalf - 0.2));
        const pst = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.96, 0.06), railMetalMat);
        pst.position.set(pk.x, topY + 0.48, pk.z);
        railPostGroup.add(pst);
      }
      // Crisp dark-blue tunnel portal signage right above the opening
      if (typeof document !== 'undefined') {
        const cv = document.createElement('canvas');
        cv.width = 512;
        cv.height = 96;
        const ctx = cv.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#1f3a60';
          ctx.fillRect(0, 0, 512, 96);
          ctx.strokeStyle = '#d8e4f2';
          ctx.lineWidth = 4;
          ctx.strokeRect(4, 4, 504, 88);
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 34px "Microsoft YaHei", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(signTitle, 256, 50);
          const tex = new THREE.CanvasTexture(cv);
          tex.colorSpace = THREE.SRGBColorSpace;
          const sign = new THREE.Mesh(
            new THREE.PlaneGeometry(6.8, 1.25),
            new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
          );
          const faceOff = -inwardDir * 0.14;
          sign.position.set(pM.x + st.ux * faceOff, soffitY + 1.05, pM.z + st.uz * faceOff);
          sign.rotation.y = yawPortal;
          this.group.add(sign);
        }
      }
    };

    addPortalHeadwall(stations[westPortalIdx], 1, '金寨路下穿通道 · 中区 ⇄ 东区');
    addPortalHeadwall(stations[eastPortalIdx], -1, '金寨路下穿通道 · 东区 ⇄ 中区');

    const addPart = (verts: number[], color: number, outline = false, emissive?: number) => {
      if (verts.length < 9) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(
        geo,
        materials.getToon(color, {
          doubleSide: true,
          emissive,
          emissiveIntensity: emissive ? 0.85 : 0,
        }),
      );
      mesh.receiveShadow = true;
      if (outline) materials.addOutline(mesh, 32);
      this.group.add(mesh);
    };

    addPart(roadVerts, ANIME_PALETTE.roadAsphalt, false);
    addPart(walkVerts, ANIME_PALETTE.sidewalk, false);
    addPart(wallVerts, 0xe4ddd0, true);
    addPart(portalVerts, 0xddd6c9, true);
    addPart(copingVerts, 0xede8dc, true);
    addPart(dashVerts, 0xf8fafc, false);
    addPart(ledVerts, 0xfffef4, false, 0xfff9e2);
    this.group.add(railPostGroup);

    const colVerts = new Float32Array(allColliderVerts);
    const colIdx = new Uint32Array(colVerts.length / 3);
    for (let i = 0; i < colIdx.length; i++) colIdx[i] = i;
    physics.addTrimeshCollider(colVerts, colIdx);

    const midSt = stations[Math.floor((westPortalIdx + eastPortalIdx) * 0.5)];
    const midPt = sampleStation(midSt, 0);
    const westSpawnX = 278.0;
    const westSpawnZ = -191.4;
    const eastSpawnX = 468.0;
    const eastSpawnZ = -165.0;
    this.underpass = {
      centerMid: new THREE.Vector3(midPt.x, midPt.floor + 0.1, midPt.z),
      westPortal: new THREE.Vector3(westSpawnX, this.heightAt(westSpawnX, westSpawnZ) + 0.15, westSpawnZ),
      eastPortal: new THREE.Vector3(eastSpawnX, this.heightAt(eastSpawnX, eastSpawnZ) + 0.15, eastSpawnZ),
      length: totalLen,
    };
  }

  private applyMidAiHillGrade(
    buildings: BuildingInstance[],
    _campusMeta?: CampusMapData['meta'],
  ): { aiPoly: Point2[]; bb: ReturnType<typeof polyBBox> } {
    // Authentic real-OSM hilltop AI@USTC / Student Exchange Center building directly above West Jinzhai Underpass portal!
    const aiBldg = buildings.find((b) => b.id === 'mid_osm_1135842423_320');
    const aiPoly: Point2[] = aiBldg?.polygon ?? [
      [348.2, -203.2],
      [344.2, -195.3],
      [333.9, -174.9],
      [343.4, -169.8],
      [357.7, -197.6],
    ];
    const bb = polyBBox(aiPoly);
    const { gridNX: nx, gridNZ: nz, gridStep: step, originX: x0, originZ: z0, heightGrid: g } = this;

    // Building long axis parallel to Jinzhai Road (SSW->NNE) & outward WNW normal facing the ramp
    const lx = 0.451;
    const lz = -0.892;
    const fx = -0.892;
    const fz = -0.451;

    // West straight ramp axis [287, -191.4] -> [332.5, -192.4]
    const w0x = 287.0;
    const w0z = -191.4;
    const wLen = Math.hypot(332.5 - w0x, -192.4 - w0z);
    const wux = (332.5 - w0x) / wLen;
    const wuz = (-192.4 - w0z) / wLen;
    const wnx = -wuz;
    const wnz = wux;

    const minI = Math.max(0, Math.floor((262 - x0) / step));
    const maxI = Math.min(nx - 1, Math.ceil((388 - x0) / step));
    const minJ = Math.max(0, Math.floor((-252 - z0) / step));
    const maxJ = Math.min(nz - 1, Math.ceil((-138 - z0) / step));

    for (let iz = minJ; iz <= maxJ; iz++) {
      for (let ix = minI; ix <= maxI; ix++) {
        const x = x0 + ix * step;
        const z = z0 + iz * step;
        // Keep Jinzhai surface road 100% flat along its real curved OSM west curb!
        const jzWestEdge = 351.0 + (-172.8 - z) * 0.643;
        const westOfJinzhai = 1.0 - smoothstep(jzWestEdge - 8.5, jzWestEdge - 0.5, x);
        if (westOfJinzhai <= 0.001) continue;

        let lift = 0;

        // 1. Prominent +6.5m AI@USTC Center Hilltop Plateau centered right on mid_osm_1135842423_320 (345.8, -186.5)!
        const dxB = x - bb.cx;
        const dzB = z - bb.cz;
        const uAlong = Math.abs(dxB * lx + dzB * lz);
        const uDepth = Math.abs(dxB * fx + dzB * fz);
        const qHill = Math.hypot(Math.max(0, uAlong - 14.5) / 23.0, Math.max(0, uDepth - 9.5) / 24.0);
        if (qHill < 1.0) {
          const c = Math.cos(qHill * Math.PI * 0.5);
          lift = Math.max(lift, 6.5 * c * c);
        }

        // 2. Smooth monotonic uphill embankments carrying BOTH real OSM side paths (North 1135842421 & South 1135842422)
        //    steadily upward from 0.0m at x=287 -> +6.5m right onto the AI@USTC hilltop terrace!
        const dxR = x - w0x;
        const dzR = z - w0z;
        const sR = dxR * wux + dzR * wuz;
        const tAbs = Math.abs(dxR * wnx + dzR * wnz);
        if (sR > -2 && sR < wLen + 26 && tAbs < 34) {
          const climb = smoothstep(0.0, wLen - 1.0, sR) * (1.0 - smoothstep(wLen + 6.0, wLen + 26.0, sR));
          const lateral = 1.0 - smoothstep(14.5, 34.0, tAbs);
          lift = Math.max(lift, 6.5 * climb * lateral);
        }

        if (lift > 0.001) {
          g[iz * nx + ix] += lift * westOfJinzhai;
        }
      }
    }
    return { aiPoly, bb };
  }

  private buildMidAiHillPavilion(
    meta: { aiPoly: Point2[]; bb: ReturnType<typeof polyBBox> },
    materials: ToonMaterials,
    physics: PhysicsWorld,
    models?: HighPolyModelMap,
  ): void {
    const { aiPoly, bb } = meta;
    let minH = Infinity;
    let maxH = -Infinity;
    for (const [px, pz] of aiPoly) {
      const h = this.heightAt(px, pz);
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
    }
    const centerH = this.heightAt(bb.cx, bb.cz);
    const baseY = Math.max(centerH, maxH - 0.15) + 0.1;
    const height = 9.0;

    const g = new THREE.Group();
    g.name = 'mid-campus-ai-center';

    const heroModel = models?.get('mid_ai_pavilion_hero');
    let heroInst: THREE.Group | null = null;
    if (heroModel) {
      // Solid granite hillside retaining terrace plinth anchoring the +6.5m hilltop AI@USTC Pavilion cleanly!
      const plinthGeo = createSolidPrismGeometry(aiPoly, Math.min(minH - 3.5, 0.5), baseY - 0.12, { uvScale: 0.22 });
      const plinth = new THREE.Mesh(plinthGeo, materials.getTexturedToon('granitePlaza', 1, 1, 0xd8d2c6));
      plinth.receiveShadow = true;
      materials.addOutline(plinth, 28, materials.inkSoftColor);
      g.add(plinth);

      heroInst = heroModel.clone(true);
      heroInst.position.set(bb.cx, baseY - 0.14, bb.cz);
      // Face WNW (-0.892, -0.451) straight down the Jinzhai Underpass ramp & Mid Campus boulevard!
      heroInst.rotation.y = Math.atan2(-0.892, -0.451);
      heroInst.scale.set(0.95, 1.04, 0.86);
      g.add(heroInst);
    } else {
      const skirtDepth = Math.max(3.5, maxH - minH + 2.5);
      const plinthGeo = createSolidPrismGeometry(aiPoly, baseY - skirtDepth, baseY, { uvScale: 0.22 });
      const plinth = new THREE.Mesh(plinthGeo, materials.getTexturedToon('granitePlaza', 1, 1, 0xd8d2c6));
      plinth.receiveShadow = true;
      materials.addOutline(plinth, 28, materials.inkSoftColor);
      g.add(plinth);

      const bodyGeo = createSolidPrismGeometry(aiPoly, baseY, baseY + height, { uvScale: 0.16 });
      const body = new THREE.Mesh(bodyGeo, materials.getTexturedToon('whiteStucco', 1, 1, 0xedf1f5));
      body.castShadow = true;
      body.receiveShadow = true;
      materials.addOutline(body, 26);
      g.add(body);

      const roofGeo = createSolidPrismGeometry(aiPoly, baseY + height, baseY + height + 0.55, { uvScale: 0.16 });
      const roof = new THREE.Mesh(roofGeo, materials.getToon(0x556272));
      roof.castShadow = true;
      roof.receiveShadow = true;
      materials.addOutline(roof, 24);
      g.add(roof);

      const glassMat = materials.getToon(0x6da9cc, { doubleSide: true, transparent: true, opacity: 0.86 });
      for (let i = 0; i < aiPoly.length; i++) {
        const a = aiPoly[i];
        const b = aiPoly[(i + 1) % aiPoly.length];
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const len = Math.hypot(dx, dz);
        if (len < 2.2) continue;
        let nx = -dz / len;
        let nz = dx / len;
        const mx = (a[0] + b[0]) * 0.5;
        const mz = (a[1] + b[1]) * 0.5;
        if (polyContains(aiPoly, mx + nx * 0.3, mz + nz * 0.3)) {
          nx = -nx;
          nz = -nz;
        }
        const rotY = -Math.atan2(dz, dx);
        for (const floorY of [2.1, 6.2]) {
          const win = new THREE.Mesh(new THREE.BoxGeometry(Math.max(1.2, len - 0.8), 2.4, 0.14), glassMat);
          win.position.set(mx + nx * 0.09, baseY + floorY, mz + nz * 0.09);
          win.rotation.y = rotY;
          materials.addOutline(win, 24, 0x32465a);
          g.add(win);
        }
      }
    }

    // Crisp AI@USTC foreground plaque & royal-blue arch
    const monX = bb.cx - bb.w * 0.38;
    const monZ = bb.maxz + 5.2;
    const monY = this.heightAt(monX, monZ);
    if (!heroModel) {
      const blueArch = new THREE.Mesh(
        new THREE.TorusGeometry(3.4, 0.42, 8, 20, Math.PI),
        materials.getToon(0x2358b8),
      );
      blueArch.position.set(monX, monY + 0.1, monZ - 0.65);
      materials.addOutline(blueArch, 24);
      g.add(blueArch);
      const monWall = new THREE.Mesh(new THREE.BoxGeometry(6.2, 2.3, 0.55), materials.getToon(0xe8ebf0));
      monWall.position.set(monX, monY + 0.95, monZ);
      materials.addOutline(monWall, 24);
      g.add(monWall);
    }
    if (typeof document !== 'undefined') {
      const cv = document.createElement('canvas');
      cv.width = 512;
      cv.height = 128;
      const ctx = cv.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#e8ebf0';
        ctx.fillRect(0, 0, 512, 128);
        ctx.fillStyle = '#1b3568';
        ctx.font = 'bold 74px "Segoe UI", "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('AI@USTC', 256, 68);
        const tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        const plaque = new THREE.Mesh(
          new THREE.PlaneGeometry(5.6, 1.35),
          new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
        );
        if (heroInst) {
          // Seat flush onto the front face of the Blender curved monument stone wall!
          plaque.position.set(0, 1.90, 10.90);
          heroInst.add(plaque);
        } else {
          plaque.position.set(monX, monY + 1.15, monZ + 0.32);
          g.add(plaque);
        }
      }
    }

    this.group.add(g);
    physics.addBoxCollider(bb.cx, baseY + height * 0.5, bb.cz, bb.w * 0.46, height * 0.5, bb.d * 0.46);
  }

  private buildCampusGroundTexture(
    buildings: BuildingInstance[],
    waterPolys: Array<{ id: string; name: string; polygon: Point2[] }>,
    plazaPolys: Point2[][],
    fieldPolys: Array<{ id: string; name: string; polygon: Point2[] }>,
    campusMeta?: CampusMapData['meta'],
    osmRoads?: OsmRoadsData,
  ): THREE.CanvasTexture | null {
    if (typeof document === 'undefined') return null;
    const W = 4096;
    const H = 3072;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d');
    if (!ctx) return null;

    const toPxX = (wx: number) => ((wx - this.originX) / WORLD_WIDTH_M) * W;
    const toPxY = (wz: number) => ((wz - this.originZ) / WORLD_DEPTH_M) * H;
    const pxPerM = W / WORLD_WIDTH_M;

    const tracePoly = (poly: Point2[]) => {
      ctx.beginPath();
      poly.forEach(([x, z], i) => {
        if (i === 0) ctx.moveTo(toPxX(x), toPxY(z));
        else ctx.lineTo(toPxX(x), toPxY(z));
      });
      ctx.closePath();
    };

    // 1. Urban Hefei surrounding backdrop (warm light urban stone/sage outside campus)
    ctx.fillStyle = '#c8cebd';
    ctx.fillRect(0, 0, W, H);

    // Paint lush anime campus meadow grass inside the 3 REAL OSM campus boundary polygons!
    const campusBounds = [
      campusMeta?.campus_bounds?.west,
      campusMeta?.campus_bounds?.mid,
      campusMeta?.campus_bounds?.east,
    ].filter((p): p is Point2[] => Boolean(p && p.length >= 3));

    ctx.save();
    if (campusBounds.length > 0) {
      ctx.beginPath();
      for (const poly of campusBounds) {
        poly.forEach(([x, z], i) => {
          if (i === 0) ctx.moveTo(toPxX(x), toPxY(z));
          else ctx.lineTo(toPxX(x), toPxY(z));
        });
        ctx.closePath();
      }
      ctx.fillStyle = '#89bf60';
      ctx.fill();
      ctx.clip();
    } else {
      ctx.fillStyle = '#89bf60';
      ctx.fillRect(0, 0, W, H);
    }

    let seed = 19580920;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 750; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(164, 212, 114, 0.34)' : 'rgba(110, 168, 76, 0.28)';
      ctx.beginPath();
      ctx.ellipse(
        rand() * W,
        rand() * H,
        24 + rand() * 82,
        16 + rand() * 58,
        rand() * Math.PI,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    ctx.restore();

    // 2. Plazas & Athletic Tracks/Courts
    for (const poly of plazaPolys) {
      if (poly.length < 3) continue;
      ctx.save();
      tracePoly(poly);
      ctx.fillStyle = '#e3ddd0';
      ctx.fill();
      ctx.strokeStyle = '#c5bdb0';
      ctx.lineWidth = Math.max(2, 0.8 * pxPerM);
      ctx.stroke();
      ctx.restore();
    }
    for (const f of fieldPolys) {
      if (f.polygon.length < 3) continue;
      const isTrack = f.id === 'field_2' || f.id === 'field_3' || f.name.includes('田径');
      ctx.save();
      tracePoly(f.polygon);
      ctx.fillStyle = isTrack ? '#d47462' : '#68a677';
      ctx.fill();
      ctx.strokeStyle = '#ece6db';
      ctx.lineWidth = Math.max(2, 0.7 * pxPerM);
      ctx.stroke();
      ctx.restore();
    }

    // 3. ALL 488 REAL OSM ROADS & FOOTPATHS (sorted narrow -> wide so major avenues layer cleanly on top!)
    if (osmRoads?.roads?.length) {
      const surfaceRoads = osmRoads.roads
        .filter((r) => !r.isTunnel && !(r.isBridge && r.layer >= 1) && r.points.length >= 2)
        .slice()
        .sort((a, b) => a.widthM - b.widthM);

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const r of surfaceRoads) {
        const isFoot = r.highway === 'footway' || r.highway === 'path' || r.highway === 'steps' || r.highway === 'pedestrian' || r.highway === 'cycleway';
        const isMajor = r.highway === 'trunk' || r.highway === 'primary' || r.highway === 'secondary' || r.highway === 'tertiary' || r.highway === 'motorway';

        ctx.beginPath();
        r.points.forEach(([x, z], i) => {
          if (i === 0) ctx.moveTo(toPxX(x), toPxY(z));
          else ctx.lineTo(toPxX(x), toPxY(z));
        });

        // Pale stone sidewalk curb
        ctx.strokeStyle = isFoot ? '#cbc4b6' : '#ddd7c9';
        ctx.lineWidth = Math.max(isFoot ? 3 : 5, (r.widthM + (isMajor ? 3.8 : 1.8)) * pxPerM);
        ctx.stroke();

        // Crisp anime road surface
        ctx.strokeStyle = isFoot ? '#e2dccf' : isMajor ? '#4f5763' : '#6e7784';
        ctx.lineWidth = Math.max(isFoot ? 2.2 : 3.5, r.widthM * pxPerM);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Crisp double-yellow median lines along the 6 real multi-point OSM municipal arterial corridors
    const majors = osmRoads?.meta?.majorCorridors ?? [];
    if (majors.length > 0) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const road of majors) {
        if (road.points.length < 2) continue;
        ctx.beginPath();
        road.points.forEach(([x, z], i) => {
          if (i === 0) ctx.moveTo(toPxX(x), toPxY(z));
          else ctx.lineTo(toPxX(x), toPxY(z));
        });
        ctx.strokeStyle = '#dcd6c8';
        ctx.lineWidth = Math.max(8, (road.widthM + 4.0) * pxPerM);
        ctx.stroke();

        ctx.strokeStyle = '#4c5460';
        ctx.lineWidth = Math.max(6, road.widthM * pxPerM);
        ctx.stroke();

        ctx.strokeStyle = '#e6be56';
        ctx.lineWidth = Math.max(1.5, 0.65 * pxPerM);
        ctx.stroke();
      }
      ctx.restore();
    } else {
      ctx.save();
      for (const road of MUNICIPAL_ROAD_CORRIDORS) {
        ctx.beginPath();
        ctx.moveTo(toPxX(road.start[0]), toPxY(road.start[1]));
        ctx.lineTo(toPxX(road.end[0]), toPxY(road.end[1]));
        ctx.strokeStyle = '#4e5662';
        ctx.lineWidth = Math.max(6, road.widthM * pxPerM);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 5. Crisp light-stone building foundation pads under every building
    ctx.fillStyle = '#d8d3c6';
    for (const b of buildings) {
      if (b.polygon.length < 3) continue;
      tracePoly(b.polygon);
      ctx.fill();
    }

    // 6. Sandy-stone lakebeds under water polygons + keep Yexi Lake Island lush meadow green!
    ctx.fillStyle = '#c5ba9b';
    for (const w of waterPolys) {
      if (w.polygon.length < 3) continue;
      tracePoly(w.polygon);
      ctx.fill();
    }
    if (campusMeta?.yexi_island_poly && campusMeta.yexi_island_poly.length >= 3) {
      ctx.save();
      tracePoly(campusMeta.yexi_island_poly);
      ctx.fillStyle = '#85bc5d';
      ctx.fill();
      ctx.strokeStyle = '#d5ccb8';
      ctx.lineWidth = Math.max(2, 1.2 * pxPerM);
      ctx.stroke();
      ctx.restore();
    }

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  }

  private buildTerrainMesh(
    buildings: BuildingInstance[],
    waterPolys: Array<{ id: string; name: string; polygon: Point2[] }>,
    plazaPolys: Point2[][],
    fieldPolys: Array<{ id: string; name: string; polygon: Point2[] }>,
    campusMeta: CampusMapData['meta'] | undefined,
    osmRoads: OsmRoadsData | undefined,
    materials: ToonMaterials,
    physics: PhysicsWorld,
  ): void {
    const stride = this.meshStride;
    const vxCount = Math.floor((this.gridNX - 1) / stride) + 1;
    const vzCount = Math.floor((this.gridNZ - 1) / stride) + 1;
    const baseVertCount = vxCount * vzCount;
    const posList: number[] = new Array(baseVertCount * 3);
    const uvList: number[] = new Array(baseVertCount * 2);

    for (let j = 0; j < vzCount; j++) {
      const gj = Math.min(this.gridNZ - 1, j * stride);
      const z = this.originZ + gj * this.gridStep;
      for (let i = 0; i < vxCount; i++) {
        const gi = Math.min(this.gridNX - 1, i * stride);
        const x = this.originX + gi * this.gridStep;
        const y = this.heightGrid[gj * this.gridNX + gi];

        const idx = (j * vxCount + i) * 3;
        posList[idx] = x;
        posList[idx + 1] = y;
        posList[idx + 2] = z;

        const uvIdx = (j * vxCount + i) * 2;
        uvList[uvIdx] = (x - this.originX) / WORLD_WIDTH_M;
        uvList[uvIdx + 1] = (z - this.originZ) / WORLD_DEPTH_M;
      }
    }

    // Mark coarse quads near the two open underpass ramps for watertight 8x8 (~1.18m) local subdivision!
    const qNX = vxCount - 1;
    const qNZ = vzCount - 1;
    const subFlags = new Uint8Array(qNX * qNZ);
    const quadOverlapsCut = (minx: number, maxx: number, minz: number, maxz: number): boolean => {
      for (const c of this.openCutZones) {
        const pad = 10.5;
        if (maxx >= c.minx - pad && minx <= c.maxx + pad && maxz >= c.minz - pad && minz <= c.maxz + pad) {
          return true;
        }
      }
      return false;
    };
    for (let j = 0; j < qNZ; j++) {
      for (let i = 0; i < qNX; i++) {
        const a = j * vxCount + i;
        const d = (j + 1) * vxCount + (i + 1);
        if (quadOverlapsCut(posList[a * 3], posList[d * 3], posList[a * 3 + 2], posList[d * 3 + 2])) {
          subFlags[j * qNX + i] = 1;
        }
      }
    }

    const indices: number[] = [];
    const SUB = 8; // 9.44m / 8 = 1.18m precision -> completely sealed under 1.6m coping cap & portal headwall!
    const isSub = (qi: number, qj: number) =>
      qi >= 0 && qi < qNX && qj >= 0 && qj < qNZ && subFlags[qj * qNX + qi] === 1;

    for (let j = 0; j < qNZ; j++) {
      for (let i = 0; i < qNX; i++) {
        const a = j * vxCount + i;
        const b = a + 1;
        const c = a + vxCount;
        const d = c + 1;
        if (subFlags[j * qNX + i] === 0) {
          indices.push(a, c, b, b, c, d);
          continue;
        }

        const x0 = posList[a * 3];
        const x1 = posList[b * 3];
        const z0 = posList[a * 3 + 2];
        const z1 = posList[c * 3 + 2];
        const yA = posList[a * 3 + 1];
        const yB = posList[b * 3 + 1];
        const yC = posList[c * 3 + 1];
        const yD = posList[d * 3 + 1];

        // Lock outer border edges against non-subdivided neighbor quads to eliminate T-junction cracks!
        const lockTop = !isSub(i, j - 1);
        const lockBot = !isSub(i, j + 1);
        const lockLeft = !isSub(i - 1, j);
        const lockRight = !isSub(i + 1, j);

        const baseV = posList.length / 3;
        for (let sv = 0; sv <= SUB; sv++) {
          const tv = sv / SUB;
          const pz = lerp(z0, z1, tv);
          for (let su = 0; su <= SUB; su++) {
            const tu = su / SUB;
            const px = lerp(x0, x1, tu);
            let py: number;
            if (sv === 0 && lockTop) py = lerp(yA, yB, tu);
            else if (sv === SUB && lockBot) py = lerp(yC, yD, tu);
            else if (su === 0 && lockLeft) py = lerp(yA, yC, tv);
            else if (su === SUB && lockRight) py = lerp(yB, yD, tv);
            else py = this.heightAt(px, pz);

            posList.push(px, py, pz);
            uvList.push((px - this.originX) / WORLD_WIDTH_M, (pz - this.originZ) / WORLD_DEPTH_M);
          }
        }

        const rowW = SUB + 1;
        for (let sv = 0; sv < SUB; sv++) {
          for (let su = 0; su < SUB; su++) {
            const subCx = lerp(x0, x1, (su + 0.5) / SUB);
            const subCz = lerp(z0, z1, (sv + 0.5) / SUB);
            // Only remove fine 1.18m cells strictly inside the open sunken ramp between retaining walls!
            if (this.isPointInOpenCut(subCx, subCz, -0.06, -0.25, -0.15)) {
              continue;
            }
            const va = baseV + sv * rowW + su;
            const vb = va + 1;
            const vc = va + rowW;
            const vd = vc + 1;
            indices.push(va, vc, vb, vb, vc, vd);
          }
        }
      }
    }

    const positions = new Float32Array(posList);
    const uvs = new Float32Array(uvList);
    const idxArray = new Uint32Array(indices);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(idxArray, 1));
    geo.computeVertexNormals();

    const groundTex = this.buildCampusGroundTexture(
      buildings,
      waterPolys,
      plazaPolys,
      fieldPolys,
      campusMeta,
      osmRoads,
    );
    const mat = materials.getToon(0xffffff).clone();
    if (groundTex) {
      mat.map = groundTex;
    } else {
      mat.color.setHex(ANIME_PALETTE.grass);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = 'campus-ground-mesh';
    this.group.add(mesh);

    physics.addTrimeshCollider(positions, idxArray);
  }

  heightAt(x: number, z: number): number {
    const g = this.heightGrid;
    // Use fine bilinear heightGrid inside local 8x8 subdivided underpass zones (0.000mm parity with sloped side paths!)
    const inSubZone = this.openCutZones.some(
      (c) => x >= c.minx - 12 && x <= c.maxx + 12 && z >= c.minz - 12 && z <= c.maxz + 12,
    );
    if (this.useMeshGrid && !inSubZone) {
      const s = this.meshStride;
      const vxCount = Math.floor((this.gridNX - 1) / s) + 1;
      const vzCount = Math.floor((this.gridNZ - 1) / s) + 1;
      const fx = (x - this.originX) / (this.gridStep * s);
      const fz = (z - this.originZ) / (this.gridStep * s);
      const i = clamp(Math.floor(fx), 0, vxCount - 2);
      const j = clamp(Math.floor(fz), 0, vzCount - 2);
      const gi0 = Math.min(this.gridNX - 1, i * s);
      const gi1 = Math.min(this.gridNX - 1, (i + 1) * s);
      const gj0 = Math.min(this.gridNZ - 1, j * s);
      const gj1 = Math.min(this.gridNZ - 1, (j + 1) * s);
      const x0 = this.originX + gi0 * this.gridStep;
      const x1 = this.originX + gi1 * this.gridStep;
      const z0 = this.originZ + gj0 * this.gridStep;
      const z1 = this.originZ + gj1 * this.gridStep;
      const tx = x1 > x0 ? clamp((x - x0) / (x1 - x0), 0, 1) : 0;
      const tz = z1 > z0 ? clamp((z - z0) / (z1 - z0), 0, 1) : 0;
      const hA = g[gj0 * this.gridNX + gi0];
      const hB = g[gj0 * this.gridNX + gi1];
      const hC = g[gj1 * this.gridNX + gi0];
      const hD = g[gj1 * this.gridNX + gi1];
      if (tx + tz <= 1) {
        return hA + (hB - hA) * tx + (hC - hA) * tz;
      }
      return hD + (hC - hD) * (1 - tx) + (hB - hD) * (1 - tz);
    }

    const fx = (x - this.originX) / this.gridStep;
    const fz = (z - this.originZ) / this.gridStep;
    const ix = clamp(Math.floor(fx), 0, this.gridNX - 2);
    const iz = clamp(Math.floor(fz), 0, this.gridNZ - 2);
    const tx = clamp(fx - ix, 0, 1);
    const tz = clamp(fz - iz, 0, 1);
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
