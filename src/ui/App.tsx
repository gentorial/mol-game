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
      }, 1800);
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
            <div className="loading-title">膜 · 赶课</div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${loadPct}%` }} />
            </div>
            <div className="loading-label">
              {loadLabel} {loadPct}%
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
                className="gpa-pill compact"
                onClick={() => setModal('transcript')}
                title={`${hud.playerName} · ${gpaRankName(hud.weightedGpa)} · 按 [Tab] 查看成绩单`}
              >
                <span className="dept-dot" style={{ background: playerDept.color }}>
                  {playerDept.icon}
                </span>
                <strong className="gpa-val">{hud.weightedGpa.toFixed(2)}</strong>
              </button>

              <div
                className={`stamina-pill compact ${hud.stamina > hud.maxStamina ? 'overcharged' : ''}`}
                title={`精神力 ${hud.stamina}/${hud.maxStamina}`}
              >
                <div className="stamina-track">
                  <div
                    className={`stamina-bar-fill ${hud.stamina < 20 ? 'low' : ''}`}
                    style={{ width: `${Math.min(100, (hud.stamina / hud.maxStamina) * 100)}%` }}
                  />
                  {hud.stamina > hud.maxStamina && (
                    <div
                      className="stamina-bar-overcharge"
                      style={{
                        width: `${Math.min(100, ((hud.stamina - hud.maxStamina) / hud.maxStamina) * 100)}%`,
                      }}
                    />
                  )}
                </div>
                <span className="stamina-num">{hud.stamina}</span>
              </div>

              {/* Ultra-compact Active Status Icon Chips */}
              <div className="buff-row">
                {hud.buffs.catOvercharge > 0 && (
                  <span className="buff-chip cat" title="吸猫精神力超充">
                    🐱+{hud.buffs.catOvercharge}
                  </span>
                )}
                {hud.buffs.vehicle !== 'none' && (
                  <span className="buff-chip ride" title={hud.buffs.vehicle === 'ebike' ? '小电驴' : '单车'}>
                    {hud.buffs.vehicle === 'ebike' ? '⚡' : '🚲'}
                  </span>
                )}
                {hud.buffs.emLevitate && (
                  <span className="buff-chip em" title="电磁惯性浮空">
                    ⚡浮空
                  </span>
                )}
                {hud.buffs.emField && (
                  <span className="buff-chip em" title="洛伦兹偏转场">
                    ◎力场
                  </span>
                )}
                {hud.buffs.firewall && (
                  <span className="buff-chip cs" title="逻辑防火墙">
                    ⌘
                  </span>
                )}
                {hud.buffs.mathAxisActive && (
                  <span className="buff-chip math" title="数分坐标系">
                    ∫
                  </span>
                )}
                {hud.buffs.coffeeBoostSec > 0 && (
                  <span className="buff-chip coffee" title="1958 拿铁提速">
                    ☕{hud.buffs.coffeeBoostSec}s
                  </span>
                )}
                {hud.buffs.novelReading && (
                  <span className="buff-chip novel" title="看小说">
                    📖{hud.buffs.novelEfficiencyPct}%
                  </span>
                )}
                {hud.buffs.bioSlowSec > 0 && (
                  <span className="buff-chip slow" title="生安减速">
                    ☣
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Top-Center: Minimalist Clock / Quest / Boss Bar */}
          <div className="rpg-top-center">
            {hud.quest?.active ? (
              <div className={`quest-banner compact ${hud.quest.sunsetWarning ? 'urgent' : ''}`}>
                <strong>{hud.quest.targetLabel}</strong>
                <span className={`quest-dist ${hud.quest.inArrivalZone ? 'arrived' : ''}`}>
                  {hud.quest.inArrivalZone ? '[E] 签到' : `${hud.quest.distanceM}m`}
                </span>
                <span className="sun-clock">☀ {formatClock(hud.timeMinutes)}</span>
              </div>
            ) : (
              <div className="roam-banner">
                {hud.locationLabel !== '室外校园' && <strong>{hud.locationLabel}</strong>}
                {hud.floorLabel !== '地面' && <span className="floor-chip">{hud.floorLabel}</span>}
                <span className="sun-clock">☀ {formatClock(hud.timeMinutes)}</span>
              </div>
            )}

            {/* Boss Health Bar when near one of the 6 campus bosses! */}
            {hud.nearestBoss && !hud.nearestBoss.defeated && (
              <div className="boss-bar-wrap">
                <div className="boss-bar-head">
                  <strong>★ {hud.nearestBoss.name}</strong>
                </div>
                <div className="boss-bar-track">
                  <div
                    className="boss-bar-fill"
                    style={{ width: `${Math.max(2, hud.nearestBoss.hpRatio * 100)}%` }}
                  />
                </div>
              </div>
            )}

            {/* Live 3D Elevator Floor LED */}
            {hud.elevatorRide && (
              <div className="elev-ride-banner">
                <span className="elev-led-num">
                  {hud.elevatorRide.direction === 'up' ? '▲' : '▼'}{' '}
                  {String(hud.elevatorRide.currentFloor).padStart(2, '0')}F
                </span>
              </div>
            )}
          </div>

          {/* Top-Right: Icon-Only Minimalist Toolbar */}
          <div className="rpg-top-right">
            <div className="rpg-toolbar-row">
              {!hud.pointerLocked && modal === 'none' && (
                <button
                  type="button"
                  className="nav-icon-btn icon-only accent"
                  onClick={() => engineRef.current?.player?.requestPointerLock()}
                  title="锁定第一人称视角"
                >
                  🎯
                </button>
              )}
              <button
                type="button"
                className="nav-icon-btn icon-only"
                onClick={() => engineRef.current?.toggleVehicle()}
                title="切换单车 / 小电驴 [B]"
              >
                {hud.buffs.vehicle === 'ebike' ? '⚡' : '🚲'}
              </button>
              <button
                type="button"
                className="nav-icon-btn icon-only"
                onClick={() => setModal('map')}
                title="校园地图与传送 [M]"
              >
                🗺
              </button>
              <button
                type="button"
                className="nav-icon-btn icon-only"
                onClick={() => setModal('transcript')}
                title="成绩单与技能说明 [Tab]"
              >
                📜
              </button>
              <button
                type="button"
                className="nav-icon-btn icon-only"
                onClick={() => setModal('settings')}
                title="设置 [Esc]"
              >
                ⚙
              </button>
            </div>
            {settings?.showFps && (
              <span className="fps-mini-pill">
                {hud.fps} FPS · {hud.drawCalls} DC
              </span>
            )}
            {hud.activeSquad && (
              <div className={`squad-alert-banner compact phase-${hud.activeSquad.phase}`}>
                🛵 {hud.activeSquad.aliveCount}/{hud.activeSquad.totalCount}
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

          {/* Bottom-Center: Clean 8-Textbook Hotbar (no floating text banner above!) */}
          <div className="rpg-bottom">
            <div className="hotbar-row">
              {SUBJECTS.map((s, idx) => {
                const selected = s.id === hud.activeBookId;
                const cd = hud.cooldowns[s.id] ?? 0;
                const cdPct = s.cooldownSec > 0 ? Math.min(100, (cd / s.cooldownSec) * 100) : 0;
                const gpaVal = hud.subjectGpas[s.id] ?? 1.3;
                const iconColor =
                  s.id === 'chemistry'
                    ? hud.buffs.chemMode === 'heat'
                      ? '#e05535'
                      : '#2b8fd6'
                    : s.color;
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
                    <span className={`slot-gpa ${gpaVal >= 3.7 ? 'gold' : ''}`}>{gpaVal.toFixed(1)}</span>
                    <span className="slot-icon" style={{ color: iconColor }}>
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
                </div>
                <div className="elev-cop-grid">
                  {[...hud.elevatorPanel.floors].reverse().map((fl) => {
                    const isHere = fl === hud.elevatorPanel?.currentFloor;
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
                <div className="result-badge success">★ 准点签到</div>
                <h2>{hud.quest?.title ?? '本节课程'} 完成</h2>
                <p className="result-desc">
                  总 GPA <strong>{hud.weightedGpa.toFixed(2)}</strong>
                </p>
                <div className="result-actions">
                  <button
                    type="button"
                    className="rpg-btn ghost"
                    onClick={() => engineRef.current?.startFreeRoam()}
                  >
                    自由漫游
                  </button>
                  <button
                    type="button"
                    className="rpg-btn primary"
                    onClick={() => engineRef.current?.advanceNextLevel()}
                  >
                    下一节课 →
                  </button>
                </div>
              </div>
            </div>
          )}

          {hud.phase === 'semester_victory' && (
            <div className="modal-backdrop">
              <div className="rpg-modal result-modal">
                <div className="result-badge gold">🏆 学期通关</div>
                <h2>全校 5 节课全部签到完成</h2>
                <p className="result-desc">
                  总 GPA <strong>{hud.weightedGpa.toFixed(2)}</strong> · 膜服 {hud.defeatedCount} · Boss {hud.defeatedBossIds.length}/6
                </p>
                <div className="result-actions">
                  <button
                    type="button"
                    className="rpg-btn ghost"
                    onClick={() => engineRef.current?.returnToTitle()}
                  >
                    返回标题
                  </button>
                  <button
                    type="button"
                    className="rpg-btn primary"
                    onClick={() => engineRef.current?.startFreeRoam()}
                  >
                    继续漫游
                  </button>
                </div>
              </div>
            </div>
          )}

          {hud.phase === 'failed' && (
            <div className="modal-backdrop">
              <div className="rpg-modal result-modal">
                <div className="result-badge danger">✕ 挂科</div>
                <h2>GPA 跌至 1.0</h2>
                <div className="result-actions">
                  <button
                    type="button"
                    className="rpg-btn ghost"
                    onClick={() => engineRef.current?.returnToTitle()}
                  >
                    返回标题
                  </button>
                  <button
                    type="button"
                    className="rpg-btn primary"
                    onClick={() => engineRef.current?.retryCurrentLevel()}
                  >
                    重修本节 ↻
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
