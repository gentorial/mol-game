import { DEPTS, SUBJECTS, gpaRankName } from '@/gameplay/GameData';

interface TranscriptModalProps {
  playerName: string;
  playerDeptId: string;
  weightedGpa: number;
  subjectGpas: Record<string, number>;
  subjectProgress: Record<string, number>;
  defeatedBossIds: string[];
  defeatedCount: number;
  onClose: () => void;
}

const BOSS_STAMPS = [
  { id: 'boss_shaoyuan', label: '少院全科 4.3（二教上空）' },
  { id: 'boss_math', label: '数院巨佬 4.3（五教）' },
  { id: 'boss_bio', label: '生院巨佬 4.3（西区生科楼）' },
  { id: 'boss_chem', label: '化院巨佬 4.3（中区应化楼）' },
  { id: 'boss_info', label: '信院巨佬 4.3（西区电一楼）' },
  { id: 'boss_track', label: '东区操场疾风膜 3.3' },
];

/**
 * Stylized USTC Student GPA Transcript & Boss Stamp Card ([Tab]).
 */
export function TranscriptModal({
  playerName,
  playerDeptId,
  weightedGpa,
  subjectGpas,
  subjectProgress,
  defeatedBossIds,
  defeatedCount,
  onClose,
}: TranscriptModalProps) {
  const dept = DEPTS[playerDeptId] ?? DEPTS.physics;
  const defeatedSet = new Set(defeatedBossIds);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="rpg-modal transcript-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>中国科学技术大学 · 个人学业成绩单</h2>
            <p className="modal-sub">
              {playerName} · {dept.full}（{dept.motto}） · 累计膜服 {defeatedCount} 只膜
            </p>
          </div>
          <div className="gpa-seal">
            <span>加权总 GPA</span>
            <strong>{weightedGpa.toFixed(2)}</strong>
            <small>{gpaRankName(weightedGpa)}</small>
          </div>
          <button type="button" className="icon-close-btn" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="transcript-grid">
          {SUBJECTS.map((s) => {
            const g = subjectGpas[s.id] ?? 1.3;
            const prog = subjectProgress[s.id] ?? 0;
            const unlocked37 = s.hasSecondary37 && g >= 3.7;
            return (
              <div key={s.id} className="subject-card">
                <div className="sub-head">
                  <span className="sub-badge" style={{ background: s.color }}>
                    {s.icon}
                  </span>
                  <div className="sub-meta">
                    <strong>{s.name}</strong>
                    <small>{s.credits} 学分 · {s.skillName}</small>
                  </div>
                  <div className={`sub-gpa ${g >= 3.7 ? 'gold' : ''}`}>{g.toFixed(1)}</div>
                </div>
                <div className="sub-prog-track">
                  <div
                    className="sub-prog-fill"
                    style={{ width: `${Math.min(100, prog)}%`, background: s.color }}
                  />
                </div>
                <div className="sub-foot">
                  <span>{s.description}</span>
                  {s.hasSecondary37 && (
                    <em className={unlocked37 ? 'unlocked' : 'locked'}>
                      {unlocked37 ? '★ 3.7 [R] 进阶已解锁' : '需 GPA≥3.7 解锁 [R]'}
                    </em>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="boss-stamps-box">
          <h3>全校巨佬膜膜服印章（存档永久生效）</h3>
          <div className="boss-stamp-list">
            {BOSS_STAMPS.map((b) => {
              const done = defeatedSet.has(b.id);
              return (
                <div key={b.id} className={`boss-stamp ${done ? 'done' : ''}`}>
                  <span>{done ? '★ 已膜服' : '○ 未膜服'}</span>
                  <strong>{b.label}</strong>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
