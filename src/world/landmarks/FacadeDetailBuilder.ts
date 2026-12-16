import * as THREE from 'three';
import type { BuildingInstance, FacadeRefMap, Point2 } from '@/types/world';
import type { TerrainSystem } from '@/world/TerrainSystem';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';
import { ANIME_PALETTE, ToonMaterials } from '@/render/ToonMaterials';
import { polyClosestOnBoundary, polyContains, transformPolygon } from '@/world/CoordinateSystem';
import { isInstancedEastDormHero, SIGNATURE_CUSTOM_IDS } from '@/world/landmarks/SignatureLandmarksBuilder';
import { createSolidPrismGeometry } from '@/world/PolygonGeometry';

interface FacadeProfile {
  pitch: number;
  ratio: number;
  heightFrac: number;
  sillFrac: number;
  frameColor: number;
  glassColor: number;
  split: 'pair' | 'ribbon' | 'tall' | 'vent';
  ac: boolean;
}

const PROFILES: Record<string, FacadeProfile> = {
  residential: { pitch: 5.4, ratio: 0.64, heightFrac: 0.5, sillFrac: 0.24, frameColor: 0xf7f2e8, glassColor: 0x8cc2dc, split: 'pair', ac: true },
  academic: { pitch: 6.4, ratio: 0.78, heightFrac: 0.52, sillFrac: 0.24, frameColor: 0xf5efe3, glassColor: 0x8bc5e0, split: 'ribbon', ac: true },
  research: { pitch: 6.4, ratio: 0.74, heightFrac: 0.48, sillFrac: 0.28, frameColor: 0xeaf0f5, glassColor: 0x7cb6d4, split: 'ribbon', ac: true },
  civic: { pitch: 6.8, ratio: 0.72, heightFrac: 0.58, sillFrac: 0.2, frameColor: 0xf4ecdd, glassColor: 0x82bedb, split: 'tall', ac: false },
  sports: { pitch: 7.8, ratio: 0.82, heightFrac: 0.28, sillFrac: 0.54, frameColor: 0xeef4f8, glassColor: 0x87c2de, split: 'ribbon', ac: false },
  canteen: { pitch: 5.8, ratio: 0.8, heightFrac: 0.56, sillFrac: 0.22, frameColor: 0xf7f0e2, glassColor: 0x90cbe3, split: 'pair', ac: true },
  utility: { pitch: 7.6, ratio: 0.44, heightFrac: 0.24, sillFrac: 0.54, frameColor: 0xdce2e8, glassColor: 0x738a99, split: 'vent', ac: false },
  public: { pitch: 6.0, ratio: 0.64, heightFrac: 0.48, sillFrac: 0.26, frameColor: 0xf2ece2, glassColor: 0x88c0dc, split: 'pair', ac: false },
};

function classifyProfile(b: BuildingInstance): string {
  if (/泵房|配电|开关站|变电|电源房|换热|交换站|保障站/.test(b.name)) return 'utility';
  if (b.type === 'dorm') return 'residential';
  if (b.type === 'lab') return 'research';
  if (b.type === 'sports') return 'sports';
  if (b.type === 'teaching') return 'academic';
  if (b.type === 'library' || b.type === 'landmark') return 'civic';
  if (b.type === 'canteen') return 'canteen';
  return 'public';
}

