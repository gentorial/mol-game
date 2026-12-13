import { useRef, useState } from 'react';

interface TouchControlsProps {
  onMove: (x: number, y: number) => void;
  onLook: (dx: number, dy: number) => void;
  onJump: () => void;
  onPrimary: () => void;
  onSecondary: () => void;
  onInteract: () => void;
  onVehicle: () => void;
  hasInteractPrompt: boolean;
}

/**
 * Clean Mobile/Tablet Virtual Joystick & Action Buttons.
 * Auto-rendered on touch devices via CSS media query (`pointer: coarse`).
 */
export function TouchControls({
  onMove,
  onLook,
  onJump,
  onPrimary,
  onSecondary,
  onInteract,
  onVehicle,
  hasInteractPrompt,
}: TouchControlsProps) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const joyOrigin = useRef<{ x: number; y: number; id: number } | null>(null);
  const lookPrev = useRef<{ x: number; y: number; id: number } | null>(null);

  const handleJoyStart = (e: React.TouchEvent) => {
    const t = e.changedTouches[0];
    if (!t) return;
    joyOrigin.current = { x: t.clientX, y: t.clientY, id: t.identifier };
  };

  const handleJoyMove = (e: React.TouchEvent) => {
    if (!joyOrigin.current) return;
    const t = Array.from(e.touches).find((x) => x.identifier === joyOrigin.current?.id);
    if (!t) return;
    const maxR = 44;
    const dx = t.clientX - joyOrigin.current.x;
    const dy = t.clientY - joyOrigin.current.y;
    const dist = Math.hypot(dx, dy);
    const scale = dist > maxR ? maxR / dist : 1;
    const kx = dx * scale;
    const ky = dy * scale;
    setKnob({ x: kx, y: ky });
    onMove(kx / maxR, -ky / maxR);
  };

  const handleJoyEnd = () => {
    joyOrigin.current = null;
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  };

  const handleLookStart = (e: React.TouchEvent) => {
    const t = e.changedTouches[0];
    if (!t) return;
    lookPrev.current = { x: t.clientX, y: t.clientY, id: t.identifier };
  };

  const handleLookMove = (e: React.TouchEvent) => {
    if (!lookPrev.current) return;
    const t = Array.from(e.touches).find((x) => x.identifier === lookPrev.current?.id);
    if (!t) return;
    const dx = t.clientX - lookPrev.current.x;
    const dy = t.clientY - lookPrev.current.y;
    lookPrev.current.x = t.clientX;
    lookPrev.current.y = t.clientY;
    onLook(dx * 1.4, dy * 1.4);
  };

  const handleLookEnd = () => {
    lookPrev.current = null;
  };

  return (
    <div className="touch-layer">
      <div
        className="touch-look-pad"
        onTouchStart={handleLookStart}
        onTouchMove={handleLookMove}
        onTouchEnd={handleLookEnd}
      />

      <div
        className="touch-joystick"
        onTouchStart={handleJoyStart}
        onTouchMove={handleJoyMove}
        onTouchEnd={handleJoyEnd}
      >
        <div
          className="touch-knob"
          style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
        />
      </div>

      <div className="touch-actions">
        {hasInteractPrompt && (
          <button type="button" className="touch-btn interact" onClick={onInteract}>
            互动
          </button>
        )}
        <button type="button" className="touch-btn secondary" onClick={onSecondary}>
          3.7
        </button>
        <button type="button" className="touch-btn vehicle" onClick={onVehicle}>
          骑车
        </button>
        <button type="button" className="touch-btn jump" onClick={onJump}>
          跳
        </button>
        <button type="button" className="touch-btn primary" onClick={onPrimary}>
          施法
        </button>
      </div>
    </div>
  );
}
