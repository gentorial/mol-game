import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { V21ManifestData } from '@/types/world';
import { HIGH_POLY_MODEL_URLS } from '@/world/AssetLoader';

// Draco keeps the bounds and index counts in the GLB's JSON chunk.
const manifest: V21ManifestData = JSON.parse(fs.readFileSync('public/data/v21_manifest.json', 'utf8'));

function modelParts(pack: string, id: string) {
  const name = manifest.packs[pack].nodes.find((n) => n.molId === id || n.nodeName === id)!.nodeName;
  const buf = fs.readFileSync('public' + HIGH_POLY_MODEL_URLS[pack]);
  const gltf: {
    nodes: { name: string; mesh: number }[];
    meshes: { primitives: { material: number; indices: number; attributes: { POSITION: number } }[] }[];
    materials: { pbrMetallicRoughness: { baseColorFactor: number[]; metallicFactor: number } }[];
    accessors: { count: number; min: number[]; max: number[] }[];
  } = JSON.parse(buf.toString('utf8', 20, 20 + buf.readUInt32LE(12)));
  const node = gltf.nodes.find((n) => n.name === name)!;
  return gltf.meshes[node.mesh].primitives.map((p) => {
    const { min, max } = gltf.accessors[p.attributes.POSITION];
    const { baseColorFactor: color, metallicFactor: metal } = gltf.materials[p.material].pbrMetallicRoughness;
    return { min, max, color, metal, triangles: gltf.accessors[p.indices].count / 3 };
  });
}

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

  it.each([
    ['v21_west_library_plaza', 'west_library'],
    ['v21_east_buildings', 'east_library'],
  ])('keeps the gold lettering and bronze backing above the entrance of %s', (pack, id) => {
    const sign = modelParts(pack, id).filter(({ min, max, metal }) =>
      metal > 0.5 && min[1] > 15 && min[2] > 0 && max[0] - min[0] > 8 && max[2] - min[2] < 1.2);
    // The bare mounting frame is also bronze, but has far fewer faces than the three glyphs.
    expect(sign.find(({ color: [r, g, b] }) => r > 0.8 && g > 0.35 && b < 0.1)?.triangles).toBeGreaterThan(1300);
    expect(sign.find(({ color: [r] }) => r < 0.1)?.triangles).toBeGreaterThan(1000);
  });

  it('exports the full west library forecourt and solid glass canopy', () => {
    const parts = modelParts('v21_west_library_plaza', 'west_library');
    expect(parts.some(({ min, max }) =>
      max[1] < 0.8 && min[2] > 0 && max[0] - min[0] > 29 && max[2] - min[2] > 22)).toBe(true);
    const canopy = parts.find(({ min, max, color }) =>
      color[3] < 1 && min[1] > 5 && max[1] < 11 && min[2] > 20 && max[0] - min[0] > 8);
    // Eight joined panels, two faces each, plus the 18 edges around the strip.
    expect(canopy?.triangles).toBeGreaterThanOrEqual(2 * (8 * 2 + 18));
  });

  it('keeps the wood railing connected to the Yexi bridge deck in the exported model', () => {
    const parts = modelParts('v21_pavilions_lakes', 'yexi_bridge_v21');
    // Only the planks and wood railings share a material spanning deck to handrail.
    const wood = parts.find(({ min, max }) => min[1] < 0.2 && max[1] > 1.18);
    // 40 hexagonal posts (20 triangles each) and 38 rectangular rails (12 each), plus planks.
    expect(wood?.triangles).toBeGreaterThan(40 * 20 + 38 * 12);
  });
});
