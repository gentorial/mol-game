import * as THREE from 'three';
import type { BuildingInstance, TeleportLocation } from '@/types/world';
import type { HighPolyModelMap } from '@/world/AssetLoader';
import { ANIME_PALETTE, ToonMaterials } from '@/render/ToonMaterials';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';
import { BlueprintBuilder } from '@/world/BlueprintBuilder';

interface DormBay {
  kind: 'stair_west' | 'stair_east' | 'elevator_lobby' | 'utility' | 'dorm' | 'restroom' | 'washroom' | 'shower' | 'study';
  label?: string;
  suffix?: number;
  weight: number;
}

const NORTH_BAYS: DormBay[] = [
  { kind: 'stair_west', label: '西步行梯', weight: 1.1 },
  { kind: 'elevator_lobby', label: '双电梯厅', weight: 1.5 },
  { kind: 'utility', label: '网络间', weight: 0.65 },
  { kind: 'dorm', suffix: 14, weight: 1.0 },
  { kind: 'dorm', suffix: 15, weight: 1.0 },
  { kind: 'dorm', suffix: 16, weight: 1.0 },
  { kind: 'restroom', label: '卫生间', weight: 0.95 },
  { kind: 'washroom', label: '洗漱间', weight: 1.0 },
  { kind: 'shower', label: '淋浴间', weight: 0.85 },
  { kind: 'utility', label: '管道间', weight: 0.65 },
  { kind: 'dorm', suffix: 17, weight: 1.0 },
  { kind: 'dorm', suffix: 18, weight: 1.0 },
  { kind: 'dorm', suffix: 19, weight: 1.0 },
  { kind: 'dorm', suffix: 20, weight: 1.0 },
  { kind: 'stair_east', label: '东步行梯', weight: 1.1 },
];

const SOUTH_BAYS: DormBay[] = [
  { kind: 'dorm', suffix: 13, weight: 1.0 },
  { kind: 'dorm', suffix: 12, weight: 1.0 },
  { kind: 'dorm', suffix: 11, weight: 1.0 },
  { kind: 'dorm', suffix: 10, weight: 1.0 },
  { kind: 'dorm', suffix: 9, weight: 1.0 },
  { kind: 'dorm', suffix: 8, weight: 1.0 },
  { kind: 'dorm', suffix: 7, weight: 1.18 },
  { kind: 'dorm', suffix: 6, weight: 1.0 },
  { kind: 'dorm', suffix: 5, weight: 1.0 },
  { kind: 'dorm', suffix: 4, weight: 1.0 },
  { kind: 'dorm', suffix: 3, weight: 1.0 },
  { kind: 'study', label: '自习室', weight: 1.08 },
  { kind: 'utility', label: '配电房', weight: 0.82 },
];

export interface BuiltMidDorm6 {
  group: THREE.Group;
  spawnRoom1114: TeleportLocation;
  lobbyEntrance: TeleportLocation;
  elevatorPos: THREE.Vector3;
  floors: number;
  floorH: number;
  baseY: number;
}

/**
 * Builds USTC Mid Campus Dorm 6# (中区六号楼) seamlessly in-world,
 * strictly following the uploaded 11F evacuation floorplan (docs/references/mid_dorm_6_11f_plan.jpg):
 *  - East-West central double-loaded corridor
 *  - North row: West stair, dual elevator lobby, network room, 14..16, restroom/wash/shower, utility, 17..20, East stair
 *  - South row: 13..03 (with wider 07), Study Room (自习室), Electrical Room (配电房)
 *  - Real transparent windows looking onto Mid Campus, real stairs across all 11 floors,
 *    and player wake-up dorm room 1114 furnished with loft beds, desk, textbooks, and backpack.
 */
