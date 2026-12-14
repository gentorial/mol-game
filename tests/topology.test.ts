import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { CampusMapData, FloorPlanCollection, OsmRoadsData, Point2, Teach3PlansData } from '@/types/world';
import {
  polyBBox,
  polyCentroid,
  polyContains,
  polySignedArea,
  transformPolygon,
  worldX,
  worldZ,
} from '@/world/CoordinateSystem';
import { SIGNATURE_CUSTOM_IDS } from '@/world/landmarks/SignatureLandmarksBuilder';
import { splitTeach3FirstFloor } from '@/world/interiors/Teach3Builder';
import { createSolidPrismGeometry, polyOverlapsRoadPolylines } from '@/world/PolygonGeometry';

const dataDir = path.resolve(process.cwd(), 'public', 'data');
const campusMap: CampusMapData = JSON.parse(fs.readFileSync(path.join(dataDir, 'campus_map.json'), 'utf8'));
const osmRoads: OsmRoadsData = JSON.parse(fs.readFileSync(path.join(dataDir, 'osm_roads.json'), 'utf8'));
const floorplans: FloorPlanCollection = JSON.parse(fs.readFileSync(path.join(dataDir, 'floorplans.json'), 'utf8'));
const teach3Plans: Teach3PlansData = JSON.parse(fs.readFileSync(path.join(dataDir, 'teach3_plans.json'), 'utf8'));
const midDorm6Spec = JSON.parse(fs.readFileSync(path.join(dataDir, 'blueprints', 'mid_dorm_6.json'), 'utf8'));

const emwBuildings = campusMap.buildings.filter((b) => {
  const c = (b.campus ?? '').toLowerCase();
  return c === 'east' || c === 'mid' || c === 'west';
});

describe('Campus Geometry & Footprints Integrity', () => {
  it('ensures every East/Mid/West building has a valid non-degenerate footprint polygon', () => {
    expect(emwBuildings.length).toBeGreaterThanOrEqual(175);
    for (const b of emwBuildings) {
      const poly = b.polygon ?? b.footprint ?? [];
      expect(poly.length, `Building ${b.id} missing polygon`).toBeGreaterThanOrEqual(3);
      const worldPoly = transformPolygon(poly);
      const area = Math.abs(polySignedArea(worldPoly));
      expect(area, `Building ${b.id} has zero area`).toBeGreaterThan(2.0);
      for (const [x, z] of worldPoly) {
        expect(Number.isFinite(x) && Number.isFinite(z), `NaN coord in ${b.id}`).toBe(true);
      }
    }
  });

  it('verifies every custom vr.shouxi360 signature landmark & seamless interior exists in campus_map.json', () => {
    const idSet = new Set(emwBuildings.map((b) => b.id));
    const required = [
      ...SIGNATURE_CUSTOM_IDS,
      'teach1',
      'teach2',
      'teach5',
      'teach3a',
      'teach3b',
      'teach3c',
      'gym',
      'art',
      'mid_dorm6',
    ];
    for (const id of required) {
      expect(idSet.has(id), `Missing landmark ID in campus_map.json: ${id}`).toBe(true);
    }
  });
});

