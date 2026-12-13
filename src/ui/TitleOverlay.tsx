import { useState } from 'react';
import {
  BACKPACK_COLOR_PRESETS,
  DEPTS,
  SHIRT_COLOR_PRESETS,
  START_DORM_PRESETS,
  calcWeightedGpa,
} from '@/gameplay/GameData';
import type { GameMode, PlayerProfile, SaveGameData } from '@/gameplay/SaveManager';
import { CLASS_LEVELS } from '@/gameplay/ClassScheduleSystem';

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
  const savedDept = existingSave ? DEPTS[existingSave.profile.deptId] : null;
  const savedGpa = existingSave ? calcWeightedGpa(existingSave.subjectGpas) : 0;

  return (
    <div className="title-overlay">
      <div className="title-vignette" />
      <div className={`title-card ${creating ? 'creator-mode' : ''}`}>
        <div className="title-badge">USTC 3D 卡通校园动作 RPG</div>
        <h1 className="title-logo">膜 · 赶课</h1>
        <p className="title-tagline">
          三校区全实景建模 · 金寨路高架 · 8 本科大教材技能 · 在日落前突破巨佬膜赶去早八！
        </p>

        {!creating ? (
          <div className="title-actions">
            {existingSave && (
              <button type="button" className="rpg-btn primary lg" onClick={onContinue}>
                <div className="btn-main-line">继续赶课 · {existingSave.profile.playerName}</div>
                <div className="btn-sub-line">
                  {savedDept?.name ?? '物院'} · GPA {savedGpa.toFixed(2)} ·{' '}
                  {existingSave.mode === 'campaign'
                    ? `第 ${existingSave.levelIndex + 1}/${CLASS_LEVELS.length} 节`
                    : '自由漫游'}
                </div>
              </button>
            )}

            <button
              type="button"
              className={`rpg-btn ${existingSave ? 'secondary' : 'primary'} lg`}
              onClick={() => setCreating(true)}
            >
              <div className="btn-main-line">开始新学期（创建角色与院系）</div>
              <div className="btn-sub-line">从宿舍床上惊醒，自定义穿搭、院系加成并挑战 5 节全校赶课</div>
            </button>

            <button type="button" className="rpg-btn ghost lg" onClick={onQuickFreeRoam}>
              <div className="btn-main-line">自由漫游模式</div>
              <div className="btn-sub-line">解锁全 8 科 3.7 进阶技能与单车/电驴，畅游东西中三校区</div>
            </button>
          </div>
        ) : (
          <div className="creator-panel">
            <div className="creator-grid">
              <div className="creator-col">
                <label className="field-label">学生昵称</label>
                <input
                  className="rpg-input"
                  value={playerName}
                  maxLength={14}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder="输入你的蜗壳昵称"
                />

                <label className="field-label">穿搭配色（Q版衣色 / 书包色）</label>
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

                <label className="field-label">出发宿舍区</label>
                <div className="dorm-list">
                  {START_DORM_PRESETS.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      className={`dorm-opt ${startDormId === d.id ? 'active' : ''}`}
                      onClick={() => setStartDormId(d.id)}
                    >
                      <strong>{d.label}</strong>
                      <span>{d.campus} · {d.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="creator-col">
                <label className="field-label">选择所属院系（影响对应教材 GPA 学习速率）</label>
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
