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
            <h2>游戏设置与暂停菜单</h2>
            <p className="modal-sub">随时调节画质与操控手感，流畅冲刺 60+ FPS</p>
          </div>
          <button type="button" className="icon-close-btn" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="settings-section">
          <label className="setting-label">画面预设（性能与画质平衡）</label>
          <div className="seg-group">
            {(
              [
                { id: 'high', label: '高画质', desc: '全分辨率 + 阴影 + 动漫描边' },
                { id: 'balanced', label: '均衡（推荐）', desc: '0.75× 描边缓冲 + 60 FPS' },
                { id: 'fast', label: '极速 60+', desc: '关闭后处理阴影，核显/移动端满帧' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`seg-btn ${settings.quality === opt.id ? 'active' : ''}`}
                onClick={() => setQuality(opt.id)}
              >
                <strong>{opt.label}</strong>
                <small>{opt.desc}</small>
              </button>
            ))}
          </div>
        </div>

        <div className="settings-row">
          <label className="setting-label">音效与音量</label>
          <div className="slider-inline">
            <button
              type="button"
              className="mini-toggle"
              onClick={() => onUpdateSettings({ ...settings, muted: !settings.muted })}
            >
              {settings.muted ? '🔇 已静音' : '🔊 开启'}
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
          <label className="setting-label">视角灵敏度 ({settings.sensitivity.toFixed(1)}×)</label>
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
          <span><b>WASD / Shift / Space</b> 移动冲刺跳跃</span>
          <span><b>1-8 / 左键 / G</b> 切换并施放课本技能</span>
          <span><b>R / 右键</b> 3.7 进阶技能 / 冷热切换</span>
          <span><b>E / Q / B / T</b> 互动签到 · 膜拜 · 骑车 · 五膜电驴突击</span>
          <span><b>M / Tab / Esc</b> 全图快传 · 成绩单 · 菜单</span>
        </div>

        <div className="dev-accordion">
          <button
            type="button"
            className="dev-acc-toggle"
            onClick={() => setDevOpen((v) => !v)}
          >
            <span>高级调试工具（物理线框 / 飞行 / 帧率显示）</span>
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
