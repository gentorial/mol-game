import * as THREE from 'three';
import type { CampusMapData, Point2, TeleportLocation } from '@/types/world';
import type { HighPolyModelMap } from '@/world/AssetLoader';
import type { TerrainSystem } from '@/world/TerrainSystem';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';
import { ANIME_PALETTE, ToonMaterials } from '@/render/ToonMaterials';
import { ModelLoader } from '@/render/ModelLoader';
import { worldX, worldZ } from '@/world/CoordinateSystem';

interface GateDef {
  id: string;
  name: string;
  campus: 'east' | 'mid' | 'west';
  px: number;
  py: number;
  angle: number;
}

const ACTIVE_GATES: GateDef[] = [
  { id: 'east_north', name: '东区黄山路北门', campus: 'east', px: 1269, py: 345, angle: 0 },
  { id: 'east_west', name: '东区金寨路西大门', campus: 'east', px: 1063, py: 595, angle: Math.PI / 2 },
  { id: 'east_se', name: '东区太湖路东南门', campus: 'east', px: 1310, py: 990, angle: Math.PI - 0.12 },
  { id: 'mid_north', name: '中区黄山路北门', campus: 'mid', px: 893, py: 363, angle: 0 },
  { id: 'mid_west', name: '中区肥西路西门', campus: 'mid', px: 655, py: 554, angle: Math.PI / 2 },
  { id: 'west_north', name: '西区黄山路北门', campus: 'west', px: 453, py: 370, angle: 0 },
  { id: 'west_east', name: '西区肥西路东门', campus: 'west', px: 637, py: 554, angle: -Math.PI / 2 },
];

export interface BuiltCampusGates {
  group: THREE.Group;
  teleports: TeleportLocation[];
}

/**
 * Builds all 7 active USTC campus gates (east/mid/west) + the historic Old North Gate (老北门)
 * aligned accurately to Yuquan North Road (EAST_AXES[21]) with draped wisteria & 4+4 cherry trees.
 */
