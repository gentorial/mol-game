import * as THREE from 'three';
import type { BuildingInstance, TeleportLocation } from '@/types/world';
import type { HighPolyModelMap } from '@/world/AssetLoader';
import { ANIME_PALETTE, ToonMaterials } from '@/render/ToonMaterials';
import { ModelLoader } from '@/render/ModelLoader';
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

export interface ElevatorDoorPair {
  floor: number;
  leftNodes: Array<{ obj: THREE.Object3D; baseX: number }>;
  rightNodes: Array<{ obj: THREE.Object3D; baseX: number }>;
}

export interface BuiltMidDorm6 {
  group: THREE.Group;
  spawnRoom1114: TeleportLocation;
  lobbyEntrance: TeleportLocation;
  elevatorPos: THREE.Vector3;
  elevatorCabinPosXZ: { x: number; z: number };
  elevatorLobbyStandXZ: { x: number; z: number };
  elevatorCabin: THREE.Group;
  setDoorOpenAmount: (floor: number, amount01: number) => void;
  setCarDoorOpenAmount: (amount01: number) => void;
  setCabinY: (y: number) => void;
  accessibleFloors: number[];
  floors: number;
  floorH: number;
  baseY: number;
}

/**
 * Helper: Generates a crisp canvas plaque for LED elevator floor headers,
 * safety notices, and the authentic 《中区六号楼十一层消防疏散示意图》 wall map!
 */
function makeWallPlaque(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, cw: number, ch: number) => void,
  cw = 512,
  ch = 256,
): THREE.Mesh {
  const cv = document.createElement('canvas');
  cv.width = cw;
  cv.height = ch;
  const ctx = cv.getContext('2d');
  if (ctx) draw(ctx, cw, ch);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.FrontSide }),
  );
}

function createLedFloorPlaque(floorNum: number): THREE.Mesh {
  return makeWallPlaque(
    0.42,
    0.13,
    (ctx, cw, ch) => {
      ctx.fillStyle = '#141921';
      ctx.fillRect(0, 0, cw, ch);
      ctx.strokeStyle = '#3b4656';
      ctx.lineWidth = 6;
      ctx.strokeRect(4, 4, cw - 8, ch - 8);
      ctx.fillStyle = '#ff9d3b';
      ctx.font = 'bold 74px "Consolas", "Microsoft YaHei", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const arrow = floorNum >= 11 ? '▼' : '▲';
      ctx.fillText(`${arrow}  ${String(floorNum).padStart(2, '0')}F`, cw * 0.5, ch * 0.54);
    },
    320,
    104,
  );
}

function createEvacuationMapPlaque(floorNum: number): THREE.Mesh {
  return makeWallPlaque(
    1.18,
    0.58,
    (ctx, cw, ch) => {
      // Authentic USTC 科住物业 evacuation map board inspired by user's real photo!
      ctx.fillStyle = '#f9f7f1';
      ctx.fillRect(0, 0, cw, ch);
      ctx.strokeStyle = '#c4bab0';
      ctx.lineWidth = 10;
      ctx.strokeRect(5, 5, cw - 10, ch - 10);

      // Header + Kezhu logo badge
      ctx.fillStyle = '#1f4e99';
      ctx.font = 'bold 20px "Microsoft YaHei", sans-serif';
      ctx.fillText('科住物业', 22, 34);
      ctx.fillStyle = '#9c2c2c';
      ctx.font = 'bold 28px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`中区六号楼${floorNum}层消防疏散示意图`, cw * 0.52, 38);

      // Floorplan rectangle schematic (North rooms, Central corridor, South rooms)
      const rx = 38;
      const ry = 56;
      const rw = 370;
      const rh = 148;
      ctx.strokeStyle = '#3d4552';
      ctx.lineWidth = 3;
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.fillStyle = '#eef2f6';
      ctx.fillRect(rx + 2, ry + 56, rw - 4, 34);
      // Room partitions
      ctx.lineWidth = 1.6;
      for (let i = 1; i < 12; i++) {
        const px = rx + (rw * i) / 12;
        ctx.beginPath();
        ctx.moveTo(px, ry);
        ctx.lineTo(px, ry + 56);
        ctx.moveTo(px, ry + 90);
        ctx.lineTo(px, ry + rh);
        ctx.stroke();
      }
      // Red escape route arrows along central corridor
      ctx.fillStyle = '#c6352e';
      ctx.font = 'bold 22px sans-serif';
      for (let a = 0; a < 5; a++) {
        ctx.fillText(a === 0 ? '↑' : '→', rx + 34 + a * 72, ry + 78);
      }
      // "You are here" red dot in elevator lobby
      ctx.beginPath();
      ctx.arc(rx + 56, ry + 28, 7, 0, Math.PI * 2);
      ctx.fill();

      // Right legend column
      ctx.textAlign = 'left';
      ctx.fillStyle = '#2d3748';
      ctx.font = 'bold 16px "Microsoft YaHei", sans-serif';
      ctx.fillText('图例:', 422, 74);
      ctx.font = '14px "Microsoft YaHei", sans-serif';
      ctx.fillText('● 您的位置', 422, 98);
      ctx.fillText('→ 逃生路线', 422, 120);
      ctx.fillText('☒ 客运电梯', 422, 142);
      ctx.fillText('▤ 步行楼梯', 422, 164);
      ctx.fillText('■ 消火栓', 422, 186);

      ctx.fillStyle = '#9c2c2c';
      ctx.textAlign = 'center';
      ctx.font = 'bold 16px "Microsoft YaHei", sans-serif';
      ctx.fillText('如遇火警请按图中标明的箭头方向撤离  In case of fire, follow the arrow', cw * 0.5, 232);
    },
    540,
    256,
  );
}

function createNoticeBoardPlaque(floorNum: number): THREE.Mesh {
  return makeWallPlaque(
    0.46,
    0.68,
    (ctx, cw, ch) => {
      ctx.fillStyle = '#24344c';
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#fffdf7';
      ctx.fillRect(14, 14, cw - 28, ch - 28);
      ctx.fillStyle = '#2b6cb0';
      ctx.fillRect(14, 14, cw - 28, 74);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 30px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`中区 6# · ${floorNum}F`, cw * 0.5, 62);
      ctx.fillStyle = '#2d3748';
      ctx.font = 'bold 22px "Microsoft YaHei", sans-serif';
      ctx.fillText('安全乘梯须知', cw * 0.5, 132);
      ctx.textAlign = 'left';
      ctx.font = '18px "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#4a5568';
      ctx.fillText('1. 严禁超载或倚靠轿门', 34, 180);
      ctx.fillText('2. 赶早八请文明排队', 34, 218);
      ctx.fillText('3. 电动车禁止上楼', 34, 256);
      ctx.fillText('4. 遇膜拜请迅速按 [E]', 34, 294);
      ctx.fillStyle = '#c53030';
      ctx.font = 'bold 19px "Microsoft YaHei", sans-serif';
      ctx.fillText('按 [E] 选择楼层乘梯', 34, 346);
    },
    280,
    400,
  );
}

