import * as THREE from 'three';
import { AnimeTextures, type AnimeTextureKey } from '@/render/AnimeTextures';

/**
 * Anime Cel-Shading Material Factory, Seamless Anime Textures & Crisp Ink Outline Helper.
 * Matches the smooth pastel color-blocks + textured surfaces + ink outlines art direction from 《膜游戏想法》.
 */
export class ToonMaterials {
  private readonly gradient3: THREE.DataTexture;
  private readonly gradient4: THREE.DataTexture;
  private readonly toonCache = new Map<string, THREE.MeshToonMaterial>();
  private readonly lineCache = new Map<number, THREE.LineBasicMaterial>();
  readonly textures = new AnimeTextures();

  readonly inkColor = 0x242933;
  readonly inkSoftColor = 0x3b4454;

  constructor() {
    this.gradient3 = this.makeGradient([128, 205, 255]);
    this.gradient4 = this.makeGradient([105, 165, 220, 255]);
  }

  private makeGradient(steps: number[]): THREE.DataTexture {
    const data = new Uint8Array(steps.length * 4);
    for (let i = 0; i < steps.length; i++) {
      const v = steps[i];
      data[i * 4] = v;
      data[i * 4 + 1] = v;
      data[i * 4 + 2] = v;
      data[i * 4 + 3] = 255;
    }
    const tex = new THREE.DataTexture(data, steps.length, 1, THREE.RGBAFormat);
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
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
    const mat = new THREE.MeshToonMaterial({
      color: tintHex,
      map,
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
    return this.getToon(0xa9dcf2, {
      doubleSide: true,
      transparent: true,
      opacity: 0.34,
      polygonOffset: false,
    });
  }

  getLine(color: number = this.inkColor): THREE.LineBasicMaterial {
    let mat = this.lineCache.get(color);
    if (!mat) {
      mat = new THREE.LineBasicMaterial({
        color,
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
