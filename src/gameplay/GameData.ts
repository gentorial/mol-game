export const GPA_VALUES = [1, 1.3, 1.5, 1.7, 2, 2.3, 2.7, 3, 3.3, 3.7, 4, 4.3] as const;

export function gpaIndex(value: number): number {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < GPA_VALUES.length; i++) {
    const d = Math.abs(GPA_VALUES[i] - value);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

export function snapGpa(value: number): number {
  return GPA_VALUES[gpaIndex(value)];
}

export function gpaRankName(value: number): string {
  const names = [
    '膜新', '膜新', '膜初级', '膜初级', '膜中级', '膜中级',
    '膜高级', '膜高级', '膜大佬', '膜大佬', '巨佬', '巨佬',
  ];
  return names[gpaIndex(value)] ?? '膜新';
}

export interface DeptSpec {
  id: string;
  name: string;
  full: string;
  color: string;
  hex: number;
  icon: string;
  bonusSubjects: string[];
  motto: string;
}

export const DEPTS: Record<string, DeptSpec> = {
  math: {
    id: 'math',
    name: '数院',
    full: '数学科学学院',
    color: '#c86b98',
    hex: 0xc86b98,
    icon: '∑',
    bonusSubjects: ['mathanalysis', 'linearalgebra'],
    motto: '数分线代学习速率 +45%',
  },
  physics: {
    id: 'physics',
    name: '物院',
    full: '物理学院',
    color: '#4f7fc9',
    hex: 0x4f7fc9,
    icon: 'Φ',
    bonusSubjects: ['mechanics', 'electromagnetism'],
    motto: '力学电磁学习速率 +45%',
  },
  chem: {
    id: 'chem',
    name: '化院',
    full: '化学与材料科学学院',
    color: '#4fae7a',
    hex: 0x4fae7a,
    icon: '⚗',
    bonusSubjects: ['chemistry'],
    motto: '无机化学学习速率 +50%',
  },
  info: {
    id: 'info',
    name: '信院',
    full: '信息科学技术学院',
    color: '#8a6bc9',
    hex: 0x8a6bc9,
    icon: '⌘',
    bonusSubjects: ['programming'],
    motto: '程设护盾学习速率 +50%',
  },
  bio: {
    id: 'bio',
    name: '生院',
    full: '生命科学学院',
    color: '#3fa88f',
    hex: 0x3fa88f,
    icon: '✿',
    bonusSubjects: ['biology'],
    motto: '生安感染学习速率 +50%',
  },
  shaopin: {
    id: 'shaopin',
    name: '少院',
    full: '少年班学院',
    color: '#e0a03f',
    hex: 0xe0a03f,
    icon: '★',
    bonusSubjects: ['mathanalysis', 'mechanics', 'programming'],
    motto: '全科均衡加速 +22%',
  },
};

export const SHIRT_COLOR_PRESETS = [
  { id: 'ustc_blue', label: '科大蓝', hex: '#3b73c4' },
  { id: 'sakura_pink', label: '樱花粉', hex: '#e07b9a' },
  { id: 'cream_white', label: '象牙白', hex: '#f2ece1' },
  { id: 'forest_mint', label: '松林绿', hex: '#499e78' },
  { id: 'sunset_orange', label: '落日橙', hex: '#e08443' },
  { id: 'ink_navy', label: '墨水靛', hex: '#2e3c56' },
] as const;

export const BACKPACK_COLOR_PRESETS = [
  { id: 'amber', label: '暖棕书包', hex: '#c88446' },
  { id: 'sky', label: '晴空书包', hex: '#5496d8' },
  { id: 'berry', label: '莓红书包', hex: '#c6586e' },
  { id: 'slate', label: '深灰极客', hex: '#465164' },
  { id: 'olive', label: '军绿户外', hex: '#5a7d56' },
] as const;

export const START_DORM_PRESETS = [
  { id: 'mid_dorm6_1114', label: '中区 6# 1114', campus: '中校区', desc: '中校区' },
  { id: 'teach3_south', label: '西区宿舍', campus: '西校区', desc: '西校区' },
  { id: 'east_library_tp', label: '东区宿舍', campus: '东校区', desc: '东校区' },
] as const;

export interface SubjectSpec {
  id: string;
  name: string;
  short: string;
  dept: string;
  credits: number;
  icon: string;
  color: string;
  hex: number;
  skillName: string;
  secondaryName?: string;
  hasSecondary37?: boolean;
  baseStaminaCost: number;
  cooldownSec: number;
  dependencies: Array<{ id: string; weight: number }>;
  description: string;
}

export const SUBJECTS: SubjectSpec[] = [
  {
    id: 'mathanalysis',
    name: '数学分析',
    short: '数分',
    dept: 'math',
    credits: 6,
    icon: '∫',
    color: '#4f7fc9',
    hex: 0x4f7fc9,
    skillName: '数列弹幕',
    secondaryName: '3.7 坐标系缩小',
    hasSecondary37: true,
    baseStaminaCost: 5,
    cooldownSec: 0.42,
    dependencies: [],
    description: '发射随机数列 a0..an 弹幕；GPA≥3.7 按 [R] 立垂直坐标系按 f(x)→0 缩小膜。',
  },
  {
    id: 'linearalgebra',
    name: '线性代数',
    short: '线代',
    dept: 'math',
    credits: 3,
    icon: '⊞',
    color: '#6a5acd',
    hex: 0x6a5acd,
    skillName: '线性变换',
    baseStaminaCost: 10,
    cooldownSec: 2.0,
    dependencies: [{ id: 'mathanalysis', weight: 0.55 }],
    description: '对前方正方体区域做视野驱动的线性压缩/剪切变换，冻结区域内所有膜并造成伤害。',
  },
  {
    id: 'mechanics',
    name: '力学与理论力学',
    short: '力学',
    dept: 'physics',
    credits: 5,
    icon: '⚙',
    color: '#c56b3f',
    hex: 0xc56b3f,
    skillName: '刚体投掷',
    secondaryName: '3.7 径向斥力波',
    hasSecondary37: true,
    baseStaminaCost: 6,
    cooldownSec: 0.45,
    dependencies: [
      { id: 'mathanalysis', weight: 0.7 },
      { id: 'linearalgebra', weight: 0.15 },
    ],
    description: '召唤可攀爬、可撞击膜的实体物理刚体；GPA≥3.7 按 [R] 释放径向斥力冲击。',
  },
  {
    id: 'electromagnetism',
    name: '电磁学',
    short: '电磁',
    dept: 'physics',
    credits: 4,
    icon: '⚡',
    color: '#3f8fc5',
    hex: 0x3f8fc5,
    skillName: '惯性漂浮',
    secondaryName: '3.7 洛伦兹偏转场',
    hasSecondary37: true,
    baseStaminaCost: 7,
    cooldownSec: 0.6,
    dependencies: [
      { id: 'mathanalysis', weight: 0.6 },
      { id: 'linearalgebra', weight: 0.1 },
    ],
    description: '开启低重力惯性浮空滑行；GPA≥3.7 按 [R] 开启蓝色偏转力场弹开跳起或漂浮的膜。',
  },
  {
    id: 'chemistry',
    name: '无机化学',
    short: '无机',
    dept: 'chem',
    credits: 4,
    icon: '⚗',
    color: '#4fae7a',
    hex: 0x4fae7a,
    skillName: '冷热扇区',
    secondaryName: '切换 加热/制冷',
    baseStaminaCost: 8,
    cooldownSec: 0.95,
    dependencies: [{ id: 'mathanalysis', weight: 0.3 }],
    description: '加热使膜变红膨胀上浮，制冷使膜变蓝缩小迟缓；按 [R] 切换冷热模式。',
  },
  {
    id: 'programming',
    name: '程序设计与计算思维',
    short: '程设',
    dept: 'info',
    credits: 3,
    icon: '⌘',
    color: '#5a6f9e',
    hex: 0x5a6f9e,
    skillName: '逻辑防火墙',
    baseStaminaCost: 9,
    cooldownSec: 1.0,
    dependencies: [
      { id: 'linearalgebra', weight: 0.5 },
      { id: 'mathanalysis', weight: 0.1 },
    ],
    description: '在前方展开六边形免疫护盾，格挡膜的技能与膜拜。',
  },
  {
    id: 'biology',
    name: '生物实验安全与防护',
    short: '生安',
    dept: 'bio',
    credits: 2,
    icon: '☣',
    color: '#67a353',
    hex: 0x67a353,
    skillName: '感染扩散',
    baseStaminaCost: 9,
    cooldownSec: 2.0,
    dependencies: [{ id: 'chemistry', weight: 0.55 }],
    description: '投掷感染扩散场，使膜持续掉血减速并互相传染。',
  },
  {
    id: 'novel',
    name: '小说',
    short: '小说',
    dept: 'shaopin',
    credits: 2,
    icon: '📖',
    color: '#c98f4f',
    hex: 0xc98f4f,
    skillName: '应急慢充',
    baseStaminaCost: 0,
    cooldownSec: 1.35,
    dependencies: [],
    description: '应急翻页回蓝，看小说时移速降低，连续翻页效率衰减。',
  },
];

export const BASE_MAX_STAMINA = 100;
export const CAT_OVERCHARGE_STAMINA = 200;
export const NOVEL_MOVE_SPEED_MULT = 0.62;

/**
 * Computes 《小说》 emergency stamina recovery efficiency with BOTH GPA penalty
 * and continuous rapid-flip diminishing returns (`fatigueStack` >= 0).
 */
export function calcNovelRecovery(
  weightedGpa: number,
  fatigueStack = 0,
): { burst: number; passiveBonus: number; gpaMult: number; fatigueMult: number; efficiencyPct: number } {
  const gpaMult = Math.max(0.22, 1.22 - (weightedGpa - 1.0) * 0.30);
  const clampedFatigue = Math.max(0, fatigueStack);
  const fatigueMult = Math.max(0.2, 1 / (1 + clampedFatigue * 0.55));
  const burst = Math.max(1, Math.round(7.5 * gpaMult * fatigueMult));
  const passiveBonus = Number((2.2 * gpaMult * fatigueMult).toFixed(3));
  const efficiencyPct = Math.round(fatigueMult * 100);
  return { burst, passiveBonus, gpaMult, fatigueMult, efficiencyPct };
}

/**
 * Natural stamina regeneration per second (clamped to BASE_MAX_STAMINA by caller):
 *  - Base moving regen: 1.8/s (halved to 0.9/s when <20%)
 *  - Standing still doubles base regen (3.6/s)
 *  - Holding 《小说》 adds modest emergency passive regen scaled by GPA & fatigue
 */
export function calcNaturalStaminaRegen(
  currentStamina: number,
  moving: boolean,
  readingNovel: boolean,
  weightedGpa: number,
  novelFatigue = 0,
): number {
  let regen = currentStamina < 20 ? 0.9 : 1.8;
  if (!moving) regen *= 2.0;
  if (readingNovel) {
    regen += calcNovelRecovery(weightedGpa, novelFatigue).passiveBonus;
  }
  return Number(regen.toFixed(3));
}

// ─── 7-Textbook GPA Evolution & Combat Balance Curves ────────────────────────

export function gpaTierNorm(subGpa: number): number {
  return Math.max(0, Math.min(1, (subGpa - 1.0) / 3.3));
}

export function calcMechanicsEvolution(subGpa: number) {
  const n = gpaTierNorm(subGpa);
  const s37 = Math.max(0, subGpa - 3.7);
  return {
    mass: Number((1.0 + n * 2.2).toFixed(2)),
    blockScale: Number((0.85 + n * 0.72).toFixed(2)),
    launchSpeed: Number((10.5 + n * 12.5).toFixed(2)),
    pierceCount: subGpa >= 4.0 ? 2 : subGpa >= 3.0 ? 1 : 0,
    armorBreak: subGpa >= 3.0,
    tier: subGpa >= 3.7 ? 3 : subGpa >= 3.0 ? 2 : 1,
    shockRadius: Number((13.0 + s37 * 8.0).toFixed(2)),
    shockDamage: Math.round(42 + s37 * 38),
    shockForce: Number((22 + s37 * 14).toFixed(1)),
    shockCooldown: 3.6,
  };
}

/** True kinetic energy damage curve (E_k proportional to m * v^2) so higher Mechanics GPA hits drastically harder! */
export function calcMechanicsKineticDamage(mass: number, speed: number): number {
  const raw = 12 + 0.14 * Math.max(0.5, mass) * speed * speed;
  return Math.round(Math.max(12, Math.min(135, raw)));
}

export function calcMathEvolution(subGpa: number) {
  const n = gpaTierNorm(subGpa);
  const s37 = Math.max(0, subGpa - 3.7);
  const projectileCount = subGpa >= 3.7 ? 3 : subGpa >= 2.7 ? 2 : 1;
  return {
    projectileCount,
    spreadRad: projectileCount === 3 ? 0.075 : projectileCount === 2 ? 0.05 : 0,
    projSpeed: Number((31 + n * 11).toFixed(1)),
    positiveChance: Number(Math.min(1, 0.72 + n * 0.34).toFixed(3)),
    // Balanced per-shard damage so multi-shard evolution rewards aim & crowd-spread without runaway DPS!
    shardScale: projectileCount === 3 ? 0.62 : projectileCount === 2 ? 0.74 : 1.0,
    axisLength: Number((26 + s37 * 16).toFixed(1)),
    axisWidth: Number((4.6 + s37 * 3.0).toFixed(2)),
    axisShrinkRate: Number((0.24 + s37 * 0.30).toFixed(3)),
    axisCooldown: 5.5,
  };
}

export function calcLinearAlgebraEvolution(subGpa: number) {
  const n = gpaTierNorm(subGpa);
  const cubeSide = Number((6.2 + n * 3.2).toFixed(2));
  return {
    cubeSide,
    captureRadius: Number((cubeSide * 0.68).toFixed(2)),
    duration: Number((3.2 + n * 1.6).toFixed(2)),
    maxAngVel: subGpa >= 4.3 ? 999 : Number((6.5 + (subGpa - 1.0) * 2.6).toFixed(2)),
    dpsMult: Number((0.85 + n * 0.95).toFixed(3)),
    pullStrength: subGpa >= 3.0 ? Number((4.5 + (subGpa - 3.0) * 2.4).toFixed(2)) : 0,
  };
}

export function calcElectromagnetismEvolution(subGpa: number) {
  const n = gpaTierNorm(subGpa);
  const s37 = Math.max(0, subGpa - 3.7);
  return {
    walkSpeed: Number((11.5 + n * 4.3).toFixed(2)),
    sprintSpeed: Number((15.5 + n * 6.5).toFixed(2)),
    responsiveness: Number((2.2 + n * 2.4).toFixed(2)),
    levitateDrain: Number((3.8 - n * 1.9).toFixed(2)),
    fieldRadius: Number((9.5 + s37 * 7.5).toFixed(2)),
    fieldPush: Number((18 + s37 * 20).toFixed(1)),
    fieldShockDps: Number((24 + s37 * 28).toFixed(1)),
    fieldDrain: Number((3.0 - Math.min(1, s37 / 0.6) * 1.3).toFixed(2)),
  };
}

export function calcChemistryEvolution(subGpa: number) {
  const n = gpaTierNorm(subGpa);
  return {
    range: Number((10.5 + n * 5.5).toFixed(2)),
    coneDot: Number((0.66 - n * 0.18).toFixed(3)),
    thermalDelta: Number((0.62 + n * 0.43).toFixed(3)),
    baseDamage: 24,
    canDetonate: subGpa >= 3.0,
    detonateDamage: Math.round(34 + Math.max(0, subGpa - 3.0) * 18),
    detonateRadius: 5.0,
    canDeepFreeze: subGpa >= 3.0,
  };
}

export function calcProgrammingEvolution(subGpa: number) {
  const n = gpaTierNorm(subGpa);
  return {
    duration: Number((4.4 + n * 3.1).toFixed(2)),
    shieldScale: Number((1.0 + n * 0.42).toFixed(2)),
    upkeepDrain: Number((3.6 - n * 2.0).toFixed(2)),
    blockCost: Math.round(16 - n * 9),
    counterRadius: Number((7.5 + n * 3.5).toFixed(2)),
    counterDamage: Math.round(22 + n * 28),
    counterForce: Number((14 + n * 8).toFixed(1)),
  };
}

export function calcBiologyEvolution(subGpa: number) {
  const n = gpaTierNorm(subGpa);
  return {
    zoneRadius: Number((5.4 + n * 2.8).toFixed(2)),
    zoneDuration: Number((7.0 + n * 3.5).toFixed(2)),
    dotDps: Number((11.5 + n * 14.5).toFixed(2)),
    spreadRadius: Number((5.2 + n * 3.3).toFixed(2)),
    canCorpseRupture: subGpa >= 3.0,
    ruptureRadius: Number((5.8 + Math.max(0, subGpa - 3.0) * 1.6).toFixed(2)),
    ruptureDamage: Math.round(22 + Math.max(0, subGpa - 3.0) * 14),
  };
}

export function calcWeightedGpa(subjectGpas: Record<string, number>): number {
  let num = 0;
  let den = 0;
  for (const sub of SUBJECTS) {
    const val = subjectGpas[sub.id] ?? 1.0;
    num += val * sub.credits;
    den += sub.credits;
  }
  return den > 0 ? Number((num / den).toFixed(2)) : 1.0;
}

/**
 * Learning rate multiplier per 《膜游戏想法》 Section 4:
 * - Home department subjects learn faster (+45%..+50%; 少院 gets +22% across all subjects)
 * - Prerequisite subjects scale rate smoothly from 0.45x (if prereq=1.0) to 1.25x (if prereq=4.3)
 */
export function calcLearningMultiplier(
  subjectId: string,
  playerDept: string,
  subjectGpas: Record<string, number>,
): number {
  const sub = SUBJECTS.find((s) => s.id === subjectId);
  if (!sub) return 1.0;

  let mult = 1.0;
  if (playerDept === 'shaopin') {
    mult *= 1.22;
  } else if (sub.dept === playerDept) {
    mult *= DEPTS[playerDept]?.bonusSubjects.length === 1 ? 1.5 : 1.45;
  }

  if (sub.dependencies.length > 0) {
    let totalWeight = 0;
    let weightedRatio = 0;
    for (const dep of sub.dependencies) {
      const depGpa = subjectGpas[dep.id] ?? 1.0;
      const norm = Math.max(0, Math.min(1, (depGpa - 1.0) / 3.3));
      weightedRatio += norm * dep.weight;
      totalWeight += dep.weight;
    }
    const avgNorm = totalWeight > 0 ? weightedRatio / totalWeight : 0.5;
    mult *= 0.48 + avgNorm * 0.78;
  }

  return Number(mult.toFixed(3));
}

/**
 * Stamina cost & damage modifier per 《膜游戏想法》 Sections 4 & 5:
 * - Higher subject GPA reduces stamina cost (up to 45% reduction at 4.3)
 * - Target membrane with GPA rank > player GPA rank + 3 doubles cost & sharply reduces damage!
 */
export function calcSkillEfficiency(
  baseCost: number,
  subjectGpa: number,
  playerWeightedGpa: number,
  targetMembraneGpa?: number,
): { staminaCost: number; damageMult: number; suppressed: boolean } {
  const gpaNorm = Math.max(0, Math.min(1, (subjectGpa - 1.0) / 3.3));
  let staminaCost = baseCost * (1.0 - gpaNorm * 0.45);
  let damageMult = 0.85 + gpaNorm * 0.95;
  let suppressed = false;

  if (targetMembraneGpa !== undefined) {
    const gap = gpaIndex(targetMembraneGpa) - gpaIndex(playerWeightedGpa);
    if (gap > 3) {
      suppressed = true;
      staminaCost *= 1.85;
      damageMult *= 0.38;
    }
  }

  return {
    staminaCost: Math.max(0, Number(staminaCost.toFixed(2))),
    damageMult: Number(damageMult.toFixed(3)),
    suppressed,
  };
}

/**
 * Advances continuous subject usage progress (0..100) and steps discrete GPA cleanly along GPA_VALUES.
 */
export function advanceSubjectProgress(
  subjectGpas: Record<string, number>,
  subjectProgress: Record<string, number>,
  subjectId: string,
  baseDelta: number,
  playerDept: string,
): { leveledUp: boolean; oldGpa: number; newGpa: number; progress: number } {
  const oldGpa = snapGpa(subjectGpas[subjectId] ?? 1.0);
  const idx = gpaIndex(oldGpa);
  if (idx >= GPA_VALUES.length - 1) {
    subjectGpas[subjectId] = 4.3;
    subjectProgress[subjectId] = 100;
    return { leveledUp: false, oldGpa: 4.3, newGpa: 4.3, progress: 100 };
  }

  const mult = calcLearningMultiplier(subjectId, playerDept, subjectGpas);
  // Higher GPA tiers take progressively more practice
  const tierFactor = 1 / (1 + idx * 0.14);
  let prog = (subjectProgress[subjectId] ?? 0) + baseDelta * mult * tierFactor;
  let leveledUp = false;
  let curIdx = idx;

  while (prog >= 100 && curIdx < GPA_VALUES.length - 1) {
    prog -= 100;
    curIdx++;
    leveledUp = true;
  }
  if (curIdx >= GPA_VALUES.length - 1) prog = 100;

  const newGpa = GPA_VALUES[curIdx];
  subjectGpas[subjectId] = newGpa;
  subjectProgress[subjectId] = Number(Math.min(100, prog).toFixed(1));
  return { leveledUp, oldGpa, newGpa, progress: subjectProgress[subjectId] };
}

/**
 * Drops GPA by one discrete step when hit by a membrane worship or missing sunset deadline.
 * Returns `failed = true` if the player was already at GPA 1.0 (挂科!).
 */
export function dropSubjectGpa(
  subjectGpas: Record<string, number>,
  preferredSubjectId?: string,
): { failed: boolean; subjectId: string; oldGpa: number; newGpa: number } {
  // Prefer active/target subject if > 1.0, else highest subject > 1.0
  let chosen = preferredSubjectId && (subjectGpas[preferredSubjectId] ?? 1.0) > 1.0
    ? preferredSubjectId
    : '';

  if (!chosen) {
    let bestGpa = 1.0;
    for (const s of SUBJECTS) {
      if (s.id === 'novel') continue;
      const g = subjectGpas[s.id] ?? 1.0;
      if (g > bestGpa) {
        bestGpa = g;
        chosen = s.id;
      }
    }
  }

  if (!chosen) {
    return { failed: true, subjectId: preferredSubjectId ?? 'mathanalysis', oldGpa: 1.0, newGpa: 1.0 };
  }

  const oldGpa = snapGpa(subjectGpas[chosen] ?? 1.0);
  const idx = gpaIndex(oldGpa);
  const newGpa = GPA_VALUES[Math.max(0, idx - 1)];
  subjectGpas[chosen] = newGpa;
  return { failed: false, subjectId: chosen, oldGpa, newGpa };
}

/**
 * Compliance safeguard from handover doc section 8.2:
 * Buildings whose interior layouts MUST NEVER be researched or modeled.
 */
export const EXTERIOR_ONLY_RESTRICTED_IDS = new Set<string>([
  'east_matter_science',
  'east_material_science',
  'east_material_science_a',
  'east_material_science_b',
  'east_material_science_c',
  'skl_microscale',
  'skl_synchrotron',
  'matter_bld',
]);
