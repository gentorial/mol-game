import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * Real-World GIS Campus Compiler for USTC (East / Mid / West + Hefei City Context).
 * Sources:
 *  1. OpenStreetMap full vector snapshot (scripts/gis_cache/ustc_osm.json)
 *  2. Overture Maps 2026-11-18.0 satellite building footprints (cached z14 MVT -> scripts/gis_cache/ustc_overture.json)
 *  3. Amap satellite & vr.shouxi360.com architectural height/material/roof verification
 *  4. Official USTC floorplans (teach3_plans_orig.json similarity-registered onto real GPS Teach 3A/3B/3C!)
 *
 * Outputs:
 *  - public/data/campus_map.json      (1:1 GPS-accurate polygons stored in pixelX/pixelY reversible meter space)
 *  - public/data/osm_roads.json       (All real clipped OSM road/viaduct/underpass/footpath polylines in world meters)
 *  - public/data/teach3_plans.json    (Exact official 3A/3B/3C floorplans registered flush onto real GPS Teach 3!)
 */

const ROOT = process.cwd();
const CACHE_DIR = path.join(ROOT, 'scripts', 'gis_cache');
const OUT_DIR = path.join(ROOT, 'public', 'data');

// Exact WGS84 -> Local Metric Projection centered on USTC Mid Campus
const LAT0 = 31.8390;
const LON0 = 117.2572;
const M_PER_LAT = 110885.0;
const M_PER_LON = 111320.0 * Math.cos((LAT0 * Math.PI) / 180);

// Existing CoordinateSystem.ts exact invertible transform: worldX(pixelX(wx)) === wx!
const MAP_CENTER_X = 787;
const MAP_CENTER_Y = 640;
const K_SCALE = 380 / 160.9600971694242;
const METERS_PER_PX = 0.8 * K_SCALE;

const toXZ = (lat, lon) => [(lon - LON0) * M_PER_LON, -(lat - LAT0) * M_PER_LAT];
const toPx = ([wx, wz]) => [
  Number((wx / METERS_PER_PX + MAP_CENTER_X).toFixed(3)),
  Number((wz / METERS_PER_PX + MAP_CENTER_Y).toFixed(3)),
];
const fromPx = ([px, py]) => [(px - MAP_CENTER_X) * METERS_PER_PX, (py - MAP_CENTER_Y) * METERS_PER_PX];

const WORLD_MIN_X = -1180;
const WORLD_MAX_X = 1120;
const WORLD_MIN_Z = -590;
const WORLD_MAX_Z = 560;

function polySignedArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i];
    const [x2, z2] = poly[(i + 1) % poly.length];
    a += x1 * z2 - x2 * z1;
  }
  return a * 0.5;
}

function polyCentroid(poly) {
  let sx = 0, sz = 0;
  for (const [x, z] of poly) { sx += x; sz += z; }
  return poly.length ? [sx / poly.length, sz / poly.length] : [0, 0];
}

function polyBBox(poly) {
  let minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
  for (const [x, z] of poly) {
    if (x < minx) minx = x;
    if (x > maxx) maxx = x;
    if (z < minz) minz = z;
    if (z > maxz) maxz = z;
  }
  return { minx, maxx, minz, maxz, cx: (minx + maxx) / 2, cz: (minz + maxz) / 2, w: maxx - minx, d: maxz - minz };
}

function polyContains(poly, x, z) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    const hit = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi || 1e-12) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

function cleanPoly(raw, minDist = 0.25) {
  const out = [];
  for (const pt of raw) {
    if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) >= minDist) {
      out.push([Number(pt[0].toFixed(2)), Number(pt[1].toFixed(2))]);
    }
  }
  while (out.length > 2) {
    const a = out[0], b = out[out.length - 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < minDist) out.pop();
    else break;
  }
  return out;
}

function rectPoly(cx, cz, w, d, rotRad = 0) {
  const hw = w * 0.5, hd = d * 0.5;
  const c = Math.cos(rotRad), s = Math.sin(rotRad);
  const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  return corners.map(([lx, lz]) => [Number((cx + lx * c - lz * s).toFixed(2)), Number((cz + lx * s + lz * c).toFixed(2))]);
}

function clipPolylineToBox(pts, minX, maxX, minZ, maxZ) {
  const segs = [];
  let cur = [];
  const inBox = ([x, z]) => x >= minX && x <= maxX && z >= minZ && z <= maxZ;
  const clipSeg = (a, b) => {
    let t0 = 0, t1 = 1;
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const checks = [[-dx, a[0] - minX], [dx, maxX - a[0]], [-dz, a[1] - minZ], [dz, maxZ - a[1]]];
    for (const [p, q] of checks) {
      if (Math.abs(p) < 1e-9) { if (q < 0) return null; }
      else {
        const r = q / p;
        if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
        else { if (r < t0) return null; if (r < t1) t1 = r; }
      }
    }
    return [
      [Number((a[0] + t0 * dx).toFixed(2)), Number((a[1] + t0 * dz).toFixed(2))],
      [Number((a[0] + t1 * dx).toFixed(2)), Number((a[1] + t1 * dz).toFixed(2))],
    ];
  };
  for (let i = 0; i < pts.length - 1; i++) {
    const clipped = clipSeg(pts[i], pts[i + 1]);
    if (!clipped) {
      if (cur.length >= 2) segs.push(cur);
      cur = [];
      continue;
    }
    if (cur.length === 0) cur.push(clipped[0], clipped[1]);
    else {
      const last = cur[cur.length - 1];
      if (Math.hypot(last[0] - clipped[0][0], last[1] - clipped[0][1]) < 0.5) cur.push(clipped[1]);
      else {
        if (cur.length >= 2) segs.push(cur);
        cur = [clipped[0], clipped[1]];
      }
    }
  }
  if (cur.length >= 2) segs.push(cur);
  void inBox;
  return segs;
}

