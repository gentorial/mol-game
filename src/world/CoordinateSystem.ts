import type { BBox2D, Point2 } from '@/types/world';

/**
 * USTC 3-Campus Map Registration Constants (strictly matching handover baseline).
 * Original campus map image: 1574 x 1280 pixels.
 */
export const MAP_IMAGE_W = 1574;
export const MAP_IMAGE_H = 1280;
export const MAP_CENTER_X = MAP_IMAGE_W / 2; // 787
export const MAP_CENTER_Y = MAP_IMAGE_H / 2; // 640

/** Tunnel centerline calibration ratio: 380m / 160.9600971694242 */
export const K_SCALE = 380 / 160.9600971694242;
/** World metres per original map pixel: 0.8 * K ≈ 1.8886668518845025 m/px */
export const METERS_PER_PX = 0.8 * K_SCALE;

export const WORLD_WIDTH_M = MAP_IMAGE_W * METERS_PER_PX;
export const WORLD_DEPTH_M = MAP_IMAGE_H * METERS_PER_PX;

export function worldX(px: number): number {
  return (px - MAP_CENTER_X) * METERS_PER_PX;
}

export function worldZ(py: number): number {
  return (py - MAP_CENTER_Y) * METERS_PER_PX;
}

export function pixelX(wx: number): number {
  return wx / METERS_PER_PX + MAP_CENTER_X;
}

export function pixelY(wz: number): number {
  return wz / METERS_PER_PX + MAP_CENTER_Y;
}

export function transformPolygon(poly: Point2[]): Point2[] {
  return poly.map(([px, py]) => [worldX(px), worldZ(py)]);
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1e-9), 0, 1);
  return t * t * (3 - 2 * t);
}

export function polyBBox(poly: Point2[]): BBox2D {
  let minx = Infinity;
  let maxx = -Infinity;
  let minz = Infinity;
  let maxz = -Infinity;
  for (const [x, z] of poly) {
    if (x < minx) minx = x;
    if (x > maxx) maxx = x;
    if (z < minz) minz = z;
    if (z > maxz) maxz = z;
  }
  if (!Number.isFinite(minx)) {
    return { minx: 0, maxx: 0, minz: 0, maxz: 0, cx: 0, cz: 0, w: 0, d: 0 };
  }
  return {
    minx,
    maxx,
    minz,
    maxz,
    cx: (minx + maxx) / 2,
    cz: (minz + maxz) / 2,
    w: maxx - minx,
    d: maxz - minz,
  };
}

export function polySignedArea(poly: Point2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i];
    const [x2, z2] = poly[(i + 1) % poly.length];
    a += x1 * z2 - x2 * z1;
  }
  return a * 0.5;
}

export function polyCentroid(poly: Point2[]): Point2 {
  const n = poly.length;
  if (n === 0) return [0, 0];
  let cx = 0;
  let cz = 0;
  let area2 = 0;
  for (let i = 0; i < n; i++) {
    const [x1, z1] = poly[i];
    const [x2, z2] = poly[(i + 1) % n];
    const cross = x1 * z2 - x2 * z1;
    area2 += cross;
    cx += (x1 + x2) * cross;
    cz += (z1 + z2) * cross;
  }
  if (Math.abs(area2) < 1e-6) {
    let sx = 0;
    let sz = 0;
    for (const [x, z] of poly) {
      sx += x;
      sz += z;
    }
    return [sx / n, sz / n];
  }
  return [cx / (3 * area2), cz / (3 * area2)];
}

export function polyContains(poly: Point2[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function polyClosestOnBoundary(
  poly: Point2[],
  x: number,
  z: number,
): { x: number; z: number; d2: number; edgeIndex: number } {
  let bestD2 = Infinity;
  let bx = x;
  let bz = z;
  let edgeIndex = 0;
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i];
    const [cx, cz] = poly[(i + 1) % poly.length];
    const dx = cx - ax;
    const dz = cz - az;
    const len2 = dx * dx + dz * dz;
    const t = len2 > 1e-12 ? clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1) : 0;
    const px = ax + dx * t;
    const pz = az + dz * t;
    const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (d2 < bestD2) {
      bestD2 = d2;
      bx = px;
      bz = pz;
      edgeIndex = i;
    }
  }
  return { x: bx, z: bz, d2: bestD2, edgeIndex };
}

export function outwardNormal(
  poly: Point2[],
  edgeIndex: number,
): { nx: number; nz: number; len: number; mx: number; mz: number } {
  const a = poly[edgeIndex];
  const b = poly[(edgeIndex + 1) % poly.length];
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len = Math.hypot(dx, dz) || 1;
  let nx = -dz / len;
  let nz = dx / len;
  const mx = (a[0] + b[0]) * 0.5;
  const mz = (a[1] + b[1]) * 0.5;
  if (polyContains(poly, mx + nx * 0.35, mz + nz * 0.35)) {
    nx = -nx;
    nz = -nz;
  }
  return { nx, nz, len, mx, mz };
}
