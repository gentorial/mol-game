import * as THREE from 'three';
import type { BuildingInstance, TeleportLocation } from '@/types/world';
import type { TerrainSystem } from '@/world/TerrainSystem';

export interface ClassLevelSpec {
  index: number;
  id: string;
  title: string;
  courseName: string;
  subjectId: string;
  subtitle: string;
  startTeleportId: string;
  targetBuildingId: string;
  targetTeleportId: string;
  targetLabel: string;
  arrivalRadius: number;
  startTimeMinutes: number;
  deadlineMinutes: number;
  rewardProgress: number;
  difficultyScale: number;
}

export const CLASS_LEVELS: ClassLevelSpec[] = [
  {
    index: 0,
    id: 'lvl_1_mechanics',
    title: '第 1 节 · 早八力学课',
    courseName: '力学与理论力学',
    subjectId: 'mechanics',
    subtitle: '从宿舍惊醒！赶往西区第三教学楼 3A 教室签到',
    startTeleportId: 'mid_dorm6_1114',
    targetBuildingId: 'teach3a',
    targetTeleportId: 'teach3_south',
    targetLabel: '西区 · 第三教学楼 (3A)',
    arrivalRadius: 26,
    startTimeMinutes: 7 * 60 + 45,
    deadlineMinutes: 18 * 60 + 30,
    rewardProgress: 110,
    difficultyScale: 1.0,
  },
  {
    index: 1,
    id: 'lvl_2_math',
    title: '第 2 节 · 数学分析大课',
    courseName: '数学分析',
    subjectId: 'mathanalysis',
    subtitle: '穿越肥西路与金寨路下穿通道，前往东区第五教学楼',
    startTeleportId: 'teach3_south',
    targetBuildingId: 'teach5',
    targetTeleportId: 'teach5_south',
    targetLabel: '东区 · 第五教学楼 (五教)',
    arrivalRadius: 30,
    startTimeMinutes: 9 * 60 + 40,
    deadlineMinutes: 18 * 60 + 30,
    rewardProgress: 120,
    difficultyScale: 1.15,
  },
  {
    index: 2,
    id: 'lvl_3_em',
    title: '第 3 节 · 电磁学进阶',
    courseName: '电磁学',
    subjectId: 'electromagnetism',
    subtitle: '避开少院全科 4.3 巨佬膜的威压，准点冲进东区第二教学楼',
    startTeleportId: 'teach5_south',
    targetBuildingId: 'teach2',
    targetTeleportId: 'teach2_south',
    targetLabel: '东区 · 第二教学楼 (二教)',
    arrivalRadius: 28,
    startTimeMinutes: 13 * 60 + 25,
    deadlineMinutes: 18 * 60 + 30,
    rewardProgress: 130,
    difficultyScale: 1.3,
  },
  {
    index: 3,
    id: 'lvl_4_cs',
    title: '第 4 节 · 程序设计实验',
    courseName: '程序设计与计算思维',
    subjectId: 'programming',
    subtitle: '沿东区樱花道疾驰，前往老牌第一教学楼上机签到',
    startTeleportId: 'teach2_south',
    targetBuildingId: 'teach1',
    targetTeleportId: 'teach1_south',
    targetLabel: '东区 · 第一教学楼 (一教)',
    arrivalRadius: 28,
    startTimeMinutes: 15 * 60 + 10,
    deadlineMinutes: 18 * 60 + 30,
    rewardProgress: 140,
    difficultyScale: 1.45,
  },
  {
    index: 4,
    id: 'lvl_5_final',
    title: '第 5 节 · 傍晚全校体测与总评',
    courseName: '综合体能与全科考核',
    subjectId: 'linearalgebra',
    subtitle: '在太阳膜彻底完成日落膜拜前，赶回中区综合体育馆打卡！',
    startTeleportId: 'teach1_south',
    targetBuildingId: 'gym',
    targetTeleportId: 'mid_sports_complex',
    targetLabel: '中区 · 综合体育馆',
    arrivalRadius: 34,
    startTimeMinutes: 16 * 60 + 20,
    deadlineMinutes: 18 * 60 + 30,
    rewardProgress: 160,
    difficultyScale: 1.6,
  },
];

export interface ActiveQuestState {
  active: boolean;
  level: ClassLevelSpec | null;
  targetPos: THREE.Vector3;
  distanceM: number;
  inArrivalZone: boolean;
  sunsetWarning: boolean;
  latePenaltyApplied: boolean;
}