// ─── Minimal MVT decoder to extract Overture Maps satellite footprints into scripts/gis_cache/ustc_overture.json ───
function loadOrExtractOverture() {
  const cachedPath = path.join(CACHE_DIR, 'ustc_overture.json');
  if (fs.existsSync(cachedPath)) {
    return JSON.parse(fs.readFileSync(cachedPath, 'utf8'));
  }
  const tileDir = path.join(process.env.LOCALAPPDATA || '', 'arnis-overture-cache', '2026-11-18.0', 'tiles', 'buildings', 't', '14');
  if (!fs.existsSync(tileDir)) {
    console.warn('No local Overture cache found; using OSM only.');
    return [];
  }
  const readVarint = (buf, pos) => {
    let val = 0n, shift = 0n;
    while (pos < buf.length) { const b = buf[pos++]; val |= BigInt(b & 0x7f) << shift; if ((b & 0x80) === 0) break; shift += 7n; }
    return [Number(val), pos];
  };
  const zigzag = (n) => (n >>> 1) ^ -(n & 1);
  const decodeFields = (buf) => {
    const f = []; let pos = 0;
    while (pos < buf.length) {
      const [tag, p1] = readVarint(buf, pos); pos = p1;
      const fn = tag >> 3, wt = tag & 7;
      if (wt === 0) { const [v, p2] = readVarint(buf, pos); pos = p2; f.push([fn, wt, v]); }
      else if (wt === 1) { f.push([fn, wt, buf.readDoubleLE(pos)]); pos += 8; }
      else if (wt === 2) { const [len, p2] = readVarint(buf, pos); pos = p2; f.push([fn, wt, buf.subarray(pos, pos + len)]); pos += len; }
      else if (wt === 5) { f.push([fn, wt, buf.readFloatLE(pos)]); pos += 4; }
      else break;
    }
    return f;
  };
  const decodeVal = (buf) => {
    for (const [fn, _wt, v] of decodeFields(buf)) {
      if (fn === 1) return v.toString('utf8');
      if (fn >= 2 && fn <= 6) return v;
      if (fn === 7) return Boolean(v);
    }
    return null;
  };
  const tileToLatLon = (z, tx, ty, gx, gy, extent = 4096) => {
    const n = 2 ** z;
    const lon = ((tx + gx / extent) / n) * 360 - 180;
    const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + gy / extent)) / n)));
    return [(latRad * 180) / Math.PI, lon];
  };
  const decodePolygon = (geomBuf, z, tx, ty, extent) => {
    const ints = []; let p = 0;
    while (p < geomBuf.length) { const [n, np] = readVarint(geomBuf, p); p = np; ints.push(n); }
    const rings = []; let cur = [], x = 0, y = 0, i = 0;
    while (i < ints.length) {
      const cmdInt = ints[i++]; const cmd = cmdInt & 7; const count = cmdInt >> 3;
      if (cmd === 1 || cmd === 2) {
        for (let k = 0; k < count; k++) {
          x += zigzag(ints[i++]); y += zigzag(ints[i++]);
          if (cmd === 1 && cur.length) { rings.push(cur); cur = []; }
          const [lat, lon] = tileToLatLon(z, tx, ty, x, y, extent);
          cur.push(toXZ(lat, lon));
        }
      } else if (cmd === 7) {
        if (cur.length) { rings.push(cur); cur = []; }
      }
    }
    if (cur.length) rings.push(cur);
    return rings;
  };

  const out = [];
  for (const txStr of fs.readdirSync(tileDir)) {
    const tx = Number(txStr);
    for (const tyFile of fs.readdirSync(path.join(tileDir, txStr))) {
      const ty = Number(tyFile.replace('.bin', ''));
      let raw = fs.readFileSync(path.join(tileDir, txStr, tyFile));
      if (raw[0] === 0x1f && raw[1] === 0x8b) raw = zlib.gunzipSync(raw);
      for (const [fn, _wt, lbuf] of decodeFields(raw)) {
        if (fn !== 3) continue;
        let name = '', extent = 4096, keys = [], vals = [], feats = [];
        for (const [lfn, _lwt, lv] of decodeFields(lbuf)) {
          if (lfn === 1) name = lv.toString('utf8');
          else if (lfn === 5) extent = lv;
          else if (lfn === 3) keys.push(lv.toString('utf8'));
          else if (lfn === 4) vals.push(decodeVal(lv));
          else if (lfn === 2) feats.push(lv);
        }
        if (name !== 'building') continue;
        for (const fbuf of feats) {
          let tags = [], geomBuf = null, gtype = 0;
          for (const [ffn, _fwt, fv] of decodeFields(fbuf)) {
            if (ffn === 2) { let p = 0; while (p < fv.length) { const [n, np] = readVarint(fv, p); p = np; tags.push(n); } }
            else if (ffn === 3) gtype = fv;
            else if (ffn === 4) geomBuf = fv;
          }
          if (gtype !== 3 || !geomBuf) continue;
          const props = {};
          for (let i = 0; i + 1 < tags.length; i += 2) props[keys[tags[i]]] = vals[tags[i + 1]];
          if (props['@geometry_source'] === 'OpenStreetMap') continue;
          const rings = decodePolygon(geomBuf, 14, tx, ty, extent);
          const outer = cleanPoly(rings[0] || [], 0.35);
          if (outer.length < 3 || Math.abs(polySignedArea(outer)) < 25) continue;
          const [cx, cz] = polyCentroid(outer);
          if (cx < WORLD_MIN_X || cx > WORLD_MAX_X || cz < WORLD_MIN_Z || cz > WORLD_MAX_Z) continue;
          out.push({
            id: props.id || `ov_${out.length}`,
            src: props['@geometry_source'] || 'overture',
            num_floors: props.num_floors || null,
            height: props.height || null,
            polygon: outer,
          });
        }
      }
    }
  }
  fs.writeFileSync(cachedPath, JSON.stringify(out));
  console.log(`Extracted ${out.length} non-OSM Overture satellite footprints -> ${cachedPath}`);
  return out;
}

// ─── Main GIS Compiler ───
const osm = JSON.parse(fs.readFileSync(path.join(CACHE_DIR, 'ustc_osm.json'), 'utf8'));
const nodes = new Map();
for (const e of osm.elements) if (e.type === 'node') nodes.set(e.id, [e.lat, e.lon]);
const ways = new Map();
for (const e of osm.elements) if (e.type === 'way') ways.set(e.id, e);
const rels = osm.elements.filter((e) => e.type === 'relation');

const wayToPolyXZ = (w) => cleanPoly((w?.nodes || []).map((id) => nodes.get(id)).filter(Boolean).map(([la, lo]) => toXZ(la, lo)), 0.25);

// 1. Real Campus Boundary Polygons from OSM
const westBound = wayToPolyXZ(ways.get(259860583));
const midBound = wayToPolyXZ(ways.get(298734692));
const eastBound = wayToPolyXZ(ways.get(262614785));

function classifyCampus(cx, cz) {
  if (polyContains(westBound, cx, cz)) return 'west';
  if (polyContains(midBound, cx, cz)) return 'mid';
  if (polyContains(eastBound, cx, cz)) return 'east';
  return 'city';
}

