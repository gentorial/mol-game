import fs from 'node:fs';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { PlayerController } from '@/gameplay/PlayerController';
import { PhysicsWorld } from '@/physics/PhysicsWorld';
import { ToonMaterials } from '@/render/ToonMaterials';
import type { CampusMapData, OsmRoadsData, WestGradeData } from '@/types/world';
import { buildYexiZigZagBridge } from '@/world/landmarks/SignatureLandmarksBuilder';
import { normalizeRawFeatures, TerrainSystem } from '@/world/TerrainSystem';

const campus: CampusMapData = JSON.parse(fs.readFileSync('public/data/campus_map.json', 'utf8'));
const roads: OsmRoadsData = JSON.parse(fs.readFileSync('public/data/osm_roads.json', 'utf8'));
const grade: WestGradeData = JSON.parse(fs.readFileSync('public/data/west_grade.json', 'utf8'));
const points = (id: string) => roads.roads.find((r) => r.id === id)!.points;
const spans = points('osm_road_260582455');
const steps = points('osm_road_260582454');
const islandPath = points('osm_road_838901253');
const shorePath = points('osm_road_260559216');

it.each(['V21', 'fallback'])('walks 九曲桥 both ways above the water with the %s bridge', async (mode) => {
  const materials = new ToonMaterials();
  materials.getTexturedToon = () => materials.getToon(0xffffff); // Skip browser canvas textures.
  const physics = new PhysicsWorld();
  await physics.init(new THREE.Scene());
  let player: PlayerController | undefined;
  try {
    const terrain = new TerrainSystem();
    const plazas = normalizeRawFeatures(campus.plaza).map((p) => p.polygon);
    terrain.build([], normalizeRawFeatures(campus.water), [], plazas, normalizeRawFeatures(campus.fields),
      grade, materials, physics, campus.meta, roads);
    const model = mode === 'V21' ? new THREE.Group() : undefined;
    const bridge = buildYexiZigZagBridge(terrain, materials, physics, roads, model);
    const deckY = terrain.heightAt(...spans[0]);
    const waterY = terrain.waterLevels.get('water_yexi')!;
    bridge.updateMatrixWorld(true);
    if (model) {
      // The V21 planks are 0.193 m above the node origin.
      const island = spans[0];
      const shore = spans.at(-1)!;
      expect(model.parent).toBe(bridge);
      expect(model.position.x).toBeCloseTo((island[0] + shore[0]) / 2);
      expect(model.position.z).toBeCloseTo((island[1] + shore[1]) / 2);
      expect(model.position.y + 0.193).toBeCloseTo(deckY);
    } else {
      for (let i = 1; i < spans.length; i++) {
        const [x, z] = spans[i - 1];
        const [u, v] = spans[i];
        const above = new THREE.Vector3((x + u) / 2, 5, (z + v) / 2);
        const ray = new THREE.Raycaster(above, new THREE.Vector3(0, -1, 0));
        const hit = ray.intersectObject(bridge).find((h) => h.object instanceof THREE.Mesh);
        expect(hit?.point.y).toBeCloseTo(deckY);
      }
    }

    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', new EventTarget());
    player = new PlayerController(new THREE.PerspectiveCamera(), physics, materials, {} as HTMLElement);
    player.controlsEnabled = true;
    player.setVirtualMove(0, 1);
    // Start on the lakeside path and turn around on the island, beyond both bridge ends.
    const junction = shorePath.findIndex(([x, z]) => x === steps[1][0] && z === steps[1][1]);
    expect(junction).toBeGreaterThan(0);
    const route = [shorePath[junction - 1], steps[1], ...spans.slice().reverse(), islandPath.at(-2)!];
    const [sx, sz] = route[0];
    player.teleport(sx, terrain.heightAt(sx, sz) + 0.1, sz);
    const dt = 1 / 60;
    physics.step(dt);
    let elapsed = 0;
    for (const target of [...route.slice(1), ...route.slice(0, -1).reverse()]) {
      for (let frame = 0; frame < 180; frame++) {
        const cur = physics.getPlayerCenter();
        const dx = target[0] - cur.x;
        const dz = target[1] - cur.z;
        if (Math.hypot(dx, dz) < 0.15) break;
        player.yaw = Math.atan2(-dx, -dz);
        elapsed += dt;
        player.update(dt, elapsed);
        physics.step(dt);
        expect(physics.getPlayerFootY()).toBeGreaterThan(waterY);
      }
      const cur = physics.getPlayerCenter();
      expect(Math.hypot(target[0] - cur.x, target[1] - cur.z), `Blocked before ${target}`).toBeLessThan(0.15);
      if (spans.includes(target)) expect(Math.abs(physics.getPlayerFootY() - deckY)).toBeLessThan(0.08);
    }
  } finally {
    player?.dispose();
    vi.unstubAllGlobals();
    physics.dispose();
    materials.dispose();
  }
});