export function buildAllCampusGates(
  eastAxes: Array<[number, Point2[]]>,
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
  campusMeta?: CampusMapData['meta'],
  v21GateIds?: Set<string>,
): BuiltCampusGates {
  const root = new THREE.Group();
  root.name = 'ustc-all-campus-gates';
  const teleports: TeleportLocation[] = [];

  const stoneCol = 0xe8dfd0;
  const greyCol = 0xb5bfc4;
  const darkCol = 0x5c6470;
  const roseCol = 0xa95b50;

  const resolvedGates =
    campusMeta?.gates && campusMeta.gates.length > 0
      ? campusMeta.gates.map((gt) => ({
          id: gt.id,
          name: gt.name,
          campus: gt.campus,
          wx: gt.pos[0],
          wz: gt.pos[1],
          angle: gt.angle,
        }))
      : ACTIVE_GATES.map((def) => ({
          id: def.id,
          name: def.name,
          campus: def.campus,
          wx: worldX(def.px),
          wz: worldZ(def.py),
          angle: def.angle,
        }));

  for (const def of resolvedGates) {
    // Seat West Campus North Gate right on its true OSM monument-wall centerline between the twin lanes of 济慈路!
    const gx = def.id === 'west_north' ? -557.5 : def.wx;
    const gz = def.id === 'west_north' ? -450.6 : def.wz;
    const C = Math.cos(def.angle);
    const S = Math.sin(def.angle);
    const coord = (a: number, b: number): [number, number] => [gx + C * a + S * b, gz - S * a + C * b];
    const ground = (a: number, b: number) => terrain.heightAt(...coord(a, b));

    const g = new THREE.Group();
    g.name = def.name;
    g.position.set(gx, 0, gz);
    g.rotation.y = def.angle;
    root.add(g);

    const gateDatumY = ground(0, 0);
    const addBox = (
      a: number,
      b: number,
      w: number,
      d: number,
      lo: number,
      hi: number,
      color: number,
      collide = true,
      isGlass = false,
      lockToDatum = false,
    ) => {
      const gy = lockToDatum ? gateDatumY : ground(a, b);
      // Extend ground-resting pieces (-1.4m) into sloped ground so ZERO floating gap ever appears!
      const y0 = lo <= 0.05 ? Math.min(gy, ground(a, b)) + Math.min(lo, -1.2) : gy + lo;
      const y1 = gy + hi;
      const h = Math.max(0.08, y1 - y0);
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        isGlass ? materials.getGlass() : materials.getToon(color),
      );
      mesh.position.set(a, (y0 + y1) * 0.5, b);
      mesh.castShadow = !isGlass;
      mesh.receiveShadow = true;
      materials.addOutline(mesh, 26);
      g.add(mesh);
      if (collide) {
        const [wx, wz] = coord(a, b);
        physics.addBoxCollider(wx, (y0 + y1) * 0.5, wz, w * 0.5, h * 0.5, d * 0.5, def.angle);
      }
    };

    const addSign = (a: number, b: number, y: number, w: number, h: number, str: string, vertical = false) => {
      const canvas = document.createElement('canvas');
      canvas.width = vertical ? 150 : 1024;
      canvas.height = vertical ? 1024 : 160;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#ffe29c';
      ctx.font = `bold ${vertical ? 96 : 102}px "STKaiti", "KaiTi", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (vertical) {
        Array.from(str).forEach((ch, i) => ctx.fillText(ch, 75, 68 + i * 118));
      } else {
        ctx.fillText(str, 512, 82, 980);
      }
      const tex = new THREE.CanvasTexture(canvas);
      const label = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.1, side: THREE.DoubleSide }),
      );
      label.rotation.y = Math.PI;
      label.position.set(a, ground(a, b) + y, b);
      g.add(label);
    };

    const addCabin = (a: number, b: number, w = 2.8, d = 3.4) => {
      addBox(a, b, w, d, 0, 1.05, stoneCol);
      addBox(a, b, w - 0.05, d - 0.05, 1.05, 2.7, 0x8cc6de, true, true);
      addBox(a, b, w + 0.4, d + 0.4, 2.7, 3.0, greyCol);
    };

    const addRoundCabin = (a: number, b: number, r: number) => {
      const gy = ground(a, b);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1.15, 14), materials.getToon(stoneCol));
      base.position.set(a, gy + 0.55, b);
      materials.addOutline(base, 26);
      g.add(base);
      const gl = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.96, r * 0.96, 1.7, 14), materials.getGlass());
      gl.position.set(a, gy + 1.95, b);
      g.add(gl);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.22, r + 0.22, 0.28, 14), materials.getToon(greyCol));
      cap.position.set(a, gy + 2.94, b);
      materials.addOutline(cap, 26);
      g.add(cap);
      const [wx, wz] = coord(a, b);
      physics.addBoxCollider(wx, gy + 1.5, wz, r, 1.5, r, def.angle);
    };

    if (def.id === 'east_west') {
      if (!v21GateIds?.has('east_west')) {
        // Iconic East Campus Jinzhai Road West Main Gate (13m clear arch + crimson fascia, locked to shared level datum!)
        const opening = 13;
        const side = 4.4;
        for (const s of [-1, 1]) addBox(s * (opening + side) * 0.5, 0, side, 4.2, -1.2, 9.5, stoneCol, true, false, true);
        addBox(0, 0, opening, 4.2, 5.85, 9.5, stoneCol, true, false, true);
        addBox(0, -0.3, opening - 0.15, 3.5, 5.58, 5.85, roseCol, true, false, true);
        addSign(0, -2.14, 7.6, 15, 2.25, '中国科学技术大学');
      }
      const [tx, tz] = coord(0, -16);
      teleports.push({
        id: 'gate_east_west',
        label: '东区西大门',
        campus: 'east',
        x: tx,
        y: terrain.heightAt(tx, tz) + 0.2,
        z: tz,
        yaw: def.angle + Math.PI,
      });
    } else if (def.id === 'east_north') {
      addRoundCabin(8, 0, 1.7);
      addBox(-11.1, -0.25, 6.0, 1.25, 0, 1.85, stoneCol);
      addSign(-11.1, -0.92, 1.08, 5.5, 0.76, '中国科学技术大学');
    } else if (def.id === 'east_se') {
      addCabin(8, 2, 4.8, 3.3);
      addBox(9.8, 1, 9, 3.7, 3.1, 3.6, greyCol);
      addBox(-10.5, 0.2, 7.2, 1.35, 0, 2.0, greyCol);
      addSign(-10.5, -0.52, 1.12, 6.6, 0.86, '中国科学技术大学');
      addBox(-15.7, 1.0, 3, 1, 0, 3.05, roseCol);
    } else if (def.id === 'mid_north') {
      addBox(-7.2, 2, 4.4, 5.3, 0, 6.9, stoneCol);
      addBox(-7.2, 2, 4.0, 5.05, 6.9, 7.35, darkCol);
      addSign(-7.2, -0.78, 3.44, 0.95, 5.38, '中国科学技术大学', true);
      addCabin(-4.5, 3.7, 1.5, 3.0);
    } else if (def.id === 'mid_west') {
      if (!v21GateIds?.has('mid_west')) {
        addBox(-5.0, 0, 1.55, 1.6, 0, 3.6, 0xdec8a2);
        addBox(5.9, 0, 0.95, 1.45, 0, 3.1, 0xdec8a2);
        addSign(-5.0, -0.83, 1.85, 0.82, 2.9, '中国科学技术大学', true);
      }
    } else if (def.id === 'west_north') {
      // Iconic West Campus North Gate (15.0m burgundy stone monument wall + twin stone lions + 3 flagpoles)
      // Positioned cleanly on its real OSM center island between the twin lanes of 济慈路 (NO colliding cabin or 4F block!)
      addBox(0, 0, 15.0, 1.55, -1.2, 3.85, 0x8b584f);
      addSign(0, -0.82, 2.1, 13.8, 1.72, '中国科学技术大学');
      const lionModel = models?.get('stone_lion');
      for (const s of [-1, 1]) {
        const ly = ground(s * 8.4, 0);
        // Raised granite base pad anchoring each stone lion cleanly above terrain
        const pad = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.3, 2.2), materials.getToon(stoneCol));
        pad.position.set(s * 8.4, ly - 0.48, 0);
        materials.addOutline(pad, 26);
        g.add(pad);
        if (lionModel) {
          const lion = lionModel.clone(true);
          lion.position.set(s * 8.4, ly + 0.16, 0);
          g.add(lion);
        } else {
          addBox(s * 8.4, 0, 1.4, 1.55, 0, 0.95, stoneCol);
          const lion = new THREE.Mesh(new THREE.IcosahedronGeometry(0.62, 1), materials.getToon(stoneCol));
          lion.scale.set(0.85, 1.25, 1.1);
          lion.position.set(s * 8.4, ly + 1.58, 0);
          materials.addOutline(lion, 28);
          g.add(lion);
        }
        addBox(s * 1.6, 2.2, 0.14, 0.14, -0.5, 7.6, greyCol, false);
      }
      addBox(0, 2.2, 0.14, 0.14, -0.5, 8.2, greyCol, false);
      const [tx, tz] = coord(0, -18);
      teleports.push({
        id: 'gate_west_north',
        label: '西区黄山路北门',
        campus: 'west',
        x: tx,
        y: terrain.heightAt(tx, tz) + 0.35,
        z: tz,
        yaw: Math.PI,
      });
    } else if (def.id === 'west_east') {
      if (!v21GateIds?.has('west_east')) {
        addRoundCabin(7.3, 1, 1.72);
        addBox(4.2, 1, 0.65, 2.8, 0, 3.6, stoneCol);
        addBox(6.0, 1, 4.3, 2.8, 3.6, 4.3, stoneCol);
        addBox(-10.4, 0.3, 5.7, 0.78, 0, 1.48, 0xc9be9f);
      }
    }
  }

  // Historic Old North Gate (老北门) on real OSM Yuquan North Road (596, -413) + 4+4 sakura!
  const oldGateTp = buildPreciseOldNorthGate(root, eastAxes, terrain, materials, physics, models, campusMeta);
  if (oldGateTp) teleports.push(oldGateTp);

  return { group: root, teleports };
}

function buildPreciseOldNorthGate(
  root: THREE.Group,
  eastAxes: Array<[number, Point2[]]>,
  terrain: TerrainSystem,
  materials: ToonMaterials,
  physics: PhysicsWorld,
  models?: HighPolyModelMap,
  campusMeta?: CampusMapData['meta'],
): TeleportLocation | null {
  const oldGatePos = campusMeta?.old_north_gate?.pos;
  const axisEntry = eastAxes[21];
  const rawAxis: Point2[] = oldGatePos
    ? [
        [oldGatePos[0], oldGatePos[1] - 32],
        [oldGatePos[0], oldGatePos[1] + 95],
      ]
    : axisEntry?.[1]
      ? axisEntry[1].slice().reverse().map(([u, v]) => [worldX(u), worldZ(v)])
      : [
          [worldX(1270), worldZ(385)],
          [worldX(1270), worldZ(475)],
        ];

  const roadW = axisEntry?.[0] ?? 7.2;
  const ss = [0];
  for (let i = 1; i < rawAxis.length; i++) {
    ss.push(ss[i - 1] + Math.hypot(rawAxis[i][0] - rawAxis[i - 1][0], rawAxis[i][1] - rawAxis[i - 1][1]));
  }
  const totalLen = ss[ss.length - 1] || 120;

  const frameAt = (s: number) => {
    const clamped = Math.max(0, Math.min(totalLen, s));
    let i = 1;
    while (i < ss.length - 1 && ss[i] < clamped) i++;
    const a = rawAxis[i - 1];
    const b = rawAxis[i];
    const segL = Math.max(1e-5, ss[i] - ss[i - 1]);
    const u = (clamped - ss[i - 1]) / segL;
    const dx = (b[0] - a[0]) / segL;
    const dz = (b[1] - a[1]) / segL;
    return { x: a[0] + u * (b[0] - a[0]), z: a[1] + u * (b[1] - a[1]), dx, dz, nx: dz, nz: -dx };
  };

  const g = frameAt(32); // Moved 32m south along Yuquan North Road per handover baseline!
  const gateGroup = new THREE.Group();
  gateGroup.name = 'old-north-gate-yuquan';
  root.add(gateGroup);

  const yaw = Math.atan2(g.dx, g.dz);
  const toW = (u: number, v: number): [number, number] => [g.x + u * g.nx + v * g.dx, g.z + u * g.nz + v * g.dz];
  const gy = terrain.heightAt(g.x, g.z);
  const clearTop = gy + 5.65;
  const stone = 0xf0e7d6;

  // Four pillars, three spans (central 7.05m opening)
  for (const [u, w] of [
    [-9.8, 1.7],
    [-4.2, 1.35],
    [4.2, 1.35],
    [9.8, 1.7],
  ]) {
    const [px, pz] = toW(u, 0);
    const low = terrain.heightAt(px, pz) - 0.4;
    const h = clearTop - low;
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 2.35), materials.getToon(stone));
    pillar.position.set(px, (low + clearTop) * 0.5, pz);
    pillar.rotation.y = yaw;
    pillar.castShadow = true;
    materials.addOutline(pillar, 25);
    gateGroup.add(pillar);
    physics.addBoxCollider(px, (low + clearTop) * 0.5, pz, w * 0.5, h * 0.5, 1.18, yaw);
  }

  // Stepped lintel beam + cornice
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(21.4, 1.15, 2.45), materials.getToon(stone));
  lintel.position.set(g.x, clearTop + 0.58, g.z);
  lintel.rotation.y = yaw;
  lintel.castShadow = true;
  materials.addOutline(lintel, 25);
  gateGroup.add(lintel);
  physics.addBoxCollider(g.x, clearTop + 0.58, g.z, 10.7, 0.58, 1.22, yaw);

  const cap = new THREE.Mesh(new THREE.BoxGeometry(22.1, 0.32, 2.85), materials.getToon(0xd4cbb8));
  cap.position.set(g.x, clearTop + 1.3, g.z);
  cap.rotation.y = yaw;
  materials.addOutline(cap, 25);
  gateGroup.add(cap);

  // Classic crimson "中国科学技术大学" inscription on both north & south faces
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 128;
  const ctx = cv.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#c22929';
    ctx.font = 'bold 88px "STKaiti", "KaiTi", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const title = '中国科学技术大学';
    [...title].forEach((ch, i) => ctx.fillText(ch, 74 + i * 124, 66));
    const tex = new THREE.CanvasTexture(cv);
    for (const faceV of [-1.25, 1.25]) {
      const [sx, sz] = toW(0, faceV);
      const plaque = new THREE.Mesh(
        new THREE.PlaneGeometry(8.8, 1.05),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.12, side: THREE.DoubleSide }),
      );
      plaque.position.set(sx, clearTop + 0.58, sz);
      plaque.rotation.y = faceV < 0 ? yaw + Math.PI : yaw;
      gateGroup.add(plaque);
    }
  }

  // Draped wisteria vines along the top cornice (as seen in the historic photo!)
  for (let j = 0; j < 10; j++) {
    const [vx, vz] = toW(-8.2 + j * 0.9, -1.32);
    const vine = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.45, 0),
      materials.getToon(j % 3 === 0 ? 0xa992d6 : ANIME_PALETTE.treeLeaf1),
    );
    vine.scale.set(1.3, 0.7, 0.8);
    vine.position.set(vx, clearTop + 1.35 - (j % 2) * 0.16, vz);
    gateGroup.add(vine);
  }

  // 4 + 4 symmetrical Cherry Blossom trees lining Yuquan North Road (High-Poly Blender Sakura!)
  const scale = (totalLen - 32) / totalLen;
  const spacing = Math.max(11, ((totalLen - 40) * scale) / 3);
  const sakuraModel = models?.get('tree_sakura');
  const sakuraTransforms: Array<{ pos: [number, number, number]; rotY: number; scale: number }> = [];

  for (let i = 0; i < 4; i++) {
    const q = frameAt(32 + 16 + Math.min(spacing, 18) * i);
    for (const side of [-1, 1]) {
      const r = side * (roadW * 0.5 + 3.8);
      const tx = q.x + r * q.nx;
      const tz = q.z + r * q.nz;
      const ty = terrain.heightAt(tx, tz);
      sakuraTransforms.push({ pos: [tx, ty - 0.05, tz], rotY: i * 1.4 + side, scale: 1.45 + (i % 2) * 0.15 });
      physics.addBoxCollider(tx, ty + 1.6, tz, 0.28, 1.6, 0.28);
    }
  }
  if (sakuraModel) {
    gateGroup.add(ModelLoader.createInstancedFromGroup(sakuraModel, sakuraTransforms));
  } else {
    const trunkGeo = new THREE.CylinderGeometry(0.2, 0.3, 3.2, 7);
    const crownGeo = new THREE.IcosahedronGeometry(2.6, 1);
    for (const st of sakuraTransforms) {
      const [tx, ty, tz] = st.pos;
      const trunk = new THREE.Mesh(trunkGeo, materials.getToon(ANIME_PALETTE.treeTrunk));
      trunk.position.set(tx, ty + 1.6, tz);
      gateGroup.add(trunk);
      const blossom = new THREE.Mesh(crownGeo, materials.getToon(0xf9bed4));
      blossom.position.set(tx, ty + 4.1, tz);
      blossom.scale.set(1.3, 0.85, 1.3);
      gateGroup.add(blossom);
    }
  }

  const [tpX, tpZ] = toW(0, -15);
  return {
    id: 'old_north_gate',
    label: '东区老北门',
    campus: 'east',
    x: tpX,
    y: terrain.heightAt(tpX, tpZ) + 0.2,
    z: tpZ,
    yaw: Math.atan2(-g.dx, -g.dz),
    note: '四柱三跨 + 紫藤花架 + 4+4 玉泉北路樱花树',
  };
}