// 2. Canonical OSM Way ID / Name Mapping (verified against Amap Satellite & vr.shouxi360!)
const OSM_WAY_CANON = new Map([
  // West Campus
  [259873139, { id: 'west_library', name: '西区图书馆', type: 'library', floors: 16, height_m: 54.0 }],
  [259864720, { id: 'west_student_center', name: '西区学生活动中心', type: 'civic', floors: 3, height_m: 13.5 }],
  [260057933, { id: 'skl_synchrotron', name: '国家同步辐射实验室大厅', type: 'lab', floors: 3, height_m: 16.0, restricted: true }],
  [259873143, { id: 'west_life_science', name: '生命科学实验楼', type: 'lab', floors: 6, height_m: 24.0 }],
  [259873145, { id: 'west_tech_building', name: '科技实验楼', type: 'lab', floors: 14, height_m: 50.0 }],
  [259862455, { id: 'west_canteen', name: '西区学生食堂', type: 'canteen', floors: 3, height_m: 12.0 }],
  [260067610, { id: 'west_li1', name: '力一楼', type: 'teaching', floors: 5, height_m: 19.0 }],
  [260067611, { id: 'west_li2', name: '力二楼', type: 'teaching', floors: 4, height_m: 15.5 }],
  [260067615, { id: 'west_li3', name: '力三楼', type: 'teaching', floors: 4, height_m: 15.5 }],
  [260067612, { id: 'west_li4', name: '力四楼', type: 'teaching', floors: 4, height_m: 15.5 }],
  [260059095, { id: 'west_dian1', name: '电一楼', type: 'teaching', floors: 3, height_m: 12.5 }],
  [260059094, { id: 'west_dian2', name: '电二楼', type: 'teaching', floors: 6, height_m: 22.5 }],
  [260059093, { id: 'west_dian3', name: '电三楼', type: 'teaching', floors: 8, height_m: 29.0 }],
  [259869064, { id: 'west_dian4', name: '电四楼', type: 'teaching', floors: 4, height_m: 16.0 }],
  // Mid Campus
  [865992829, { id: 'mid_dorm6', name: '中区学生公寓6号楼', type: 'dorm', floors: 11, height_m: 37.5, enterable: true, plan: 'mid_dorm6' }],
  [629526095, { id: 'mid_dorm5', name: '中区学生公寓5号楼', type: 'dorm', floors: 11, height_m: 37.5 }],
  [629526097, { id: 'mid_dorm4', name: '中区学生公寓4号楼', type: 'dorm', floors: 11, height_m: 37.5 }],
  [629526100, { id: 'mid_dorm2', name: '中区学生公寓2号楼', type: 'dorm', floors: 11, height_m: 37.5 }],
  [865992827, { id: 'dorm_mid', name: '中区学生公寓1号楼', type: 'dorm', floors: 11, height_m: 37.5 }],
  [865992828, { id: 'mid_dorm3', name: '中区学生公寓3号楼', type: 'dorm', floors: 11, height_m: 37.5 }],
  [1135310332, { id: 'mid_student_activity', name: '中区桃李苑学生活动中心', type: 'canteen', floors: 4, height_m: 16.5 }],
  [1135310333, { id: 'art', name: '艺术教学中心', type: 'teaching', floors: 3, height_m: 13.0, enterable: true, plan: 'art' }],
  [791098023, { id: 'mid_undergrad_school', name: '本科生院', type: 'civic', floors: 5, height_m: 19.0 }],
  [284161538, { id: 'skl_microscale', name: '理化科学实验中心', type: 'lab', floors: 10, height_m: 38.0, restricted: true }],
  // East Campus
  [265575551, { id: 'teach1', name: '第一教学楼', type: 'teaching', floors: 4, height_m: 17.5, enterable: true, plan: 'teach1' }],
  [271958257, { id: 'teach2', name: '第二教学楼', type: 'teaching', floors: 9, height_m: 34.0, enterable: true, plan: 'teach2' }],
  [265575547, { id: 'teach5', name: '第五教学楼', type: 'teaching', floors: 5, height_m: 20.5, enterable: true, plan: 'teach5' }],
  [284161541, { id: 'east_library', name: '东区图书馆', type: 'library', floors: 6, height_m: 24.5 }],
  [284161540, { id: 'east_old_library', name: '东区老图书馆', type: 'library', floors: 4, height_m: 17.5 }],
  [267646980, { id: 'east_water_report_hall', name: '水上报告厅', type: 'civic', floors: 2, height_m: 10.5 }],
  [271958271, { id: 'east_great_hall', name: '东区大礼堂', type: 'civic', floors: 3, height_m: 18.0 }],
  [271365634, { id: 'east_history_museum', name: '校史馆', type: 'civic', floors: 3, height_m: 14.5 }],
  [271365631, { id: 'east_admin218', name: '218 行政楼', type: 'civic', floors: 4, height_m: 16.0 }],
  [270537512, { id: 'east_teach_admin', name: '教学行政楼', type: 'civic', floors: 16, height_m: 63.8 }],
  [270537513, { id: 'east_management_science', name: '管理科学教学科研楼', type: 'teaching', floors: 16, height_m: 64.4 }],
  [686068242, { id: 'east_material_science_a', name: '物质科学教研A楼', type: 'lab', floors: 9, height_m: 36.0, restricted: true }],
  [686068854, { id: 'east_material_science_b', name: '物质科学教研B楼', type: 'lab', floors: 16, height_m: 60.0, restricted: true }],
  [686069052, { id: 'east_material_science_c', name: '物质科学教研C楼', type: 'lab', floors: 16, height_m: 60.0, restricted: true }],
  [267624861, { id: 'east_canteen', name: '东区学生活动中心与食堂', type: 'canteen', floors: 5, height_m: 19.0 }],
]);

// Skip raw OSM ways that are superseded by exact specialized builders (Teach 3 plans, Cafe1958, Mid Dorm podiums rebuilt in SignatureLandmarksBuilder)
const SKIP_OSM_WAYS = new Set([
  260224955, // Teach 3 AB -> replaced by exact aligned teach3a & teach3b from teach3_plans.json!
  260224953, // Teach 3 C  -> replaced by exact aligned teach3c from teach3_plans.json!
  268207470, // USTC1958   -> built in full detail by Cafe1958Builder at exact GPS coord!
  1135310370, // Mid Dorm 2#/4# podium -> rebuilt with walk-through colonnade arches in SignatureLandmarksBuilder!
  1135310373, // Mid Dorm 5#/6# podium -> rebuilt with walk-through colonnade arches in SignatureLandmarksBuilder!
]);

// 3. Register official teach3_plans.json onto REAL OSM Teach 3A/3B (way/260224955) & Teach 3C (way/260224953)
const osmT3AB = wayToPolyXZ(ways.get(260224955));
const osmT3C = wayToPolyXZ(ways.get(260224953));
const t3Orig = JSON.parse(fs.readFileSync(path.join(CACHE_DIR, 'teach3_plans_orig.json'), 'utf8'));

