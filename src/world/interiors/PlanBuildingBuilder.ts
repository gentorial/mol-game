import * as THREE from 'three';
import type {
  BuildingInstance,
  FloorPlanBuilding,
  Point2,
  TeleportLocation,
} from '@/types/world';
import type { HighPolyModelMap } from '@/world/AssetLoader';
import { ANIME_PALETTE, ToonMaterials } from '@/render/ToonMaterials';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';
import { BlueprintBuilder, type WallOpening } from '@/world/BlueprintBuilder';
import { polyBBox, polyCentroid, polyClosestOnBoundary, polyContains } from '@/world/CoordinateSystem';

export interface BuiltPlanBuilding {
  id: string;
  group: THREE.Group;
  entrance: TeleportLocation;
}

/**
 * Converts normalized floorplans from public/data/floorplans.json (一教/二教/五教/中区体育馆/中区艺教)
 * into real, seamless in-world multi-floor anime buildings with Rapier3D physics colliders!
 *
 * Special fixes honored from collaborator & docs:
 *  - teach5 (第五教学楼): Official USTC diagram leaves a white corridor strip between the north wing
 *    (5X05-5X07) and south wing (5X01-5X04). We explicitly bridge the outer envelope so the middle
 *    corridor is a continuous walkable indoor floor slab connecting both wings!
 *  - Unspecified minor doors/stairs use clean configurable defaults (estimated: true) so every
 *    building is immediately walkable and playable rather than stalled.
 */
