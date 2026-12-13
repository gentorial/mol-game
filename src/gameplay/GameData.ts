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
  { id: 'mid_dorm6_1114', label: '中区 6# 1114 室', campus: '中校区', desc: '离三教与体育馆都很近' },
  { id: 'teach3_south', label: '西区宿舍区（近三教）', campus: '西校区', desc: '下楼即达也西湖与三教' },
  { id: 'east_library_tp', label: '东区宿舍区（近老北门）', campus: '东校区', desc: '毗邻樱花大道与一教二教' },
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
    cooldownSec: 0.35,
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
    baseStaminaCost: 11,
    cooldownSec: 2.2,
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
    cooldownSec: 0.9,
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
    baseStaminaCost: 10,
    cooldownSec: 1.0,
    dependencies: [
      { id: 'linearalgebra', weight: 0.5 },
      { id: 'mathanalysis', weight: 0.1 },
    ],
    description: '在前方展开六边形免疫护盾，直接格挡膜的书籍技能与膜拜（挡膜拜消耗更多精神力）。',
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
    description: '投掷感染扩散场，使膜持续掉血减速并互相传染（无程设免疫时自身也会略减速）。',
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
    skillName: '摸鱼回蓝',
    baseStaminaCost: 0,
    cooldownSec: 0.8,
    dependencies: [],
    description: '零消耗翻页加速精神力恢复；注意总 GPA 越高，摸鱼恢复加成越弱！',
  },
];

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
