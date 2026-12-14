import { useEffect, useRef, useState } from 'react';
import type { BuildingInstance, OsmRoadsData, Point2, QuestHudInfo, TeleportLocation } from '@/types/world';

interface FullMapModalProps {
  buildings: BuildingInstance[];
  waterPolys: Array<{ id: string; name: string; polygon: Point2[] }>;
  osmRoads?: OsmRoadsData | null;
  teleports: TeleportLocation[];
  playerX: number;
  playerZ: number;
  quest: QuestHudInfo | null;
  onTeleport: (id: string) => void;
  onClose: () => void;
}

/**
 * Interactive Full 3-Campus Map & Fast-Travel Modal ([M]) rendered from real OSM roads & buildings!
 */
export function FullMapModal({
  buildings,
  waterPolys,
  osmRoads,
  teleports,
  playerX,
  playerZ,
  quest,
  onTeleport,
  onClose,
}: FullMapModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [filter, setFilter] = useState<'all' | 'west' | 'mid' | 'east'>('all');

  const filteredTeleports = teleports.filter((t) => filter === 'all' || t.campus === filter);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Real GPS Map bounds with generous framing margin so labels & East dorms NEVER clip edges!
    const minX = -1155;
    const maxX = 1100;
    const minZ = -630;
    const maxZ = 565;
    const sx = (wx: number) => ((wx - minX) / (maxX - minX)) * w;
    const sy = (wz: number) => ((wz - minZ) / (maxZ - minZ)) * h;

    ctx.fillStyle = '#eaf3e2';
    ctx.fillRect(0, 0, w, h);

    // Real OSM road network & curved Jinzhai Viaduct!
    if (osmRoads?.roads?.length) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const rd of osmRoads.roads) {
        if (rd.points.length < 2) continue;
        ctx.beginPath();
        rd.points.forEach(([x, z], i) => {
          if (i === 0) ctx.moveTo(sx(x), sy(z));
          else ctx.lineTo(sx(x), sy(z));
        });
        const isMajor = rd.widthM >= 14;
        ctx.strokeStyle = rd.isTunnel
          ? 'rgba(130, 88, 195, 0.58)'
          : isMajor
            ? 'rgba(66, 78, 96, 0.55)'
            : 'rgba(132, 142, 152, 0.36)';
        ctx.lineWidth = isMajor ? 3.2 : 1.0;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Water bodies
    ctx.fillStyle = '#79c2ea';
    for (const wt of waterPolys) {
      if (wt.polygon.length < 3) continue;
      ctx.beginPath();
      wt.polygon.forEach(([x, z], i) => {
        if (i === 0) ctx.moveTo(sx(x), sy(z));
        else ctx.lineTo(sx(x), sy(z));
      });
      ctx.closePath();
      ctx.fill();
    }

    // All campus buildings
    for (const b of buildings) {
      ctx.beginPath();
      b.polygon.forEach(([x, z], i) => {
        if (i === 0) ctx.moveTo(sx(x), sy(z));
        else ctx.lineTo(sx(x), sy(z));
      });
      ctx.closePath();
      ctx.fillStyle = b.hasInterior ? '#ef8c6b' : b.restricted ? '#9aa5b5' : '#d5ccb8';
      ctx.fill();
      ctx.strokeStyle = b.hasInterior ? '#6b2f1d' : '#657082';
      ctx.lineWidth = b.hasInterior ? 1.2 : 0.6;
      ctx.stroke();
    }

    // Campus zone headers inside the top margin band (ZERO clipping!)
    ctx.font = 'bold 13px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [label, wx] of [
      ['西校区 (West)', -660],
      ['中校区 (Mid)', 65],
      ['东校区 (East)', 650],
    ] as const) {
      const lx = sx(wx);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
      ctx.fillRect(lx - 52, 9, 104, 22);
      ctx.fillStyle = '#232d3e';
      ctx.fillText(label, lx, 20);
    }

    // Quest Star
    if (quest?.active) {
      const qx = sx(quest.targetX);
      const qy = sy(quest.targetZ);
      ctx.fillStyle = 'rgba(245, 166, 35, 0.32)';
      ctx.beginPath();
      ctx.arc(qx, qy, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(qx, qy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Player Pin
    const px = sx(playerX);
    const py = sy(playerZ);
    ctx.fillStyle = '#2563eb';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(px, py, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }, [buildings, waterPolys, osmRoads, playerX, playerZ, quest]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="rpg-modal map-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>USTC 三校区全景地图 & 校车快传</h2>
            <p className="modal-sub">橙红色建筑支持无缝进入室内，点击右侧地标即可快速抵达</p>
          </div>
          <button type="button" className="icon-close-btn" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="map-modal-body">
          <div className="map-canvas-pane">
            <canvas ref={canvasRef} width={680} height={360} />
            <div className="map-legend-row">
              <span><i className="leg-dot player" />你的位置</span>
              <span><i className="leg-dot quest" />当前赶课目标</span>
              <span><i className="leg-dot enterable" />无缝可进入室内</span>
              <span><i className="leg-dot normal" />校园地标建筑</span>
            </div>
          </div>

          <div className="map-pins-pane">
            <div className="filter-tabs">
              {(['all', 'west', 'mid', 'east'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  className={filter === tab ? 'active' : ''}
                  onClick={() => setFilter(tab)}
                >
                  {tab === 'all' ? '全校' : tab === 'west' ? '西区' : tab === 'mid' ? '中区' : '东区'}
                </button>
              ))}
            </div>
            <div className="pin-scroll">
              {filteredTeleports.map((tp) => (
                <button
                  key={tp.id}
                  type="button"
                  className="pin-card"
                  onClick={() => {
                    onTeleport(tp.id);
                    onClose();
                  }}
                >
                  <span className={`tp-campus c-${tp.campus}`}>
                    {tp.campus === 'west' ? '西' : tp.campus === 'mid' ? '中' : '东'}
                  </span>
                  <div className="pin-text">
                    <strong>{tp.label}</strong>
                    {tp.note && <small>{tp.note}</small>}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
