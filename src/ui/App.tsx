import { useEffect, useRef, useState } from 'react';
import { GameEngine } from '@/core/GameEngine';
import type { BuildingInstance, HudSnapshot, OsmRoadsData, Point2, TeleportLocation } from '@/types/world';
import { DEPTS, SUBJECTS, gpaRankName } from '@/gameplay/GameData';
import type { PlayerSettings } from '@/gameplay/SaveManager';
import { Minimap } from '@/ui/Minimap';
import { TitleOverlay } from '@/ui/TitleOverlay';
import { FullMapModal } from '@/ui/FullMapModal';
import { TranscriptModal } from '@/ui/TranscriptModal';
import { SettingsModal } from '@/ui/SettingsModal';
import { TouchControls } from '@/ui/TouchControls';

function formatClock(minutes: number): string {
  const total = Math.floor(minutes) % (24 * 60);
  const hh = String(Math.floor(total / 60)).padStart(2, '0');
  const mm = String(total % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [loadPct, setLoadPct] = useState(0);
  const [loadLabel, setLoadLabel] = useState('正在启动引擎...');
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [teleports, setTeleports] = useState<TeleportLocation[]>([]);
  const [buildings, setBuildings] = useState<BuildingInstance[]>([]);
  const [waterPolys, setWaterPolys] = useState<Array<{ id: string; name: string; polygon: Point2[] }>>([]);
  const [osmRoads, setOsmRoads] = useState<OsmRoadsData | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [modal, setModal] = useState<'none' | 'map' | 'transcript' | 'settings'>('none');
  const [settings, setSettings] = useState<PlayerSettings | null>(null);
  const [timePaused, setTimePaused] = useState(false);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const engine = new GameEngine(el);
    engineRef.current = engine;
    setSettings({ ...engine.settings });
    engine.onHudUpdate = (snap) => setHud(snap);
    engine.onToast = (msg) => {
      setToast(msg);
      window.setTimeout(() => {
        setToast((cur) => (cur === msg ? null : cur));
      }, 3600);
    };
    engine.onUiShortcut = (action) => {
      setModal((cur) => (cur === action ? 'none' : action));
    };

    engine
      .init((pct, label) => {
        setLoadPct(pct);
        setLoadLabel(label);
      })
      .then((campus) => {
        setTeleports(campus.teleports);
        setBuildings(campus.buildings);
        setWaterPolys(campus.waterPolys);
        setOsmRoads(campus.osmRoads);
        setSettings({ ...engine.settings });
        setReady(true);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setModalOpen(modal !== 'none');
  }, [modal]);

  const activeBook = SUBJECTS.find((s) => s.id === hud?.activeBookId) ?? SUBJECTS[2];
  const activeBookGpa = hud?.subjectGpas[activeBook.id] ?? 1.5;
  const activeSecondaryUnlocked =
    activeBook.id === 'chemistry' || (activeBook.hasSecondary37 && activeBookGpa >= 3.7);
  const playerDept = hud ? DEPTS[hud.playerDeptId] ?? DEPTS.physics : DEPTS.physics;

  const handleUpdateSettings = (next: PlayerSettings) => {
    setSettings(next);
    engineRef.current?.applySettings(next);
  };

  return (
    <div className="game-shell">
      <div
        className="viewport"
        ref={mountRef}
        onDoubleClick={() => {
          if (hud?.phase === 'playing' && modal === 'none') {
            engineRef.current?.player?.requestPointerLock();
          }
        }}
      />

      {/* Loading Screen */}
      {!ready && !error && (
        <div className="loading-overlay">
          <div className="loading-card">
            <div className="loading-badge">USTC 3D CAMPUS RPG</div>
            <div className="loading-title">膜 · 赶课</div>
            <div className="loading-sub">东西中三校区实景建模 · Blender 高模 · Rapier3D 物理</div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${loadPct}%` }} />
            </div>
            <div className="loading-label">
              {loadLabel} ({loadPct}%)
            </div>
          </div>
        </div>
      )}

      {/* Error Screen */}
      {error && (
        <div className="loading-overlay">
          <div className="loading-card error">
            <div className="loading-title">引擎初始化失败</div>
            <p>{error}</p>
          </div>
        </div>
      )}

      {/* Live-Orbiting Title Screen & Character Creator */}
      {ready && hud?.phase === 'title' && (
        <TitleOverlay
          existingSave={engineRef.current?.save ?? null}
          onContinue={() => engineRef.current?.continueSavedGame()}
          onStartNew={(profile, mode) => engineRef.current?.startNewGame(profile, mode)}
          onQuickFreeRoam={() => engineRef.current?.startFreeRoam()}
        />
      )}

      {/* Clean Anime RPG Gameplay HUD */}
      {ready && hud && hud.phase !== 'title' && (
        <>
          {/* Worship Hit Red Vignette Flash */}
          {hud.hitFlash > 0.02 && (
            <div className="hit-vignette" style={{ opacity: Math.min(0.85, hud.hitFlash) }} />
          )}

          {/* Subtle Reticle (only when pointer locked) */}
          {hud.pointerLocked && modal === 'none' && <div className="crosshair" />}

          {/* Top-Left: Circular Radar Minimap + Compact RPG Vitals (Stamina & GPA) */}
          <div className="rpg-top-left">
            <Minimap
              buildings={buildings}
              waterPolys={waterPolys}
              osmRoads={osmRoads}
              playerX={hud.x}
              playerZ={hud.z}
              playerYaw={hud.yaw}
              campus={hud.campus}
              quest={hud.quest}
              onOpenFullMap={() => setModal('map')}
            />
            <div className="vitals-cluster">
              <button
                type="button"
                className="gpa-pill"
                onClick={() => setModal('transcript')}
                title="点击或按 [Tab] 查看完整 8 科成绩单"
              >
                <span className="dept-dot" style={{ background: playerDept.color }}>
                  {playerDept.icon}
                </span>
                <div className="gpa-pill-text">
                  <span className="gpa-pill-label">
                    {hud.playerName} · {gpaRankName(hud.weightedGpa)}
                  </span>
                  <strong>GPA {hud.weightedGpa.toFixed(2)}</strong>
                </div>
              </button>

              <div className="stamina-pill">
                <div className="stamina-meta">
                  <span>精神力</span>
                  <span>
                    {hud.stamina}/{hud.maxStamina}
                  </span>
                </div>
                <div className="stamina-track">
                  <div
                    className={`stamina-bar-fill ${hud.stamina < 20 ? 'low' : ''}`}
                    style={{ width: `${(hud.stamina / hud.maxStamina) * 100}%` }}
                  />
                </div>
              </div>

              {/* Compact Active Status Buff Chips */}
              <div className="buff-row">
                {hud.buffs.vehicle !== 'none' && (
                  <span className="buff-chip ride">
                    {hud.buffs.vehicle === 'ebike' ? '⚡ 小电驴' : '🚲 单车'}
                  </span>
                )}
                {hud.buffs.emLevitate && <span className="buff-chip em">⚡ 惯性浮空</span>}
                {hud.buffs.emField && <span className="buff-chip em">◎ 偏转力场</span>}
                {hud.buffs.firewall && <span className="buff-chip cs">⌘ 免疫盾</span>}
                {hud.buffs.mathAxisActive && <span className="buff-chip math">∫ 坐标系</span>}
                {hud.buffs.coffeeBoostSec > 0 && (
                  <span className="buff-chip coffee">☕ 拿铁 {hud.buffs.coffeeBoostSec}s</span>
                )}
                {hud.buffs.bioSlowSec > 0 && <span className="buff-chip slow">☣ 减速</span>}
              </div>
            </div>
          </div>

          {/* Top-Center: Class Rush Quest Tracker & Sun Membrane Clock */}
          <div className="rpg-top-center">
            {hud.quest?.active ? (
              <div className={`quest-banner ${hud.quest.sunsetWarning ? 'urgent' : ''}`}>
                <div className="quest-top-row">
                  <span className="quest-step">
                    {hud.quest.title} ({hud.quest.levelIndex + 1}/{hud.quest.totalLevels})
                  </span>
                  <span className="sun-clock">
                    ☀ {formatClock(hud.timeMinutes)} · {hud.sunPhase}
                  </span>
                </div>
                <div className="quest-dest-row">
                  <strong>前往：{hud.quest.targetLabel}</strong>
                  <span className={`quest-dist ${hud.quest.inArrivalZone ? 'arrived' : ''}`}>
                    {hud.quest.inArrivalZone ? '★ 已抵达 · 按 [E] 签到' : `${hud.quest.distanceM} m`}
                  </span>
                </div>
              </div>
            ) : (
              <div className="roam-banner">
                <span className="campus-chip">{hud.campus}</span>
                <strong>{hud.locationLabel}</strong>
                {hud.floorLabel !== '地面' && <span className="floor-chip">{hud.floorLabel}</span>}
                <span className="sun-clock">
                  ☀ {formatClock(hud.timeMinutes)} · {hud.sunPhase}
                </span>
              </div>
            )}

            {/* Boss Health Bar when near one of the 6 campus bosses! */}
            {hud.nearestBoss && !hud.nearestBoss.defeated && (
              <div className="boss-bar-wrap">
                <div className="boss-bar-head">
                  <strong>★ {hud.nearestBoss.name}</strong>
                  <span>体型 {Math.round(hud.nearestBoss.sizeRatio * 100)}%</span>
                </div>
                <div className="boss-bar-track">
                  <div
                    className="boss-bar-fill"
                    style={{ width: `${Math.max(2, hud.nearestBoss.hpRatio * 100)}%` }}
                  />
                </div>
              </div>
            )}

            {/* Live 3D Elevator Ride Status Bar */}
            {hud.elevatorRide && (
              <div className="elev-ride-banner">
                <span className="elev-led-num">
                  {hud.elevatorRide.direction === 'up' ? '▲' : '▼'}{' '}
                  {String(hud.elevatorRide.currentFloor).padStart(2, '0')}F
                </span>
                <strong>{hud.elevatorRide.statusText}</strong>
              </div>
            )}
          </div>

          {/* Top-Right: Clean Minimalist Game Menu Bar (Zero overlap at 1280x760!) */}
          <div className="rpg-top-right">
            <div className="rpg-toolbar-row">
              {!hud.pointerLocked && modal === 'none' && (
                <button
                  type="button"
                  className="nav-icon-btn accent"
                  onClick={() => engineRef.current?.player?.requestPointerLock()}
                  title="锁定第一人称鼠标视角（也可直接拖拽画面）"
                >
                  🎯 视角
                </button>
              )}
              <button
                type="button"
                className="nav-icon-btn"
                onClick={() => engineRef.current?.toggleVehicle()}
                title="切换单车 / 小电驴 [B]"
              >
                {hud.buffs.vehicle === 'ebike' ? '⚡电驴' : hud.buffs.vehicle === 'bike' ? '🚲单车' : '🚲骑车'}
                <kbd>B</kbd>
              </button>
              <button
                type="button"
                className="nav-icon-btn"
                onClick={() => setModal('map')}
                title="打开全校地图与快捷传送 [M]"
              >
                🗺地图<kbd>M</kbd>
              </button>
              <button
                type="button"
                className="nav-icon-btn"
                onClick={() => setModal('transcript')}
                title="查看 8 科 GPA 成绩单 [Tab]"
              >
                📜成绩
              </button>
              <button
                type="button"
                className="nav-icon-btn"
                onClick={() => setModal('settings')}
                title="游戏设置与暂停 [Esc]"
              >
                ⚙菜单
              </button>
            </div>
            {settings?.showFps && (
              <span className="fps-mini-pill">
                {hud.fps} FPS · {hud.drawCalls} DC
              </span>
            )}
            {/* Dynamic 5-Membrane E-Bike Tactical Squad Alert Pill (stacks cleanly below toolbar, zero HUD overlap!) */}
            {hud.activeSquad && (
              <div className={`squad-alert-banner phase-${hud.activeSquad.phase}`}>
                <div className="squad-alert-head">
                  <strong>{hud.activeSquad.label}</strong>
                  <span>
                    存活 {hud.activeSquad.aliveCount}/{hud.activeSquad.totalCount}
                  </span>
                </div>
                <div className="squad-alert-phase">{hud.activeSquad.phaseText}</div>
              </div>
            )}
          </div>

          {/* Center Contextual Interaction Prompts (ONLY shown when in range!) */}
          {(hud.prompt || hud.worshipPrompt) && modal === 'none' && (
            <div className="prompt-stack">
              {hud.prompt && (
                <button
                  type="button"
                  className="interact-pill"
                  onClick={() => engineRef.current?.tryInteract()}
                >
                  <kbd>{hud.prompt.key}</kbd>
                  <span>{hud.prompt.label}</span>
                </button>
              )}
              {hud.worshipPrompt && (
                <button
                  type="button"
                  className="interact-pill worship"
                  onClick={() => engineRef.current?.tryPlayerWorship()}
                >
                  <kbd>{hud.worshipPrompt.key}</kbd>
                  <span>{hud.worshipPrompt.label}</span>
                </button>
              )}
            </div>
          )}

          {/* Event Toast Banner */}
          {toast && <div className="toast-banner">{toast}</div>}

          {/* Bottom-Center: Sleek 8-Textbook Anime RPG Skill Hotbar */}
          <div className="rpg-bottom">
            <div className="active-skill-chip">
              <span style={{ color: activeBook.color, fontWeight: 800 }}>
                {activeBook.icon} {activeBook.name}
              </span>
              <span className="skill-divider">·</span>
              <span className="skill-bind">
                <kbd>左键/G</kbd> {activeBook.skillName}
              </span>
              {activeBook.secondaryName && (
                <>
                  <span className="skill-divider">·</span>
                  <span className={`skill-bind ${activeSecondaryUnlocked ? 'ready' : 'locked'}`}>
                    <kbd>R</kbd>{' '}
                    {activeBook.id === 'chemistry'
                      ? hud.buffs.chemMode === 'heat'
                        ? '🔥 加热中(切制冷)'
                        : '❄ 制冷中(切加热)'
                      : activeSecondaryUnlocked
                        ? activeBook.secondaryName
                        : `${activeBook.secondaryName} (需3.7)`}
                  </span>
                </>
              )}
            </div>

            <div className="hotbar-row">
              {SUBJECTS.map((s, idx) => {
                const selected = s.id === hud.activeBookId;
                const cd = hud.cooldowns[s.id] ?? 0;
                const cdPct = s.cooldownSec > 0 ? Math.min(100, (cd / s.cooldownSec) * 100) : 0;
                const gpaVal = hud.subjectGpas[s.id] ?? 1.3;
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`hotbar-slot ${selected ? 'selected' : ''}`}
                    style={{ borderColor: selected ? s.color : undefined }}
                    onClick={() => engineRef.current?.player?.selectBook(idx)}
                    title={`${s.name} — ${s.description}`}
                  >
                    {cdPct > 1 && <div className="cd-curtain" style={{ height: `${cdPct}%` }} />}
                    <span className="slot-key">{idx + 1}</span>
                    <span className="slot-gpa">{gpaVal.toFixed(1)}</span>
                    <span className="slot-icon" style={{ color: s.color }}>
                      {s.icon}
                    </span>
                    <span className="slot-name">{s.short}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Mobile/Tablet Virtual Touch Controls (auto-visible on touch screens) */}
          {modal === 'none' && hud.phase === 'playing' && (
            <TouchControls
              onMove={(x, y) => engineRef.current?.player?.setVirtualMove(x, y)}
              onLook={(dx, dy) => engineRef.current?.player?.addLookDelta(dx, dy)}
              onJump={() => engineRef.current?.player?.triggerJump()}
              onPrimary={() => engineRef.current?.triggerPrimaryAction()}
              onSecondary={() => engineRef.current?.triggerSecondaryAction()}
              onInteract={() => engineRef.current?.tryInteract()}
              onVehicle={() => engineRef.current?.toggleVehicle()}
              hasInteractPrompt={Boolean(hud.prompt)}
            />
          )}

          {/* Interactive Stainless Elevator Floor Selector Panel */}
          {hud.elevatorPanel && (
            <div className="modal-backdrop" onClick={() => engineRef.current?.closeElevatorPanel()}>
              <div className="elev-cop-modal" onClick={(e) => e.stopPropagation()}>
                <div className="elev-cop-header">
                  <span>中区六号楼 · 1# 客梯</span>
                  <button
                    type="button"
                    className="elev-cop-close"
                    onClick={() => engineRef.current?.closeElevatorPanel()}
                  >
                    ✕
                  </button>
                </div>
                <div className="elev-cop-screen">
                  <span className="elev-cop-arrow">
                    {hud.elevatorPanel.currentFloor >= 11 ? '▼' : '▲'}
                  </span>
                  <strong>{String(hud.elevatorPanel.currentFloor).padStart(2, '0')}F</strong>
                  <small>当前楼层</small>
                </div>
                <div className="elev-cop-grid">
                  {[...hud.elevatorPanel.floors].reverse().map((fl) => {
                    const isHere = fl === hud.elevatorPanel?.currentFloor;
                    const desc =
                      fl === 11 ? '1114 宿舍 / 顶层' : fl === 2 ? '二层连廊大厅 / 通往矮楼出口' : '一层非住宅区';
                    return (
                      <button
                        key={fl}
                        type="button"
                        disabled={isHere}
                        className={`elev-floor-btn ${isHere ? 'current' : ''}`}
                        onClick={() => engineRef.current?.startElevatorRide(fl)}
                      >
                        <span className="elev-btn-circle">{fl}</span>
                        <div className="elev-btn-meta">
                          <strong>{fl}F</strong>
                          <small>{isHere ? '当前所在楼层' : desc}</small>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Modals */}
          {modal === 'map' && (
            <FullMapModal
              buildings={buildings}
              waterPolys={waterPolys}
              osmRoads={osmRoads}
              teleports={teleports}
              playerX={hud.x}
              playerZ={hud.z}
              quest={hud.quest}
              onTeleport={(id) => engineRef.current?.teleportById(id)}
              onClose={() => setModal('none')}
            />
          )}

          {modal === 'transcript' && (
            <TranscriptModal
              playerName={hud.playerName}
              playerDeptId={hud.playerDeptId}
              weightedGpa={hud.weightedGpa}
              subjectGpas={hud.subjectGpas}
              subjectProgress={hud.subjectProgress}
              defeatedBossIds={hud.defeatedBossIds}
              defeatedCount={hud.defeatedCount}
              onClose={() => setModal('none')}
            />
          )}

          {modal === 'settings' && settings && (
            <SettingsModal
              settings={settings}
              flyMode={hud.flyMode}
              wireDebug={hud.wireDebug}
              postProcess={hud.postProcess}
              timePaused={timePaused}
              onUpdateSettings={handleUpdateSettings}
              onToggleFly={() => {
                const p = engineRef.current?.player;
                if (p) p.flyMode = !p.flyMode;
              }}
              onToggleWire={() => {
                const ph = engineRef.current?.physics;
                if (ph) ph.setDebugVisible(!ph.isDebugVisible());
              }}
              onTogglePostProcess={() => {
                const pp = engineRef.current?.postProcess;
                if (pp) pp.enabled = !pp.enabled;
              }}
              onToggleTime={() => {
                const sky = engineRef.current?.sky;
                if (!sky) return;
                sky.timePaused = !sky.timePaused;
                setTimePaused(sky.timePaused);
              }}
              onSwitchFreeRoam={() => engineRef.current?.startFreeRoam()}
              onReturnTitle={() => {
                setModal('none');
                engineRef.current?.returnToTitle();
              }}
              onClose={() => setModal('none')}
            />
          )}

          {/* Level Clear / Semester Victory / 挂科 Retry Overlays */}
          {hud.phase === 'level_clear' && (
            <div className="modal-backdrop">
              <div className="rpg-modal result-modal">
                <div className="result-badge success">★ 准点签到成功</div>
                <h2>{hud.quest?.title ?? '本节课程'} · 顺利完成！</h2>
                <p className="result-desc">
                  你成功在太阳膜日落前冲进教室！当前加权总 GPA：
                  <strong> {hud.weightedGpa.toFixed(2)}</strong>（{gpaRankName(hud.weightedGpa)}）
                </p>
                <div className="result-actions">
                  <button
                    type="button"
                    className="rpg-btn ghost"
                    onClick={() => engineRef.current?.startFreeRoam()}
                  >
                    先自由逛逛校园
                  </button>
                  <button
                    type="button"
                    className="rpg-btn primary"
                    onClick={() => engineRef.current?.advanceNextLevel()}
                  >
                    奔赴下一节课 →
                  </button>
                </div>
              </div>
            </div>
          )}

          {hud.phase === 'semester_victory' && (
            <div className="modal-backdrop">
              <div className="rpg-modal result-modal">
                <div className="result-badge gold">🏆 本学期赶课大满贯</div>
                <h2>恭喜你！全校 5 节课程全部通关！</h2>
                <p className="result-desc">
                  最终加权总 GPA：<strong>{hud.weightedGpa.toFixed(2)}</strong>（
                  {gpaRankName(hud.weightedGpa)}） · 累计膜服 {hud.defeatedCount} 只膜 · 击败校级
                  Boss {hud.defeatedBossIds.length}/6 位！
                </p>
                <div className="result-actions">
                  <button
                    type="button"
                    className="rpg-btn ghost"
                    onClick={() => engineRef.current?.returnToTitle()}
                  >
                    返回主标题
                  </button>
                  <button
                    type="button"
                    className="rpg-btn primary"
                    onClick={() => engineRef.current?.startFreeRoam()}
                  >
                    继续自由漫游全校
                  </button>
                </div>
              </div>
            </div>
          )}

          {hud.phase === 'failed' && (
            <div className="modal-backdrop">
              <div className="rpg-modal result-modal">
                <div className="result-badge danger">✕ 挂科警告 · GPA 跌落谷底</div>
                <h2>惨遭巨佬膜拜碾压！</h2>
                <p className="result-desc">
                  提示：善用 [6]《程设》防火墙格挡膜拜、[4]《电磁》惯性浮空或 [B] 骑单车电驴拉开身位！
                </p>
                <div className="result-actions">
                  <button
                    type="button"
                    className="rpg-btn ghost"
                    onClick={() => engineRef.current?.returnToTitle()}
                  >
                    返回主标题
                  </button>
                  <button
                    type="button"
                    className="rpg-btn primary"
                    onClick={() => engineRef.current?.retryCurrentLevel()}
                  >
                    重修本节赶课 ↻
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
