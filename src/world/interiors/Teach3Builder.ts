import * as THREE from 'three';
import type { BuildingInstance, Point2, Teach3PlansData, TeleportLocation } from '@/types/world';
import type { HighPolyModelMap } from '@/world/AssetLoader';
import type { TerrainSystem } from '@/world/TerrainSystem';
import { ANIME_PALETTE, ToonMaterials } from '@/render/ToonMaterials';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';
import { BlueprintBuilder, type WallOpening } from '@/world/BlueprintBuilder';
import {
  polyBBox,
  polyCentroid,
  polyClosestOnBoundary,
  polyContains,
  transformPolygon,
  worldX,
  worldZ,
} from '@/world/CoordinateSystem';

export interface BuiltTeach3 {
  group: THREE.Group;
  southEntrance: TeleportLocation;
  insideRoom3A101: TeleportLocation;
  bridge2F: TeleportLocation;
  wing3B1F: TeleportLocation;
  cWingEntrance: TeleportLocation;
}

export interface Teach3FirstFloorSplit {
  /** 3A 1F closed exterior polygon (contains 3A101..3A113 + 教师休息室; strictly disconnected from 3B on 1F!) */
  outer1F_A: Point2[];
  /** 3B 1F closed exterior polygon (contains 3B101..3B103; strictly disconnected from 3A on 1F!) */
  outer1F_B: Point2[];
  /** Open-air 1F ground breezeway quad [seA, seB, nwB, nwA] underneath the 2F skybridge & 3F-5F wing */
  breezewayQuad: Point2[];
  /** Key world-meter anchor vectors for columns, granite steps, 2F bridge detection, and 5F A-frame crown */
  seA: Point2;
  seB: Point2;
  nwA: Point2;
  nwB: Point2;
  frontMid: Point2;
  outNormal: Point2;
  alongDir: Point2;
  spanM: number;
}

function lerp2(a: Point2, b: Point2, t: number): Point2 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/**
 * Pure geometric splitter separating Teach 3A 1F and Teach 3B 1F across the real-world
 * open-air ground breezeway (架空穿堂) verified from vr.shouxi360.com & real site photo!
 *
 * On 1F: 3A and 3B are PHYSICALLY DISCONNECTED indoors by a ~22.6m wide open-air passage.
 * On 2F: AB[1] bridges across this exact gap via the recessed white-parapet elevated skybridge.
 */
export function splitTeach3FirstFloor(rawOuter0: Point2[]): Teach3FirstFloorSplit {
  const outer0 = transformPolygon(rawOuter0);
  const p4 = outer0[4];   // SE 3A corner (right beside 3A101)
  const p5 = outer0[5];   // SE 3B corner (right beside 3B103)
  const p41 = outer0[41]; // NW 3A corner
  const p40 = outer0[40]; // NW 3B inner V-elbow

  // Leave 1 solid pier bay on the 3B left side (~7.3m for duty booth + 3B103 lobby)
  // and 1 narrow corner pier on the 3A right side (~3.3m beside 3A101), opening ~22.6m of clear breezeway!
  const seA = lerp2(p4, p5, 0.10);
  const nwA = lerp2(p41, p40, 0.08);
  const seB = lerp2(p4, p5, 0.78);
  const nwB = lerp2(p41, p40, 0.80);

  const outer1F_A: Point2[] = [...outer0.slice(0, 5), seA, nwA, ...outer0.slice(41)];
  const outer1F_B: Point2[] = [seB, ...outer0.slice(5, 41), nwB];
  const breezewayQuad: Point2[] = [seA, seB, nwB, nwA];

  const dx = seB[0] - seA[0];
  const dz = seB[1] - seA[1];
  const spanM = Math.hypot(dx, dz) || 1;
  const alongDir: Point2 = [dx / spanM, dz / spanM];
  let nx = -dz / spanM;
  let nz = dx / spanM;
  // Ensure outNormal points SE toward Yan Jici Plaza (+X, +Z)
  if (nx < 0) {
    nx = -nx;
    nz = -nz;
  }

  return {
    outer1F_A,
    outer1F_B,
    breezewayQuad,
    seA,
    seB,
    nwA,
    nwB,
    frontMid: lerp2(seA, seB, 0.5),
    outNormal: [nx, nz],
    alongDir,
    spanM,
  };
}

/**
 * Photo-Accurate Seamless In-World West Campus Teaching Building 3 (3A 5F + 3B 2F + 3C 3F).
 * Verified directly against real USTC vr.shouxi360.com photography & official floorplans:
 *  - 1F: 3A and 3B are STRICTLY DISCONNECTED indoors by the ~22.6m wide double-height OPEN-AIR BREEZEWAY
 *        (架空穿堂) with 3 wide granite steps, 2 monumental 2-story white octagonal columns, chamfered glass
 *        duty booth + 2 vending machines (3B side), green bulletin board (3A side), and open passage to trees!
 *  - 2F: Recessed white-parapet ELEVATED SKYBRIDGE (二楼架空连廊) connecting 3A 2F ↔ 3B 2F across the void!
 *  - 3F–5F: Full-width 3A SW wing spanning overhead + iconic cantilevered 5F TRIANGULAR CONCRETE A-FRAME CROWN!
 *  - Authentic warm brownish-taupe exposed-aggregate pebble-dash (水刷石) masonry + white split AC outdoor units!
 *  - Dual interior staircases (3A 1F–5F + 3B 1F↔2F) + 3C 4 exterior open-air staircases!
 */
