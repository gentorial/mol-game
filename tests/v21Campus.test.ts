import manifestJson from '../public/data/v21_manifest.json?raw';
import fs from 'node:fs';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import type { BuildingInstance, CampusMapData, V21ManifestData } from '@/types/world';
import { polyBBox, transformPolygon } from '@/world/CoordinateSystem';
import type { TerrainSystem } from '@/world/TerrainSystem';
import { PhysicsWorld } from '@/physics/PhysicsWorld';
import { PlayerController } from '@/gameplay/PlayerController';
import { ToonMaterials } from '@/render/ToonMaterials';
import { buildV21CampusAssets } from '@/world/landmarks/V21CampusBuilder';

const manifest: V21ManifestData = JSON.parse(manifestJson);

function assemble(...ids: string[]) {
  const models = new Map<string, THREE.Group>();
  for (const id of ids) {
    const pack = new THREE.Group();
    pack.name = id;
    for (const entry of manifest.packs[id].nodes) {
      const node = new THREE.Group();
      node.name = entry.nodeName;
      pack.add(node);
    }
    models.set(id, pack);
  }
  const targets = new Map(['teach2', 'teach3', 'teach5'].map((key) => [key, {
    key, interiorGroup: new THREE.Group(),
    bbox: { minx: 0, maxx: 10, minz: 0, maxz: 10, cx: 5, cz: 5, w: 10, d: 10 },
  }]));
  const terrain = { heightAt: (x: number) => x < 0 ? 0.55 : x / 100 } as unknown as TerrainSystem;
  const box = vi.fn<PhysicsWorld['addBoxCollider']>(() => null);
  const campus = buildV21CampusAssets([], terrain, { addBoxCollider: box } as unknown as PhysicsWorld,
    models, manifest, targets, {} as ToonMaterials);
  return { ...campus, targets, boxes: box.mock.calls };
}

it('places the four V19 steps at the south entrance and keeps fallbacks for missing library assets', () => {
  const { boxes, group, replacedIds } = assemble('v21_west_library_plaza');
  expect(replacedIds.has('west_library')).toBe(true);
  expect(replacedIds.has('east_library')).toBe(false);
  expect(assemble('v21_east_buildings').replacedIds.has('west_library')).toBe(false);
  expect(group.getObjectByName('v21_west_library_plaza')!.position.y).toBeCloseTo(0.408);
  const steps = boxes.filter(([, , , hx]) => Math.abs(hx - 3.49) < 0.001);
  expect(steps).toHaveLength(4);
  steps.forEach(([x, y, z, , hy], i) => {
    expect(x).toBeCloseTo(-494.641 + i * 0.007, 2);
    expect(z).toBeCloseTo(-214.456 - i * 0.35, 2);
    expect(y + hy).toBeCloseTo(0.72 + i * 0.15);
  });
  const plinths = boxes.filter(([, , , hx, , hz]) => hx === 1.085 / 2 && hz === 1.27 / 2);
  expect(plinths).toHaveLength(2);
  expect(plinths[0][0]).toBeLessThan(steps[0][0] - steps[0][3]);
  expect(plinths[1][0]).toBeGreaterThan(steps[0][0] + steps[0][3]);
});

