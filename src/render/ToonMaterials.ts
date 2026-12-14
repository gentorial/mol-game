import * as THREE from 'three';
import { AnimeTextures, BUMP_SCALE_BY_KEY, type AnimeTextureKey } from '@/render/AnimeTextures';
import { createAnimeWaterMaterial } from '@/render/AnimeWaterMaterial';

/**
 * Makoto Shinkai / Genshin-Inspired Anime Cel-Shading Material Factory.
 * Combines anti-aliased soft-edge anime cel ramps, paired micro-relief bump maps,
 * and delicate warm-slate architectural ink outlines — keeping 100% stylized anime
 * charm while delivering crisp up-close material tactility!
 */
export class ToonMaterials {
  private readonly gradient3: THREE.DataTexture;
  private readonly gradient4: THREE.DataTexture;
  private readonly toonCache = new Map<string, THREE.MeshToonMaterial>();
  private readonly lineCache = new Map<number, THREE.LineBasicMaterial>();
  readonly textures = new AnimeTextures();
  readonly waterMat = createAnimeWaterMaterial();

  readonly inkColor = 0x2c3547;
  readonly inkSoftColor = 0x465268;

  constructor() {
    // Anti-aliased 64-texel Shinkai/Genshin cel ramps: crisp stylized shadow bands with
    // smooth 2px light terminators (eliminates jagged banding on domes, hills & columns!)
    this.gradient3 = this.makeSoftCelRamp([
      [0.0, 140],
      [0.36, 148],
      [0.43, 206],
      [0.72, 214],
      [0.79, 252],
      [1.0, 255],
    ]);
    this.gradient4 = this.makeSoftCelRamp([
      [0.0, 126],
      [0.24, 134],
      [0.31, 174],
      [0.54, 184],
      [0.61, 224],
      [0.82, 232],
      [0.88, 254],
      [1.0, 255],
    ]);
  }