const oldAB0XZ = t3Orig.AB[0].outer.map(fromPx);
const oldAB_bb = polyBBox(oldAB0XZ);
const osmAB_bb = polyBBox(osmT3AB);
// Uniform similarity scale preserving exact 1:1 floorplan geometry & room proportions!
const t3Scale = Math.min(osmAB_bb.w / oldAB_bb.w, osmAB_bb.d / oldAB_bb.d); // ~0.805 -> matches real 128m x 97m!
const mapT3Pt = ([px, py]) => {
  const [ox, oz] = fromPx([px, py]);
  const nx = osmAB_bb.cx + (ox - oldAB_bb.cx) * t3Scale;
  const nz = osmAB_bb.cz + (oz - oldAB_bb.cz) * t3Scale;
  return toPx([nx, nz]);
};
const mapT3Floor = (fl) => ({
  ...fl,
  outer: fl.outer.map(mapT3Pt),
  rooms: (fl.rooms || []).map((r) => ({
    ...r,
    ...(r.p ? { p: r.p.map(mapT3Pt) } : {}),
    ...(r.poly ? { poly: r.poly.map(mapT3Pt) } : {}),
    ...(r.polygon ? { polygon: r.polygon.map(mapT3Pt) } : {}),
    ...(r.pts ? { pts: r.pts.map(mapT3Pt) } : {}),
  })),
  ...(fl.corridors ? { corridors: fl.corridors.map((c) => c.map(mapT3Pt)) } : {}),
  ...(fl.stairs ? { stairs: fl.stairs.map((s) => s.map(mapT3Pt)) } : {}),
  ...(fl.holes ? { holes: fl.holes.map((h) => h.map(mapT3Pt)) } : {}),
});
const mappedStairs = {};
for (const [k, v] of Object.entries(t3Orig.stairs || {})) {
  mappedStairs[k] = Array.isArray(v) && typeof v[0] === 'number' ? mapT3Pt(v) : v;
}
const newTeach3Plans = {
  ...t3Orig,
  AB: t3Orig.AB.map(mapT3Floor),
  C: t3Orig.C.map(mapT3Floor),
  A: t3Orig.A.map(mapT3Pt),
  B: t3Orig.B.map(mapT3Pt),
  stairs: mappedStairs,
};
fs.writeFileSync(path.join(OUT_DIR, 'teach3_plans.json'), JSON.stringify(newTeach3Plans));
console.log(`Registered teach3_plans.json onto real OSM Teach 3 (scale=${t3Scale.toFixed(4)}, OSM AB=${osmAB_bb.w.toFixed(0)}x${osmAB_bb.d.toFixed(0)}m, OSM C=${polyBBox(osmT3C).w.toFixed(0)}x${polyBBox(osmT3C).d.toFixed(0)}m)`);

// 4. Build Real OSM Roads & Arterial Polylines FIRST (so we can verify 0 building-on-road overlaps!)
const HIGHWAY_WIDTH = {
  motorway: 24,
  trunk: 22,
  trunk_link: 11,
  primary: 20,
  primary_link: 10,
  secondary: 16,
  secondary_link: 9,
  tertiary: 12,
  tertiary_link: 8,
  residential: 7.5,
  unclassified: 7.0,
  service: 5.5,
  living_street: 5.5,
  pedestrian: 5.0,
  cycleway: 3.6,
  footway: 3.0,
  path: 2.6,
  steps: 2.6,
};

const osmRoads = [];
for (const w of ways.values()) {
  const hw = w.tags?.highway;
  if (!hw || !(hw in HIGHWAY_WIDTH)) continue;
  const rawPts = (w.nodes || []).map((id) => nodes.get(id)).filter(Boolean).map(([la, lo]) => toXZ(la, lo));
  if (rawPts.length < 2) continue;
  const clippedSegs = clipPolylineToBox(rawPts, WORLD_MIN_X, WORLD_MAX_X, WORLD_MIN_Z, WORLD_MAX_Z);
  for (const pts of clippedSegs) {
    osmRoads.push({
      id: `osm_road_${w.id}`,
      name: w.tags.name || '',
      highway: hw,
      widthM: HIGHWAY_WIDTH[hw],
      isBridge: w.tags.bridge === 'yes' || w.tags.bridge === 'viaduct',
      isTunnel: w.tags.tunnel === 'yes',
      layer: Number(w.tags.layer || 0),
      points: pts,
    });
  }
}

// Extract exact real multi-point OSM polylines clipped to world box for every major arterial road & viaduct!
function extractRealWayPolyline(wayId, clipBox = [WORLD_MIN_X, WORLD_MAX_X, WORLD_MIN_Z, WORLD_MAX_Z]) {
  const w = ways.get(wayId);
  if (!w) return [];
  const pts = (w.nodes || []).map((id) => nodes.get(id)).filter(Boolean).map(([la, lo]) => toXZ(la, lo));
  const segs = clipPolylineToBox(pts, clipBox[0], clipBox[1], clipBox[2], clipBox[3]);
  return segs.sort((a, b) => b.length - a.length)[0] || [];
}

const JINZHAI_POLY = extractRealWayPolyline(568043837); // Full surface Jinzhai Rd centerline (curves gracefully between Mid & East!)
const JINZHAI_VIADUCT_POLY = extractRealWayPolyline(568043833); // Full elevated Jinzhai Viaduct centerline!
const HEZUOHUA_VIADUCT_POLY = extractRealWayPolyline(131892088); // West border Hezuohua Elevated Viaduct!
const HUANGSHAN_POLY = extractRealWayPolyline(513226020);
const FEIXI_POLY = extractRealWayPolyline(513242313);
const TAIHU_POLY = extractRealWayPolyline(513484685);
const SUSONG_POLY = extractRealWayPolyline(116854913);

const hsZ = (x) => Number((-502 - ((x + 500) * 34) / 1600).toFixed(2));

const majorCorridors = [
  { id: 'road_huangshan', name: '黄山路', points: HUANGSHAN_POLY, widthM: 22 },
  { id: 'road_hezuohua', name: '合作化南路', points: extractRealWayPolyline(131892068), widthM: 20 },
  { id: 'road_feixi', name: '肥西路', points: FEIXI_POLY, widthM: 16 },
  { id: 'road_jinzhai', name: '金寨路', points: JINZHAI_POLY, widthM: 22 },
  { id: 'road_taihu', name: '太湖路', points: TAIHU_POLY, widthM: 18 },
  { id: 'road_susong', name: '宿松路', points: SUSONG_POLY, widthM: 18 },
].filter((c) => c.points.length >= 2);

