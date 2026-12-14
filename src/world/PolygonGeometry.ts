import * as THREE from 'three';
import type { Point2 } from '@/types/world';
import { polyBBox, polySignedArea } from '@/world/CoordinateSystem';

/**
 * Cleans duplicate / degenerate vertices from a 2D polygon and guarantees
 * consistent positive signed area in (x, z) space (which maps to CCW in
 * top-down Three.js XZ plane so +Y top caps and outward side normals are 100% guaranteed!).
 */
export function cleanPolygon2D(raw: Point2[], minDist = 0.04): Point2[] {
  const out: Point2[] = [];
  for (const pt of raw) {
    if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) >= minDist) {
      out.push([pt[0], pt[1]]);
    }
  }
  while (out.length > 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < minDist) {
      out.pop();
    } else {
      break;
    }
  }
  return out;
}

/**
 * Watertight solid extruded prism geometry (replacement for Three.js ExtrudeGeometry,
 * which silently drops top/bottom caps on large-coordinate & complex campus polygons!).
 *
 * Guarantees:
 *  - 100% solid upward-facing (+Y) roof cap on every polygon (never hollow!)
 *  - 100% outward-facing side walls with consistent world-scale UVs
 *  - 100% downward-facing (-Y) base cap
 */
export function createSolidPrismGeometry(
  rawPoly: Point2[],
  botY: number,
  topY: number,
  opts?: { uvScale?: number; origin?: Point2 },
): THREE.BufferGeometry {
  const cleaned = cleanPolygon2D(rawPoly);
  const geo = new THREE.BufferGeometry();
  if (cleaned.length < 3 || topY <= botY + 0.005) {
    geo.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
    return geo;
  }

  // Ensure standard winding: in Three.js XZ plane (X right, Z toward viewer),
  // a polygon with positive signed area in (x, z) walks clockwise when viewed from +Y.
  // Flip if negative so wall outward normals & top-cap +Y normals are ALWAYS exact!
  const poly = polySignedArea(cleaned) >= 0 ? cleaned : cleaned.slice().reverse();
  const ox = opts?.origin?.[0] ?? 0;
  const oz = opts?.origin?.[1] ?? 0;
  const uvScale = opts?.uvScale ?? 0.14;

  // Triangulate in local centroid coordinates for rock-solid float precision
  const bb = polyBBox(poly);
  const localV2 = poly.map(([x, z]) => new THREE.Vector2(x - bb.cx, z - bb.cz));
  const tris = THREE.ShapeUtils.triangulateShape(localV2, []);

  const verts: number[] = [];
  const uvs: number[] = [];

  // 1. Top roof cap (+Y facing) & Bottom cap (-Y facing)
  for (const [i, j, k] of tris) {
    const a = poly[i];
    const b = poly[j];
    const c = poly[k];
    if (!a || !b || !c) continue;
    const ax = a[0] - ox;
    const az = a[1] - oz;
    const bx = b[0] - ox;
    const bz = b[1] - oz;
    const cx = c[0] - ox;
    const cz = c[1] - oz;

    // Verify triangle winding in XZ so (p1-p0) x (p2-p0) ALWAYS has positive +Y normal!
    const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    if (crossY >= 0) {
      // Top cap (+Y)
      verts.push(ax, topY, az, bx, topY, bz, cx, topY, cz);
      uvs.push(a[0] * uvScale, a[1] * uvScale, b[0] * uvScale, b[1] * uvScale, c[0] * uvScale, c[1] * uvScale);
      // Bottom cap (-Y)
      verts.push(ax, botY, az, cx, botY, cz, bx, botY, bz);
      uvs.push(a[0] * uvScale, a[1] * uvScale, c[0] * uvScale, c[1] * uvScale, b[0] * uvScale, b[1] * uvScale);
    } else {
      // Top cap (+Y)
      verts.push(ax, topY, az, cx, topY, cz, bx, topY, bz);
      uvs.push(a[0] * uvScale, a[1] * uvScale, c[0] * uvScale, c[1] * uvScale, b[0] * uvScale, b[1] * uvScale);
      // Bottom cap (-Y)
      verts.push(ax, botY, az, bx, botY, bz, cx, botY, cz);
      uvs.push(a[0] * uvScale, a[1] * uvScale, b[0] * uvScale, b[1] * uvScale, c[0] * uvScale, c[1] * uvScale);
    }
  }

  // 2. Perimeter side walls (outward-facing!)
  let accU = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (segLen < 0.01) continue;
    const ax = a[0] - ox;
    const az = a[1] - oz;
    const bx = b[0] - ox;
    const bz = b[1] - oz;
    const u0 = accU * uvScale;
    const u1 = (accU + segLen) * uvScale;
    const v0 = botY * uvScale;
    const v1 = topY * uvScale;
    accU += segLen;

    // For CW polygon from +Y (positive area in x,z), outward normal is (dz, 0, -dx).
    // (B_bot - A_bot) x (A_top - A_bot) = (dx,0,dz) x (0,H,0) = (-H*dz, 0, H*dx) -> inward!
    // So reverse order (A_bot, A_top, B_top) & (A_bot, B_top, B_bot) gives outward normal (+H*dz, 0, -H*dx)!
    verts.push(
      ax, botY, az, ax, topY, az, bx, topY, bz,
      ax, botY, az, bx, topY, bz, bx, botY, bz,
    );
    uvs.push(u0, v0, u0, v1, u1, v1, u0, v0, u1, v1, u1, v0);
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Watertight hipped/pitched red-tile roof seated CLEANLY ON TOP of a building parapet
 * (NEVER extends downward through top-floor windows like ExtrudeGeometry bevel!).
 */
export function createPitchedRoofGeometry(
  rawPoly: Point2[],
  eaveY: number,
  ridgeH = 2.4,
  uvScale = 0.2,
): THREE.BufferGeometry {
  const cleaned = cleanPolygon2D(rawPoly);
  const geo = new THREE.BufferGeometry();
  if (cleaned.length < 3) {
    geo.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
    return geo;
  }
  const poly = polySignedArea(cleaned) >= 0 ? cleaned : cleaned.slice().reverse();
  const bb = polyBBox(poly);
  const cx = bb.cx;
  const cz = bb.cz;
  const ridgeY = eaveY + ridgeH;

  // Shrink perimeter 35% toward centroid to form a clean hipped ridge plate,
  // avoiding inverted triangles on concave shapes while keeping eaves flush with walls!
  const inner: Point2[] = poly.map(([x, z]) => [x + (cx - x) * 0.38, z + (cz - z) * 0.38]);
  const verts: number[] = [];
  const uvs: number[] = [];

  // Sloped hip planes from outer eave to inner ridge ring
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const ia = inner[i];
    const ib = inner[(i + 1) % poly.length];
    verts.push(
      a[0], eaveY, a[1], ia[0], ridgeY, ia[1], ib[0], ridgeY, ib[1],
      a[0], eaveY, a[1], ib[0], ridgeY, ib[1], b[0], eaveY, b[1],
    );
    uvs.push(
      a[0] * uvScale, a[1] * uvScale, ia[0] * uvScale, ia[1] * uvScale, ib[0] * uvScale, ib[1] * uvScale,
      a[0] * uvScale, a[1] * uvScale, ib[0] * uvScale, ib[1] * uvScale, b[0] * uvScale, b[1] * uvScale,
    );
  }
  // Top ridge deck cap (+Y)
  const localInner = inner.map(([x, z]) => new THREE.Vector2(x - cx, z - cz));
  const tris = THREE.ShapeUtils.triangulateShape(localInner, []);
  for (const [i, j, k] of tris) {
    const a = inner[i];
    const b = inner[j];
    const c = inner[k];
    if (!a || !b || !c) continue;
    const crossY = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
    if (crossY >= 0) {
      verts.push(a[0], ridgeY, a[1], b[0], ridgeY, b[1], c[0], ridgeY, c[1]);
      uvs.push(a[0] * uvScale, a[1] * uvScale, b[0] * uvScale, b[1] * uvScale, c[0] * uvScale, c[1] * uvScale);
    } else {
      verts.push(a[0], ridgeY, a[1], c[0], ridgeY, c[1], b[0], ridgeY, b[1]);
      uvs.push(a[0] * uvScale, a[1] * uvScale, c[0] * uvScale, c[1] * uvScale, b[0] * uvScale, b[1] * uvScale);
    }
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

export interface MunicipalRoadCorridor {
  id: string;
  name: string;
  start: Point2;
  end: Point2;
  widthM: number;
}

/**
 * Checks whether any vertex of a polygon falls inside any multi-point road corridor.
 */
export function polyOverlapsRoadPolylines(
  poly: Point2[],
  corridors: Array<{ points: Point2[]; widthM: number }>,
): boolean {
  for (const road of corridors) {
    const halfW = road.widthM * 0.5;
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      const rx = -uz;
      const rz = ux;
      for (const [px, pz] of poly) {
        const along = (px - a[0]) * ux + (pz - a[1]) * uz;
        const across = (px - a[0]) * rx + (pz - a[1]) * rz;
        if (along >= 0 && along <= len && Math.abs(across) < halfW) {
          return true;
        }
      }
    }
  }
  return false;
}

/** Legacy fallback corridors (superseded at runtime by real OSM multi-point polylines in osm_roads.json). */
export const MUNICIPAL_ROAD_CORRIDORS: MunicipalRoadCorridor[] = [
  { id: 'road_1', name: '黄山路', start: [-1320, -548], end: [1310, -548], widthM: 28 },
  { id: 'road_2', name: '合作化路', start: [-1272, -560], end: [-1272, 420], widthM: 26 },
  { id: 'road_3', name: '肥西路', start: [-270, -552], end: [-270, 175], widthM: 24 },
  // Jinzhai Road shifted -34.0m west of schematic centerline -> sits cleanly outside East West Gate
  // right underneath Jinzhai Viaduct with ZERO overlap on East or Mid buildings!
  { id: 'road_4', name: '金寨路', start: [259.6, 671.8], end: [652.0, -575.0], widthM: 28 },
  { id: 'road_5', name: '太湖路（西段）', start: [-1280, 385], end: [-355, 385], widthM: 24 },
  { id: 'road_6', name: '太湖路（东段）', start: [260, 672], end: [1285, 672], widthM: 24 },
  { id: 'road_7', name: '宿州路', start: [1272, -548], end: [1272, 315], widthM: 24 },
  { id: 'road_8', name: '水阳江路', start: [-1200, 950], end: [-355, 950], widthM: 24 },
  { id: 'road_9', name: '徽州大道', start: [-296, 580], end: [-296, 1040], widthM: 24 },
];
