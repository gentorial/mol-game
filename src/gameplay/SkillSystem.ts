import * as THREE from 'three';
import {
  BASE_MAX_STAMINA,
  SUBJECTS,
  calcBiologyEvolution,
  calcChemistryEvolution,
  calcElectromagnetismEvolution,
  calcLinearAlgebraEvolution,
  calcMathEvolution,
  calcMechanicsEvolution,
  calcNovelRecovery,
  calcProgrammingEvolution,
  calcSkillEfficiency,
  calcWeightedGpa,
} from '@/gameplay/GameData';
import type { MembranePrototype } from '@/gameplay/MembranePrototype';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';
import type { AudioManager } from '@/audio/AudioManager';

interface SequenceProjectile {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  value: number; // positive = damage, negative = heals membrane!
  life: number;
  subjectGpa: number;
}

interface BioZone {
  mesh: THREE.Mesh;
  center: THREE.Vector3;
  radius: number;
  life: number;
  dotDps: number;
  spreadRadius: number;
  canCorpseRupture: boolean;
  ruptureRadius: number;
  ruptureDamage: number;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  maxRadius: number;
}

export interface SkillContext {
  camera: THREE.PerspectiveCamera;
  playerPos: THREE.Vector3;
  playerForward: THREE.Vector3;
  playerYaw: number;
  playerPitch: number;
  subjectGpas: Record<string, number>;
  getStamina: () => number;
  consumeStamina: (amount: number) => boolean;
  addStamina: (amount: number) => void;
  recordSubjectUse: (subjectId: string, baseDelta: number) => void;
  notify: (msg: string) => void;
}

/**
 * Full 8-Textbook Balanced & GPA-Evolving Skill Engine:
 *  1. 数学分析: 1 -> 2 -> 3 shard barrage evolution + GPA-scaled 3.7 f(x)->0 rapid collapse axis
 *  2. 线性代数: Cube + matching capture radius + GPA-scaled DPS + >=3.0 spatial pull-in
 *  3. 力学与理论力学: True kinetic energy E_k ~ m*v^2 evolving heavy blocks (>=3.0 pierce + armor break) + 3.7 shockwave
 *  4. 电磁学: Evolved aero-glide speed/efficiency + 3.7 anti-air electric deflection field
 *  5. 无机化学: Single-multiplier balanced AoE cone + >=3.0 thermal detonation & deep-freeze brittle state
 *  6. 程序设计与计算思维: Evolving low-cost firewall + cyan counter-pulse shockwave on worship block
 *  7. 生物实验安全与防护: GPA-scaled armor-piercing bio DoT + >=3.0 contagious corpse rupture
 *  8. 小说: Emergency slow-charge with movement slowdown & rapid-flip diminishing returns
 */
export class SkillSystem {
  private readonly membranes: MembranePrototype;
  private readonly physics: PhysicsWorld;
  private readonly audio: AudioManager;
  private readonly vfxGroup = new THREE.Group();

  readonly cooldowns: Record<string, number> = {};
  readonly secondaryCooldowns: Record<string, number> = {};
  private readonly projectiles: SequenceProjectile[] = [];
  private readonly bioZones: BioZone[] = [];
  private readonly shockwaves: ShockwaveRing[] = [];
  private mathSeqIndex = 0;

  // Persistent toggleable / active skill states
  emLevitate = false;
  emField = false;
  firewallActive = false;
  firewallTimer = 0;
  chemMode: 'heat' | 'freeze' = 'heat';
  bioSlowSec = 0;
  novelFatigue = 0;

  // 3.7 Math Analysis Vertical Planar Coordinate Axis
  private mathAxisGroup: THREE.Group | null = null;
  private mathAxisOrigin = new THREE.Vector3();
  private mathAxisDir = new THREE.Vector3(0, 0, -1);
  private mathAxisTimer = 0;
  private mathAxisLength = 26;
  private mathAxisWidth = 4.6;
  private mathAxisShrinkRate = 0.24;

  // Linear Algebra Transform Cube
  private laCubeMesh: THREE.LineSegments | null = null;
  private laCubeCenter = new THREE.Vector3();
  private laCubeTimer = 0;
  private laCaptureRadius = 4.5;
  private laPullStrength = 0;
  private prevYaw = 0;
  private prevPitch = 0;

  // Visual overlays attached around player
  private readonly emFieldSphere: THREE.Mesh;
  private readonly firewallShield: THREE.Mesh;
  private readonly thermalCone: THREE.Mesh;
  private thermalConeTimer = 0;