// Exact Jinzhai Underpass polyline from OSM way/264872429 (Mid 294,-191 -> East 420,-153, extended smoothly into Mid & East avenues!)
const underpassWay = ways.get(264872429);
const underpassRaw = (underpassWay?.nodes || []).map((id) => nodes.get(id)).filter(Boolean).map(([la, lo]) => toXZ(la, lo));
// Ensure West -> East direction (x increasing)
if (underpassRaw.length >= 2 && underpassRaw[0][0] > underpassRaw[underpassRaw.length - 1][0]) underpassRaw.reverse();
// Extend gentle entry ramps ~55m west into Mid Campus and ~45m east into East Campus (total ~235m)
const upStart = underpassRaw[0] || [294, -191];
const upEnd = underpassRaw[underpassRaw.length - 1] || [420, -153];
const upDx = upEnd[0] - upStart[0], upDz = upEnd[1] - upStart[1];
const upL = Math.hypot(upDx, upDz) || 1;
const upUx = upDx / upL, upUz = upDz / upL;
const underpassPoints = [
  [Number((upStart[0] - upUx * 58).toFixed(2)), Number((upStart[1] - upUz * 58).toFixed(2))],
  [Number((upStart[0] - upUx * 26).toFixed(2)), Number((upStart[1] - upUz * 26).toFixed(2))],
  ...underpassRaw.map(([x, z]) => [Number(x.toFixed(2)), Number(z.toFixed(2))]),
  [Number((upEnd[0] + upUx * 22).toFixed(2)), Number((upEnd[1] + upUz * 22).toFixed(2))],
  [Number((upEnd[0] + upUx * 44).toFixed(2)), Number((upEnd[1] + upUz * 44).toFixed(2))],
];

// 5. Collect All Real OSM + Overture Buildings
const buildings = [];
const usedIds = new Set();
const existingPolysXZ = []; // For Overture deduplication

function inferBuildingMeta(tags, campus, polyXZ) {
  const name = tags.name || tags['name:zh'] || '';
  const bTag = tags.building || 'yes';
  const lv = Number(tags['building:levels'] || 0);
  const bb = polyBBox(polyXZ);
  const area = Math.abs(polySignedArea(polyXZ));
  let type = 'other';
  if (bTag === 'dormitory' || name.includes('公寓') || name.includes('宿舍') || /^\d+#$/.test(name)) type = 'dorm';
  else if (name.includes('教学') || name.includes('教') || name.includes('力') || name.includes('电')) type = 'teaching';
  else if (name.includes('图书')) type = 'library';
  else if (name.includes('食堂') || name.includes('餐厅') || name.includes('桃李苑')) type = 'canteen';
  else if (name.includes('实验') || name.includes('科学') || name.includes('物理') || name.includes('化学') || name.includes('医学')) type = 'lab';
  else if (name.includes('体育') || name.includes('游泳') || name.includes('羽毛球') || name.includes('馆')) type = 'sports';
  else if (name.includes('行政') || name.includes('活动') || name.includes('礼堂') || name.includes('院')) type = 'civic';

  let floors = lv > 0 ? lv : type === 'dorm' ? 6 : type === 'teaching' ? 5 : type === 'lab' ? 5 : area > 2200 ? 6 : 4;
  if (campus === 'city') floors = lv > 0 ? lv : area > 1200 ? 12 : 7;
  const height_m = Number((tags.height ? parseFloat(tags.height) : floors * 3.55).toFixed(1));
  return { name: name || (campus === 'city' ? '合肥城区建筑' : `${campus.toUpperCase()} 校园建筑`), type, floors, height_m };
}

function overlapsMajorRoad(polyXZ) {
  for (const road of majorCorridors) {
    const halfW = road.widthM * 0.5;
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i], b = road.points[i + 1];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len, uz = dz / len, rx = -uz, rz = ux;
      for (const [px, pz] of polyXZ) {
        const along = (px - a[0]) * ux + (pz - a[1]) * uz;
        const across = (px - a[0]) * rx + (pz - a[1]) * rz;
        if (along >= 0 && along <= len && Math.abs(across) < halfW) return true;
      }
    }
  }
  return false;
}

// 5a. Insert registered Teach 3A / 3B / 3C first (exact official floorplans at exact real GPS!)
for (const [id, name, floors, height_m, rawPlanPoly] of [
  ['teach3a', '第三教学楼 A楼', 5, 19.2, newTeach3Plans.A],
  ['teach3b', '第三教学楼 B楼', 2, 7.8, newTeach3Plans.B],
  ['teach3c', '第三教学楼 C楼', 3, 12.0, newTeach3Plans.C[0].outer],
]) {
  const polyXZ = rawPlanPoly.map(fromPx);
  const bb = polyBBox(polyXZ);
  buildings.push({
    id,
    name,
    short: id.toUpperCase(),
    campus: 'west',
    type: 'teaching',
    polygon: rawPlanPoly,
    center: toPx([bb.cx, bb.cz]),
    floors,
    height_m,
    enterable: true,
    plan: id === 'teach3c' ? 'teach3c' : 'teach3a',
    door: 'S',
    map_color: '#ef8c6b',
  });
  usedIds.add(id);
  existingPolysXZ.push({ poly: polyXZ, bb });
}

// 5b. Add all OSM buildings inside our bounding box
let osmCounter = 0;
let westGradCanteenFound = false;
for (const w of ways.values()) {
  if (!w.tags?.building || SKIP_OSM_WAYS.has(w.id)) continue;
  const polyXZ = wayToPolyXZ(w);
  if (polyXZ.length < 3 || Math.abs(polySignedArea(polyXZ)) < 12) continue;
  const bb = polyBBox(polyXZ);
  if (bb.cx < WORLD_MIN_X || bb.cx > WORLD_MAX_X || bb.cz < WORLD_MIN_Z || bb.cz > WORLD_MAX_Z) continue;
  const campus = classifyCampus(bb.cx, bb.cz);
  const canon = OSM_WAY_CANON.get(w.id);

  // Skip city buildings outside campus that touch major arterial road centerlines; keep all canonical USTC buildings
  if (!canon && overlapsMajorRoad(polyXZ)) continue;

  let id = canon?.id;
  if (!id && w.tags.name === '西区研究生食堂' && !westGradCanteenFound) {
    id = 'west_student_canteen';
    westGradCanteenFound = true;
  }
  if (!id) {
    id = `${campus}_osm_${w.id}_${osmCounter++}`;
  }
  if (usedIds.has(id)) continue;

  const inferred = inferBuildingMeta(w.tags, campus, polyXZ);
  buildings.push({
    id,
    name: canon?.name ?? inferred.name,
    short: canon?.name ?? inferred.name,
    campus,
    type: canon?.type ?? inferred.type,
    polygon: polyXZ.map(toPx),
    center: toPx([bb.cx, bb.cz]),
    floors: canon?.floors ?? inferred.floors,
    height_m: canon?.height_m ?? inferred.height_m,
    enterable: Boolean(canon?.enterable),
    restricted: Boolean(canon?.restricted),
    plan: canon?.plan ?? null,
    door: 'S',
    map_color: canon?.enterable ? '#ef8c6b' : canon?.restricted ? '#9aa5b5' : '#e6d8c5',
  });
  usedIds.add(id);
  existingPolysXZ.push({ poly: polyXZ, bb });
}

