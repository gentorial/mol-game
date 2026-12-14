import * as THREE from 'three';

export type AnimeTextureKey =
  | 'terracottaBrick'
  | 'sandyStone'
  | 'mosaicDark'
  | 'pebbleDash'
  | 'whiteStucco'
  | 'granitePlaza'
  | 'asphaltRoad'
  | 'animeGrass'
  | 'warmWood'
  | 'roofSlate'
  | 'animeWindow'
  | 'interiorTileFloor'
  | 'interiorWainscotWall'
  | 'interiorCeilingGrid';

export const BUMP_SCALE_BY_KEY: Record<AnimeTextureKey, number> = {
  terracottaBrick: 0.055,
  sandyStone: 0.042,
  mosaicDark: 0.045,
  pebbleDash: 0.065,
  whiteStucco: 0.022,
  granitePlaza: 0.045,
  asphaltRoad: 0.052,
  animeGrass: 0.032,
  warmWood: 0.038,
  roofSlate: 0.060,
  animeWindow: 0.0,
  interiorTileFloor: 0.024,
  interiorWainscotWall: 0.028,
  interiorCeilingGrid: 0.020,
};

/**
 * High-Resolution Seamless Anime Albedo + Paired Micro-Relief Bump Factory.
 * Delivers studio-grade hand-painted anime textures with recessed mortar shadows,
 * sunlit edge bevels, mineral stone speckles, granular asphalt, brushwork grass,
 * and sky-reflected anime window glass — with paired bump maps for tactile light relief!
 */
export class AnimeTextures {
  private readonly colorCache = new Map<string, THREE.CanvasTexture>();
  private readonly bumpCache = new Map<string, THREE.CanvasTexture>();
  private readonly baseCanvasCache = new Map<AnimeTextureKey, { color: HTMLCanvasElement; bump: HTMLCanvasElement }>();

  get(key: AnimeTextureKey, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
    const cacheKey = `${key}:${repeatX.toFixed(2)}:${repeatY.toFixed(2)}`;
    const hit = this.colorCache.get(cacheKey);
    if (hit) return hit;

    const { color } = this.getOrBuildPair(key);
    const tex = new THREE.CanvasTexture(color);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    this.colorCache.set(cacheKey, tex);
    return tex;
  }

  getBump(key: AnimeTextureKey, repeatX = 1, repeatY = 1): THREE.CanvasTexture | null {
    if ((BUMP_SCALE_BY_KEY[key] ?? 0) <= 0.001) return null;
    const cacheKey = `${key}:${repeatX.toFixed(2)}:${repeatY.toFixed(2)}`;
    const hit = this.bumpCache.get(cacheKey);
    if (hit) return hit;

    const { bump } = this.getOrBuildPair(key);
    const tex = new THREE.CanvasTexture(bump);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    this.bumpCache.set(cacheKey, tex);
    return tex;
  }

  private getOrBuildPair(key: AnimeTextureKey): { color: HTMLCanvasElement; bump: HTMLCanvasElement } {
    const existing = this.baseCanvasCache.get(key);
    if (existing) return existing;
    const pair = this.buildBasePair(key);
    this.baseCanvasCache.set(key, pair);
    return pair;
  }

  private buildBasePair(key: AnimeTextureKey): { color: HTMLCanvasElement; bump: HTMLCanvasElement } {
    const size = 512;
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const ctx = cv.getContext('2d')!;

    const bcv = document.createElement('canvas');
    bcv.width = size;
    bcv.height = size;
    const bctx = bcv.getContext('2d')!;
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);

