import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { HIGH_POLY_MODEL_URLS } from '@/world/AssetLoader';

describe('Blender 5.3 High-Poly GLB & Source Blend Asset Pipeline', () => {
  const publicDir = path.resolve(process.cwd(), 'public');
  const blendRoot = path.resolve(process.cwd(), 'assets_blender', 'blend');
  const entries = Object.entries(HIGH_POLY_MODEL_URLS);

  it('registers all 76 high-poly Blender prop, entity, interior, landmark & V21 campus GLBs', () => {
    expect(entries.length).toBe(76);
  });

  it('verifies every GLB exists, has valid glTF 2.0 binary magic header, and non-trivial geometry', () => {
    for (const [key, url] of entries) {
      const rel = url.replace(/^\//, '');
      const fullPath = path.join(publicDir, rel);
      expect(fs.existsSync(fullPath), `Missing GLB for ${key}: ${fullPath}`).toBe(true);

      const buf = fs.readFileSync(fullPath);
      expect(buf.byteLength, `GLB too small for ${key}: ${buf.byteLength} bytes`).toBeGreaterThan(5000);
      // glTF 2.0 binary header: magic = 'glTF' (0x46546c67), version = 2
      expect(buf.subarray(0, 4).toString('ascii'), `Invalid GLB magic for ${key}`).toBe('glTF');
      expect(buf.readUInt32LE(4), `Unexpected glTF version for ${key}`).toBe(2);
    }
  });

  it('verifies every exported GLB has an editable .blend source archived in assets_blender/blend/', () => {
    for (const [key, url] of entries) {
      const sub = url.replace(/^\/models\//, '').replace(/\.glb$/, '.blend');
      const blendPath = path.join(blendRoot, sub);
      expect(fs.existsSync(blendPath), `Missing editable .blend source for ${key}: ${blendPath}`).toBe(true);
      expect(fs.statSync(blendPath).size, `Empty .blend source for ${key}`).toBeGreaterThan(20000);
    }
  });
});