/**
 * Builds USTC Mid Campus Dorm 6# (中区六号楼) seamlessly in-world,
 * strictly following the uploaded 11F evacuation floorplan (docs/references/mid_dorm_6_11f_plan.jpg)
 * with high-poly Blender 5.3 stainless elevators, animated walk-in 3D elevator cabin,
 * ceramic-tiled wainscot walls, suspended ceiling grids, dorm wooden doors, fire hydrants,
 * LED troffers, hot-water dispensers, and framed lobby evacuation maps!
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

  const corridorHalf = 1.28;
  const corrMinZ = (minZ + maxZ) * 0.5 - corridorHalf;
  const corrMaxZ = (minZ + maxZ) * 0.5 + corridorHalf;

  const floors = 11;
  const floorH = 3.1;
  const baseY = building.baseY;
  const extThick = 0.24;
  const intThick = 0.14;
  const slabThick = 0.18;
  // Real USTC Mid Dorm 6 construction: 1F is reserved for non-residential activity spaces ("留作他用");
  // residential access, stairs & dual elevators operate strictly on 2F..11F via the West 3F Entry Pavilion!
  const accessibleFloors = [2, 11];

  // Rich interior architectural materials (matching user's real photo!)
  const tileFloorMat = materials.getTexturedToon('interiorTileFloor', 18, 4, 0xffffff);
  const lobbyFloorMat = materials.getTexturedToon('interiorTileFloor', 4, 4, 0xfbf9f4);
  const wainscotWallMat = materials.getTexturedToon('interiorWainscotWall', 1, 1, 0xffffff);
  const ceilingMat = materials.getTexturedToon('interiorCeilingGrid', 14, 3, 0xffffff, {
    doubleSide: true,
  }).clone();
  ceilingMat.emissive.setHex(0xf0f4fa);
  ceilingMat.emissiveIntensity = 0.25;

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

  const lobbyMidZ = (minZ + corrMinZ) * 0.5;
  const activeElevZ = lobbyMidZ - 1.18; // Left elevator (North-most in east lobby wall) is the active rideable car!
  const secondElevZ = lobbyMidZ + 1.18; // Right elevator (matching dual-elevator layout on floorplan!)

  // Instanced Blender interior prop transform collectors (super low draw calls!)
  const dormDoorTransforms: Array<{ pos: [number, number, number]; rotY: number; scale: number }> = [];
  const ledTransforms: Array<{ pos: [number, number, number]; rotY: number; scale: number }> = [];
  const hydrantTransforms: Array<{ pos: [number, number, number]; rotY: number; scale: number }> = [];
  const dispenserTransforms: Array<{ pos: [number, number, number]; rotY: number; scale: number }> = [];

  // Live animated elevator portals & cabin kept OUTSIDE builder.finalize() so doors slide smoothly!
  const elevatorDynamicGroup = new THREE.Group();
  elevatorDynamicGroup.name = 'mid_dorm6_elevator_live';
  const doorPairs = new Map<number, ElevatorDoorPair>();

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

  // Dedicated level entry floor-landing depth inside West & East stairwells at corridor doorway (corrMinZ)!
  const stairEntryLandingD = 1.32;
  const stairShaftMinZ = minZ + extThick * 0.5 + 0.02;
  const stairShaftMaxZ = corrMinZ - stairEntryLandingD;
  const stairShaftDepth = Math.max(2.6, stairShaftMaxZ - stairShaftMinZ);
  const stairShaftMidZ = (stairShaftMinZ + stairShaftMaxZ) * 0.5;
  const westShaftX0 = westStairSpan.x0 + extThick * 0.5 + 0.02;
  const westShaftX1 = westStairSpan.x1 - intThick * 0.5 - 0.02;
  const eastShaftX0 = eastStairSpan.x0 + intThick * 0.5 + 0.02;
  const eastShaftX1 = eastStairSpan.x1 - extThick * 0.5 - 0.02;

  // Shared West 3F Entry Pavilion (OSM way/1135310373 裙楼) physically connecting BOTH 6# (North) AND 5# (South)!
  // Students enter 1F through West glass doors -> climb wide interior staircase to 2F -> walk North into 6# 2F or South toward 5# 2F!
  const pavX0 = minX + 1.0; // Flush with West facade of both 6# (138.4) & 5# (139.6)!
  const pavX1 = pavX0 + 11.4;
  const pavZ0 = maxZ;
  const pavZ1 = Math.max(maxZ + 33.0, -300.6); // Spans flush into Mid Dorm 5 north wall (-301.1) — ZERO gap!
  // Locate the 2F south bay aligned with the East side of the West Entry Pavilion (NOT directly facing elevator!)
  const connectBayIdx = southSpans.findIndex((s) => s.x0 <= pavX1 - 2.2 && s.x1 >= pavX1 - 2.2);
  const resolvedConnectIdx = connectBayIdx >= 0 ? connectBayIdx : 2;
  const connectSpan = southSpans[resolvedConnectIdx];
  const connectDoorCx = (connectSpan.x0 + connectSpan.x1) * 0.5;
  const connectDoorW = Math.min(2.8, connectSpan.w * 0.72);

  // Build all 11 floors
  for (let f = 0; f < floors; f++) {
    const y0 = baseY + f * floorH;
    const y1 = y0 + floorH;
    const floorNum = f + 1;
    const isGround = f === 0;
    const isSecond = f === 1;
    const isDetailed = accessibleFloors.includes(floorNum);

    // Ceramic-tiled floor slabs:
    //  - 1F (f=0) & 2F (f=1): SOLID floor slabs everywhere (1F is sealed off from 2F-11F residential stairs!)
    //  - 3F..11F (f>=2): Open stair shafts with FULL flush 1.32m entry landings inside BOTH stairwell doorways!
    if (f <= 1) {
      builder.addRectSlab(minX, maxX, minZ, maxZ, y0, f === 0 ? 0.26 : slabThick, ANIME_PALETTE.interiorCorridor, undefined, tileFloorMat);
    } else {
      builder.addRectSlab(minX, maxX, corrMinZ, maxZ, y0, slabThick, ANIME_PALETTE.interiorFloor, undefined, tileFloorMat);
      builder.addRectSlab(westStairSpan.x1, eastStairSpan.x0, minZ, corrMinZ, y0, slabThick, ANIME_PALETTE.interiorFloor, undefined, tileFloorMat);
      // Level stairwell entry landings flush with corridor floor right inside West & East fire-exit doorways!
      builder.addRectSlab(minX, westStairSpan.x1, stairShaftMaxZ, corrMinZ, y0, slabThick, ANIME_PALETTE.interiorFloor, undefined, tileFloorMat);
      builder.addRectSlab(eastStairSpan.x0, maxX, stairShaftMaxZ, corrMinZ, y0, slabThick, ANIME_PALETTE.interiorFloor, undefined, tileFloorMat);
    }

    // Real USTC Mid Campus Dorm main tower facade: pure terracotta-red brick all the way from 1F to 11F!
    // (Only the middle 3F connecting skirt pavilion is butter-yellow!)
    const facadeCol = 0xb55e44;

    // Exterior walls with transparent windows
    const southOpenings = BlueprintBuilder.makeFacadeWindows(barLen, floorH, 0.95, 0.45);
    if (isGround) {
      // 1F is reserved for non-residential spaces ("1层留作他用", no direct dorm access!)
      builder.addWallWithOpenings([minX, maxZ], [maxX, maxZ], y0, y1, extThick, facadeCol, southOpenings);
      builder.addRoomSign((minX + maxX) * 0.5 + 6, y0 + 2.65, maxZ + 0.35, '学生活动空间（宿舍请走西侧矮楼2F入口）', '#6e5224');
    } else if (isSecond) {
      // 2F South wall: punch clean wide connecting doorway directly from the West 3F Entry Pavilion 2F gallery into 6# 2F!
      const localC = connectDoorCx - minX;
      const filtered = southOpenings.filter((o) => o.end < localC - connectDoorW * 0.65 || o.start > localC + connectDoorW * 0.65);
      filtered.push({
        start: localC - connectDoorW * 0.5,
        end: localC + connectDoorW * 0.5,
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

    // Dual West & East residential switchback staircases strictly connecting 2F -> 11F (1F sealed off!)
    if (f >= 1 && f < floors - 1) {
      builder.addSwitchbackStair(
        (westShaftX0 + westShaftX1) * 0.5,
        stairShaftMidZ,
        westShaftX1 - westShaftX0,
        stairShaftDepth,
        y0,
        floorH,
        0,
        { enclosed: true },
      );
      builder.addSwitchbackStair(
        (eastShaftX0 + eastShaftX1) * 0.5,
        stairShaftMidZ,
        eastShaftX1 - eastShaftX0,
        stairShaftDepth,
        y0,
        floorH,
        0,
        { enclosed: true },
      );
    } else if (f === floors - 1) {
      // Top floor (11F): protective wooden-capped guard rails over the non-descending West half of both stair shafts
      // + bright stairwell acoustic ceiling soffits & warm LED lights!
      const westMidX = (westShaftX0 + westShaftX1) * 0.5;
      const eastMidX = (eastShaftX0 + eastShaftX1) * 0.5;
      builder.addStairTopGuardRail(westShaftX0 + 0.04, westMidX + 0.04, stairShaftMaxZ + 0.05, y0);
      builder.addStairTopGuardRail(eastShaftX0 + 0.04, eastMidX + 0.04, stairShaftMaxZ + 0.05, y0);

      for (const sp of [westStairSpan, eastStairSpan]) {
        const sCeil = new THREE.Mesh(
          new THREE.PlaneGeometry(sp.w - 0.16, corrMinZ - minZ - 0.16),
          ceilingMat,
        );
        sCeil.rotation.x = Math.PI * 0.5;
        sCeil.position.set((sp.x0 + sp.x1) * 0.5, y1 - 0.18, (minZ + corrMinZ) * 0.5);
        builder.group.add(sCeil);
        ledTransforms.push({ pos: [(sp.x0 + sp.x1) * 0.5, y1 - 0.2, stairShaftMaxZ + 0.55], rotY: 0, scale: 0.9 });
      }
    }

    // Clean warm interior plaster wall liners inside outer stairwell walls so stairwell looks bright & tiled on ALL 11 floors!
    const stairPlasterMat = materials.getToon(0xf2ede4);
    const westOuterLiner = new THREE.Mesh(new THREE.BoxGeometry(0.04, floorH - 0.04, corrMinZ - minZ - 0.28), stairPlasterMat);
    westOuterLiner.position.set(minX + extThick * 0.5 + 0.025, y0 + floorH * 0.5, (minZ + corrMinZ) * 0.5);
    builder.group.add(westOuterLiner);
    const eastOuterLiner = new THREE.Mesh(new THREE.BoxGeometry(0.04, floorH - 0.04, corrMinZ - minZ - 0.28), stairPlasterMat);
    eastOuterLiner.position.set(maxX - extThick * 0.5 - 0.025, y0 + floorH * 0.5, (minZ + corrMinZ) * 0.5);
    builder.group.add(eastOuterLiner);

    if (isDetailed) {
      // Bright suspended acoustic ceiling soffit across corridor & elevator lobby (NO muddy brown ceiling!)
      const ceilCorridor = new THREE.Mesh(
        new THREE.PlaneGeometry(barLen - 0.4, corrMaxZ - corrMinZ + 0.1),
        ceilingMat,
      );
      ceilCorridor.rotation.x = Math.PI * 0.5;
      ceilCorridor.position.set((minX + maxX) * 0.5, y1 - 0.2, (corrMinZ + corrMaxZ) * 0.5);
      builder.group.add(ceilCorridor);

      const ceilLobby = new THREE.Mesh(
        new THREE.PlaneGeometry(elevSpan.w - 0.16, corrMinZ - minZ - 0.2),
        ceilingMat,
      );
      ceilLobby.rotation.x = Math.PI * 0.5;
      ceilLobby.position.set((elevSpan.x0 + elevSpan.x1) * 0.5, y1 - 0.2, lobbyMidZ);
      builder.group.add(ceilLobby);

      // Polished lobby floor inlay mat so elevator lobby looks cleanly delineated
      const lobbyInlay = new THREE.Mesh(
        new THREE.BoxGeometry(elevSpan.w - 0.3, 0.02, corrMinZ - minZ - 0.35),
        lobbyFloorMat,
      );
      lobbyInlay.position.set((elevSpan.x0 + elevSpan.x1) * 0.5, y0 + 0.012, lobbyMidZ);
      lobbyInlay.receiveShadow = true;
      builder.group.add(lobbyInlay);

      // North row bays
      for (let i = 0; i < northSpans.length; i++) {
        const { bay, x0, x1, w } = northSpans[i];

        // Partition wall on west side of bay `i` — note: bay 2 (`network room`) is the EAST wall of the elevator lobby!
        if (i > 0) {
          if (i === 2) {
            // East wall of elevator lobby: cut a REAL walk-in shaft opening behind the left rideable elevator!
            const wallLen = corrMinZ - (minZ + 0.14);
            const activeLocalZ = activeElevZ - (minZ + 0.14);
            builder.addWallWithOpenings(
              [x0, minZ + 0.14],
              [x0, corrMinZ],
              y0,
              y1,
              intThick,
              ANIME_PALETTE.interiorWall,
              [
                {
                  start: Math.max(0.2, activeLocalZ - 0.58),
                  end: Math.min(wallLen - 0.2, activeLocalZ + 0.58),
                  bottom: 0,
                  top: 2.12,
                  kind: 'door',
                },
              ],
              wainscotWallMat,
            );
          } else {
            builder.addWallWithOpenings(
              [x0, minZ + 0.14],
              [x0, corrMinZ],
              y0,
              y1,
              intThick,
              ANIME_PALETTE.interiorWall,
              [],
              wainscotWallMat,
            );
          }
        }

        const doorW =
          bay.kind === 'elevator_lobby'
            ? Math.min(2.6, w * 0.68)
            : bay.kind === 'stair_west' || bay.kind === 'stair_east'
              ? Math.min(1.65, w * 0.46)
              : bay.kind === 'washroom'
                ? 1.5
                : 1.05;
        const doorOff = (w - doorW) * 0.5;
        builder.addWallWithOpenings(
          [x0, corrMinZ],
          [x1, corrMinZ],
          y0,
          y1,
          intThick,
          ANIME_PALETTE.interiorWall,
          [{ start: doorOff, end: doorOff + doorW, bottom: 0, top: 2.22, kind: 'door' }],
          wainscotWallMat,
        );

        const roomCode = bay.suffix != null ? `${floorNum}${String(bay.suffix).padStart(2, '0')}` : bay.label ?? '';
        if (bay.kind === 'dorm') {
          const isPlayerRoom = f === floors - 1 && bay.suffix === 14;
          builder.addDormRoomFurniture(x0 + 0.12, x1 - 0.12, minZ + 0.2, corrMinZ - 0.12, y0, isPlayerRoom);
          // High-poly Blender wooden doorframe + inward-swung door leaf + smart card lock!
          dormDoorTransforms.push({ pos: [(x0 + x1) * 0.5, y0, corrMinZ], rotY: 0, scale: 1.0 });
          if (f === floors - 1 || (f === 0 && i % 2 === 0)) {
            builder.addRoomSign((x0 + x1) * 0.5, y0 + 2.68, corrMinZ + 0.28, isPlayerRoom ? `${roomCode} 宿舍` : roomCode);
          }
        } else if (bay.kind === 'elevator_lobby') {
          // ─── HIGH-POLY BLENDER 5.3 DUAL STAINLESS ELEVATOR LOBBY! ───
          const portalModel = models?.get('elevator_portal');
          const elevX = x1 - 0.12;
          const elevZs = [activeElevZ, secondElevZ];

          elevZs.forEach((ez, eIdx) => {
            if (portalModel) {
              const portal = portalModel.clone(true);
              portal.position.set(elevX, y0, ez);
              portal.rotation.y = -Math.PI * 0.5; // Front (+Z) faces West (-X) into lobby!
              elevatorDynamicGroup.add(portal);

              // Register animated sliding door leaves for the active rideable left elevator (eIdx === 0)!
              if (eIdx === 0) {
                const leftNodes: Array<{ obj: THREE.Object3D; baseX: number }> = [];
                const rightNodes: Array<{ obj: THREE.Object3D; baseX: number }> = [];
                portal.traverse((ch) => {
                  if (ch instanceof THREE.Mesh && ch.name.includes('DoorLeafL')) {
                    leftNodes.push({ obj: ch, baseX: ch.position.x });
                  } else if (ch instanceof THREE.Mesh && ch.name.includes('DoorLeafR')) {
                    rightNodes.push({ obj: ch, baseX: ch.position.x });
                  }
                });
                doorPairs.set(floorNum, { floor: floorNum, leftNodes, rightNodes });
              }
            }

            // Crisp glowing digital LED floor readout mounted flush on the black acrylic header bezel!
            const ledPlaque = createLedFloorPlaque(floorNum);
            ledPlaque.position.set(elevX - 0.16, y0 + 2.34, ez);
            ledPlaque.rotation.y = -Math.PI * 0.5;
            elevatorDynamicGroup.add(ledPlaque);
          });

          // Framed safety & floor noticeboard cleanly positioned between the two portals (clear of left call panel!)
          const notice = createNoticeBoardPlaque(floorNum);
          notice.position.set(x1 - 0.085, y0 + 1.66, lobbyMidZ + 0.14);
          notice.rotation.y = -Math.PI * 0.5;
          elevatorDynamicGroup.add(notice);

          // Framed 《中区六号楼 消防疏散示意图》 wall map mounted on the opposite West lobby wall!
          const evacBoard = createEvacuationMapPlaque(floorNum);
          evacBoard.position.set(x0 + 0.09, y0 + 1.54, lobbyMidZ);
          evacBoard.rotation.y = Math.PI * 0.5;
          elevatorDynamicGroup.add(evacBoard);

          // Crisp bright white aluminum inner window frame trim around the North lobby window
          const winTrim = new THREE.Mesh(
            new THREE.BoxGeometry(elevSpan.w - 0.8, 0.08, 0.24),
            materials.getToon(0xf2f4f8),
          );
          winTrim.position.set((x0 + x1) * 0.5, y0 + 0.94, minZ + 0.18);
          builder.group.add(winTrim);

          // Overhead Blender grille LED troffer + warm interior fill light in the elevator lobby!
          ledTransforms.push({ pos: [(x0 + x1) * 0.5, y1 - 0.2, lobbyMidZ], rotY: Math.PI * 0.5, scale: 1.05 });
          const lobbyFill = new THREE.PointLight(0xfff9ee, 1.45, 11.0, 1.4);
          lobbyFill.position.set((x0 + x1) * 0.5, y1 - 0.55, lobbyMidZ);
          elevatorDynamicGroup.add(lobbyFill);

          builder.addRoomSign((x0 + x1) * 0.5, y0 + 2.68, corrMinZ + 0.28, `${floorNum}F 电梯厅 [E]`, '#2b587d');
        } else if (bay.kind === 'washroom' || bay.kind === 'restroom' || bay.kind === 'shower') {
          if (f === floors - 1) {
            builder.addRoomSign((x0 + x1) * 0.5, y0 + 2.68, corrMinZ + 0.28, roomCode, '#3c6e68');
          }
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
            // USTC Stainless Hot-Water Dispenser tucked neatly right outside the washroom!
            dispenserTransforms.push({ pos: [x1 - 0.55, y0, corrMinZ + 0.34], rotY: 0, scale: 1.0 });
          }
        }
      }

      // Corridor Blender ceiling LED fixtures + high-poly glass-front red fire hydrant cabinets
      const corrMidZ = (corrMinZ + corrMaxZ) * 0.5;
      for (let lx = minX + 4.2; lx < maxX - 3.5; lx += 6.4) {
        ledTransforms.push({ pos: [lx, y1 - 0.2, corrMidZ], rotY: 0, scale: 1.0 });
      }
      for (const hx of [minX + barLen * 0.28, minX + barLen * 0.72]) {
        hydrantTransforms.push({ pos: [hx, y0 + 1.28, corrMinZ + 0.09], rotY: 0, scale: 1.05 });
      }

      // Green illuminated safety exit badges near both stairwells
      builder.addRoomSign(westStairSpan.x1 + 0.6, y0 + 2.55, corrMidZ, '← 安全出口', '#1f7a4c');
      builder.addRoomSign(eastStairSpan.x0 - 0.6, y0 + 2.55, corrMidZ, '安全出口 →', '#1f7a4c');

      // South row bays
      for (let i = 0; i < southSpans.length; i++) {
        const { bay, x0, x1, w } = southSpans[i];
        const isSecondConnectFoyer = isSecond && i === resolvedConnectIdx;
        if (i > 0) {
          builder.addWallWithOpenings(
            [x0, corrMaxZ],
            [x0, maxZ - 0.14],
            y0,
            y1,
            intThick,
            ANIME_PALETTE.interiorWall,
            [],
            wainscotWallMat,
          );
        }
        if (isSecondConnectFoyer) {
          // Open 2F connecting vestibule linking the West 3F Entry Pavilion 2F gallery directly into 6# 2F corridor!
          builder.addRoomSign((x0 + x1) * 0.5, y0 + 2.65, corrMaxZ - 0.25, '← 2F 连廊出入口（下矮楼楼梯出门）', '#2b6b4f');
          continue;
        }
        const doorW = bay.kind === 'study' ? 1.4 : 1.05;
        const doorOff = (w - doorW) * 0.5;
        builder.addWallWithOpenings(
          [x0, corrMaxZ],
          [x1, corrMaxZ],
          y0,
          y1,
          intThick,
          ANIME_PALETTE.interiorWall,
          [{ start: doorOff, end: doorOff + doorW, bottom: 0, top: 2.22, kind: 'door' }],
          wainscotWallMat,
        );

        const roomCode = bay.suffix != null ? `${floorNum}${String(bay.suffix).padStart(2, '0')}` : bay.label ?? '';
        if (bay.kind === 'dorm') {
          builder.addDormRoomFurniture(x0 + 0.12, x1 - 0.12, corrMaxZ + 0.12, maxZ - 0.2, y0, false);
          dormDoorTransforms.push({ pos: [(x0 + x1) * 0.5, y0, corrMaxZ], rotY: Math.PI, scale: 1.0 });
          if (f === floors - 1 && i % 2 === 0) {
            builder.addRoomSign((x0 + x1) * 0.5, y0 + 2.68, corrMaxZ - 0.28, roomCode);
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
      // Middle floors (3F-10F): enclose both stairwell shafts cleanly + corridor walls so looking down stairs has ZERO gaps!
      builder.addWallWithOpenings([westStairSpan.x1, minZ + 0.14], [westStairSpan.x1, corrMinZ], y0, y1, intThick, ANIME_PALETTE.interiorWall, [], wainscotWallMat);
      builder.addWallWithOpenings([eastStairSpan.x0, minZ + 0.14], [eastStairSpan.x0, corrMinZ], y0, y1, intThick, ANIME_PALETTE.interiorWall, [], wainscotWallMat);
      for (const sp of [westStairSpan, eastStairSpan]) {
        const sDoorW = Math.min(1.65, sp.w * 0.46);
        const sOff = (sp.w - sDoorW) * 0.5;
        builder.addWallWithOpenings(
          [sp.x0, corrMinZ],
          [sp.x1, corrMinZ],
          y0,
          y1,
          intThick,
          ANIME_PALETTE.interiorWall,
          [{ start: sOff, end: sOff + sDoorW, bottom: 0, top: 2.22, kind: 'door' }],
          wainscotWallMat,
        );
      }
      builder.addWallWithOpenings([westStairSpan.x1, corrMinZ], [eastStairSpan.x0, corrMinZ], y0, y1, intThick, ANIME_PALETTE.interiorWall, [
        { start: 0.4, end: elevSpan.w - 0.4, bottom: 0, top: 2.25, kind: 'door' },
      ]);
      builder.addWallWithOpenings([minX, corrMaxZ], [maxX, corrMaxZ], y0, y1, intThick, ANIME_PALETTE.interiorWall);
    }
  }

  // Roof slab + anime parapet trim
  const roofY = baseY + floors * floorH;
  builder.addRectSlab(minX - 0.25, maxX + 0.25, minZ - 0.25, maxZ + 0.25, roofY + 0.28, 0.3, ANIME_PALETTE.roofTerracotta);

  // =========================================================================
  // REAL-PHOTO WALKABLE WEST 3F BUTTER-YELLOW ENTRY PAVILION (OSM way/1135310373!)
  // Matches user's real photo & exact circulation:
  //   Street -> West 1F Glass Entry & Turnstiles -> Wide Grand Interior Staircase (1F->2F)
  //   -> Sunlit 2F Glass-Curtain Gallery -> North 2F Portal straight into Mid Dorm 6# 2F!
  // =========================================================================
  {
    const pavW = pavX1 - pavX0;
    const pavLen = pavZ1 - pavZ0;
    const pavMidZ = (pavZ0 + pavZ1) * 0.5;
    const y1F = baseY;
    const y2F = baseY + floorH;
    const yRoof = baseY + 10.4;
    const butterCol = 0xecd28f;
    const butterTrimCol = 0xdfc178;
    const charcoalCol = 0x343d48;

    // Buried plinth foundation skirt under the entry pavilion
    builder.addFoundationSkirt(
      [
        [pavX0, pavZ0],
        [pavX1, pavZ0],
        [pavX1, pavZ1],
        [pavX0, pavZ1],
      ],
      y1F,
      5.0,
      0x8b8479,
    );

    // 1F Full ceramic-tiled entry lobby floor
    builder.addRectSlab(pavX0, pavX1, pavZ0, pavZ1, y1F, 0.26, ANIME_PALETTE.interiorCorridor, undefined, tileFloorMat);

    // Grand interior 1F->2F staircase inside the pavilion (centered horizontally, ascending South -> North!)
    const gStairW = 3.2;
    const gStairX0 = pavX0 + pavW * 0.5 - gStairW * 0.5;
    const gStairX1 = gStairX0 + gStairW;
    const gStairStartZ = pavMidZ + 5.2; // Start near South half of 1F foyer (leaves spacious front lobby!)
    const gStairEndZ = pavMidZ - 1.2;   // Arrive at 2F North gallery (6.4m gentle horizontal run for 3.1m rise!)
    const gSteps = 18;
    const gStepH = floorH / gSteps;
    const gStepD = (gStairStartZ - gStairEndZ) / gSteps;
    for (let s = 0; s < gSteps; s++) {
      const topY = y1F + (s + 1) * gStepH;
      const sz = gStairStartZ - (s + 0.5) * gStepD;
      const tread = new THREE.Mesh(
        new THREE.BoxGeometry(gStairW, gStepH + 0.08, gStepD + 0.04),
        materials.getToon(0xdcd4c6),
      );
      tread.position.set((gStairX0 + gStairX1) * 0.5, topY - (gStepH + 0.08) * 0.5, sz);
      tread.receiveShadow = true;
      tread.castShadow = true;
      materials.addOutline(tread, 30, materials.inkSoftColor);
      builder.group.add(tread);
      physics.addBoxCollider(
        (gStairX0 + gStairX1) * 0.5,
        topY - (gStepH + 0.08) * 0.5,
        sz,
        gStairW * 0.5,
        (gStepH + 0.08) * 0.5,
        (gStepD + 0.04) * 0.5,
      );
    }
    // Sloped wooden handrails flanking the grand 1F->2F pavilion staircase
    const gRun = gStairStartZ - gStairEndZ;
    const gLen = Math.hypot(gRun, floorH);
    const gAng = Math.atan2(floorH, gRun);
    for (const rx of [gStairX0 + 0.06, gStairX1 - 0.06]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, gLen + 0.1), materials.getToon(0x6e4b34));
      rail.position.set(rx, y1F + floorH * 0.5 + 0.92, (gStairStartZ + gStairEndZ) * 0.5);
      rail.rotation.x = gAng;
      builder.group.add(rail);
      for (let p = 0; p <= 4; p++) {
        const t = p / 4;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.92, 0.06), materials.getToon(0xe6dfd2));
        post.position.set(rx, y1F + floorH * t + 0.46, gStairStartZ - gRun * t);
        builder.group.add(post);
      }
    }

    // 2F Sunlit Gallery Floor Slab with clean rectangular opening directly over the grand 1F->2F staircase!
    builder.addRectSlab(
      pavX0,
      pavX1,
      pavZ0,
      pavZ1,
      y2F,
      slabThick,
      ANIME_PALETTE.interiorFloor,
      {
        minX: gStairX0 - 0.05,
        maxX: gStairX1 + 0.05,
        minZ: gStairEndZ,
        maxZ: gStairStartZ + 0.35,
      },
      tileFloorMat,
    );
    // Protective 2F balustrades around the West, East, and South edges of the grand stair atrium opening!
    builder.addStairTopGuardRail(gStairX0 - 0.06, gStairX1 + 0.06, gStairStartZ + 0.36, y2F);
    for (const sideX of [gStairX0 - 0.06, gStairX1 + 0.06]) {
      const sideLen = gStairStartZ + 0.36 - gStairEndZ;
      const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, sideLen), materials.getToon(0x6e4b34));
      sideRail.position.set(sideX, y2F + 1.0, (gStairStartZ + 0.36 + gStairEndZ) * 0.5);
      builder.group.add(sideRail);
      const sideGlass = new THREE.Mesh(
        new THREE.BoxGeometry(0.04, 0.94, sideLen),
        materials.getToon(0x7fb4d0, { transparent: true, opacity: 0.45, doubleSide: true }),
      );
      sideGlass.position.set(sideX, y2F + 0.48, (gStairStartZ + 0.36 + gStairEndZ) * 0.5);
      builder.group.add(sideGlass);
      physics.addBoxCollider(sideX, y2F + 0.5, (gStairStartZ + 0.36 + gStairEndZ) * 0.5, 0.08, 0.5, sideLen * 0.5);
    }

    // 1F Exterior Walls of Pavilion:
    //  - West entrance frontage (x = pavX0): wide open 3.8m glass-door entry + granite steps + twin side ramps!
    const westDoorStart = pavLen * 0.5 - 1.9;
    const westDoorEnd = pavLen * 0.5 + 1.9;
    builder.addWallWithOpenings([pavX0, pavZ0], [pavX0, pavZ1], y1F, y2F, extThick, butterCol, [
      { start: 2.0, end: westDoorStart - 1.6, bottom: 0.45, top: 2.6, kind: 'window' },
      { start: westDoorStart, end: westDoorEnd, bottom: 0, top: 2.65, kind: 'door' },
      { start: westDoorEnd + 1.6, end: pavLen - 2.0, bottom: 0.45, top: 2.6, kind: 'window' },
    ]);
    // Granite entrance steps + twin dark side bike/wheelchair ramps matching user's real photo!
    builder.addEntranceSteps(pavX0, pavMidZ, -1, 0, Math.PI * 0.5, 4.4, y1F, 0.45);
    for (const rOff of [-2.45, 2.45]) {
      const ramp = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.24, 0.56), materials.getToon(0x3a434f));
      ramp.position.set(pavX0 - 0.78, y1F - 0.14, pavMidZ + rOff);
      ramp.rotation.z = 0.24;
      builder.group.add(ramp);
    }
    // 1F East wall (facing courtyard with large windows) & 1F South wall (flush against Mid Dorm 5)
    builder.addWallWithOpenings(
      [pavX1, pavZ0],
      [pavX1, pavZ1],
      y1F,
      y2F,
      extThick,
      butterCol,
      BlueprintBuilder.makeFacadeWindows(pavLen, floorH, 0.65, 0.45),
    );
    builder.addWallWithOpenings([pavX0, pavZ1], [pavX1, pavZ1], y1F, y2F, extThick, butterCol, []);

    // Entrance turnstile gates inside 1F lobby (decorative open pass-through flanks!)
    for (const tz of [-1.25, 1.25]) {
      const gateBox = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.96, 0.24), materials.getToon(0xd0d7df));
      gateBox.position.set(pavX0 + 2.2, y1F + 0.48, pavMidZ + tz);
      materials.addOutline(gateBox, 26);
      builder.group.add(gateBox);
    }

    // 2F-3F Iconic Double-Height Gridded Glass Curtain Wall + Vertical Butter-Yellow Piers + Dark Lattice Screens!
    const curBot = y2F + 0.15;
    const curTop = yRoof - 1.15;
    const curH = curTop - curBot;
    // West & East double-height curtain facades
    for (const sideX of [pavX0, pavX1]) {
      builder.addWallWithOpenings([sideX, pavZ0], [sideX, pavZ1], y2F, yRoof, extThick, butterCol, [
        { start: 5.2, end: pavLen - 5.2, bottom: 0.25, top: yRoof - y2F - 1.25, kind: 'window' },
      ]);
      // Crisp dark-charcoal grid mullions across the giant 2F-3F glass curtain wall (matching real photo!)
      const gStart = pavZ0 + 5.2;
      const gEnd = pavZ1 - 5.2;
      const gSpan = gEnd - gStart;
      const outX = sideX === pavX0 ? sideX - 0.14 : sideX + 0.14;
      for (let m = 1; m < 10; m++) {
        const mz = gStart + (gSpan * m) / 10;
        const vMull = new THREE.Mesh(new THREE.BoxGeometry(0.10, curH, 0.08), materials.getToon(charcoalCol));
        vMull.position.set(outX, curBot + curH * 0.5, mz);
        builder.group.add(vMull);
      }
      for (let r = 1; r <= 3; r++) {
        const my = curBot + (curH * r) / 4;
        const hMull = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.08, gSpan), materials.getToon(charcoalCol));
        hMull.position.set(outX, my, (gStart + gEnd) * 0.5);
        builder.group.add(hMull);
      }
      // Flanking vertical butter-yellow stone fins & dark steel decorative lattice screens on left & right!
      for (const fz of [pavZ0 + 1.4, pavZ0 + 3.2, pavZ0 + 4.9, pavZ1 - 4.9, pavZ1 - 3.2, pavZ1 - 1.4]) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.55, yRoof - y1F - 0.5, 0.42), materials.getToon(butterTrimCol));
        fin.position.set(sideX + (sideX === pavX0 ? -0.22 : 0.22), y1F + (yRoof - y1F) * 0.5, fz);
        materials.addOutline(fin, 26);
        builder.group.add(fin);
      }
      for (const lz of [pavZ0 + 2.3, pavZ1 - 2.3]) {
        const lat = new THREE.Mesh(new THREE.BoxGeometry(0.14, curH + 1.4, 1.35), materials.getToon(0x4b535e));
        lat.position.set(sideX + (sideX === pavX0 ? -0.28 : 0.28), curBot + curH * 0.5, lz);
        builder.group.add(lat);
      }
    }
    // 2F-3F South closing wall against 5#
    builder.addWallWithOpenings([pavX0, pavZ1], [pavX1, pavZ1], y2F, yRoof, extThick, butterCol, []);

    // Crisp flat waterproof roof slab + dark slate parapet trim at yRoof
    builder.addRectSlab(pavX0 - 0.3, pavX1 + 0.3, pavZ0 - 0.1, pavZ1 + 0.3, yRoof, 0.34, 0x445360);
    // Warm ceiling grid + LEDs inside 1F & 2F pavilion atrium
    ledTransforms.push(
      { pos: [(pavX0 + pavX1) * 0.5, y2F - 0.18, pavMidZ + 8.5], rotY: Math.PI * 0.5, scale: 1.0 },
      { pos: [(pavX0 + pavX1) * 0.5, yRoof - 0.45, pavZ0 + 4.5], rotY: Math.PI * 0.5, scale: 1.1 },
      { pos: [(pavX0 + pavX1) * 0.5, yRoof - 0.45, pavMidZ], rotY: Math.PI * 0.5, scale: 1.1 },
    );

    // Real-photo West Frontage Calligraphy Frieze ("創 寰 宇 學 府   育 天 下 英 才") & Lintel ("5/6号楼   出入口   5/6号楼")!
    const topFrieze = makeWallPlaque(
      15.5,
      1.25,
      (ctx, cw, ch) => {
        ctx.clearRect(0, 0, cw, ch);
        ctx.fillStyle = '#2b241d';
        ctx.font = 'bold 64px "STKaiti", "KaiTi", "Microsoft YaHei", serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('創 寰 宇 學 府   育 天 下 英 才', cw * 0.5, ch * 0.54);
      },
      1024,
      112,
    );
    topFrieze.position.set(pavX0 - 0.24, yRoof - 0.62, pavMidZ);
    topFrieze.rotation.y = -Math.PI * 0.5;
    builder.group.add(topFrieze);

    const lintelSign = makeWallPlaque(
      7.6,
      0.85,
      (ctx, cw, ch) => {
        ctx.clearRect(0, 0, cw, ch);
        ctx.fillStyle = '#241e18';
        ctx.font = 'bold 54px "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('5/6号楼   出入口   5/6号楼', cw * 0.5, ch * 0.54);
      },
      768,
      96,
    );
    lintelSign.position.set(pavX0 - 0.22, y2F - 0.16, pavMidZ);
    lintelSign.rotation.y = -Math.PI * 0.5;
    builder.group.add(lintelSign);

    // Clear interior directional guide signs inside 1F lobby & 2F gallery (shared 5#/6# connector!)
    builder.addRoomSign((pavX0 + pavX1) * 0.5, y1F + 2.45, gStairStartZ + 0.5, '↑ 上二楼直通 5#/6# 宿舍区', '#2b587d');
    builder.addRoomSign(connectDoorCx, y2F + 2.65, pavZ0 + 0.45, '中区六号楼 2F 宿舍连廊入口 ↑', '#2b6b4f');
    builder.addRoomSign((pavX0 + pavX1) * 0.5, y2F + 2.65, pavZ1 - 0.55, '↓ 中区五号楼 2F 宿舍连廊', '#2b6b4f');
  }

  // Finalize static walls/slabs/desks/lofts FIRST so animated elevator cabin & doors stay independent!
  builder.finalize();

  // Add batched instanced Blender interior props (distance-culled when far outdoors!)
  const interiorPropsGroup = new THREE.Group();
  interiorPropsGroup.name = 'mid_dorm6_blender_interior_props';
  const doorModel = models?.get('dorm_door_unit');
  if (doorModel && dormDoorTransforms.length > 0) {
    interiorPropsGroup.add(ModelLoader.createInstancedFromGroup(doorModel, dormDoorTransforms));
  }
  const ledModel = models?.get('corridor_led_fixture');
  if (ledModel && ledTransforms.length > 0) {
    interiorPropsGroup.add(ModelLoader.createInstancedFromGroup(ledModel, ledTransforms));
  }
  const hydrantModel = models?.get('fire_hydrant_cabinet');
  if (hydrantModel && hydrantTransforms.length > 0) {
    interiorPropsGroup.add(ModelLoader.createInstancedFromGroup(hydrantModel, hydrantTransforms));
  }
  const dispModel = models?.get('water_dispenser_ustc');
  if (dispModel && dispenserTransforms.length > 0) {
    interiorPropsGroup.add(ModelLoader.createInstancedFromGroup(dispModel, dispenserTransforms));
  }
  interiorPropsGroup.userData.distanceCullCenter = [(minX + maxX) * 0.5, (minZ + maxZ) * 0.5];
  interiorPropsGroup.userData.distanceCullRadius = 115;
  builder.group.add(interiorPropsGroup);

  // ─── Live 3D Walk-In Blender Elevator Car inside the Shaft behind the Left Elevator! ───
  const cabinRoot = new THREE.Group();
  cabinRoot.name = 'mid_dorm6_elevator_cabin_car';
  const cabinModel = models?.get('elevator_cabin');
  if (cabinModel) {
    const cab = cabinModel.clone(true);
    cab.rotation.y = -Math.PI * 0.5; // Opening faces -X straight into the elevator lobby!
    cabinRoot.add(cab);
  }

  // Synchronized brushed-stainless INNER CAR SLIDING DOORS on the cabin's front (-X) opening
  // so riding past intermediate floors 3F-10F stays 100% enclosed inside the cabin!
  const carDoorMat = materials.getToon(0xc8d2dc);
  const carKickMat = materials.getToon(0x8e9aa8);
  const carSeamMat = materials.getToon(0x28303b);
  const makeCarDoorLeaf = (sideSign: -1 | 1) => {
    const leaf = new THREE.Group();
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.045, 2.16, 0.59), carDoorMat);
    panel.position.set(0, 1.12, 0);
    materials.addOutline(panel, 25);
    leaf.add(panel);
    const kick = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.22, 0.57), carKickMat);
    kick.position.set(0, 0.14, 0);
    leaf.add(kick);
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.056, 2.16, 0.02), carSeamMat);
    seam.position.set(0, 1.12, -sideSign * 0.295);
    leaf.add(seam);
    leaf.position.set(-0.82, 0, sideSign * 0.30);
    cabinRoot.add(leaf);
    return leaf;
  };
  const carDoorL = makeCarDoorLeaf(-1);
  const carDoorR = makeCarDoorLeaf(1);
  // Inner top header closing gap above inner car doors up to cabin ceiling
  const carHeader = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 1.48), carDoorMat);
  carHeader.position.set(-0.82, 2.26, 0);
  cabinRoot.add(carHeader);

  // Subtle warm interior ceiling glow inside the elevator car (no shadow map cost!)
  const cabLight = new THREE.PointLight(0xfff4df, 1.45, 6.0, 1.5);
  cabLight.position.set(0, 2.08, 0);
  cabinRoot.add(cabLight);

  const cabinX = elevSpan.x1 + 0.96;
  const f11Y = baseY + (floors - 1) * floorH;
  cabinRoot.position.set(cabinX, f11Y, activeElevZ);
  elevatorDynamicGroup.add(cabinRoot);

  // Tag live elevator portals + cabin for automatic distance culling when player is far outside Mid Dorm 6
  elevatorDynamicGroup.userData.distanceCullCenter = [(minX + maxX) * 0.5, (minZ + maxZ) * 0.5];
  elevatorDynamicGroup.userData.distanceCullRadius = 115;
  builder.group.add(elevatorDynamicGroup);

  const setDoorOpenAmount = (floor: number, amount01: number) => {
    const pair = doorPairs.get(floor);
    if (!pair) return;
    const slide = THREE.MathUtils.clamp(amount01, 0, 1) * 0.54;
    for (const n of pair.leftNodes) n.obj.position.x = n.baseX - slide;
    for (const n of pair.rightNodes) n.obj.position.x = n.baseX + slide;
  };

  const setCarDoorOpenAmount = (amount01: number) => {
    const slide = THREE.MathUtils.clamp(amount01, 0, 1) * 0.54;
    carDoorL.position.z = -0.30 - slide;
    carDoorR.position.z = 0.30 + slide;
  };

  const setCabinY = (y: number) => {
    cabinRoot.position.y = y;
  };

  const spawnRoom1114: TeleportLocation = {
    id: 'mid_dorm6_1114',
    label: '中区六号楼 1114 宿舍（实景平面）',
    campus: 'mid',
    x: (room14Span.x0 + room14Span.x1) * 0.5,
    y: f11Y + 0.08,
    z: (minZ + corrMinZ) * 0.5 + 0.4,
    yaw: Math.PI,
    note: '按11层消防疏散图原位建模，含精模不锈钢电梯厅、可乘3D电梯轿厢、木门与瓷砖走廊',
  };

  const lobbyEntrance: TeleportLocation = {
    id: 'mid_dorm6_1f',
    label: '中区 5/6 号楼 矮楼出入口（1F→楼梯→2F连廊→6#2F）',
    campus: 'mid',
    x: pavX0 - 11.5,
    y: baseY + 0.18,
    z: (pavZ0 + pavZ1) * 0.5,
    yaw: -Math.PI * 0.5,
    note: '实景构造：1F留作他用，从西侧鹅黄矮楼进门→上大楼梯→2F玻璃连廊直通6# 2F与电梯厅',
  };

  const elevatorPos = new THREE.Vector3(
    (elevSpan.x0 + elevSpan.x1) * 0.5,
    baseY,
    lobbyMidZ,
  );

  return {
    group: builder.group,
    spawnRoom1114,
    lobbyEntrance,
    elevatorPos,
    elevatorCabinPosXZ: { x: cabinX, z: activeElevZ },
    elevatorLobbyStandXZ: { x: elevSpan.x1 - 1.55, z: activeElevZ },
    elevatorCabin: cabinRoot,
    setDoorOpenAmount,
    setCarDoorOpenAmount,
    setCabinY,
    accessibleFloors,
    floors,
    floorH,
    baseY,
  };
}
