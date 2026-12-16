import * as THREE from 'three';
import type {
  ContextPrompt,
  HudSnapshot,
  ScreenPhase,
  TeleportLocation,
} from '@/types/world';
import { ToonMaterials } from '@/render/ToonMaterials';
import { AnimePostProcess } from '@/render/AnimePostProcess';
import { SkyAndSun } from '@/render/SkyAndSun';
import { PhysicsWorld } from '@/physics/PhysicsWorld';
import { loadCampusAssets } from '@/world/AssetLoader';
import { buildCampusWorld, type BuiltCampusWorld } from '@/world/CampusBuilder';
import { PlayerController } from '@/gameplay/PlayerController';
import { MembranePrototype } from '@/gameplay/MembranePrototype';
import { MembraneSquadSystem } from '@/gameplay/MembraneSquadSystem';
import { SkillSystem, type SkillContext } from '@/gameplay/SkillSystem';
import {
  CLASS_LEVELS,
  ClassScheduleSystem,
  type ActiveQuestState,
} from '@/gameplay/ClassScheduleSystem';
import {
  advanceSubjectProgress,
  BASE_MAX_STAMINA,
  calcNaturalStaminaRegen,
  calcNovelRecovery,
  calcWeightedGpa,
  CAT_OVERCHARGE_STAMINA,
  dropSubjectGpa,
  NOVEL_MOVE_SPEED_MULT,
  SUBJECTS,
} from '@/gameplay/GameData';
import {
  createDefaultSettings,
  createNewSave,
  loadSaveGame,
  persistSaveGame,
  type GameMode,
  type GraphicsQuality,
  type PlayerProfile,
  type PlayerSettings,
  type SaveGameData,
} from '@/gameplay/SaveManager';
import { AudioManager } from '@/audio/AudioManager';
import { polyContains } from '@/world/CoordinateSystem';

export interface MolGameDebugApi {
  ready: boolean;
  teleports: TeleportLocation[];
  teleport: (id: string) => boolean;
  setCameraPose: (x: number, footY: number, z: number, yaw: number, pitch: number) => void;
  setWireDebug: (enabled: boolean) => void;
  setPostProcess: (enabled: boolean) => void;
  setFlyMode: (enabled: boolean) => void;
  setQuality: (q: GraphicsQuality) => void;
  startFreeRoam: () => void;
  startCampaign: (profile?: Partial<PlayerProfile>) => void;
  selectBook: (idx: number) => void;
  triggerPrimary: () => void;
  triggerSecondary: () => void;
  spawnRigidBody: () => void;
  spawnEbikeSquad: () => void;
  getSquadState: () => ReturnType<MembraneSquadSystem['getDebugState']>;
  toggleVehicle: () => void;
  getSnapshot: () => HudSnapshot;
  getPerfStats: () => {
    fps: number;
    calls: number;
    triangles: number;
    geometries: number;
    textures: number;
  };
}

declare global {
  interface Window {
    __MOL_GAME__?: MolGameDebugApi;
  }
}

