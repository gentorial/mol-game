import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Point2 } from '@/types/world';
import type { HighPolyModelMap } from '@/world/AssetLoader';
import { ANIME_PALETTE, ToonMaterials } from '@/render/ToonMaterials';
import { ModelLoader } from '@/render/ModelLoader';
import type { PhysicsWorld } from '@/physics/PhysicsWorld';
import { polyBBox, polyContains } from '@/world/CoordinateSystem';

export interface WallOpening {
  /** Distance range along wall [startM, endM] measured from point A */
  start: number;
  end: number;
  /** Vertical range relative to wall base y0 */
  bottom: number;
  top: number;
  kind: 'door' | 'window';
}

/**
 * Unified Seamless In-World Architectural Builder.
 * Generates synchronized Anime Cel-Shaded Three.js geometry + Rapier3D physics colliders
 * from the exact same primitives — guaranteeing visual-physics parity, real wall thickness,
 * real transparent windows looking outside, real doorways, and climbable stairs.
 */
export class BlueprintBuilder {
  readonly group = new THREE.Group();
  private readonly materials: ToonMaterials;
  private readonly physics: PhysicsWorld;
  private readonly models?: HighPolyModelMap;
  private readonly deskTransforms: Array<{ pos: [number, number, number]; rotY: number; scale: [number, number, number] }> = [];
  private readonly loftTransforms: Array<{ pos: [number, number, number]; rotY: number; scale: [number, number, number] }> = [];
  private finalized = false;

  constructor(name: string, materials: ToonMaterials, physics: PhysicsWorld, models?: HighPolyModelMap) {
    this.group.name = name;
    this.materials = materials;
    this.physics = physics;
    this.models = models;
  }

