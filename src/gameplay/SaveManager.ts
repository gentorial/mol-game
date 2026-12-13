import { SUBJECTS, snapGpa } from '@/gameplay/GameData';

export type GraphicsQuality = 'high' | 'balanced' | 'fast';
export type GameMode = 'campaign' | 'freeroam';

export interface PlayerSettings {
  quality: GraphicsQuality;
  muted: boolean;
  volume: number;
  sensitivity: number;
  showFps: boolean;
}

export interface PlayerProfile {
  playerName: string;
  deptId: string;
  shirtColor: string;
  backpackColor: string;
  startDormId: string;
}

export interface SaveGameData {
  version: number;
  updatedAt: number;
  profile: PlayerProfile;
  mode: GameMode;
  levelIndex: number;
  completedLevels: number[];
  subjectGpas: Record<string, number>;
  subjectProgress: Record<string, number>;
  defeatedBossIds: string[];
  stats: {
    defeatedMembranes: number;
    worshippedCount: number;
    catsPetted: number;
    classesAttended: number;
  };
  settings: PlayerSettings;
}

const STORAGE_KEY = 'mol_game_save_v1';

export function createDefaultSettings(): PlayerSettings {
  return {
    quality: 'balanced',
    muted: false,
    volume: 0.55,
    sensitivity: 1.0,
    showFps: false,
  };
}

export function createNewSave(profile: PlayerProfile, mode: GameMode = 'campaign'): SaveGameData {
  const subjectGpas: Record<string, number> = {};
  const subjectProgress: Record<string, number> = {};
  for (const s of SUBJECTS) {
    // Campaign starts fresh with slight home-department head start (1.3 vs 1.0); Free Roam gives 3.7 sandbox access!
    if (mode === 'freeroam') {
      subjectGpas[s.id] = s.id === 'mechanics' || s.id === 'mathanalysis' || s.id === 'electromagnetism' ? 3.7 : 3.0;
      subjectProgress[s.id] = 45;
    } else {
      const isHome = s.dept === profile.deptId || (profile.deptId === 'shaopin' && s.id === 'mathanalysis');
      subjectGpas[s.id] = isHome ? 1.5 : 1.3;
      subjectProgress[s.id] = isHome ? 35 : 15;
    }
  }
  return {
    version: 1,
    updatedAt: Date.now(),
    profile: { ...profile },
    mode,
    levelIndex: 0,
    completedLevels: [],
    subjectGpas,
    subjectProgress,
    defeatedBossIds: [],
    stats: {
      defeatedMembranes: 0,
      worshippedCount: 0,
      catsPetted: 0,
      classesAttended: 0,
    },
    settings: createDefaultSettings(),
  };
}

export function loadSaveGame(): SaveGameData | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SaveGameData>;
    if (!parsed || typeof parsed !== 'object' || !parsed.profile) return null;

    const cleanGpas: Record<string, number> = {};
    const cleanProg: Record<string, number> = {};
    for (const s of SUBJECTS) {
      cleanGpas[s.id] = snapGpa(parsed.subjectGpas?.[s.id] ?? 1.3);
      cleanProg[s.id] = Math.max(0, Math.min(100, Number(parsed.subjectProgress?.[s.id] ?? 0)));
    }

    return {
      version: 1,
      updatedAt: Number(parsed.updatedAt ?? Date.now()),
      profile: {
        playerName: String(parsed.profile.playerName || '蜗壳萌新'),
        deptId: String(parsed.profile.deptId || 'physics'),
        shirtColor: String(parsed.profile.shirtColor || '#3b73c4'),
        backpackColor: String(parsed.profile.backpackColor || '#c88446'),
        startDormId: String(parsed.profile.startDormId || 'mid_dorm6_1114'),
      },
      mode: parsed.mode === 'freeroam' ? 'freeroam' : 'campaign',
      levelIndex: Math.max(0, Math.min(4, Number(parsed.levelIndex ?? 0))),
      completedLevels: Array.isArray(parsed.completedLevels) ? parsed.completedLevels.map(Number) : [],
      subjectGpas: cleanGpas,
      subjectProgress: cleanProg,
      defeatedBossIds: Array.isArray(parsed.defeatedBossIds) ? parsed.defeatedBossIds.map(String) : [],
      stats: {
        defeatedMembranes: Number(parsed.stats?.defeatedMembranes ?? 0),
        worshippedCount: Number(parsed.stats?.worshippedCount ?? 0),
        catsPetted: Number(parsed.stats?.catsPetted ?? 0),
        classesAttended: Number(parsed.stats?.classesAttended ?? 0),
      },
      settings: {
        ...createDefaultSettings(),
        ...(parsed.settings ?? {}),
      },
    };
  } catch {
    return null;
  }
}

export function persistSaveGame(data: SaveGameData): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    data.updatedAt = Date.now();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore private browsing quota failures gracefully
  }
}

export function clearSaveGame(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}
