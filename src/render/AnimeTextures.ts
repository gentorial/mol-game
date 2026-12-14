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

/**
 * High-Resolution Seamless Anime Procedural Texture Factory.
 * Replaces flat plastic solid colors with subtle hand-painted mortar lines, stone seams,
 * brushwork grass, asphalt grain, wood planks, and sky-reflected anime window glass!
 */
export class AnimeTextures {
  private readonly cache = new Map<string, THREE.CanvasTexture>();

  get(key: AnimeTextureKey, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
    const cacheKey = `${key}:${repeatX.toFixed(2)}:${repeatY.toFixed(2)}`;
    const hit = this.cache.get(cacheKey);
    if (hit) return hit;

    const base = this.buildBaseCanvas(key);
    const tex = new THREE.CanvasTexture(base);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    this.cache.set(cacheKey, tex);
    return tex;
  }

  private buildBaseCanvas(key: AnimeTextureKey): HTMLCanvasElement {
    const size = 512;
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const ctx = cv.getContext('2d')!;

    // Deterministic LCG for crisp repeatable anime texture variation
    let seed = key.split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 1958);
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    if (key === 'terracottaBrick') {
      ctx.fillStyle = '#c86e50';
      ctx.fillRect(0, 0, size, size);
      const rows = 16;
      const cols = 8;
      const rh = size / rows;
      const cw = size / cols;
      for (let r = 0; r < rows; r++) {
        const off = (r % 2) * (cw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const v = (rand() - 0.5) * 18;
          ctx.fillStyle = `rgb(${Math.round(202 + v)}, ${Math.round(112 + v * 0.7)}, ${Math.round(82 + v * 0.5)})`;
          ctx.fillRect(c * cw + off + 2, r * rh + 2, cw - 4, rh - 4);
        }
      }
      // Subtle anime mortar lines
      ctx.strokeStyle = 'rgba(244, 232, 214, 0.35)';
      ctx.lineWidth = 2;
      for (let r = 0; r <= rows; r++) {
        ctx.beginPath();
        ctx.moveTo(0, r * rh);
        ctx.lineTo(size, r * rh);
        ctx.stroke();
      }
    } else if (key === 'sandyStone') {
      ctx.fillStyle = '#e7dcc8';
      ctx.fillRect(0, 0, size, size);
      const step = 64;
      for (let y = 0; y < size; y += step) {
        for (let x = 0; x < size; x += step * 2) {
          const off = ((y / step) % 2) * step;
          const v = (rand() - 0.5) * 12;
          ctx.fillStyle = `rgb(${Math.round(233 + v)}, ${Math.round(221 + v)}, ${Math.round(200 + v)})`;
          ctx.fillRect((x + off) % size, y, step * 2 - 2, step - 2);
          ctx.strokeStyle = 'rgba(130, 118, 102, 0.28)';
          ctx.lineWidth = 2;
          ctx.strokeRect((x + off) % size + 1, y + 1, step * 2 - 2, step - 2);
        }
      }
    } else if (key === 'mosaicDark') {
      // Teach 3 iconic dark brown-rust-grey small mosaic tiles
      ctx.fillStyle = '#7c6a61';
      ctx.fillRect(0, 0, size, size);
      const cell = 16;
      for (let y = 0; y < size; y += cell) {
        for (let x = 0; x < size; x += cell) {
          const v = (rand() - 0.5) * 24;
          const warm = rand() > 0.7 ? 12 : 0;
          ctx.fillStyle = `rgb(${Math.round(128 + v + warm)}, ${Math.round(108 + v)}, ${Math.round(98 + v * 0.8)})`;
          ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
        }
      }
    } else if (key === 'pebbleDash') {
      // Authentic USTC Teach 3 warm brownish-taupe exposed-aggregate pebble-dash (水刷石/干粘石)
      ctx.fillStyle = '#917c69';
      ctx.fillRect(0, 0, size, size);
      // Subtle weathered architectural panel variation
      for (let py = 0; py < size; py += 128) {
        for (let px = 0; px < size; px += 128) {
          const dv = (rand() - 0.5) * 10;
          ctx.fillStyle = `rgba(${Math.round(145 + dv)}, ${Math.round(124 + dv)}, ${Math.round(105 + dv)}, 0.45)`;
          ctx.fillRect(px, py, 128, 128);
        }
      }
      // Dense crisp fine pebble-aggregate speckles (warm cream, tan, dark brown gravel)
      for (let i = 0; i < 6500; i++) {
        const roll = rand();
        if (roll < 0.34) ctx.fillStyle = 'rgba(214, 200, 182, 0.55)';
        else if (roll < 0.68) ctx.fillStyle = 'rgba(104, 86, 72, 0.55)';
        else ctx.fillStyle = 'rgba(176, 152, 130, 0.52)';
        const s = 1.5 + rand() * 3.0;
        ctx.fillRect(rand() * size, rand() * size, s, s);
      }
      // Subtle concrete expansion joint lines
      ctx.strokeStyle = 'rgba(78, 64, 54, 0.24)';
      ctx.lineWidth = 2;
      for (let k = 0; k < size; k += 128) {
        ctx.beginPath();
        ctx.moveTo(0, k);
        ctx.lineTo(size, k);
        ctx.moveTo(k, 0);
        ctx.lineTo(k, size);
        ctx.stroke();
      }
    } else if (key === 'whiteStucco') {
      ctx.fillStyle = '#f4f5f2';
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 400; i++) {
        const v = Math.round(238 + rand() * 14);
        ctx.fillStyle = `rgba(${v},${v},${v - 2},0.32)`;
        ctx.fillRect(rand() * size, rand() * size, 12 + rand() * 34, 4 + rand() * 12);
      }
      // Subtle architectural expansion joint grid
      ctx.strokeStyle = 'rgba(160, 168, 175, 0.22)';
      ctx.lineWidth = 2;
      for (let k = 0; k < size; k += 128) {
        ctx.beginPath();
        ctx.moveTo(0, k);
        ctx.lineTo(size, k);
        ctx.moveTo(k, 0);
        ctx.lineTo(k, size);
        ctx.stroke();
      }
    } else if (key === 'granitePlaza') {
      ctx.fillStyle = '#e2dcd0';
      ctx.fillRect(0, 0, size, size);
      const tile = 64;
      for (let y = 0; y < size; y += tile) {
        for (let x = 0; x < size; x += tile) {
          const v = (rand() - 0.5) * 14;
          ctx.fillStyle = `rgb(${Math.round(226 + v)}, ${Math.round(220 + v)}, ${Math.round(209 + v)})`;
          ctx.fillRect(x + 1.5, y + 1.5, tile - 3, tile - 3);
        }
      }
      ctx.strokeStyle = 'rgba(100, 96, 90, 0.25)';
      ctx.lineWidth = 2;
      for (let k = 0; k <= size; k += tile) {
        ctx.beginPath();
        ctx.moveTo(0, k);
        ctx.lineTo(size, k);
        ctx.moveTo(k, 0);
        ctx.lineTo(k, size);
        ctx.stroke();
      }
    } else if (key === 'asphaltRoad') {
      ctx.fillStyle = '#6c727d';
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 2200; i++) {
        const g = Math.round(92 + rand() * 36);
        ctx.fillStyle = `rgba(${g},${g + 3},${g + 8},0.35)`;
        ctx.fillRect(rand() * size, rand() * size, 2 + rand() * 3, 2 + rand() * 3);
      }
    } else if (key === 'animeGrass') {
      ctx.fillStyle = '#99d16b';
      ctx.fillRect(0, 0, size, size);
      // Soft painterly anime grass patches + blade strokes (matches Doubao Image 1!)
      for (let i = 0; i < 160; i++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(179, 224, 121, 0.45)' : 'rgba(122, 184, 88, 0.35)';
        ctx.beginPath();
        ctx.ellipse(rand() * size, rand() * size, 16 + rand() * 36, 10 + rand() * 24, rand() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(92, 152, 68, 0.38)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 360; i++) {
        const x = rand() * size;
        const y = rand() * size;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rand() - 0.5) * 6, y - 6 - rand() * 8);
        ctx.stroke();
      }
    } else if (key === 'warmWood') {
      ctx.fillStyle = '#d4a674';
      ctx.fillRect(0, 0, size, size);
      const planks = 12;
      const ph = size / planks;
      for (let p = 0; p < planks; p++) {
        const v = (rand() - 0.5) * 18;
        ctx.fillStyle = `rgb(${Math.round(212 + v)}, ${Math.round(166 + v * 0.8)}, ${Math.round(116 + v * 0.6)})`;
        ctx.fillRect(0, p * ph + 1, size, ph - 2);
        ctx.strokeStyle = 'rgba(125, 84, 48, 0.22)';
        ctx.lineWidth = 1.5;
        for (let g = 0; g < 4; g++) {
          const gy = p * ph + 6 + g * ((ph - 10) / 4);
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.bezierCurveTo(size * 0.33, gy + (rand() - 0.5) * 4, size * 0.66, gy + (rand() - 0.5) * 4, size, gy);
          ctx.stroke();
        }
      }
    } else if (key === 'roofSlate') {
      ctx.fillStyle = '#5c6a7a';
      ctx.fillRect(0, 0, size, size);
      const step = 32;
      for (let x = 0; x < size; x += step) {
        ctx.fillStyle = (x / step) % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(20,28,38,0.12)';
        ctx.fillRect(x, 0, step, size);
        ctx.strokeStyle = 'rgba(32, 40, 52, 0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, size);
        ctx.stroke();
      }
      for (let y = 0; y < size; y += 64) {
        ctx.strokeStyle = 'rgba(220, 230, 240, 0.16)';
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        ctx.stroke();
      }
    } else if (key === 'animeWindow') {
      const grad = ctx.createLinearGradient(0, 0, 0, size);
      grad.addColorStop(0, '#4f88ab');
      grad.addColorStop(0.55, '#8ac8e6');
      grad.addColorStop(1, '#c8e9f7');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
      // Iconic anime diagonal sky reflection sheen
      ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
      ctx.beginPath();
      ctx.moveTo(80, 0);
      ctx.lineTo(180, 0);
      ctx.lineTo(30, size);
      ctx.lineTo(0, size);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(210, 0);
      ctx.lineTo(245, 0);
      ctx.lineTo(95, size);
      ctx.lineTo(60, size);
      ctx.closePath();
      ctx.fill();
      // Subtle interior curtain/ceiling hint at top
      ctx.fillStyle = 'rgba(42, 62, 82, 0.18)';
      ctx.fillRect(0, 0, size, 64);
    } else if (key === 'interiorTileFloor') {
      // Bright polished 600x600mm warm cream-grey USTC dorm ceramic floor tiles!
      ctx.fillStyle = '#e7e4dc';
      ctx.fillRect(0, 0, size, size);
      const step = 128;
      for (let y = 0; y < size; y += step) {
        for (let x = 0; x < size; x += step) {
          const v = (rand() - 0.5) * 10;
          ctx.fillStyle = `rgb(${Math.round(234 + v)}, ${Math.round(230 + v)}, ${Math.round(221 + v)})`;
          ctx.fillRect(x + 2, y + 2, step - 4, step - 4);
          // Subtle diagonal ceramic gloss highlight
          ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
          ctx.beginPath();
          ctx.moveTo(x + 8, y + 8);
          ctx.lineTo(x + step * 0.65, y + 8);
          ctx.lineTo(x + 8, y + step * 0.65);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.strokeStyle = 'rgba(130, 126, 118, 0.34)';
      ctx.lineWidth = 3;
      for (let k = 0; k <= size; k += step) {
        ctx.beginPath();
        ctx.moveTo(0, k);
        ctx.lineTo(size, k);
        ctx.moveTo(k, 0);
        ctx.lineTo(k, size);
        ctx.stroke();
      }
    } else if (key === 'interiorWainscotWall') {
      // Authentic USTC Mid Dorm 6 corridor wall: bright cream upper paint + warm ivory tiled wainscot (matching user's real photo!) + dark baseboard!
      ctx.fillStyle = '#f6f3eb';
      ctx.fillRect(0, 0, size, size);
      // Lower wainscot ceramic tile band (bottom 45% of wall height)
      const wainY = Math.round(size * 0.54);
      ctx.fillStyle = '#ece3d3';
      ctx.fillRect(0, wainY, size, size - wainY);
      const tileW = 64;
      const tileH = 44;
      for (let y = wainY; y < size; y += tileH) {
        for (let x = 0; x < size; x += tileW) {
          const v = (rand() - 0.5) * 8;
          ctx.fillStyle = `rgb(${Math.round(237 + v)}, ${Math.round(228 + v)}, ${Math.round(211 + v)})`;
          ctx.fillRect(x + 1.5, y + 1.5, tileW - 3, tileH - 3);
        }
      }
      ctx.strokeStyle = 'rgba(155, 142, 124, 0.32)';
      ctx.lineWidth = 2;
      for (let y = wainY; y <= size; y += tileH) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        ctx.stroke();
      }
      for (let x = 0; x <= size; x += tileW) {
        ctx.beginPath();
        ctx.moveTo(x, wainY);
        ctx.lineTo(x, size);
        ctx.stroke();
      }
      // Crisp horizontal chair-rail molding separating upper paint & lower ceramic tiles
      ctx.fillStyle = '#c2b49d';
      ctx.fillRect(0, wainY - 8, size, 10);
      ctx.fillStyle = '#7e766b';
      ctx.fillRect(0, wainY + 2, size, 3);
      // Dark ceramic floor baseboard at very bottom
      ctx.fillStyle = '#5c626b';
      ctx.fillRect(0, size - 24, size, 24);
    } else if (key === 'interiorCeilingGrid') {
      // Clean bright white 600x600mm suspended ceiling grid (eliminates dark brown slab ceiling!)
      ctx.fillStyle = '#f7f8fb';
      ctx.fillRect(0, 0, size, size);
      const step = 128;
      ctx.strokeStyle = 'rgba(165, 174, 188, 0.42)';
      ctx.lineWidth = 4;
      for (let k = 0; k <= size; k += step) {
        ctx.beginPath();
        ctx.moveTo(0, k);
        ctx.lineTo(size, k);
        ctx.moveTo(k, 0);
        ctx.lineTo(k, size);
        ctx.stroke();
      }
    }

    return cv;
  }

  dispose(): void {
    for (const tex of this.cache.values()) tex.dispose();
    this.cache.clear();
  }
}