// 5c. Merge Overture Maps Satellite Buildings (fills missing Mid Campus Gym, Swim Hall, Training Hall, & surrounding buildings!)
const overtureBlds = loadOrExtractOverture();
// First, match Mid Campus Sports Complex buildings from Overture (verified against amap_mid_satellite.png!)
// Mid Gym: largest Overture building around (cx=79, cz=-115, w=44, d=62)
// Mid Swim Hall: Overture building around (cx=83, cz=-165, w=52, d=32)
// Mid Training Hall: satellite-verified dome/hall directly west of Gym around (cx=20, cz=-118)
const pickClosestOverture = (tx, tz, maxDist = 35, minArea = 400) => {
  let best = null, bestD = maxDist;
  for (const ov of overtureBlds) {
    const area = Math.abs(polySignedArea(ov.polygon));
    if (area < minArea) continue;
    const [cx, cz] = polyCentroid(ov.polygon);
    const d = Math.hypot(cx - tx, cz - tz);
    if (d < bestD) { bestD = d; best = ov; }
  }
  return best;
};

const ovUsed = new Set();
const gymOv = pickClosestOverture(79, -115, 35, 1000);
const gymPolyXZ = gymOv ? gymOv.polygon : rectPoly(79, -115, 46, 58);
if (gymOv) ovUsed.add(gymOv.id);

const swimOv = pickClosestOverture(83, -165, 30, 600);
const swimPolyXZ = swimOv ? swimOv.polygon : rectPoly(83, -165, 52, 32);
if (swimOv) ovUsed.add(swimOv.id);

// Mid Training Hall (satellite-verified circular-domed hall directly west of Gym & south of basketball/tennis courts!)
const trainPolyXZ = rectPoly(18, -114, 48, 42);

for (const spec of [
  { id: 'gym', name: '中区体育馆', type: 'sports', floors: 3, height_m: 17.5, enterable: true, plan: 'gym', poly: gymPolyXZ },
  { id: 'swim', name: '中区游泳馆', type: 'sports', floors: 2, height_m: 13.0, enterable: false, plan: null, poly: swimPolyXZ },
  { id: 'mid_training_hall', name: '中区综合训练馆', type: 'sports', floors: 2, height_m: 15.0, enterable: false, plan: null, poly: trainPolyXZ },
]) {
  if (usedIds.has(spec.id)) continue;
  const bb = polyBBox(spec.poly);
  buildings.push({
    id: spec.id,
    name: spec.name,
    short: spec.name,
    campus: 'mid',
    type: spec.type,
    polygon: spec.poly.map(toPx),
    center: toPx([bb.cx, bb.cz]),
    floors: spec.floors,
    height_m: spec.height_m,
    enterable: spec.enterable,
    restricted: false,
    plan: spec.plan,
    door: 'N',
    map_color: spec.enterable ? '#ef8c6b' : '#c6d8dc',
  });
  usedIds.add(spec.id);
  existingPolysXZ.push({ poly: spec.poly, bb });
}

// Add remaining non-overlapping Overture satellite buildings across East/Mid/West + surrounding Hefei city!
let ovAddedCampus = 0, ovAddedCity = 0;
for (const ov of overtureBlds) {
  if (ovUsed.has(ov.id)) continue;
  const polyXZ = ov.polygon;
  const bb = polyBBox(polyXZ);
  const area = Math.abs(polySignedArea(polyXZ));
  if (area < 65) continue;
  if (overlapsMajorRoad(polyXZ)) continue;

  // Check overlap against existing OSM/canonical buildings (skip duplicates!)
  const overlapsExisting = existingPolysXZ.some(({ poly, bb: ebb }) => {
    if (bb.maxx < ebb.minx - 1.5 || bb.minx > ebb.maxx + 1.5 || bb.maxz < ebb.minz - 1.5 || bb.minz > ebb.maxz + 1.5) return false;
    if (polyContains(poly, bb.cx, bb.cz) || polyContains(polyXZ, ebb.cx, ebb.cz)) return true;
    return polyXZ.some(([px, pz]) => polyContains(poly, px, pz));
  });
  if (overlapsExisting) continue;

  const campus = classifyCampus(bb.cx, bb.cz);
  // Keep Mid Campus open lawns/courts & AI hill clear of spurious small Overture artifacts
  if (campus === 'mid' && bb.cz > -210 && bb.cx > -45 && bb.cx < 155) continue;
  if (campus === 'mid' && bb.cx > 230 && bb.cz > -240) continue; // Keep AI@USTC hill & Jinzhai Underpass ramp clear!

  const floors = ov.num_floors || (campus === 'city' ? (area > 1100 ? 14 : 7) : area > 1200 ? 6 : 4);
  const height_m = Number((ov.height || floors * 3.5).toFixed(1));
  const id = `${campus}_ov_${ovAddedCampus + ovAddedCity}`;
  buildings.push({
    id,
    name: campus === 'city' ? '合肥周边建筑' : `${campus.toUpperCase()} 卫星实测建筑`,
    short: campus === 'city' ? '周边建筑' : '校园建筑',
    campus,
    type: campus === 'city' ? 'city' : 'other',
    polygon: polyXZ.map(toPx),
    center: toPx([bb.cx, bb.cz]),
    floors,
    height_m,
    enterable: false,
    restricted: false,
    plan: null,
    door: 'S',
    map_color: '#d8d0c4',
  });
  existingPolysXZ.push({ poly: polyXZ, bb });
  if (campus === 'city') ovAddedCity++;
  else ovAddedCampus++;
}

// Ensure every required ID exists (fallback safety for west_student_canteen if OSM name differed)
if (!usedIds.has('west_student_canteen')) {
  const wc = buildings.find((b) => b.id === 'west_canteen');
  if (wc) {
    const cbb = polyBBox(wc.polygon.map(fromPx));
    const polyXZ = rectPoly(cbb.cx + 48, cbb.cz, 34, 24);
    buildings.push({
      id: 'west_student_canteen',
      name: '西区研究生食堂',
      short: '西区研食',
      campus: 'west',
      type: 'canteen',
      polygon: polyXZ.map(toPx),
      center: toPx([cbb.cx + 48, cbb.cz]),
      floors: 2,
      height_m: 9.0,
      enterable: false,
      restricted: false,
      plan: null,
      door: 'S',
      map_color: '#f7dec2',
    });
  }
}

