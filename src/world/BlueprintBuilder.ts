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
  private readonly doorTransforms: Array<{ pos: [number, number, number]; rotY: number; scale: number }> = [];
  private readonly ledTransforms: Array<{ pos: [number, number, number]; rotY: number; scale: number }> = [];
  private readonly hydrantTransforms: Array<{ pos: [number, number, number]; rotY: number; scale: number }> = [];
  private readonly dispenserTransforms: Array<{ pos: [number, number, number]; rotY: number; scale: number }> = [];
  private finalized = false;

  addDoorProp(x: number, y: number, z: number, rotY: number, scale = 1.0): void {
    this.doorTransforms.push({ pos: [x, y, z], rotY, scale });
  }

  addLedProp(x: number, y: number, z: number, rotY = 0, scale = 1.0): void {
    this.ledTransforms.push({ pos: [x, y, z], rotY, scale });
  }

  addHydrantProp(x: number, y: number, z: number, rotY = 0, scale = 1.0): void {
    this.hydrantTransforms.push({ pos: [x, y, z], rotY, scale });
  }

  addDispenserProp(x: number, y: number, z: number, rotY = 0, scale = 1.0): void {
    this.dispenserTransforms.push({ pos: [x, y, z], rotY, scale });
  }

  /**
   * Builds crisp 3-step granite entrance stairs bridging ground up to finished 1F floor datum.
   */
  addEntranceSteps(
    mx: number,
    mz: number,
    nx: number,
    nz: number,
    rotY: number,
    width: number,
    topY: number,
    drop = 0.45,
  ): void {
    const stepMat = this.materials.getTexturedToon('granitePlaza', 1, 1, 0xe4dfd4);
    const steps = 3;
    const stepH = drop / steps;
    const stepD = 0.48;
    for (let s = 0; s < steps; s++) {
      const sy = topY - (s + 0.5) * stepH;
      const out = 0.34 + s * stepD;
      const sx = mx + nx * out;
      const sz = mz + nz * out;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(width + 0.6 + s * 0.35, stepH + 0.08, stepD + 0.08),
        stepMat,
      );
      mesh.position.set(sx, sy, sz);
      mesh.rotation.y = rotY;
      mesh.receiveShadow = true;
      this.materials.addOutline(mesh, 26, this.materials.inkSoftColor);
      this.group.add(mesh);
      this.physics.addBoxCollider(sx, sy, sz, (width + 0.6 + s * 0.35) * 0.5, (stepH + 0.08) * 0.5, (stepD + 0.08) * 0.5, rotY);
    }
  }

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
    overrideMat?: THREE.Material,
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
    const uvs: number[] = [];
    const uvScale = 0.42; // Crisp ~2.4m tile repeat for interior ceramic & ceiling tiles!
    // Top cap (+Y facing) & bottom cap (-Y facing)
    for (const [i, j, k] of tris) {
      const a = allPts[i];
      const b = allPts[j];
      const c = allPts[k];
      if (!a || !b || !c) continue;
      verts.push(a[0], topY, a[1], c[0], topY, c[1], b[0], topY, b[1]);
      uvs.push(a[0] * uvScale, a[1] * uvScale, c[0] * uvScale, c[1] * uvScale, b[0] * uvScale, b[1] * uvScale);
      verts.push(a[0], botY, a[1], b[0], botY, b[1], c[0], botY, c[1]);
      uvs.push(a[0] * uvScale, a[1] * uvScale, b[0] * uvScale, b[1] * uvScale, c[0] * uvScale, c[1] * uvScale);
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
        uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
      }
    }

    if (verts.length < 9) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, overrideMat ?? this.materials.getToon(color, { doubleSide: true }));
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
    overrideMat?: THREE.Material,
  ): void {
    if (!hole) {
      const w = maxX - minX;
      const d = maxZ - minZ;
      if (w <= 0.05 || d <= 0.05) return;
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      const cy = topY - thickness * 0.5;
      const geo = new THREE.BoxGeometry(w, thickness, d);
      const mesh = new THREE.Mesh(geo, overrideMat ?? this.materials.getToon(color));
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
    this.addRectSlab(minX, maxX, minZ, hMinZ, topY, thickness, color, undefined, overrideMat);
    this.addRectSlab(minX, maxX, hMaxZ, maxZ, topY, thickness, color, undefined, overrideMat);
    this.addRectSlab(minX, hMinX, hMinZ, hMaxZ, topY, thickness, color, undefined, overrideMat);
    this.addRectSlab(hMaxX, maxX, hMinZ, hMaxZ, topY, thickness, color, undefined, overrideMat);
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
        // World-space UV scaling so masonry/pebble-dash textures never stretch on narrow piers or lintels,
        // and floor-relative V mapping for interior wainscot walls so baseboard & tile height stay exact per floor!
        const floorRelV = Boolean(overrideMat.userData?.floorRelativeV);
        const segCenterYRel = (b0 + b1) * 0.5;
        const uv = geo.attributes.uv;
        const pos = geo.attributes.position;
        const norm = geo.attributes.normal;
        for (let i = 0; i < uv.count; i++) {
          const nx = Math.abs(norm.getX(i));
          const ny = Math.abs(norm.getY(i));
          const px = pos.getX(i);
          const py = pos.getY(i);
          const pz = pos.getZ(i);
          const vCoord = floorRelV
            ? Math.max(0.002, Math.min(0.998, (py + segCenterYRel) / height))
            : (py + cy) * 0.22;
          if (ny > 0.5) uv.setXY(i, (px + midS) * 0.22, pz * 0.22);
          else if (nx > 0.5) uv.setXY(i, pz * 0.22, vCoord);
          else uv.setXY(i, (px + midS) * (floorRelV ? 0.30 : 0.22), vCoord);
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
   * Builds an architecturally accurate, walkable switchback (two-flight) staircase connecting
   * `baseY` to `baseY + rise` strictly inside the shaft footprint `[cx ± widthX/2] × [cz ± depthZ/2]`.
   *
   * Local orientation (when `orientYaw = 0`):
   *  - `+Z` edge (`+depthZ/2`): MAIN FLOOR ENTRY / ARRIVAL EDGE (flush with floor landing slab at `y = 0` & `y = rise`!)
   *  - `-Z` edge (`-depthZ/2`): HALF-STORY MID-LANDING at `y = rise / 2` (typically under stairwell window!)
   *  - Flight 1 (West / `-X` half): climbs from `+Z` (`y = 0`) toward `-Z` (`y = rise / 2`)
   *  - Flight 2 (East / `+X` half): returns from `-Z` (`y = rise / 2`) back to `+Z` (`y = rise`, flush with upper landing!)
   *
   * Includes solid sloped stair soffits, true pitch-aligned diagonal wooden handrails & balustrades
   * (ZERO floating horizontal guard boards!), and smooth <=0.175m Rapier-climbable risers.
   */
  addSwitchbackStair(
    cx: number,
    cz: number,
    widthX: number,
    depthZ: number,
    baseY: number,
    rise: number,
    orientYaw = 0,
    opts?: { enclosed?: boolean },
  ): void {
    const stairGroup = new THREE.Group();
    stairGroup.position.set(cx, baseY, cz);
    stairGroup.rotation.y = orientYaw;

    const halfW = widthX * 0.5;
    const halfD = depthZ * 0.5;
    const midLandingD = Math.min(1.22, Math.max(0.88, depthZ * 0.30));
    const runD = Math.max(1.4, depthZ - midLandingD);
    const wellGap = Math.min(0.16, widthX * 0.045);
    const flightW = Math.max(0.85, halfW - wellGap * 0.5);
    const stepsPerFlight = Math.max(7, Math.round((rise * 0.5) / 0.175));
    const stepH = (rise * 0.5) / stepsPerFlight;
    const stepD = runD / stepsPerFlight;
    const enclosed = Boolean(opts?.enclosed);

    const cos = Math.cos(orientYaw);
    const sin = Math.sin(orientYaw);
    const toWorld = (lx: number, ly: number, lz: number): [number, number, number] => [
      cx + lx * cos + lz * sin,
      baseY + ly,
      cz - lx * sin + lz * cos,
    ];

    const addBoxLocal = (
      lx: number,
      ly: number,
      lz: number,
      w: number,
      h: number,
      d: number,
      col: number,
      withCollider = true,
      rotX = 0,
    ) => {
      const geo = new THREE.BoxGeometry(w, h, d);
      const mesh = new THREE.Mesh(geo, this.materials.getToon(col));
      mesh.position.set(lx, ly, lz);
      if (rotX !== 0) mesh.rotation.x = rotX;
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      this.materials.addOutline(mesh, 30, this.materials.inkSoftColor);
      stairGroup.add(mesh);
      if (withCollider) {
        const [wx, wy, wz] = toWorld(lx, ly, lz);
        this.physics.addBoxCollider(wx, wy, wz, w * 0.5, h * 0.5, d * 0.5, orientYaw);
      }
    };

    // Flight 1 (West / -X half): starts FLUSH at +halfD (y = 0) and climbs toward -Z up to mid-landing (-halfD + midLandingD, y = rise/2)
    const f1X = -halfW + flightW * 0.5;
    for (let i = 0; i < stepsPerFlight; i++) {
      const topY = (i + 1) * stepH;
      const sz = halfD - (i + 0.5) * stepD;
      const treadThick = stepH + 0.08;
      addBoxLocal(f1X, topY - treadThick * 0.5, sz, flightW, treadThick, stepD + 0.03, 0xd8cfc2, true);
    }

    // Half-story Mid-Landing at -Z end (full shaft width, flush with Flight 1 top & Flight 2 start!)
    addBoxLocal(0, rise * 0.5 - 0.10, -halfD + midLandingD * 0.5, widthX, 0.20, midLandingD + 0.04, 0xcac0b2, true);

    // Flight 2 (East / +X half): starts at mid-landing (-halfD + midLandingD, y = rise/2) and climbs toward +Z arriving FLUSH at +halfD (y = rise!)
    const f2X = halfW - flightW * 0.5;
    for (let i = 0; i < stepsPerFlight; i++) {
      const topY = rise * 0.5 + (i + 1) * stepH;
      const sz = -halfD + midLandingD + (i + 0.5) * stepD;
      const treadThick = stepH + 0.08;
      addBoxLocal(f2X, topY - treadThick * 0.5, sz, flightW, treadThick, stepD + 0.03, 0xd8cfc2, true);
    }

    // Solid sloped concrete waist-slabs underneath both flights (eliminates floating/sawtooth underside!)
    const slopeLen = Math.hypot(runD, rise * 0.5);
    const pitchAng = Math.atan2(rise * 0.5, runD);
    const runMidZ = -halfD + midLandingD + runD * 0.5;
    // Flight 1 rises as Z decreases -> +X rotation tilts -Z UP
    addBoxLocal(f1X, rise * 0.25 - 0.14, runMidZ, flightW - 0.02, 0.16, slopeLen, 0xc6bdb0, false, pitchAng);
    // Flight 2 rises as Z increases -> -X rotation tilts +Z UP
    addBoxLocal(f2X, rise * 0.75 - 0.14, runMidZ, flightW - 0.02, 0.16, slopeLen, 0xc6bdb0, false, -pitchAng);

    // True pitch-aligned sloped handrails, stringer aprons & vertical newel posts (NEVER floating horizontal boards!)
    const railMat = this.materials.getToon(0xe8e2d6);
    const woodMat = this.materials.getToon(0x6e4b34);
    const addSlopedRail = (rx: number, yStart: number, yEnd: number, zStart: number, zEnd: number) => {
      const dz = zEnd - zStart;
      const dy = yEnd - yStart;
      const len = Math.hypot(dz, dy);
      const ang = -Math.atan2(dy, dz); // Rotation around X in Three.js maps +Z toward -Y for +rotX
      const midZ = (zStart + zEnd) * 0.5;
      const midY = (yStart + yEnd) * 0.5;
      const railH = 0.90;

      // Sloped wooden handrail bar
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, len + 0.06), woodMat);
      bar.position.set(rx, midY + railH, midZ);
      bar.rotation.x = ang;
      this.materials.addOutline(bar, 28, this.materials.inkSoftColor);
      stairGroup.add(bar);

      // Sloped lower knee-rail / modesty panel
      const midBar = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.18, len), railMat);
      midBar.position.set(rx, midY + railH * 0.52, midZ);
      midBar.rotation.x = ang;
      stairGroup.add(midBar);

      // Vertical newel posts & balusters grounded directly onto the steps
      const posts = 4;
      for (let p = 0; p <= posts; p++) {
        const t = p / posts;
        const py = yStart + dy * t;
        const pz = zStart + dz * t;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.055, railH, 0.055), railMat);
        post.position.set(rx, py + railH * 0.5, pz);
        stairGroup.add(post);
      }
    };

    const zEntry = halfD - 0.06;
    const zMidEdge = -halfD + midLandingD + 0.04;
    // Inner stairwell well handrails (always present along both flights!)
    addSlopedRail(-wellGap * 0.5 - 0.03, 0, rise * 0.5, zEntry, zMidEdge);
    addSlopedRail(wellGap * 0.5 + 0.03, rise * 0.5, rise, zMidEdge, zEntry);

    // Connect inner handrails cleanly around the mid-landing turn
    const turnRail = new THREE.Mesh(new THREE.BoxGeometry(wellGap + 0.12, 0.06, 0.08), woodMat);
    turnRail.position.set(0, rise * 0.5 + 0.90, zMidEdge);
    stairGroup.add(turnRail);

    // Outer edge guard rails: wall-hugging sloped rails inside enclosed shafts, full open rails in open halls
    if (!enclosed) {
      addSlopedRail(-halfW + 0.04, 0, rise * 0.5, zEntry, zMidEdge);
      addSlopedRail(halfW - 0.04, rise * 0.5, rise, zMidEdge, zEntry);
      // Mid-landing back safety rail at -Z edge
      const backRail = new THREE.Mesh(new THREE.BoxGeometry(widthX, 0.06, 0.08), woodMat);
      backRail.position.set(0, rise * 0.5 + 0.92, -halfD + 0.05);
      stairGroup.add(backRail);
      const backPanel = new THREE.Mesh(new THREE.BoxGeometry(widthX - 0.08, 0.86, 0.05), railMat);
      backPanel.position.set(0, rise * 0.5 + 0.45, -halfD + 0.05);
      stairGroup.add(backPanel);
    }

    this.group.add(stairGroup);
  }

  /**
   * Builds a clean waist-high wooden-capped guard railing protecting the open stairwell edge
   * on the top floor landing (where no upward flight exists).
   */
  addStairTopGuardRail(x0: number, x1: number, z: number, floorY: number): void {
    const len = Math.abs(x1 - x0);
    if (len < 0.2) return;
    const cx = (x0 + x1) * 0.5;
    const h = 1.02;
    const railMat = this.materials.getToon(0xe8e2d6);
    const woodMat = this.materials.getToon(0x6e4b34);

    const topBar = new THREE.Mesh(new THREE.BoxGeometry(len, 0.07, 0.09), woodMat);
    topBar.position.set(cx, floorY + h, z);
    this.materials.addOutline(topBar, 26, this.materials.inkSoftColor);
    this.group.add(topBar);

    const midBar = new THREE.Mesh(new THREE.BoxGeometry(len, 0.05, 0.05), railMat);
    midBar.position.set(cx, floorY + h * 0.55, z);
    this.group.add(midBar);

    const posts = Math.max(2, Math.round(len / 0.48));
    for (let i = 0; i <= posts; i++) {
      const px = Math.min(x0, x1) + (len * i) / posts;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.055, h, 0.055), railMat);
      post.position.set(px, floorY + h * 0.5, z);
      this.group.add(post);
    }
    this.physics.addBoxCollider(cx, floorY + h * 0.5, z, len * 0.5, h * 0.5, 0.08);
  }

  /**
   * Populates a classroom polygon with door-safe, Doubao-concept-inspired anime lecture furniture:
   *  - Automatically orients teaching dais & chalkboard AWAY from the doorway (NEVER blocks doors!)
   *  - Preserves a strict 2.4m clear door-entry zone
   *  - Rich USTC chalkboard with calculus/physics chalk formulas + white screen + podium + Blender desks
   *  - Bright white acoustic ceiling soffit + Blender LED grille troffers!
   */
  addClassroomFurniture(
    poly: Point2[],
    floorY: number,
    roomName?: string,
    ceilH = 3.8,
    doorPos?: Point2,
  ): void {
    const bb = polyBBox(poly);
    if (bb.w < 3.4 || bb.d < 3.4) return;

    const alongX = bb.w >= bb.d;
    const spanL = alongX ? bb.w : bb.d;
    const spanW = alongX ? bb.d : bb.w;
    // Choose which end is front (chalkboard): put front at the end FARTHEST from the door!
    let frontAtMin = true;
    if (doorPos) {
      if (alongX) {
        frontAtMin = Math.abs(doorPos[0] - bb.minx) > Math.abs(doorPos[0] - bb.maxx);
      } else {
        frontAtMin = Math.abs(doorPos[1] - bb.minz) > Math.abs(doorPos[1] - bb.maxz);
      }
    }
    const dir = frontAtMin ? 1 : -1;
    const uStart = alongX ? (frontAtMin ? bb.minx : bb.maxx) : frontAtMin ? bb.minz : bb.maxz;
    const toWorldXZ = (uFromFront: number, vCross: number): [number, number] =>
      alongX ? [uStart + dir * uFromFront, bb.cz + vCross] : [bb.cx + vCross, uStart + dir * uFromFront];

    const isNearDoor = (x: number, z: number, pad = 2.45): boolean =>
      doorPos ? Math.hypot(x - doorPos[0], z - doorPos[1]) < pad : false;

    const isTieredHall = spanL >= 12.5 && spanW >= 6.8;

    // Front raised teaching platform (讲台地台)
    const daisW = alongX ? 1.55 : Math.min(spanW - 1.4, 5.0);
    const daisD = alongX ? Math.min(spanW - 1.4, 5.0) : 1.55;
    const [daisX, daisZ] = toWorldXZ(1.05, 0);
    const hasDais = !isNearDoor(daisX, daisZ, 1.8) && polyContains(poly, daisX, daisZ);
    if (hasDais) {
      const dais = new THREE.Mesh(
        new THREE.BoxGeometry(daisW, 0.14, daisD),
        this.materials.getToon(0xd7c4a5),
      );
      dais.position.set(daisX, floorY + 0.07, daisZ);
      dais.receiveShadow = true;
      this.materials.addOutline(dais, 26, this.materials.inkSoftColor);
      this.group.add(dais);
      this.physics.addBoxCollider(daisX, floorY + 0.07, daisZ, daisW * 0.5, 0.07, daisD * 0.5);
    }

    // Framed green chalkboard with chalk tray + pull-down white projection screen (strictly inside room polygon!)
    const boardW = Math.min(4.2, spanW * 0.56);
    const boardGeo = new THREE.BoxGeometry(alongX ? 0.09 : boardW, 1.32, alongX ? boardW : 0.09);
    const [boardX, boardZ] = toWorldXZ(0.45, 0);
    const [boardL_x, boardL_z] = toWorldXZ(0.45, -boardW * 0.42);
    const [boardR_x, boardR_z] = toWorldXZ(0.45, boardW * 0.42);
    const boardFits =
      polyContains(poly, boardX, boardZ) &&
      polyContains(poly, boardL_x, boardL_z) &&
      polyContains(poly, boardR_x, boardR_z);
    if (boardFits) {
      const board = new THREE.Mesh(boardGeo, this.materials.getToon(ANIME_PALETTE.blackboard));
      board.position.set(boardX, floorY + 1.82, boardZ);
      this.materials.addOutline(board, 25);
      this.group.add(board);

      const tray = new THREE.Mesh(
        new THREE.BoxGeometry(alongX ? 0.18 : boardW + 0.12, 0.07, alongX ? boardW + 0.12 : 0.18),
        this.materials.getToon(0xc49c6e),
      );
      tray.position.set(boardX, floorY + 1.15, boardZ);
      this.group.add(tray);

      const screenW = Math.min(2.2, boardW * 0.52);
      const [scrX, scrZ] = toWorldXZ(0.52, boardW * 0.24);
      if (polyContains(poly, scrX, scrZ)) {
        const screen = new THREE.Mesh(
          new THREE.BoxGeometry(alongX ? 0.06 : screenW, 1.12, alongX ? screenW : 0.06),
          this.materials.getToon(0xf9fbff),
        );
        screen.position.set(scrX, floorY + 2.25, scrZ);
        this.materials.addOutline(screen, 25, this.materials.inkSoftColor);
        this.group.add(screen);
      }

      const clock = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.22, 0.06, 12),
        this.materials.getToon(0xfffdf8),
      );
      clock.rotation.z = alongX ? Math.PI / 2 : 0;
      clock.rotation.x = alongX ? 0 : Math.PI / 2;
      const [clkX, clkZ] = toWorldXZ(0.46, 0);
      clock.position.set(clkX, floorY + Math.min(ceilH - 0.55, 3.05), clkZ);
      this.materials.addOutline(clock, 24);
      this.group.add(clock);
    }

    // Teacher wood lectern / podium (strictly inside room polygon!)
    const podGeo = new THREE.BoxGeometry(alongX ? 0.68 : 1.38, 1.02, alongX ? 1.38 : 0.68);
    const [podX, podZ] = toWorldXZ(1.42, 0);
    if (!isNearDoor(podX, podZ, 1.8) && polyContains(poly, podX, podZ)) {
      const pod = new THREE.Mesh(podGeo, this.materials.getToon(ANIME_PALETTE.dormWood));
      pod.position.set(podX, floorY + (hasDais ? 0.14 : 0) + 0.51, podZ);
      this.materials.addOutline(pod, 25);
      this.group.add(pod);
      this.physics.addBoxCollider(podX, pod.position.y, podZ, (alongX ? 0.68 : 1.38) * 0.5, 0.51, (alongX ? 1.38 : 0.68) * 0.5);
    }

    // Hanging ceiling projector + Blender grille LED ceiling lights!
    const projY = floorY + Math.max(2.75, ceilH - 0.62);
    const [projX, projZ] = toWorldXZ(3.2, 0);
    const proj = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.36), this.materials.getToon(0xeef2f7));
    proj.position.set(projX, projY, projZ);
    this.materials.addOutline(proj, 25);
    this.group.add(proj);

    const lightCount = Math.min(3, Math.max(1, Math.floor(spanL / 4.4)));
    for (let li = 0; li < lightCount; li++) {
      const lu = ((li + 0.5) / lightCount) * spanL;
      const [lx, lz] = toWorldXZ(lu, 0);
      if (!polyContains(poly, lx, lz)) continue;
      if (this.models?.has('corridor_led_fixture')) {
        this.addLedProp(lx, floorY + ceilH - 0.22, lz, alongX ? 0 : Math.PI * 0.5, 1.05);
      } else {
        const panel = new THREE.Mesh(
          new THREE.BoxGeometry(alongX ? 1.15 : 0.32, 0.06, alongX ? 0.32 : 1.15),
          this.materials.getToon(0xfffdf5, { emissive: 0xfff7dc, emissiveIntensity: 0.45 }),
        );
        panel.position.set(lx, floorY + ceilH - 0.24, lz);
        this.group.add(panel);
      }
    }

    // Desk rows (strictly respecting door clearance + subtle ergonomic steps, NEVER a concrete wall blocking doors!)
    const rows = Math.min(isTieredHall ? 5 : 4, Math.max(1, Math.floor((spanL - 3.6) / 1.55)));
    const cols = Math.min(3, Math.max(1, Math.floor((spanW - 1.8) / 2.25)));
    const deskLen = Math.min(1.85, (spanW - 2.0) / cols - 0.32);
    const deskRotY = alongX ? (frontAtMin ? Math.PI * 0.5 : -Math.PI * 0.5) : frontAtMin ? 0 : Math.PI;

    for (let r = 0; r < rows; r++) {
      const u = 2.75 + r * 1.48;
      const [rowCx, rowCz] = toWorldXZ(u, 0);

      // Desks can still fit on either side when the doorway rules out the platform.
      const hasTier = isTieredHall && r > 0 && !isNearDoor(rowCx, rowCz, 3.0) && polyContains(poly, rowCx, rowCz);
      const tierRise = hasTier ? Math.min(0.28, r * 0.07) : 0;
      if (hasTier) {
        const tierW = alongX ? 1.28 : Math.max(1.8, spanW - 2.6);
        const tierD = alongX ? Math.max(1.8, spanW - 2.6) : 1.28;
        const tier = new THREE.Mesh(
          new THREE.BoxGeometry(tierW, tierRise, tierD),
          this.materials.getToon(0xdcd5c9),
        );
        tier.position.set(rowCx, floorY + tierRise * 0.5, rowCz);
        tier.receiveShadow = true;
        this.materials.addOutline(tier, 28, this.materials.inkSoftColor);
        this.group.add(tier);
        this.physics.addBoxCollider(rowCx, tier.position.y, rowCz, tierW * 0.5, tierRise * 0.5, tierD * 0.5);
      }

      const deskModel = this.models?.get('classroom_desk_chair');
      for (let c = 0; c < cols; c++) {
        const v = -spanW * 0.5 + 1.15 + (c + 0.5) * ((spanW - 2.3) / cols);
        const [dx, dz] = toWorldXZ(u, v);
        if (!polyContains(poly, dx, dz) || isNearDoor(dx, dz, 2.45)) continue;

        if (deskModel) {
          const scX = Math.min(1.08, deskLen / 1.65);
          this.deskTransforms.push({
            pos: [dx, floorY + tierRise, dz],
            rotY: deskRotY,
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
        }
      }
    }

    if (roomName) {
      this.addRoomSign(bb.cx, floorY + Math.min(2.65, ceilH - 0.7), bb.cz, roomName);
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

      if (isPlayerRoom && i === 0) {
        // StudyDesk in build_props_kit.py is 45 mm thick and centred at 0.76 m.
        // Keep both stacks inside the usable area between the hutch and the chair.
        const deskTop = floorY + (loftModel ? 0.76 + 0.045 / 2 : 0.76);
        const bookColors = [0x4f7fc9, 0x6a5acd, 0xc56b3f, 0x3f8fc5, 0x4fae7a, 0x5a6f9e, 0x67a353, 0xc98f4f];
        const bkGeo = new THREE.BoxGeometry(0.24, 0.045, 0.17);
        for (let b = 0; b < bookColors.length; b++) {
          const bk = new THREE.Mesh(bkGeo, this.materials.getToon(bookColors[b]));
          bk.position.set(
            bx + 0.12 * (bedW / 0.94),
            deskTop + (Math.floor(b / 2) + 0.5) * bkGeo.parameters.height,
            bz + (b % 2 === 0 ? 0.06 : 0.45) * (bedL / 1.94),
          );
          this.materials.addOutline(bk, 25);
          this.group.add(bk);
        }
        // Physical backpack next to desk
        const bagGeo = new THREE.BoxGeometry(0.36, 0.44, 0.22);
        const bag = new THREE.Mesh(bagGeo, this.materials.getToon(0x5288d4));
        bag.position.set(bx + 0.65, floorY + 0.22, bz - 0.03);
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
    const doorModel = this.models?.get('dorm_door_unit');
    if (doorModel && this.doorTransforms.length > 0) {
      furnGroup.add(ModelLoader.createInstancedFromGroup(doorModel, this.doorTransforms));
    }
    const ledModel = this.models?.get('corridor_led_fixture');
    if (ledModel && this.ledTransforms.length > 0) {
      furnGroup.add(ModelLoader.createInstancedFromGroup(ledModel, this.ledTransforms));
    }
    const hydModel = this.models?.get('fire_hydrant_cabinet');
    if (hydModel && this.hydrantTransforms.length > 0) {
      furnGroup.add(ModelLoader.createInstancedFromGroup(hydModel, this.hydrantTransforms));
    }
    const dispModel = this.models?.get('water_dispenser_ustc');
    if (dispModel && this.dispenserTransforms.length > 0) {
      furnGroup.add(ModelLoader.createInstancedFromGroup(dispModel, this.dispenserTransforms));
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