function hashId(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

/**
 * Builds high-efficiency batched anime 3D facade details across all exterior campus buildings:
 *  - Recessed sky-blue cartoon glass windows with crisp dark ink frames & mullions
 *  - Horizontal cornice bands, deep roof eaves, roof crowns, and vertical architectural fins
 *    driven by public vr.shouxi360.com observations (public/data/facade_refs.json)
 *  - Entrance canopies & outdoor AC units (matching Doubao anime campus reference art)
 *  - All merged into just 3 draw calls (solid trim + anime glass + ink lines) for 60 FPS!
 */
export function buildCampusFacadeDetails(
  buildings: BuildingInstance[],
  facadeRefs: FacadeRefMap,
  terrain: TerrainSystem,
  materials: ToonMaterials,
  v21ReplacedIds?: Set<string>,
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'batched-anime-facades';

  const trimPos: number[] = [];
  const trimCol: number[] = [];
  const glassPos: number[] = [];
  const glassCol: number[] = [];
  const linePos: number[] = [];
  const lineCol: number[] = [];

  const colorCache = new Map<number, [number, number, number]>();
  const rgb = (hex: number): [number, number, number] => {
    let v = colorCache.get(hex);
    if (!v) {
      const c = new THREE.Color(hex);
      v = [c.r, c.g, c.b];
      colorCache.set(hex, v);
    }
    return v;
  };

  const pushQuad = (
    posDst: number[],
    colDst: number[],
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    hex: number,
  ) => {
    posDst.push(...a, ...b, ...c, ...a, ...c, ...d);
    const col = rgb(hex);
    for (let i = 0; i < 6; i++) colDst.push(col[0], col[1], col[2]);
  };

  const pushLine = (a: [number, number, number], b: [number, number, number], hex: number) => {
    linePos.push(...a, ...b);
    const col = rgb(hex);
    lineCol.push(col[0], col[1], col[2], col[0], col[1], col[2]);
  };

  const inkHex = materials.inkColor;

  for (const b of buildings) {
    if (
      b.hasInterior ||
      SIGNATURE_CUSTOM_IDS.has(b.id) ||
      SIGNATURE_CUSTOM_IDS.has(b.mapId) ||
      v21ReplacedIds?.has(b.id) ||
      v21ReplacedIds?.has(b.mapId) ||
      isInstancedEastDormHero(b)
    ) continue; // Interior, signature, V21 & instanced Blender hero buildings own custom facades
    if (b.polygon.length < 3 || b.height < 3.0) continue;

    const ref = facadeRefs[b.id] ?? facadeRefs[b.mapId];
    const profKey = ref && PROFILES[ref.category] ? ref.category : classifyProfile(b);
    const prof = { ...PROFILES[profKey] };
    const features = new Set(ref?.features ?? []);
    const seed = hashId(b.mapId || b.id);

    if (features.has('vertical-bays')) {
      prof.ratio = 0.52;
      prof.heightFrac = 0.6;
      prof.sillFrac = 0.2;
      prof.split = 'tall';
    }
    if (features.has('ribbon-windows')) {
      prof.ratio = 0.9;
      prof.heightFrac = 0.44;
      prof.split = 'ribbon';
    }
    if (features.has('window-grid')) {
      prof.ratio = 0.8;
      prof.heightFrac = 0.58;
      prof.split = 'ribbon';
    }
    if (features.has('solid-piers')) {
      prof.ratio = Math.min(0.6, prof.ratio);
    }

    const floors = Math.max(1, Math.min(b.floors, 16));
    const storey = b.height / floors;
    const pad = b.baseY;

    // Pick longest facade edge as primary entrance frontage
    let frontIdx = 0;
    let maxEdgeLen = 0;
    for (let i = 0; i < b.polygon.length; i++) {
      const a = b.polygon[i];
      const e = b.polygon[(i + 1) % b.polygon.length];
      const len = Math.hypot(e[0] - a[0], e[1] - a[1]);
      if (len > maxEdgeLen) {
        maxEdgeLen = len;
        frontIdx = i;
      }
    }

    for (let i = 0; i < b.polygon.length; i++) {
      const a = b.polygon[i];
      const e = b.polygon[(i + 1) % b.polygon.length];
      const dx = e[0] - a[0];
      const dz = e[1] - a[1];
      const L = Math.hypot(dx, dz);
      if (L < 1.8) continue;

      const tx = dx / L;
      const tz = dz / L;
      const mx = (a[0] + e[0]) * 0.5;
      const mz = (a[1] + e[1]) * 0.5;
      let nx = -tz;
      let nz = tx;
      if (polyContains(b.polygon, mx + nx * 0.15, mz + nz * 0.15)) {
        nx = -nx;
        nz = -nz;
      }

      const proj = (u: number, y: number, out: number): [number, number, number] => [
        a[0] + tx * u + nx * out,
        pad + y,
        a[1] + tz * u + nz * out,
      ];

      // 1. Crisp roof cornice / wide eaves / roof crown (driven by vr.shouxi360.com observations)
      const eaveDepth = features.has('deep-roof-edge')
        ? 0.9
        : features.has('wide-eaves')
          ? 0.65
          : 0.36;
      const eaveOut = features.has('wide-eaves') || features.has('deep-roof-edge') ? 0.55 : 0.24;
      pushQuad(
        trimPos,
        trimCol,
        proj(0, b.height - eaveDepth, 0.04),
        proj(L, b.height - eaveDepth, 0.04),
        proj(L, b.height - 0.04, eaveOut),
        proj(0, b.height - 0.04, eaveOut),
        prof.frameColor,
      );
      pushLine(proj(0, b.height - eaveDepth, eaveOut + 0.01), proj(L, b.height - eaveDepth, eaveOut + 0.01), inkHex);

      if (features.has('roof-crown')) {
        for (let u = 2.0; u < L - 1.5; u += 4.2) {
          pushLine(proj(u, b.height - storey * 0.45, 0.22), proj(u, b.height + 0.4, 0.22), inkHex);
        }
      }

      // 2. Signature entrance canopy + glazed lobby frontage on primary edge
      if (i === frontIdx && L > 7) {
        const canopyW = Math.min(8.5, L * 0.36);
        const u0 = L * 0.5 - canopyW * 0.5;
        const u1 = L * 0.5 + canopyW * 0.5;
        const cy = Math.min(b.height * 0.65, Math.max(3.1, storey * 0.88));
        const outD = features.has('flat-canopy') || features.has('glass-entry') ? 1.85 : 1.1;

        // Canopy slab top & fascia
        pushQuad(trimPos, trimCol, proj(u0, cy, 0.04), proj(u1, cy, 0.04), proj(u1, cy, outD), proj(u0, cy, outD), 0xf6f0e4);
        pushQuad(trimPos, trimCol, proj(u0, cy, outD), proj(u1, cy, outD), proj(u1, cy + 0.28, outD), proj(u0, cy + 0.28, outD), 0xdad0be);
        pushLine(proj(u0, cy + 0.28, outD + 0.01), proj(u1, cy + 0.28, outD + 0.01), inkHex);
        pushLine(proj(u0, cy, outD + 0.01), proj(u1, cy, outD + 0.01), inkHex);

        // Glass lobby doors underneath canopy
        const localG = Math.max(0, terrain.heightAt(mx, mz) - pad);
        if (cy > localG + 2.0) {
          pushQuad(
            glassPos,
            glassCol,
            proj(u0 + 0.4, localG + 0.05, 0.09),
            proj(u1 - 0.4, localG + 0.05, 0.09),
            proj(u1 - 0.4, cy - 0.08, 0.09),
            proj(u0 + 0.4, cy - 0.08, 0.09),
            0x6ba7c7,
          );
          for (let m = 0; m <= 4; m++) {
            const mu = u0 + 0.4 + ((u1 - u0 - 0.8) * m) / 4;
            pushLine(proj(mu, localG + 0.05, 0.12), proj(mu, cy - 0.08, 0.12), inkHex);
          }
        }
      }

      // 3. Per-floor anime glass windows + vertical fins + AC outdoor units
      if (L < 2.8) continue;
      const cols = Math.max(1, Math.floor(L / (prof.pitch + (seed % 4) * 0.22)));
      const dw = L / cols;
      const drawFloors = Math.min(floors, 12);

      for (let f = 0; f < drawFloors; f++) {
        const yFloor = (f / drawFloors) * b.height;
        const floorSpan = b.height / drawFloors;

        // Horizontal anime floor band line
        if (f > 0 && (features.has('horizontal-bands') || profKey === 'academic' || profKey === 'research')) {
          pushQuad(
            trimPos,
            trimCol,
            proj(0, yFloor - 0.1, 0.06),
            proj(L, yFloor - 0.1, 0.06),
            proj(L, yFloor + 0.1, 0.06),
            proj(0, yFloor + 0.1, 0.06),
            prof.frameColor,
          );
        }

        for (let j = 0; j < cols; j++) {
          const uCenter = (j + 0.5) * dw;
          // Skip ground-floor window right behind front canopy
          if (f === 0 && i === frontIdx && Math.abs(uCenter - L * 0.5) < Math.min(4.8, L * 0.24)) continue;

          const wx = a[0] + tx * uCenter;
          const wz = a[1] + tz * uCenter;
          const localG = terrain.heightAt(wx, wz) - pad;
          const lo = Math.max(yFloor + floorSpan * prof.sillFrac, localG + 0.4);
          const hi = Math.min(yFloor + floorSpan * (prof.sillFrac + prof.heightFrac), b.height - 0.55);
          if (hi - lo < 0.55) continue;

          const winW = Math.min(dw * prof.ratio, profKey === 'sports' ? 6.5 : 4.8);
          const left = uCenter - winW * 0.5;
          const right = uCenter + winW * 0.5;

          // Sky-blue anime glass pane slightly proud of exterior wall
          const gA = proj(left, lo, 0.08);
          const gB = proj(right, lo, 0.08);
          const gC = proj(right, hi, 0.08);
          const gD = proj(left, hi, 0.08);
          pushQuad(glassPos, glassCol, gA, gB, gC, gD, prof.glassColor);

          // Crisp anime diagonal highlight stripe inside glass (classic cel-shaded window sheen!)
          const h0 = proj(left + winW * 0.14, lo + (hi - lo) * 0.12, 0.095);
          const h1 = proj(left + winW * 0.36, hi - (hi - lo) * 0.1, 0.095);
          pushLine(h0, h1, 0xdff4ff);

          // Window frame & mullions
          const fA = proj(left, lo, 0.11);
          const fB = proj(right, lo, 0.11);
          const fC = proj(right, hi, 0.11);
          const fD = proj(left, hi, 0.11);
          pushLine(fA, fB, inkHex);
          pushLine(fB, fC, inkHex);
          pushLine(fC, fD, inkHex);
          pushLine(fD, fA, inkHex);

          // Projecting cream window sill ledge
          pushQuad(
            trimPos,
            trimCol,
            proj(left - 0.06, lo - 0.08, 0.04),
            proj(right + 0.06, lo - 0.08, 0.04),
            proj(right + 0.06, lo, 0.18),
            proj(left - 0.06, lo, 0.18),
            prof.frameColor,
          );

          if (prof.split === 'ribbon') {
            for (const k of [1 / 3, 2 / 3]) {
              pushLine(proj(left + winW * k, lo, 0.11), proj(left + winW * k, hi, 0.11), inkHex);
            }
            const midY = lo + (hi - lo) * 0.7;
            pushLine(proj(left, midY, 0.11), proj(right, midY, 0.11), inkHex);
          } else {
            pushLine(proj(uCenter, lo, 0.11), proj(uCenter, hi, 0.11), inkHex);
          }

          // Sparse anime AC outdoor unit beside dorm/academic windows
          if (prof.ac && lo > localG + 2.2 && (j + f * 3 + i + seed) % 6 === 0 && dw - winW > 0.9) {
            const acU = Math.min(L - 0.6, right + 0.45);
            const acY = lo + 0.15;
            const acW = 0.78;
            const acH = 0.52;
            const f0 = proj(acU - acW * 0.5, acY, 0.34);
            const f1 = proj(acU + acW * 0.5, acY, 0.34);
            const f2 = proj(acU + acW * 0.5, acY + acH, 0.34);
            const f3 = proj(acU - acW * 0.5, acY + acH, 0.34);
            const t2 = proj(acU + acW * 0.5, acY + acH, 0.04);
            const t3 = proj(acU - acW * 0.5, acY + acH, 0.04);
            pushQuad(trimPos, trimCol, f0, f1, f2, f3, 0xd8dfd9);
            pushQuad(trimPos, trimCol, f3, f2, t2, t3, 0xe8ece8);
            pushLine(f0, f1, inkHex);
            pushLine(f1, f2, inkHex);
            pushLine(f2, f3, inkHex);
            pushLine(f3, f0, inkHex);
          }
        }
      }
    }
  }

  const makeMesh = (pos: number[], col: number[], isGlass: boolean) => {
    if (pos.length === 0) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const mat = materials.getToon(0xffffff, {
      doubleSide: true,
      polygonOffset: true,
      transparent: isGlass,
      opacity: isGlass ? 0.88 : 1.0,
    });
    mat.vertexColors = true;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = !isGlass;
    group.add(mesh);
  };

  makeMesh(trimPos, trimCol, false);
  makeMesh(glassPos, glassCol, true);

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

  return group;
}

/**
 * West Campus Library 12-Story Main Tower (西区图书馆主塔 5F–12F rising over the 4F podium).
 * Uses the exact registered hexagonal tower ring from legacy 03z_west_library.js.
 */
export function buildWestLibraryTower(
  buildings: BuildingInstance[],
  materials: ToonMaterials,
  physics: PhysicsWorld,
): THREE.Group | null {
  const lib = buildings.find((b) => b.id === 'west_library' || b.mapId === 'west_library');
  if (!lib) return null;

  const group = new THREE.Group();
  group.name = 'west-library-tower';

  const ringPx: Point2[] = [
    [480, 513],
    [493, 505],
    [501, 513],
    [498, 522],
    [487, 526],
    [481, 522],
  ];
  const ring = transformPolygon(ringPx);
  const podiumY = lib.baseY + Math.min(lib.height, 14.4);
  const towerFloors = 8;
  const storeyH = 3.6;
  const towerH = towerFloors * storeyH; // +28.8m (12F total!)

  const geo = createSolidPrismGeometry(ring, podiumY, podiumY + towerH, { uvScale: 0.14 });

  const towerMesh = new THREE.Mesh(geo, materials.getToon(ANIME_PALETTE.librarySand));
  towerMesh.castShadow = true;
  towerMesh.receiveShadow = true;
  materials.addOutline(towerMesh, 26);
  group.add(towerMesh);

  // Iconic decorative roof crown (100% solid roof!)
  const crownGeo = createSolidPrismGeometry(ring, podiumY + towerH, podiumY + towerH + 1.4, { uvScale: 0.14 });
  const crown = new THREE.Mesh(crownGeo, materials.getToon(0xf6efe2));
  materials.addOutline(crown, 24);
  group.add(crown);

  // Batched vertical bay windows on all 6 faces of the 8-story tower
  const winVerts: number[] = [];
  const lineVerts: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const c = ring[(i + 1) % ring.length];
    const dx = c[0] - a[0];
    const dz = c[1] - a[1];
    const L = Math.hypot(dx, dz);
    let nx = -dz / L;
    let nz = dx / L;
    if (polyContains(ring, (a[0] + c[0]) * 0.5 + nx * 0.1, (a[1] + c[1]) * 0.5 + nz * 0.1)) {
      nx = -nx;
      nz = -nz;
    }
    const at = (u: number, y: number, off = 0.09): [number, number, number] => [
      a[0] + (dx * u) / L + nx * off,
      y,
      a[1] + (dz * u) / L + nz * off,
    ];
    const count = Math.max(2, Math.floor(L / 3.45));
    for (let f = 0; f < towerFloors; f++) {
      const y = podiumY + f * storeyH;
      for (let j = 0; j < count; j++) {
        const u = (L * (j + 0.5)) / count;
        const hw = Math.min(1.05, (L / count) * 0.34);
        const p0 = at(u - hw, y + 0.72);
        const p1 = at(u + hw, y + 0.72);
        const p2 = at(u + hw, y + 2.75);
        const p3 = at(u - hw, y + 2.75);
        winVerts.push(...p0, ...p1, ...p2, ...p0, ...p2, ...p3);
        lineVerts.push(...p0, ...p1, ...p1, ...p2, ...p2, ...p3, ...p3, ...p0);
      }
    }
  }

  const wGeo = new THREE.BufferGeometry();
  wGeo.setAttribute('position', new THREE.Float32BufferAttribute(winVerts, 3));
  wGeo.computeVertexNormals();
  group.add(new THREE.Mesh(wGeo, materials.getToon(0x7eb8d6, { doubleSide: true })));

  const lGeo = new THREE.BufferGeometry();
  lGeo.setAttribute('position', new THREE.Float32BufferAttribute(lineVerts, 3));
  group.add(new THREE.LineSegments(lGeo, materials.getLine(materials.inkColor)));

  // Physics collider for the upper tower
  const posAttr = geo.attributes.position;
  const verts = new Float32Array(posAttr.count * 3);
  for (let i = 0; i < posAttr.count; i++) {
    verts[i * 3] = posAttr.getX(i);
    verts[i * 3 + 1] = posAttr.getY(i);
    verts[i * 3 + 2] = posAttr.getZ(i);
  }
  const indices = new Uint32Array(posAttr.count);
  for (let i = 0; i < posAttr.count; i++) indices[i] = i;
  physics.addTrimeshCollider(verts, indices);

  return group;
}

