import * as THREE from 'three';
import type { BuildingInstance, CampusMapData, Point2, TeleportLocation } from '@/types/world';
import type { HighPolyModelMap } from '@/world/AssetLoader';
import type { TerrainSystem } from '@/world/TerrainSystem';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';
import { ANIME_PALETTE, ToonMaterials } from '@/render/ToonMaterials';
import { ModelLoader } from '@/render/ModelLoader';
import { K_SCALE, polyBBox, polyContains } from '@/world/CoordinateSystem';

export interface BuiltNatureLandmarks {
  group: THREE.Group;
  yexiPavilionTeleport: TeleportLocation;
}

/**
 * Iconic USTC Nature Landmarks from Handover Section 7.2:
 *  - Yexi Lake Central Island Hexagonal Pavilion (也西湖湖心岛·一心亭)
 *  - Yexi Lake Metasequoia ring (也西湖水杉 10 株)
 *  - Teach 3 North Lawn Metasequoia grove (教三北草坡水杉林 9 株)
 *  - East Water Report Hall lakeside Metasequoia row (水上报告厅东侧与教二之间一排水杉 6 株)
 */
export function buildNatureLandmarks(
  buildings: BuildingInstance[],
  waterPolys: Array<{ id: string; name: string; polygon: Point2[] }>,
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
  campusMeta?: CampusMapData['meta'],
  v21Flags?: { hasPavilions?: boolean; hasWestCafe1958?: boolean },
): BuiltNatureLandmarks {
  const group = new THREE.Group();
  group.name = 'ustc-nature-landmarks';

  // 1. Yexi Lake Island Pavilion (skip duplicate when V21 一心亭 + 一鉴亭 pack is loaded!)
  const [ix, iz] = campusMeta?.yexi_island_center ?? [-316 * K_SCALE, -108 * K_SCALE];
  const iy = terrain.heightAt(ix, iz);
  const pavModel = models?.get('yexi_pavilion');
  if (!v21Flags?.hasPavilions) {
    if (pavModel) {
      // Deep octagonal granite plinth foundation anchoring pavilion cleanly on sloped island terrain (ZERO floating!)
      const skirt = new THREE.Mesh(
        new THREE.CylinderGeometry(4.65, 5.05, 2.2, 8),
        materials.getTexturedToon('granitePlaza', 2, 1, 0xd8d2c6),
      );
      skirt.position.set(ix, iy - 1.05, iz);
      skirt.receiveShadow = true;
      materials.addOutline(skirt, 26, materials.inkSoftColor);
      group.add(skirt);

      const pav = pavModel.clone(true);
      pav.position.set(ix, iy - 0.14, iz);
      group.add(pav);
      physics.addBoxCollider(ix, iy + 0.25, iz, 3.8, 0.28, 3.8);
    } else {
      buildHexPavilion(group, ix, iy, iz, materials, physics);
    }
  }

  // 1b. Yexi Lake SE Shore Wisteria Pergola (skipped when V21 West 1958 Cafe wisteria pergola is active!) + SW Stage
  const isClearShore = (x: number, z: number) =>
    !waterPolys.some((w) => polyContains(w.polygon, x, z)) &&
    !buildings.some((b) => polyContains(b.polygon, x, z));
  const pergolaModel = models?.get('yexi_pergola');
  if (pergolaModel && !v21Flags?.hasWestCafe1958) {
    const px = ix + 64;
    const pz = iz + 32;
    if (isClearShore(px, pz)) {
      const perg = pergolaModel.clone(true);
      perg.position.set(px, terrain.heightAt(px, pz) - 0.05, pz);
      perg.rotation.y = 0.35;
      group.add(perg);
    }
  }
  const stageModel = models?.get('yexi_stage_canopy');
  if (stageModel) {
    const sx = ix - 68;
    const sz = iz + 28;
    if (isClearShore(sx, sz)) {
      const stage = stageModel.clone(true);
      stage.position.set(sx, terrain.heightAt(sx, sz) - 0.05, sz);
      stage.rotation.y = -0.45;
      group.add(stage);
    }
  }

  // 2. Collect all Metasequoia (水杉) positions across the 3 iconic USTC groves
  const firs: Array<{ x: number; y: number; z: number; h: number }> = [];

  // 2a. Yexi Lake ring (10 tall waterfront Metasequoias neatly anchored on real OSM island perimeter)
  const ibb = campusMeta?.yexi_island_poly ? polyBBox(campusMeta.yexi_island_poly) : null;
  const rx = ibb ? Math.max(12, ibb.w * 0.44) : 16 * K_SCALE;
  const rz = ibb ? Math.max(10, ibb.d * 0.44) : 11 * K_SCALE;
  for (let i = 0; i < 10; i++) {
    const ang = (i * Math.PI * 2) / 10 + 0.25;
    const rad = 0.88 + 0.08 * Math.sin(i * 2.3);
    const fx = ix + Math.cos(ang) * rx * rad;
    const fz = iz + Math.sin(ang) * rz * rad;
    const fy = terrain.heightAt(fx, fz);
    firs.push({ x: fx, y: fy - 0.35, z: fz, h: 14.5 + (i % 3) * 1.5 });
  }

  // 2b. Teach 3 North Lawn Metasequoia grove (9 trees north of Teach 3A/3B)
  const t3a = buildings.find((b) => b.id === 'teach3a');
  if (t3a) {
    for (let i = 0; i < 9; i++) {
      const fx = t3a.center.x - 28 + (i % 3) * 18 + Math.sin(i * 1.9) * 5;
      const fz = t3a.bbox.minz - 16 - Math.floor(i / 3) * 12;
      const blocked = buildings.some((b) => polyContains(b.polygon, fx, fz));
      if (!blocked) {
        firs.push({ x: fx, y: terrain.heightAt(fx, fz), z: fz, h: 13.0 + (i % 3) * 1.3 });
      }
    }
  }

  // 2c. East Water Report Hall lakeside row between pond and Teach 2 (6 trees)
  const waterHall = buildings.find((b) => b.id === 'east_water_report_hall' || b.name.includes('水上报告厅'));
  const pond = waterPolys.find((w) => w.name.includes('水上报告厅') || w.name.includes('眼镜湖'));
  if (pond || waterHall) {
    const bb = pond ? polyBBox(pond.polygon) : waterHall!.bbox;
    for (let i = 0; i < 6; i++) {
      const fz = bb.minz + 4 + (i * Math.max(20, bb.d - 8)) / 5;
      const fx = bb.maxx + 4.4;
      const blocked = buildings.some((b) => polyContains(b.polygon, fx, fz));
      if (!blocked) {
        firs.push({ x: fx, y: terrain.heightAt(fx, fz), z: fz, h: 12.8 + (i % 3) * 1.2 });
      }
    }
  }

  // Render all Metasequoia trees using high-poly Blender flared-buttress conifer GLB (InstancedMesh!)
  if (firs.length > 0) {
    const metaModel = models?.get('tree_metasequoia');
    if (metaModel) {
      const transforms = firs.map((f, idx) => ({
        pos: [f.x, f.y - 0.15, f.z] as [number, number, number],
        rotY: idx * 1.17,
        scale: f.h / 13.5,
      }));
      group.add(ModelLoader.createInstancedFromGroup(metaModel, transforms));
      firs.forEach((f) => {
        const trunkH = f.h * 0.45;
        physics.addBoxCollider(f.x, f.y + trunkH * 0.5, f.z, 0.32, trunkH * 0.5, 0.32);
      });
    } else {
      const trunkInst = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.18, 0.34, 1, 7),
        materials.getToon(0x7c573c),
        firs.length,
      );
      const tier1 = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 8), materials.getToon(0x528f50), firs.length);
      const tier2 = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 8), materials.getToon(0x69ab58), firs.length);
      const tier3 = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 8), materials.getToon(0x88bf62), firs.length);
      const dummy = new THREE.Object3D();
      firs.forEach((f, idx) => {
        const trunkH = f.h * 0.48;
        dummy.position.set(f.x, f.y + trunkH * 0.5, f.z);
        dummy.scale.set(1, trunkH, 1);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(idx, dummy.matrix);
        const r = f.h * 0.17;
        dummy.position.set(f.x, f.y + f.h * 0.48, f.z);
        dummy.scale.set(r * 1.15, f.h * 0.36, r * 1.15);
        dummy.updateMatrix();
        tier1.setMatrixAt(idx, dummy.matrix);
        dummy.position.set(f.x, f.y + f.h * 0.69, f.z);
        dummy.scale.set(r * 0.88, f.h * 0.32, r * 0.88);
        dummy.updateMatrix();
        tier2.setMatrixAt(idx, dummy.matrix);
        dummy.position.set(f.x, f.y + f.h * 0.88, f.z);
        dummy.scale.set(r * 0.54, f.h * 0.28, r * 0.54);
        dummy.updateMatrix();
        tier3.setMatrixAt(idx, dummy.matrix);
        physics.addBoxCollider(f.x, f.y + trunkH * 0.5, f.z, 0.3, trunkH * 0.5, 0.3);
      });
      group.add(trunkInst, tier1, tier2, tier3);
    }
  }

  return {
    group,
    yexiPavilionTeleport: {
      id: 'yexi_island_pavilion',
      label: '西区也西湖湖心亭与水杉',
      campus: 'west',
      x: ix + 8.5,
      y: terrain.heightAt(ix + 8.5, iz) + 0.25,
      z: iz,
      yaw: Math.PI * 0.5,
      note: '六角湖心亭与环岛水杉，沿九曲桥可步行至西南岸',
    },
  };
}