    // Deterministic LCG for crisp repeatable anime texture variation
    let seed = key.split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 1958);
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    if (key === 'terracottaBrick') {
      // Recessed warm-ivory mortar bed
      ctx.fillStyle = '#cfc2b0';
      ctx.fillRect(0, 0, size, size);
      bctx.fillStyle = '#2a2a2a';
      bctx.fillRect(0, 0, size, size);

      const rows = 16;
      const cols = 8;
      const rh = size / rows;
      const cw = size / cols;
      for (let r = 0; r < rows; r++) {
        const off = (r % 2) * (cw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const bx = c * cw + off;
          const by = r * rh;
          const v = (rand() - 0.5) * 26;
          const warmShift = (rand() - 0.5) * 14;
          // Rich hand-painted terracotta brick face with subtle vertical shading
          const grad = ctx.createLinearGradient(0, by + 2, 0, by + rh - 2);
          grad.addColorStop(0, `rgb(${Math.round(212 + v + warmShift)}, ${Math.round(118 + v * 0.7)}, ${Math.round(86 + v * 0.5)})`);
          grad.addColorStop(1, `rgb(${Math.round(186 + v)}, ${Math.round(98 + v * 0.65)}, ${Math.round(70 + v * 0.45)})`);
          ctx.fillStyle = grad;
          ctx.fillRect(bx + 2.5, by + 2.5, cw - 5, rh - 5);

          // Crisp anime sunlit top bevel & subtle bottom shadow lip
          ctx.fillStyle = 'rgba(255, 234, 212, 0.24)';
          ctx.fillRect(bx + 3, by + 2.5, cw - 6, 2);
          ctx.fillStyle = 'rgba(72, 32, 22, 0.26)';
          ctx.fillRect(bx + 3, by + rh - 4.5, cw - 6, 2);

          // Bump height: raised brick body with slight individual relief variation
          const bh = Math.round(188 + (rand() - 0.5) * 34);
          bctx.fillStyle = `rgb(${bh},${bh},${bh})`;
          bctx.fillRect(bx + 3, by + 3, cw - 6, rh - 6);
        }
      }
      // Fine mineral clay speckle for up-close richness
      for (let i = 0; i < 1800; i++) {
        const s = 1 + rand() * 2.2;
        ctx.fillStyle = rand() > 0.5 ? 'rgba(255,240,224,0.12)' : 'rgba(65,30,18,0.12)';
        ctx.fillRect(rand() * size, rand() * size, s, s);
      }
    } else if (key === 'sandyStone') {
      ctx.fillStyle = '#c8baa2';
      ctx.fillRect(0, 0, size, size);
      bctx.fillStyle = '#363636';
      bctx.fillRect(0, 0, size, size);

      const step = 64;
      for (let y = 0; y < size; y += step) {
        for (let x = -step; x < size; x += step * 2) {
          const off = ((y / step) % 2) * step;
          const sx = x + off;
          const v = (rand() - 0.5) * 16;
          const grad = ctx.createLinearGradient(0, y, 0, y + step);
          grad.addColorStop(0, `rgb(${Math.round(238 + v)}, ${Math.round(226 + v)}, ${Math.round(205 + v)})`);
          grad.addColorStop(1, `rgb(${Math.round(224 + v)}, ${Math.round(211 + v)}, ${Math.round(189 + v)})`);
          ctx.fillStyle = grad;
          ctx.fillRect(sx + 2, y + 2, step * 2 - 4, step - 4);
          // Sunlit stone chamfer edge
          ctx.fillStyle = 'rgba(255, 250, 240, 0.34)';
          ctx.fillRect(sx + 2, y + 2, step * 2 - 4, 2);
          ctx.fillStyle = 'rgba(110, 96, 78, 0.22)';
          ctx.fillRect(sx + 2, y + step - 4, step * 2 - 4, 2);

          const bh = Math.round(196 + (rand() - 0.5) * 24);
          bctx.fillStyle = `rgb(${bh},${bh},${bh})`;
          bctx.fillRect(sx + 2.5, y + 2.5, step * 2 - 5, step - 5);
        }
      }
      for (let i = 0; i < 2400; i++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(255,252,244,0.16)' : 'rgba(120,104,84,0.12)';
        ctx.fillRect(rand() * size, rand() * size, 2, 2);
      }
    } else if (key === 'mosaicDark') {
      ctx.fillStyle = '#5a4d46';
      ctx.fillRect(0, 0, size, size);
      bctx.fillStyle = '#2d2d2d';
      bctx.fillRect(0, 0, size, size);
      const cell = 16;
      for (let y = 0; y < size; y += cell) {
        for (let x = 0; x < size; x += cell) {
          const v = (rand() - 0.5) * 28;
          const warm = rand() > 0.68 ? 14 : 0;
          ctx.fillStyle = `rgb(${Math.round(130 + v + warm)}, ${Math.round(109 + v)}, ${Math.round(98 + v * 0.8)})`;
          ctx.fillRect(x + 1.5, y + 1.5, cell - 3, cell - 3);
          ctx.fillStyle = 'rgba(255,244,232,0.16)';
          ctx.fillRect(x + 1.5, y + 1.5, cell - 3, 1.5);
          const bh = Math.round(180 + (rand() - 0.5) * 44);
          bctx.fillStyle = `rgb(${bh},${bh},${bh})`;
          bctx.fillRect(x + 1.5, y + 1.5, cell - 3, cell - 3);
        }
      }
    } else if (key === 'pebbleDash') {
      // Authentic USTC Teach 3 warm brownish-taupe exposed-aggregate pebble-dash (水刷石/干粘石)
      ctx.fillStyle = '#917c69';
      ctx.fillRect(0, 0, size, size);
      bctx.fillStyle = '#707070';
      bctx.fillRect(0, 0, size, size);
      for (let py = 0; py < size; py += 128) {
        for (let px = 0; px < size; px += 128) {
          const dv = (rand() - 0.5) * 12;
          ctx.fillStyle = `rgba(${Math.round(146 + dv)}, ${Math.round(125 + dv)}, ${Math.round(106 + dv)}, 0.52)`;
          ctx.fillRect(px, py, 128, 128);
        }
      }
      // Dense crisp fine pebble-aggregate speckles + tactile bump dots!
      for (let i = 0; i < 8000; i++) {
        const rx = rand() * size;
        const ry = rand() * size;
        const s = 1.5 + rand() * 3.0;
        const roll = rand();
        if (roll < 0.34) {
          ctx.fillStyle = 'rgba(222, 208, 190, 0.62)';
          bctx.fillStyle = 'rgba(235,235,235,0.65)';
        } else if (roll < 0.68) {
          ctx.fillStyle = 'rgba(96, 78, 64, 0.58)';
          bctx.fillStyle = 'rgba(55,55,55,0.6)';
        } else {
          ctx.fillStyle = 'rgba(178, 154, 132, 0.55)';
          bctx.fillStyle = 'rgba(175,175,175,0.55)';
        }
        ctx.fillRect(rx, ry, s, s);
        bctx.fillRect(rx, ry, s, s);
      }
      ctx.strokeStyle = 'rgba(72, 58, 48, 0.34)';
      ctx.lineWidth = 3;
      bctx.strokeStyle = '#1f1f1f';
      bctx.lineWidth = 4;
      for (let k = 0; k < size; k += 128) {
        ctx.beginPath();
        ctx.moveTo(0, k);
        ctx.lineTo(size, k);
        ctx.moveTo(k, 0);
        ctx.lineTo(k, size);
        ctx.stroke();
        bctx.beginPath();
        bctx.moveTo(0, k);
        bctx.lineTo(size, k);
        bctx.moveTo(k, 0);
        bctx.lineTo(k, size);
        bctx.stroke();
      }
    } else if (key === 'whiteStucco') {
      ctx.fillStyle = '#f3f4f1';
      ctx.fillRect(0, 0, size, size);
      bctx.fillStyle = '#929292';
      bctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 900; i++) {
        const rx = rand() * size;
        const ry = rand() * size;
        const w = 10 + rand() * 30;
        const h = 4 + rand() * 10;
        const v = Math.round(234 + rand() * 18);
        ctx.fillStyle = `rgba(${v},${v},${v - 2},0.35)`;
        ctx.fillRect(rx, ry, w, h);
        const bv = Math.round(132 + rand() * 34);
        bctx.fillStyle = `rgba(${bv},${bv},${bv},0.3)`;
        bctx.fillRect(rx, ry, w, h);
      }
      ctx.strokeStyle = 'rgba(148, 158, 168, 0.28)';
      ctx.lineWidth = 2;
      bctx.strokeStyle = '#383838';
      bctx.lineWidth = 3;
      for (let k = 0; k < size; k += 128) {
        ctx.beginPath();
        ctx.moveTo(0, k);
        ctx.lineTo(size, k);
        ctx.moveTo(k, 0);
        ctx.lineTo(k, size);
        ctx.stroke();
        bctx.beginPath();
        bctx.moveTo(0, k);
        bctx.lineTo(size, k);
        bctx.moveTo(k, 0);
        bctx.lineTo(k, size);
        bctx.stroke();
      }
    } else if (key === 'granitePlaza') {
      // Crisp flame-cut architectural granite paving slabs (matching pkusimulator sidewalk crispness in anime palette!)
      ctx.fillStyle = '#aba59a';
      ctx.fillRect(0, 0, size, size);
      bctx.fillStyle = '#242424';
      bctx.fillRect(0, 0, size, size);
      const tile = 64;
      for (let y = 0; y < size; y += tile) {
        for (let x = 0; x < size; x += tile) {
          const v = (rand() - 0.5) * 18;
          const grad = ctx.createLinearGradient(x, y, x + tile, y + tile);
          grad.addColorStop(0, `rgb(${Math.round(232 + v)}, ${Math.round(227 + v)}, ${Math.round(217 + v)})`);
          grad.addColorStop(1, `rgb(${Math.round(218 + v)}, ${Math.round(213 + v)}, ${Math.round(202 + v)})`);
          ctx.fillStyle = grad;
          ctx.fillRect(x + 2, y + 2, tile - 4, tile - 4);
          // Subtle top-left bevel highlight + bottom-right joint shadow
          ctx.fillStyle = 'rgba(255, 253, 248, 0.38)';
          ctx.fillRect(x + 2, y + 2, tile - 4, 2);
          ctx.fillRect(x + 2, y + 2, 2, tile - 4);
          ctx.fillStyle = 'rgba(92, 88, 82, 0.22)';
          ctx.fillRect(x + 2, y + tile - 4, tile - 4, 2);

          const bh = Math.round(204 + (rand() - 0.5) * 22);
          bctx.fillStyle = `rgb(${bh},${bh},${bh})`;
          bctx.fillRect(x + 2.5, y + 2.5, tile - 5, tile - 5);
        }
      }
      // Fine granite mica/quartz mineral flecks
      for (let i = 0; i < 3600; i++) {
        const rx = rand() * size;
        const ry = rand() * size;
        const bright = rand() > 0.48;
        ctx.fillStyle = bright ? 'rgba(255,255,255,0.22)' : 'rgba(95,92,86,0.18)';
        ctx.fillRect(rx, ry, 1.8, 1.8);
        bctx.fillStyle = bright ? 'rgba(240,240,240,0.22)' : 'rgba(95,95,95,0.22)';
        bctx.fillRect(rx, ry, 1.8, 1.8);
      }
    } else if (key === 'asphaltRoad') {
      // Rich crisp granular anime asphalt road (zero blurry pixels up close!)
      ctx.fillStyle = '#5c6470';
      ctx.fillRect(0, 0, size, size);
      bctx.fillStyle = '#7c7c7c';
      bctx.fillRect(0, 0, size, size);

      // Subtle worn tire-track longitudinal tonal variation
      for (let band = 0; band < 4; band++) {
        const bx = (band + 0.5) * (size / 4);
        const g = ctx.createLinearGradient(bx - 42, 0, bx + 42, 0);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(0.5, band % 2 === 0 ? 'rgba(225,234,248,0.06)' : 'rgba(30,36,44,0.08)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(bx - 42, 0, 84, size);
      }
      // Dense crisp aggregate gravel micro-grain + bump texture!
      for (let i = 0; i < 9500; i++) {
        const rx = rand() * size;
        const ry = rand() * size;
        const s = 1.2 + rand() * 2.4;
        const g = Math.round(68 + rand() * 56);
        ctx.fillStyle = `rgba(${g},${g + 4},${g + 10},0.42)`;
        ctx.fillRect(rx, ry, s, s);
        const bv = Math.round(70 + rand() * 145);
        bctx.fillStyle = `rgba(${bv},${bv},${bv},0.55)`;
        bctx.fillRect(rx, ry, s, s);
      }
    } else if (key === 'animeGrass') {
      // Lush 100% Toroidally Seamless Makoto Shinkai / Studio Ghibli painterly sunlit meadow grass!
      ctx.fillStyle = '#8ec761';
      ctx.fillRect(0, 0, size, size);
      bctx.fillStyle = '#7e7e7e';
      bctx.fillRect(0, 0, size, size);

      for (let i = 0; i < 240; i++) {
        const rx = rand() * size;
        const ry = rand() * size;
        const rw = 14 + rand() * 34;
        const rh = 9 + rand() * 22;
        const ang = rand() * Math.PI;
        const roll = rand();
        ctx.fillStyle =
          roll < 0.45
            ? 'rgba(176, 224, 114, 0.42)'
            : roll < 0.85
              ? 'rgba(104, 168, 72, 0.34)'
              : 'rgba(202, 232, 128, 0.30)';
        // Wrap across all 9 toroidal tiles so ZERO edge seam ever appears at any viewing distance!
        for (const ox of [-size, 0, size]) {
          for (const oy of [-size, 0, size]) {
            if (rx + ox + rw < 0 || rx + ox - rw > size || ry + oy + rw < 0 || ry + oy - rw > size) continue;
            ctx.beginPath();
            ctx.ellipse(rx + ox, ry + oy, rw, rh, ang, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      // Crisp individual anime grass blade clusters + bump strokes (toroidally wrapped!)
      for (let i = 0; i < 950; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const lean = (rand() - 0.5) * 6;
        const h = 5 + rand() * 9;
        const lit = rand() > 0.45;
        ctx.strokeStyle = lit ? 'rgba(186, 230, 122, 0.52)' : 'rgba(72, 128, 52, 0.44)';
        ctx.lineWidth = 1.6;
        bctx.strokeStyle = lit ? 'rgba(218,218,218,0.45)' : 'rgba(62,62,62,0.4)';
        bctx.lineWidth = 1.8;
        for (const ox of [-size, 0, size]) {
          for (const oy of [-size, 0, size]) {
            const px = x + ox;
            const py = y + oy;
            if (px < -16 || px > size + 16 || py < -16 || py > size + 16) continue;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px + lean, py - h);
            ctx.stroke();
            bctx.beginPath();
            bctx.moveTo(px, py);
            bctx.lineTo(px + lean, py - h);
            bctx.stroke();
          }
        }
      }
      // Tiny sunlit meadow clover/daisy flecks
      for (let i = 0; i < 45; i++) {
        ctx.fillStyle = rand() > 0.3 ? 'rgba(255, 250, 212, 0.55)' : 'rgba(255, 228, 130, 0.5)';
        ctx.beginPath();
        ctx.arc(rand() * size, rand() * size, 1.5 + rand() * 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (key === 'warmWood') {
      ctx.fillStyle = '#b48454';
      ctx.fillRect(0, 0, size, size);
      bctx.fillStyle = '#303030';
      bctx.fillRect(0, 0, size, size);
      const planks = 12;
      const ph = size / planks;
      for (let p = 0; p < planks; p++) {
        const v = (rand() - 0.5) * 20;
        ctx.fillStyle = `rgb(${Math.round(212 + v)}, ${Math.round(166 + v * 0.8)}, ${Math.round(116 + v * 0.6)})`;
        ctx.fillRect(0, p * ph + 1.5, size, ph - 3);
        const bh = Math.round(190 + (rand() - 0.5) * 24);
        bctx.fillStyle = `rgb(${bh},${bh},${bh})`;
        bctx.fillRect(0, p * ph + 2, size, ph - 4);
        ctx.strokeStyle = 'rgba(122, 80, 44, 0.28)';
        ctx.lineWidth = 1.5;
        for (let g = 0; g < 5; g++) {
          const gy = p * ph + 5 + g * ((ph - 9) / 5);
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.bezierCurveTo(size * 0.33, gy + (rand() - 0.5) * 4, size * 0.66, gy + (rand() - 0.5) * 4, size, gy);
          ctx.stroke();
        }
      }
    } else if (key === 'roofSlate') {
      ctx.fillStyle = '#586676';
      ctx.fillRect(0, 0, size, size);
      bctx.fillStyle = '#606060';
      bctx.fillRect(0, 0, size, size);
      const step = 32;
      for (let x = 0; x < size; x += step) {
        const grad = ctx.createLinearGradient(x, 0, x + step, 0);
        grad.addColorStop(0, 'rgba(230,242,255,0.14)');
        grad.addColorStop(0.5, 'rgba(80,94,112,0.02)');
        grad.addColorStop(1, 'rgba(18,24,34,0.22)');
        ctx.fillStyle = grad;
        ctx.fillRect(x, 0, step, size);

        bctx.fillStyle = '#d4d4d4';
        bctx.fillRect(x + 2, 0, 7, size);
        bctx.fillStyle = '#363636';
        bctx.fillRect(x + step - 4, 0, 4, size);
      }
      for (let y = 0; y < size; y += 64) {
        ctx.strokeStyle = 'rgba(220, 232, 245, 0.2)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        ctx.stroke();
        bctx.fillStyle = '#242424';
        bctx.fillRect(0, y, size, 3);
      }
    } else if (key === 'animeWindow') {
      // Shinkai anime architectural glass: sky reflection + subtle interior blinds & warm ceiling depth!
      const grad = ctx.createLinearGradient(0, 0, 0, size);
      grad.addColorStop(0, '#3a6f96');
      grad.addColorStop(0.45, '#72b6dc');
      grad.addColorStop(0.85, '#b6e2f5');
      grad.addColorStop(1, '#dcf3fc');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);

      // Subtle interior room depth & warm upper ceiling light strip
      ctx.fillStyle = 'rgba(32, 48, 68, 0.24)';
      ctx.fillRect(0, 0, size, 76);
      ctx.fillStyle = 'rgba(255, 234, 184, 0.22)';
      ctx.fillRect(48, 88, size - 96, 26);

      // Iconic Makoto Shinkai crisp diagonal sky reflections
      ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
      ctx.beginPath();
      ctx.moveTo(75, 0);
      ctx.lineTo(188, 0);
      ctx.lineTo(32, size);
      ctx.lineTo(0, size);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.beginPath();
      ctx.moveTo(212, 0);
      ctx.lineTo(252, 0);
      ctx.lineTo(98, size);
      ctx.lineTo(58, size);
      ctx.closePath();
      ctx.fill();
    } else if (key === 'interiorTileFloor') {
      ctx.fillStyle = '#d8d3c9';
      ctx.fillRect(0, 0, size, size);
      bctx.fillStyle = '#323232';
      bctx.fillRect(0, 0, size, size);
      const step = 128;
      for (let y = 0; y < size; y += step) {
        for (let x = 0; x < size; x += step) {
          const v = (rand() - 0.5) * 10;
          ctx.fillStyle = `rgb(${Math.round(236 + v)}, ${Math.round(232 + v)}, ${Math.round(223 + v)})`;
          ctx.fillRect(x + 2, y + 2, step - 4, step - 4);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
          ctx.beginPath();
          ctx.moveTo(x + 8, y + 8);
          ctx.lineTo(x + step * 0.65, y + 8);
          ctx.lineTo(x + 8, y + step * 0.65);
          ctx.closePath();
          ctx.fill();
          bctx.fillStyle = '#cccccc';
          bctx.fillRect(x + 3, y + 3, step - 6, step - 6);
        }
      }
    } else if (key === 'interiorWainscotWall') {
      ctx.fillStyle = '#f6f3eb';
      ctx.fillRect(0, 0, size, size);
      bctx.fillStyle = '#9a9a9a';
      bctx.fillRect(0, 0, size, size);
      const wainY = Math.round(size * 0.54);
      ctx.fillStyle = '#dcd2bf';
      ctx.fillRect(0, wainY, size, size - wainY);
      bctx.fillStyle = '#383838';
      bctx.fillRect(0, wainY, size, size - wainY);
      const tileW = 64;
      const tileH = 44;
      for (let y = wainY; y < size; y += tileH) {
        for (let x = 0; x < size; x += tileW) {
          const v = (rand() - 0.5) * 8;
          ctx.fillStyle = `rgb(${Math.round(238 + v)}, ${Math.round(229 + v)}, ${Math.round(212 + v)})`;
          ctx.fillRect(x + 1.5, y + 1.5, tileW - 3, tileH - 3);
          bctx.fillStyle = '#d6d6d6';
          bctx.fillRect(x + 2, y + 2, tileW - 4, tileH - 4);
        }
      }
      ctx.fillStyle = '#c2b49d';
      ctx.fillRect(0, wainY - 8, size, 10);
      bctx.fillStyle = '#f2f2f2';
      bctx.fillRect(0, wainY - 8, size, 10);
      ctx.fillStyle = '#7e766b';
      ctx.fillRect(0, wainY + 2, size, 3);
      ctx.fillStyle = '#5c626b';
      ctx.fillRect(0, size - 24, size, 24);
    } else if (key === 'interiorCeilingGrid') {
      ctx.fillStyle = '#f7f8fb';
      ctx.fillRect(0, 0, size, size);
      bctx.fillStyle = '#cccccc';
      bctx.fillRect(0, 0, size, size);
      const step = 128;
      ctx.strokeStyle = 'rgba(165, 174, 188, 0.42)';
      ctx.lineWidth = 4;
      bctx.strokeStyle = '#3c3c3c';
      bctx.lineWidth = 6;
      for (let k = 0; k <= size; k += step) {
        ctx.beginPath();
        ctx.moveTo(0, k);
        ctx.lineTo(size, k);
        ctx.moveTo(k, 0);
        ctx.lineTo(k, size);
        ctx.stroke();
        bctx.beginPath();
        bctx.moveTo(0, k);
        bctx.lineTo(size, k);
        bctx.moveTo(k, 0);
        bctx.lineTo(k, size);
        bctx.stroke();
      }
    }

    return { color: cv, bump: bcv };
  }

  dispose(): void {
    for (const tex of this.colorCache.values()) tex.dispose();
    for (const tex of this.bumpCache.values()) tex.dispose();
    this.colorCache.clear();
    this.bumpCache.clear();
    this.baseCanvasCache.clear();
  }
}