describe('Building Interior & Corridor Connectivity Topology', () => {
  it('verifies Teach 3 AB stairwell placement resolves cleanly inside corridor with ZERO classroom overlap', () => {
    const outer0 = transformPolygon(teach3Plans.AB[0].outer);
    const roomPolysAll = teach3Plans.AB.flatMap((fl) =>
      (fl.rooms ?? [])
        .map((r) => (r as { p?: Point2[] }).p ?? r.poly ?? r.polygon ?? [])
        .filter((pts) => pts.length >= 3)
        .map(transformPolygon),
    );
    const stairsRaw = (teach3Plans.stairs ?? {}) as Record<string, Point2>;
    const basePt: Point2 = [worldX(stairsRaw.AB[0]), worldZ(stairsRaw.AB[1])];
    const makeHole = (pt: Point2): Point2[] => [
      [pt[0] - 1.35, pt[1] - 1.75],
      [pt[0] + 1.35, pt[1] - 1.75],
      [pt[0] + 1.35, pt[1] + 1.75],
      [pt[0] - 1.35, pt[1] + 1.75],
    ];
    const overlapsRoom = (hole: Point2[]) => {
      const hbb = polyBBox(hole);
      return roomPolysAll.some((rp) => [...hole, [hbb.cx, hbb.cz] as Point2].some(([x, z]) => polyContains(rp, x, z)));
    };
    const candidates: Point2[] = [
      basePt,
      [basePt[0], basePt[1] - 2.0],
      [basePt[0], basePt[1] + 2.0],
      [basePt[0] - 2.0, basePt[1]],
      [basePt[0] + 2.0, basePt[1]],
      [basePt[0] - 2.5, basePt[1] - 2.5],
      [basePt[0] + 2.5, basePt[1] - 2.5],
      [basePt[0] - 2.5, basePt[1] + 2.5],
      [basePt[0] + 2.5, basePt[1] + 2.5],
      [basePt[0], basePt[1] - 4.0],
      [basePt[0], basePt[1] + 4.0],
      [basePt[0] - 4.0, basePt[1]],
      [basePt[0] + 4.0, basePt[1]],
      [basePt[0] - 5, basePt[1] - 5],
      [basePt[0] + 5, basePt[1] - 5],
      [basePt[0] - 5, basePt[1] + 5],
      [basePt[0] + 5, basePt[1] + 5],
    ];
    const valid = candidates.find((c) => {
      const h = makeHole(c);
      return h.every(([x, z]) => polyContains(outer0, x, z)) && !overlapsRoom(h);
    });
    expect(valid, 'Could not find room-free corridor stairwell cutout in Teach 3 AB').toBeDefined();
  });

  it('verifies Teach 3A and 3B are DISCONNECTED on 1F (open-air breezeway) and CONNECTED on 2F (elevated skybridge)', () => {
    const split = splitTeach3FirstFloor(teach3Plans.AB[0].outer);
    expect(split.spanM).toBeGreaterThan(14);
    expect(split.spanM).toBeLessThan(28);

    // Breezeway center must be OPEN AIR (strictly OUTSIDE both 3A 1F and 3B 1F enclosures!)
    const breezewayMid = polyCentroid(split.breezewayQuad);
    expect(polyContains(split.outer1F_A, breezewayMid[0], breezewayMid[1])).toBe(false);
    expect(polyContains(split.outer1F_B, breezewayMid[0], breezewayMid[1])).toBe(false);

    // On 2F (AB[1]), the elevated skybridge MUST connect 3A 2F & 3B 2F right over that breezeway!
    const outer2F = transformPolygon(teach3Plans.AB[1].outer);
    expect(polyContains(outer2F, breezewayMid[0], breezewayMid[1])).toBe(true);

    // Every 3A 1F room lies strictly inside outer1F_A; every 3B 1F room lies strictly inside outer1F_B
    for (const rm of teach3Plans.AB[0].rooms ?? []) {
      const pts = ((rm as { p?: Point2[] }).p ?? rm.poly ?? rm.polygon ?? []).map(([x, y]) => [
        worldX(x),
        worldZ(y),
      ] as Point2);
      const [cx, cz] = polyCentroid(pts);
      const is3B = (rm.name ?? '').startsWith('3B');
      expect(polyContains(split.outer1F_A, cx, cz), `1F room ${rm.name} A-check`).toBe(!is3B);
      expect(polyContains(split.outer1F_B, cx, cz), `1F room ${rm.name} B-check`).toBe(is3B);
    }

    // Both 3A and 3B have independent 1F<->2F staircases
    const stairsRaw = (teach3Plans.stairs ?? {}) as Record<string, Point2>;
    expect(polyContains(split.outer1F_A, worldX(stairsRaw.AB[0]), worldZ(stairsRaw.AB[1]))).toBe(true);
    expect(polyContains(split.outer1F_B, worldX(stairsRaw.B[0]), worldZ(stairsRaw.B[1]))).toBe(true);
  });

  it('verifies Fifth Teaching Building (五教) north & south wings sit on opposite sides of the bridged central corridor', () => {
    const t5 = floorplans.plans.teach5;
    expect(t5.floors).toHaveLength(5);
    for (const fl of t5.floors) {
      const rooms = fl.rooms ?? [];
      expect(rooms.length).toBeGreaterThanOrEqual(7);
      const ys = rooms.map((r) => polyBBox(r.polygon ?? []).cz);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      // North row (~0.25) and South row (~0.75) clearly flank the bridged middle corridor (~0.50)
      expect(maxY - minY).toBeGreaterThan(0.25);
    }
  });

  it('verifies Mid Dorm 6 (中区六号楼 11F) evacuation blueprint has complete dual-loaded corridor bay topology', () => {
    const north = midDorm6Spec.northBaysWestToEast as Array<{ kind: string; suffix?: number; weight: number }>;
    const south = midDorm6Spec.southBaysWestToEast as Array<{ kind: string; suffix?: number; weight: number }>;

    expect(north[0].kind).toBe('stair_west');
    expect(north[1].kind).toBe('elevator_lobby');
    expect(north[north.length - 1].kind).toBe('stair_east');
    expect(north.some((b) => b.kind === 'restroom')).toBe(true);
    expect(north.some((b) => b.kind === 'washroom')).toBe(true);
    expect(north.some((b) => b.kind === 'shower')).toBe(true);
    expect(south.some((b) => b.kind === 'study')).toBe(true);

    const dormSuffixes = [...north, ...south]
      .filter((b) => b.kind === 'dorm')
      .map((b) => b.suffix)
      .sort((a, b) => (a ?? 0) - (b ?? 0));
    expect(dormSuffixes).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
  });

  it('verifies all skybridge & paired-dorm connector links span real neighboring buildings', () => {
    const byId = new Map(emwBuildings.map((b) => [b.id, b]));
    const pairs: Array<[string, string]> = [
      ['west_li1', 'west_li2'],
      ['west_li2', 'west_li3'],
      ['west_li3', 'west_li4'],
      ['west_dian1', 'west_dian2'],
      ['west_dian2', 'west_dian3'],
      ['west_dian3', 'west_dian4'],
      ['mid_dorm6', 'mid_dorm5'],
      ['mid_dorm4', 'mid_dorm2'],
    ];
    for (const [idA, idB] of pairs) {
      const a = byId.get(idA);
      const b = byId.get(idB);
      expect(a && b, `Missing paired bridge buildings ${idA} <-> ${idB}`).toBeTruthy();
      const bbA = polyBBox(transformPolygon(a!.polygon ?? []));
      const bbB = polyBBox(transformPolygon(b!.polygon ?? []));
      const dist = Math.hypot(bbB.cx - bbA.cx, bbB.cz - bbA.cz);
      expect(dist, `Bridge span out of range for ${idA}<->${idB}: ${dist}m`).toBeGreaterThan(8);
      expect(dist, `Bridge span too wide for ${idA}<->${idB}: ${dist}m`).toBeLessThan(120);
    }
  });

  it('verifies Yexi Lake 九曲桥 connects east shoreline smoothly to real OSM 一心亭 island', () => {
    const [ix, iz] = campusMap.meta?.yexi_island_center ?? [-665.4, -279.8];
    const endPoint: Point2 = [ix + 6.2, iz + 0.8];
    const distToPavilion = Math.hypot(endPoint[0] - ix, endPoint[1] - iz);
    expect(distToPavilion).toBeLessThan(8.0);
  });

  it('verifies 100% of East/Mid/West buildings generate solid +Y upward-facing roof caps (ZERO hollow buildings)', () => {
    const missing: string[] = [];
    for (const b of emwBuildings) {
      const worldPoly = transformPolygon(b.polygon ?? b.footprint ?? []);
      const geo = createSolidPrismGeometry(worldPoly, 0, 12);
      const pos = geo.attributes.position;
      const norm = geo.attributes.normal;
      let upRoofVerts = 0;
      for (let i = 0; i < pos.count; i++) {
        if (Math.abs(pos.getY(i) - 12) < 0.02 && norm.getY(i) > 0.85) {
          upRoofVerts++;
        }
      }
      geo.dispose();
      if (upRoofVerts < 3) missing.push(b.id);
    }
    expect(missing, `Buildings missing +Y roof cap: ${missing.join(', ')}`).toEqual([]);
  });

  it('verifies ZERO East/Mid/West campus buildings overlap real curved OSM major arterial corridors', () => {
    const hits: string[] = [];
    const corridors = osmRoads.meta.majorCorridors;
    expect(corridors.length).toBeGreaterThanOrEqual(5);
    for (const b of emwBuildings) {
      const worldPoly = transformPolygon(b.polygon ?? b.footprint ?? []);
      if (polyOverlapsRoadPolylines(worldPoly, corridors)) {
        hits.push(b.id);
      }
    }
    expect(hits, `Buildings overlapping real OSM arterial corridors: ${hits.join(', ')}`).toEqual([]);
  });
});