  constructor(
    scene: THREE.Scene,
    membranes: MembranePrototype,
    physics: PhysicsWorld,
    audio: AudioManager,
  ) {
    this.membranes = membranes;
    this.physics = physics;
    this.audio = audio;
    this.vfxGroup.name = 'textbook-skills-vfx';
    scene.add(this.vfxGroup);

    for (const s of SUBJECTS) {
      this.cooldowns[s.id] = 0;
      this.secondaryCooldowns[s.id] = 0;
    }

    this.emFieldSphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.0, 20, 14),
      new THREE.MeshBasicMaterial({
        color: 0x56b4ff,
        transparent: true,
        opacity: 0.16,
        wireframe: true,
        depthWrite: false,
      }),
    );
    this.emFieldSphere.visible = false;
    this.vfxGroup.add(this.emFieldSphere);

    const shieldGeo = new THREE.CylinderGeometry(2.1, 2.1, 0.12, 6);
    shieldGeo.rotateX(Math.PI * 0.5);
    this.firewallShield = new THREE.Mesh(
      shieldGeo,
      new THREE.MeshBasicMaterial({
        color: 0x4de6d9,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.firewallShield.visible = false;
    this.vfxGroup.add(this.firewallShield);

    // Normalized unit cone (scales dynamically with evolved Chemistry GPA range/width!)
    const coneGeo = new THREE.ConeGeometry(0.36, 1.0, 16, 1, true);
    coneGeo.rotateX(Math.PI * 0.5);
    coneGeo.translate(0, 0, -0.5);
    this.thermalCone = new THREE.Mesh(
      coneGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff623e,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.thermalCone.visible = false;
    this.vfxGroup.add(this.thermalCone);
  }

  get isMathAxisActive(): boolean {
    return this.mathAxisTimer > 0;
  }

  get isLaCubeActive(): boolean {
    return this.laCubeTimer > 0;
  }

  resetNovelFatigue(): void {
    this.novelFatigue = 0;
  }

  private spawnShockRing(x: number, y: number, z: number, color: number, maxRadius: number, dur = 0.45): void {
    const ringGeo = new THREE.RingGeometry(0.75, 1.35, 28);
    ringGeo.rotateX(-Math.PI * 0.5);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.position.set(x, y, z);
    this.vfxGroup.add(ring);
    this.shockwaves.push({ mesh: ring, life: dur, maxLife: dur, maxRadius });
  }

  /**
   * Primary Book Action ([LMB] or [G])
   */
  triggerPrimary(bookId: string, ctx: SkillContext): void {
    const spec = SUBJECTS.find((s) => s.id === bookId);
    if (!spec) return;
    if ((this.cooldowns[bookId] ?? 0) > 0) return;

    const subGpa = ctx.subjectGpas[bookId] ?? 1.3;
    const weightedGpa = calcWeightedGpa(ctx.subjectGpas);
    const eff = calcSkillEfficiency(spec.baseStaminaCost, subGpa, weightedGpa);

    if (eff.staminaCost > 0 && ctx.getStamina() < eff.staminaCost) {
      ctx.notify('精神力不足');
      return;
    }

    switch (bookId) {
      case 'mathanalysis':
        this.castMathSequence(ctx, subGpa, eff.staminaCost);
        break;
      case 'linearalgebra':
        this.castLinearAlgebra(ctx, subGpa, eff.staminaCost);
        break;
      case 'mechanics':
        ctx.consumeStamina(eff.staminaCost);
        this.membranes.spawnMechanicsRigidBody(ctx.camera.position, ctx.playerForward, subGpa);
        ctx.recordSubjectUse('mechanics', 9);
        this.audio.playSkillCast('mechanics');
        break;
      case 'electromagnetism':
        this.emLevitate = !this.emLevitate;
        if (this.emLevitate) {
          ctx.consumeStamina(eff.staminaCost * 0.5);
          ctx.recordSubjectUse('electromagnetism', 8);
        }
        this.audio.playSkillCast('electromagnetism');
        break;
      case 'chemistry':
        this.castChemistryCone(ctx, subGpa, eff.staminaCost);
        break;
      case 'programming': {
        const evo = calcProgrammingEvolution(subGpa);
        ctx.consumeStamina(eff.staminaCost);
        this.firewallActive = true;
        this.firewallTimer = evo.duration;
        this.firewallShield.scale.setScalar(evo.shieldScale);
        ctx.recordSubjectUse('programming', 10);
        this.audio.playSkillCast('programming');
        break;
      }
      case 'biology':
        this.castBioZone(ctx, subGpa, eff.staminaCost);
        break;
      case 'novel': {
        if (ctx.getStamina() >= BASE_MAX_STAMINA) {
          break;
        }
        const rec = calcNovelRecovery(weightedGpa, this.novelFatigue);
        ctx.addStamina(rec.burst);
        this.novelFatigue = Math.min(6, this.novelFatigue + 1.0);
        ctx.recordSubjectUse('novel', Math.max(2, Math.round(5 * rec.fatigueMult)));
        this.audio.playSkillCast('novel');
        break;
      }
    }
    this.cooldowns[bookId] = spec.cooldownSec;
  }

  /**
   * Secondary Book Ability / Mode Toggle ([R])
   */
  triggerSecondary(bookId: string, ctx: SkillContext): void {
    const subGpa = ctx.subjectGpas[bookId] ?? 1.3;
    const weightedGpa = calcWeightedGpa(ctx.subjectGpas);

    if (bookId === 'chemistry') {
      this.chemMode = this.chemMode === 'heat' ? 'freeze' : 'heat';
      this.audio.playUiClick();
      return;
    }

    if (bookId === 'mathanalysis') {
      if (subGpa < 3.7) {
        ctx.notify('需 GPA ≥ 3.7');
        return;
      }
      if (this.mathAxisTimer > 0) {
        this.clearMathAxis();
        return;
      }
      if ((this.secondaryCooldowns.mathanalysis ?? 0) > 0) return;
      const eff = calcSkillEfficiency(12, subGpa, weightedGpa);
      if (!ctx.consumeStamina(eff.staminaCost)) {
        ctx.notify('精神力不足');
        return;
      }
      const evo = calcMathEvolution(subGpa);
      this.spawnMathAxis(ctx, evo);
      this.secondaryCooldowns.mathanalysis = evo.axisCooldown;
      ctx.recordSubjectUse('mathanalysis', 14);
      this.audio.playSkillCast('mathanalysis');
      return;
    }

    if (bookId === 'mechanics') {
      if (subGpa < 3.7) {
        ctx.notify('需 GPA ≥ 3.7');
        return;
      }
      if ((this.secondaryCooldowns.mechanics ?? 0) > 0) return;
      const eff = calcSkillEfficiency(14, subGpa, weightedGpa);
      if (!ctx.consumeStamina(eff.staminaCost)) {
        ctx.notify('精神力不足');
        return;
      }
      const evo = calcMechanicsEvolution(subGpa);
      this.castMechanicsShockwave(ctx, evo);
      this.secondaryCooldowns.mechanics = evo.shockCooldown;
      ctx.recordSubjectUse('mechanics', 15);
      this.audio.playSkillCast('mechanics');
      return;
    }

    if (bookId === 'electromagnetism') {
      if (subGpa < 3.7) {
        ctx.notify('需 GPA ≥ 3.7');
        return;
      }
      this.emField = !this.emField;
      this.audio.playSkillCast('electromagnetism');
      return;
    }
  }

  /**
   * Attempts to block an incoming membrane worship using Programming Firewall.
   * Evolved Programming GPA lowers block cost and triggers a cyan counter-pulse shockwave!
   */
  tryBlockWorship(
    ctx: Pick<SkillContext, 'playerPos' | 'subjectGpas' | 'getStamina' | 'consumeStamina' | 'notify'>,
  ): boolean {
    if (!this.firewallActive || this.firewallTimer <= 0) return false;
    const csGpa = ctx.subjectGpas.programming ?? 1.5;
    const evo = calcProgrammingEvolution(csGpa);
    if (ctx.getStamina() >= evo.blockCost) {
      ctx.consumeStamina(evo.blockCost);
      this.audio.playSkillCast('programming');
      // Cyan counter-pulse blasts back & damages crowding membranes!
      this.spawnShockRing(ctx.playerPos.x, ctx.playerPos.y + 0.55, ctx.playerPos.z, 0x4de6d9, evo.counterRadius, 0.38);
      for (const m of this.membranes.actors) {
        if (m.defeated || m.isFloatingBoss) continue;
        const dx = m.pos.x - ctx.playerPos.x;
        const dz = m.pos.z - ctx.playerPos.z;
        const d = Math.hypot(dx, dz);
        if (d < evo.counterRadius && d > 0.05) {
          const push = (1 - d / evo.counterRadius) * evo.counterForce;
          this.membranes.damageMembrane(
            m,
            evo.counterDamage,
            new THREE.Vector3((dx / d) * push, 5.2, (dz / d) * push),
            true,
          );
          m.state = 'tumble';
          m.stateTimer = 0.9;
        }
      }
      return true;
    }
    this.firewallActive = false;
    this.firewallTimer = 0;
    ctx.notify('防火墙击穿');
    return false;
  }

  private castMathSequence(ctx: SkillContext, subGpa: number, staminaCost: number): void {
    ctx.consumeStamina(staminaCost);
    const evo = calcMathEvolution(subGpa);
    this.mathSeqIndex = (this.mathSeqIndex + 1) % 8;
    const norm = Math.max(0, Math.min(1, (subGpa - 1.0) / 3.3));
    const up = new THREE.Vector3(0, 1, 0);
    const shardRadius = evo.projectileCount >= 3 ? 0.34 : evo.projectileCount === 2 ? 0.30 : 0.26;

    for (let s = 0; s < evo.projectileCount; s++) {
      const offsetIndex = s - (evo.projectileCount - 1) * 0.5;
      const yawOff = offsetIndex * evo.spreadRad;
      const dir = ctx.playerForward.clone().applyAxisAngle(up, yawOff).normalize();
      const isNegative = Math.random() > evo.positiveChance;
      const termMag = (17 + this.mathSeqIndex * (2.8 + norm * 3.8)) * evo.shardScale;
      const val = isNegative ? -Math.round(termMag * 0.4) : Math.round(termMag);
      const col = val < 0 ? 0x52d68a : evo.projectileCount >= 3 ? 0xffc848 : evo.projectileCount === 2 ? 0x38bdf8 : 0x56a3ff;

      const mesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(shardRadius, 0),
        new THREE.MeshBasicMaterial({ color: col }),
      );
      const spawnPos = ctx.camera.position.clone().addScaledVector(dir, 1.5);
      mesh.position.copy(spawnPos);
      this.vfxGroup.add(mesh);

      this.projectiles.push({
        mesh,
        pos: spawnPos,
        vel: dir.multiplyScalar(evo.projSpeed),
        value: val,
        life: 2.3,
        subjectGpa: subGpa,
      });
    }
    ctx.recordSubjectUse('mathanalysis', 7);
    this.audio.playSkillCast('mathanalysis');
  }

  private spawnMathAxis(ctx: SkillContext, evo: ReturnType<typeof calcMathEvolution>): void {
    this.clearMathAxis();
    const g = new THREE.Group();
    const dir = new THREE.Vector3(ctx.playerForward.x, 0, ctx.playerForward.z).normalize();
    if (dir.lengthSq() < 0.01) dir.set(0, 0, -1);

    this.mathAxisOrigin.copy(ctx.playerPos);
    this.mathAxisDir.copy(dir);
    this.mathAxisTimer = 6.5;
    this.mathAxisLength = evo.axisLength;
    this.mathAxisWidth = evo.axisWidth;
    this.mathAxisShrinkRate = evo.axisShrinkRate;

    const axisLen = evo.axisLength;
    const xMat = new THREE.LineBasicMaterial({ color: 0x4aa3ff });
    const xGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.4, 0),
      new THREE.Vector3(0, 0.4, -axisLen),
    ]);
    g.add(new THREE.Line(xGeo, xMat));

    const yGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 6.8, 0),
    ]);
    g.add(new THREE.Line(yGeo, xMat));

    const curvePts: THREE.Vector3[] = [];
    for (let i = 0; i <= Math.round(axisLen); i++) {
      const y = 5.6 / (1 + 0.18 * i);
      curvePts.push(new THREE.Vector3(0, y, -i));
    }
    const curveGeo = new THREE.BufferGeometry().setFromPoints(curvePts);
    g.add(new THREE.Line(curveGeo, new THREE.LineBasicMaterial({ color: 0xffd166 })));

    const cylGeo = new THREE.CylinderGeometry(evo.axisWidth * 0.72, 1.5, axisLen, 14, 1, true);
    cylGeo.rotateX(Math.PI * 0.5);
    cylGeo.translate(0, 1.8, -axisLen * 0.5);
    const cyl = new THREE.Mesh(
      cylGeo,
      new THREE.MeshBasicMaterial({
        color: 0x5ab2ff,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    g.add(cyl);

    g.position.copy(this.mathAxisOrigin);
    g.rotation.y = Math.atan2(-dir.x, -dir.z);
    this.vfxGroup.add(g);
    this.mathAxisGroup = g;
  }

  private clearMathAxis(): void {
    if (this.mathAxisGroup) {
      this.vfxGroup.remove(this.mathAxisGroup);
      this.mathAxisGroup = null;
    }
    this.mathAxisTimer = 0;
  }

  private castLinearAlgebra(ctx: SkillContext, subGpa: number, staminaCost: number): void {
    ctx.consumeStamina(staminaCost);
    const evo = calcLinearAlgebraEvolution(subGpa);
    if (this.laCubeMesh) {
      this.vfxGroup.remove(this.laCubeMesh);
      this.laCubeMesh.geometry.dispose();
    }
    const side = evo.cubeSide;
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(side, side * 0.8, side));
    this.laCubeMesh = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: subGpa >= 3.0 ? 0xc084fc : 0x9b7cff }),
    );
    this.laCubeCenter.copy(ctx.playerPos).addScaledVector(ctx.playerForward, 6.2 + side * 0.25);
    this.laCubeCenter.y = ctx.playerPos.y + 1.8;
    this.laCubeMesh.position.copy(this.laCubeCenter);
    this.vfxGroup.add(this.laCubeMesh);
    this.laCubeTimer = evo.duration;
    this.laCaptureRadius = evo.captureRadius;
    this.laPullStrength = evo.pullStrength;
    this.prevYaw = ctx.playerYaw;
    this.prevPitch = ctx.playerPitch;

    ctx.recordSubjectUse('linearalgebra', 12);
    this.audio.playSkillCast('linearalgebra');
  }

  private castMechanicsShockwave(ctx: SkillContext, evo: ReturnType<typeof calcMechanicsEvolution>): void {
    this.spawnShockRing(ctx.playerPos.x, ctx.playerPos.y + 0.5, ctx.playerPos.z, 0xf48c42, evo.shockRadius, 0.45);

    const radius = evo.shockRadius;
    for (const m of this.membranes.actors) {
      if (m.defeated || m.isFloatingBoss) continue;
      const dx = m.pos.x - ctx.playerPos.x;
      const dz = m.pos.z - ctx.playerPos.z;
      const d = Math.hypot(dx, dz);
      if (d < radius && d > 0.05) {
        const force = (1 - d / radius) * evo.shockForce;
        this.membranes.damageMembrane(
          m,
          evo.shockDamage,
          new THREE.Vector3((dx / d) * force, 8.2, (dz / d) * force),
          true,
        );
        m.state = 'tumble';
        m.stateTimer = 1.25;
      }
    }
    for (const rec of this.physics.dynamicBodies) {
      const t = rec.body.translation();
      const dx = t.x - ctx.playerPos.x;
      const dz = t.z - ctx.playerPos.z;
      const d = Math.hypot(dx, dz);
      if (d < radius && d > 0.1) {
        const f = (1 - d / radius) * (evo.shockForce * 0.9);
        rec.body.setLinvel({ x: (dx / d) * f, y: 7.5, z: (dz / d) * f }, true);
      }
    }
  }

  private castChemistryCone(ctx: SkillContext, subGpa: number, staminaCost: number): void {
    ctx.consumeStamina(staminaCost);
    const evo = calcChemistryEvolution(subGpa);
    const weightedGpa = calcWeightedGpa(ctx.subjectGpas);
    const isHeat = this.chemMode === 'heat';
    (this.thermalCone.material as THREE.MeshBasicMaterial).color.setHex(isHeat ? 0xff623e : 0x4cc9ff);
    // Scale cone mesh visually to match evolved GPA range & width!
    const widthScale = (1.15 - evo.coneDot) * evo.range * 1.45;
    this.thermalCone.scale.set(widthScale, widthScale, evo.range);
    this.thermalCone.visible = true;
    this.thermalConeTimer = 0.55;

    const fwd = new THREE.Vector3(ctx.playerForward.x, 0, ctx.playerForward.z).normalize();
    let hits = 0;
    const detonations: Array<{ x: number; y: number; z: number }> = [];

    for (const m of this.membranes.actors) {
      if (m.defeated || !m.group.visible) continue;
      const toM = new THREE.Vector3(m.pos.x - ctx.playerPos.x, 0, m.pos.z - ctx.playerPos.z);
      const dist = toM.length();
      if (dist > evo.range || dist < 0.01) continue;
      toM.normalize();
      if (toM.dot(fwd) > evo.coneDot) {
        m.heatLevel = THREE.MathUtils.clamp(
          m.heatLevel + (isHeat ? evo.thermalDelta : -evo.thermalDelta),
          -1,
          1,
        );
        // Fixed single efficiency multiplier (eliminated legacy damageMult^2 bug!)
        const eff = calcSkillEfficiency(0, subGpa, weightedGpa, m.gpa);
        this.membranes.damageMembrane(m, evo.baseDamage * eff.damageMult, undefined, true);
        hits++;

        // >=3.0 Chemistry Milestone Evolutions: Thermal Detonation (Heat) & Deep Freeze Brittle (Freeze)!
        if (isHeat && evo.canDetonate && m.heatLevel >= 0.92 && !m.defeated) {
          m.heatLevel = 0.35;
          detonations.push({ x: m.pos.x, y: m.pos.y + 0.7, z: m.pos.z });
        } else if (!isHeat && evo.canDeepFreeze && m.heatLevel <= -0.92 && !m.defeated) {
          m.fragileTimer = Math.max(m.fragileTimer, 4.5);
        }
      }
    }

    for (const det of detonations) {
      this.spawnShockRing(det.x, det.y, det.z, 0xff6a2e, evo.detonateRadius, 0.38);
      const rSq = evo.detonateRadius * evo.detonateRadius;
      for (const other of this.membranes.actors) {
        if (other.defeated || !other.group.visible) continue;
        const dx = other.pos.x - det.x;
        const dz = other.pos.z - det.z;
        const dSq = dx * dx + dz * dz;
        if (dSq <= rSq) {
          const d = Math.max(0.1, Math.sqrt(dSq));
          this.membranes.damageMembrane(
            other,
            evo.detonateDamage,
            new THREE.Vector3((dx / d) * 6.5, 6.2, (dz / d) * 6.5),
            true,
          );
        }
      }
    }

    ctx.recordSubjectUse('chemistry', 8 + hits * 4);
    this.audio.playSkillCast('chemistry');
  }

  private castBioZone(ctx: SkillContext, subGpa: number, staminaCost: number): void {
    ctx.consumeStamina(staminaCost);
    const evo = calcBiologyEvolution(subGpa);
    const center = ctx.playerPos.clone().addScaledVector(ctx.playerForward, 7.5);
    center.y = ctx.playerPos.y - 0.6;

    const geo = new THREE.CircleGeometry(evo.zoneRadius, 24);
    geo.rotateX(-Math.PI * 0.5);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        color: evo.canCorpseRupture ? 0x5ce83e : 0x62d95c,
        transparent: true,
        opacity: 0.38,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    mesh.position.set(center.x, center.y + 0.15, center.z);
    this.vfxGroup.add(mesh);

    this.bioZones.push({
      mesh,
      center,
      radius: evo.zoneRadius,
      life: evo.zoneDuration,
      dotDps: evo.dotDps,
      spreadRadius: evo.spreadRadius,
      canCorpseRupture: evo.canCorpseRupture,
      ruptureRadius: evo.ruptureRadius,
      ruptureDamage: evo.ruptureDamage,
    });
    ctx.recordSubjectUse('biology', 9);
    this.audio.playSkillCast('biology');
  }

  update(dt: number, elapsed: number, ctx: SkillContext): void {
    const weightedGpa = calcWeightedGpa(ctx.subjectGpas);
    const emGpa = ctx.subjectGpas.electromagnetism ?? 1.5;
    const csGpa = ctx.subjectGpas.programming ?? 1.5;
    const emEvo = calcElectromagnetismEvolution(emGpa);
    const csEvo = calcProgrammingEvolution(csGpa);

    // 1. Tick primary & secondary cooldowns
    for (const k of Object.keys(this.cooldowns)) {
      if (this.cooldowns[k] > 0) this.cooldowns[k] = Math.max(0, this.cooldowns[k] - dt);
    }
    for (const k of Object.keys(this.secondaryCooldowns)) {
      if (this.secondaryCooldowns[k] > 0) {
        this.secondaryCooldowns[k] = Math.max(0, this.secondaryCooldowns[k] - dt);
      }
    }
    if (this.bioSlowSec > 0) this.bioSlowSec = Math.max(0, this.bioSlowSec - dt);
    if (this.novelFatigue > 0) this.novelFatigue = Math.max(0, this.novelFatigue - dt * 0.22);

    // 2. Continuous EM Levitation & 3.7 EM Field stamina drain (scales down with EM GPA!)
    if (this.emLevitate) {
      if (!ctx.consumeStamina(emEvo.levitateDrain * dt)) {
        this.emLevitate = false;
      }
    }
    if (this.emField) {
      this.emFieldSphere.visible = true;
      this.emFieldSphere.scale.setScalar(emEvo.fieldRadius * 0.45);
      this.emFieldSphere.position.copy(ctx.playerPos);
      this.emFieldSphere.rotation.y += dt * 1.2;
      if (!ctx.consumeStamina(emEvo.fieldDrain * dt)) {
        this.emField = false;
        this.emFieldSphere.visible = false;
      }
    } else {
      this.emFieldSphere.visible = false;
    }

    // 3. Programming Logic Firewall shield (upkeep scales down with Programming GPA!)
    if (this.firewallActive && this.firewallTimer > 0) {
      this.firewallTimer -= dt;
      this.firewallShield.visible = true;
      this.firewallShield.position.copy(ctx.camera.position).addScaledVector(ctx.playerForward, 2.2);
      this.firewallShield.lookAt(ctx.camera.position);
      if (this.firewallTimer <= 0 || !ctx.consumeStamina(csEvo.upkeepDrain * dt)) {
        this.firewallActive = false;
        this.firewallTimer = 0;
        this.firewallShield.visible = false;
      }
    } else {
      this.firewallShield.visible = false;
    }

    // 4. Thermal Cone flash
    if (this.thermalConeTimer > 0) {
      this.thermalConeTimer -= dt;
      this.thermalCone.position.copy(ctx.camera.position).add(new THREE.Vector3(0, -0.2, 0));
      this.thermalCone.lookAt(ctx.camera.position.clone().add(ctx.playerForward));
      if (this.thermalConeTimer <= 0) this.thermalCone.visible = false;
    }

    // 5. Math Analysis Sequence Projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      p.mesh.rotation.x += dt * 8;
      p.mesh.rotation.y += dt * 6;

      let hit = false;
      for (const m of this.membranes.actors) {
        if (m.defeated || !m.group.visible) continue;
        const hitY = m.pos.y + 0.85 * m.baseScale;
        if (Math.hypot(p.pos.x - m.pos.x, p.pos.y - hitY, p.pos.z - m.pos.z) < 1.15 + m.baseScale * 0.65) {
          const eff = calcSkillEfficiency(0, p.subjectGpa, weightedGpa, m.gpa);
          const dmg = p.value >= 0 ? p.value * eff.damageMult : p.value;
          const kb = p.vel.clone().normalize().multiplyScalar(p.value >= 0 ? 4.2 : 0);
          this.membranes.damageMembrane(m, dmg, kb);
          hit = true;
          break;
        }
      }

      if (hit || p.life <= 0) {
        this.vfxGroup.remove(p.mesh);
        p.mesh.geometry.dispose();
        (p.mesh.material as THREE.Material).dispose();
        this.projectiles.splice(i, 1);
      }
    }

    // 6. Math Analysis 3.7 Vertical Planar Coordinate Axis (GPA-evolved rapid f(x)->0 collapse!)
    if (this.mathAxisTimer > 0) {
      this.mathAxisTimer -= dt;
      if (!ctx.consumeStamina(3.5 * dt) || this.mathAxisTimer <= 0) {
        this.clearMathAxis();
      } else {
        const wSq = this.mathAxisWidth * this.mathAxisWidth;
        for (const m of this.membranes.actors) {
          if (m.defeated || !m.group.visible) continue;
          const relX = m.pos.x - this.mathAxisOrigin.x;
          const relZ = m.pos.z - this.mathAxisOrigin.z;
          const proj = relX * this.mathAxisDir.x + relZ * this.mathAxisDir.z;
          if (proj > 0 && proj < this.mathAxisLength) {
            const perpSq =
              (relX - proj * this.mathAxisDir.x) ** 2 +
              (relZ - proj * this.mathAxisDir.z) ** 2;
            if (perpSq < wSq) {
              const shrinkRate = (this.mathAxisShrinkRate + proj * 0.015) * dt;
              this.membranes.shrinkMembrane(m, shrinkRate);
            }
          }
        }
      }
    }

    // 7. Linear Algebra Camera-Driven Transform Cube (capture radius matches visual cube + >=3.0 spatial pull!)
    if (this.laCubeTimer > 0 && this.laCubeMesh) {
      this.laCubeTimer -= dt;
      const dYaw = Math.abs(ctx.playerYaw - this.prevYaw);
      const dPitch = Math.abs(ctx.playerPitch - this.prevPitch);
      const angVel = (dYaw + dPitch) / Math.max(0.001, dt);
      this.prevYaw = ctx.playerYaw;
      this.prevPitch = ctx.playerPitch;

      const laGpa = ctx.subjectGpas.linearalgebra ?? 1.3;
      const laEvo = calcLinearAlgebraEvolution(laGpa);
      if (angVel > laEvo.maxAngVel) {
        ctx.consumeStamina(6);
        this.laCubeTimer = 0;
      } else {
        this.laCubeMesh.scale.set(
          1 + Math.sin(elapsed * 6) * 0.16,
          1 - Math.min(0.45, angVel * 0.10),
          1 + Math.cos(elapsed * 6) * 0.16,
        );
        const capR2 = this.laCaptureRadius * this.laCaptureRadius;
        for (const m of this.membranes.actors) {
          if (m.defeated || !m.group.visible) continue;
          const dx = this.laCubeCenter.x - m.pos.x;
          const dz = this.laCubeCenter.z - m.pos.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < capR2) {
            m.linearFrozenTimer = 0.25;
            // >=3.0 Spatial Squeeze Pull: draws trapped membranes tightly into cube center!
            if (this.laPullStrength > 0 && dSq > 0.36 && !m.isFloatingBoss) {
              const d = Math.sqrt(dSq);
              const step = Math.min(d - 0.5, this.laPullStrength * dt);
              const nx = m.pos.x + (dx / d) * step;
              const nz = m.pos.z + (dz / d) * step;
              if (!this.membranes.isInsideBuilding(nx, nz)) {
                m.pos.x = nx;
                m.pos.z = nz;
              }
            }
            const baseDps = (16 + angVel * 18) * laEvo.dpsMult;
            this.membranes.damageMembrane(m, baseDps * dt, undefined, true);
          }
        }
      }

      if (this.laCubeTimer <= 0) {
        this.vfxGroup.remove(this.laCubeMesh);
        this.laCubeMesh.geometry.dispose();
        this.laCubeMesh = null;
      }
    }

    // 8. Bio-Hazard Contagious Zones (GPA-scaled DoT & >=3.0 corpse rupture!)
    for (let i = this.bioZones.length - 1; i >= 0; i--) {
      const z = this.bioZones[i];
      z.life -= dt;
      const pulse = 0.96 + Math.sin(elapsed * 5 + i) * 0.06;
      z.mesh.scale.set(pulse, 1, pulse);
      const rSq = z.radius * z.radius;
      for (const m of this.membranes.actors) {
        if (m.defeated || !m.group.visible) continue;
        const dx = m.pos.x - z.center.x;
        const dz = m.pos.z - z.center.z;
        if (dx * dx + dz * dz < rSq) {
          if (m.infectedTimer <= 0.1) {
            ctx.recordSubjectUse('biology', 8);
          }
          m.infectedTimer = Math.max(m.infectedTimer, 6.5);
          m.infectedDps = Math.max(m.infectedDps, z.dotDps);
          m.infectedSpreadRadius = Math.max(m.infectedSpreadRadius, z.spreadRadius);
          m.infectedCanRupture = m.infectedCanRupture || z.canCorpseRupture;
          m.infectedRuptureRadius = Math.max(m.infectedRuptureRadius, z.ruptureRadius);
          m.infectedRuptureDamage = Math.max(m.infectedRuptureDamage, z.ruptureDamage);
        }
      }
      if (
        !this.firewallActive &&
        (ctx.playerPos.x - z.center.x) ** 2 + (ctx.playerPos.z - z.center.z) ** 2 < rSq
      ) {
        this.bioSlowSec = 1.2;
      }

      if (z.life <= 0) {
        this.vfxGroup.remove(z.mesh);
        z.mesh.geometry.dispose();
        (z.mesh.material as THREE.Material).dispose();
        this.bioZones.splice(i, 1);
      }
    }

    // 9. Shockwave rings (Mechanics 3.7, Chemistry Thermal Detonation, Programming Counter-Pulse)
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= dt;
      const t = 1 - Math.max(0, sw.life / sw.maxLife);
      const sc = 1 + t * sw.maxRadius;
      sw.mesh.scale.set(sc, 1, sc);
      (sw.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.85 * (1 - t));
      if (sw.life <= 0) {
        this.vfxGroup.remove(sw.mesh);
        sw.mesh.geometry.dispose();
        (sw.mesh.material as THREE.Material).dispose();
        this.shockwaves.splice(i, 1);
      }
    }
  }
}
