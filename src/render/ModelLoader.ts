import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ToonMaterials } from '@/render/ToonMaterials';
import { batchStaticGroup } from '@/render/StaticBatcher';

/**
 * Loads Blender-exported .glb high-poly models and automatically adapts their PBR materials
 * into our unified anime cel-shaded ToonMaterials while preserving colors, transparency,
 * vertex colors, smooth normals, and emissive glow!
 */
export class ModelLoader {
  private readonly loader = new GLTFLoader();
  private readonly cache = new Map<string, THREE.Group>();
  private readonly materials: ToonMaterials;

  constructor(materials: ToonMaterials) {
    this.materials = materials;
  }

  async load(url: string): Promise<THREE.Group | null> {
    const cached = this.cache.get(url);
    if (cached) return cached.clone(true);

    try {
      const gltf = await this.loader.loadAsync(url);
      const root = gltf.scene;
      const isTrafficCar = url.includes('traffic_car');
      const isElevPortal = url.includes('elevator_portal');
      const isTeach3Bridge = url.includes('teach3_skybridge_hero');
      const isMembraneOrb = url.includes('membrane_orb');
      this.stylizeToAnimeToon(root, isTrafficCar, isElevPortal, isTeach3Bridge, isMembraneOrb);
      // Merge identical-material sub-meshes inside every Blender GLB template (~10x draw-call reduction!)
      batchStaticGroup(root);
      this.cache.set(url, root);
      return root.clone(true);
    } catch (err) {
      console.warn(`[ModelLoader] Could not load ${url}:`, err);
      return null;
    }
  }

  async loadBatch(entries: Record<string, string>): Promise<Map<string, THREE.Group>> {
    const out = new Map<string, THREE.Group>();
    await Promise.all(
      Object.entries(entries).map(async ([key, url]) => {
        const model = await this.load(url);
        if (model) out.set(key, model);
      }),
    );
    return out;
  }

  private stylizeToAnimeToon(
    root: THREE.Object3D,
    preserveCarPaint = false,
    preserveElevDoors = false,
    preserveTeach3Crown = false,
    preserveMembraneRig = false,
  ): void {
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.castShadow = true;
      obj.receiveShadow = true;
      if (preserveCarPaint && (obj.name.includes('Chassis') || obj.name.includes('Cabin'))) {
        obj.userData.noBatch = true;
      }
      if (preserveElevDoors && (obj.name.includes('DoorLeafL') || obj.name.includes('DoorLeafR'))) {
        obj.userData.noBatch = true;
      }
      if (preserveTeach3Crown && (obj.name.startsWith('Gable') || obj.name.startsWith('Balcony5F'))) {
        obj.userData.noBatch = true;
      }
      if (
        preserveMembraneRig &&
        (obj.name.includes('HandLeft') || obj.name.includes('HandRight') || obj.name.includes('OrbBody'))
      ) {
        obj.userData.noBatch = true;
      }

      const convertMat = (src: THREE.Material): THREE.Material => {
        if (src instanceof THREE.MeshStandardMaterial || src instanceof THREE.MeshPhysicalMaterial) {
          const isGlass =
            src.transparent ||
            src.opacity < 0.92 ||
            /glass|window|water|lens|skylight/i.test(src.name);
          const hasEmissive = src.emissive && src.emissive.getHex() !== 0 && src.emissiveIntensity > 0.05;
          const toon = this.materials.getToon(src.color ?? 0xffffff, {
            doubleSide: src.side === THREE.DoubleSide || isGlass,
            steps: 4,
            transparent: isGlass,
            opacity: isGlass ? Math.min(0.74, src.opacity < 0.99 ? src.opacity : 0.56) : 1.0,
            emissive: hasEmissive ? src.emissive.getHex() : isGlass ? 0x3b7198 : 0,
            emissiveIntensity: hasEmissive ? Math.min(0.85, src.emissiveIntensity) : isGlass ? 0.16 : 0,
          });
          if (src.map) {
            const clone = toon.clone();
            clone.map = src.map;
            return clone;
          }
          if (obj.geometry.attributes.color) {
            const clone = toon.clone();
            clone.vertexColors = true;
            return clone;
          }
          // Subtle tactile stone/brick micro-relief bump on architectural Blender walls (keeps 100% anime cel feel!)
          if (!preserveMembraneRig && !isGlass && !hasEmissive && obj.geometry.attributes.uv && src.roughness > 0.58) {
            const isBrick = /brick|terra|red/i.test(src.name);
            const bumpKey = isBrick ? 'terracottaBrick' : 'whiteStucco';
            const bumpTex = this.materials.textures.getBump(bumpKey, 2, 2);
            if (bumpTex) {
              const clone = toon.clone();
              clone.bumpMap = bumpTex;
              clone.bumpScale = isBrick ? 0.032 : 0.016;
              return clone;
            }
          }
          return toon;
        }
        return src;
      };

      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map(convertMat);
      } else if (obj.material) {
        obj.material = convertMat(obj.material);
      }
    });
  }

  /**
   * Builds an InstancedMesh group from a multi-material Blender .glb template,
   * preserving every sub-mesh color/material cleanly at massive instance counts!
   */
  static createInstancedFromGroup(
    template: THREE.Group,
    transforms: Array<{ pos: [number, number, number]; rotY?: number; scale?: number | [number, number, number] }>,
  ): THREE.Group {
    const out = new THREE.Group();
    if (transforms.length === 0) return out;

    template.updateMatrixWorld(true);
    const dummy = new THREE.Object3D();
    const localMat = new THREE.Matrix4();
    const finalMat = new THREE.Matrix4();

    template.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      const inst = new THREE.InstancedMesh(child.geometry, child.material, transforms.length);
      inst.castShadow = child.castShadow;
      inst.receiveShadow = child.receiveShadow;
      localMat.copy(child.matrixWorld);

      transforms.forEach((tr, i) => {
        dummy.position.set(tr.pos[0], tr.pos[1], tr.pos[2]);
        dummy.rotation.set(0, tr.rotY ?? 0, 0);
        if (Array.isArray(tr.scale)) {
          dummy.scale.set(tr.scale[0], tr.scale[1], tr.scale[2]);
        } else {
          const s = tr.scale ?? 1;
          dummy.scale.set(s, s, s);
        }
        dummy.updateMatrix();
        finalMat.multiplyMatrices(dummy.matrix, localMat);
        inst.setMatrixAt(i, finalMat);
      });
      inst.instanceMatrix.needsUpdate = true;
      out.add(inst);
    });

    return out;
  }
}