  private makeSoftCelRamp(stops: Array<[number, number]>): THREE.DataTexture {
    const N = 64;
    const data = new Uint8Array(N * 4);
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1);
      let v = stops[stops.length - 1][1];
      for (let s = 0; s < stops.length - 1; s++) {
        const [t0, v0] = stops[s];
        const [t1, v1] = stops[s + 1];
        if (t >= t0 && t <= t1) {
          const u = (t - t0) / Math.max(1e-5, t1 - t0);
          const su = u * u * (3 - 2 * u);
          v = Math.round(v0 + (v1 - v0) * su);
          break;
        }
      }
      data[i * 4] = v;
      data[i * 4 + 1] = v;
      data[i * 4 + 2] = v;
      data[i * 4 + 3] = 255;
    }
    const tex = new THREE.DataTexture(data, N, 1, THREE.RGBAFormat);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return tex;
  }

  getToon(
    color: THREE.ColorRepresentation,
    opts?: {
      doubleSide?: boolean;
      steps?: 3 | 4;
      polygonOffset?: boolean;
      transparent?: boolean;
      opacity?: number;
      emissive?: number;
      emissiveIntensity?: number;
    },
  ): THREE.MeshToonMaterial {
    const colHex = new THREE.Color(color).getHex();
    const key = [
      colHex,
      opts?.doubleSide ? 1 : 0,
      opts?.steps ?? 3,
      opts?.polygonOffset ? 1 : 0,
      opts?.transparent ? 1 : 0,
      opts?.opacity ?? 1,
      opts?.emissive ?? 0,
      opts?.emissiveIntensity ?? 0,
    ].join(':');

    const cached = this.toonCache.get(key);
    if (cached) return cached;

    const mat = new THREE.MeshToonMaterial({
      color: colHex,
      gradientMap: opts?.steps === 4 ? this.gradient4 : this.gradient3,
      side: opts?.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      transparent: opts?.transparent ?? false,
      opacity: opts?.opacity ?? 1,
      polygonOffset: opts?.polygonOffset ?? true,
      polygonOffsetFactor: opts?.polygonOffset === false ? 0 : 1,
      polygonOffsetUnits: opts?.polygonOffset === false ? 0 : 1,
      emissive: opts?.emissive ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
      emissiveIntensity: opts?.emissiveIntensity ?? 0,
    });
    this.toonCache.set(key, mat);
    return mat;
  }

  getTexturedToon(
    texKey: AnimeTextureKey,
    repeatX = 1,
    repeatY = 1,
    tint: THREE.ColorRepresentation = 0xffffff,
    opts?: { doubleSide?: boolean; transparent?: boolean; opacity?: number },
  ): THREE.MeshToonMaterial {
    const tintHex = new THREE.Color(tint).getHex();
    const key = `tex:${texKey}:${repeatX.toFixed(1)}:${repeatY.toFixed(1)}:${tintHex}:${opts?.doubleSide ? 1 : 0}:${opts?.opacity ?? 1}`;
    const cached = this.toonCache.get(key);
    if (cached) return cached;

    const map = this.textures.get(texKey, repeatX, repeatY);
    const bumpMap = this.textures.getBump(texKey, repeatX, repeatY);
    const bumpScale = BUMP_SCALE_BY_KEY[texKey] ?? 0;
    const mat = new THREE.MeshToonMaterial({
      color: tintHex,
      map,
      bumpMap: bumpMap ?? undefined,
      bumpScale,
      gradientMap: this.gradient4,
      side: opts?.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      transparent: opts?.transparent ?? false,
      opacity: opts?.opacity ?? 1,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    if (texKey === 'interiorWainscotWall') {
      mat.userData.floorRelativeV = true;
    }
    this.toonCache.set(key, mat);
    return mat;
  }

  getGlass(): THREE.MeshToonMaterial {
    return this.getToon(0x9ad7f4, {
      doubleSide: true,
      transparent: true,
      opacity: 0.42,
      polygonOffset: false,
      emissive: 0x3a6f96,
      emissiveIntensity: 0.16,
    });
  }

  getLine(color: number = this.inkColor): THREE.LineBasicMaterial {
    let mat = this.lineCache.get(color);
    if (!mat) {
      mat = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: 0.34, // Delicate architectural anime ink lines (no harsh black wireframe clutter!)
        depthTest: true,
        depthWrite: false,
      });
      this.lineCache.set(color, mat);
    }
    return mat;
  }

  /**
   * Attaches clean anime ink edges to a mesh using EdgesGeometry.
   * Because Toon meshes have slight polygonOffset, depth-tested ink lines render crisp
   * and are properly occluded by closer walls/buildings (fixing the legacy occlusion bug).
   */
  addOutline(
    mesh: THREE.Mesh,
    thresholdAngle = 24,
    lineColor: number = this.inkColor,
  ): THREE.LineSegments {
    const edges = new THREE.EdgesGeometry(mesh.geometry, thresholdAngle);
    const line = new THREE.LineSegments(edges, this.getLine(lineColor));
    line.renderOrder = 2;
    mesh.add(line);
    return line;
  }

  dispose(): void {
    this.gradient3.dispose();
    this.gradient4.dispose();
    this.textures.dispose();
    this.waterMat.dispose();
    for (const m of this.toonCache.values()) m.dispose();
    for (const l of this.lineCache.values()) l.dispose();
    this.toonCache.clear();
    this.lineCache.clear();
  }
}

export const ANIME_PALETTE = {
  grass: 0x9cd36e,
  grassLight: 0xb1e07e,
  roadAsphalt: 0x6f7582,
  sidewalk: 0xddd6c7,
  water: 0x6ebae0,
  trackRed: 0xd67c6b,
  courtGreen: 0x6ca879,
  plazaStone: 0xe6dfd0,

  teachBrick: 0xe7b8a8,
  teachCream: 0xf4ebd9,
  dormWarm: 0xf1d49c,
  labBlue: 0xd6e0ee,
  librarySand: 0xe9dbc4,
  sportMint: 0xcfe2ee,
  canteenPeach: 0xf0cfa2,
  restrictedGrey: 0xc9ced6,

  roofTerracotta: 0xa66a58,
  roofSlate: 0x667488,
  roofTrim: 0xf7f2e8,

  interiorWall: 0xf5efe2,
  interiorCorridor: 0xd2dce6,
  interiorFloor: 0xe0d6c4,
  classroomDesk: 0xe5c18a,
  classroomSeat: 0xe79b5c,
  blackboard: 0x2d5447,
  dormWood: 0xc99c6b,
  dormBedSheet: 0x9ec8e8,
  treeLeaf1: 0x69b057,
  treeLeaf2: 0x82c462,
  treeTrunk: 0x7a5b44,
  bushBrown: 0x8a5b4c,
} as const;
