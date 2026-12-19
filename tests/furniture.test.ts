import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { expect, it, vi } from 'vitest';
import { PhysicsWorld } from '@/physics/PhysicsWorld';
import { ToonMaterials } from '@/render/ToonMaterials';
import { HIGH_POLY_MODEL_URLS } from '@/world/AssetLoader';
import { BlueprintBuilder } from '@/world/BlueprintBuilder';

async function roomWith(prop: string) {
  const bytes = fs.readFileSync('public' + HIGH_POLY_MODEL_URLS[prop]);
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  const physics = new PhysicsWorld();
  vi.spyOn(physics, 'addBoxCollider').mockReturnValue(null);
  const room = new BlueprintBuilder('test', new ToonMaterials(), physics, new Map([[prop, scene]]));

  // The batched meshes reuse each GLB part's geometry, but lose its name.
  function bounds(part: string) {
    const source = scene.getObjectByName(part) as THREE.Mesh;
    const mesh = room.group.getObjectByProperty('geometry', source.geometry) as THREE.InstancedMesh;
    mesh.geometry.computeBoundingBox();
    return Array.from({ length: mesh.count }, (_, i) => {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(i, matrix);
      return mesh.geometry.boundingBox!.clone().applyMatrix4(matrix);
    });
  }
  return { room, bounds, scene };
}

it('rests both four-book stacks on the player’s desk, clear of the hutch', async () => {
  const { room, bounds } = await roomWith('dorm_loft_unit');
  room.addDormRoomFurniture(0, 3.4, 0, 4.7, 31, true);
  room.finalize();
  const [desk] = bounds('StudyDesk');
  const [hutch] = bounds('BookHutch');
  const books = room.group.children
    .filter((o) => o instanceof THREE.Mesh)
    .map((o) => new THREE.Box3().setFromObject(o))
    .filter((box) => box.max.y - box.min.y < 0.1)
    .sort((a, b) => a.min.z - b.min.z || a.min.y - b.min.y);
  expect(books).toHaveLength(8);
  expect(books[3].max.z).toBeLessThan(books[4].min.z);
  const footprint = ({ min, max }: THREE.Box3) =>
    new THREE.Box2(new THREE.Vector2(min.x, min.z), new THREE.Vector2(max.x, max.z));
  for (const stack of [books.slice(0, 4), books.slice(4)]) {
    let below = desk;
    for (const book of stack) {
      expect(book.min.y).toBeCloseTo(below.max.y, 4);
      expect(footprint(below).containsBox(footprint(book))).toBe(true);
      expect(book.intersectsBox(hutch)).toBe(false);
      below = book;
    }
  }
});

it('grounds desks and chairs beside a doorway where the lecture hall tier is omitted', async () => {
  const { room, bounds, scene } = await roomWith('classroom_desk_chair');
  const floorY = 12;
  room.addClassroomFurniture([
    [0, 0], [14, 0], [14, 4.5], [8.7, 4.5], [8.7, 5.5], [14, 5.5], [14, 10], [0, 10],
  ], floorY, undefined, 3.8, [8.7, 5]);
  room.finalize();
  for (const prefix of ['LegF_', 'CLegF_']) {
    const legs = bounds(scene.children.find((o) => o.name.startsWith(prefix))!.name);
    expect(legs.some((leg) => leg.min.y > floorY + 0.05)).toBe(true);
    const besideDoor = legs.filter((leg) => leg.min.x > 8);
    expect(besideDoor).toHaveLength(2);
    for (const leg of besideDoor) expect(leg.min.y).toBeCloseTo(floorY, 4);
  }
});