export function buildPlanBuilding(
  building: BuildingInstance,
  plan: FloorPlanBuilding,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
): BuiltPlanBuilding {
  const builder = new BlueprintBuilder(`plan_${building.id}`, materials, physics, models);
  const bbb = building.bbox;
  const planKey = building.planKey ?? building.id;
  const isGym = planKey === 'gym';
  const isArt = planKey === 'art';
  const isTeach5 = planKey === 'teach5';

  // Compute global normalized bounds across all floors in the plan so floors stack cleanly
  let uMin = Infinity;
  let uMax = -Infinity;
  let vMin = Infinity;
  let vMax = -Infinity;

  const touchPts = (pts?: Point2[]) => {
    if (!pts) return;
    for (const [u, v] of pts) {
      if (u < uMin) uMin = u;
      if (u > uMax) uMax = u;
      if (v < vMin) vMin = v;
      if (v > vMax) vMax = v;
    }
  };
  for (const fl of plan.floors) {
    touchPts(fl.outline);
    for (const r of fl.rooms ?? []) touchPts(r.polygon);
  }
  if (!Number.isFinite(uMin) || uMax - uMin < 1e-4) {
    uMin = 0;
    uMax = 1;
    vMin = 0;
    vMax = 1;
  }

  // Fit inside the real building footprint bbox with a small clean inset
  const padX = Math.min(1.0, bbb.w * 0.02);
  const padZ = Math.min(1.0, bbb.d * 0.02);
  const targetMinX = bbb.minx + padX;
  const targetW = Math.max(8, bbb.w - padX * 2);
  const targetMinZ = bbb.minz + padZ;
  const targetD = Math.max(8, bbb.d - padZ * 2);

  const mapNorm = ([u, v]: Point2): Point2 => [
    targetMinX + ((u - uMin) / (uMax - uMin)) * targetW,
    targetMinZ + ((v - vMin) / (vMax - vMin)) * targetD,
  ];

  // Determine floor list (art center has 3F/4F plans in doc -> synthesize 1F-2F gallery below!)
  const totalFloors = isGym ? 1 : isArt ? 4 : Math.max(1, plan.floors.length);
  const floorH = isGym ? 11.5 : isArt ? 4.4 : 4.1;
  const baseY = building.baseY;
  const extThick = 0.26;
  const intThick = 0.14;

  // Exact vr.shouxi360.com real-world facade palette
  const facadeColor =
    planKey === 'teach1'
      ? 0xe08d6c // 一教：暖赭橙/鲑鱼红粉刷墙面
      : planKey === 'teach2'
        ? 0xe6e1d7 // 二教：浅灰米白预制石板主翼（入口盒与梯间塔另配亮陶红）
        : planKey === 'teach5'
          ? 0xe4dcd0 // 五教/玉璞楼：浅灰白暖沙石材巨塔
          : isGym
            ? 0xdce6f0
            : isArt
              ? 0xedeae4 // 中区艺术教学中心：现代浅灰白石材+几何镂空表皮
              : 0xe6d6e6;

  // Build foundation skirt from full footprint
  builder.addFoundationSkirt(
    [
      [targetMinX, targetMinZ],
      [targetMinX + targetW, targetMinZ],
      [targetMinX + targetW, targetMinZ + targetD],
      [targetMinX, targetMinZ + targetD],
    ],
    baseY,
    6.5,
    0x8a8279,
  );

  // Pick a clean stairwell shaft inside the building corridor (away from rooms)
  const stairCenter: Point2 = [targetMinX + targetW * 0.18, targetMinZ + targetD * 0.5];
  const stairHole: Point2[] = [
    [stairCenter[0] - 2.1, stairCenter[1] - 2.6],
    [stairCenter[0] + 2.1, stairCenter[1] - 2.6],
    [stairCenter[0] + 2.1, stairCenter[1] + 2.6],
    [stairCenter[0] - 2.1, stairCenter[1] + 2.6],
  ];

  let entranceLoc: TeleportLocation = {
    id: `enter_${building.id}`,
    label: `${building.name}（无缝室内）`,
    campus: building.campus,
    x: bbb.cx,
    y: baseY + 0.15,
    z: targetMinZ + targetD + 5.0,
    yaw: 0,
  };

  for (let f = 0; f < totalFloors; f++) {
    const y0 = baseY + f * floorH;
    const y1 = y0 + floorH;
    const isGround = f === 0;

    // Pick matching floorplan data
    const fd = isArt
      ? f >= 2
        ? plan.floors[Math.min(f - 2, plan.floors.length - 1)]
        : plan.floors[0]
      : plan.floors[Math.min(f, plan.floors.length - 1)];

    // Outer slab envelope:
    // For teach5 (五教), ALWAYS use a continuous unified rectangular-bridged envelope so the
    // official diagram's white middle corridor strip connects North (5X05-5X07) & South (5X01-5X04) seamlessly!
    let outerWorld: Point2[];
    if (isTeach5 || !fd?.outline || fd.outline.length < 3) {
      outerWorld = [
        [targetMinX, targetMinZ],
        [targetMinX + targetW, targetMinZ],
        [targetMinX + targetW, targetMinZ + targetD],
        [targetMinX, targetMinZ + targetD],
      ];
    } else {
      const mapped = fd.outline.map(mapNorm);
      // Simplify dense outline vertices (<1.2m apart) for clean walls & crisp windows
      outerWorld = simplifyPoly(mapped, 1.1);
      if (outerWorld.length < 3) {
        outerWorld = [
          [targetMinX, targetMinZ],
          [targetMinX + targetW, targetMinZ],
          [targetMinX + targetW, targetMinZ + targetD],
          [targetMinX, targetMinZ + targetD],
        ];
      }
    }

    const floorCol = isGym ? 0xdcb47e : isGround ? ANIME_PALETTE.interiorCorridor : ANIME_PALETTE.interiorFloor;
    const slabHoles = !isGym && f > 0 && polyContains(outerWorld, stairCenter[0], stairCenter[1]) ? [stairHole] : [];
    builder.addPolySlab(outerWorld, y0, 0.22, floorCol, slabHoles, true);

    // Choose best south-facing ground entrance edge
    let doorEdge = 2;
    let bestDoorScore = -Infinity;
    const oBB = polyBBox(outerWorld);
    if (isGround) {
      for (let i = 0; i < outerWorld.length; i++) {
        const a = outerWorld[i];
        const b = outerWorld[(i + 1) % outerWorld.length];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 4.0) continue;
        const mz = (a[1] + b[1]) * 0.5;
        const score = (mz - oBB.cz) * 2 + Math.min(len, 24) * 0.3;
        if (score > bestDoorScore) {
          bestDoorScore = score;
          doorEdge = i;
        }
      }
    }

    // Build exterior walls with real windows & ground entrance
    for (let i = 0; i < outerWorld.length; i++) {
      const a = outerWorld[i];
      const b = outerWorld[(i + 1) % outerWorld.length];
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (segLen < 0.25) continue;

      let openings = BlueprintBuilder.makeFacadeWindows(segLen, floorH, isGym ? 4.0 : 0.95, 0.55);
      if (isGround && i === doorEdge) {
        const dw = Math.min(4.2, segLen * 0.42);
        const mid = segLen * 0.5;
        openings = openings.filter((o) => o.end < mid - dw * 0.65 || o.start > mid + dw * 0.65);
        openings.push({ start: mid - dw * 0.5, end: mid + dw * 0.5, bottom: 0, top: 2.9, kind: 'door' });

        const mx = (a[0] + b[0]) * 0.5;
        const mz = (a[1] + b[1]) * 0.5;
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        let nx = -dz / segLen;
        let nz = dx / segLen;
        if (polyContains(outerWorld, mx + nx * 0.6, mz + nz * 0.6)) {
          nx = -nx;
          nz = -nz;
        }

        // Entrance portico customized from real vr.shouxi360.com observations!
        const portYaw = -Math.atan2(dz, dx);
        if (planKey === 'teach1') {
          // 一教：4 根浅灰方柱撑起宽平挑檐雨棚 + 3 级花岗岩台阶 + 金字「第一教学楼」
          const cW = dw + 4.4;
          const canopy = new THREE.Mesh(new THREE.BoxGeometry(cW, 0.42, 3.6), materials.getToon(0xdde0dc));
          canopy.position.set(mx + nx * 1.8, y0 + 3.45, mz + nz * 1.8);
          canopy.rotation.y = portYaw;
          materials.addOutline(canopy, 25);
          builder.group.add(canopy);
          for (const frac of [-0.44, -0.16, 0.16, 0.44]) {
            const col = new THREE.Mesh(new THREE.BoxGeometry(0.42, 3.45, 0.42), materials.getToon(0xd8dcd8));
            const ux = dx / segLen;
            const uz = dz / segLen;
            col.position.set(mx + nx * 3.1 + ux * cW * frac, y0 + 1.72, mz + nz * 3.1 + uz * cW * frac);
            col.rotation.y = portYaw;
            materials.addOutline(col, 25);
            builder.group.add(col);
          }
          builder.addRoomSign(mx + nx * 3.65, y0 + 3.48, mz + nz * 3.65, '第一教学楼', '#8b3e26');
        } else if (planKey === 'teach2') {
          // 二教：突挑亮陶红入口盒 + 二层 7 根竖向陶红遮阳百叶 + 高层陶红梯间塔与顶部白色花架
          const terra = 0xcf633d;
          const boxW = dw + 5.6;
          const pBox = new THREE.Mesh(new THREE.BoxGeometry(boxW, 4.6, 4.0), materials.getToon(terra));
          pBox.position.set(mx + nx * 2.0, y0 + 5.7, mz + nz * 2.0);
          pBox.rotation.y = portYaw;
          materials.addOutline(pBox, 25);
          builder.group.add(pBox);
          // 7 vertical terracotta louver fins across 2F entrance box
          const ux = dx / segLen;
          const uz = dz / segLen;
          for (let li = 0; li < 7; li++) {
            const frac = -0.38 + (li * 0.76) / 6;
            const fin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.4, 0.55), materials.getToon(terra));
            fin.position.set(mx + nx * 4.05 + ux * boxW * frac, y0 + 5.6, mz + nz * 4.05 + uz * boxW * frac);
            fin.rotation.y = portYaw;
            materials.addOutline(fin, 25);
            builder.group.add(fin);
          }
          // Tall burnt-orange stairwell tower + stepped white open-frame concrete pergola crown!
          const twH = totalFloors * floorH + 5.0;
          const twX = oBB.minx + (oBB.maxx - oBB.minx) * 0.78;
          const twZ = oBB.maxz - 2.0;
          const tower = new THREE.Mesh(new THREE.BoxGeometry(8.5, twH, 8.5), materials.getToon(terra));
          tower.position.set(twX, baseY + twH * 0.5, twZ);
          materials.addOutline(tower, 25);
          builder.group.add(tower);
          const crown = new THREE.Mesh(new THREE.BoxGeometry(9.6, 2.2, 9.6), materials.getToon(0xf2f0eb));
          crown.position.set(twX, baseY + twH + 1.1, twZ);
          materials.addOutline(crown, 24);
          builder.group.add(crown);
          builder.addRoomSign(mx + nx * 4.1, y0 + 3.25, mz + nz * 4.1, '第二教学楼', '#8a391f');
        } else if (planKey === 'teach5') {
          // 五教（玉璞楼）：左右实墙石材巨塔夹深凹6层玻璃中庭 + 钢拉索轻薄玻璃雨棚 + 竖牌「玉璞楼」
          const ux = dx / segLen;
          const uz = dz / segLen;
          const pylonH = totalFloors * floorH + 1.2;
          for (const side of [-1, 1]) {
            const px = mx + ux * side * (dw * 0.5 + 4.4) + nx * 1.4;
            const pz = mz + uz * side * (dw * 0.5 + 4.4) + nz * 1.4;
            const pylon = new THREE.Mesh(new THREE.BoxGeometry(6.8, pylonH, 3.2), materials.getToon(0xe6dfd3));
            pylon.position.set(px, baseY + pylonH * 0.5, pz);
            pylon.rotation.y = portYaw;
            materials.addOutline(pylon, 25);
            builder.group.add(pylon);
          }
          // Thin steel-and-glass entrance canopy suspended by diagonal steel tie-rods
          const canopy = new THREE.Mesh(new THREE.BoxGeometry(dw + 2.4, 0.14, 3.0), materials.getGlass());
          canopy.position.set(mx + nx * 1.6, y0 + 3.15, mz + nz * 1.6);
          canopy.rotation.y = portYaw;
          materials.addOutline(canopy, 22, 0x3b4856);
          builder.group.add(canopy);
          builder.addRoomSign(mx + nx * 1.9, y0 + 3.55, mz + nz * 1.9, '第五教学楼 · 玉璞楼', '#4e3f2d');
          builder.addRoomSign(mx + nx * 3.2 + ux * (dw * 0.5 + 4.4), y0 + 6.5, mz + nz * 3.2 + uz * (dw * 0.5 + 4.4), '玉璞楼', '#5e4b35');
        } else if (isArt) {
          // 中区艺术教学中心（实拍核验）：浅灰石材+几何镂空格栅幕墙+双层通高玻璃门厅+宽入口大台阶!
          const ux = dx / segLen;
          const uz = dz / segLen;
          const screenW = Math.min(26, segLen * 0.62);
          const screenH = totalFloors * floorH - 2.6;
          for (let li = 0; li < 9; li++) {
            const frac = -0.48 + (li * 0.96) / 8;
            const bar = new THREE.Mesh(new THREE.BoxGeometry(0.28, screenH, 0.42), materials.getToon(0xece9e2));
            bar.position.set(mx + nx * 0.72 + ux * screenW * frac, y0 + 4.4 + screenH * 0.5, mz + nz * 0.72 + uz * screenW * frac);
            bar.rotation.y = portYaw;
            builder.group.add(bar);
          }
          for (let hi = 0; hi < 5; hi++) {
            const hbar = new THREE.Mesh(new THREE.BoxGeometry(screenW, 0.24, 0.42), materials.getToon(0xece9e2));
            hbar.position.set(mx + nx * 0.72, y0 + 5.2 + hi * (screenH / 5), mz + nz * 0.72);
            hbar.rotation.y = portYaw;
            builder.group.add(hbar);
          }
          const canopy = new THREE.Mesh(new THREE.BoxGeometry(dw + 5.6, 0.36, 3.8), materials.getToon(0x404954));
          canopy.position.set(mx + nx * 1.9, y0 + 4.2, mz + nz * 1.9);
          canopy.rotation.y = portYaw;
          materials.addOutline(canopy, 25);
          builder.group.add(canopy);
          builder.addRoomSign(mx + nx * 3.85, y0 + 4.28, mz + nz * 3.85, '中区艺术教学中心', '#313a47');
        } else {
          const canopy = new THREE.Mesh(
            new THREE.BoxGeometry(dw + 1.8, 0.28, 2.5),
            materials.getToon(ANIME_PALETTE.teachCream),
          );
          canopy.position.set(mx + nx * 1.25, y0 + 3.15, mz + nz * 1.25);
          canopy.rotation.y = portYaw;
          materials.addOutline(canopy, 25);
          builder.group.add(canopy);
          builder.addRoomSign(mx + nx * 1.4, y0 + 3.75, mz + nz * 1.4, building.name, '#7a4438');
        }

        entranceLoc = {
          id: `enter_${building.id}`,
          label: `${building.name}（${totalFloors}F 无缝室内）`,
          campus: building.campus,
          x: mx + nx * 5.8,
          y: baseY + 0.15,
          z: mz + nz * 5.8,
          yaw: Math.atan2(nx, nz),
          note: isTeach5 ? '五教中间白色条带已修补为连续中央走廊' : undefined,
        };
      }
      builder.addWallWithOpenings(a, b, y0, y1, extThick, facadeColor, openings);
    }

    // Staircase connecting multi-story floors
    if (!isGym && f < totalFloors - 1 && polyContains(outerWorld, stairCenter[0], stairCenter[1])) {
      builder.addSwitchbackStair(stairCenter[0], stairCenter[1], 3.8, 4.8, y0, floorH, 0);
    }

    // Build interior rooms (classrooms / lecture halls / art studios / gym offices)
    const rooms = isArt && f < 2 ? [] : fd?.rooms ?? [];
    for (const rm of rooms) {
      if (!rm.polygon || rm.polygon.length < 3) continue;
      const rPoly = simplifyPoly(rm.polygon.map(mapNorm), 0.7);
      if (rPoly.length < 3) continue;
      const rCenter = polyCentroid(rPoly);

      // Identify interior partition edges (skip edges close to exterior wall so windows remain clear!)
      let bestDoorEdge = -1;
      let bestDoorScore = -Infinity;
      const innerEdges: number[] = [];

      for (let i = 0; i < rPoly.length; i++) {
        const a = rPoly[i];
        const b = rPoly[(i + 1) % rPoly.length];
        const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (segLen < 0.4) continue;
        const mx = (a[0] + b[0]) * 0.5;
        const mz = (a[1] + b[1]) * 0.5;
        const dOuter = Math.sqrt(polyClosestOnBoundary(outerWorld, mx, mz).d2);
        if (dOuter < 1.15) continue;
        innerEdges.push(i);
        // For teach5, strongly prefer doors facing the central corridor (near oBB.cz)!
        const corridorBonus = isTeach5 ? Math.max(0, 14 - Math.abs(mz - oBB.cz)) * 2 : 0;
        const score = segLen + corridorBonus;
        if (score > bestDoorScore) {
          bestDoorScore = score;
          bestDoorEdge = i;
        }
      }

      for (const i of innerEdges) {
        const a = rPoly[i];
        const b = rPoly[(i + 1) % rPoly.length];
        const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const openings: WallOpening[] = [];
        if (i === bestDoorEdge && segLen > 1.5) {
          const dw = Math.min(1.8, segLen * 0.42);
          const mid = segLen * 0.5;
          openings.push({ start: mid - dw * 0.5, end: mid + dw * 0.5, bottom: 0, top: 2.35, kind: 'door' });
        }
        builder.addWallWithOpenings(a, b, y0, y1, intThick, ANIME_PALETTE.interiorWall, openings);
      }

      const label = rm.label || rm.id || rm.name || '';
      if (f <= 2 || isArt) {
        builder.addClassroomFurniture(rPoly, y0, label);
      } else if (label) {
        builder.addRoomSign(rCenter[0], y0 + 2.4, rCenter[1], label);
      }
    }

    // Special centerpiece for Mid Campus Gym: wooden basketball court + hoops!
    if (isGym) {
      const courtW = targetW * 0.54;
      const courtD = targetD * 0.62;
      const courtLines = new THREE.Mesh(
        new THREE.PlaneGeometry(courtW, courtD),
        materials.getToon(0xd4a46a, { doubleSide: true }),
      );
      courtLines.rotation.x = -Math.PI / 2;
      courtLines.position.set(bbb.cx, y0 + 0.04, bbb.cz);
      materials.addOutline(courtLines, 15, 0xffffff);
      builder.group.add(courtLines);

      for (const sx of [-1, 1]) {
        const pole = new THREE.Mesh(new THREE.BoxGeometry(0.25, 3.6, 0.25), materials.getToon(0x465266));
        pole.position.set(bbb.cx + sx * (courtW * 0.47), y0 + 1.8, bbb.cz);
        builder.group.add(pole);
        const board = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.15, 1.8), materials.getToon(0xf7f9fc));
        board.position.set(bbb.cx + sx * (courtW * 0.45), y0 + 3.25, bbb.cz);
        materials.addOutline(board, 20);
        builder.group.add(board);
      }
    }

    // Top roof slab
    if (f === totalFloors - 1) {
      builder.addPolySlab(
        outerWorld,
        y1 + 0.28,
        0.3,
        isGym ? ANIME_PALETTE.roofSlate : ANIME_PALETTE.roofTerracotta,
        [],
        true,
      );
    }
  }

  builder.finalize();

  return {
    id: building.id,
    group: builder.group,
    entrance: entranceLoc,
  };
}

function simplifyPoly(pts: Point2[], minDist: number): Point2[] {
  if (pts.length <= 4) return pts;
  const out: Point2[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const prev = out[out.length - 1];
    if (Math.hypot(pts[i][0] - prev[0], pts[i][1] - prev[1]) >= minDist) {
      out.push(pts[i]);
    }
  }
  if (out.length > 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < minDist * 0.6) {
      out.pop();
    }
  }
  return out;
}
