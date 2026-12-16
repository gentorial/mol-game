import { useState } from 'react';
import {
  BACKPACK_COLOR_PRESETS,
  DEPTS,
  SHIRT_COLOR_PRESETS,
  START_DORM_PRESETS,
  calcWeightedGpa,
} from '@/gameplay/GameData';
import type { GameMode, PlayerProfile, SaveGameData } from '@/gameplay/SaveManager';

interface TitleOverlayProps {
  existingSave: SaveGameData | null;
  onContinue: () => void;
  onStartNew: (profile: PlayerProfile, mode: GameMode) => void;
  onQuickFreeRoam: () => void;
}

export function TitleOverlay({
  existingSave,
  onContinue,
  onStartNew,
  onQuickFreeRoam,
}: TitleOverlayProps) {
  const [creating, setCreating] = useState(false);
  const [playerName, setPlayerName] = useState(existingSave?.profile.playerName ?? '蜗壳萌新');
  const [deptId, setDeptId] = useState(existingSave?.profile.deptId ?? 'physics');
  const [shirtColor, setShirtColor] = useState(existingSave?.profile.shirtColor ?? SHIRT_COLOR_PRESETS[0].hex);
  const [backpackColor, setBackpackColor] = useState(
    existingSave?.profile.backpackColor ?? BACKPACK_COLOR_PRESETS[0].hex,
  );
  const [startDormId, setStartDormId] = useState(existingSave?.profile.startDormId ?? START_DORM_PRESETS[0].id);

  const deptList = Object.values(DEPTS);
  const savedGpa = existingSave ? calcWeightedGpa(existingSave.subjectGpas) : 0;

  return (
    <div className="title-overlay">
      <div className="title-vignette" />
      <div className={`title-card ${creating ? 'creator-mode' : ''}`}>
        <h1 className="title-logo">膜 · 赶课</h1>

        {!creating ? (
          <div className="title-actions">
            {existingSave && (
              <button
                type="button"
                className="rpg-btn primary lg title-continue-btn"
                onClick={onContinue}
                title={`${existingSave.profile.playerName} · GPA ${savedGpa.toFixed(2)}`}
              >
                继续游戏
              </button>
            )}

            <div className="title-actions-row">
              <button
                type="button"
                className={`rpg-btn ${existingSave ? 'secondary' : 'primary'} lg title-row-btn`}
                onClick={() => setCreating(true)}
              >
                开始新学期
              </button>

              <button
                type="button"
                className="rpg-btn ghost lg title-row-btn"
                onClick={onQuickFreeRoam}
              >
                自由漫游
              </button>

              <a
                className="rpg-btn ghost title-github-btn"
                href="https://github.com/gentorial/mol-game"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="GitHub"
                title="GitHub"
              >
                <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
                  <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.1.78-.25.78-.55 0-.27-.01-1.17-.02-2.12-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11.02 11.02 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.62 1.58.23 2.75.11 3.04.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.38-5.26 5.67.41.36.78 1.06.78 2.14 0 1.55-.01 2.79-.01 3.17 0 .31.21.66.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
                </svg>
              </a>
            </div>
          </div>
        ) : (
          <div className="creator-panel">
            <div className="creator-grid">
              <div className="creator-col">
                <label className="field-label">昵称</label>
                <input
                  className="rpg-input"
                  value={playerName}
                  maxLength={14}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder="输入昵称"
                />

                <label className="field-label">穿搭</label>
                <div className="swatch-row">
                  <span className="swatch-caption">上衣</span>
                  {SHIRT_COLOR_PRESETS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`swatch-btn ${shirtColor === c.hex ? 'active' : ''}`}
                      style={{ background: c.hex }}
                      title={c.label}
                      onClick={() => setShirtColor(c.hex)}
                    />
                  ))}
                </div>
                <div className="swatch-row">
                  <span className="swatch-caption">书包</span>
                  {BACKPACK_COLOR_PRESETS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`swatch-btn ${backpackColor === c.hex ? 'active' : ''}`}
                      style={{ background: c.hex }}
                      title={c.label}
                      onClick={() => setBackpackColor(c.hex)}
                    />
                  ))}
                </div>

                <label className="field-label">出发宿舍</label>
                <div className="dorm-list">
                  {START_DORM_PRESETS.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      className={`dorm-opt ${startDormId === d.id ? 'active' : ''}`}
                      onClick={() => setStartDormId(d.id)}
                    >
                      <strong>{d.label}</strong>
                    </button>
                  ))}
                </div>
              </div>

              <div className="creator-col">
                <label className="field-label">院系</label>
                <div className="dept-grid">
                  {deptList.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      className={`dept-card ${deptId === d.id ? 'active' : ''}`}
                      style={{ borderColor: deptId === d.id ? d.color : undefined }}
                      onClick={() => setDeptId(d.id)}
                    >
                      <span className="dept-icon" style={{ background: d.color }}>
                        {d.icon}
                      </span>
                      <div className="dept-text">
                        <strong>{d.name}</strong>
                        <small>{d.motto}</small>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="creator-footer">
              <button type="button" className="rpg-btn ghost" onClick={() => setCreating(false)}>
                返回
              </button>
              <button
                type="button"
                className="rpg-btn secondary"
                onClick={() =>
                  onStartNew(
                    {
                      playerName: playerName.trim() || '蜗壳萌新',
                      deptId,
                      shirtColor,
                      backpackColor,
                      startDormId,
                    },
                    'freeroam',
                  )
                }
              >
                以此角色自由漫游
              </button>
              <button
                type="button"
                className="rpg-btn primary"
                onClick={() =>
                  onStartNew(
                    {
                      playerName: playerName.trim() || '蜗壳萌新',
                      deptId,
                      shirtColor,
                      backpackColor,
                      startDormId,
                    },
                    'campaign',
                  )
                }
              >
                开始赶课征程 →
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