it('climbs both east library stairways and keeps the passage beneath the landing open', async () => {
  const map: CampusMapData = JSON.parse(fs.readFileSync('public/data/campus_map.json', 'utf8'));
  const raw = map.buildings.find((b) => b.id === 'east_library')!;
  const bbox = polyBBox(transformPolygon(raw.polygon!));
  const library = { id: raw.id, mapId: raw.id, bbox } as BuildingInstance;
  const pack = new THREE.Group();
  const node = new THREE.Group();
  node.name = manifest.packs.v21_east_buildings.nodes.find((n) => n.molId === raw.id)!.nodeName;
  pack.add(node);
  const terrain = { heightAt: () => 0 } as unknown as TerrainSystem;
  const physics = new PhysicsWorld();
  const materials = new ToonMaterials();
  await physics.init(new THREE.Scene());
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', new EventTarget());
  const player = new PlayerController(new THREE.PerspectiveCamera(), physics, materials, {} as HTMLElement);
  try {
    physics.addBoxCollider(630, -0.5, 20, 20, 0.5, 20);
    buildV21CampusAssets([library], terrain, physics, new Map([['v21_east_buildings', pack]]),
      manifest, new Map(), materials);
    player.controlsEnabled = true;
    player.setVirtualMove(0, 1);
    let elapsed = 0;
    const start = (x: number) => {
      player.teleport(x, 0.1, 26);
      physics.step(1 / 60);
    };
    const walk = (x: number, z: number) => {
      for (let i = 0; i < 180; i++) {
        const p = physics.getPlayerCenter();
        if (Math.hypot(x - p.x, z - p.z) < 0.12) return physics.getPlayerFootY();
        player.yaw = Math.atan2(p.x - x, p.z - z);
        elapsed += 1 / 60;
        player.update(1 / 60, elapsed);
        physics.step(1 / 60);
      }
      throw new Error(`Blocked on the way to (${x}, ${z})`);
    };
    for (const side of [-1, 1]) {
      start(630.2 + side * 4.4);
      expect(walk(629.85 + side * 4.4, 16.45 - side * 0.25)).toBeCloseTo(3.24, 1);
      expect(walk(629.85 - side * 4.4, 16.45 + side * 0.25)).toBeCloseTo(3.24, 1);
      expect(walk(630.2 - side * 4.4, 26)).toBeCloseTo(0.03, 1);
    }
    start(630.3);
    expect(walk(629.9, 16.5)).toBeCloseTo(0.03, 1);
  } finally {
    player.dispose();
    vi.unstubAllGlobals();
    physics.dispose();
    materials.dispose();
  }
});

it('deduplicates custom gates and the hilltop pavilion without deleting the neighbouring CMAB building', () => {
  const { group, boxes, replacedIds } = assemble('v21_west_buildings', 'v21_mid_buildings', 'v21_east_buildings');
  for (const name of ['v21_east_buildings_055', 'v21_west_buildings_070', 'v21_mid_buildings_013']) {
    expect(group.getObjectByName(name)).toBeUndefined();
  }
  expect(group.getObjectByName('v21_east_buildings_137')).toBeDefined();
  expect(replacedIds.has('east_osm_1135310350_257')).toBe(true);
  expect(boxes.some(([x, , z, hx, , hz]) => Math.abs(x - 595.59) < hx && Math.abs(z + 410.3) < hz)).toBe(false);
});

it('keeps the observatory and its collider on the physics building roof on sloping terrain', () => {
  const { group, boxes } = assemble('v21_east_buildings');
  const parent = group.getObjectByName('v21_east_buildings_050')!;
  const dome = group.getObjectByName('v21_east_buildings_060')!;
  expect(dome.position.y - parent.position.y).toBeCloseTo(74.22);
  const hits = boxes.filter(([x, , z]) => x === dome.position.x && z === dome.position.z);
  expect(hits).toHaveLength(1);
  expect(hits[0][1] - hits[0][4]).toBeCloseTo(dome.position.y);
});

it('keeps the medical centre courtyard clear above the podium', () => {
  const { boxes } = assemble('v21_west_buildings');
  const hits = boxes.filter(([x, , z, hx, , hz]) => Math.abs(x + 946.51) < hx && Math.abs(z + 412.29) < hz);
  expect(hits).toHaveLength(1);
  expect(hits[0][1] + hits[0][4]).toBeCloseTo(0.55 - 0.22 + 10.323);
});

it('keeps the working Teach 3 and 5 facades while Teach 2 still switches', () => {
  const { targets, updateShells } = assemble('v21_shell_teach2', 'v21_shell_teach3', 'v21_shell_teach5');
  updateShells(50, 50, true);
  expect(targets.get('teach2')!.interiorGroup.visible).toBe(false);
  expect(targets.get('teach3')!.interiorGroup.visible).toBe(true);
  expect(targets.get('teach5')!.interiorGroup.visible).toBe(true);
  updateShells(5, 5);
  expect(targets.get('teach2')!.interiorGroup.visible).toBe(true);
});