export class GameEngine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly materials: ToonMaterials;
  readonly postProcess: AnimePostProcess;
  readonly sky: SkyAndSun;
  readonly physics: PhysicsWorld;
  readonly audio: AudioManager;

  world: BuiltCampusWorld | null = null;
  player: PlayerController | null = null;
  membranes: MembranePrototype | null = null;
  squads: MembraneSquadSystem | null = null;
  skills: SkillSystem | null = null;
  schedule: ClassScheduleSystem | null = null;

  save: SaveGameData | null = null;
  settings: PlayerSettings = createDefaultSettings();
  phase: ScreenPhase = 'title';
  mode: GameMode = 'campaign';

  private rafId = 0;
  private disposed = false;
  private lastTime = performance.now();
  private elapsed = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private shadowFrameTick = 0;
  private lastShadowFocus = new THREE.Vector3(99999, 99999, 99999);
  private hudTimer = 0;
  private cullTimer = 0;
  private cullTargets: THREE.Object3D[] = [];
  private statusToast = '';
  private hitFlash = 0;
  private coffeeBoostSec = 0;
  private worshipCooldown = 0;
  private activePrompt: ContextPrompt | null = null;
  private activeWorshipPrompt: ContextPrompt | null = null;
  private lastQuestState: ActiveQuestState | null = null;
  private uiModalOpen = false;
  private elevatorPanelOpen = false;
  private elevatorRide: {
    fromFloor: number;
    toFloor: number;
    stage: 'opening' | 'boarding' | 'closing' | 'moving' | 'exiting';
    t: number;
    displayFloor: number;
    startX: number;
    startZ: number;
    startYaw: number;
    playedExitDing: boolean;
  } | null = null;
  private elevatorExitDoorClose: { floor: number; t: number } | null = null;

  readonly subjectGpas: Record<string, number> = {};
  readonly subjectProgress: Record<string, number> = {};
  stamina = BASE_MAX_STAMINA;
  readonly maxStamina = BASE_MAX_STAMINA;
  readonly catOverchargeStamina = CAT_OVERCHARGE_STAMINA;

  onHudUpdate?: (snap: HudSnapshot) => void;
  onToast?: (msg: string) => void;
  onUiShortcut?: (action: 'map' | 'transcript' | 'settings') => void;

  constructor(private readonly container: HTMLElement) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      64,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.3,
      2000,
    );
    this.scene.add(this.camera);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.15));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    container.appendChild(this.renderer.domElement);

    this.materials = new ToonMaterials();
    this.sky = new SkyAndSun(this.scene);
    this.postProcess = new AnimePostProcess(
      this.renderer,
      this.scene,
      this.camera,
      Math.max(1, container.clientWidth),
      Math.max(1, container.clientHeight),
    );
    this.postProcess.excludeFromGBuffer(this.sky.group);
    this.physics = new PhysicsWorld();
    this.audio = new AudioManager();

    for (const s of SUBJECTS) {
      this.subjectGpas[s.id] = 1.5;
      this.subjectProgress[s.id] = 20;
    }

    const existing = loadSaveGame();
    if (existing) {
      this.save = existing;
      this.settings = { ...existing.settings };
      Object.assign(this.subjectGpas, existing.subjectGpas);
      Object.assign(this.subjectProgress, existing.subjectProgress);
    }

    window.addEventListener('resize', this.onResize);
  }

  async init(onProgress?: (pct: number, label: string) => void): Promise<BuiltCampusWorld> {
    const assets = await loadCampusAssets(this.materials, onProgress);

    onProgress?.(68, '初始化物理...');
    await this.physics.init(this.scene);

    onProgress?.(80, '构建校园...');
    const campus = buildCampusWorld(assets, this.materials, this.physics);
    this.world = campus;
    this.scene.add(campus.group);
    this.cullTargets = [];
    campus.group.traverse((obj) => {
      if (obj.userData?.distanceCullCenter) this.cullTargets.push(obj);
      // Ensure EVERY InstancedMesh across the entire world (trees, stone fence piers, flowerbeds,
      // road curbs/lamps/cones, AC units, etc.) has valid bounds and never pops/flickers on camera rotation!
      if (obj instanceof THREE.InstancedMesh) {
        obj.computeBoundingSphere();
        obj.frustumCulled = false;
      }
    });

    // Ensure 1958 Coffee interactive point exists if cafe building is present
    const cafe1958 = campus.buildings.find((b) => b.id === 'cafe_1958' || b.name.includes('1958'));
    if (cafe1958) {
      campus.interactables.push({
        id: 'cafe_1958_coffee',
        kind: 'coffee',
        label: '1958 拿铁',
        x: cafe1958.center.x,
        y: cafe1958.baseY + 1.2,
        z: cafe1958.bbox.maxz + 3.5,
        radius: 5.5,
      });
    }

    this.player = new PlayerController(
      this.camera,
      this.physics,
      this.materials,
      this.renderer.domElement,
    );
    const orbModel = assets.models.get('membrane_orb');
    if (orbModel) {
      this.sky.setSunOrbModel(orbModel);
    }
    this.membranes = new MembranePrototype(
      this.scene,
      campus.terrain,
      this.materials,
      this.physics,
      assets.models,
    );
    this.squads = new MembraneSquadSystem(
      this.scene,
      campus.terrain,
      this.materials,
      this.membranes,
      this.audio,
      assets.models,
      campus.waterPolys,
    );
    this.skills = new SkillSystem(this.scene, this.membranes, this.physics, this.audio);
    this.schedule = new ClassScheduleSystem(this.scene);

    this.membranes.onPlayerWorshipped = ({ knockDir }) => {
      if (this.phase !== 'playing') return;
      if (this.skills?.tryBlockWorship(this.makeSkillCtx())) return;

      this.hitFlash = 1.0;
      this.audio.playHitPlayer();
      this.player?.applyHitImpulse(knockDir, 0.55);

      if (this.save) {
        this.save.stats.worshippedCount++;
      }

      const activeId = this.player?.getActiveBookId();
      const drop = dropSubjectGpa(this.subjectGpas, activeId);
      const subName = SUBJECTS.find((s) => s.id === drop.subjectId)?.short ?? '综合';
      if (drop.failed && this.mode === 'campaign') {
        this.enterPhase('failed');
      } else {
        this.notify(`${subName} GPA ${drop.oldGpa.toFixed(1)}→${drop.newGpa.toFixed(1)}`);
      }
      this.syncSave();
    };

    this.membranes.onMembraneDefeated = (actor) => {
      this.audio.playMembraneDefeat();
      if (this.save) {
        this.save.stats.defeatedMembranes++;
        if (actor.isBoss && !this.save.defeatedBossIds.includes(actor.id)) {
          this.save.defeatedBossIds.push(actor.id);
        }
        this.syncSave();
      }
      const activeBook = this.player?.getActiveBookId() ?? 'mechanics';
      const xpReward = actor.isBoss ? 55 : actor.archetype === 'mimic' ? 42 : actor.archetype === 'tank' ? 32 : 22;
      this.recordSubjectUse(activeBook, xpReward);
      if (actor.isBoss) {
        this.notify(`★ 膜服 ${actor.name}`);
      }
    };

    this.membranes.spawnCampusDemoMembranes(
      campus.buildings,
      this.save?.defeatedBossIds ?? [],
      1.0,
      campus.waterPolys,
      campus.campusBounds,
    );
    this.squads.spawnDefaultCampusSquads(campus.buildings, 1.0);

    this.player.onToggleWireDebug = () => {
      const next = !this.physics.isDebugVisible();
      this.physics.setDebugVisible(next);
      this.notify(next ? 'F3 线框开' : 'F3 线框关');
    };
    this.player.onTogglePostProcess = () => {
      this.postProcess.enabled = !this.postProcess.enabled;
      this.notify(this.postProcess.enabled ? 'F4 描边开' : 'F4 描边关');
    };
    this.player.onPrimaryAction = () => this.triggerPrimaryAction();
    this.player.onSecondaryAction = () => this.triggerSecondaryAction();
    this.player.onClearRigidBodies = () => {
      this.physics.clearDynamicBodies(this.scene);
    };
    this.player.onInteract = () => this.tryInteract();
    this.player.onWorship = () => this.tryPlayerWorship();
    this.player.onToggleVehicle = () => this.toggleVehicle();
    this.player.onSpawnSquadAmbush = () => this.spawnSquadAmbush();
    this.player.onToggleMap = () => this.onUiShortcut?.('map');
    this.player.onToggleTranscript = () => this.onUiShortcut?.('transcript');
    this.player.onToggleSettings = () => this.onUiShortcut?.('settings');

    // Apply saved graphics/audio/sensitivity settings
    this.applySettings(this.settings);

    // Park player initially at Teach 3 South Plaza for scenic Title Screen orbit
    const startSpot = campus.teleports.find((t) => t.id === 'teach3_south') ?? campus.teleports[0];
    if (startSpot) {
      this.player.teleport(startSpot.x, startSpot.y, startSpot.z, startSpot.yaw, -0.04);
    }
    this.enterPhase('title');

    window.__MOL_GAME__ = {
      ready: true,
      teleports: campus.teleports,
      teleport: (id: string) => this.teleportById(id),
      setCameraPose: (x, footY, z, yaw, pitch) => {
        if (this.phase === 'title') this.startFreeRoam();
        this.player?.teleport(x, footY, z, yaw, pitch);
      },
      setWireDebug: (enabled) => this.physics.setDebugVisible(enabled),
      setPostProcess: (enabled) => {
        this.postProcess.enabled = enabled;
      },
      setFlyMode: (enabled) => {
        if (this.player) this.player.flyMode = enabled;
      },
      setQuality: (q) => this.applySettings({ ...this.settings, quality: q }),
      startFreeRoam: () => this.startFreeRoam(),
      startCampaign: (profile) =>
        this.startNewGame(
          {
            playerName: profile?.playerName ?? '蜗壳萌新',
            deptId: profile?.deptId ?? 'physics',
            shirtColor: profile?.shirtColor ?? '#3b73c4',
            backpackColor: profile?.backpackColor ?? '#c88446',
            startDormId: profile?.startDormId ?? 'mid_dorm6_1114',
          },
          'campaign',
        ),
      selectBook: (idx) => this.player?.selectBook(idx),
      triggerPrimary: () => this.triggerPrimaryAction(),
      triggerSecondary: () => this.triggerSecondaryAction(),
      spawnRigidBody: () => {
        this.player?.selectBook(2);
        this.triggerPrimaryAction();
      },
      spawnEbikeSquad: () => this.spawnSquadAmbush(),
      getSquadState: () => this.squads?.getDebugState() ?? [],
      toggleVehicle: () => this.toggleVehicle(),
      getSnapshot: () => this.buildSnapshot(),
      getPerfStats: () => ({
        fps: this.currentFps,
        calls: this.postProcess.lastSceneDrawCalls || this.renderer.info.render.calls,
        triangles: this.postProcess.lastSceneTriangles || this.renderer.info.render.triangles,
        geometries: this.renderer.info.memory.geometries,
        textures: this.renderer.info.memory.textures,
      }),
    };

    onProgress?.(100, '准备就绪');
    this.lastTime = performance.now();
    this.loop();
    return campus;
  }

  // ─── Game Session / Campaign Lifecycle ─────────────────────────────────────

  hasSavedGame(): boolean {
    return this.save !== null;
  }

  startNewGame(profile: PlayerProfile, mode: GameMode): void {
    const fresh = createNewSave(profile, mode);
    fresh.settings = { ...this.settings };
    this.save = fresh;
    this.mode = mode;
    Object.assign(this.subjectGpas, fresh.subjectGpas);
    Object.assign(this.subjectProgress, fresh.subjectProgress);
    persistSaveGame(fresh);

    if (mode === 'campaign') {
      this.launchCampaignLevel(0, profile.startDormId);
    } else {
      this.launchFreeRoam(profile.startDormId);
    }
  }

  continueSavedGame(): void {
    const data = this.save ?? loadSaveGame();
    if (!data) {
      this.startFreeRoam();
      return;
    }
    this.save = data;
    this.mode = data.mode;
    Object.assign(this.subjectGpas, data.subjectGpas);
    Object.assign(this.subjectProgress, data.subjectProgress);
    this.applySettings(data.settings);

    if (data.mode === 'campaign') {
      this.launchCampaignLevel(data.levelIndex, data.levelIndex === 0 ? data.profile.startDormId : undefined);
    } else {
      this.launchFreeRoam('teach3_south');
    }
  }

  startFreeRoam(): void {
    if (!this.save) {
      this.save = createNewSave(
        {
          playerName: '蜗壳漫游者',
          deptId: 'physics',
          shirtColor: '#3b73c4',
          backpackColor: '#c88446',
          startDormId: 'teach3_south',
        },
        'freeroam',
      );
      this.save.settings = { ...this.settings };
    } else {
      this.save.mode = 'freeroam';
    }
    this.mode = 'freeroam';
    for (const s of SUBJECTS) {
      this.subjectGpas[s.id] = Math.max(this.subjectGpas[s.id] ?? 1.3, s.hasSecondary37 ? 3.7 : 3.0);
    }
    this.launchFreeRoam('teach3_south');
  }

  private launchFreeRoam(spawnTeleportId: string): void {
    if (!this.world || !this.player || !this.membranes) return;
    this.schedule?.clearQuest();
    this.stamina = this.maxStamina;
    this.sky.timeMinutes = 9 * 60 + 25;
    this.sky.timePaused = false;
    this.membranes.spawnCampusDemoMembranes(
      this.world.buildings,
      this.save?.defeatedBossIds ?? [],
      1.0,
      this.world.waterPolys,
      this.world.campusBounds,
    );
    this.squads?.spawnDefaultCampusSquads(this.world.buildings, 1.0);
    this.teleportById(spawnTeleportId, true);
    this.enterPhase('playing');
    this.audio.playUiClick();
  }

  launchCampaignLevel(levelIndex: number, overrideStartTpId?: string): void {
    if (!this.world || !this.player || !this.membranes || !this.schedule) return;
    const clampedIdx = Math.max(0, Math.min(CLASS_LEVELS.length - 1, levelIndex));
    const spec = this.schedule.startLevel(
      clampedIdx,
      this.world.buildings,
      this.world.teleports,
      this.world.terrain,
    );

    if (this.save) {
      this.save.levelIndex = clampedIdx;
      this.save.mode = 'campaign';
      this.syncSave();
    }

    this.stamina = this.maxStamina;
    this.sky.timeMinutes = spec.startTimeMinutes;
    this.sky.timePaused = false;
    this.player.setVehicle('none');
    this.player.flyMode = false;
    this.membranes.spawnCampusDemoMembranes(
      this.world.buildings,
      this.save?.defeatedBossIds ?? [],
      spec.difficultyScale,
      this.world.waterPolys,
      this.world.campusBounds,
    );
    this.squads?.spawnDefaultCampusSquads(this.world.buildings, spec.difficultyScale);

    const startId = overrideStartTpId || spec.startTeleportId;
    this.teleportById(startId, true);
    this.player.playWakeUpAnimation();
    this.enterPhase('playing');
    this.audio.playClassBell();
  }

  spawnSquadAmbush(): void {
    if (!this.squads || !this.player) return;
    if (this.phase === 'title') this.startFreeRoam();
    const p = this.physics.getPlayerCenter();
    this.squads.spawnAmbushInFrontOfPlayer(p, this.player.yaw, 1.0);
  }

  advanceNextLevel(): void {
    const cur = this.save?.levelIndex ?? 0;
    if (cur + 1 < CLASS_LEVELS.length) {
      this.launchCampaignLevel(cur + 1);
    } else {
      this.startFreeRoam();
    }
  }

  retryCurrentLevel(): void {
    // Restore at least 1.3 GPA on retry so player isn't instantly soft-locked
    for (const s of SUBJECTS) {
      if ((this.subjectGpas[s.id] ?? 1.0) <= 1.0) {
        this.subjectGpas[s.id] = 1.3;
      }
    }
    this.launchCampaignLevel(this.save?.levelIndex ?? 0);
  }

  returnToTitle(): void {
    this.player?.exitPointerLock();
    this.enterPhase('title');
  }

  setModalOpen(open: boolean): void {
    this.uiModalOpen = open;
    if (this.player) {
      if (open) {
        this.player.exitPointerLock();
        this.player.clearInputState();
      }
      this.player.controlsEnabled = this.phase === 'playing' && !open && !this.elevatorPanelOpen && !this.elevatorRide;
    }
  }

  closeElevatorPanel(): void {
    this.elevatorPanelOpen = false;
    if (this.player) {
      this.player.controlsEnabled = this.phase === 'playing' && !this.uiModalOpen && !this.elevatorRide;
    }
  }

  startElevatorRide(targetFloor: number): void {
    const dorm = this.world?.midDorm6;
    if (!dorm || !this.player || this.elevatorRide) return;
    const footY = this.physics.getPlayerFootY();
    const fromFloor = Math.max(1, Math.min(dorm.floors, Math.round((footY - dorm.baseY) / dorm.floorH) + 1));
    this.elevatorPanelOpen = false;
    if (fromFloor === targetFloor) {
      this.closeElevatorPanel();
      return;
    }
    const p = this.physics.getPlayerCenter();
    this.player.exitPointerLock();
    this.player.clearInputState();
    this.player.controlsEnabled = false;
    this.player.flyMode = false;
    dorm.setCabinY(dorm.baseY + (fromFloor - 1) * dorm.floorH);
    this.audio.playElevatorDing();
    this.audio.playElevatorDoor();
    this.elevatorRide = {
      fromFloor,
      toFloor: targetFloor,
      stage: 'opening',
      t: 0,
      displayFloor: fromFloor,
      startX: p.x,
      startZ: p.z,
      startYaw: this.player.yaw,
      playedExitDing: false,
    };
  }

  private updateElevatorRide(dt: number): void {
    const dorm = this.world?.midDorm6;
    if (!dorm || !this.player) return;

    // Smoothly close destination outer & inner elevator doors behind player after stepping out
    if (this.elevatorExitDoorClose) {
      this.elevatorExitDoorClose.t += dt;
      const frac = Math.max(0, 1 - this.elevatorExitDoorClose.t / 0.55);
      dorm.setDoorOpenAmount(this.elevatorExitDoorClose.floor, frac);
      dorm.setCarDoorOpenAmount(frac);
      if (this.elevatorExitDoorClose.t >= 0.55) {
        dorm.setDoorOpenAmount(this.elevatorExitDoorClose.floor, 0);
        dorm.setCarDoorOpenAmount(0);
        this.elevatorExitDoorClose = null;
      }
    }

    const r = this.elevatorRide;
    if (!r) return;
    r.t += dt;

    const fromY = dorm.baseY + (r.fromFloor - 1) * dorm.floorH + 0.08;
    const toY = dorm.baseY + (r.toFloor - 1) * dorm.floorH + 0.08;
    const stand = dorm.elevatorLobbyStandXZ;
    const cabin = dorm.elevatorCabinPosXZ;
    const smoothstep = (x: number) => {
      const c = THREE.MathUtils.clamp(x, 0, 1);
      return c * c * (3 - 2 * c);
    };

    if (r.stage === 'opening') {
      const k = smoothstep(r.t / 0.58);
      dorm.setDoorOpenAmount(r.fromFloor, k);
      dorm.setCarDoorOpenAmount(k);
      // Gently center player facing East (-PI/2) directly into the opening stainless elevator doors!
      const px = THREE.MathUtils.lerp(r.startX, stand.x, k);
      const pz = THREE.MathUtils.lerp(r.startZ, stand.z, k);
      const targetYaw = -Math.PI * 0.5;
      let dYaw = targetYaw - r.startYaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      this.player.teleport(px, fromY, pz, r.startYaw + dYaw * k, -0.02);
      if (r.t >= 0.62) {
        r.stage = 'boarding';
        r.t = 0;
      }
    } else if (r.stage === 'boarding') {
      dorm.setDoorOpenAmount(r.fromFloor, 1);
      dorm.setCarDoorOpenAmount(1);
      // Step straight inside cabin center FIRST (0..0.38s), THEN turn smoothly in-place (0.38..0.72s) -> ZERO wall clip!
      const moveK = smoothstep(r.t / 0.38);
      const turnK = smoothstep((r.t - 0.34) / 0.38);
      const px = THREE.MathUtils.lerp(stand.x, cabin.x, moveK);
      const pz = THREE.MathUtils.lerp(stand.z, cabin.z, moveK);
      const yaw = THREE.MathUtils.lerp(-Math.PI * 0.5, Math.PI * 0.5, turnK);
      this.player.teleport(px, fromY, pz, yaw, -0.02);
      if (r.t >= 0.75) {
        r.stage = 'closing';
        r.t = 0;
        this.audio.playElevatorDoor();
      }
    } else if (r.stage === 'closing') {
      const k = smoothstep(r.t / 0.48);
      dorm.setDoorOpenAmount(r.fromFloor, 1 - k);
      dorm.setCarDoorOpenAmount(1 - k);
      this.player.teleport(cabin.x, fromY, cabin.z, Math.PI * 0.5, -0.02);
      if (r.t >= 0.52) {
        dorm.setDoorOpenAmount(r.fromFloor, 0);
        dorm.setCarDoorOpenAmount(0);
        r.stage = 'moving';
        r.t = 0;
      }
    } else if (r.stage === 'moving') {
      const dur = Math.max(0.85, Math.abs(r.toFloor - r.fromFloor) * 0.14 + 0.55);
      const k = smoothstep(r.t / dur);
      const curY = THREE.MathUtils.lerp(fromY, toY, k);
      dorm.setCabinY(curY - 0.08);
      dorm.setCarDoorOpenAmount(0);
      this.player.teleport(cabin.x, curY, cabin.z, Math.PI * 0.5, -0.02);
      r.displayFloor = Math.round(THREE.MathUtils.lerp(r.fromFloor, r.toFloor, k));
      if (r.t >= dur + 0.08) {
        dorm.setCabinY(toY - 0.08);
        r.displayFloor = r.toFloor;
        r.stage = 'exiting';
        r.t = 0;
        this.audio.playElevatorDing();
        this.audio.playElevatorDoor();
      }
    } else if (r.stage === 'exiting') {
      const openK = smoothstep(r.t / 0.52);
      dorm.setDoorOpenAmount(r.toFloor, openK);
      dorm.setCarDoorOpenAmount(openK);
      const stepK = smoothstep((r.t - 0.25) / 0.52);
      const px = THREE.MathUtils.lerp(cabin.x, stand.x - 0.35, stepK);
      const pz = THREE.MathUtils.lerp(cabin.z, stand.z, stepK);
      this.player.teleport(px, toY, pz, Math.PI * 0.5, -0.02);
      if (r.t >= 0.82) {
        const destFloor = r.toFloor;
        this.elevatorRide = null;
        this.elevatorExitDoorClose = { floor: destFloor, t: 0 };
        this.player.controlsEnabled = this.phase === 'playing' && !this.uiModalOpen;
      }
    }
  }

  private enterPhase(next: ScreenPhase): void {
    this.phase = next;
    const playing = next === 'playing';
    if (this.player) {
      this.player.controlsEnabled = playing && !this.uiModalOpen;
      this.player.setFirstPersonVisible(playing);
      if (!playing) {
        this.player.exitPointerLock();
        this.player.clearInputState();
      }
    }
    this.onHudUpdate?.(this.buildSnapshot());
  }

  // ─── Settings & Performance Presets ────────────────────────────────────────

  applySettings(next: PlayerSettings): void {
    this.settings = { ...next };
    this.audio.muted = next.muted;
    this.audio.volume = next.volume;
    if (this.player) {
      this.player.sensitivity = next.sensitivity;
    }

    const dpr = window.devicePixelRatio || 1;
    if (next.quality === 'high') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.6));
      this.renderer.shadowMap.enabled = true;
      this.sky.sunLight.castShadow = true;
      this.sky.setShadowMapSize(2048);
      this.camera.far = 2000;
      this.postProcess.enabled = true;
      this.postProcess.setGBufferScale(0.9);
    } else if (next.quality === 'balanced') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.15));
      this.renderer.shadowMap.enabled = true;
      this.sky.sunLight.castShadow = true;
      this.sky.setShadowMapSize(1024);
      this.camera.far = 1450;
      this.postProcess.enabled = true;
      this.postProcess.setGBufferScale(0.65);
    } else {
      // 'fast' preset for low-end laptops & mobile GPUs -> rock-solid 60+ FPS!
      this.renderer.setPixelRatio(Math.min(dpr, 1.0));
      this.renderer.shadowMap.enabled = false;
      this.sky.sunLight.castShadow = false;
      this.camera.far = 1200;
      this.postProcess.enabled = false;
    }
    this.renderer.shadowMap.needsUpdate = true;
    this.camera.updateProjectionMatrix();

    this.onResize();
    if (this.save) {
      this.save.settings = { ...this.settings };
      this.syncSave();
    }
  }

  private syncSave(): void {
    if (!this.save) return;
    this.save.subjectGpas = { ...this.subjectGpas };
    this.save.subjectProgress = { ...this.subjectProgress };
    this.save.settings = { ...this.settings };
    persistSaveGame(this.save);
  }

  // ─── Gameplay Actions ──────────────────────────────────────────────────────

  private notify(msg: string): void {
    this.statusToast = msg;
    this.onToast?.(msg);
  }

  private recordSubjectUse(subjectId: string, baseDelta: number): void {
    const dept = this.save?.profile.deptId ?? 'physics';
    const res = advanceSubjectProgress(
      this.subjectGpas,
      this.subjectProgress,
      subjectId,
      baseDelta,
      dept,
    );
    if (res.leveledUp) {
      const sub = SUBJECTS.find((s) => s.id === subjectId);
      this.audio.playGpaLevelUp();
      this.notify(`✨ ${sub?.short ?? subjectId} GPA ${res.newGpa.toFixed(1)}`);
    }
    this.syncSave();
  }

  private makeSkillCtx(): SkillContext {
    return {
      camera: this.camera,
      playerPos: this.physics.getPlayerCenter(),
      playerForward: this.player?.getForwardDir() ?? new THREE.Vector3(0, 0, -1),
      playerYaw: this.player?.yaw ?? 0,
      playerPitch: this.player?.pitch ?? 0,
      subjectGpas: this.subjectGpas,
      getStamina: () => this.stamina,
      consumeStamina: (amount: number) => {
        if (this.stamina < amount) return false;
        this.stamina = Math.max(0, this.stamina - amount);
        return true;
      },
      addStamina: (amount: number) => {
        // Never clamp down cat-overcharged stamina (>100); normal sources only refill up to base 100!
        if (this.stamina < this.maxStamina) {
          this.stamina = Math.min(this.maxStamina, this.stamina + amount);
        }
      },
      recordSubjectUse: (subId: string, delta: number) => this.recordSubjectUse(subId, delta),
      notify: (msg: string) => this.notify(msg),
    };
  }

  triggerPrimaryAction(): void {
    if (!this.player || !this.skills || this.phase !== 'playing') return;
    if (this.player.vehicle === 'ebike') {
      this.notify('电驴不可用书');
      return;
    }
    this.skills.triggerPrimary(this.player.getActiveBookId(), this.makeSkillCtx());
  }

  triggerSecondaryAction(): void {
    if (!this.player || !this.skills || this.phase !== 'playing') return;
    if (this.player.vehicle === 'ebike') {
      this.notify('电驴不可用书');
      return;
    }
    this.skills.triggerSecondary(this.player.getActiveBookId(), this.makeSkillCtx());
  }

  toggleVehicle(): void {
    if (!this.player || this.phase !== 'playing') return;
    const next =
      this.player.vehicle === 'none'
        ? 'bike'
        : this.player.vehicle === 'bike'
          ? 'ebike'
          : 'none';
    this.player.setVehicle(next);
    this.audio.playUiClick();
  }

  tryPlayerWorship(): void {
    if (!this.player || !this.membranes || this.worshipCooldown > 0 || this.phase !== 'playing') return;
    const target = this.membranes.getNearestWorshippable(this.physics.getPlayerCenter(), 6.8);
    if (!target) return;
    this.worshipCooldown = 1.6;
    if (this.stamina < this.maxStamina) {
      this.stamina = Math.min(this.maxStamina, this.stamina + 8);
    }
    this.audio.playUiClick();
  }

  tryInteract(): void {
    if (!this.player || !this.world || this.phase !== 'playing') return;
    const p = this.physics.getPlayerCenter();

    // 1. Attend Class if inside current quest target zone!
    if (this.lastQuestState?.active && this.lastQuestState.inArrivalZone && this.lastQuestState.level) {
      const lvl = this.lastQuestState.level;
      this.audio.playQuestComplete();
      this.recordSubjectUse(lvl.subjectId, lvl.rewardProgress);
      if (this.save) {
        if (!this.save.completedLevels.includes(lvl.index)) {
          this.save.completedLevels.push(lvl.index);
        }
        this.save.stats.classesAttended++;
        this.syncSave();
      }
      if (lvl.index >= CLASS_LEVELS.length - 1) {
        this.schedule?.clearQuest();
        this.enterPhase('semester_victory');
      } else {
        this.enterPhase('level_clear');
      }
      return;
    }

    // 2. Mid Dorm 6 High-Poly Animated Elevator!
    const dorm = this.world.midDorm6;
    if (dorm && !this.elevatorRide) {
      const distXZ = Math.hypot(p.x - dorm.elevatorPos.x, p.z - dorm.elevatorPos.z);
      if (distXZ < 4.8) {
        this.elevatorPanelOpen = true;
        this.player.exitPointerLock();
        this.player.clearInputState();
        this.player.controlsEnabled = false;
        this.audio.playUiClick();
        return;
      }
    }

    // 3. Campus Interactables (Cats, Coffee, Bus Stops, Moving Shuttle Bus)
    for (const it of this.world.interactables) {
      const dist = Math.hypot(p.x - it.x, p.z - it.z);
      if (dist <= it.radius) {
        if (it.kind === 'cat') {
          this.stamina = Math.max(this.stamina, this.catOverchargeStamina);
          this.skills?.resetNovelFatigue();
          this.audio.playCatMeow();
          if (this.save) {
            this.save.stats.catsPetted++;
            this.syncSave();
          }
          return;
        }
        if (it.kind === 'coffee') {
          this.stamina = Math.max(this.stamina, this.maxStamina);
          this.skills?.resetNovelFatigue();
          this.coffeeBoostSec = 45;
          this.audio.playGpaLevelUp();
          return;
        }
        if ((it.kind === 'bus_stop' || it.kind === 'shuttle') && it.targetTeleportId) {
          this.audio.playUiClick();
          this.teleportById(it.targetTeleportId, true);
          return;
        }
      }
    }
  }

  teleportById(id: string, _silent = false): boolean {
    const loc = this.world?.teleports.find((t) => t.id === id);
    if (!loc || !this.player) return false;
    this.player.flyMode = false;
    const pitch = id === 'teach3_south' ? 0.08 : id === 'mid_sports_complex' ? 0.05 : -0.04;
    this.player.teleport(loc.x, loc.y, loc.z, loc.yaw, pitch);
    return true;
  }

  private computeContextualPrompts(p: THREE.Vector3): void {
    this.activePrompt = null;
    this.activeWorshipPrompt = null;
    if (this.phase !== 'playing' || !this.world) return;

    if (this.lastQuestState?.active && this.lastQuestState.inArrivalZone && this.lastQuestState.level) {
      this.activePrompt = {
        key: 'E',
        label: '签到',
        accent: '#f5b72b',
      };
    } else if (
      this.world.midDorm6 &&
      !this.elevatorRide &&
      !this.elevatorPanelOpen &&
      Math.hypot(p.x - this.world.midDorm6.elevatorPos.x, p.z - this.world.midDorm6.elevatorPos.z) < 4.8
    ) {
      this.activePrompt = { key: 'E', label: '乘电梯' };
    } else {
      for (const it of this.world.interactables) {
        if (Math.hypot(p.x - it.x, p.z - it.z) <= it.radius) {
          this.activePrompt = { key: 'E', label: it.label };
          break;
        }
      }
    }

    const nearM = this.membranes?.getNearestWorshippable(p, 6.2);
    if (nearM) {
      this.activeWorshipPrompt = {
        key: 'Q',
        label: '膜拜',
        accent: '#e09a3e',
      };
    }
  }

  private readonly onResize = () => {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.postProcess.resize(w, h);
  };

  private loop = (): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    this.fpsAccum += dt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.4) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    if (this.hitFlash > 0) this.hitFlash = Math.max(0, this.hitFlash - dt * 2.4);
    if (this.coffeeBoostSec > 0) this.coffeeBoostSec = Math.max(0, this.coffeeBoostSec - dt);
    if (this.worshipCooldown > 0) this.worshipCooldown = Math.max(0, this.worshipCooldown - dt);

    let focusPos: THREE.Vector3;

    if (this.phase === 'title') {
      // Scenic live camera gently orbiting West Campus Teach 3 & Yexi Lake behind Title UI!
      const orbitCenter = new THREE.Vector3(-810, 14, -145);
      const r = 96;
      const ang = this.elapsed * 0.12 + 0.5;
      this.camera.position.set(
        orbitCenter.x + Math.cos(ang) * r,
        orbitCenter.y + 18 + Math.sin(this.elapsed * 0.25) * 3,
        orbitCenter.z + Math.sin(ang) * r,
      );
      this.camera.lookAt(orbitCenter.x, orbitCenter.y - 3, orbitCenter.z);
      focusPos = orbitCenter;
      this.sky.update(dt * 0.25, focusPos);
      this.world?.updateExternal(dt, this.elapsed);
      this.world?.updateV21Shells(this.camera.position.x, this.camera.position.z, true);
    } else {
      // Playing or modal overlays
      const activeBook = this.player?.getActiveBookId() ?? 'mechanics';
      const weightedGpa = calcWeightedGpa(this.subjectGpas);

      if (this.phase === 'playing' && !this.uiModalOpen) {
        // Stamina rules: slower natural & 《小说》 emergency regen (only fills up to 100, never trims 200 cat overcharge!)
        const moving = this.player?.isMoving() ?? false;
        const readingNovel = activeBook === 'novel' && this.player?.vehicle !== 'ebike';
        if (this.stamina < this.maxStamina) {
          const regen = calcNaturalStaminaRegen(
            this.stamina,
            moving,
            readingNovel,
            weightedGpa,
            this.skills?.novelFatigue ?? 0,
          );
          this.stamina = Math.min(this.maxStamina, this.stamina + regen * dt);
        }

        if (this.player && this.skills) {
          this.player.emLevitate = this.skills.emLevitate;
          this.player.emGpa = this.subjectGpas.electromagnetism ?? 1.5;
          const coffeeMult = this.coffeeBoostSec > 0 ? 1.25 : 1.0;
          const bioMult = this.skills.bioSlowSec > 0 ? 0.68 : 1.0;
          const novelMult = readingNovel ? NOVEL_MOVE_SPEED_MULT : 1.0;
          this.player.speedMultiplier = coffeeMult * bioMult * novelMult;
        }

        this.updateElevatorRide(dt);
        if (!this.elevatorRide && !this.elevatorPanelOpen) {
          this.player?.update(dt, this.elapsed);
          this.physics.step(dt);
          this.player?.syncCamera();
        }
      }

      focusPos = this.physics.getPlayerCenter();
      this.sky.update(this.phase === 'playing' && !this.uiModalOpen ? dt : 0, focusPos);
      this.world?.updateExternal(dt, this.elapsed);
      this.world?.updateV21Shells(focusPos.x, focusPos.z, false);

      if (this.phase === 'playing' && !this.uiModalOpen) {
        const ctx = this.makeSkillCtx();
        this.skills?.update(dt, this.elapsed, ctx);
        this.membranes?.update(
          dt,
          this.elapsed,
          focusPos,
          weightedGpa,
          this.skills?.emField ?? false,
          this.subjectGpas.electromagnetism ?? 1.5,
        );
        this.squads?.update(
          dt,
          this.elapsed,
          focusPos,
          this.skills?.emField ?? false,
        );

        // Vehicle ramming launches membranes harmlessly (per spec Section 8)
        if (this.player && this.player.vehicle !== 'none') {
          this.membranes?.applyVehicleBump(focusPos, this.player.getCurrentSpeed());
        }

        // Update active class rush quest & sunset check
        if (this.schedule) {
          const qs = this.schedule.update(dt, this.elapsed, focusPos, this.sky.timeMinutes);
          this.lastQuestState = qs;
          if (
            qs.active &&
            qs.level &&
            !qs.latePenaltyApplied &&
            this.sky.timeMinutes >= qs.level.deadlineMinutes
          ) {
            this.schedule.markLatePenaltyApplied();
            const drop = dropSubjectGpa(this.subjectGpas, qs.level.subjectId);
            this.audio.playHitPlayer();
            this.notify(`🌇 迟到 · GPA ${drop.oldGpa.toFixed(1)}→${drop.newGpa.toFixed(1)}`);
            this.syncSave();
          }
        }

        this.computeContextualPrompts(focusPos);
      }
    }

    // Distance-cull heavy interior furniture groups at 5 Hz
    this.cullTimer += dt;
    if (this.cullTimer >= 0.2 && this.cullTargets.length > 0) {
      this.cullTimer = 0;
      for (const obj of this.cullTargets) {
        const [cx, cz] = obj.userData.distanceCullCenter as [number, number];
        const rad = (obj.userData.distanceCullRadius as number) ?? 135;
        const dx = focusPos.x - cx;
        const dz = focusPos.z - cz;
        obj.visible = dx * dx + dz * dz <= rad * rad;
      }
    }

    // Animate Shinkai campus lakes & reflecting pools in sync with live sun & horizon sky!
    this.materials.waterMat.uniforms.uTime.value = this.elapsed;
    this.materials.waterMat.uniforms.uSunDir.value.copy(this.sky.sunDir);
    this.materials.waterMat.uniforms.uSunColor.value.copy(this.sky.sunLight.color);
    this.materials.waterMat.uniforms.uFogColor.value.copy(this.sky.horizonColor);

    // Smart shadow-map refresh (never double-rendered during G-buffer pass; throttled when stationary!)
    this.shadowFrameTick++;
    const movedForShadow = this.lastShadowFocus.distanceToSquared(focusPos) > 0.45;
    const shouldRefreshShadow =
      this.renderer.shadowMap.enabled &&
      (this.sky.shadowNeedsRefresh ||
        (movedForShadow && this.shadowFrameTick % 2 === 0) ||
        this.shadowFrameTick % 4 === 0);
    if (shouldRefreshShadow) {
      this.sky.shadowNeedsRefresh = false;
      this.lastShadowFocus.copy(focusPos);
    }

    if (this.physics.isDebugVisible()) {
      if (shouldRefreshShadow) this.renderer.shadowMap.needsUpdate = true;
      this.renderer.render(this.scene, this.camera);
    } else {
      this.postProcess.render(shouldRefreshShadow);
    }

    this.hudTimer += dt;
    if (this.hudTimer >= 0.1) {
      this.hudTimer = 0;
      this.onHudUpdate?.(this.buildSnapshot());
    }
  };

  private buildSnapshot(): HudSnapshot {
    const p = this.physics.getPlayerCenter();
    const footY = this.physics.getPlayerFootY();
    let campus = '中校区';
    if (p.x < -252) campus = '西校区';
    else if (p.x > 375 - (p.z + 160) * 0.36) campus = '东校区';

    let locationLabel = '室外校园';
    let floorLabel = '地面';
    if (this.world) {
      for (const b of this.world.buildings) {
        if (
          p.x >= b.bbox.minx - 1 &&
          p.x <= b.bbox.maxx + 1 &&
          p.z >= b.bbox.minz - 1 &&
          p.z <= b.bbox.maxz + 1 &&
          polyContains(b.polygon, p.x, p.z)
        ) {
          locationLabel = b.name;
          const flH = b.id === 'mid_dorm6' ? 3.1 : b.id === 'teach3a' ? 3.84 : 4.0;
          const fl = Math.max(1, Math.floor((footY - b.baseY + 0.6) / flH) + 1);
          floorLabel = b.hasInterior ? `${Math.min(fl, b.floors)}F` : '校园建筑';
          break;
        }
      }
    }

    const qs = this.lastQuestState;
    const boss = this.membranes?.getNearestActiveBoss(p, 72) ?? null;

    return {
      phase: this.phase,
      mode: this.mode,
      fps: this.currentFps,
      drawCalls: this.postProcess.lastSceneDrawCalls || this.renderer.info.render.calls,
      x: Number(p.x.toFixed(1)),
      y: Number(footY.toFixed(1)),
      z: Number(p.z.toFixed(1)),
      yaw: this.player?.yaw ?? 0,
      campus,
      locationLabel,
      floorLabel,
      flyMode: this.player?.flyMode ?? false,
      wireDebug: this.physics.isDebugVisible(),
      postProcess: this.postProcess.enabled,
      pointerLocked: this.player?.pointerLocked ?? false,
      timeMinutes: this.sky.timeMinutes,
      sunPhase: this.sky.getPhaseLabel(),
      stamina: Math.round(this.stamina),
      maxStamina: this.maxStamina,
      weightedGpa: calcWeightedGpa(this.subjectGpas),
      playerName: this.save?.profile.playerName ?? '蜗壳萌新',
      playerDeptId: this.save?.profile.deptId ?? 'physics',
      subjectGpas: { ...this.subjectGpas },
      subjectProgress: { ...this.subjectProgress },
      activeBookId: this.player?.getActiveBookId() ?? 'mechanics',
      cooldowns: { ...(this.skills?.cooldowns ?? {}) },
      buffs: {
        vehicle: this.player?.vehicle ?? 'none',
        emLevitate: this.skills?.emLevitate ?? false,
        emField: this.skills?.emField ?? false,
        firewall: this.skills?.firewallActive ?? false,
        chemMode: this.skills?.chemMode ?? 'heat',
        coffeeBoostSec: Math.ceil(this.coffeeBoostSec),
        bioSlowSec: Math.ceil(this.skills?.bioSlowSec ?? 0),
        mathAxisActive: this.skills?.isMathAxisActive ?? false,
        laCubeActive: this.skills?.isLaCubeActive ?? false,
        catOvercharge: Math.max(0, Math.round(this.stamina) - this.maxStamina),
        novelReading:
          (this.player?.getActiveBookId() ?? 'mechanics') === 'novel' &&
          this.player?.vehicle !== 'ebike',
        novelEfficiencyPct: calcNovelRecovery(
          calcWeightedGpa(this.subjectGpas),
          this.skills?.novelFatigue ?? 0,
        ).efficiencyPct,
      },
      quest:
        qs && qs.active && qs.level
          ? {
              active: true,
              levelIndex: qs.level.index,
              totalLevels: CLASS_LEVELS.length,
              title: qs.level.title,
              courseName: qs.level.courseName,
              subtitle: qs.level.subtitle,
              targetLabel: qs.level.targetLabel,
              targetX: qs.targetPos.x,
              targetZ: qs.targetPos.z,
              distanceM: qs.distanceM,
              inArrivalZone: qs.inArrivalZone,
              sunsetWarning: qs.sunsetWarning,
            }
          : null,
      prompt: this.activePrompt,
      worshipPrompt: this.activeWorshipPrompt,
      hitFlash: this.hitFlash,
      defeatedCount: this.save?.stats.defeatedMembranes ?? 0,
      defeatedBossIds: [...(this.save?.defeatedBossIds ?? [])],
      rigidBodyCount: this.physics.dynamicBodies.length,
      membraneCount: this.membranes?.actors.length ?? 0,
      buildingCount: this.world?.buildings.length ?? 0,
      interiorCount: this.world?.interiorCount ?? 0,
      nearestBoss: boss
        ? {
            name: boss.name,
            gpa: boss.gpa,
            hpRatio: boss.maxHp > 0 ? boss.hp / boss.maxHp : 0,
            sizeRatio: boss.sizeRatio,
            defeated: boss.defeated,
          }
        : null,
      activeSquad: this.squads?.getActiveSquadHud(p) ?? null,
      elevatorPanel:
        this.elevatorPanelOpen && this.world?.midDorm6
          ? {
              currentFloor: Math.max(
                1,
                Math.min(
                  this.world.midDorm6.floors,
                  Math.round((footY - this.world.midDorm6.baseY) / this.world.midDorm6.floorH) + 1,
                ),
              ),
              floors: this.world.midDorm6.accessibleFloors,
            }
          : null,
      elevatorRide: this.elevatorRide
        ? {
            currentFloor: this.elevatorRide.displayFloor,
            targetFloor: this.elevatorRide.toFloor,
            direction: this.elevatorRide.toFloor > this.elevatorRide.fromFloor ? 'up' : 'down',
            statusText:
              this.elevatorRide.stage === 'opening'
                ? '轿门开启中...'
                : this.elevatorRide.stage === 'boarding'
                  ? '正在进入 1# 客梯...'
                  : this.elevatorRide.stage === 'closing'
                    ? '关门中，请扶好扶手'
                    : this.elevatorRide.stage === 'moving'
                      ? `运行中 · 前往 ${this.elevatorRide.toFloor}F`
                      : `叮咚！${this.elevatorRide.toFloor}F 已抵达`,
          }
        : null,
    };
  }

  getLastToast(): string {
    return this.statusToast;
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    this.player?.dispose();
    this.audio.dispose();
    this.postProcess.dispose();
    this.materials.dispose();
    this.physics.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
