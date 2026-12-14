import { useEffect, useRef } from 'react';
import type { BuildingInstance, OsmRoadsData, Point2, QuestHudInfo } from '@/types/world';

interface MinimapProps {
  buildings: BuildingInstance[];
  waterPolys: Array<{ id: string; name: string; polygon: Point2[] }>;
  osmRoads?: OsmRoadsData | null;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  campus: string;
  quest: QuestHudInfo | null;
  onOpenFullMap: () => void;
}

/**
 * Circular Anime RPG Radar Minimap with Real OSM Roads & Quest Directional Beacon.
 */
export function Minimap({
  buildings,
  waterPolys,
  osmRoads,
  playerX,
  playerZ,
  playerYaw,
  campus,
  quest,
  onOpenFullMap,
}: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = w * 0.5 - 2;

    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();

    // Soft anime meadow radar backdrop
    ctx.fillStyle = '#e7f2df';
    ctx.fillRect(0, 0, w, h);

    const span = 210;
    const scale = w / (span * 2);
    const toSx = (wx: number) => cx + (wx - playerX) * scale;
    const toSy = (wz: number) => cy + (wz - playerZ) * scale;

    // Radar concentric rings
    ctx.strokeStyle = 'rgba(55, 80, 68, 0.14)';
    ctx.lineWidth = 1;
    for (const rad of [r * 0.38, r * 0.72]) {
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Real OSM Campus Roads & Avenues
    if (osmRoads?.roads?.length) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const rd of osmRoads.roads) {
        if (rd.points.length < 2) continue;
        const p0 = rd.points[0];
        if (Math.abs(p0[0] - playerX) > span + 180 && Math.abs(p0[1] - playerZ) > span + 180) continue;
        ctx.beginPath();
        rd.points.forEach(([x, z], i) => {
          const sx = toSx(x);
          const sy = toSy(z);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        const isMajor = rd.widthM >= 14;
        ctx.strokeStyle = rd.isTunnel ? 'rgba(130, 95, 190, 0.5)' : isMajor ? 'rgba(72, 84, 102, 0.62)' : 'rgba(125, 134, 146, 0.45)';
        ctx.lineWidth = Math.max(0.9, rd.widthM * scale * 0.9);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Water bodies (Yexi Lake, etc.)
    ctx.fillStyle = '#75bee8';
    for (const wt of waterPolys) {
      if (wt.polygon.length < 3) continue;
      ctx.beginPath();
      wt.polygon.forEach(([x, z], i) => {
        const sx = toSx(x);
        const sy = toSy(z);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.closePath();
      ctx.fill();
    }

    // Buildings
    for (const b of buildings) {
      if (
        Math.abs(b.center.x - playerX) > span + 95 ||
        Math.abs(b.center.z - playerZ) > span + 95
      ) {
        continue;
      }
      ctx.beginPath();
      b.polygon.forEach(([x, z], i) => {
        const sx = toSx(x);
        const sy = toSy(z);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.closePath();
      ctx.fillStyle = b.hasInterior ? '#ef8c6b' : b.restricted ? '#9da8b8' : '#d5ccb8';
      ctx.fill();
      ctx.strokeStyle = b.hasInterior ? '#6b2f1d' : '#586272';
      ctx.lineWidth = b.hasInterior ? 1.3 : 0.7;
      ctx.stroke();
    }

    // Quest objective beacon (or directional golden chevron on radar rim if off-radar!)
    if (quest?.active) {
      const qx = toSx(quest.targetX);
      const qy = toSy(quest.targetZ);
      const dx = qx - cx;
      const dy = qy - cy;
      const dist = Math.hypot(dx, dy);
      if (dist < r - 10) {
        ctx.fillStyle = 'rgba(255, 196, 46, 0.34)';
        ctx.beginPath();
        ctx.arc(qx, qy, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f59e0b';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(qx, qy, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        const ang = Math.atan2(dy, dx);
        const ex = cx + Math.cos(ang) * (r - 9);
        const ey = cy + Math.sin(ang) * (r - 9);
        ctx.save();
        ctx.translate(ex, ey);
        ctx.rotate(ang);
        ctx.fillStyle = '#f59e0b';
        ctx.strokeStyle = '#252e3f';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(7, 0);
        ctx.lineTo(-5, -5);
        ctx.lineTo(-2, 0);
        ctx.lineTo(-5, 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Player heading cone + crisp anime pointer
    const fx = -Math.sin(playerYaw);
    const fz = -Math.cos(playerYaw);
    const ang = Math.atan2(fz, fx);
    ctx.fillStyle = 'rgba(54, 122, 232, 0.28)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, 26, ang - 0.48, ang + 0.48);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#2c6fe0';
    ctx.beginPath();
    ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.restore();
  }, [buildings, waterPolys, osmRoads, playerX, playerZ, playerYaw, quest]);

  return (
    <button
      type="button"
      className="radar-wrap"
      onClick={onOpenFullMap}
      title="点击或按 [M] 打开三校区全图与快捷传送"
    >
      <div className="radar-north">N</div>
      <canvas ref={canvasRef} width={152} height={152} />
      <div className="radar-campus-pill">{campus} · [M]</div>
    </button>
  );
}
