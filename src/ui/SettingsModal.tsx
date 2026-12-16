import { useState } from 'react';
import type { GraphicsQuality, PlayerSettings } from '@/gameplay/SaveManager';

interface SettingsModalProps {
  settings: PlayerSettings;
  flyMode: boolean;
  wireDebug: boolean;
  postProcess: boolean;
  timePaused: boolean;
  onUpdateSettings: (next: PlayerSettings) => void;
  onToggleFly: () => void;
  onToggleWire: () => void;
  onTogglePostProcess: () => void;
  onToggleTime: () => void;
  onSwitchFreeRoam: () => void;
  onReturnTitle: () => void;
  onClose: () => void;
}

/**
 * Clean RPG Pause & Settings Modal ([Esc]).
 * Developer toggles (F3/F4/Fly/FPS) live tucked neatly inside a collapsible accordion!
 */
export function SettingsModal({
  settings,
  flyMode,
  wireDebug,
  postProcess,
  timePaused,
  onUpdateSettings,
  onToggleFly,
  onToggleWire,
  onTogglePostProcess,
  onToggleTime,
  onSwitchFreeRoam,
  onReturnTitle,
  onClose,
}: SettingsModalProps) {
  const [devOpen, setDevOpen] = useState(false);

  const setQuality = (quality: GraphicsQuality) => {
    onUpdateSettings({ ...settings, quality });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="rpg-modal settings-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>设置</h2>
          </div>
          <button type="button" className="icon-close-btn" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="settings-section">
          <label className="setting-label">画质</label>
          <div className="seg-group">
            {(
              [
                { id: 'high', label: '高' },
                { id: 'balanced', label: '中' },
                { id: 'fast', label: '低' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`seg-btn ${settings.quality === opt.id ? 'active' : ''}`}
                onClick={() => setQuality(opt.id)}
              >
                <strong>{opt.label}</strong>
              </button>
            ))}
          </div>
        </div>

        <div className="settings-row">
          <label className="setting-label">音量</label>
          <div className="slider-inline">
            <button
              type="button"
              className="mini-toggle"
              onClick={() => onUpdateSettings({ ...settings, muted: !settings.muted })}
            >
              {settings.muted ? '🔇' : '🔊'}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.volume}
              onChange={(e) =>
                onUpdateSettings({ ...settings, volume: Number(e.target.value), muted: false })
              }
            />
          </div>
        </div>

        <div className="settings-row">
          <label className="setting-label">灵敏度 {settings.sensitivity.toFixed(1)}×</label>
          <input
            type="range"
            min={0.4}
            max={2.2}
            step={0.1}
            value={settings.sensitivity}
            onChange={(e) => onUpdateSettings({ ...settings, sensitivity: Number(e.target.value) })}
          />
        </div>

        <div className="controls-cheatsheet">
          <span><b>WASD / Shift / Space</b> 移动 · 冲刺 · 跳跃</span>
          <span><b>1-8 / 左键 / R</b> 课本技能</span>
          <span><b>E / Q / B</b> 互动 · 膜拜 · 骑车</span>
          <span><b>M / Tab / Esc</b> 地图 · 成绩单 · 菜单</span>
        </div>

        <div className="dev-accordion">
          <button
            type="button"
            className="dev-acc-toggle"
            onClick={() => setDevOpen((v) => !v)}
          >
            <span>调试工具</span>
            <span>{devOpen ? '▲' : '▼'}</span>
          </button>
          {devOpen && (
            <div className="dev-acc-body">
              <button
                type="button"
                className={settings.showFps ? 'active' : ''}
                onClick={() => onUpdateSettings({ ...settings, showFps: !settings.showFps })}
              >
                帧率监控: {settings.showFps ? '显示' : '隐藏'}
              </button>
              <button type="button" className={flyMode ? 'active' : ''} onClick={onToggleFly}>
                创意飞行 [F]: {flyMode ? '开' : '关'}
              </button>
              <button type="button" className={wireDebug ? 'active' : ''} onClick={onToggleWire}>
                物理线框 [F3]: {wireDebug ? '开' : '关'}
              </button>
              <button
                type="button"
                className={postProcess ? 'active' : ''}
                onClick={onTogglePostProcess}
              >
                动漫描边 [F4]: {postProcess ? '开' : '关'}
              </button>
              <button type="button" className={timePaused ? 'active' : ''} onClick={onToggleTime}>
                太阳钟: {timePaused ? '暂停' : '运行'}
              </button>
            </div>
          )}
        </div>

        <div className="settings-footer">
          <button type="button" className="rpg-btn ghost" onClick={onReturnTitle}>
            返回主标题
          </button>
          <button
            type="button"
            className="rpg-btn secondary"
            onClick={() => {
              onSwitchFreeRoam();
              onClose();
            }}
          >
            切换自由漫游
          </button>
          <button type="button" className="rpg-btn primary" onClick={onClose}>
            继续游戏
          </button>
        </div>
      </div>
    </div>
  );
}
