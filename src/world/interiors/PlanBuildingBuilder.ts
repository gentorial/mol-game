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
 * Generates a bright procedural anime-style framed exhibition canvas painting for Art Center 1F-2F gallery!
 */
function makeGalleryPaintingMesh(w: number, h: number, variant: number): THREE.Mesh {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 192;
  const ctx = cv.getContext('2d');
  if (ctx) {
    // Crisp dark gallery frame + warm cream mat
    ctx.fillStyle = '#2d333d';
    ctx.fillRect(0, 0, 256, 192);
    ctx.fillStyle = '#fbf8f2';
    ctx.fillRect(10, 10, 236, 172);
    const palettes = [
      ['#7ec8e8', '#f5b864', '#e06c53', '#3b6a9c'],
      ['#98d688', '#f7df8c', '#5894b8', '#466a44'],
      ['#f2c5b8', '#789cd6', '#e88a54', '#2e3c56'],
      ['#cfe2f5', '#f2a8c2', '#70b384', '#554c7a'],
    ];
    const pal = palettes[variant % palettes.length];
    ctx.fillStyle = pal[0];
    ctx.fillRect(22, 22, 212, 148);
    // Stylized USTC campus landscape / geometric modernist composition
    ctx.fillStyle = pal[1];
    ctx.beginPath();
    ctx.arc(178 - (variant % 3) * 42, 66, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal[2];
    ctx.beginPath();
    ctx.moveTo(22, 170);
    ctx.lineTo(96 + (variant % 2) * 36, 86);
    ctx.lineTo(188, 170);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = pal[3];
    ctx.fillRect(22, 134, 212, 36);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
  );
}

/**
 * Converts normalized floorplans from public/data/floorplans.json (一教/二教/五教/中区体育馆/中区艺教)
 * into real, seamless in-world multi-floor anime buildings with Rapier3D physics colliders,
 * ceramic tile floors, wainscot corridor walls, bright white suspended acoustic ceilings,
 * wooden classroom doors, granite entrance steps, and faithful Gym bleachers / Art gallery / Teach5 atrium!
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

  // Rich bright architectural interior finishes
  const tileFloorMat = materials.getTexturedToon('interiorTileFloor', 1, 1, 0xfaf8f2, { doubleSide: true });
  const gymWoodMat = materials.getTexturedToon('warmWood', 1, 1, 0xefd0a0, { doubleSide: true });
  const wainscotWallMat = materials.getTexturedToon('interiorWainscotWall', 1, 1, 0xffffff);
  const ceilingMat = materials.getTexturedToon('interiorCeilingGrid', 1, 1, 0xffffff, { doubleSide: true }).clone();
  ceilingMat.emissive.setHex(0xf2f5fb);
  ceilingMat.emissiveIntensity = 0.28;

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

  const getOuterForFloor = (f: number): Point2[] => {
    const fd = isArt
      ? f >= 2
        ? plan.floors[Math.min(f - 2, plan.floors.length - 1)]
        : plan.floors[0]
      : plan.floors[Math.min(f, plan.floors.length - 1)];
    if (isTeach5 || !fd?.outline || fd.outline.length < 3) {
      return [
        [targetMinX, targetMinZ],
        [targetMinX + targetW, targetMinZ],
        [targetMinX + targetW, targetMinZ + targetD],
        [targetMinX, targetMinZ + targetD],
      ];
    }
    const simplified = simplifyPoly(fd.outline.map(mapNorm), 1.1);
    return simplified.length >= 3
      ? simplified
      : [
          [targetMinX, targetMinZ],
          [targetMinX + targetW, targetMinZ],
          [targetMinX + targetW, targetMinZ + targetD],
          [targetMinX, targetMinZ + targetD],
        ];
  };

  // Build foundation skirt from ACTUAL 1F footprint polygon (NEVER fills U-shaped courtyard with a floating box!)
  const outer0 = getOuterForFloor(0);
  builder.addFoundationSkirt(outer0, baseY, 6.5, 0x8a8279);

  // Pick a room-free stairwell shaft strictly inside the building corridor (NEVER cuts through any classroom!)
  const allRoomPolysWorld: Point2[][] = [];
  for (const fl of plan.floors) {
    for (const r of fl.rooms ?? []) {
      if (r.polygon && r.polygon.length >= 3) {
        const rp = simplifyPoly(r.polygon.map(mapNorm), 0.7);
        if (rp.length >= 3) allRoomPolysWorld.push(rp);
      }
    }
  }
  const makeHole = (pt: Point2): Point2[] => [
    [pt[0] - 2.0, pt[1] - 2.5],
    [pt[0] + 2.0, pt[1] - 2.5],
    [pt[0] + 2.0, pt[1] + 2.5],
    [pt[0] - 2.0, pt[1] + 2.5],
  ];
  const isStairValid = (pt: Point2): boolean => {
    const h = makeHole(pt);
    const ptsCheck: Point2[] = [...h, pt];
    if (!ptsCheck.every(([x, z]) => polyContains(outer0, x, z))) return false;
    return !allRoomPolysWorld.some((rp) => ptsCheck.some(([x, z]) => polyContains(rp, x, z)));
  };

  let stairCenter: Point2 = [targetMinX + targetW * 0.5, targetMinZ + targetD * 0.5];
  if (!isGym) {
    const fracCands: Array<[number, number]> = [
      [0.5, 0.5], [0.22, 0.5], [0.78, 0.5], [0.5, 0.28], [0.5, 0.72],
      [0.35, 0.5], [0.65, 0.5], [0.18, 0.5], [0.82, 0.5], [0.5, 0.18],
      [0.32, 0.32], [0.68, 0.32], [0.32, 0.68], [0.68, 0.68],
    ];
    let found = false;
    for (const [fu, fv] of fracCands) {
      const cand: Point2 = [targetMinX + targetW * fu, targetMinZ + targetD * fv];
      if (isStairValid(cand)) {
        stairCenter = cand;
        found = true;
        break;
      }
    }
    if (!found) {
      outerLoop: for (let iu = 1; iu <= 9; iu++) {
        for (let iv = 1; iv <= 9; iv++) {
          const cand: Point2 = [targetMinX + targetW * (iu / 10), targetMinZ + targetD * (iv / 10)];
          if (isStairValid(cand)) {
            stairCenter = cand;
            break outerLoop;
          }
        }
      }
    }
  }
  const stairHole = makeHole(stairCenter);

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

    const fd = isArt
      ? f >= 2
        ? plan.floors[Math.min(f - 2, plan.floors.length - 1)]
        : plan.floors[0]
      : plan.floors[Math.min(f, plan.floors.length - 1)];

    const outerWorld = getOuterForFloor(f);
    const oBB = polyBBox(outerWorld);

    const floorCol = isGym ? 0xdcb47e : isGround ? ANIME_PALETTE.interiorCorridor : ANIME_PALETTE.interiorFloor;
    const slabHoles = !isGym && f > 0 && stairHole.every(([x, z]) => polyContains(outerWorld, x, z)) ? [stairHole] : [];
    builder.addPolySlab(outerWorld, y0, 0.22, floorCol, slabHoles, true, isGym ? gymWoodMat : tileFloorMat);

    // Pre-parse rooms on this floor so ground doors & corridor LEDs stay 100% clear of rooms!
    const rawRooms = isArt && f < 2 ? [] : fd?.rooms ?? [];
    const parsedRooms = rawRooms
      .map((rm) => {
        const rPoly = rm.polygon && rm.polygon.length >= 3 ? simplifyPoly(rm.polygon.map(mapNorm), 0.7) : [];
        return { rm, rPoly, rCenter: rPoly.length >= 3 ? polyCentroid(rPoly) : ([0, 0] as Point2) };
      })
      .filter((item) => item.rPoly.length >= 3);

    // Bright suspended white acoustic ceiling + corridor LED troffers on all teaching/art floors
    if (!isGym) {
      const ceilHoles = f < totalFloors - 1 && stairHole.every(([x, z]) => polyContains(outerWorld, x, z)) ? [stairHole] : [];
      builder.addPolySlab(outerWorld, y1 - 0.16, 0.04, 0xf7f8fb, ceilHoles, false, ceilingMat);
      let placed = 0;
      for (let x = oBB.minx + 2.8; x < oBB.maxx - 2.0 && placed < 18; x += 5.4) {
        for (let z = oBB.minz + 2.8; z < oBB.maxz - 2.0 && placed < 18; z += 5.4) {
          if (!polyContains(outerWorld, x, z)) continue;
          if (ceilHoles.some((h) => polyContains(h, x, z))) continue;
          if (parsedRooms.some((pr) => polyContains(pr.rPoly, x, z))) continue;
          builder.addLedProp(x, y1 - 0.21, z, 0, 1.05);
          placed++;
        }
      }
    }

    // Choose best corridor-opening south-facing ground entrance (NEVER opens into back of a classroom!)
    let doorEdge = 2;
    let doorFrac = 0.5;
    let bestDoorScore = -Infinity;
    let groundDoorInPt: Point2 | undefined;
    if (isGround) {
      for (let i = 0; i < outerWorld.length; i++) {
        const a = outerWorld[i];
        const b = outerWorld[(i + 1) % outerWorld.length];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 3.8) continue;
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const emx = (a[0] + b[0]) * 0.5;
        const emz = (a[1] + b[1]) * 0.5;
        let nx = -dz / len;
        let nz = dx / len;
        if (polyContains(outerWorld, emx + nx * 0.6, emz + nz * 0.6)) {
          nx = -nx;
          nz = -nz;
        }
        const fracs = len >= 12 ? [0.5, 0.25, 0.75] : [0.5];
        for (const frac of fracs) {
          const px = a[0] + dx * frac;
          const pz = a[1] + dz * frac;
          const inX = px - nx * 2.0;
          const inZ = pz - nz * 2.0;
          const landsInCorridor =
            polyContains(outerWorld, inX, inZ) &&
            !parsedRooms.some((pr) => polyContains(pr.rPoly, inX, inZ));
          const southBias = (pz - oBB.cz) * 1.8;
          const score = (landsInCorridor ? 500 : 0) + southBias + Math.min(len, 24) * 0.3;
          if (score > bestDoorScore) {
            bestDoorScore = score;
            doorEdge = i;
            doorFrac = frac;
          }
        }
      }
    }

    // Build exterior walls with real windows, ground entrance, granite steps & authentic porticos
    for (let i = 0; i < outerWorld.length; i++) {
      const a = outerWorld[i];
      const b = outerWorld[(i + 1) % outerWorld.length];
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (segLen < 0.25) continue;

      let openings = BlueprintBuilder.makeFacadeWindows(segLen, floorH, isGym ? 4.0 : 0.95, 0.55);
      if (isGround && i === doorEdge) {
        const dw = Math.min(4.2, segLen * 0.4);
        const mid = Math.max(dw * 0.5 + 0.5, Math.min(segLen - dw * 0.5 - 0.5, segLen * doorFrac));
        openings = openings.filter((o) => o.end < mid - dw * 0.65 || o.start > mid + dw * 0.65);
        openings.push({ start: mid - dw * 0.5, end: mid + dw * 0.5, bottom: 0, top: 2.9, kind: 'door' });

        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const ux = dx / segLen;
        const uz = dz / segLen;
        const mx = a[0] + ux * mid;
        const mz = a[1] + uz * mid;
        let nx = -dz / segLen;
        let nz = dx / segLen;
        if (polyContains(outerWorld, mx + nx * 0.6, mz + nz * 0.6)) {
          nx = -nx;
          nz = -nz;
        }
        groundDoorInPt = [mx - nx * 0.9, mz - nz * 0.9];

        const portYaw = -Math.atan2(dz, dx);
        // 3-step granite entrance stairs bridging ground smoothly up +0.42m onto the 1F threshold!
        builder.addEntranceSteps(mx, mz, nx, nz, portYaw, dw, y0, 0.45);
        // Authentic USTC foyer hydrant cabinet & stainless hot-water dispenser right inside the main lobby!
        const inFaceRot = Math.atan2(-nx, -nz);
        builder.addHydrantProp(
          mx - nx * 0.24 + ux * (dw * 0.5 + 0.9),
          y0 + 1.18,
          mz - nz * 0.24 + uz * (dw * 0.5 + 0.9),
          inFaceRot,
        );
        builder.addDispenserProp(
          mx - nx * 0.42 - ux * (dw * 0.5 + 1.0),
          y0,
          mz - nz * 0.42 - uz * (dw * 0.5 + 1.0),
          inFaceRot,
        );

        // Entrance portico customized from real vr.shouxi360.com observations!
        if (planKey === 'teach1') {
          const cW = dw + 4.4;
          const canopy = new THREE.Mesh(new THREE.BoxGeometry(cW, 0.42, 3.6), materials.getToon(0xdde0dc));
          canopy.position.set(mx + nx * 1.8, y0 + 3.45, mz + nz * 1.8);
          canopy.rotation.y = portYaw;
          materials.addOutline(canopy, 25);
          builder.group.add(canopy);
          for (const frac of [-0.44, -0.16, 0.16, 0.44]) {
            const col = new THREE.Mesh(new THREE.BoxGeometry(0.42, 4.1, 0.42), materials.getToon(0xd8dcd8));
            col.position.set(mx + nx * 3.1 + ux * cW * frac, y0 + 1.4, mz + nz * 3.1 + uz * cW * frac);
            col.rotation.y = portYaw;
            materials.addOutline(col, 25);
            builder.group.add(col);
          }
          builder.addRoomSign(mx + nx * 3.65, y0 + 3.48, mz + nz * 3.65, '第一教学楼', '#8b3e26');
        } else if (planKey === 'teach2') {
          const terra = 0xcf633d;
          const boxW = dw + 5.6;
          const pBox = new THREE.Mesh(new THREE.BoxGeometry(boxW, 4.6, 4.0), materials.getToon(terra));
          pBox.position.set(mx + nx * 2.0, y0 + 5.7, mz + nz * 2.0);
          pBox.rotation.y = portYaw;
          materials.addOutline(pBox, 25);
          builder.group.add(pBox);
          // Support columns down into ground under the 2F cantilevered box (ZERO floating box!)
          for (const side of [-0.42, 0.42]) {
            const col = new THREE.Mesh(new THREE.BoxGeometry(0.55, 4.2, 0.55), materials.getToon(0xe2ddd4));
            col.position.set(mx + nx * 3.4 + ux * boxW * side, y0 + 1.4, mz + nz * 3.4 + uz * boxW * side);
            col.rotation.y = portYaw;
            materials.addOutline(col, 25);
            builder.group.add(col);
          }
          for (let li = 0; li < 7; li++) {
            const frac = -0.38 + (li * 0.76) / 6;
            const fin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.4, 0.55), materials.getToon(terra));
            fin.position.set(mx + nx * 4.05 + ux * boxW * frac, y0 + 5.6, mz + nz * 4.05 + uz * boxW * frac);
            fin.rotation.y = portYaw;
            materials.addOutline(fin, 25);
            builder.group.add(fin);
          }
          const twH = totalFloors * floorH + 5.0;
          const twX = oBB.minx + (oBB.maxx - oBB.minx) * 0.78;
          const twZ = oBB.maxz - 2.0;
          const tower = new THREE.Mesh(new THREE.BoxGeometry(8.5, twH + 3.0, 8.5), materials.getToon(terra));
          tower.position.set(twX, baseY + (twH - 3.0) * 0.5, twZ);
          materials.addOutline(tower, 25);
          builder.group.add(tower);
          const crown = new THREE.Mesh(new THREE.BoxGeometry(9.6, 2.2, 9.6), materials.getToon(0xf2f0eb));
          crown.position.set(twX, baseY + twH + 1.1, twZ);
          materials.addOutline(crown, 24);
          builder.group.add(crown);
          builder.addRoomSign(mx + nx * 4.1, y0 + 3.25, mz + nz * 4.1, '第二教学楼', '#8a391f');
        } else if (planKey === 'teach5') {
          const pylonH = totalFloors * floorH + 1.2;
          for (const side of [-1, 1]) {
            const px = mx + ux * side * (dw * 0.5 + 4.4) + nx * 1.4;
            const pz = mz + uz * side * (dw * 0.5 + 4.4) + nz * 1.4;
            const pylon = new THREE.Mesh(new THREE.BoxGeometry(6.8, pylonH + 3.0, 3.2), materials.getToon(0xe6dfd3));
            pylon.position.set(px, baseY + (pylonH - 3.0) * 0.5, pz);
            pylon.rotation.y = portYaw;
            materials.addOutline(pylon, 25);
            builder.group.add(pylon);
          }
          const canopy = new THREE.Mesh(new THREE.BoxGeometry(dw + 2.4, 0.14, 3.0), materials.getGlass());
          canopy.position.set(mx + nx * 1.6, y0 + 3.15, mz + nz * 1.6);
          canopy.rotation.y = portYaw;
          materials.addOutline(canopy, 22, 0x3b4856);
          builder.group.add(canopy);
          builder.addRoomSign(mx + nx * 1.9, y0 + 3.55, mz + nz * 1.9, '第五教学楼 · 玉璞楼', '#4e3f2d');
          builder.addRoomSign(mx + nx * 3.2 + ux * (dw * 0.5 + 4.4), y0 + 6.5, mz + nz * 3.2 + uz * (dw * 0.5 + 4.4), '玉璞楼', '#5e4b35');
        } else if (isArt) {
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
          y: baseY - 0.12,
          z: mz + nz * 5.8,
          yaw: Math.atan2(nx, nz),
          note: isTeach5 ? '五教中间白色条带已修补为连续中央走廊' : undefined,
        };
      }
      builder.addWallWithOpenings(a, b, y0, y1, extThick, facadeColor, openings);
    }

    // Grounded switchback staircase sized cleanly inside the 4.0m x 5.0m floor hole!
    if (!isGym && f < totalFloors - 1 && polyContains(outerWorld, stairCenter[0], stairCenter[1])) {
      builder.addSwitchbackStair(stairCenter[0], stairCenter[1], 3.92, 4.92, y0, floorH, 0);
    }

    // Build interior rooms (wainscot walls + wooden doors facing corridor + door-safe classroom furniture!)
    for (let idx = 0; idx < parsedRooms.length; idx++) {
      const { rm, rPoly, rCenter } = parsedRooms[idx];
      let bestDoorEdge = -1;
      let bestDoorScore = -Infinity;
      let bestDoorNormal: Point2 = [0, 1];
      let bestDoorMid: Point2 | undefined =
        groundDoorInPt && polyContains(rPoly, groundDoorInPt[0], groundDoorInPt[1]) ? groundDoorInPt : undefined;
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

        let nx = -(b[1] - a[1]) / segLen;
        let nz = (b[0] - a[0]) / segLen;
        if (polyContains(rPoly, mx + nx * 0.45, mz + nz * 0.45)) {
          nx = -nx;
          nz = -nz;
        }
        const outX = mx + nx * 1.45;
        const outZ = mz + nz * 1.45;
        const opensToCorridor =
          polyContains(outerWorld, outX, outZ) &&
          !parsedRooms.some((other, oi) => oi !== idx && polyContains(other.rPoly, outX, outZ));
        const corridorBonus = isTeach5 ? Math.max(0, 14 - Math.abs(mz - oBB.cz)) * 2 : 0;
        const score = segLen + corridorBonus + (opensToCorridor ? 220 : 0);
        if (score > bestDoorScore) {
          bestDoorScore = score;
          bestDoorEdge = i;
          bestDoorNormal = [nx, nz];
          bestDoorMid = [mx, mz];
        }
      }

      for (const i of innerEdges) {
        const a = rPoly[i];
        const b = rPoly[(i + 1) % rPoly.length];
        const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const openings: WallOpening[] = [];
        if (i === bestDoorEdge && segLen > 1.4) {
          const dw = Math.min(1.42, segLen * 0.42);
          const doorScale = Math.min(1.16, Math.max(0.88, dw / 1.16));
          const doorTop = Math.min(floorH - 0.32, 2.48 * doorScale);
          const mid = segLen * 0.5;
          openings.push({ start: mid - dw * 0.5, end: mid + dw * 0.5, bottom: 0, top: doorTop, kind: 'door' });
          const mx = (a[0] + b[0]) * 0.5;
          const mz = (a[1] + b[1]) * 0.5;
          builder.addDoorProp(mx, y0, mz, Math.atan2(bestDoorNormal[0], bestDoorNormal[1]), doorScale);
        }
        builder.addWallWithOpenings(a, b, y0, y1, intThick, ANIME_PALETTE.interiorWall, openings, wainscotWallMat);
      }

      const label = rm.label || rm.id || rm.name || '';
      if (f <= 2 || isArt) {
        builder.addClassroomFurniture(rPoly, y0, label, floorH, bestDoorMid);
      } else if (label) {
        builder.addRoomSign(rCenter[0], y0 + 2.55, rCenter[1], label);
      }
    }

    // Special centerpiece 1: Fifth Teaching Building (五教/玉璞楼) central bridged atrium study benches
    if (isTeach5) {
      const benchMat = materials.getToon(0xc89a68);
      const legMat = materials.getToon(0x46515e);
      for (const frac of [0.28, 0.5, 0.72]) {
        const bx = oBB.minx + (oBB.maxx - oBB.minx) * frac;
        const bz = oBB.cz;
        if (Math.hypot(bx - stairCenter[0], bz - stairCenter[1]) < 4.5) continue;
        if (parsedRooms.some((pr) => polyContains(pr.rPoly, bx, bz))) continue;
        const seat = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 0.52), benchMat);
        seat.position.set(bx, y0 + 0.45, bz);
        materials.addOutline(seat, 26);
        builder.group.add(seat);
        for (const lx of [-0.85, 0.85]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.42, 0.46), legMat);
          leg.position.set(bx + lx, y0 + 0.21, bz);
          builder.group.add(leg);
        }
      }
    }

    // Special centerpiece 2: Mid Campus Art Center 1F & 2F Modern Exhibition Gallery (below 3F-4F studios!)
    if (isArt && f < 2) {
      const partMat = materials.getToon(0xf5f2eb);
      const pedMat = materials.getToon(0xe8e4dc);
      const artCols = [0xe8b54c, 0x4f90cc, 0xd96648, 0x7cb882];
      // Two freestanding central gallery display partitions with framed anime paintings on both sides!
      for (let wi = 0; wi < 2; wi++) {
        const wx = oBB.cx + (wi === 0 ? -oBB.w * 0.2 : oBB.w * 0.2);
        const wz = oBB.cz;
        if (Math.hypot(wx - stairCenter[0], wz - stairCenter[1]) < 5.0) continue;
        const wallW = Math.min(6.4, oBB.w * 0.24);
        const wall = new THREE.Mesh(new THREE.BoxGeometry(wallW, 2.8, 0.24), partMat);
        wall.position.set(wx, y0 + 1.4, wz);
        materials.addOutline(wall, 26);
        builder.group.add(wall);
        physics.addBoxCollider(wx, y0 + 1.4, wz, wallW * 0.5, 1.4, 0.14);

        for (const side of [-1, 1]) {
          const painting = makeGalleryPaintingMesh(2.0, 1.45, f * 4 + wi * 2 + (side > 0 ? 0 : 1));
          painting.position.set(wx, y0 + 1.65, wz + side * 0.14);
          if (side < 0) painting.rotation.y = Math.PI;
          builder.group.add(painting);
        }
      }
      // 4 minimalist sculpture pedestals flanking the open exhibition atrium
      for (let pi = 0; pi < 4; pi++) {
        const sx = oBB.cx + (pi % 2 === 0 ? -oBB.w * 0.34 : oBB.w * 0.34);
        const sz = oBB.cz + (pi < 2 ? -oBB.d * 0.22 : oBB.d * 0.22);
        if (!polyContains(outerWorld, sx, sz) || Math.hypot(sx - stairCenter[0], sz - stairCenter[1]) < 4.2) continue;
        const ped = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.05, 0.95), pedMat);
        ped.position.set(sx, y0 + 0.52, sz);
        materials.addOutline(ped, 26);
        builder.group.add(ped);
        physics.addBoxCollider(sx, y0 + 0.52, sz, 0.48, 0.52, 0.48);

        const sculptGeo =
          pi % 2 === 0
            ? new THREE.TorusKnotGeometry(0.28, 0.08, 28, 6)
            : new THREE.OctahedronGeometry(0.38, 0);
        const sculpt = new THREE.Mesh(sculptGeo, materials.getToon(artCols[(pi + f) % artCols.length]));
        sculpt.position.set(sx, y0 + 1.48, sz);
        materials.addOutline(sculpt, 24);
        builder.group.add(sculpt);
      }
      builder.addRoomSign(oBB.cx, y0 + 3.25, oBB.cz, `中区艺术教学中心 · ${f + 1}F 现代展厅`, '#354052');
    }

    // Special centerpiece 3: Mid Campus Gym (faithful to official floorplan image30.png!)
    // Gleaming maple basketball arena + painted court markings + 4 symmetric tiered bleacher stands + steel trusses!
    if (isGym) {
      const [cMinX, cMinZ] = mapNorm([0.24, 0.27]);
      const [cMaxX, cMaxZ] = mapNorm([0.85, 0.72]);
      const courtCx = (cMinX + cMaxX) * 0.5;
      const courtCz = (cMinZ + cMaxZ) * 0.5;
      const courtW = Math.max(24, (cMaxX - cMinX) * 0.88);
      const courtD = Math.max(14, (cMaxZ - cMinZ) * 0.84);

      // Court boundary apron (deep USTC royal blue border + varnished maple court interior)
      const borderMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(courtW + 3.4, courtD + 2.8),
        materials.getToon(0x3a6a9c, { doubleSide: true }),
      );
      borderMesh.rotation.x = -Math.PI / 2;
      borderMesh.position.set(courtCx, y0 + 0.025, courtCz);
      builder.group.add(borderMesh);

      const mapleCourt = new THREE.Mesh(
        new THREE.PlaneGeometry(courtW, courtD),
        materials.getTexturedToon('warmWood', 8, 5, 0xe8bc7d, { doubleSide: true }),
      );
      mapleCourt.rotation.x = -Math.PI / 2;
      mapleCourt.position.set(courtCx, y0 + 0.04, courtCz);
      materials.addOutline(mapleCourt, 15, 0xffffff);
      builder.group.add(mapleCourt);

      // Center line, center jump circle & two blue painted 3-second keys
      const lineMat = materials.getToon(0xfafcff, { doubleSide: true });
      const centerLine = new THREE.Mesh(new THREE.PlaneGeometry(0.14, courtD), lineMat);
      centerLine.rotation.x = -Math.PI / 2;
      centerLine.position.set(courtCx, y0 + 0.055, courtCz);
      builder.group.add(centerLine);

      const centerRing = new THREE.Mesh(new THREE.RingGeometry(1.72, 1.9, 28), lineMat);
      centerRing.rotation.x = -Math.PI / 2;
      centerRing.position.set(courtCx, y0 + 0.055, courtCz);
      builder.group.add(centerRing);

      const keyL = Math.min(5.6, courtW * 0.19);
      const keyW = Math.min(4.8, courtD * 0.34);
      for (const sx of [-1, 1]) {
        const keyPad = new THREE.Mesh(
          new THREE.PlaneGeometry(keyL, keyW),
          materials.getToon(0x4174a8, { doubleSide: true }),
        );
        keyPad.rotation.x = -Math.PI / 2;
        keyPad.position.set(courtCx + sx * (courtW * 0.5 - keyL * 0.5), y0 + 0.05, courtCz);
        materials.addOutline(keyPad, 15, 0xffffff);
        builder.group.add(keyPad);

        // Basketball stanchion: padded dark-blue base + angled boom + acrylic backboard + orange rim!
        const baseX = courtCx + sx * (courtW * 0.5 + 0.9);
        const stanchBase = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.05, 1.0), materials.getToon(0x284775));
        stanchBase.position.set(baseX, y0 + 0.52, courtCz);
        materials.addOutline(stanchBase, 25);
        builder.group.add(stanchBase);
        physics.addBoxCollider(baseX, y0 + 0.52, courtCz, 0.55, 0.52, 0.5);

        const pole = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.65, 0.24), materials.getToon(0x3a4554));
        pole.position.set(baseX - sx * 0.25, y0 + 1.82, courtCz);
        builder.group.add(pole);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.2, 0.2), materials.getToon(0x3a4554));
        arm.position.set(baseX - sx * 0.9, y0 + 3.45, courtCz);
        builder.group.add(arm);
        const board = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.12, 1.85), materials.getToon(0xf4f8fc));
        board.position.set(baseX - sx * 1.65, y0 + 3.42, courtCz);
        materials.addOutline(board, 20, 0xd84434);
        builder.group.add(board);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.03, 6, 14), materials.getToon(0xee6a2c));
        rim.rotation.x = Math.PI / 2;
        rim.position.set(baseX - sx * 1.98, y0 + 3.05, courtCz);
        builder.group.add(rim);
      }

      // 4 Symmetric Tiered Bleacher Stands (NW, NE, SW, SE — matching exact regions in image30.png!)
      const stands: Array<{ u0: number; u1: number; v0: number; v1: number; faceSouth: boolean }> = [
        { u0: 0.22, u1: 0.44, v0: 0.14, v1: 0.25, faceSouth: true },  // NW stand
        { u0: 0.63, u1: 0.85, v0: 0.14, v1: 0.25, faceSouth: true },  // NE stand
        { u0: 0.22, u1: 0.44, v0: 0.74, v1: 0.85, faceSouth: false }, // SW stand
        { u0: 0.63, u1: 0.85, v0: 0.74, v1: 0.85, faceSouth: false }, // SE stand
      ];
      const tiers = 5;
      const concreteMat = materials.getToon(0xdcd7cd);
      const seatRed = materials.getToon(0xcf4a3e);
      const seatBlue = materials.getToon(0x2f68ad);
      const seatGrey = materials.getToon(0x8893a0);
      for (const st of stands) {
        const [sx0, sz0] = mapNorm([st.u0, st.v0]);
        const [sx1, sz1] = mapNorm([st.u1, st.v1]);
        const sW = Math.max(4, sx1 - sx0);
        const sD = Math.max(3, sz1 - sz0);
        const sCx = (sx0 + sx1) * 0.5;
        const stepD = sD / tiers;
        for (let t = 0; t < tiers; t++) {
          const tierH = 0.55 + t * 0.55;
          // Lowest tier closest to court; highest tier furthest toward outer wall!
          const tz = st.faceSouth ? sz1 - (t + 0.5) * stepD : sz0 + (t + 0.5) * stepD;
          const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(sW, tierH, stepD + 0.04), concreteMat);
          stepMesh.position.set(sCx, y0 + tierH * 0.5, tz);
          stepMesh.receiveShadow = true;
          materials.addOutline(stepMesh, 26, materials.inkSoftColor);
          builder.group.add(stepMesh);
          physics.addBoxCollider(sCx, y0 + tierH * 0.5, tz, sW * 0.5, tierH * 0.5, stepD * 0.5);

          // Photo-verified red, royal-blue & grey molded stadium seat strips on each bleacher tier!
          const seatStrip = new THREE.Mesh(
            new THREE.BoxGeometry(sW - 0.6, 0.14, stepD * 0.52),
            t % 3 === 0 ? seatRed : t % 3 === 1 ? seatBlue : seatGrey,
          );
          seatStrip.position.set(sCx, y0 + tierH + 0.08, tz);
          builder.group.add(seatStrip);
        }
      }

      // Hanging 4-sided central LED arena scoreboard suspended from steel trusses above center court!
      const scoreBox = new THREE.Mesh(
        new THREE.BoxGeometry(4.4, 2.2, 4.4),
        materials.getToon(0x1f2836, { emissive: 0x162945, emissiveIntensity: 0.55 }),
      );
      scoreBox.position.set(courtCx, y1 - 2.9, courtCz);
      materials.addOutline(scoreBox, 24);
      builder.group.add(scoreBox);
      for (const side of [-1, 1]) {
        const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.8, 0.12), materials.getToon(0x526070));
        hanger.position.set(courtCx + side * 1.6, y1 - 1.5, courtCz);
        builder.group.add(hanger);
      }

      // Clear-span white steel arena roof trusses + bright stadium LED high-bay light banks!
      const trussMat = materials.getToon(0xeef2f7);
      const bayLightMat = materials.getToon(0xfffef4, { emissive: 0xfff8dc, emissiveIntensity: 0.72 });
      for (let ti = 0; ti < 5; ti++) {
        const tx = targetMinX + ((ti + 0.5) * targetW) / 5;
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.75, targetD - 1.2), trussMat);
        beam.position.set(tx, y1 - 1.15, targetMinZ + targetD * 0.5);
        materials.addOutline(beam, 26);
        builder.group.add(beam);
        for (const zFrac of [0.3, 0.5, 0.7]) {
          const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.18, 1.1), bayLightMat);
          lamp.position.set(tx, y1 - 1.62, targetMinZ + targetD * zFrac);
          builder.group.add(lamp);
        }
      }
      builder.addRoomSign(courtCx, y0 + 5.8, courtCz, '中区综合体育馆 · 主场篮球馆', '#24456e');
    }

    // Top roof slab (SKIP flat slab on Mid Gym when Blender 4-petal hyperbolic roof hero is loaded so ZERO clipping!)
    if (f === totalFloors - 1 && !(isGym && models?.has('mid_gym_roof_hero'))) {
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
