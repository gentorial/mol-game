import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Static Geometry & Ink-Outline Batcher for Anime 3D Campus Worlds.
 * Collapses hundreds of static buildings, facade trims, landmarks, gates, and
 * `addOutline` LineSegments into minimal draw calls (~5x draw-call reduction!)
 * while preserving exact materials, shadows, and cel-shaded ink contours.
 */
export function batchStaticGroup(group: THREE.Object3D): {
  mergedMeshes: number;
  mergedLines: number;
  resultDrawCalls: number;
} {
  group.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(group.matrixWorld).invert();

  const meshBuckets = new Map<
    string,
    {
      material: THREE.Material;
      castShadow: boolean;
      receiveShadow: boolean;
      hasUv: boolean;
      hasColor: boolean;
      items: THREE.Mesh[];
    }
  >();

  const lineBuckets = new Map<
    string,
    {
      material: THREE.Material;
      renderOrder: number;
      hasColor: boolean;
      items: THREE.LineSegments[];
    }
  >();

  const skipSubtree = (obj: THREE.Object3D): boolean =>
    Boolean(obj.userData?.noBatch) || Boolean(obj.userData?.distanceCullCenter);

  const walk = (node: THREE.Object3D) => {
    if (skipSubtree(node)) return;

    // Snapshot children so we never mutate during traversal
    const children = [...node.children];
    for (const ch of children) {
      walk(ch);
    }

    if (node instanceof THREE.Mesh && !(node instanceof THREE.InstancedMesh)) {
      if (Array.isArray(node.material)) return;
      const mat = node.material;
      // Leave custom canvas signs / sprites / invisible colliders untouched
      if (mat instanceof THREE.MeshBasicMaterial && mat.map) return;
      if (!node.geometry?.attributes?.position) return;

      const hasUv = Boolean(node.geometry.attributes.uv);
      const hasColor = Boolean(node.geometry.attributes.color);
      const key = `${mat.uuid}|${node.castShadow ? 1 : 0}|${node.receiveShadow ? 1 : 0}|${hasUv ? 1 : 0}|${hasColor ? 1 : 0}`;
      let b = meshBuckets.get(key);
      if (!b) {
        b = {
          material: mat,
          castShadow: node.castShadow,
          receiveShadow: node.receiveShadow,
          hasUv,
          hasColor,
          items: [],
        };
        meshBuckets.set(key, b);
      }
      b.items.push(node);
    } else if (node instanceof THREE.LineSegments) {
      if (Array.isArray(node.material)) return;
      if (!node.geometry?.attributes?.position) return;
      const hasColor = Boolean(node.geometry.attributes.color);
      const key = `${node.material.uuid}|${node.renderOrder}|${hasColor ? 1 : 0}`;
      let b = lineBuckets.get(key);
      if (!b) {
        b = {
          material: node.material,
          renderOrder: node.renderOrder,
          hasColor,
          items: [],
        };
        lineBuckets.set(key, b);
      }
      b.items.push(node);
    }
  };

  walk(group);

  let mergedMeshes = 0;
  let mergedLines = 0;
  let resultDrawCalls = 0;
  const relMat = new THREE.Matrix4();

  // 1. Merge static meshes by material + shadow/attribute signature
  for (const bucket of meshBuckets.values()) {
    if (bucket.items.length < 2) continue;

    const geos: THREE.BufferGeometry[] = [];
    const consumed: THREE.Mesh[] = [];

    for (const m of bucket.items) {
      let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      if (!g.attributes.normal) g.computeVertexNormals();

      // Strip exotic attributes so mergeGeometries never fails on schema mismatch
      for (const attr of Object.keys(g.attributes)) {
        if (
          attr !== 'position' &&
          attr !== 'normal' &&
          !(bucket.hasUv && attr === 'uv') &&
          !(bucket.hasColor && attr === 'color')
        ) {
          g.deleteAttribute(attr);
        }
      }

      relMat.multiplyMatrices(invRoot, m.matrixWorld);
      g.applyMatrix4(relMat);
      geos.push(g);
      consumed.push(m);
    }

    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;

    const out = new THREE.Mesh(merged, bucket.material);
    out.castShadow = bucket.castShadow;
    out.receiveShadow = bucket.receiveShadow;
    out.userData.noBatch = true;
    group.add(out);
    resultDrawCalls++;
    mergedMeshes += consumed.length;

    for (const m of consumed) {
      // Reparent any surviving non-batched children (like canvas signs) before detaching m
      for (const child of [...m.children]) {
        if (child.parent === m) {
          group.attach(child);
        }
      }
      m.parent?.remove(m);
      m.geometry.dispose();
    }
  }

  // 2. Merge static outline LineSegments by line material
  for (const bucket of lineBuckets.values()) {
    if (bucket.items.length < 2) continue;

    let totalVerts = 0;
    for (const l of bucket.items) {
      totalVerts += l.geometry.attributes.position.count;
    }
    const posOut = new Float32Array(totalVerts * 3);
    const colOut = bucket.hasColor ? new Float32Array(totalVerts * 3) : null;
    const v = new THREE.Vector3();
    let offset = 0;

    for (const l of bucket.items) {
      const posAttr = l.geometry.attributes.position;
      const colAttr = bucket.hasColor ? l.geometry.attributes.color : null;
      relMat.multiplyMatrices(invRoot, l.matrixWorld);
      for (let i = 0; i < posAttr.count; i++) {
        v.fromBufferAttribute(posAttr, i).applyMatrix4(relMat);
        posOut[offset * 3] = v.x;
        posOut[offset * 3 + 1] = v.y;
        posOut[offset * 3 + 2] = v.z;
        if (colOut && colAttr) {
          colOut[offset * 3] = colAttr.getX(i);
          colOut[offset * 3 + 1] = colAttr.getY(i);
          colOut[offset * 3 + 2] = colAttr.getZ(i);
        }
        offset++;
      }
      l.parent?.remove(l);
      l.geometry.dispose();
    }

    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(posOut, 3));
    if (colOut) {
      lineGeo.setAttribute('color', new THREE.BufferAttribute(colOut, 3));
    }
    const mergedLine = new THREE.LineSegments(lineGeo, bucket.material);
    mergedLine.renderOrder = bucket.renderOrder;
    mergedLine.userData.noBatch = true;
    group.add(mergedLine);
    resultDrawCalls++;
    mergedLines += bucket.items.length;
  }

  return { mergedMeshes, mergedLines, resultDrawCalls };
}
