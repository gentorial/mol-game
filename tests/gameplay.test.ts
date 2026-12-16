import { describe, expect, it } from 'vitest';
import {
  BASE_MAX_STAMINA,
  CAT_OVERCHARGE_STAMINA,
  GPA_VALUES,
  NOVEL_MOVE_SPEED_MULT,
  SUBJECTS,
  advanceSubjectProgress,
  calcBiologyEvolution,
  calcChemistryEvolution,
  calcElectromagnetismEvolution,
  calcLearningMultiplier,
  calcLinearAlgebraEvolution,
  calcMathEvolution,
  calcMechanicsEvolution,
  calcMechanicsKineticDamage,
  calcNaturalStaminaRegen,
  calcNovelRecovery,
  calcProgrammingEvolution,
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
import {
  MEMBRANE_ARCHETYPES,
  ROAMING_ARCHETYPE_POOL,
  WILD_SPAWN_CONFIG,
  pickWildArchetypeForSpot,
} from '@/gameplay/MembranePrototype';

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

  it('overcharges campus cats to 200 stamina and applies slower regen + diminishing returns to 《小说》', () => {
    expect(BASE_MAX_STAMINA).toBe(100);
    expect(CAT_OVERCHARGE_STAMINA).toBe(200);
    expect(NOVEL_MOVE_SPEED_MULT).toBeLessThan(0.7);

    const freshLowGpa = calcNovelRecovery(1.5, 0);
    const fatigued1 = calcNovelRecovery(1.5, 1);
    const fatigued4 = calcNovelRecovery(1.5, 4);
    const highGpa = calcNovelRecovery(4.0, 0);

    expect(freshLowGpa.efficiencyPct).toBe(100);
    expect(fatigued1.burst).toBeLessThan(freshLowGpa.burst);
    expect(fatigued4.burst).toBeLessThanOrEqual(fatigued1.burst);
    expect(fatigued4.efficiencyPct).toBeLessThan(40);
    expect(highGpa.burst).toBeLessThan(freshLowGpa.burst);

    const movingRegen = calcNaturalStaminaRegen(50, true, false, 2.0, 0);
    const standingRegen = calcNaturalStaminaRegen(50, false, false, 2.0, 0);
    const lowStaminaRegen = calcNaturalStaminaRegen(10, true, false, 2.0, 0);
    const novelRegen = calcNaturalStaminaRegen(50, true, true, 2.0, 0);
    const novelFatiguedRegen = calcNaturalStaminaRegen(50, true, true, 2.0, 4);

    expect(standingRegen).toBeCloseTo(movingRegen * 2, 3);
    expect(lowStaminaRegen).toBeCloseTo(movingRegen * 0.5, 3);
    expect(novelRegen).toBeGreaterThan(movingRegen);
    expect(novelFatiguedRegen).toBeLessThan(novelRegen);
  });

  it('defines 10 distinct roaming USTC membrane archetypes with differentiated stats', () => {
    expect(ROAMING_ARCHETYPE_POOL).toHaveLength(10);
    const uniqueLabels = new Set(ROAMING_ARCHETYPE_POOL.map((id) => MEMBRANE_ARCHETYPES[id].label));
    expect(uniqueLabels.size).toBe(10);
    expect(MEMBRANE_ARCHETYPES.tank.hpMult).toBeGreaterThan(2.0);
    expect(MEMBRANE_ARCHETYPES.sprinter.speedMult).toBeGreaterThan(1.5);
    expect(MEMBRANE_ARCHETYPES.mini.scaleMult).toBeLessThan(0.7);
  });

  it('evolves all 7 combat textbooks meaningfully with GPA including true Mechanics kinetic energy', () => {
    // 1. Mechanics: higher GPA -> heavier, larger, faster blocks + nonlinear kinetic energy damage
    const mechLow = calcMechanicsEvolution(1.3);
    const mechMid = calcMechanicsEvolution(3.0);
    const mechMax = calcMechanicsEvolution(4.3);
    expect(mechMax.mass).toBeGreaterThan(mechLow.mass * 2.2);
    expect(mechMax.launchSpeed).toBeGreaterThan(mechLow.launchSpeed * 1.8);
    expect(mechLow.armorBreak).toBe(false);
    expect(mechMid.armorBreak).toBe(true);
    expect(mechMax.pierceCount).toBeGreaterThanOrEqual(2);
    const dmgLow = calcMechanicsKineticDamage(mechLow.mass, mechLow.launchSpeed);
    const dmgMax = calcMechanicsKineticDamage(mechMax.mass, mechMax.launchSpeed);
    expect(dmgMax).toBeGreaterThan(dmgLow * 3.0);

    // 2. Math Analysis: evolves 1 -> 2 -> 3 shards & faster 3.7 axis shrink
    expect(calcMathEvolution(1.5).projectileCount).toBe(1);
    expect(calcMathEvolution(2.7).projectileCount).toBe(2);
    expect(calcMathEvolution(3.7).projectileCount).toBe(3);
    expect(calcMathEvolution(4.3).axisShrinkRate).toBeGreaterThan(calcMathEvolution(3.7).axisShrinkRate);

    // 3. Linear Algebra: capture radius grows strictly with cube + >=3.0 spatial pull
    const laLow = calcLinearAlgebraEvolution(1.5);
    const laHigh = calcLinearAlgebraEvolution(4.0);
    expect(laHigh.captureRadius).toBeGreaterThan(laLow.captureRadius * 1.3);
    expect(laLow.pullStrength).toBe(0);
    expect(laHigh.pullStrength).toBeGreaterThan(4.0);

    // 4. Electromagnetism: glide faster, drains less, stronger anti-air shock field
    const emLow = calcElectromagnetismEvolution(1.3);
    const emMax = calcElectromagnetismEvolution(4.3);
    expect(emMax.sprintSpeed).toBeGreaterThan(emLow.sprintSpeed * 1.3);
    expect(emMax.levitateDrain).toBeLessThan(emLow.levitateDrain * 0.6);
    expect(emMax.fieldShockDps).toBeGreaterThan(calcElectromagnetismEvolution(3.7).fieldShockDps);

    // 5. Chemistry: wider/longer cone + >=3.0 detonation & deep freeze
    const chLow = calcChemistryEvolution(1.5);
    const chHigh = calcChemistryEvolution(3.7);
    expect(chHigh.range).toBeGreaterThan(chLow.range * 1.3);
    expect(chLow.canDetonate).toBe(false);
    expect(chHigh.canDetonate).toBe(true);
    expect(chHigh.canDeepFreeze).toBe(true);

    // 6. Programming: cheaper block, longer duration, stronger counter-pulse
    const csLow = calcProgrammingEvolution(1.3);
    const csMax = calcProgrammingEvolution(4.3);
    expect(csMax.blockCost).toBeLessThan(csLow.blockCost * 0.6);
    expect(csMax.counterDamage).toBeGreaterThan(csLow.counterDamage * 1.8);

    // 7. Biology: GPA-scaled DoT & >=3.0 corpse rupture
    const bioLow = calcBiologyEvolution(1.3);
    const bioMax = calcBiologyEvolution(4.3);
    expect(bioMax.dotDps).toBeGreaterThan(bioLow.dotDps * 1.9);
    expect(bioLow.canCorpseRupture).toBe(false);
    expect(bioMax.canCorpseRupture).toBe(true);
  });

  it('uses ecological biome-aware wild spawning config with safe spawn/despawn ring radii', () => {
    expect(WILD_SPAWN_CONFIG.targetActive).toBeGreaterThanOrEqual(24);
    expect(WILD_SPAWN_CONFIG.minRadius).toBeGreaterThanOrEqual(20);
    expect(WILD_SPAWN_CONFIG.despawnActiveRadius).toBeGreaterThan(WILD_SPAWN_CONFIG.maxRadius);
    // East athletic track biome biases toward sprinter/bouncer/cheerleader/tank
    const trackRoll = pickWildArchetypeForSpot(410, 50, [], () => 0.5);
    expect(['sprinter', 'bouncer', 'cheerleader', 'tank']).toContain(trackRoll);
  });
});