/**
 * Elevated skybridges & ground passages connecting West Campus Li 1-4 (力1-4楼) and Dian 1-4 (电1-4楼),
 * matching Handover Section 7.2 B ("西区力1-4楼 / 电1-4楼 注意穿过建筑物的通道和天桥").
 */
export function buildCampusSkybridges(
  buildings: BuildingInstance[],
  materials: ToonMaterials,
  physics: PhysicsWorld,
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'west-campus-skybridges';

  const pairs: Array<[string, string]> = [
    ['west_li1', 'west_li2'],
    ['west_li2', 'west_li3'],
    ['west_li3', 'west_li4'],
    ['west_dian1', 'west_dian2'],
    ['west_dian2', 'west_dian3'],
    ['west_dian3', 'west_dian4'],
  ];

  for (const [idA, idB] of pairs) {
    const a = buildings.find((b) => b.id === idA || b.mapId === idA);
    const b = buildings.find((x) => x.id === idB || x.mapId === idB);
    if (!a || !b) continue;

    // Find true closest exterior wall pair between building A and building B so bridges NEVER float in mid-air!
    let bestD2 = Infinity;
    let ptA: Point2 = [a.center.x, a.center.z];
    let ptB: Point2 = [b.center.x, b.center.z];
    for (const va of a.polygon) {
      const cp = polyClosestOnBoundary(b.polygon, va[0], va[1]);
      if (cp.d2 < bestD2) {
        bestD2 = cp.d2;
        ptA = va;
        ptB = [cp.x, cp.z];
      }
    }
    for (const vb of b.polygon) {
      const cp = polyClosestOnBoundary(a.polygon, vb[0], vb[1]);
      if (cp.d2 < bestD2) {
        bestD2 = cp.d2;
        ptA = [cp.x, cp.z];
        ptB = vb;
      }
    }

    const dx = ptB[0] - ptA[0];
    const dz = ptB[1] - ptA[1];
    const gap = Math.hypot(dx, dz);
    if (gap < 1.0 || gap > 55) continue;

    const midX = (ptA[0] + ptB[0]) * 0.5;
    const midZ = (ptA[1] + ptB[1]) * 0.5;
    const deckY = Math.max(a.baseY, b.baseY) + 5.2; // 2F elevated bridge with clear roadway underneath!
    // Extend 1.8m cleanly into BOTH building shells so ZERO gap shows at either wall junction!
    const bridgeLen = gap + 3.6;
    const bridgeW = 3.6;
    const bridgeH = 3.2;
    const rotY = -Math.atan2(dz, dx);

    const bGroup = new THREE.Group();
    bGroup.position.set(midX, deckY, midZ);
    bGroup.rotation.y = rotY;

    // Floor & roof slabs
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(bridgeLen, 0.35, bridgeW),
      materials.getToon(ANIME_PALETTE.teachCream),
    );
    materials.addOutline(floor, 25);
    bGroup.add(floor);

    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(bridgeLen, 0.35, bridgeW + 0.3),
      materials.getToon(ANIME_PALETTE.roofTrim),
    );
    roof.position.y = bridgeH;
    materials.addOutline(roof, 25);
    bGroup.add(roof);

    // Glazed side walls with vertical steel mullions
    for (const sz of [-bridgeW * 0.48, bridgeW * 0.48]) {
      const glass = new THREE.Mesh(
        new THREE.BoxGeometry(bridgeLen, bridgeH - 0.35, 0.08),
        materials.getGlass(),
      );
      glass.position.set(0, bridgeH * 0.5, sz);
      materials.addOutline(glass, 25, 0x4f748e);
      bGroup.add(glass);
    }

    group.add(bGroup);
    physics.addBoxCollider(midX, deckY + bridgeH * 0.5, midZ, bridgeLen * 0.5, bridgeH * 0.5, bridgeW * 0.5, rotY);
  }

  return group;
}