function buildHexPavilion(
  root: THREE.Group,
  cx: number,
  gy: number,
  cz: number,
  materials: ToonMaterials,
  physics: PhysicsWorld,
): void {
  const pav = new THREE.Group();
  pav.name = 'yexi-island-pavilion';
  pav.position.set(cx, gy, cz);

  const R = 3.1;
  const H = 3.5;

  // Hexagonal stone platform with steps
  const base1 = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.8, R + 1.0, 0.38, 6), materials.getToon(0xe5ddd0));
  base1.position.y = 0.15;
  base1.receiveShadow = true;
  materials.addOutline(base1, 24);
  pav.add(base1);
  physics.addBoxCollider(cx, gy + 0.15, cz, R + 0.4, 0.2, R + 0.4);

  // 6 Vermilion red Chinese pillars + perimeter low wood benches (leaving 2 wide walkways open!)
  const pillarGeo = new THREE.CylinderGeometry(0.14, 0.16, H, 8);
  const redCol = 0xb8463e;
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const px = Math.cos(a) * R;
    const pz = Math.sin(a) * R;
    const p = new THREE.Mesh(pillarGeo, materials.getToon(redCol));
    p.position.set(px, 0.34 + H * 0.5, pz);
    p.castShadow = true;
    materials.addOutline(p, 26);
    pav.add(p);
    physics.addBoxCollider(cx + px, gy + 0.34 + H * 0.5, cz + pz, 0.18, H * 0.5, 0.18);

    // Bench along 4 of the 6 sides (leave east & west sides open to walk right in!)
    if (i !== 0 && i !== 3) {
      const a2 = ((i + 1) * Math.PI) / 3;
      const mx = (px + Math.cos(a2) * R) * 0.5;
      const mz = (pz + Math.sin(a2) * R) * 0.5;
      const bench = new THREE.Mesh(new THREE.BoxGeometry(R * 0.85, 0.46, 0.45), materials.getToon(ANIME_PALETTE.dormWood));
      bench.position.set(mx, 0.56, mz);
      bench.rotation.y = -Math.atan2(Math.sin(a2) - Math.sin(a), Math.cos(a2) - Math.cos(a));
      materials.addOutline(bench, 25);
      pav.add(bench);
    }
  }

  // Double-tier upturned hexagonal dark slate tile roof + golden finial
  const eaveLower = new THREE.Mesh(new THREE.ConeGeometry(R + 1.15, 1.35, 6), materials.getToon(0x4b5c6e));
  eaveLower.position.y = H + 0.82;
  eaveLower.rotation.y = Math.PI / 6;
  eaveLower.castShadow = true;
  materials.addOutline(eaveLower, 22);
  pav.add(eaveLower);

  const eaveUpper = new THREE.Mesh(new THREE.ConeGeometry(R * 0.62, 1.25, 6), materials.getToon(0x3f4e5e));
  eaveUpper.position.y = H + 1.85;
  eaveUpper.rotation.y = Math.PI / 6;
  materials.addOutline(eaveUpper, 22);
  pav.add(eaveUpper);

  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), materials.getToon(0xe8bd54));
  finial.position.y = H + 2.6;
  materials.addOutline(finial, 25);
  pav.add(finial);

  root.add(pav);
}