export function buildMidDorm6(
  building: BuildingInstance,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
): BuiltMidDorm6 {
  const builder = new BlueprintBuilder('mid_dorm6_seamless', materials, physics, models);
  const bb = building.bbox;

  // Align the 66.6m x 14.0m main east-west bar cleanly along the northern edge of mid_dorm6's footprint
  const minX = bb.minx;
  const maxX = bb.maxx;
  const barLen = maxX - minX;
  const barDepth = Math.min(14.2, Math.max(12.6, bb.d * 0.56));
  const minZ = bb.minz;
  const maxZ = minZ + barDepth;

  const corridorHalf = 1.25;
  const corrMinZ = (minZ + maxZ) * 0.5 - corridorHalf;
  const corrMaxZ = (minZ + maxZ) * 0.5 + corridorHalf;

  const floors = 11;
  const floorH = 3.1;
  const baseY = building.baseY;
  const extThick = 0.24;
  const intThick = 0.14;
  const slabThick = 0.18;

  // Compute X spans for North & South bays
  const computeSpans = (bays: DormBay[]) => {
    const totalW = bays.reduce((acc, b) => acc + b.weight, 0);
    let cursor = minX;
    return bays.map((bay) => {
      const w = (bay.weight / totalW) * barLen;
      const x0 = cursor;
      const x1 = cursor + w;
      cursor = x1;
      return { bay, x0, x1, w };
    });
  };
  const northSpans = computeSpans(NORTH_BAYS);
  const southSpans = computeSpans(SOUTH_BAYS);

  const westStairSpan = northSpans[0];
  const eastStairSpan = northSpans[northSpans.length - 1];
  const elevSpan = northSpans[1];
  const room14Span = northSpans.find((s) => s.bay.suffix === 14) ?? northSpans[3];

  // Foundation skirt so slopes never expose underside
  builder.addFoundationSkirt(
    [
      [minX, minZ],
      [maxX, minZ],
      [maxX, maxZ],
      [minX, maxZ],
    ],
    baseY,
    6.0,
    0x8b8479,
  );

  // Build all 11 floors (detailed playable interior on 1F, 2F, 10F, 11F + structural walls/stairs on every floor)
  for (let f = 0; f < floors; f++) {
    const y0 = baseY + f * floorH;
    const y1 = y0 + floorH;
    const floorNum = f + 1;
    const isGround = f === 0;
    const isDetailed = f === 0 || f === 1 || f === floors - 1;

    // Floor slab with cutouts for West & East stairwells on floors >= 1
    if (f === 0) {
      builder.addRectSlab(minX, maxX, minZ, maxZ, y0, 0.26, ANIME_PALETTE.interiorCorridor);
    } else {
      // Main middle slab between the two stairwells + south wing full slab
      builder.addRectSlab(minX, maxX, corrMinZ, maxZ, y0, slabThick, ANIME_PALETTE.interiorFloor);
      builder.addRectSlab(westStairSpan.x1, eastStairSpan.x0, minZ, corrMinZ, y0, slabThick, ANIME_PALETTE.interiorFloor);
    }

    // Real USTC Mid Campus Dorm two-tone facade (vr.shouxi360):
    // Floors 1–3: warm butter-yellow/cream-ochre podium; Floors 4–11: terracotta-brown/russet brick tower!
    const facadeCol = f < 3 ? 0xebcf88 : 0xb56450;

    // North & South exterior facade walls with real anime windows (ground floor gets main south lobby entrance!)
    const southOpenings = BlueprintBuilder.makeFacadeWindows(barLen, floorH, 0.95, 0.45);
    if (isGround) {
      // Wide main entrance opening on South facade near center-west lobby
      const entryCenter = barLen * 0.5;
      const filtered = southOpenings.filter((o) => o.end < entryCenter - 2.6 || o.start > entryCenter + 2.6);
      filtered.push({
        start: entryCenter - 2.2,
        end: entryCenter + 2.2,
        bottom: 0,
        top: 2.55,
        kind: 'door',
      });
      builder.addWallWithOpenings([minX, maxZ], [maxX, maxZ], y0, y1, extThick, facadeCol, filtered);
    } else {
      builder.addWallWithOpenings([minX, maxZ], [maxX, maxZ], y0, y1, extThick, facadeCol, southOpenings);
    }

    const northOpenings = BlueprintBuilder.makeFacadeWindows(barLen, floorH, 0.95, 0.45);
    builder.addWallWithOpenings([minX, minZ], [maxX, minZ], y0, y1, extThick, facadeCol, northOpenings);

    // West & East end exterior walls
    builder.addWallWithOpenings(
      [minX, minZ],
      [minX, maxZ],
      y0,
      y1,
      extThick,
      facadeCol,
      BlueprintBuilder.makeFacadeWindows(barDepth, floorH, 1.0, 0.5),
    );
    builder.addWallWithOpenings(
      [maxX, minZ],
      [maxX, maxZ],
      y0,
      y1,
      extThick,
      facadeCol,
      BlueprintBuilder.makeFacadeWindows(barDepth, floorH, 1.0, 0.5),
    );

    // Dual West & East switchback staircases connecting every floor 1F -> 11F
    if (f < floors - 1) {
      builder.addSwitchbackStair(
        (westStairSpan.x0 + westStairSpan.x1) * 0.5,
        (minZ + corrMinZ) * 0.5,
        westStairSpan.w - 0.5,
        corrMinZ - minZ - 0.4,
        y0,
        floorH,
        0,
      );
      builder.addSwitchbackStair(
        (eastStairSpan.x0 + eastStairSpan.x1) * 0.5,
        (minZ + corrMinZ) * 0.5,
        eastStairSpan.w - 0.5,
        corrMinZ - minZ - 0.4,
        y0,
        floorH,
        0,
      );
    }

    // Interior corridor walls & bay partitions (full room fidelity on 1F, 2F, and 11F; streamlined corridor shells on middle floors)
    if (isDetailed) {
      // North row bays
      for (let i = 0; i < northSpans.length; i++) {
        const { bay, x0, x1, w } = northSpans[i];
        if (i > 0) {
          builder.addWallWithOpenings([x0, minZ + 0.14], [x0, corrMinZ], y0, y1, intThick, ANIME_PALETTE.interiorWall);
        }
        const doorW = bay.kind === 'elevator_lobby' ? Math.min(2.4, w * 0.65) : bay.kind === 'washroom' ? 1.5 : 1.05;
        const doorOff = (w - doorW) * 0.5;
        builder.addWallWithOpenings([x0, corrMinZ], [x1, corrMinZ], y0, y1, intThick, ANIME_PALETTE.interiorWall, [
          { start: doorOff, end: doorOff + doorW, bottom: 0, top: 2.2, kind: 'door' },
        ]);

        const roomCode = bay.suffix != null ? `${floorNum}${String(bay.suffix).padStart(2, '0')}` : bay.label ?? '';
        if (bay.kind === 'dorm') {
          const isPlayerRoom = f === floors - 1 && bay.suffix === 14;
          builder.addDormRoomFurniture(x0 + 0.12, x1 - 0.12, minZ + 0.2, corrMinZ - 0.12, y0, isPlayerRoom);
          if (f === floors - 1 || (f === 0 && i % 2 === 0)) {
            // Place cleanly inside corridor at eye-clear height (y0+2.12) well below the 3.1m ceiling
            builder.addRoomSign((x0 + x1) * 0.5, y0 + 2.12, corrMinZ + 0.38, isPlayerRoom ? `${roomCode} 宿舍` : roomCode);
          }
        } else if (bay.kind === 'elevator_lobby') {
          // Two stylized elevator doors on east side of lobby
          for (const dz of [-1.2, 1.2]) {
            const elevDoor = new THREE.Mesh(
              new THREE.BoxGeometry(0.14, 2.25, 1.45),
              materials.getToon(0x8899ad),
            );
            elevDoor.position.set(x1 - 0.2, y0 + 1.125, (minZ + corrMinZ) * 0.5 + dz);
            materials.addOutline(elevDoor, 25);
            builder.group.add(elevDoor);
          }
          builder.addRoomSign((x0 + x1) * 0.5, y0 + 2.5, corrMinZ + 0.2, `${floorNum}F 电梯厅 [E]`, '#325a7a');
        } else if (bay.kind === 'washroom' || bay.kind === 'restroom' || bay.kind === 'shower') {
          if (f === floors - 1) {
            builder.addRoomSign((x0 + x1) * 0.5, y0 + 2.45, corrMinZ + 0.18, roomCode, '#3c6e68');
          }
          // Porcelain vanity counter + mirror in washroom / stall partitions in restroom & shower
          if (bay.kind === 'washroom') {
            const vanity = new THREE.Mesh(
              new THREE.BoxGeometry(w - 0.5, 0.85, 0.55),
              materials.getToon(0xeaf2f5),
            );
            vanity.position.set((x0 + x1) * 0.5, y0 + 0.425, minZ + 0.7);
            materials.addOutline(vanity, 26, materials.inkSoftColor);
            builder.group.add(vanity);
            const mirror = new THREE.Mesh(
              new THREE.BoxGeometry(w - 0.7, 0.95, 0.05),
              materials.getToon(0xb8dff2),
            );
            mirror.position.set((x0 + x1) * 0.5, y0 + 1.45, minZ + 0.22);
            builder.group.add(mirror);
          }
        }
      }

      // Corridor ceiling strip lights + glowing green EXIT signs + red fire hydrant cabinets
      const corrMidZ = (corrMinZ + corrMaxZ) * 0.5;
      for (let lx = minX + 4.5; lx < maxX - 3.5; lx += 7.5) {
        const lamp = new THREE.Mesh(
          new THREE.BoxGeometry(1.4, 0.06, 0.26),
          materials.getToon(0xfffef4, { emissive: 0xfff5d4, emissiveIntensity: 0.5 }),
        );
        lamp.position.set(lx, y1 - 0.22, corrMidZ);
        builder.group.add(lamp);
      }
      // Red fire hydrant boxes mounted along north corridor wall (matches evacuation map legend!)
      for (const hx of [minX + barLen * 0.28, minX + barLen * 0.72]) {
        const hydrant = new THREE.Mesh(
          new THREE.BoxGeometry(0.58, 0.82, 0.16),
          materials.getToon(0xd1463b),
        );
        hydrant.position.set(hx, y0 + 1.25, corrMinZ + 0.14);
        materials.addOutline(hydrant, 25);
        builder.group.add(hydrant);
      }
      // Green illuminated safety exit badges near both stairwells
      builder.addRoomSign(westStairSpan.x1 + 0.6, y0 + 2.55, corrMidZ, '← 安全出口', '#1f7a4c');
      builder.addRoomSign(eastStairSpan.x0 - 0.6, y0 + 2.55, corrMidZ, '安全出口 →', '#1f7a4c');

      // South row bays (leave center bay open on ground floor as entrance vestibule!)
      for (let i = 0; i < southSpans.length; i++) {
        const { bay, x0, x1, w } = southSpans[i];
        const isGroundVestibule = isGround && i === 6; // center bay (07) acts as ground lobby walkthrough
        if (i > 0) {
          builder.addWallWithOpenings([x0, corrMaxZ], [x0, maxZ - 0.14], y0, y1, intThick, ANIME_PALETTE.interiorWall);
        }
        if (isGroundVestibule) {
          builder.addRoomSign((x0 + x1) * 0.5, y0 + 2.6, maxZ + 0.4, '中区六号楼 入口', '#8a5236');
          continue;
        }
        const doorW = bay.kind === 'study' ? 1.4 : 1.05;
        const doorOff = (w - doorW) * 0.5;
        builder.addWallWithOpenings([x0, corrMaxZ], [x1, corrMaxZ], y0, y1, intThick, ANIME_PALETTE.interiorWall, [
          { start: doorOff, end: doorOff + doorW, bottom: 0, top: 2.2, kind: 'door' },
        ]);

        const roomCode = bay.suffix != null ? `${floorNum}${String(bay.suffix).padStart(2, '0')}` : bay.label ?? '';
        if (bay.kind === 'dorm') {
          builder.addDormRoomFurniture(x0 + 0.12, x1 - 0.12, corrMaxZ + 0.12, maxZ - 0.2, y0, false);
          if (f === floors - 1 && i % 2 === 0) {
            builder.addRoomSign((x0 + x1) * 0.5, y0 + 2.45, corrMaxZ - 0.18, roomCode);
          }
        } else if (bay.kind === 'study') {
          builder.addClassroomFurniture(
            [
              [x0 + 0.15, corrMaxZ + 0.15],
              [x1 - 0.15, corrMaxZ + 0.15],
              [x1 - 0.15, maxZ - 0.2],
              [x0 + 0.15, maxZ - 0.2],
            ],
            y0,
            `${floorNum}F 自习室`,
          );
        }
      }
    } else {
      // Middle floors: clean corridor separation walls with stair/elevator access
      builder.addWallWithOpenings([westStairSpan.x1, corrMinZ], [eastStairSpan.x0, corrMinZ], y0, y1, intThick, ANIME_PALETTE.interiorWall, [
        { start: 0.4, end: elevSpan.w - 0.4, bottom: 0, top: 2.25, kind: 'door' },
      ]);
      builder.addWallWithOpenings([minX, corrMaxZ], [maxX, corrMaxZ], y0, y1, intThick, ANIME_PALETTE.interiorWall);
    }
  }

  // Roof slab + anime parapet trim
  const roofY = baseY + floors * floorH;
  builder.addRectSlab(minX - 0.25, maxX + 0.25, minZ - 0.25, maxZ + 0.25, roofY + 0.28, 0.3, ANIME_PALETTE.roofTerracotta);

  const f11Y = baseY + (floors - 1) * floorH;
  const spawnRoom1114: TeleportLocation = {
    id: 'mid_dorm6_1114',
    label: '中区六号楼 1114 宿舍（实景平面）',
    campus: 'mid',
    x: (room14Span.x0 + room14Span.x1) * 0.5,
    y: f11Y + 0.08,
    z: (minZ + corrMinZ) * 0.5 + 0.4,
    yaw: Math.PI, // looking south toward corridor door
    note: '按你提供的11层消防疏散图原位建模，含18间宿舍/卫浴/自习室/双楼梯/电梯',
  };

  const lobbyEntrance: TeleportLocation = {
    id: 'mid_dorm6_1f',
    label: '中区六号楼 1F 大厅门口',
    campus: 'mid',
    x: (minX + maxX) * 0.5,
    y: baseY + 0.12,
    z: maxZ + 4.5,
    yaw: 0,
  };

  const elevatorPos = new THREE.Vector3(
    (elevSpan.x0 + elevSpan.x1) * 0.5,
    baseY,
    (minZ + corrMinZ) * 0.5,
  );

  builder.finalize();

  return {
    group: builder.group,
    spawnRoom1114,
    lobbyEntrance,
    elevatorPos,
    floors,
    floorH,
    baseY,
  };
}
