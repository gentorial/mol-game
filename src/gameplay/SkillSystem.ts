import * as THREE from 'three';
import {
  SUBJECTS,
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
 * Full 8-Textbook Skill Engine implementing every subject in 《膜游戏想法》:
 *  1. 数学分析 (Sequence Barrage a0..an + 3.7 Vertical Planar Coordinate Axis f(x)->0)
 *  2. 线性代数 (Camera-driven 3D Linear Transform Cube freezing & compressing membranes)
 *  3. 力学与理论力学 (Rapier3D Dynamic Rigid Bodies + 3.7 Radial Repulsion Wave)
 *  4. 电磁学 (EM Levitation/Inertia Glide + 3.7 Blue Lorentz Deflection Field)
 *  5. 无机化学 (Toggle Heat=red expand/float vs Freeze=blue shrink/slow cone)
 *  6. 程序设计与计算思维 (Hexagonal Logic Firewall Shield blocking membrane skills & worships)
 *  7. 生物实验安全与防护 (Contagious Bio-Hazard Zone applying spreading DoT & slow)
 *  8. 小说 (Zero-cost Stamina Surge inversely scaled by GPA)
 */
export class SkillSystem {
  private readonly membranes: MembranePrototype;
  private readonly physics: PhysicsWorld;
  private readonly audio: AudioManager;
  private readonly vfxGroup = new THREE.Group();

  readonly cooldowns: Record<string, number> = {};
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

  // 3.7 Math Analysis Vertical Planar Coordinate Axis
  private mathAxisGroup: THREE.Group | null = null;
  private mathAxisOrigin = new THREE.Vector3();
  private mathAxisDir = new THREE.Vector3(0, 0, -1);
  private mathAxisTimer = 0;

  // Linear Algebra Transform Cube
  private laCubeMesh: THREE.LineSegments | null = null;
  private laCubeCenter = new THREE.Vector3();
  private laCubeTimer = 0;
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

    for (const s of SUBJECTS) this.cooldowns[s.id] = 0;

    // EM 3.7 glowing blue Lorentz deflection field sphere
    this.emFieldSphere = new THREE.Mesh(
      new THREE.SphereGeometry(4.2, 20, 14),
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

    // Programming Hexagonal Logic Firewall Shield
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

    // Chemistry Heat/Freeze Cone
    const coneGeo = new THREE.ConeGeometry(3.4, 9.5, 16, 1, true);
    coneGeo.rotateX(Math.PI * 0.5);
    coneGeo.translate(0, 0, -4.75);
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
      ctx.notify('精神力不足！切到 [8]《小说》可零消耗加速恢复');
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
        this.membranes.spawnMechanicsRigidBody(
          ctx.camera.position,
          ctx.playerForward,
          0.9 + (subGpa - 1) * 0.14,
        );
        ctx.recordSubjectUse('mechanics', 9);
        this.audio.playSkillCast('mechanics');
        break;
      case 'electromagnetism':
        this.emLevitate = !this.emLevitate;
        if (this.emLevitate) {
          ctx.consumeStamina(eff.staminaCost * 0.5);
          ctx.recordSubjectUse('electromagnetism', 8);
          ctx.notify('⚡ 电磁惯性浮空已开启（Shift 滑行冲刺，再按关闭）');
        } else {
          ctx.notify('⚡ 电磁惯性浮空已关闭');
        }
        this.audio.playSkillCast('electromagnetism');
        break;
      case 'chemistry':
        this.castChemistryCone(ctx, subGpa, eff.staminaCost, eff.damageMult);
        break;
      case 'programming':
        ctx.consumeStamina(eff.staminaCost);
        this.firewallActive = true;
        this.firewallTimer = 4.2 + (subGpa - 1.0) * 0.7;
        ctx.recordSubjectUse('programming', 10);
        this.audio.playSkillCast('programming');
        ctx.notify('⌘ 逻辑防火墙展开：免疫前方膜的技能与膜拜！');
        break;
      case 'biology':
        this.castBioZone(ctx, subGpa, eff.staminaCost);
        break;
      case 'novel': {
        // Per 《膜游戏想法》: Higher GPA reduces novel stamina recovery!
        const gpaPenalty = Math.max(0.28, 1.3 - (weightedGpa - 1.0) * 0.3);
        const burst = Math.round(11 * gpaPenalty);
        ctx.addStamina(burst);
        ctx.recordSubjectUse('novel', 6);
        this.audio.playSkillCast('novel');
        ctx.notify(`📖 偷看《小说》翻页回蓝 +${burst}（GPA 越高摸鱼收益越低）`);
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
      ctx.notify(
        this.chemMode === 'heat'
          ? '⚗ 无机化学切换为：【加热膨胀飘浮模式】'
          : '⚗ 无机化学切换为：【制冷缩小迟缓模式】',
      );
      return;
    }

    if (bookId === 'mathanalysis') {
      if (subGpa < 3.7) {
        ctx.notify(`∫ 数学分析 3.7 坐标系尚未解锁（当前 ${subGpa.toFixed(1)} / 需 ≥ 3.7）`);
        return;
      }
      if (this.mathAxisTimer > 0) {
        this.clearMathAxis();
        ctx.notify('∫ 已收起 f(x)→0 平面直角坐标系');
        return;
      }
      const eff = calcSkillEfficiency(14, subGpa, weightedGpa);
      if (!ctx.consumeStamina(eff.staminaCost)) {
        ctx.notify('精神力不足，无法建立坐标系');
        return;
      }
      this.spawnMathAxis(ctx);
      ctx.recordSubjectUse('mathanalysis', 14);
      this.audio.playSkillCast('mathanalysis');
      ctx.notify('∫ 已立起平面直角坐标系 f(x)→0！沿 X 轴缩小沿途之膜！');
      return;
    }

    if (bookId === 'mechanics') {
      if (subGpa < 3.7) {
        ctx.notify(`⚙ 力学 3.7 径向斥力波尚未解锁（当前 ${subGpa.toFixed(1)} / 需 ≥ 3.7）`);
        return;
      }
      const eff = calcSkillEfficiency(15, subGpa, weightedGpa);
      if (!ctx.consumeStamina(eff.staminaCost)) {
        ctx.notify('精神力不足，无法释放径向斥力波');
        return;
      }
      this.castMechanicsShockwave(ctx, subGpa);
      ctx.recordSubjectUse('mechanics', 15);
      this.audio.playSkillCast('mechanics');
      ctx.notify('⚙ 径向斥力冲击波！击飞周围之膜与刚体！');
      return;
    }

    if (bookId === 'electromagnetism') {
      if (subGpa < 3.7) {
        ctx.notify(`⚡ 电磁学 3.7 洛伦兹偏转场尚未解锁（当前 ${subGpa.toFixed(1)} / 需 ≥ 3.7）`);
        return;
      }
      this.emField = !this.emField;
      this.audio.playSkillCast('electromagnetism');
      ctx.notify(this.emField ? '⚡ 蓝色洛伦兹偏转力场已开启：弹开跃起/漂浮之膜！' : '⚡ 洛伦兹偏转力场已关闭');
      return;
    }

    ctx.notify('当前课本暂无 [R] 进阶形态，直接点击左键或按 [G] 释放主技能');
  }

  /**
   * Attempts to block an incoming membrane worship using Programming Firewall.
   * Per 《膜游戏想法》: blocking a worship consumes substantially more stamina than blocking a book skill!
   */
  tryBlockWorship(ctx: Pick<SkillContext, 'getStamina' | 'consumeStamina' | 'notify'>): boolean {
    if (!this.firewallActive || this.firewallTimer <= 0) return false;
    const blockCost = 22;
    if (ctx.getStamina() >= blockCost) {
      ctx.consumeStamina(blockCost);
      this.audio.playSkillCast('programming');
      ctx.notify('⌘ 程设防火墙成功格挡膜拜！（精神力 -22）');
      return true;
    }
    this.firewallActive = false;
    this.firewallTimer = 0;
    ctx.notify('⌘ 精神力耗尽，防火墙被巨佬膜拜击穿！');
    return false;
  }

  private castMathSequence(ctx: SkillContext, subGpa: number, staminaCost: number): void {
    ctx.consumeStamina(staminaCost);
    this.mathSeqIndex = (this.mathSeqIndex + 1) % 8;
    // Higher GPA strongly biases positive divergent terms; low GPA risks occasional negative healing term!
    const norm = (subGpa - 1.0) / 3.3;
    const isNegative = Math.random() > 0.65 + norm * 0.32;
    const termMag = 18 + this.mathSeqIndex * (3.5 + norm * 5.0);
    const val = isNegative ? -Math.round(termMag * 0.45) : Math.round(termMag);

    const mesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.28, 0),
      new THREE.MeshBasicMaterial({ color: val >= 0 ? 0x56a3ff : 0x52d68a }),
    );
    const spawnPos = ctx.camera.position.clone().addScaledVector(ctx.playerForward, 1.5);
    mesh.position.copy(spawnPos);
    this.vfxGroup.add(mesh);

    this.projectiles.push({
      mesh,
      pos: spawnPos,
      vel: ctx.playerForward.clone().multiplyScalar(32),
      value: val,
      life: 2.4,
      subjectGpa: subGpa,
    });
    ctx.recordSubjectUse('mathanalysis', 7);
    this.audio.playSkillCast('mathanalysis');
  }

  private spawnMathAxis(ctx: SkillContext): void {
    this.clearMathAxis();
    const g = new THREE.Group();
    const dir = new THREE.Vector3(ctx.playerForward.x, 0, ctx.playerForward.z).normalize();
    if (dir.lengthSq() < 0.01) dir.set(0, 0, -1);

    this.mathAxisOrigin.copy(ctx.playerPos);
    this.mathAxisDir.copy(dir);
    this.mathAxisTimer = 6.5;

    const axisLen = 28;
    const xMat = new THREE.LineBasicMaterial({ color: 0x4aa3ff });
    const xGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.4, 0),
      new THREE.Vector3(0, 0.4, -axisLen),
    ]);
    g.add(new THREE.Line(xGeo, xMat));

    const yGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 6.5, 0),
    ]);
    g.add(new THREE.Line(yGeo, xMat));

    // Plot decaying curve y = 5 / (1 + 0.18 * x) showing lim_{x->+inf} f(x) = 0!
    const curvePts: THREE.Vector3[] = [];
    for (let i = 0; i <= 28; i++) {
      const y = 5.4 / (1 + 0.2 * i);
      curvePts.push(new THREE.Vector3(0, y, -i));
    }
    const curveGeo = new THREE.BufferGeometry().setFromPoints(curvePts);
    g.add(new THREE.Line(curveGeo, new THREE.LineBasicMaterial({ color: 0xffd166 })));

    // Translucent cylinder effect envelope
    const cylGeo = new THREE.CylinderGeometry(3.2, 1.4, axisLen, 14, 1, true);
    cylGeo.rotateX(Math.PI * 0.5);
    cylGeo.translate(0, 1.8, -axisLen * 0.5);
    const cyl = new THREE.Mesh(
      cylGeo,
      new THREE.MeshBasicMaterial({
        color: 0x5ab2ff,
        transparent: true,
        opacity: 0.14,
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
    if (this.laCubeMesh) {
      this.vfxGroup.remove(this.laCubeMesh);
      this.laCubeMesh.geometry.dispose();
    }
    const side = 6.2 + (subGpa - 1) * 0.6;
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(side, side * 0.8, side));
    this.laCubeMesh = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: 0x9b7cff }),
    );
    this.laCubeCenter.copy(ctx.playerPos).addScaledVector(ctx.playerForward, 7.2);
    this.laCubeCenter.y = ctx.playerPos.y + 1.8;
    this.laCubeMesh.position.copy(this.laCubeCenter);
    this.vfxGroup.add(this.laCubeMesh);
    this.laCubeTimer = 3.2;
    this.prevYaw = ctx.playerYaw;
    this.prevPitch = ctx.playerPitch;

    ctx.recordSubjectUse('linearalgebra', 12);
    this.audio.playSkillCast('linearalgebra');
    ctx.notify('⊞ 线性变换场已展开！转动视角压缩区域内之膜！');
  }

  private castMechanicsShockwave(ctx: SkillContext, subGpa: number): void {
    const ringGeo = new THREE.RingGeometry(0.8, 1.5, 28);
    ringGeo.rotateX(-Math.PI * 0.5);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xf48c42,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.position.set(ctx.playerPos.x, ctx.playerPos.y + 0.5, ctx.playerPos.z);
    this.vfxGroup.add(ring);
    this.shockwaves.push({ mesh: ring, life: 0.45, maxLife: 0.45, maxRadius: 15 });

    const radius = 14 + (subGpa - 3.7) * 5;
    for (const m of this.membranes.actors) {
      if (m.defeated || m.isFloatingBoss) continue;
      const dx = m.pos.x - ctx.playerPos.x;
      const dz = m.pos.z - ctx.playerPos.z;
      const d = Math.hypot(dx, dz);
      if (d < radius && d > 0.05) {
        const force = (1 - d / radius) * 20;
        this.membranes.damageMembrane(
          m,
          24,
          new THREE.Vector3((dx / d) * force, 7.5, (dz / d) * force),
        );
        m.state = 'tumble';
        m.stateTimer = 1.2;
      }
    }
    for (const rec of this.physics.dynamicBodies) {
      const t = rec.body.translation();
      const dx = t.x - ctx.playerPos.x;
      const dz = t.z - ctx.playerPos.z;
      const d = Math.hypot(dx, dz);
      if (d < radius && d > 0.1) {
        const f = (1 - d / radius) * 16;
        rec.body.setLinvel({ x: (dx / d) * f, y: 6.5, z: (dz / d) * f }, true);
      }
    }
  }

  private castChemistryCone(
    ctx: SkillContext,
    subGpa: number,
    staminaCost: number,
    damageMult: number,
  ): void {
    ctx.consumeStamina(staminaCost);
    const isHeat = this.chemMode === 'heat';
    (this.thermalCone.material as THREE.MeshBasicMaterial).color.setHex(
      isHeat ? 0xff623e : 0x4cc9ff,
    );
    this.thermalCone.visible = true;
    this.thermalConeTimer = 0.55;

    const fwd = new THREE.Vector3(ctx.playerForward.x, 0, ctx.playerForward.z).normalize();
    let hits = 0;
    for (const m of this.membranes.actors) {
      if (m.defeated) continue;
      const toM = new THREE.Vector3(m.pos.x - ctx.playerPos.x, 0, m.pos.z - ctx.playerPos.z);
      const dist = toM.length();
      if (dist > 11.5 || dist < 0.01) continue;
      toM.normalize();
      if (toM.dot(fwd) > 0.62) {
        m.heatLevel = THREE.MathUtils.clamp(
          m.heatLevel + (isHeat ? 0.68 : -0.68),
          -1,
          1,
        );
        const eff = calcSkillEfficiency(0, subGpa, calcWeightedGpa(ctx.subjectGpas), m.gpa);
        this.membranes.damageMembrane(m, 22 * damageMult * eff.damageMult);
        hits++;
      }
    }
    ctx.recordSubjectUse('chemistry', 8 + hits * 4);
    this.audio.playSkillCast('chemistry');
  }

  private castBioZone(ctx: SkillContext, subGpa: number, staminaCost: number): void {
    ctx.consumeStamina(staminaCost);
    const radius = 5.4 + (subGpa - 1) * 0.5;
    const center = ctx.playerPos.clone().addScaledVector(ctx.playerForward, 7.5);
    center.y = ctx.playerPos.y - 0.6;

    const geo = new THREE.CircleGeometry(radius, 24);
    geo.rotateX(-Math.PI * 0.5);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        color: 0x62d95c,
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    mesh.position.set(center.x, center.y + 0.15, center.z);
    this.vfxGroup.add(mesh);

    this.bioZones.push({ mesh, center, radius, life: 7.0 });
    ctx.recordSubjectUse('biology', 9);
    this.audio.playSkillCast('biology');
    ctx.notify('☣ 生安感染区已部署！进入之膜将减速掉血并互相传染');
  }

  update(dt: number, elapsed: number, ctx: SkillContext): void {
    const weightedGpa = calcWeightedGpa(ctx.subjectGpas);

    // 1. Tick cooldowns
    for (const k of Object.keys(this.cooldowns)) {
      if (this.cooldowns[k] > 0) this.cooldowns[k] = Math.max(0, this.cooldowns[k] - dt);
    }
    if (this.bioSlowSec > 0) this.bioSlowSec = Math.max(0, this.bioSlowSec - dt);

    // 2. Continuous EM Levitation & 3.7 EM Field stamina drain
    if (this.emLevitate) {
      if (!ctx.consumeStamina(3.8 * dt)) {
        this.emLevitate = false;
        ctx.notify('⚡ 精神力耗尽，电磁浮空自动解除');
      }
    }
    if (this.emField) {
      this.emFieldSphere.visible = true;
      this.emFieldSphere.position.copy(ctx.playerPos);
      this.emFieldSphere.rotation.y += dt * 0.9;
      if (!ctx.consumeStamina(3.2 * dt)) {
        this.emField = false;
        this.emFieldSphere.visible = false;
        ctx.notify('⚡ 精神力耗尽，洛伦兹偏转场自动关闭');
      }
    } else {
      this.emFieldSphere.visible = false;
    }

    // 3. Programming Logic Firewall shield
    if (this.firewallActive && this.firewallTimer > 0) {
      this.firewallTimer -= dt;
      this.firewallShield.visible = true;
      this.firewallShield.position.copy(ctx.camera.position).addScaledVector(ctx.playerForward, 2.2);
      this.firewallShield.lookAt(ctx.camera.position);
      if (this.firewallTimer <= 0 || !ctx.consumeStamina(4.2 * dt)) {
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
        if (m.defeated) continue;
        const hitY = m.pos.y + 0.85 * m.baseScale;
        if (Math.hypot(p.pos.x - m.pos.x, p.pos.y - hitY, p.pos.z - m.pos.z) < 1.15 + m.baseScale * 0.65) {
          const eff = calcSkillEfficiency(0, p.subjectGpa, weightedGpa, m.gpa);
          const dmg = p.value >= 0 ? p.value * eff.damageMult : p.value;
          const kb = p.vel.clone().normalize().multiplyScalar(p.value >= 0 ? 4.5 : 0);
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

    // 6. Math Analysis 3.7 Vertical Planar Coordinate Axis (lim f(x) -> 0 shrinking!)
    if (this.mathAxisTimer > 0) {
      this.mathAxisTimer -= dt;
      if (!ctx.consumeStamina(4.5 * dt) || this.mathAxisTimer <= 0) {
        this.clearMathAxis();
      } else {
        for (const m of this.membranes.actors) {
          if (m.defeated) continue;
          const rel = new THREE.Vector3().subVectors(m.pos, this.mathAxisOrigin);
          const proj = rel.x * this.mathAxisDir.x + rel.z * this.mathAxisDir.z;
          if (proj > 0 && proj < 28) {
            const perpSq =
              (rel.x - proj * this.mathAxisDir.x) ** 2 +
              (rel.z - proj * this.mathAxisDir.z) ** 2;
            if (perpSq < 4.5 * 4.5) {
              // Shrink faster the further along +X!
              const shrinkRate = (0.14 + proj * 0.012) * dt;
              this.membranes.shrinkMembrane(m, shrinkRate);
            }
          }
        }
      }
    }

    // 7. Linear Algebra Camera-Driven Transform Cube
    if (this.laCubeTimer > 0 && this.laCubeMesh) {
      this.laCubeTimer -= dt;
      const dYaw = Math.abs(ctx.playerYaw - this.prevYaw);
      const dPitch = Math.abs(ctx.playerPitch - this.prevPitch);
      const angVel = (dYaw + dPitch) / Math.max(0.001, dt);
      this.prevYaw = ctx.playerYaw;
      this.prevPitch = ctx.playerPitch;

      const laGpa = ctx.subjectGpas.linearalgebra ?? 1.3;
      const maxAngVel = laGpa >= 4.3 ? 999 : 2.8 + (laGpa - 1) * 1.4;
      if (angVel > maxAngVel) {
        // Per 《膜游戏想法》: Exceeding angular velocity cap cancels transform & penalizes 1.5x stamina!
        ctx.consumeStamina(12);
        this.laCubeTimer = 0;
        ctx.notify('⊞ 视角转动过快超过线代角速度上限，变换中断！');
      } else {
        this.laCubeMesh.scale.set(
          1 + Math.sin(elapsed * 6) * 0.18,
          1 - Math.min(0.45, angVel * 0.12),
          1 + Math.cos(elapsed * 6) * 0.18,
        );
        for (const m of this.membranes.actors) {
          if (m.defeated) continue;
          if (m.pos.distanceTo(this.laCubeCenter) < 5.2) {
            m.linearFrozenTimer = 0.25;
            if (angVel > 0.35) {
              this.membranes.damageMembrane(m, (16 + angVel * 18) * dt);
            }
          }
        }
      }

      if (this.laCubeTimer <= 0) {
        this.vfxGroup.remove(this.laCubeMesh);
        this.laCubeMesh.geometry.dispose();
        this.laCubeMesh = null;
      }
    }

    // 8. Bio-Hazard Contagious Zones
    for (let i = this.bioZones.length - 1; i >= 0; i--) {
      const z = this.bioZones[i];
      z.life -= dt;
      const pulse = 0.96 + Math.sin(elapsed * 5 + i) * 0.06;
      z.mesh.scale.set(pulse, 1, pulse);
      for (const m of this.membranes.actors) {
        if (m.defeated) continue;
        if (Math.hypot(m.pos.x - z.center.x, m.pos.z - z.center.z) < z.radius) {
          if (m.infectedTimer <= 0.1) {
            // Per spec: each newly infected membrane counts toward biology usage!
            ctx.recordSubjectUse('biology', 8);
          }
          m.infectedTimer = Math.max(m.infectedTimer, 6.5);
        }
      }
      // Player also gets slowed inside bio zone without Programming Firewall!
      if (
        !this.firewallActive &&
        Math.hypot(ctx.playerPos.x - z.center.x, ctx.playerPos.z - z.center.z) < z.radius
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

    // 9. Shockwave rings
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= dt;
      const t = 1 - sw.life / sw.maxLife;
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