// 6. Real OSM Water Bodies (Yexi Lake + Island + Twin Yanjing Ponds + Water Report Hall Pond + West Ponds)
const water = [];
const yexiRel = rels.find((r) => r.id === 3497574);
let yexiIslandXZ = null;
if (yexiRel) {
  const outerM = yexiRel.members.find((m) => m.role === 'outer');
  const innerM = yexiRel.members.find((m) => m.role === 'inner');
  if (outerM) {
    const outerXZ = wayToPolyXZ(ways.get(outerM.ref));
    water.push({ id: 'water_yexi', name: '也西湖', type: 'lake', polygon: outerXZ.map(toPx), center: toPx(polyCentroid(outerXZ)) });
  }
  if (innerM) {
    yexiIslandXZ = wayToPolyXZ(ways.get(innerM.ref));
  }
}
for (const w of ways.values()) {
  if (!(w.tags?.natural === 'water' || w.tags?.water || w.tags?.waterway === 'riverbank')) continue;
  if (w.id === 260256366 || w.id === 260257562) continue;
  const polyXZ = wayToPolyXZ(w);
  if (polyXZ.length < 3 || Math.abs(polySignedArea(polyXZ)) < 25) continue;
  const bb = polyBBox(polyXZ);
  if (bb.cx < WORLD_MIN_X || bb.cx > WORLD_MAX_X || bb.cz < WORLD_MIN_Z || bb.cz > WORLD_MAX_Z) continue;
  water.push({
    id: `water_${w.id}`,
    name: w.tags.name || '校园水景',
    type: 'pond',
    polygon: polyXZ.map(toPx),
    center: toPx([bb.cx, bb.cz]),
  });
}
// Add East Water Report Hall reflecting pool & East twin basin of 眼镜湖 (verified on amap_east_north_satellite.png!)
const wrHall = buildings.find((b) => b.id === 'east_water_report_hall');
if (wrHall) {
  const wbb = polyBBox(wrHall.polygon.map(fromPx));
  const poolXZ = rectPoly(wbb.cx, wbb.cz, wbb.w + 22, wbb.d + 20);
  water.push({
    id: 'water_report_hall_pond',
    name: '水上报告厅水池',
    type: 'pond',
    polygon: poolXZ.map(toPx),
    center: toPx([wbb.cx, wbb.cz]),
  });
}
// Second eastern twin basin of 眼镜湖 (east of 玉泉北路 around x=626, z=-308)
const yanjingEastXZ = rectPoly(630, -308, 42, 46);
water.push({
  id: 'water_yanjing_east',
  name: '眼镜湖（东湖）',
  type: 'pond',
  polygon: yanjingEastXZ.map(toPx),
  center: toPx([630, -308]),
});

// 7. Real OSM Sports Fields (West Track = field_2, East Track = field_3, plus all real courts!)
const fields = [];
const westTrackWay = ways.get(259869887) || ways.get(367584042);
if (westTrackWay) {
  const pXZ = wayToPolyXZ(westTrackWay);
  fields.push({ id: 'field_2', name: '西区田径运动场', type: 'track', polygon: pXZ.map(toPx), center: toPx(polyCentroid(pXZ)) });
}
const eastSoccerWay = ways.get(1502386124);
if (eastSoccerWay) {
  const sbb = polyBBox(wayToPolyXZ(eastSoccerWay));
  // Full 8-lane track enclosure surrounding real OSM soccer pitch
  const eastTrackXZ = rectPoly(sbb.cx, sbb.cz, Math.max(106, sbb.w + 28), Math.max(176, sbb.d + 64));
  fields.push({ id: 'field_3', name: '东区田径运动场', type: 'track', polygon: eastTrackXZ.map(toPx), center: toPx([sbb.cx, sbb.cz]) });
}
const courtSpecs = [];
for (const w of ways.values()) {
  if (w.tags?.leisure !== 'pitch') continue;
  if (w.id === 259869887 || w.id === 259869888 || w.id === 1502386124) continue;
  const sport = w.tags.sport || '';
  if (!['basketball', 'tennis', 'volleyball', 'soccer'].includes(sport)) continue;
  const polyXZ = wayToPolyXZ(w);
  if (polyXZ.length < 3) continue;
  const bb = polyBBox(polyXZ);
  const campus = classifyCampus(bb.cx, bb.cz);
  if (campus === 'city') continue;
  fields.push({
    id: `field_${w.id}`,
    name: w.tags.name || `${sport}_court`,
    type: sport,
    polygon: polyXZ.map(toPx),
    center: toPx([bb.cx, bb.cz]),
  });
  courtSpecs.push({ id: `court_${w.id}`, campus, sport, polygon: polyXZ });
}

// 8. Real Plazas (郭沫若广场 between Teach 1 & Old Lib + 严济慈广场 north of Teach 3A)
const plaza = [];
const guoWay = [...ways.values()].find((w) => w.tags?.name === '郭沫若广场');
if (guoWay) {
  const pXZ = wayToPolyXZ(guoWay);
  plaza.push({ id: 'plaza_guomoruo', name: '郭沫若广场', type: 'plaza', polygon: pXZ.map(toPx), center: toPx(polyCentroid(pXZ)) });
} else {
  const t1 = buildings.find((b) => b.id === 'teach1');
  const oldL = buildings.find((b) => b.id === 'east_old_library');
  if (t1 && oldL) {
    const b1 = polyBBox(t1.polygon.map(fromPx)), b2 = polyBBox(oldL.polygon.map(fromPx));
    const cx = (b1.cx + b2.cx) * 0.5, cz = (b1.maxz + b2.minz) * 0.5;
    const pXZ = rectPoly(cx, cz, 86, Math.max(60, Math.abs(b2.minz - b1.maxz) - 18));
    plaza.push({ id: 'plaza_guomoruo', name: '郭沫若广场', type: 'plaza', polygon: pXZ.map(toPx), center: toPx([cx, cz]) });
  }
}

// 8b. Extract ALL Real OSM Campus Lawns, Gardens, Parks & Woods (157 manicured green zones!)
const lawns = [];
for (const w of ways.values()) {
  const t = w.tags || {};
  const isWood = t.natural === 'wood' || t.landuse === 'forest';
  const isGarden = t.leisure === 'garden' || t.leisure === 'park';
  const isGrass = t.landuse === 'grass' || t.landuse === 'meadow' || t.natural === 'grassland';
  if (!isWood && !isGarden && !isGrass) continue;
  const polyXZ = wayToPolyXZ(w);
  if (polyXZ.length < 3 || Math.abs(polySignedArea(polyXZ)) < 20) continue;
  const bb = polyBBox(polyXZ);
  const campus = classifyCampus(bb.cx, bb.cz);
  if (campus === 'city') continue;
  lawns.push({
    id: `lawn_${w.id}`,
    name: t.name || (isWood ? '校园林地' : isGarden ? '校园花园' : '校园草坪'),
    type: isWood ? 'wood' : isGarden ? 'garden' : 'grass',
    campus,
    polygon: polyXZ.map(toPx),
    center: toPx(polyCentroid(polyXZ)),
  });
}