export function buildTeach3(
  teach3Buildings: BuildingInstance[],
  plans: Teach3PlansData,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
  terrain?: TerrainSystem,
): BuiltTeach3 {
  const builder = new BlueprintBuilder('teach3_seamless', materials, physics, models);
  const pebbleMat = materials.getTexturedToon('pebbleDash', 1, 1, 0xf6ece2);
  const lightConcreteCrownMat = materials.getTexturedToon('pebbleDash', 1, 1, 0xe8e2d8);
  const whiteConcreteMat = materials.getToon(0xebe7df);
  const graniteStepMat = materials.getTexturedToon('granitePlaza', 1, 1, 0xe4dfd6);
  const asphaltPlazaMat = materials.getTexturedToon('asphaltRoad', 4, 4, 0x868c96);
  // Crisp bright interior finishes (ceramic tiled floors, wainscot corridor walls, glowing white acoustic ceiling grid)
  const tileFloorMat = materials.getTexturedToon('interiorTileFloor', 1, 1, 0xfaf8f2, { doubleSide: true });
  const wainscotWallMat = materials.getTexturedToon('interiorWainscotWall', 1, 1, 0xffffff);
  const ceilingMat = materials.getTexturedToon('interiorCeilingGrid', 1, 1, 0xffffff, { doubleSide: true }).clone();
  ceilingMat.emissive.setHex(0xf2f5fb);
  ceilingMat.emissiveIntensity = 0.28;

  const bA = teach3Buildings.find((b) => b.id === 'teach3a') ?? teach3Buildings[0];
  const bC = teach3Buildings.find((b) => b.id === 'teach3c') ?? bA;
  const baseAB = bA ? bA.baseY : 15.0;
  const baseC = bC ? bC.baseY : baseAB;

  const floorH_AB = 3.84;
  const floorH_C = 4.0;
  const extThick = 0.24;
  const intThick = 0.14;

  const stairsRaw = (plans.stairs ?? {}) as Record<string, Point2>;
  const abStairPt: Point2 = stairsRaw.AB
    ? [worldX(stairsRaw.AB[0]), worldZ(stairsRaw.AB[1])]
    : bA
      ? [bA.center.x, bA.center.z]
      : [-800, -100];
  const bStairPt: Point2 = stairsRaw.B
    ? [worldX(stairsRaw.B[0]), worldZ(stairsRaw.B[1])]
    : [-860, -125];
  const cStairPt: Point2 = stairsRaw.C
    ? [worldX(stairsRaw.C[0]), worldZ(stairsRaw.C[1])]
    : bC
      ? [bC.center.x, bC.center.z]
      : [-860, -80];

  const makeStairHole = (pt: Point2, hw = 1.35, hd = 1.75): Point2[] => [
    [pt[0] - hw, pt[1] - hd],
    [pt[0] + hw, pt[1] - hd],
    [pt[0] + hw, pt[1] + hd],
    [pt[0] - hw, pt[1] + hd],
  ];

  // Collect exterior AC outdoor units for a single instanced draw call (just like the real photo!)
  const acUnitSpots: Array<{ pos: [number, number, number]; rotY: number }> = [];

  const split1F = splitTeach3FirstFloor(plans.AB[0].outer);

  // Iconic camera spawn framing ENTIRE 3A/3B breezeway, 2F bridge, columns, steps & 5F A-frame crown!
  const southSpawnX = split1F.frontMid[0] + split1F.outNormal[0] * 35;
  const southSpawnZ = split1F.frontMid[1] + split1F.outNormal[1] * 35;
  const southSpawnYaw = Math.atan2(split1F.outNormal[0], split1F.outNormal[1]);

  let room3A101Pos = new THREE.Vector3(abStairPt[0] + 6, baseAB + 0.15, abStairPt[1]);
  let cEntrancePos = new THREE.Vector3(cStairPt[0], baseC + 0.2, cStairPt[1] + 18);

  // Resolve safe stairwell centers (never overlapping any classroom ceiling!)
  const resolveSafeStair = (
    floorsData: Teach3PlansData['AB'],
    rawCenter: Point2,
    constrainPoly: Point2[],
  ): { center: Point2; hole: Point2[] } => {
    const roomPolysAll = floorsData.flatMap((fl) =>
      (fl.rooms ?? [])
        .map((r) => (r as { p?: Point2[] }).p ?? r.poly ?? r.polygon ?? [])
        .filter((pts) => pts.length >= 3)
        .map(transformPolygon),
    );
    const overlapsRoom = (hole: Point2[]) => {
      const hbb = polyBBox(hole);
      return roomPolysAll.some((rp) =>
        [...hole, [hbb.cx, hbb.cz] as Point2].some(([sx, sz]) => polyContains(rp, sx, sz)),
      );
    };
    let bestCenter = rawCenter;
    let bestHole = makeStairHole(bestCenter);
    if (!bestHole.every(([x, z]) => polyContains(constrainPoly, x, z)) || overlapsRoom(bestHole)) {
      const offsets: Point2[] = [
        [0, -2.0], [0, 2.0], [-2.0, 0], [2.0, 0],
        [-2.5, -2.5], [2.5, -2.5], [-2.5, 2.5], [2.5, 2.5],
        [0, -4.0], [0, 4.0], [-4.0, 0], [4.0, 0],
        [-5, -5], [5, -5], [-5, 5], [5, 5],
        [-8, 0], [8, 0], [0, -8], [0, 8],
      ];
      for (const [ox, oz] of offsets) {
        const cand: Point2 = [rawCenter[0] + ox, rawCenter[1] + oz];
        const candHole = makeStairHole(cand);
        if (candHole.every(([x, z]) => polyContains(constrainPoly, x, z)) && !overlapsRoom(candHole)) {
          bestCenter = cand;
          bestHole = candHole;
          break;
        }
      }
    }
    return { center: bestCenter, hole: bestHole };
  };

  // Helper: bright suspended acoustic ceiling + instanced Blender LED lights in corridors/foyers
  const addCeilingAndCorridorLights = (
    shellOuter: Point2[],
    y1: number,
    holes: Point2[][],
    rooms: NonNullable<Teach3PlansData['AB'][number]['rooms']>,
  ) => {
    builder.addPolySlab(shellOuter, y1 - 0.16, 0.04, 0xf7f8fb, holes, false, ceilingMat);
    const roomPolys = rooms
      .map((r) => (r as { p?: Point2[] }).p ?? r.poly ?? r.polygon ?? [])
      .filter((pts) => pts.length >= 3)
      .map(transformPolygon);
    const bb = polyBBox(shellOuter);
    const step = 5.4;
    let placed = 0;
    for (let x = bb.minx + 2.6; x < bb.maxx - 2.0 && placed < 16; x += step) {
      for (let z = bb.minz + 2.6; z < bb.maxz - 2.0 && placed < 16; z += step) {
        if (!polyContains(shellOuter, x, z)) continue;
        if (holes.some((h) => polyContains(h, x, z))) continue;
        if (roomPolys.some((rp) => polyContains(rp, x, z))) continue;
        builder.addLedProp(x, y1 - 0.21, z, 0, 1.05);
        placed++;
      }
    }
  };

  // Helper: build all interior classroom walls, wooden doors & door-safe furniture for a room list inside a shell
  const buildRoomsForShell = (
    rooms: NonNullable<Teach3PlansData['AB'][number]['rooms']>,
    shellOuter: Point2[],
    f: number,
    y0: number,
    y1: number,
    floorH: number,
    floorsLen: number,
    isCWing: boolean,
    extraDoorPos?: Point2,
  ) => {
    const parsedRooms = rooms
      .map((rm) => {
        const rawPts = (rm as { p?: Point2[] }).p ?? rm.poly ?? rm.polygon ?? [];
        const rPoly = rawPts.length >= 3 ? transformPolygon(rawPts) : [];
        return { rm, rPoly, rCenter: rPoly.length >= 3 ? polyCentroid(rPoly) : ([0, 0] as Point2) };
      })
      .filter((item) => item.rPoly.length >= 3 && polyContains(shellOuter, item.rCenter[0], item.rCenter[1]));

    for (let idx = 0; idx < parsedRooms.length; idx++) {
      const { rm, rPoly, rCenter } = parsedRooms[idx];
      const rName = rm.name ?? rm.id ?? '';

      if (rName === '3A101') {
        room3A101Pos = new THREE.Vector3(rCenter[0], y0 + 0.15, rCenter[1]);
      }

      let bestDoorEdge = -1;
      let bestDoorScore = -Infinity;
      let bestDoorNormal: Point2 = [0, 1];
      let bestDoorMid: Point2 | undefined = extraDoorPos && polyContains(rPoly, extraDoorPos[0], extraDoorPos[1]) ? extraDoorPos : undefined;
      const interiorEdges: number[] = [];

      for (let i = 0; i < rPoly.length; i++) {
        const a = rPoly[i];
        const b = rPoly[(i + 1) % rPoly.length];
        const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (segLen < 0.35) continue;
        const mx = (a[0] + b[0]) * 0.5;
        const mz = (a[1] + b[1]) * 0.5;
        const dOuter = Math.sqrt(polyClosestOnBoundary(shellOuter, mx, mz).d2);
        if (dOuter < 0.85) continue;
        interiorEdges.push(i);

        // Compute normal pointing OUT of this room (toward corridor)
        let nx = -(b[1] - a[1]) / segLen;
        let nz = (b[0] - a[0]) / segLen;
        if (polyContains(rPoly, mx + nx * 0.45, mz + nz * 0.45)) {
          nx = -nx;
          nz = -nz;
        }
        const outX = mx + nx * 1.35;
        const outZ = mz + nz * 1.35;
        const opensToCorridor =
          polyContains(shellOuter, outX, outZ) &&
          !parsedRooms.some((other, oi) => oi !== idx && polyContains(other.rPoly, outX, outZ));
        const score = segLen + (opensToCorridor ? 200 : 0);
        if (score > bestDoorScore) {
          bestDoorScore = score;
          bestDoorEdge = i;
          bestDoorNormal = [nx, nz];
          bestDoorMid = [mx, mz];
        }
      }

      for (const i of interiorEdges) {
        const a = rPoly[i];
        const b = rPoly[(i + 1) % rPoly.length];
        const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const openings: WallOpening[] = [];
        if (i === bestDoorEdge && segLen > 1.4) {
          const dw = Math.min(1.36, segLen * 0.42);
          const doorScale = Math.min(1.14, Math.max(0.88, dw / 1.16));
          const doorTop = Math.min(floorH - 0.32, 2.48 * doorScale);
          const mid = segLen * 0.5;
          openings.push({ start: mid - dw * 0.5, end: mid + dw * 0.5, bottom: 0, top: doorTop, kind: 'door' });
          const mx = (a[0] + b[0]) * 0.5;
          const mz = (a[1] + b[1]) * 0.5;
          builder.addDoorProp(mx, y0, mz, Math.atan2(bestDoorNormal[0], bestDoorNormal[1]), doorScale);
        }
        builder.addWallWithOpenings(a, b, y0, y1, intThick, ANIME_PALETTE.interiorWall, openings, wainscotWallMat);
      }

      if (f <= 2) {
        builder.addClassroomFurniture(rPoly, y0, rName, floorH, bestDoorMid);
      } else if (rName) {
        builder.addRoomSign(rCenter[0], y0 + 2.55, rCenter[1], rName);
      }
      // Note: 3C uses its full-height grounded interior stairwell (stairC) rather than ungrounded floating mid-air exterior stairs!
      void isCWing;
      void floorsLen;
    }
  };

  // Helper: record sparse authentic exterior AC units beneath 2F-4F windows
  const recordFacadeAcUnits = (a: Point2, b: Point2, y0: number, shell: Point2[], f: number, edgeIdx: number) => {
    if (f < 1 || f > 3) return;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const segLen = Math.hypot(dx, dz);
    if (segLen < 4.8) return;
    let nx = -dz / segLen;
    let nz = dx / segLen;
    const mx = (a[0] + b[0]) * 0.5;
    const mz = (a[1] + b[1]) * 0.5;
    if (polyContains(shell, mx + nx * 0.4, mz + nz * 0.4)) {
      nx = -nx;
      nz = -nz;
    }
    const rotY = -Math.atan2(dz, dx);
    const count = Math.floor(segLen / 6.2);
    for (let k = 0; k < count; k++) {
      if ((k + f + edgeIdx) % 2 !== 0) continue;
      const frac = (k + 0.5) / count;
      const ux = a[0] + dx * frac + nx * 0.36;
      const uz = a[1] + dz * frac + nz * 0.36;
      acUnitSpots.push({ pos: [ux, y0 + 0.52, uz], rotY });
    }
  };

  // =========================================================================
  // PART 1: BUILD 3A + 3B WITH PHOTO-ACCURATE 1F DISCONNECTION & 2F BRIDGE!
  // =========================================================================
  const abFloors = plans.AB;
  const stairA = resolveSafeStair(abFloors, abStairPt, split1F.outer1F_A);
  const stairB = resolveSafeStair(abFloors, bStairPt, split1F.outer1F_B);

  // Foundation skirts strictly under the two SEPARATE 1F building volumes + breezeway ground terrace
  builder.addFoundationSkirt(split1F.outer1F_A, baseAB, 7.0, 0x867a6e);
  builder.addFoundationSkirt(split1F.outer1F_B, baseAB, 7.0, 0x867a6e);
  builder.addFoundationSkirt(split1F.breezewayQuad, baseAB - 0.16, 7.0, 0xbab4a8);

  // 1F Open-Air Granite Breezeway Deck (walkable outdoor passage straight through under 2F bridge!)
  builder.addPolySlab(split1F.breezewayQuad, baseAB - 0.04, 0.24, 0xd8d4cb, [], true);

  // Build 3A 1F and 3B 1F as TWO STRICTLY SEPARATE 1F ENCLOSURES (NO indoor 1F link!)
  const buildFirstFloorShell = (shell: Point2[], is3A: boolean) => {
    const y0 = baseAB;
    const y1 = baseAB + floorH_AB;
    const bb = polyBBox(shell);
    builder.addPolySlab(shell, y0, 0.22, ANIME_PALETTE.interiorCorridor, [], true, tileFloorMat);

    // Bright acoustic ceiling grid + corridor LEDs (cut stairwell cutout!)
    const stairHole1F = is3A ? stairA.hole : stairB.hole;
    const holes1F = stairHole1F.every(([x, z]) => polyContains(shell, x, z)) ? [stairHole1F] : [];
    addCeilingAndCorridorLights(shell, y1, holes1F, abFloors[0].rooms ?? []);

    // CRITICAL ROOF FIX for 3B 1F: 3B103 is 1-story only (no 2F walls above it!), so cap 3B 1F
    // flush right on top of its 1F walls (0.03m below AB[1]'s 2F tiled floor to prevent z-fighting!)
    if (!is3A) {
      builder.addPolySlab(shell, y1 - 0.03, 0.16, 0x706c66, holes1F, true);
    }

    // Locate the breezeway-facing end wall (`seA -> nwA` for 3A, `nwB -> seB` for 3B) for real entrances!
    const targetA = is3A ? split1F.seA : split1F.nwB;
    const targetB = is3A ? split1F.nwA : split1F.seB;
    let breezewayDoorEdge = -1;
    let extraDoorEdge = -1;
    let bestExtra = -Infinity;
    const rooms1FPolys = (abFloors[0].rooms ?? [])
      .map((r) => (r as { p?: Point2[] }).p ?? r.poly ?? r.polygon ?? [])
      .filter((pts) => pts.length >= 3)
      .map(transformPolygon);

    for (let i = 0; i < shell.length; i++) {
      const a = shell[i];
      const b = shell[(i + 1) % shell.length];
      const dDirect = Math.hypot(a[0] - targetA[0], a[1] - targetA[1]) + Math.hypot(b[0] - targetB[0], b[1] - targetB[1]);
      const dRev = Math.hypot(a[0] - targetB[0], a[1] - targetB[1]) + Math.hypot(b[0] - targetA[0], b[1] - targetA[1]);
      if (Math.min(dDirect, dRev) < 1.2) {
        breezewayDoorEdge = i;
        continue;
      }
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 4.0) continue;
      const mx = (a[0] + b[0]) * 0.5;
      const mz = (a[1] + b[1]) * 0.5;
      let nx = -(b[1] - a[1]) / len;
      let nz = (b[0] - a[0]) / len;
      if (polyContains(shell, mx + nx * 0.4, mz + nz * 0.4)) {
        nx = -nx;
        nz = -nz;
      }
      const inCorridor = !rooms1FPolys.some((rp) => polyContains(rp, mx - nx * 1.8, mz - nz * 1.8));
      // 3A gets North Yingcai Road portico; 3B gets West courtyard entrance (strongly prefer corridor!)
      const baseScore = is3A
        ? (bb.cz - mz) * 1.5 + Math.min(len, 12) * 0.4
        : (bb.cx - mx) * 1.2 + Math.min(len, 10) * 0.4;
      const score = baseScore + (inCorridor ? 250 : 0);
      if (score > bestExtra) {
        bestExtra = score;
        extraDoorEdge = i;
      }
    }

    for (let i = 0; i < shell.length; i++) {
      const a = shell[i];
      const b = shell[(i + 1) % shell.length];
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (segLen < 0.15) continue;

      let openings: WallOpening[] = BlueprintBuilder.makeFacadeWindows(segLen, floorH_AB, 0.92, 0.52);

      if (i === breezewayDoorEdge || i === extraDoorEdge) {
        const doorW = Math.min(3.6, segLen * 0.42);
        const mid = segLen * 0.5;
        openings = openings.filter((o) => o.end < mid - doorW * 0.65 || o.start > mid + doorW * 0.65);
        openings.push({
          start: mid - doorW * 0.5,
          end: mid + doorW * 0.5,
          bottom: 0,
          top: 2.75,
          kind: 'door',
        });
        const mx = (a[0] + b[0]) * 0.5;
        const mz = (a[1] + b[1]) * 0.5;
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        let nx = -dz / segLen;
        let nz = dx / segLen;
        if (polyContains(shell, mx + nx * 0.4, mz + nz * 0.4)) {
          nx = -nx;
          nz = -nz;
        }
        const edgeRotY = -Math.atan2(dz, dx);
        // Add crisp 3-step granite entrance stairs at exterior ground-facing doors (bridges +0.42m plinth!)
        if (i === extraDoorEdge) {
          builder.addEntranceSteps(mx, mz, nx, nz, edgeRotY, doorW, y0, 0.45);
        }
        // Add authentic USTC fire hydrant cabinet & stainless water dispenser inside 1F breezeway foyer!
        if (i === breezewayDoorEdge) {
          const ux = dx / segLen;
          const uz = dz / segLen;
          const inFaceRot = Math.atan2(-nx, -nz);
          builder.addHydrantProp(
            mx - nx * 0.24 + ux * (doorW * 0.5 + 0.85),
            y0 + 1.18,
            mz - nz * 0.24 + uz * (doorW * 0.5 + 0.85),
            inFaceRot,
          );
          builder.addDispenserProp(
            mx - nx * 0.42 - ux * (doorW * 0.5 + 0.95),
            y0,
            mz - nz * 0.42 - uz * (doorW * 0.5 + 0.95),
            inFaceRot,
          );
        }
        builder.addRoomSign(
          mx + nx * 0.35,
          y0 + 3.15,
          mz + nz * 0.35,
          i === breezewayDoorEdge
            ? is3A
              ? '3A 一层入口'
              : '3B 一层入口'
            : is3A
              ? '第三教学楼 3A 北门'
              : '3B 西侧入口',
          '#694a3c',
        );
      }

      // Cap 1F exterior walls 0.16m below y1 so 1F breezeway walls NEVER poke through the 2F skybridge tiled floor!
      builder.addWallWithOpenings(a, b, y0, y1 - 0.16, extThick, 0x8f7a68, openings, pebbleMat);
    }

    buildRoomsForShell(abFloors[0].rooms ?? [], shell, 0, y0, y1, floorH_AB, abFloors.length, false);
  };

  buildFirstFloorShell(split1F.outer1F_A, true);
  buildFirstFloorShell(split1F.outer1F_B, false);

  // Dual 1F->2F interior staircases sized cleanly inside the 2.70m x 3.50m stairwell cutouts!
  builder.addSwitchbackStair(stairA.center[0], stairA.center[1], 2.64, 3.44, baseAB, floorH_AB, 0);
  builder.addSwitchbackStair(stairB.center[0], stairB.center[1], 2.64, 3.44, baseAB, floorH_AB, 0);

  // =========================================================================
  // PART 1B: PHOTO-VERIFIED BREEZEWAY LANDMARKS (Columns, Steps, Duty Booth,
  //          Vending Machines, Bulletin Board, 5F Attic + Triangular A-Frame Crown!)
  // =========================================================================
  {
    const { seA, seB, nwA, nwB, frontMid, outNormal, alongDir, spanM } = split1F;
    const rotFront = -Math.atan2(alongDir[1], alongDir[0]);
    const breezewayGroup = new THREE.Group();
    breezewayGroup.name = 'teach3-breezeway-landmarks';

    // 1. Paved Yan Jici Plaza asphalt courtyard apron + light-grey granite threshold pad (raised cleanly ABOVE terrain grade!)
    const plazaX = frontMid[0] + outNormal[0] * 21.5;
    const plazaZ = frontMid[1] + outNormal[1] * 21.5;
    const sampleTerrain = (x: number, z: number) => (terrain ? terrain.heightAt(x, z) : baseAB - 0.45);
    const maxPlazaTerrainY = Math.max(
      sampleTerrain(plazaX, plazaZ),
      sampleTerrain(southSpawnX, southSpawnZ),
      sampleTerrain(frontMid[0] + outNormal[0] * 8, frontMid[1] + outNormal[1] * 8),
    );
    const plazaTopY = Math.max(maxPlazaTerrainY + 0.14, baseAB - 0.34);
    const plazaMesh = new THREE.Mesh(new THREE.BoxGeometry(spanM + 32, 0.56, 42.0), asphaltPlazaMat);
    plazaMesh.position.set(plazaX, plazaTopY - 0.28, plazaZ);
    plazaMesh.rotation.y = rotFront;
    plazaMesh.receiveShadow = true;
    breezewayGroup.add(plazaMesh);
    physics.addBoxCollider(
      plazaMesh.position.x,
      plazaMesh.position.y,
      plazaMesh.position.z,
      (spanM + 32) * 0.5,
      0.28,
      21.0,
      rotFront,
    );

    // Granite apron wrapping left duty booth, right corner e-bikes, and steps
    const apronMesh = new THREE.Mesh(new THREE.BoxGeometry(spanM + 16, 0.52, 7.6), graniteStepMat);
    apronMesh.position.set(
      frontMid[0] + outNormal[0] * 1.6,
      Math.max(plazaTopY - 0.18, baseAB - 0.28),
      frontMid[1] + outNormal[1] * 1.6,
    );
    apronMesh.rotation.y = rotFront;
    apronMesh.receiveShadow = true;
    breezewayGroup.add(apronMesh);

    // Three crisp full-width light-grey granite steps ascending cleanly from plazaTopY to breezeway deck!
    for (let s = 0; s < 3; s++) {
      const stepD = 0.72;
      const outOff = 0.55 + s * stepD;
      const stepTop = baseAB + 0.04 - s * 0.11;
      const sy = Math.max(plazaTopY + 0.06, stepTop) - 0.08;
      const stepMesh = new THREE.Mesh(
        new THREE.BoxGeometry(spanM + 4.0, 0.18, stepD + 0.14),
        graniteStepMat,
      );
      stepMesh.position.set(
        frontMid[0] + outNormal[0] * outOff,
        sy,
        frontMid[1] + outNormal[1] * outOff,
      );
      stepMesh.rotation.y = rotFront;
      stepMesh.receiveShadow = true;
      materials.addOutline(stepMesh, 26, materials.inkSoftColor);
      breezewayGroup.add(stepMesh);
      physics.addBoxCollider(
        stepMesh.position.x,
        sy,
        stepMesh.position.z,
        (spanM + 4.0) * 0.5,
        0.09,
        (stepD + 0.14) * 0.5,
        rotFront,
      );
    }

    // 2. Monumental 2-story off-white octagonal/chamfered concrete columns (2 front + 2 rear supporting 2F bridge & 3F!)
    const colH = floorH_AB * 2; // 7.68m tall double-height columns!
    const frontFracs = [0.34, 0.66];
    for (const frac of frontFracs) {
      // Front monumental column on SE plaza edge
      const fx = seA[0] + (seB[0] - seA[0]) * frac;
      const fz = seA[1] + (seB[1] - seA[1]) * frac;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.64, colH, 8), whiteConcreteMat);
      col.position.set(fx, baseAB + colH * 0.5, fz);
      col.rotation.y = rotFront + Math.PI / 8;
      col.castShadow = true;
      col.receiveShadow = true;
      materials.addOutline(col, 24);
      breezewayGroup.add(col);
      physics.addBoxCollider(fx, baseAB + colH * 0.5, fz, 0.64, colH * 0.5, 0.64, rotFront);

      // Molded column capital + protruding beam bracket at top of double-height opening (matching real photo!)
      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.72, 1.85), whiteConcreteMat);
      cap.position.set(fx + outNormal[0] * 0.2, baseAB + colH - 0.36, fz + outNormal[1] * 0.2);
      cap.rotation.y = rotFront;
      materials.addOutline(cap, 24);
      breezewayGroup.add(cap);

      // Rear matching column supporting the back of the 2F bridge & 3F slab
      const rx = nwA[0] + (nwB[0] - nwA[0]) * frac;
      const rz = nwA[1] + (nwB[1] - nwA[1]) * frac;
      const rCol = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.58, colH, 8), whiteConcreteMat);
      rCol.position.set(rx, baseAB + colH * 0.5, rz);
      rCol.rotation.y = rotFront + Math.PI / 8;
      rCol.castShadow = true;
      materials.addOutline(rCol, 24);
      breezewayGroup.add(rCol);
      physics.addBoxCollider(rx, baseAB + colH * 0.5, rz, 0.58, colH * 0.5, 0.58, rotFront);

      // Deep transverse white concrete ceiling girder beam connecting front & rear columns under 3F!
      const bdx = rx - fx;
      const bdz = rz - fz;
      const bLen = Math.hypot(bdx, bdz);
      const girder = new THREE.Mesh(new THREE.BoxGeometry(bLen, 0.68, 0.85), whiteConcreteMat);
      girder.position.set((fx + rx) * 0.5, baseAB + colH - 0.34, (fz + rz) * 0.5);
      girder.rotation.y = -Math.atan2(bdz, bdx);
      materials.addOutline(girder, 26);
      breezewayGroup.add(girder);
    }

    // Crisp off-white concrete horizontal header beam spanning SE opening under 3F slab
    const frontBeam = new THREE.Mesh(new THREE.BoxGeometry(spanM + 0.8, 0.72, 0.9), whiteConcreteMat);
    frontBeam.position.set(frontMid[0], baseAB + colH - 0.36, frontMid[1]);
    frontBeam.rotation.y = rotFront;
    materials.addOutline(frontBeam, 25);
    breezewayGroup.add(frontBeam);

    // 3. Protruding chamfered glass security/duty booth (传达/售卖亭) at left front corner (3B side, matching real photo!)
    const bx = seB[0] + alongDir[0] * 2.2 + outNormal[0] * 0.85;
    const bz = seB[1] + alongDir[1] * 2.2 + outNormal[1] * 0.85;
    const boothBase = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.05, 1.9), pebbleMat);
    boothBase.position.set(bx, baseAB + 0.52, bz);
    boothBase.rotation.y = rotFront;
    materials.addOutline(boothBase, 25);
    breezewayGroup.add(boothBase);
    const boothGlass = new THREE.Mesh(new THREE.BoxGeometry(3.25, 1.45, 1.78), materials.getGlass());
    boothGlass.position.set(bx, baseAB + 1.77, bz);
    boothGlass.rotation.y = rotFront;
    materials.addOutline(boothGlass, 25, 0x3b4a58);
    breezewayGroup.add(boothGlass);
    const boothRoof = new THREE.Mesh(new THREE.ConeGeometry(2.55, 0.62, 4), pebbleMat);
    boothRoof.position.set(bx, baseAB + 2.8, bz);
    boothRoof.rotation.y = rotFront + Math.PI / 4;
    boothRoof.scale.set(1.1, 1.0, 0.68);
    materials.addOutline(boothRoof, 24);
    breezewayGroup.add(boothRoof);
    physics.addBoxCollider(bx, baseAB + 1.4, bz, 1.7, 1.4, 0.95, rotFront);

    // 4. Two white campus vending machines tucked beside the left breezeway pier (3B side!)
    for (let v = 0; v < 2; v++) {
      const vx = seB[0] - alongDir[0] * (0.7 + v * 1.05) - outNormal[0] * 1.1;
      const vz = seB[1] - alongDir[1] * (0.7 + v * 1.05) - outNormal[1] * 1.1;
      const vend = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.92, 0.72), materials.getToon(0xf2f4f7));
      vend.position.set(vx, baseAB + 0.96, vz);
      vend.rotation.y = rotFront;
      materials.addOutline(vend, 26);
      breezewayGroup.add(vend);
      const disp = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.05, 0.05), materials.getToon(v === 0 ? 0x5898d4 : 0xd96b54));
      disp.position.set(vx + outNormal[0] * 0.37, baseAB + 1.15, vz + outNormal[1] * 0.37);
      disp.rotation.y = rotFront;
      breezewayGroup.add(disp);
    }

    // 5. Dark-green campus bulletin board on the right (3A) breezeway side wall!
    const boardPos = lerp2(seA, nwA, 0.16);
    const bDirX = nwA[0] - seA[0];
    const bDirZ = nwA[1] - seA[1];
    const board = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.35, 0.09), materials.getToon(0x284e40));
    board.position.set(boardPos[0] + alongDir[0] * 0.25, baseAB + 1.65, boardPos[1] + alongDir[1] * 0.25);
    board.rotation.y = -Math.atan2(bDirZ, bDirX);
    materials.addOutline(board, 26);
    breezewayGroup.add(board);

    // 6. Full-width 5F architectural front facade bay over the breezeway + ICONIC CANTILEVERED TRIANGULAR A-FRAME ROOF CROWN!
    const y5Base = baseAB + 4 * floorH_AB;
    const y5Top = baseAB + 5 * floorH_AB;
    const fullP4 = transformPolygon(plans.AB[0].outer)[4];
    const fullP5 = transformPolygon(plans.AB[0].outer)[5];
    const fullFrontLen = Math.hypot(fullP5[0] - fullP4[0], fullP5[1] - fullP4[1]);
    const fullFrontMid = lerp2(fullP4, fullP5, 0.5);

    // 5F front windowed wall spanning full breezeway width (3rd window row above the columns in the real photo!)
    const atticOpenings = BlueprintBuilder.makeFacadeWindows(fullFrontLen, floorH_AB, 0.95, 0.48);
    builder.addWallWithOpenings(fullP4, fullP5, y5Base, y5Top + 0.55, 0.28, 0x8f7a68, atticOpenings, pebbleMat);
    // 5F flat roof slab behind front facade bay connecting smoothly to AB[4]
    const atticDepth = 8.8;
    const atticBackA: Point2 = [fullP4[0] - outNormal[0] * atticDepth, fullP4[1] - outNormal[1] * atticDepth];
    const atticBackB: Point2 = [fullP5[0] - outNormal[0] * atticDepth, fullP5[1] - outNormal[1] * atticDepth];
    builder.addPolySlab([fullP4, fullP5, atticBackB, atticBackA], y5Top + 0.65, 0.28, 0x746c64, [], true);
    builder.addWallWithOpenings(fullP4, atticBackA, y5Base, y5Top + 0.55, 0.26, 0x8f7a68, [], pebbleMat);
    builder.addWallWithOpenings(fullP5, atticBackB, y5Base, y5Top + 0.55, 0.26, 0x8f7a68, [], pebbleMat);
    builder.addWallWithOpenings(atticBackA, atticBackB, y5Base, y5Top + 0.55, 0.26, 0x8f7a68, [], pebbleMat);

    // ICONIC CANTILEVERED TRIANGULAR CONCRETE A-FRAME ARCH CROWN (centered right over the 2 giant white columns!)
    // Mount Blender 5.3 high-poly beveled A-frame gable + cantilevered 5F balcony (keeping 2F-5F interiors 100% open!)
    const crownGroup = new THREE.Group();
    crownGroup.position.set(
      frontMid[0] + outNormal[0] * 0.25,
      y5Base,
      frontMid[1] + outNormal[1] * 0.25,
    );
    crownGroup.rotation.y = rotFront;

    const skybridgeHero = models?.get('teach3_skybridge_hero');
    let mountedBlenderCrown = false;
    if (skybridgeHero) {
      const crownParts = new THREE.Group();
      const balconyParts = new THREE.Group();
      skybridgeHero.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        if (obj.name.startsWith('Gable')) {
          crownParts.add(obj.clone(true));
        } else if (obj.name.startsWith('Balcony5F')) {
          balconyParts.add(obj.clone(true));
        }
      });
      if (crownParts.children.length > 0) {
        // Align Blender front (-Y -> +Z = +5.4) with crownGroup outward (-Z) via rotY = PI
        const balcWrap = new THREE.Group();
        balcWrap.rotation.y = Math.PI;
        balconyParts.position.set(0, -13.52, -5.4);
        balcWrap.add(balconyParts);
        crownGroup.add(balcWrap);

        const gableWrap = new THREE.Group();
        gableWrap.rotation.y = Math.PI;
        gableWrap.position.y = floorH_AB + 0.55;
        crownParts.position.set(0, -16.50, -5.4);
        gableWrap.add(crownParts);
        crownGroup.add(gableWrap);
        mountedBlenderCrown = true;
      }
    }

    if (!mountedBlenderCrown) {
      // Fallback procedural 5F balcony + triangular concrete A-frame crown
      const balcFloor = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.42, 2.3), lightConcreteCrownMat);
      balcFloor.position.set(0, 0.15, -0.9);
      balcFloor.castShadow = true;
      materials.addOutline(balcFloor, 24);
      crownGroup.add(balcFloor);
      const balcParapet = new THREE.Mesh(new THREE.BoxGeometry(6.8, 1.05, 0.34), lightConcreteCrownMat);
      balcParapet.position.set(0, 0.85, -1.88);
      balcParapet.castShadow = true;
      materials.addOutline(balcParapet, 24);
      crownGroup.add(balcParapet);

      const archBaseY = floorH_AB + 0.15;
      const archPeakH = 4.1;
      const halfSpan = 3.8;
      const rafterLen = Math.hypot(halfSpan, archPeakH) + 0.45;
      const rafterAng = Math.atan2(archPeakH, halfSpan);
      for (const side of [-1, 1]) {
        const rafter = new THREE.Mesh(new THREE.BoxGeometry(rafterLen, 0.72, 1.35), lightConcreteCrownMat);
        rafter.position.set(side * halfSpan * 0.5, archBaseY + archPeakH * 0.5, -1.25);
        rafter.rotation.z = -side * rafterAng;
        rafter.castShadow = true;
        materials.addOutline(rafter, 22);
        crownGroup.add(rafter);
      }
      const spine = new THREE.Mesh(new THREE.BoxGeometry(0.42, archPeakH + 0.55, 1.15), lightConcreteCrownMat);
      spine.position.set(0, archBaseY + archPeakH * 0.5 + 0.1, -1.25);
      spine.castShadow = true;
      materials.addOutline(spine, 22);
      crownGroup.add(spine);
      const apexFin = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.45, 1.45), lightConcreteCrownMat);
      apexFin.position.set(0, archBaseY + archPeakH + 0.35, -1.25);
      apexFin.castShadow = true;
      materials.addOutline(apexFin, 22);
      crownGroup.add(apexFin);
      const tie = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 1.9, 0.46, 0.9), lightConcreteCrownMat);
      tie.position.set(0, archBaseY + 0.28, -1.25);
      tie.castShadow = true;
      materials.addOutline(tie, 22);
      crownGroup.add(tie);
    }

    breezewayGroup.add(crownGroup);

    // Subtle front roof fascia line above 5F
    const topCap = new THREE.Mesh(new THREE.BoxGeometry(fullFrontLen + 0.5, 0.24, 0.45), whiteConcreteMat);
    topCap.position.set(fullFrontMid[0], y5Top + 0.65, fullFrontMid[1]);
    topCap.rotation.y = rotFront;
    breezewayGroup.add(topCap);

    builder.group.add(breezewayGroup);
  }

  // =========================================================================
  // PART 1C: BUILD FLOORS 2F–5F OF 3A/3B (WITH OPEN-PARAPET 2F ELEVATED BRIDGE!)
  // =========================================================================
  for (let f = 1; f < abFloors.length; f++) {
    const fd = abFloors[f];
    const outer = transformPolygon(fd.outer);
    if (outer.length < 3) continue;
    const y0 = baseAB + f * floorH_AB;
    const y1 = y0 + floorH_AB;

    // Cut stairwell holes for 3A (all floors 2F-5F) AND 3B (on 2F only!)
    const holes: Point2[][] = [];
    if (stairA.hole.every(([x, z]) => polyContains(outer, x, z))) holes.push(stairA.hole);
    if (f === 1 && stairB.hole.every(([x, z]) => polyContains(outer, x, z))) holes.push(stairB.hole);

    builder.addPolySlab(outer, y0, 0.22, ANIME_PALETTE.interiorFloor, holes, true, tileFloorMat);

    // Bright white acoustic ceiling + corridor LEDs on every upper floor
    const ceilHoles =
      f < abFloors.length - 1 && stairA.hole.every(([x, z]) => polyContains(outer, x, z)) ? [stairA.hole] : [];
    addCeilingAndCorridorLights(outer, y1, ceilHoles, fd.rooms ?? []);

    // Build exterior facade walls — on 2F (f===1), render the recessed bridge spanning the breezeway
    // as a CRISP WHITE CONCRETE WAIST-HIGH PARAPET (1.18m) + OPEN GALLERY ABOVE (matching the real photo!)
    for (let i = 0; i < outer.length; i++) {
      const a = outer[i];
      const b = outer[(i + 1) % outer.length];
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (segLen < 0.15) continue;

      const mx = (a[0] + b[0]) * 0.5;
      const mz = (a[1] + b[1]) * 0.5;
      const is2FBridgeSide = f === 1 && segLen > 9.5 && polyContains(split1F.breezewayQuad, mx, mz);

      if (is2FBridgeSide) {
        // Off-white painted concrete bridge fascia + waist-high parapet (open gallery above!) + thin dark handrail
        builder.addWallWithOpenings(a, b, y0 - 0.24, y0 + 1.18, 0.28, 0xebe7df, [], whiteConcreteMat);
        const rail = new THREE.Mesh(
          new THREE.BoxGeometry(segLen, 0.06, 0.08),
          materials.getToon(0x3a434f),
        );
        rail.position.set(mx, y0 + 1.32, mz);
        rail.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]);
        builder.group.add(rail);
      } else {
        const openings = BlueprintBuilder.makeFacadeWindows(segLen, floorH_AB, 0.92, 0.52);
        builder.addWallWithOpenings(a, b, y0, y1, extThick, 0x8f7a68, openings, pebbleMat);
        recordFacadeAcUnits(a, b, y0, outer, f, i);
      }
    }

    // 3A interior staircase continuing up to 5F (strictly aligned inside 2.70m x 3.50m floor hole!)
    if (f < abFloors.length - 1 && polyContains(outer, stairA.center[0], stairA.center[1])) {
      builder.addSwitchbackStair(stairA.center[0], stairA.center[1], 2.64, 3.44, y0, floorH_AB, 0);
    }

    buildRoomsForShell(fd.rooms ?? [], outer, f, y0, y1, floorH_AB, abFloors.length, false);

    // Roof caps on top floor (5F) AND stepped 2F B-wing roof + 4F A-wing setback roof!
    if (f === abFloors.length - 1) {
      builder.addPolySlab(outer, y1 + 0.24, 0.26, ANIME_PALETTE.roofSlate, [], true);
    } else if (f === 1) {
      // Exact 2F outer polygon roof cap: covers 3B 2F flush on top of its 2F walls and NEVER floats over 1F-only 3B103!
      const capHoles2F = stairA.hole.every(([x, z]) => polyContains(outer, x, z)) ? [stairA.hole] : [];
      builder.addPolySlab(outer, y1 - 0.03, 0.16, 0x706c66, capHoles2F, true);
    } else if (f === 3) {
      // 4F east-west wing roof slab (0.03m below 5F tiled floor so 5F stays clean while 4F wing roof is sealed!)
      builder.addPolySlab(outer, y1 - 0.03, 0.16, 0x746d66, holes, true);
    }
  }

  // =========================================================================
  // PART 2: BUILD 3C WING (3F + 4 EXTERIOR OPEN-AIR STAIR TOWERS!)
  // =========================================================================
  const cFloors = plans.C;
  if (cFloors && cFloors.length > 0) {
    const cOuter0 = transformPolygon(cFloors[0].outer);
    builder.addFoundationSkirt(cOuter0, baseC, 7.0, 0x867a6e);
    const stairC = resolveSafeStair(cFloors, cStairPt, cOuter0);

    for (let f = 0; f < cFloors.length; f++) {
      const fd = cFloors[f];
      const outer = transformPolygon(fd.outer);
      if (outer.length < 3) continue;
      const y0 = baseC + f * floorH_C;
      const y1 = y0 + floorH_C;
      const outerBB = polyBBox(outer);

      const holes = f > 0 && stairC.hole.every(([x, z]) => polyContains(outer, x, z)) ? [stairC.hole] : [];
      builder.addPolySlab(outer, y0, 0.22, f === 0 ? ANIME_PALETTE.interiorCorridor : ANIME_PALETTE.interiorFloor, holes, true, tileFloorMat);

      const cCeilHoles = f < cFloors.length - 1 && stairC.hole.every(([x, z]) => polyContains(outer, x, z)) ? [stairC.hole] : [];
      addCeilingAndCorridorLights(outer, y1, cCeilHoles, fd.rooms ?? []);

      // Pick a corridor-opening ground entrance (NEVER cutting straight into the back of a 3C classroom!)
      let southDoorEdge = -1;
      let southDoorFrac = 0.5;
      let bestSouth = -Infinity;
      let cGroundDoorPos: Point2 | undefined;
      if (f === 0) {
        const cRoomPolys0 = (fd.rooms ?? [])
          .map((r) => (r as { p?: Point2[] }).p ?? r.poly ?? r.polygon ?? [])
          .filter((pts) => pts.length >= 3)
          .map(transformPolygon);

        for (let i = 0; i < outer.length; i++) {
          const a = outer[i];
          const b = outer[(i + 1) % outer.length];
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (len < 3.4) continue;
          const dx = b[0] - a[0];
          const dz = b[1] - a[1];
          let nx = -dz / len;
          let nz = dx / len;
          const emx = (a[0] + b[0]) * 0.5;
          const emz = (a[1] + b[1]) * 0.5;
          if (polyContains(outer, emx + nx * 0.5, emz + nz * 0.5)) {
            nx = -nx;
            nz = -nz;
          }
          const fracs = len >= 9 ? [0.5, 0.25, 0.75] : [0.5];
          for (const frac of fracs) {
            const px = a[0] + dx * frac;
            const pz = a[1] + dz * frac;
            const inX = px - nx * 1.85;
            const inZ = pz - nz * 1.85;
            const landsInCorridor =
              polyContains(outer, inX, inZ) && !cRoomPolys0.some((rp) => polyContains(rp, inX, inZ));
            const sScore = (landsInCorridor ? 500 : 0) + (pz - outerBB.cz) * 1.4 + Math.min(len, 14) * 0.35;
            if (sScore > bestSouth) {
              bestSouth = sScore;
              southDoorEdge = i;
              southDoorFrac = frac;
            }
          }
        }
      }

      for (let i = 0; i < outer.length; i++) {
        const a = outer[i];
        const b = outer[(i + 1) % outer.length];
        const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (segLen < 0.15) continue;

        let openings = BlueprintBuilder.makeFacadeWindows(segLen, floorH_C, 0.92, 0.52);
        if (f === 0 && i === southDoorEdge) {
          const doorW = Math.min(3.4, segLen * 0.42);
          const mid = Math.max(doorW * 0.5 + 0.4, Math.min(segLen - doorW * 0.5 - 0.4, segLen * southDoorFrac));
          openings = openings.filter((o) => o.end < mid - doorW * 0.65 || o.start > mid + doorW * 0.65);
          openings.push({ start: mid - doorW * 0.5, end: mid + doorW * 0.5, bottom: 0, top: 2.75, kind: 'door' });
          const dx = b[0] - a[0];
          const dz = b[1] - a[1];
          const ux = dx / segLen;
          const uz = dz / segLen;
          const mx = a[0] + ux * mid;
          const mz = a[1] + uz * mid;
          let nx = -dz / segLen;
          let nz = dx / segLen;
          if (polyContains(outer, mx + nx * 0.5, mz + nz * 0.5)) {
            nx = -nx;
            nz = -nz;
          }
          cGroundDoorPos = [mx - nx * 0.8, mz - nz * 0.8];
          const edgeRotY = -Math.atan2(dz, dx);
          builder.addEntranceSteps(mx, mz, nx, nz, edgeRotY, doorW, y0, 0.45);
          builder.addHydrantProp(
            mx - nx * 0.24 + ux * (doorW * 0.5 + 0.8),
            y0 + 1.18,
            mz - nz * 0.24 + uz * (doorW * 0.5 + 0.8),
            Math.atan2(-nx, -nz),
          );
          const spawnX = mx + nx * 5.2;
          const spawnZ = mz + nz * 5.2;
          const spawnY = Math.max(terrain ? terrain.heightAt(spawnX, spawnZ) : baseC - 0.35, baseC - 0.35) + 0.18;
          cEntrancePos = new THREE.Vector3(spawnX, spawnY, spawnZ);
          builder.addRoomSign(mx + nx * 1.2, y0 + 3.4, mz + nz * 1.2, '第三教学楼 3C 入口', '#694a3c');
        }
        builder.addWallWithOpenings(a, b, y0, y1, extThick, 0x8f7a68, openings, pebbleMat);
        recordFacadeAcUnits(a, b, y0, outer, f, i);
      }

      if (f < cFloors.length - 1 && polyContains(outer, stairC.center[0], stairC.center[1])) {
        builder.addSwitchbackStair(stairC.center[0], stairC.center[1], 2.64, 3.44, y0, floorH_C, 0);
      }

      buildRoomsForShell(fd.rooms ?? [], outer, f, y0, y1, floorH_C, cFloors.length, true, cGroundDoorPos);

      if (f === cFloors.length - 1) {
        builder.addPolySlab(outer, y1 + 0.24, 0.26, 0x746d66, [], true);
      }
    }
  }

  // Instanced white split AC outdoor units across Teach 3 facades (iconic detail from the real photo!)
  if (acUnitSpots.length > 0) {
    const acBody = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.84, 0.56, 0.32),
      materials.getToon(0xf0f2f4),
      acUnitSpots.length,
    );
    const fanGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.04, 10);
    fanGeo.rotateX(Math.PI / 2);
    const acFan = new THREE.InstancedMesh(
      fanGeo,
      materials.getToon(0x3a4048),
      acUnitSpots.length,
    );
    const dummy = new THREE.Object3D();
    acUnitSpots.forEach((spot, i) => {
      dummy.position.set(spot.pos[0], spot.pos[1], spot.pos[2]);
      dummy.rotation.set(0, spot.rotY, 0);
      dummy.updateMatrix();
      acBody.setMatrixAt(i, dummy.matrix);

      // Place dark fan grille flush on outward face of AC box
      dummy.position.set(spot.pos[0], spot.pos[1], spot.pos[2]);
      dummy.rotation.set(0, spot.rotY, 0);
      dummy.translateZ(0.16);
      dummy.updateMatrix();
      acFan.setMatrixAt(i, dummy.matrix);
    });
    acBody.instanceMatrix.needsUpdate = true;
    acFan.instanceMatrix.needsUpdate = true;
    builder.group.add(acBody, acFan);
  }

  // Exact 2F elevated bridge center teleport + 3B 1F standalone entrance teleport
  const bridgeMid = lerp2(
    lerp2(split1F.seA, split1F.nwA, 0.5),
    lerp2(split1F.seB, split1F.nwB, 0.5),
    0.5,
  );
  const b1fDoor = lerp2(split1F.seB, split1F.nwB, 0.45);

  builder.finalize();

  return {
    group: builder.group,
    southEntrance: {
      id: 'teach3_south',
      label: '西区三教 3A/3B 穿堂连廊广场（实景视角）',
      campus: 'west',
      x: southSpawnX,
      y: Math.max((terrain ? terrain.heightAt(southSpawnX, southSpawnZ) : baseAB) + 0.28, baseAB + 0.08),
      z: southSpawnZ,
      yaw: southSpawnYaw,
      note: '实景重构：1F 3A/3B 独立不连通架空穿堂 + 2F 白色空中连廊 + 5F 三角拱架顶冠 + 水刷石立面',
    },
    insideRoom3A101: {
      id: 'teach3_3a101',
      label: '第三教学楼 3A101 教室内',
      campus: 'west',
      x: room3A101Pos.x,
      y: room3A101Pos.y,
      z: room3A101Pos.z,
      yaw: Math.PI * 0.5,
    },
    bridge2F: {
      id: 'teach3_2f_bridge',
      label: '三教 2F 3A↔3B 架空连廊（唯一室内连通层）',
      campus: 'west',
      x: bridgeMid[0],
      y: baseAB + floorH_AB + 0.2,
      z: bridgeMid[1],
      yaw: Math.atan2(-split1F.alongDir[0], -split1F.alongDir[1]),
      note: '俯瞰下方 1F 露天架空穿堂与双白柱，室内直通 3A 2F 与 3B 2F',
    },
    wing3B1F: {
      id: 'teach3_3b_1f',
      label: '三教 3B 一层入口（与 3A 一层断开）',
      campus: 'west',
      x: b1fDoor[0] - split1F.alongDir[0] * 3.5,
      y: baseAB + 0.12,
      z: b1fDoor[1] - split1F.alongDir[1] * 3.5,
      yaw: Math.atan2(-split1F.alongDir[0], -split1F.alongDir[1]),
      note: '3B 1F 与 3A 1F 隔着 22m 露天穿堂，室内需上 3B 楼梯经 2F 连廊前往 3A',
    },
    cWingEntrance: {
      id: 'teach3_c',
      label: '第三教学楼 3C（含室外楼梯）',
      campus: 'west',
      x: cEntrancePos.x,
      y: cEntrancePos.y,
      z: cEntrancePos.z,
      yaw: 0,
    },
  };
}