/**
 * Manages the USTC "赶课" Campaign Levels + 3D Golden Anime Waypoint Beacon.
 */
export class ClassScheduleSystem {
  readonly beaconGroup = new THREE.Group();
  private readonly beamMesh: THREE.Mesh;
  private readonly ringMesh: THREE.Mesh;
  private readonly diamondMesh: THREE.Mesh;

  private activeLevel: ClassLevelSpec | null = null;
  private readonly targetPos = new THREE.Vector3();
  private latePenaltyApplied = false;

  constructor(scene: THREE.Scene) {
    this.beaconGroup.name = 'quest-waypoint-beacon';

    // Golden rising vertical light beam (visible across campuses!)
    const beamGeo = new THREE.CylinderGeometry(1.4, 2.2, 72, 16, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.beamMesh = new THREE.Mesh(beamGeo, beamMat);
    this.beamMesh.position.y = 36;
    this.beaconGroup.add(this.beamMesh);

    // Pulsing ground arrival ring
    const ringGeo = new THREE.RingGeometry(2.6, 3.5, 32);
    ringGeo.rotateX(-Math.PI * 0.5);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffb703,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ringMesh = new THREE.Mesh(ringGeo, ringMat);
    this.ringMesh.position.y = 0.22;
    this.beaconGroup.add(this.ringMesh);

    // Floating rotating golden quest diamond
    const diaGeo = new THREE.OctahedronGeometry(1.15, 0);
    const diaMat = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      wireframe: false,
      transparent: true,
      opacity: 0.92,
    });
    this.diamondMesh = new THREE.Mesh(diaGeo, diaMat);
    this.diamondMesh.position.y = 5.4;
    this.beaconGroup.add(this.diamondMesh);

    this.beaconGroup.visible = false;
    scene.add(this.beaconGroup);
  }

  startLevel(
    levelIndex: number,
    buildings: BuildingInstance[],
    teleports: TeleportLocation[],
    terrain: TerrainSystem,
  ): ClassLevelSpec {
    const spec = CLASS_LEVELS[Math.max(0, Math.min(CLASS_LEVELS.length - 1, levelIndex))];
    this.activeLevel = spec;
    this.latePenaltyApplied = false;

    const tp = teleports.find((t) => t.id === spec.targetTeleportId);
    const b = buildings.find((x) => x.id === spec.targetBuildingId);
    if (tp) {
      this.targetPos.set(tp.x, terrain.heightAt(tp.x, tp.z), tp.z);
    } else if (b) {
      this.targetPos.set(b.center.x, b.baseY, b.center.z);
    } else {
      this.targetPos.set(0, terrain.heightAt(0, 0), 0);
    }

    this.beaconGroup.position.copy(this.targetPos);
    this.beaconGroup.visible = true;
    return spec;
  }

  clearQuest(): void {
    this.activeLevel = null;
    this.beaconGroup.visible = false;
    this.latePenaltyApplied = false;
  }

  getActiveLevel(): ClassLevelSpec | null {
    return this.activeLevel;
  }

  getTargetPos(): THREE.Vector3 {
    return this.targetPos;
  }

  markLatePenaltyApplied(): void {
    this.latePenaltyApplied = true;
  }

  update(dt: number, elapsed: number, playerPos: THREE.Vector3, timeMinutes: number): ActiveQuestState {
    if (!this.activeLevel) {
      return {
        active: false,
        level: null,
        targetPos: this.targetPos,
        distanceM: 0,
        inArrivalZone: false,
        sunsetWarning: false,
        latePenaltyApplied: false,
      };
    }

    // Animate beacon
    this.diamondMesh.rotation.y += dt * 1.8;
    this.diamondMesh.position.y = 5.2 + Math.sin(elapsed * 2.8) * 0.65;
    const pulse = 1 + Math.sin(elapsed * 3.4) * 0.14;
    this.ringMesh.scale.set(pulse, 1, pulse);
    this.beamMesh.rotation.y += dt * 0.4;

    const dist = Math.hypot(playerPos.x - this.targetPos.x, playerPos.z - this.targetPos.z);
    const inZone = dist <= this.activeLevel.arrivalRadius;
    const sunsetWarning = timeMinutes >= this.activeLevel.deadlineMinutes - 45;

    return {
      active: true,
      level: this.activeLevel,
      targetPos: this.targetPos,
      distanceM: Math.round(dist),
      inArrivalZone: inZone,
      sunsetWarning,
      latePenaltyApplied: this.latePenaltyApplied,
    };
  }
}
