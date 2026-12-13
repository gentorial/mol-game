import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  METERS_PER_PX,
  pixelX,
  pixelY,
  polyBBox,
  polyCentroid,
  polyContains,
  worldX,
  worldZ,
} from '@/world/CoordinateSystem';
import {
  calcWeightedGpa,
  EXTERIOR_ONLY_RESTRICTED_IDS,
  GPA_VALUES,
  gpaIndex,
  snapGpa,
  SUBJECTS,
} from '@/gameplay/GameData';

describe('CoordinateSystem (USTC Map Registration)', () => {
  it('matches handover baseline scale (~1.888667 m/px) and round-trips accurately', () => {
    expect(METERS_PER_PX).toBeCloseTo(1.88866685, 6);
    expect(worldX(787)).toBeCloseTo(0, 6);
    expect(worldZ(640)).toBeCloseTo(0, 6);
    expect(pixelX(worldX(1208.6))).toBeCloseTo(1208.6, 5);
    expect(pixelY(worldZ(536.9))).toBeCloseTo(536.9, 5);
  });

  it('computes polygon containment, bbox, and centroid cleanly', () => {
    const square: Array<[number, number]> = [
      [0, 0],
      [10, 0],
      [10, 20],
      [0, 20],
    ];
    expect(polyContains(square, 5, 10)).toBe(true);
    expect(polyContains(square, -1, 10)).toBe(false);
    const bb = polyBBox(square);
    expect(bb.w).toBe(10);
    expect(bb.d).toBe(20);
    expect(polyCentroid(square)).toEqual([5, 10]);
  });
});

describe('GameData (GPA & Compliance Safeguards)', () => {
  it('enforces the exact 12 discrete GPA steps from 1.0 to 4.3', () => {
    expect(GPA_VALUES).toHaveLength(12);
    expect(GPA_VALUES[0]).toBe(1);
    expect(GPA_VALUES[GPA_VALUES.length - 1]).toBe(4.3);
    expect(snapGpa(3.65)).toBe(3.7);
    expect(gpaIndex(4.3) - gpaIndex(3.7)).toBe(2);
    expect(gpaIndex(4) - gpaIndex(2.7)).toBe(4);
  });

  it('calculates credit-weighted GPA across all 8 textbooks', () => {
    expect(SUBJECTS).toHaveLength(8);
    const all43: Record<string, number> = {};
    for (const s of SUBJECTS) all43[s.id] = 4.3;
    expect(calcWeightedGpa(all43)).toBe(4.3);
  });

  it('protects exterior-only restricted buildings from interior modeling', () => {
    expect(EXTERIOR_ONLY_RESTRICTED_IDS.has('east_matter_science')).toBe(true);
    expect(EXTERIOR_ONLY_RESTRICTED_IDS.has('matter_bld')).toBe(true);
  });
});

describe('Extracted Campus & Blueprint Data Integrity', () => {
  const dataDir = path.resolve(process.cwd(), 'public', 'data');

  it('contains extracted campus_map, floorplans, teach3_plans, and mid_dorm_6 blueprint', () => {
    const map = JSON.parse(fs.readFileSync(path.join(dataDir, 'campus_map.json'), 'utf8'));
    const plans = JSON.parse(fs.readFileSync(path.join(dataDir, 'floorplans.json'), 'utf8'));
    const t3 = JSON.parse(fs.readFileSync(path.join(dataDir, 'teach3_plans.json'), 'utf8'));
    const dorm6 = JSON.parse(
      fs.readFileSync(path.join(dataDir, 'blueprints', 'mid_dorm_6.json'), 'utf8'),
    );

    expect(map.buildings.length).toBeGreaterThan(180);
    expect(Object.keys(plans.plans)).toEqual(
      expect.arrayContaining(['teach1', 'teach2', 'teach5', 'teach3a', 'teach3c', 'gym', 'art']),
    );
    expect(t3.AB.length).toBe(5);
    expect(t3.C.length).toBe(3);
    expect(dorm6.floors).toBe(11);
    expect(dorm6.northBaysWestToEast.filter((b: { kind: string }) => b.kind === 'dorm')).toHaveLength(7);
    expect(dorm6.southBaysWestToEast.filter((b: { kind: string }) => b.kind === 'dorm')).toHaveLength(11);
  });
});