// 9. Extract Exact Real GPS Landmarks Metadata (Gates, Cafe1958, AI Hill, Yexi Island, Viaduct, Underpass!)
const cafeWay = ways.get(268207470);
const cafeCenter = cafeWay ? polyCentroid(wayToPolyXZ(cafeWay)) : [569.5, -163.5];

const nodeXZ = (id, fallback) => {
  const n = nodes.get(id);
  return n ? toXZ(n[0], n[1]).map((v) => Number(v.toFixed(2))) : fallback;
};

const gatesMeta = [
  { id: 'east_north', name: '东区黄山路北门', campus: 'east', pos: nodeXZ(2755623225, [702, -493]), angle: 0 },
  { id: 'east_west', name: '东区金寨路西大门', campus: 'east', pos: nodeXZ(6430325308, [403, -127]), angle: Math.PI / 2 - 0.36 },
  { id: 'east_se', name: '东区太湖路东南门', campus: 'east', pos: nodeXZ(6430302670, [759, 471]), angle: Math.PI - 0.08 },
  { id: 'mid_north', name: '中区黄山路北门', campus: 'mid', pos: [95, hsZ(95) + 18], angle: 0 },
  { id: 'mid_west', name: '中区肥西路西门', campus: 'mid', pos: nodeXZ(5923842436, [-248, -199]), angle: Math.PI / 2 - 0.12 },
  { id: 'west_north', name: '西区黄山路北门', campus: 'west', pos: [-559, -456], angle: 0 },
  { id: 'west_east', name: '西区肥西路东门', campus: 'west', pos: nodeXZ(3313383434, [-273, -201]), angle: -Math.PI / 2 - 0.12 },
];
const oldNorthGatePos = nodeXZ(2705289540, [596, -413]);

// Real AI@USTC Hill & Pavilion site (verified on amap_mid_satellite.png: western edge of Jinzhai Viaduct, north of underpass, ~x=285, z=-255)
const aiHillCenter = [285, -242];
const aiHillPolyXZ = rectPoly(aiHillCenter[0], aiHillCenter[1], 36, 24, -0.34);

// Convert major road polylines to ribbon polygons for legacy roadPolys consumers (tree/prop avoidance!)
const roads = majorCorridors.map((c) => {
  const left = [], right = [];
  const hw = c.widthM * 0.5;
  for (let i = 0; i < c.points.length; i++) {
    const prev = c.points[Math.max(0, i - 1)];
    const next = c.points[Math.min(c.points.length - 1, i + 1)];
    const dx = next[0] - prev[0], dz = next[1] - prev[1];
    const L = Math.hypot(dx, dz) || 1;
    const rx = (-dz / L) * hw, rz = (dx / L) * hw;
    left.push([c.points[i][0] - rx, c.points[i][1] - rz]);
    right.push([c.points[i][0] + rx, c.points[i][1] + rz]);
  }
  const polyXZ = [...left, ...right.reverse()];
  return { id: c.id, name: c.name, type: 'road', polygon: polyXZ.map(toPx), center: toPx(polyCentroid(polyXZ)) };
});

// 10. Save public/data/campus_map.json & public/data/osm_roads.json
const campusMap = {
  meta: {
    source: 'OpenStreetMap + Overture Maps 2026-11-18.0 + Amap Satellite (Real 1:1 GPS Meters)',
    coordinate_system: 'real_gps_meters_in_px_wrapper',
    origin_latlon: [LAT0, LON0],
    image_size: [1574, 1280],
    scale_m_per_px: METERS_PER_PX,
    yexi_island_center: yexiIslandXZ ? polyCentroid(yexiIslandXZ).map((v) => Number(v.toFixed(2))) : [-665.4, -279.8],
    yexi_island_poly: yexiIslandXZ || rectPoly(-665.4, -279.8, 34, 24),
    cafe1958_center: cafeCenter.map((v) => Number(v.toFixed(2))),
    ai_hill_center: aiHillCenter,
    ai_hill_poly: aiHillPolyXZ,
    jinzhai_viaduct: { points: JINZHAI_VIADUCT_POLY, widthM: 18.4, deckY: 10.6 },
    hezuohua_viaduct: { points: HEZUOHUA_VIADUCT_POLY, widthM: 15.6, deckY: 9.8 },
    jinzhai_underpass: { points: underpassPoints, widthM: 14.5 },
    gates: gatesMeta,
    old_north_gate: { pos: oldNorthGatePos, angle: 0 },
    campus_bounds: { west: westBound, mid: midBound, east: eastBound },
    courts: courtSpecs,
  },
  world_size_m: [Math.round(1574 * METERS_PER_PX), Math.round(1280 * METERS_PER_PX)],
  scale_m_per_px: METERS_PER_PX,
  buildings,
  water,
  fields,
  roads,
  lawns,
  plaza,
  labels: [],
};

fs.writeFileSync(path.join(OUT_DIR, 'campus_map.json'), JSON.stringify(campusMap));
fs.writeFileSync(
  path.join(OUT_DIR, 'osm_roads.json'),
  JSON.stringify({
    meta: { source: 'OpenStreetMap', majorCorridors, jinzhai_viaduct: campusMap.meta.jinzhai_viaduct, underpass: campusMap.meta.jinzhai_underpass },
    roads: osmRoads,
  }),
);

// 11. Summary & Self-Verification Report
const emw = buildings.filter((b) => b.campus === 'east' || b.campus === 'mid' || b.campus === 'west');
const city = buildings.filter((b) => b.campus === 'city');
const roadHits = emw.filter((b) => overlapsMajorRoad(b.polygon.map(fromPx))).map((b) => b.id);
console.log('=== REAL GIS CAMPUS BUILD COMPLETE ===');
console.log({
  totalBuildings: buildings.length,
  eastBuildings: emw.filter((b) => b.campus === 'east').length,
  midBuildings: emw.filter((b) => b.campus === 'mid').length,
  westBuildings: emw.filter((b) => b.campus === 'west').length,
  cityBuildings: city.length,
  overtureCampusAdded: ovAddedCampus,
  overtureCityAdded: ovAddedCity,
  waterPolys: water.length,
  fields: fields.length,
  courts: courtSpecs.length,
  osmRoadSegments: osmRoads.length,
  majorRoadOverlapsOnEMW: roadHits,
});