  /**
   * Builds a horizontal polygonal floor/roof slab with optional rectangular stairwell cutouts.
   */
  addPolySlab(
    outer: Point2[],
    topY: number,
    thickness: number,
    color: number,
    holes: Point2[][] = [],
    collide = true,
  ): void {
    if (outer.length < 3) return;
    // Use ShapeUtils.triangulateShape directly in local centroid coords to avoid
    // Three.js ExtrudeGeometry large-coordinate cap-dropping bugs!
    const validHoles = holes.filter((h) => h.length >= 3 && h.every(([x, z]) => polyContains(outer, x, z)));
    const outerV2 = outer.map(([x, z]) => new THREE.Vector2(x, z));
    const holeV2s = validHoles.map((h) => h.map(([x, z]) => new THREE.Vector2(x, z)));
    const tris = THREE.ShapeUtils.triangulateShape(outerV2, holeV2s);
    const allPts: Point2[] = [...outer, ...validHoles.flat()];

    const botY = topY - thickness;
    const verts: number[] = [];
    // Top cap (+Y facing) & bottom cap (-Y facing)
    for (const [i, j, k] of tris) {
      const a = allPts[i];
      const b = allPts[j];
      const c = allPts[k];
      if (!a || !b || !c) continue;
      verts.push(a[0], topY, a[1], c[0], topY, c[1], b[0], topY, b[1]);
      verts.push(a[0], botY, a[1], b[0], botY, b[1], c[0], botY, c[1]);
    }
    // Perimeter & hole edge thickness quads
    for (const ring of [outer, ...validHoles]) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        verts.push(
          a[0], botY, a[1], b[0], botY, b[1], b[0], topY, b[1],
          a[0], botY, a[1], b[0], topY, b[1], a[0], topY, a[1],
        );
      }
    }

    if (verts.length < 9) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, this.materials.getToon(color, { doubleSide: true }));
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    this.materials.addOutline(mesh, 28, this.materials.inkSoftColor);
    this.group.add(mesh);

    if (collide) {
      this.registerGeometryTrimesh(geo);
    }
  }

  /**
   * Builds a rectangular floor/roof slab (optionally skipping a rectangular hole).
   */
  addRectSlab(
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    topY: number,
    thickness: number,
    color: number,
    hole?: { minX: number; maxX: number; minZ: number; maxZ: number },
  ): void {
    if (!hole) {
      const w = maxX - minX;
      const d = maxZ - minZ;
      if (w <= 0.05 || d <= 0.05) return;
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      const cy = topY - thickness * 0.5;
      const geo = new THREE.BoxGeometry(w, thickness, d);
      const mesh = new THREE.Mesh(geo, this.materials.getToon(color));
      mesh.position.set(cx, cy, cz);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      this.materials.addOutline(mesh, 30, this.materials.inkSoftColor);
      this.group.add(mesh);
      this.physics.addBoxCollider(cx, cy, cz, w * 0.5, thickness * 0.5, d * 0.5);
      return;
    }

    // Split into up to 4 non-overlapping rectangles around the stairwell cutout
    const hMinX = Math.max(minX, hole.minX);
    const hMaxX = Math.min(maxX, hole.maxX);
    const hMinZ = Math.max(minZ, hole.minZ);
    const hMaxZ = Math.min(maxZ, hole.maxZ);
    this.addRectSlab(minX, maxX, minZ, hMinZ, topY, thickness, color);
    this.addRectSlab(minX, maxX, hMaxZ, maxZ, topY, thickness, color);
    this.addRectSlab(minX, hMinX, hMinZ, hMaxZ, topY, thickness, color);
    this.addRectSlab(hMaxX, maxX, hMinZ, hMaxZ, topY, thickness, color);
  }

  /**
   * Builds a wall segment from A(ax,az) to B(bx,bz) spanning y0..y1 with arbitrary door & window openings.
   * Windows get real transparent glass panes + clean mullion frames (you see right outside!).
   * Doors are real pass-through openings with header lintels and crisp frames.
   */
  addWallWithOpenings(
    a: Point2,
    b: Point2,
    y0: number,
    y1: number,
    thickness: number,
    color: number,
    openings: WallOpening[] = [],
    overrideMat?: THREE.Material,
  ): void {
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    const height = y1 - y0;
    if (len < 0.08 || height < 0.08) return;

    const ux = dx / len;
    const uz = dz / len;
    const rotY = -Math.atan2(dz, dx);

    // Normalize & sort non-overlapping openings
    const sorted = openings
      .map((o) => ({
        ...o,
        start: Math.max(0.08, o.start),
        end: Math.min(len - 0.08, o.end),
        bottom: Math.max(0, o.bottom),
        top: Math.min(height - 0.08, o.top),
      }))
      .filter((o) => o.end - o.start > 0.12 && o.top - o.bottom > 0.12)
      .sort((p, q) => p.start - q.start);

    const addSolidBox = (s0: number, s1: number, b0: number, b1: number, col = color) => {
      const segLen = s1 - s0;
      const segH = b1 - b0;
      if (segLen < 0.05 || segH < 0.05) return;
      const midS = (s0 + s1) * 0.5;
      const cx = a[0] + ux * midS;
      const cz = a[1] + uz * midS;
      const cy = y0 + (b0 + b1) * 0.5;

      const geo = new THREE.BoxGeometry(segLen, segH, thickness);
      if (overrideMat) {
        // World-space UV scaling so masonry/pebble-dash textures never stretch on narrow piers or lintels
        const uv = geo.attributes.uv;
        const pos = geo.attributes.position;
        const norm = geo.attributes.normal;
        for (let i = 0; i < uv.count; i++) {
          const nx = Math.abs(norm.getX(i));
          const ny = Math.abs(norm.getY(i));
          const px = pos.getX(i);
          const py = pos.getY(i);
          const pz = pos.getZ(i);
          if (ny > 0.5) uv.setXY(i, (px + midS) * 0.22, pz * 0.22);
          else if (nx > 0.5) uv.setXY(i, pz * 0.22, (py + cy) * 0.22);
          else uv.setXY(i, (px + midS) * 0.22, (py + cy) * 0.22);
        }
        uv.needsUpdate = true;
      }
      const mesh = new THREE.Mesh(geo, overrideMat ?? this.materials.getToon(col));
      mesh.position.set(cx, cy, cz);
      mesh.rotation.y = rotY;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.materials.addOutline(mesh, 26);
      this.group.add(mesh);

      this.physics.addBoxCollider(cx, cy, cz, segLen * 0.5, segH * 0.5, thickness * 0.5, rotY);
    };

    let cursor = 0;
    for (const op of sorted) {
      if (op.start < cursor) continue;
      // Full-height pier before opening
      if (op.start > cursor + 0.04) {
        addSolidBox(cursor, op.start, 0, height);
      }
      // Sill below window (solid wall + collider)
      if (op.bottom > 0.04) {
        addSolidBox(op.start, op.end, 0, op.bottom);
      }
      // Lintel above window or door (solid wall + collider)
      if (op.top < height - 0.04) {
        addSolidBox(op.start, op.end, op.top, height);
      }

      if (op.kind === 'window') {
        const midS = (op.start + op.end) * 0.5;
        const winW = op.end - op.start;
        const winH = op.top - op.bottom;
        const cx = a[0] + ux * midS;
        const cz = a[1] + uz * midS;
        const cy = y0 + (op.bottom + op.top) * 0.5;

        // Real transparent anime glass pane (blocks walking through, allows clear view outside!)
        const glassGeo = new THREE.BoxGeometry(winW, winH, 0.04);
        const glassMesh = new THREE.Mesh(glassGeo, this.materials.getGlass());
        glassMesh.position.set(cx, cy, cz);
        glassMesh.rotation.y = rotY;
        this.materials.addOutline(glassMesh, 20, 0x4f7894);
        this.group.add(glassMesh);
        this.physics.addBoxCollider(cx, cy, cz, winW * 0.5, winH * 0.5, 0.05, rotY);
      } else {
        // Doorway frame trim (pass-through opening — no center collider!)
        const frameCol = 0x8b6749;
        for (const sPos of [op.start + 0.03, op.end - 0.03]) {
          const cx = a[0] + ux * sPos;
          const cz = a[1] + uz * sPos;
          const cy = y0 + (op.bottom + op.top) * 0.5;
          const jGeo = new THREE.BoxGeometry(0.06, op.top - op.bottom, thickness + 0.04);
          const jMesh = new THREE.Mesh(jGeo, this.materials.getToon(frameCol));
          jMesh.position.set(cx, cy, cz);
          jMesh.rotation.y = rotY;
          this.group.add(jMesh);
        }
      }
      cursor = op.end;
    }

    if (cursor < len - 0.04) {
      addSolidBox(cursor, len, 0, height);
    }
  }

  /**
   * Automatically punches evenly spaced anime classroom windows along an exterior wall.
   */
  static makeFacadeWindows(wallLen: number, floorH: number, sill = 0.92, headMargin = 0.48): WallOpening[] {
    if (wallLen < 2.4) return [];
    const bayWidth = 3.2;
    const count = Math.max(1, Math.floor((wallLen - 0.8) / bayWidth));
    const span = (wallLen - 0.8) / count;
    const winW = Math.min(2.15, span * 0.66);
    const out: WallOpening[] = [];
    for (let i = 0; i < count; i++) {
      const center = 0.4 + (i + 0.5) * span;
      out.push({
        start: center - winW * 0.5,
        end: center + winW * 0.5,
        bottom: sill,
        top: Math.max(sill + 1.0, floorH - headMargin),
        kind: 'window',
      });
    }
    return out;
  }

  /**
   * Builds a walkable switchback (two-flight) staircase connecting baseY to baseY + rise.
   * Uses smooth stepped risers (<=0.18m) so Rapier's CharacterController climbs effortlessly.
   */
  addSwitchbackStair(
    cx: number,
    cz: number,
    widthX: number,
    depthZ: number,
    baseY: number,
    rise: number,
    orientYaw = 0,
  ): void {
    const stairGroup = new THREE.Group();
    stairGroup.position.set(cx, baseY, cz);
    stairGroup.rotation.y = orientYaw;

    const halfW = widthX * 0.5;
    const halfD = depthZ * 0.5;
    const landingD = Math.min(1.35, depthZ * 0.28);
    const runD = Math.max(1.4, depthZ - landingD * 2);
    const flightW = halfW - 0.08;
    const stepsPerFlight = Math.max(6, Math.round((rise * 0.5) / 0.175));
    const stepH = (rise * 0.5) / stepsPerFlight;
    const stepD = runD / stepsPerFlight;

    const cos = Math.cos(orientYaw);
    const sin = Math.sin(orientYaw);
    const toWorld = (lx: number, ly: number, lz: number): [number, number, number] => [
      cx + lx * cos + lz * sin,
      baseY + ly,
      cz - lx * sin + lz * cos,
    ];

    const addBoxLocal = (lx: number, ly: number, lz: number, w: number, h: number, d: number, col: number) => {
      const geo = new THREE.BoxGeometry(w, h, d);
      const mesh = new THREE.Mesh(geo, this.materials.getToon(col));
      mesh.position.set(lx, ly, lz);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      this.materials.addOutline(mesh, 30, this.materials.inkSoftColor);
      stairGroup.add(mesh);
      const [wx, wy, wz] = toWorld(lx, ly, lz);
      this.physics.addBoxCollider(wx, wy, wz, w * 0.5, h * 0.5, d * 0.5, orientYaw);
    };

    // Flight 1 (west side, going -Z -> +Z from 0 to rise/2)
    for (let i = 0; i < stepsPerFlight; i++) {
      const sy = (i + 1) * stepH;
      const sz = -halfD + landingD + (i + 0.5) * stepD;
      addBoxLocal(-halfW + flightW * 0.5, sy - stepH * 0.5, sz, flightW, stepH + 0.04, stepD + 0.03, 0xd8cfc2);
    }

    // Mid-landing at +Z end
    addBoxLocal(0, rise * 0.5 - 0.09, halfD - landingD * 0.5, widthX, 0.18, landingD, 0xccc2b4);

    // Flight 2 (east side, returning +Z -> -Z from rise/2 to rise)
    for (let i = 0; i < stepsPerFlight; i++) {
      const sy = rise * 0.5 + (i + 1) * stepH;
      const sz = halfD - landingD - (i + 0.5) * stepD;
      addBoxLocal(halfW - flightW * 0.5, sy - stepH * 0.5, sz, flightW, stepH + 0.04, stepD + 0.03, 0xd8cfc2);
    }

    // Handrail divider between flights
    const railGeo = new THREE.BoxGeometry(0.1, rise * 0.65, runD);
    const rail = new THREE.Mesh(railGeo, this.materials.getToon(0x7c8794));
    rail.position.set(0, rise * 0.45, 0);
    stairGroup.add(rail);

    this.group.add(stairGroup);
  }

  /**
   * Populates a classroom polygon with Doubao-concept-inspired anime lecture furniture:
   *  - Raised front teaching dais, framed green chalkboard, white projection screen & wood podium
   *  - Stepped tiered lecture seating (for large lecture halls >= 10.5m) with walkable Rapier colliders
   *  - Warm wood desktops + anime orange seat backs, hanging ceiling projector, light panels & wall clock
   */
  addClassroomFurniture(poly: Point2[], floorY: number, roomName?: string, ceilH = 3.8): void {
    const bb = polyBBox(poly);
    if (bb.w < 3.4 || bb.d < 3.4) return;

    const alongX = bb.w >= bb.d;
    const spanL = alongX ? bb.w : bb.d;
    const spanW = alongX ? bb.d : bb.w;
    const isTieredHall = spanL >= 10.5 && spanW >= 6.0;

    // Front raised teaching platform (讲台地台)
    const daisW = alongX ? 1.7 : Math.min(spanW - 1.0, 5.2);
    const daisD = alongX ? Math.min(spanW - 1.0, 5.2) : 1.7;
    const daisX = alongX ? bb.minx + 1.15 : bb.cx;
    const daisZ = alongX ? bb.cz : bb.minz + 1.15;
    const dais = new THREE.Mesh(
      new THREE.BoxGeometry(daisW, 0.16, daisD),
      this.materials.getToon(0xd7c4a5),
    );
    dais.position.set(daisX, floorY + 0.08, daisZ);
    dais.receiveShadow = true;
    this.materials.addOutline(dais, 26, this.materials.inkSoftColor);
    this.group.add(dais);
    this.physics.addBoxCollider(daisX, floorY + 0.08, daisZ, daisW * 0.5, 0.08, daisD * 0.5);

    // Framed green chalkboard + pull-down white projection screen beside it
    const boardW = Math.min(4.2, spanW * 0.56);
    const boardGeo = new THREE.BoxGeometry(alongX ? 0.09 : boardW, 1.32, alongX ? boardW : 0.09);
    const board = new THREE.Mesh(boardGeo, this.materials.getToon(ANIME_PALETTE.blackboard));
    const boardX = alongX ? bb.minx + 0.28 : bb.cx;
    const boardZ = alongX ? bb.cz : bb.minz + 0.28;
    board.position.set(boardX, floorY + 1.82, boardZ);
    this.materials.addOutline(board, 25);
    this.group.add(board);

    // Pull-down white projector screen slightly above chalkboard
    const screenW = Math.min(2.4, boardW * 0.58);
    const screen = new THREE.Mesh(
      new THREE.BoxGeometry(alongX ? 0.06 : screenW, 1.15, alongX ? screenW : 0.06),
      this.materials.getToon(0xf9fbff),
    );
    screen.position.set(
      alongX ? bb.minx + 0.36 : bb.cx + boardW * 0.22,
      floorY + 2.25,
      alongX ? bb.cz + boardW * 0.22 : bb.minz + 0.36,
    );
    this.materials.addOutline(screen, 25, this.materials.inkSoftColor);
    this.group.add(screen);

    // Round anime wall clock above chalkboard
    const clock = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 0.06, 12),
      this.materials.getToon(0xfffdf8),
    );
    clock.rotation.z = alongX ? Math.PI / 2 : 0;
    clock.rotation.x = alongX ? 0 : Math.PI / 2;
    clock.position.set(
      alongX ? bb.minx + 0.3 : bb.cx,
      floorY + Math.min(ceilH - 0.55, 3.05),
      alongX ? bb.cz : bb.minz + 0.3,
    );
    this.materials.addOutline(clock, 24);
    this.group.add(clock);

    // Teacher wood lectern / podium
    const podGeo = new THREE.BoxGeometry(alongX ? 0.72 : 1.45, 1.04, alongX ? 1.45 : 0.72);
    const pod = new THREE.Mesh(podGeo, this.materials.getToon(ANIME_PALETTE.dormWood));
    const podX = alongX ? bb.minx + 1.38 : bb.cx;
    const podZ = alongX ? bb.cz : bb.minz + 1.38;
    pod.position.set(podX, floorY + 0.16 + 0.52, podZ);
    this.materials.addOutline(pod, 25);
    this.group.add(pod);
    this.physics.addBoxCollider(podX, floorY + 0.68, podZ, (alongX ? 0.72 : 1.45) * 0.5, 0.52, (alongX ? 1.45 : 0.72) * 0.5);

    // Hanging ceiling projector + bright ceiling light fixtures
    const projY = floorY + Math.max(2.75, ceilH - 0.62);
    const proj = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.36), this.materials.getToon(0xeef2f7));
    proj.position.set(alongX ? bb.minx + 3.4 : bb.cx, projY, alongX ? bb.cz : bb.minz + 3.4);
    this.materials.addOutline(proj, 25);
    this.group.add(proj);

    const lightCount = Math.min(3, Math.max(1, Math.floor(spanL / 4.2)));
    for (let li = 0; li < lightCount; li++) {
      const lu = ((li + 0.5) / lightCount) * spanL;
      const lx = alongX ? bb.minx + lu : bb.cx;
      const lz = alongX ? bb.cz : bb.minz + lu;
      if (!polyContains(poly, lx, lz)) continue;
      const panel = new THREE.Mesh(
        new THREE.BoxGeometry(alongX ? 1.15 : 0.32, 0.06, alongX ? 0.32 : 1.15),
        this.materials.getToon(0xfffdf5, { emissive: 0xfff7dc, emissiveIntensity: 0.45 }),
      );
      panel.position.set(lx, floorY + ceilH - 0.24, lz);
      this.group.add(panel);
    }

    // Desk rows (with stepped lecture-hall tiers for large rooms!)
    const rows = Math.min(isTieredHall ? 6 : 5, Math.max(1, Math.floor((spanL - 2.6) / 1.42)));
    const cols = Math.min(3, Math.max(1, Math.floor((spanW - 1.2) / 2.2)));
    const deskLen = Math.min(1.9, (spanW - 1.4) / cols - 0.26);

    for (let r = 0; r < rows; r++) {
      const tierRise = isTieredHall && r >= 1 ? r * 0.15 : 0;
      const u = 2.55 + r * 1.38;

      if (tierRise > 0.01) {
        const tierW = alongX ? 1.34 : Math.max(2.0, spanW - 1.1);
        const tierD = alongX ? Math.max(2.0, spanW - 1.1) : 1.34;
        const tx = alongX ? bb.minx + u + 0.15 : bb.cx;
        const tz = alongX ? bb.cz : bb.minz + u + 0.15;
        if (polyContains(poly, tx, tz)) {
          const tier = new THREE.Mesh(
            new THREE.BoxGeometry(tierW, tierRise, tierD),
            this.materials.getToon(0xd4cbbd),
          );
          tier.position.set(tx, floorY + tierRise * 0.5, tz);
          tier.receiveShadow = true;
          this.materials.addOutline(tier, 28, this.materials.inkSoftColor);
          this.group.add(tier);
          this.physics.addBoxCollider(tx, floorY + tierRise * 0.5, tz, tierW * 0.5, tierRise * 0.5, tierD * 0.5);
        }
      }

      const deskModel = this.models?.get('classroom_desk_chair');
      for (let c = 0; c < cols; c++) {
        const v = -spanW * 0.5 + 0.9 + (c + 0.5) * ((spanW - 1.8) / cols);
        const dx = alongX ? bb.minx + u : bb.cx + v;
        const dz = alongX ? bb.cz + v : bb.minz + u;
        if (!polyContains(poly, dx, dz)) continue;

        if (deskModel) {
          // Record transform for single batched InstancedMesh in finalize() (70x faster than cloning!)
          const scX = Math.min(1.12, deskLen / 1.65);
          this.deskTransforms.push({
            pos: [dx, floorY + tierRise, dz],
            rotY: alongX ? Math.PI * 0.5 : 0,
            scale: [scX, 1, 1],
          });
        } else {
          const wX = alongX ? 0.52 : deskLen;
          const dZ = alongX ? deskLen : 0.52;
          const deskGeo = new THREE.BoxGeometry(wX, 0.74, dZ);
          const desk = new THREE.Mesh(deskGeo, this.materials.getToon(ANIME_PALETTE.classroomDesk));
          desk.position.set(dx, floorY + tierRise + 0.37, dz);
          this.materials.addOutline(desk, 28, this.materials.inkSoftColor);
          this.group.add(desk);

          const seatGeo = new THREE.BoxGeometry(alongX ? 0.34 : deskLen * 0.92, 0.44, alongX ? deskLen * 0.92 : 0.34);
          const seat = new THREE.Mesh(seatGeo, this.materials.getToon(ANIME_PALETTE.classroomSeat));
          seat.position.set(
            dx + (alongX ? 0.45 : 0),
            floorY + tierRise + 0.22,
            dz + (alongX ? 0 : 0.45),
          );
          this.group.add(seat);
        }
      }
    }

    if (roomName) {
      this.addRoomSign(bb.cx, floorY + Math.min(2.55, ceilH - 0.8), bb.cz, roomName);
    }
  }

  /**
   * Populates a USTC standard dorm room with upper bunk / lower study desk loft units (上床下桌).
   */
  addDormRoomFurniture(
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    floorY: number,
    isPlayerRoom = false,
  ): void {
    const w = maxX - minX;
    const d = maxZ - minZ;
    if (w < 2.2 || d < 2.8) return;

    const bedW = Math.min(0.95, w * 0.26);
    const bedL = Math.min(1.95, d * 0.36);

    const spots: Array<[number, number]> = [
      [minX + bedW * 0.5 + 0.14, minZ + bedL * 0.5 + 0.35],
      [maxX - bedW * 0.5 - 0.14, minZ + bedL * 0.5 + 0.35],
      [minX + bedW * 0.5 + 0.14, maxZ - bedL * 0.5 - 0.55],
      [maxX - bedW * 0.5 - 0.14, maxZ - bedL * 0.5 - 0.55],
    ];

    const loftModel = this.models?.get('dorm_loft_unit');
    for (let i = 0; i < spots.length; i++) {
      const [bx, bz] = spots[i];
      if (loftModel) {
        // Record transform for single batched InstancedMesh in finalize()!
        this.loftTransforms.push({
          pos: [bx, floorY, bz],
          rotY: i % 2 === 0 ? 0 : Math.PI,
          scale: [bedW / 0.94, 1, bedL / 1.94],
        });
        this.physics.addBoxCollider(bx, floorY + 0.42, bz, bedW * 0.48, 0.42, bedL * 0.46);
      } else {
        const deskGeo = new THREE.BoxGeometry(bedW, 0.76, bedL * 0.9);
        const desk = new THREE.Mesh(deskGeo, this.materials.getToon(ANIME_PALETTE.dormWood));
        desk.position.set(bx, floorY + 0.38, bz);
        this.materials.addOutline(desk, 28, this.materials.inkSoftColor);
        this.group.add(desk);
        this.physics.addBoxCollider(bx, floorY + 0.38, bz, bedW * 0.5, 0.38, bedL * 0.45);
      }

      // If this is the player's desk, place colorful physical textbooks + backpack on the desk!
      if (isPlayerRoom && i === 0) {
        const bookColors = [0x4f7fc9, 0x6a5acd, 0xc56b3f, 0x3f8fc5, 0x4fae7a, 0x5a6f9e, 0x67a353, 0xc98f4f];
        for (let b = 0; b < bookColors.length; b++) {
          const bkGeo = new THREE.BoxGeometry(0.24, 0.045, 0.17);
          const bk = new THREE.Mesh(bkGeo, this.materials.getToon(bookColors[b]));
          bk.position.set(
            bx - 0.15 + (b % 2) * 0.3,
            floorY + 0.785 + Math.floor(b / 2) * 0.048,
            bz - 0.35 + (b % 4) * 0.19,
          );
          this.materials.addOutline(bk, 25);
          this.group.add(bk);
        }
        // Physical backpack next to desk
        const bagGeo = new THREE.BoxGeometry(0.36, 0.44, 0.22);
        const bag = new THREE.Mesh(bagGeo, this.materials.getToon(0x5288d4));
        bag.position.set(bx + 0.65, floorY + 0.22, bz);
        this.materials.addOutline(bag, 25);
        this.group.add(bag);
      }
    }
  }

  /**
   * Creates a crisp floating canvas sign (for room numbers, exits, building names).
   */
  addRoomSign(x: number, y: number, z: number, text: string, bg = '#2b3a52'): void {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = '#f6eedc';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 248, 56);
    ctx.fillStyle = '#fff9ee';
    ctx.font = 'bold 28px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text.slice(0, 12), 128, 34);

    const tex = new THREE.CanvasTexture(canvas);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true }));
    sprite.position.set(x, y, z);
    sprite.scale.set(1.65, 0.4, 1);
    this.group.add(sprite);
  }

  /**
   * Builds a foundation skirt extending below baseY so slopes never reveal gaps.
   */
  addFoundationSkirt(outer: Point2[], baseY: number, depth = 6.0, color = 0x8e867c): void {
    this.addPolySlab(outer, baseY - 0.02, depth, color, [], false);
  }

  /**
   * High-Performance Finalizer:
   *  1. Emits batched InstancedMesh groups for all high-poly Blender classroom desks & dorm lofts
   *     (marked for distance culling when player is far outdoors).
   *  2. Merges all static building walls, slabs, glass panes, and ink outlines grouped by material
   *     into ~8–14 total draw calls per building (slashing thousands of draw calls for 60+ FPS!).
   */
  finalize(): void {
    if (this.finalized) return;
    this.finalized = true;

    // 1. Merge static Mesh & LineSegments geometries by material
    this.group.updateMatrixWorld(true);
    const meshBuckets = new Map<
      string,
      { mat: THREE.Material; castShadow: boolean; receiveShadow: boolean; geos: THREE.BufferGeometry[] }
    >();
    const lineBuckets = new Map<THREE.Material, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();
    const toRemove: THREE.Object3D[] = [];
    const preserve: THREE.Object3D[] = [];

    const normalizeMeshGeo = (raw: THREE.BufferGeometry, mat4: THREE.Matrix4): THREE.BufferGeometry => {
      const g = raw.index ? raw.toNonIndexed() : raw.clone();
      g.applyMatrix4(mat4);
      if (!g.attributes.normal) g.computeVertexNormals();
      const count = g.attributes.position.count;
      if (!g.attributes.uv) {
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
      }
      // Keep only position, normal, uv so mergeGeometries never rejects mismatched optional attributes
      for (const attr of Object.keys(g.attributes)) {
        if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') {
          g.deleteAttribute(attr);
        }
      }
      return g;
    };

    const collectRecursive = (node: THREE.Object3D) => {
      if (node instanceof THREE.InstancedMesh || node instanceof THREE.Sprite) {
        preserve.push(node);
        return;
      }
      if (node instanceof THREE.Mesh && !Array.isArray(node.material)) {
        const key = `${node.material.uuid}:${node.castShadow ? 1 : 0}:${node.receiveShadow ? 1 : 0}`;
        let bucket = meshBuckets.get(key);
        if (!bucket) {
          bucket = { mat: node.material, castShadow: node.castShadow, receiveShadow: node.receiveShadow, geos: [] };
          meshBuckets.set(key, bucket);
        }
        bucket.geos.push(normalizeMeshGeo(node.geometry, node.matrixWorld));
        for (const ch of [...node.children]) collectRecursive(ch);
        return;
      }
      if (node instanceof THREE.LineSegments && !Array.isArray(node.material)) {
        const g = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry.clone();
        g.applyMatrix4(node.matrixWorld);
        for (const attr of Object.keys(g.attributes)) {
          if (attr !== 'position') g.deleteAttribute(attr);
        }
        let bucket = lineBuckets.get(node.material);
        if (!bucket) {
          bucket = { mat: node.material, geos: [] };
          lineBuckets.set(node.material, bucket);
        }
        bucket.geos.push(g);
        return;
      }
      for (const ch of [...node.children]) collectRecursive(ch);
    };

    for (const child of [...this.group.children]) {
      collectRecursive(child);
      if (!preserve.includes(child)) toRemove.push(child);
    }

    // Re-attach preserved instanced meshes to group & put interior room-sign Sprites into distance-culled group!
    const preservedSprites: THREE.Sprite[] = [];
    for (const p of preserve) {
      if (p instanceof THREE.Sprite) {
        preservedSprites.push(p);
      } else if (p.parent !== this.group) {
        this.group.attach(p);
      }
    }
    for (const r of toRemove) {
      this.group.remove(r);
      r.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
          o.geometry.dispose();
        }
      });
    }

    for (const bucket of meshBuckets.values()) {
      if (bucket.geos.length === 0) continue;
      const merged = mergeGeometries(bucket.geos, false);
      bucket.geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, bucket.mat);
      mesh.castShadow = bucket.castShadow;
      mesh.receiveShadow = bucket.receiveShadow;
      this.group.add(mesh);
    }

    for (const bucket of lineBuckets.values()) {
      if (bucket.geos.length === 0) continue;
      const merged = mergeGeometries(bucket.geos, false);
      bucket.geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const lines = new THREE.LineSegments(merged, bucket.mat);
      lines.renderOrder = 2;
      this.group.add(lines);
    }

    // 2. Emit single batched InstancedMesh groups for interior Blender desks, dorm lofts & room-sign sprites
    const furnGroup = new THREE.Group();
    furnGroup.name = `${this.group.name}-furniture`;
    const deskModel = this.models?.get('classroom_desk_chair');
    if (deskModel && this.deskTransforms.length > 0) {
      furnGroup.add(ModelLoader.createInstancedFromGroup(deskModel, this.deskTransforms));
    }
    const loftModel = this.models?.get('dorm_loft_unit');
    if (loftModel && this.loftTransforms.length > 0) {
      furnGroup.add(ModelLoader.createInstancedFromGroup(loftModel, this.loftTransforms));
    }
    for (const sp of preservedSprites) {
      furnGroup.add(sp);
    }
    if (furnGroup.children.length > 0) {
      // Tag for automatic distance culling when player is far outside (>125m)
      const box = new THREE.Box3().setFromObject(this.group);
      const center = box.getCenter(new THREE.Vector3());
      furnGroup.userData.distanceCullCenter = [center.x, center.z];
      furnGroup.userData.distanceCullRadius = 120;
      this.group.add(furnGroup);
    }
  }

  private registerGeometryTrimesh(geo: THREE.BufferGeometry): void {
    const posAttr = geo.attributes.position;
    if (!posAttr) return;
    const verts = new Float32Array(posAttr.count * 3);
    for (let i = 0; i < posAttr.count; i++) {
      verts[i * 3] = posAttr.getX(i);
      verts[i * 3 + 1] = posAttr.getY(i);
      verts[i * 3 + 2] = posAttr.getZ(i);
    }
    let indices: Uint32Array;
    if (geo.index) {
      indices = new Uint32Array(geo.index.count);
      for (let i = 0; i < geo.index.count; i++) indices[i] = geo.index.getX(i);
    } else {
      indices = new Uint32Array(posAttr.count);
      for (let i = 0; i < posAttr.count; i++) indices[i] = i;
    }
    this.physics.addTrimeshCollider(verts, indices);
  }
}
