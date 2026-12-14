import { describe, expect, it } from 'vitest';
import {
  GPA_VALUES,
  SUBJECTS,
  advanceSubjectProgress,
  calcLearningMultiplier,
  calcSkillEfficiency,
  calcWeightedGpa,
  dropSubjectGpa,
  gpaIndex,
  snapGpa,
} from '@/gameplay/GameData';
import { createNewSave } from '@/gameplay/SaveManager';
import { CLASS_LEVELS } from '@/gameplay/ClassScheduleSystem';
import {
  computeFlankerBehindPoint,
  computeSquadVFormationOffsets,
} from '@/gameplay/MembraneSquadSystem';

describe('USTC Gameplay Rules & Discrete GPA Engine', () => {
  it('snaps strictly to the 12 discrete USTC GPA values', () => {
    expect(GPA_VALUES).toHaveLength(12);
    expect(snapGpa(1.0)).toBe(1);
    expect(snapGpa(3.62)).toBe(3.7);
    expect(snapGpa(4.25)).toBe(4.3);
    expect(gpaIndex(4.3) - gpaIndex(3.7)).toBe(2);
    expect(gpaIndex(4.0) - gpaIndex(2.7)).toBe(4);
  });

  it('applies home department bonus and prerequisite dependency scaling', () => {
    const lowPrereqGpas: Record<string, number> = { mathanalysis: 1.0, linearalgebra: 1.0 };
    const highPrereqGpas: Record<string, number> = { mathanalysis: 4.3, linearalgebra: 4.3 };

    const mechLow = calcLearningMultiplier('mechanics', 'chem', lowPrereqGpas);
    const mechHigh = calcLearningMultiplier('mechanics', 'chem', highPrereqGpas);
    const mechPhysicsHome = calcLearningMultiplier('mechanics', 'physics', highPrereqGpas);

    expect(mechHigh).toBeGreaterThan(mechLow * 2.0);
    expect(mechPhysicsHome).toBeGreaterThan(mechHigh * 1.4);
  });

  it('reduces stamina cost at higher GPA and suppresses attacks against GPA > player + 3 membranes', () => {
    const lowEff = calcSkillEfficiency(10, 1.3, 1.7, 2.0);
    const highEff = calcSkillEfficiency(10, 4.3, 3.7, 3.7);
    const bossSuppressed = calcSkillEfficiency(10, 2.0, 2.0, 4.3);

    expect(highEff.staminaCost).toBeLessThan(lowEff.staminaCost);
    expect(highEff.damageMult).toBeGreaterThan(lowEff.damageMult);
    expect(bossSuppressed.suppressed).toBe(true);
    expect(bossSuppressed.staminaCost).toBeGreaterThan(lowEff.staminaCost * 1.4);
    expect(bossSuppressed.damageMult).toBeLessThan(0.6);
  });

  it('steps GPA cleanly upward on practice and downward on worship until 挂科', () => {
    const gpas: Record<string, number> = {};
    const prog: Record<string, number> = {};
    for (const s of SUBJECTS) {
      gpas[s.id] = 1.3;
      prog[s.id] = 90;
    }

    const up = advanceSubjectProgress(gpas, prog, 'mathanalysis', 40, 'math');
    expect(up.leveledUp).toBe(true);
    expect(up.newGpa).toBe(1.5);

    const drop1 = dropSubjectGpa(gpas, 'mathanalysis');
    expect(drop1.failed).toBe(false);
    expect(drop1.newGpa).toBe(1.3);

    // Set all subjects to 1.0 -> next worship triggers 挂科 fail
    for (const s of SUBJECTS) gpas[s.id] = 1.0;
    const failDrop = dropSubjectGpa(gpas, 'mathanalysis');
    expect(failDrop.failed).toBe(true);
  });

  it('creates valid campaign/freeroam saves and spans all 3 USTC campuses across 5 levels', () => {
    const save = createNewSave(
      {
        playerName: '科大小萌新',
        deptId: 'physics',
        shirtColor: '#3b73c4',
        backpackColor: '#c88446',
        startDormId: 'mid_dorm6_1114',
      },
      'campaign',
    );
    expect(calcWeightedGpa(save.subjectGpas)).toBeGreaterThan(1.2);
    expect(CLASS_LEVELS).toHaveLength(5);
    const targets = new Set(CLASS_LEVELS.map((l) => l.targetBuildingId));
    expect(targets.has('teach3a')).toBe(true);
    expect(targets.has('teach5')).toBe(true);
    expect(targets.has('teach2')).toBe(true);
    expect(targets.has('teach1')).toBe(true);
    expect(targets.has('gym')).toBe(true);
  });

  it('positions the 5-membrane e-bike squad in V-formation and computes exact rear mechanics-push flank geometry', () => {
    const slots = computeSquadVFormationOffsets();
    expect(slots).toHaveLength(5);
    expect(slots.filter((s) => s.role === 'vanguard')).toHaveLength(4);
    expect(slots.filter((s) => s.role === 'flanker')).toHaveLength(1);
    expect(slots[4].forward).toBeLessThan(0);

    // 4 vanguards landed near (0, 0); player flees toward +Z (0, 12) -> flanker must roll to (0, -4.6) strictly behind vanguards!
    const behind = computeFlankerBehindPoint(
      [
        { x: -1, z: 0 },
        { x: 1, z: 0 },
        { x: -0.5, z: 1 },
        { x: 0.5, z: -1 },
      ],
      { x: 0, z: 12 },
      4.6,
    );
    expect(behind.centroidX).toBeCloseTo(0, 4);
    expect(behind.centroidZ).toBeCloseTo(0, 4);
    expect(behind.dirX).toBeCloseTo(0, 4);
    expect(behind.dirZ).toBeCloseTo(1, 4);
    expect(behind.x).toBeCloseTo(0, 4);
    expect(behind.z).toBeCloseTo(-4.6, 4);
  });
});
