import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const srcHtml = process.argv[2] || 'd:/Download/膜游戏51.html';
const rootDir = process.cwd();
const legacySrcDir = path.join(rootDir, 'legacy', 'src');
const dataDir = path.join(rootDir, 'public', 'data');
const texDir = path.join(rootDir, 'public', 'textures');
const framesDir = path.join(texDir, 'membrane_frames');

for (const dir of [legacySrcDir, dataDir, texDir, framesDir]) {
  fs.mkdirSync(dir, { recursive: true });
}

if (!fs.existsSync(srcHtml)) {
  console.error(`Source HTML not found: ${srcHtml}`);
  process.exit(1);
}

const html = fs.readFileSync(srcHtml, 'utf8');

// Extract stylesheet
const styleMatch = html.match(/<style[^>]*>([\s\S]*?)<\/style>/i);
if (styleMatch) {
  fs.writeFileSync(path.join(rootDir, 'legacy', 'style.css'), styleMatch[1].trim() + '\n', 'utf8');
}

// Split JS modules marked by <!-- ==== filename.js ==== -->
const parts = html.split(/<!-- ==== ([^=]+) ==== -->/);
const mods = {};
let modCount = 0;

for (let i = 1; i < parts.length; i += 2) {
  const name = parts[i].trim();
  const block = parts[i + 1] || '';
  const sm = block.match(/<script[^>]*>([\s\S]*?)<\/script>/i);
  const code = sm ? sm[1] : block;
  mods[name] = code;
  fs.writeFileSync(path.join(legacySrcDir, name), code.trim() + '\n', 'utf8');
  modCount++;
}

// Execute pure data modules in an isolated VM context
const sandbox = { window: { G: {} } };
sandbox.G = sandbox.window.G;
const dataModules = [
  '00a_data.js',
  '03a_blue_roads.js',
  '03a_east_axes.js',
  '03h_landdata.js',
  '03l_west_grade.js',
  '03u_teach3_data.js',
  '03z_facade_refs.js',
];

for (const modName of dataModules) {
  if (!mods[modName]) {
    console.warn(`Warning: missing module ${modName}`);
    continue;
  }
  vm.runInNewContext(mods[modName], sandbox);
}

const G = sandbox.window.G;

function writeJson(filename, obj) {
  if (obj === undefined) return;
  const out = path.join(dataDir, filename);
  fs.writeFileSync(out, JSON.stringify(obj), 'utf8');
  const sizeKb = (fs.statSync(out).size / 1024).toFixed(1);
  console.log(`  wrote public/data/${filename} (${sizeKb} KB)`);
}

function writeDataUri(outPath, uri) {
  if (typeof uri !== 'string') return;
  const m = uri.match(/^data:[^;]+;base64,(.+)$/);
  if (!m) return;
  fs.writeFileSync(outPath, Buffer.from(m[1], 'base64'));
}

console.log(`Extracted ${modCount} legacy JS modules to legacy/src/`);

writeJson('campus_map.json', G.GAME_MAP);
writeJson('floorplans.json', G.GAME_PLANS);
writeJson('teach3_plans.json', G.TEACH3_PLANS);
writeJson('blue_roads.json', G.BLUE_ROADS);
writeJson('east_axes.json', G.EAST_AXES);
writeJson('west_grade.json', G.WEST_GRADE);
writeJson('facade_refs.json', G.FACADE_REFS);
writeJson('land_map.json', G.LAND_MAP);

if (G.GAME_GROUND) {
  const groundPath = path.join(texDir, 'campus_ground.jpg');
  writeDataUri(groundPath, G.GAME_GROUND);
  console.log(`  wrote public/textures/campus_ground.jpg (${(fs.statSync(groundPath).size / 1024).toFixed(1)} KB)`);
}

if (Array.isArray(G.MEMBRANE_REF_FRAMES)) {
  G.MEMBRANE_REF_FRAMES.forEach((uri, idx) => {
    const fn = `frame_${String(idx).padStart(2, '0')}.png`;
    writeDataUri(path.join(framesDir, fn), uri);
  });
  console.log(`  wrote ${G.MEMBRANE_REF_FRAMES.length} membrane reference frames to public/textures/membrane_frames/`);
}

// Print helpful schema summary
console.log('\n=== EXTRACTED DATA SUMMARY ===');
if (G.GAME_MAP) {
  console.log('GAME_MAP keys:', Object.keys(G.GAME_MAP));
  for (const [k, v] of Object.entries(G.GAME_MAP)) {
    if (Array.isArray(v)) {
      console.log(`  ${k}: Array(${v.length}) sample=${JSON.stringify(v[0]).slice(0, 160)}`);
    }
  }
}
if (G.GAME_PLANS?.plans) {
  console.log('GAME_PLANS:', Object.entries(G.GAME_PLANS.plans).map(([k, v]) => `${k}(${v.name}, ${v.floors?.length}F)`).join(', '));
}
if (G.TEACH3_PLANS) {
  console.log('TEACH3_PLANS:', Object.entries(G.TEACH3_PLANS).map(([k, v]) => `${k}:${v.length}F`).join(', '));
}
if (G.GAME_MAP?.buildings) {
  const keyB = G.GAME_MAP.buildings.filter(b =>
    /教|宿舍|号楼|体育|艺|图书馆|1958|咖啡/.test(b.name || '') ||
    /teach|dorm|gym|art|lib|cafe|mid_/.test(b.id || '')
  );
  console.log(`\nKey buildings (${keyB.length}):`);
  for (const b of keyB) {
    console.log(`  id=${b.id} | name=${b.name} | campus=${b.campus} | type=${b.type} | floors=${b.floors} | h=${b.height} | pts=${b.polygon?.length || b.poly?.length || b.pts?.length || 0}`);
  }
}
