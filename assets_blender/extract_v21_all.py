"""
USTC V21 Full-Campus Real-Architecture Extractor for mol-game
============================================================
Extracts ALL 3 USTC campuses (West + Mid + East: ~260 real-architecture buildings,
all V7-V21 bespoke landmarks/gates/plazas/pavilions/statues/bus-station/grandstand,
plus ALL 8 enterable-building exterior shells & 3D calligraphy gate signage) from
D:/Download/USTC_V21_Project/V21/USTC_FourSeasons_V21.blend into Draco-compressed
glTF 2.0 (.glb) packs, editable .blend archives, and public/data/v21_manifest.json.

Run via Blender 5.2+:
  blender -b --factory-startup --disable-autoexec D:/Download/USTC_V21_Project/V21/USTC_FourSeasons_V21.blend -P assets_blender/extract_v21_all.py
"""

import os
import re
import json
import math
import time
import bpy
import bmesh
from mathutils import Vector, Matrix

# ---------------------------------------------------------------------------
# Paths & Coordinate Affine Fit (verified across 197 exact OSM buildings)
# ---------------------------------------------------------------------------
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
GLB_OUT_DIR = os.path.join(REPO_ROOT, 'public', 'models', 'v21')
BLEND_OUT_DIR = os.path.join(REPO_ROOT, 'assets_blender', 'blend', 'v21')
MANIFEST_PATH = os.path.join(REPO_ROOT, 'public', 'data', 'v21_manifest.json')
CAMPUS_MAP_PATH = os.path.join(REPO_ROOT, 'public', 'data', 'campus_map.json')

os.makedirs(GLB_OUT_DIR, exist_ok=True)
os.makedirs(BLEND_OUT_DIR, exist_ok=True)

# Affine fit: V21 Blender (X East, Y North) -> mol-game Three.js (X East, Z South)
AFFINE_AX = 0.999094
AFFINE_BX = -18.901
AFFINE_AZ = 1.000091
AFFINE_BZ = -0.035

def v21_to_mol_xz(vx: float, vy: float):
    return (AFFINE_AX * vx + AFFINE_BX, AFFINE_AZ * (-vy) + AFFINE_BZ)

# ---------------------------------------------------------------------------
# Load mol-game campus_map.json for 1-to-1 OSM/spatial building ID matching
# ---------------------------------------------------------------------------
with open(CAMPUS_MAP_PATH, 'r', encoding='utf-8') as f:
    CAMPUS_MAP = json.load(f)

SCALE_M_PER_PX = CAMPUS_MAP['scale_m_per_px']
CANON_MAP = {
    'west_teach3a': 'teach3a',
    'west_teach3b': 'teach3b',
    'west_teach3c': 'teach3c',
    'mid_gym': 'gym',
    'mid_art_center': 'art',
    'mid_swim_hall': 'swim',
}

MOL_BUILDINGS = []
MOL_BY_OSM = {}
for raw in CAMPUS_MAP['buildings']:
    if (raw.get('campus') or '').lower() == 'city':
        continue
    poly = raw.get('polygon') or []
    if len(poly) < 3:
        continue
    xs = [(p[0] - 787.0) * SCALE_M_PER_PX for p in poly]
    zs = [(p[1] - 640.0) * SCALE_M_PER_PX for p in poly]
    bid = CANON_MAP.get(raw['id'], raw['id'])
    osm_m = re.search(r'_osm_(\d+)_', raw['id'])
    entry = {
        'id': bid,
        'mapId': raw['id'],
        'name': raw.get('name') or raw.get('short') or bid,
        'campus': (raw.get('campus') or '').lower(),
        'osm_id': osm_m.group(1) if osm_m else None,
        'cx': (min(xs) + max(xs)) * 0.5,
        'cz': (min(zs) + max(zs)) * 0.5,
        'w': max(xs) - min(xs),
        'd': max(zs) - min(zs),
        'enterable': bool(raw.get('enterable', False)),
    }
    MOL_BUILDINGS.append(entry)
    if entry['osm_id']:
        MOL_BY_OSM[entry['osm_id']] = entry

def match_mol_building(v21_name: str, mol_x: float, mol_z: float):
    osm_m = re.search(r'(?:OSM|校核)\s*(\d+)', v21_name)
    osm_id = osm_m.group(1) if osm_m else None
    if osm_id and osm_id in MOL_BY_OSM:
        return MOL_BY_OSM[osm_id]['id']
    # Explicit semantic overrides for key landmarks whose mol-game ID has no OSM number
    name_map = [
        ('西区图书馆', 'west_library'),
        ('西区活动中心', 'west_student_center'),
        ('国家同步辐射实验室大厅', 'skl_synchrotron'),
        ('生命科学学院', 'west_life_science'),
        ('西区学生食堂', 'west_canteen'),
        ('科技实验楼', 'west_tech_building'),
        ('东区图书馆', 'east_library'),
        ('207 楼', 'east_old_library'),
        ('水上报告厅', 'east_water_report_hall'),
        ('校史馆', 'east_history_museum'),
        ('218 行政楼', 'east_admin218'),
        ('教学行政楼', 'east_teach_admin'),
        ('管理科学教学科研楼', 'east_management_science'),
        ('物质科学教研A楼', 'east_material_science_a'),
        ('物质科学教研B楼', 'east_material_science_b'),
        ('物质科学教研C楼', 'east_material_science_c'),
        ('东区大礼堂', 'east_great_hall'),
        ('第一教学楼', 'teach1'),
        ('第二教学楼', 'teach2'),
        ('第五教学楼', 'teach5'),
        ('中区学生公寓1号楼', 'dorm_mid'),
        ('中区学生公寓2号楼', 'mid_dorm2'),
        ('中区学生公寓3号楼', 'mid_dorm3'),
        ('中区学生公寓4号楼', 'mid_dorm4'),
        ('中区学生公寓5号楼', 'mid_dorm5'),
        ('中区学生公寓6号楼', 'mid_dorm6'),
        ('学生生活服务中心', 'mid_student_activity'),
        ('游泳馆', 'swim'),
        ('艺术教学中心', 'art'),
    ]
    for kw, mid in name_map:
        if kw in v21_name:
            return mid
    # Spatial nearest fallback (< 22m)
    best_id = None
    best_d = 22.0
    for mb in MOL_BUILDINGS:
        d = math.hypot(mb['cx'] - mol_x, mb['cz'] - mol_z)
        if d < best_d:
            best_d = d
            best_id = mb['id']
    return best_id

# ---------------------------------------------------------------------------
# Cycles Shader Graph -> Clean Anime-Friendly PBR Material Evaluator
# ---------------------------------------------------------------------------
IMG_AVG_CACHE = {}

def get_image_avg_rgb(img):
    if not img:
        return (0.55, 0.53, 0.50)
    if img.name in IMG_AVG_CACHE:
        return IMG_AVG_CACHE[img.name]
    try:
        # Fast strided sample of packed image pixels
        px = img.pixels
        n = len(px)
        if n >= 4:
            step = max(4, (n // 4 // 256) * 4)
            r = g = b = cnt = 0.0
            for i in range(0, n - 3, step):
                r += px[i]
                g += px[i + 1]
                b += px[i + 2]
                cnt += 1.0
            if cnt > 0:
                avg = (r / cnt, g / cnt, b / cnt)
                IMG_AVG_CACHE[img.name] = avg
                return avg
    except Exception:
        pass
    IMG_AVG_CACHE[img.name] = (0.55, 0.53, 0.50)
    return (0.55, 0.53, 0.50)

def blend_rgb(c1, c2, fac, mode='MIX'):
    fac = max(0.0, min(1.0, fac))
    if mode == 'MULTIPLY':
        out = (c1[0] * c2[0], c1[1] * c2[1], c1[2] * c2[2])
        return tuple(c1[i] * (1.0 - fac) + out[i] * fac for i in range(3))
    elif mode == 'ADD':
        return tuple(min(1.0, c1[i] + c2[i] * fac) for i in range(3))
    elif mode == 'SCREEN':
        out = tuple(1.0 - (1.0 - c1[i]) * (1.0 - c2[i]) for i in range(3))
        return tuple(c1[i] * (1.0 - fac) + out[i] * fac for i in range(3))
    elif mode == 'OVERLAY':
        out = tuple(2 * c1[i] * c2[i] if c1[i] < 0.5 else 1.0 - 2 * (1.0 - c1[i]) * (1.0 - c2[i]) for i in range(3))
        return tuple(c1[i] * (1.0 - fac) + out[i] * fac for i in range(3))
    else:
        return tuple(c1[i] * (1.0 - fac) + c2[i] * fac for i in range(3))

def eval_float_socket(sock, depth=0):
    if depth > 12 or sock is None:
        return 0.5
    if not sock.is_linked:
        dv = getattr(sock, 'default_value', 0.5)
        if hasattr(dv, '__len__'):
            return float(dv[0])
        return float(dv)
    node = sock.links[0].from_node
    if node.type == 'VALUE':
        return float(node.outputs[0].default_value)
    if node.type == 'MATH':
        a = eval_float_socket(node.inputs[0], depth + 1)
        b = eval_float_socket(node.inputs[1], depth + 1) if len(node.inputs) > 1 else 0.0
        op = node.operation
        if op == 'ADD': return a + b
        if op == 'SUBTRACT': return a - b
        if op == 'MULTIPLY': return a * b
        if op == 'DIVIDE': return a / b if abs(b) > 1e-6 else a
        if op == 'MINIMUM': return min(a, b)
        if op == 'MAXIMUM': return max(a, b)
        return a
    if node.type == 'MAP_RANGE':
        v = eval_float_socket(node.inputs[0], depth + 1)
        fmin = eval_float_socket(node.inputs[1], depth + 1)
        fmax = eval_float_socket(node.inputs[2], depth + 1)
        tmin = eval_float_socket(node.inputs[3], depth + 1)
        tmax = eval_float_socket(node.inputs[4], depth + 1)
        t = (v - fmin) / (fmax - fmin) if abs(fmax - fmin) > 1e-6 else 0.5
        if node.clamp:
            t = max(0.0, min(1.0, t))
        return tmin + t * (tmax - tmin)
    if node.type == 'CLAMP':
        v = eval_float_socket(node.inputs[0], depth + 1)
        lo = eval_float_socket(node.inputs[1], depth + 1)
        hi = eval_float_socket(node.inputs[2], depth + 1)
        return max(lo, min(hi, v))
    if node.type in ('TEX_NOISE', 'TEX_VORONOI', 'TEX_WAVE', 'TEX_MUSGRAVE', 'TEX_BRICK', 'AMBIENT_OCCLUSION', 'NEW_GEOMETRY'):
        return 0.5
    return 0.5

def eval_color_socket(sock, depth=0):
    if depth > 14 or sock is None:
        return (0.62, 0.60, 0.56)
    if not sock.is_linked:
        dv = getattr(sock, 'default_value', None)
        if dv is not None and hasattr(dv, '__len__') and len(dv) >= 3:
            return (float(dv[0]), float(dv[1]), float(dv[2]))
        return (0.62, 0.60, 0.56)
    link = sock.links[0]
    node = link.from_node
    nt = node.type

    if nt == 'RGB':
        c = node.outputs[0].default_value
        return (float(c[0]), float(c[1]), float(c[2]))

    if nt == 'VALTORGB':
        cr = node.color_ramp
        # Evaluate slightly above midpoint (typical noise average on bright sunlit side)
        c = cr.evaluate(0.58)
        return (float(c[0]), float(c[1]), float(c[2]))

    if nt == 'TEX_IMAGE':
        return get_image_avg_rgb(node.image)

    if nt == 'TEX_BRICK':
        c1 = eval_color_socket(node.inputs.get('Color1'), depth + 1)
        c2 = eval_color_socket(node.inputs.get('Color2'), depth + 1)
        m = eval_color_socket(node.inputs.get('Mortar'), depth + 1)
        brick = blend_rgb(c1, c2, 0.5, 'MIX')
        return blend_rgb(brick, m, 0.12, 'MIX')

    if nt == 'MIX_RGB':
        fac = eval_float_socket(node.inputs[0], depth + 1)
        c1 = eval_color_socket(node.inputs[1], depth + 1)
        c2 = eval_color_socket(node.inputs[2], depth + 1)
        return blend_rgb(c1, c2, fac, node.blend_type)

    if nt == 'MIX' and node.data_type == 'RGBA':
        fac = eval_float_socket(node.inputs[0], depth + 1)
        c1 = eval_color_socket(node.inputs[6], depth + 1)
        c2 = eval_color_socket(node.inputs[7], depth + 1)
        return blend_rgb(c1, c2, fac, node.blend_type)

    if nt == 'HUE_SAT':
        c = eval_color_socket(node.inputs.get('Color'), depth + 1)
        val = eval_float_socket(node.inputs.get('Value'), depth + 1)
        sat = eval_float_socket(node.inputs.get('Saturation'), depth + 1)
        lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
        return tuple(max(0.0, min(1.0, (lum + (c[i] - lum) * sat) * val)) for i in range(3))

    if nt == 'BRIGHTCONTRAST':
        c = eval_color_socket(node.inputs.get('Color'), depth + 1)
        br = eval_float_socket(node.inputs.get('Bright'), depth + 1)
        return tuple(max(0.0, min(1.0, c[i] + br)) for i in range(3))

    if nt == 'GAMMA':
        c = eval_color_socket(node.inputs.get('Color'), depth + 1)
        g = max(0.1, eval_float_socket(node.inputs.get('Gamma'), depth + 1))
        return tuple(max(0.0, min(1.0, pow(max(0.0, c[i]), g))) for i in range(3))

    if nt == 'GROUP':
        # Pass through V12 / 四时 shader node groups directly to their albedo color input
        for k in ('颜色', '涂层', 'Color', 'Base Color', 'Albedo'):
            inp = node.inputs.get(k)
            if inp is not None:
                return eval_color_socket(inp, depth + 1)
        for inp in node.inputs:
            if inp.type == 'RGBA':
                return eval_color_socket(inp, depth + 1)

    if nt == 'AMBIENT_OCCLUSION':
        return eval_color_socket(node.inputs.get('Color'), depth + 1)

    # Fallback: first color input
    for inp in node.inputs:
        if inp.type == 'RGBA':
            return eval_color_socket(inp, depth + 1)
    return (0.62, 0.60, 0.56)

def extract_material_params(mat):
    """Evaluate a V21 Cycles material at summer frame into clean glTF Principled params."""
    name = mat.name if mat else 'default'
    lname = name.lower()
    is_glass = any(k in lname for k in ('glass', 'window', '窗', '玻', '幕墙', '水', 'water', 'skylight', '采光'))
    is_metal = any(k in lname for k in ('metal', 'steel', 'bronze', 'copper', 'gold', '金', '铜', '铁', '钢', '铝', '栏'))
    is_brick = any(k in lname for k in ('brick', 'masonry', 'terra', '砖', '陶', '红墙'))
    is_emissive = any(k in lname for k in ('灯', '光', 'lamp', 'glow', 'emiss', '招牌', '字面', '金字'))

    rgb = (0.62, 0.60, 0.56)
    rough = 0.72
    metal = 0.0
    alpha = 1.0
    emissive = (0.0, 0.0, 0.0)
    em_strength = 0.0

    if mat and mat.node_tree:
        nodes = mat.node_tree.nodes
        if any(n.type == 'GROUP' and n.node_tree and '窗玻璃' in n.node_tree.name for n in nodes):
            is_glass = True
        bsdf = next((n for n in nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if bsdf:
            rgb = eval_color_socket(bsdf.inputs.get('Base Color'))
            rough = eval_float_socket(bsdf.inputs.get('Roughness'))
            metal = eval_float_socket(bsdf.inputs.get('Metallic'))
            alpha = eval_float_socket(bsdf.inputs.get('Alpha'))
            tr_inp = bsdf.inputs.get('Transmission Weight') or bsdf.inputs.get('Transmission')
            if tr_inp and eval_float_socket(tr_inp) > 0.12:
                is_glass = True
            em_inp = bsdf.inputs.get('Emission Color') or bsdf.inputs.get('Emission')
            em_str_inp = bsdf.inputs.get('Emission Strength')
            if em_str_inp:
                es = eval_float_socket(em_str_inp)
                if es > 0.08 and em_inp:
                    emissive = eval_color_socket(em_inp)
                    em_strength = min(0.8, es * 0.25)
        else:
            em_node = next((n for n in nodes if n.type == 'EMISSION'), None)
            if em_node:
                rgb = eval_color_socket(em_node.inputs.get('Color'))
                emissive = rgb
                em_strength = 0.45
            gl_node = next((n for n in nodes if n.type == 'BSDF_GLASS'), None)
            if gl_node:
                rgb = eval_color_socket(gl_node.inputs.get('Color'))
                is_glass = True

    # Clamp & apply subtle anime daylight lift so overcast Cycles dark albedos pop cleanly in cel-shading
    rgb = tuple(max(0.0, min(1.0, c)) for c in rgb)
    if is_glass:
        # Clean anime sky-blue tinted glass
        rgb = (
            min(0.65, max(0.18, rgb[0] * 0.7 + 0.14)),
            min(0.80, max(0.32, rgb[1] * 0.7 + 0.26)),
            min(0.92, max(0.45, rgb[2] * 0.7 + 0.36)),
        )
        alpha = 0.62
        rough = 0.18
    else:
        # Gentle lift for overly dark Cycles walls/bronze (preserving deep accents/creases)
        lum = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
        if lum > 0.025 and lum < 0.45:
            boost = 1.18
            rgb = tuple(min(0.96, c * boost + 0.015) for c in rgb)
        if is_emissive and em_strength < 0.05 and ('金' in lname or '字' in lname):
            emissive = rgb
            em_strength = 0.22
        alpha = 1.0 if alpha > 0.88 else max(0.35, alpha)

    if is_metal and metal < 0.2:
        metal = 0.35

    # Quantize to compact material key so shared materials batch cleanly in StaticBatcher (~100-140 total mats!)
    qrgb = tuple(round(c * 14) / 14.0 for c in rgb)
    qrough = round(rough * 4) / 4.0
    qmetal = round(metal * 3) / 3.0
    qem = round(em_strength * 3) / 3.0
    tag = 'glass' if is_glass else ('brick' if is_brick else ('metal' if is_metal else 'wall'))
    key = (tag, qrgb, qrough, qmetal, round(alpha, 2), qem)
    return key, {
        'tag': tag,
        'rgb': qrgb,
        'rough': qrough,
        'metal': qmetal,
        'alpha': alpha,
        'emissive': emissive,
        'em_strength': qem,
    }

CLEAN_MAT_CACHE = {}

def get_or_create_clean_mat(src_mat):
    key, p = extract_material_params(src_mat)
    if key in CLEAN_MAT_CACHE:
        return CLEAN_MAT_CACHE[key]
    idx = len(CLEAN_MAT_CACHE)
    mname = f"v21_{p['tag']}_{idx:03d}"
    m = bpy.data.materials.new(name=mname)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.inputs['Base Color'].default_value = (p['rgb'][0], p['rgb'][1], p['rgb'][2], 1.0)
    bsdf.inputs['Roughness'].default_value = p['rough']
    bsdf.inputs['Metallic'].default_value = p['metal']
    bsdf.inputs['Alpha'].default_value = p['alpha']
    if p['em_strength'] > 0.01:
        if 'Emission Color' in bsdf.inputs:
            bsdf.inputs['Emission Color'].default_value = (p['emissive'][0], p['emissive'][1], p['emissive'][2], 1.0)
        if 'Emission Strength' in bsdf.inputs:
            bsdf.inputs['Emission Strength'].default_value = p['em_strength']
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    if p['alpha'] < 0.99:
        m.blend_method = 'BLEND' if hasattr(m, 'blend_method') else 'HASHED'
    CLEAN_MAT_CACHE[key] = m
    return m

# ---------------------------------------------------------------------------
# Geometry Processing Helpers
# ---------------------------------------------------------------------------
RAIN_MAT_NAMES = {'科大  |  runoff', '科大  |  runsoft'}

def bake_clean_mesh_copy(src_obj, target_faces=None, x_clip=None, apply_non_gn_mods=True, allow_collapse=False):
    """
    Create a standalone cleaned mesh object in world space from src_obj:
    - Strips rain-streak faces (runoff/runsoft)
    - Applies non-GN modifiers (Bevel/Solidify/etc.)
    - Optional X-plane clip in V21 world coords: ('gt', x_val) or ('le', x_val)
    - Replaces Cycles materials with evaluated clean Principled materials
    - Optional face-count decimation preserving material boundaries & silhouettes
    """
    # Temporarily disable GN modifiers (rain/sign-front/season) so evaluated mesh stays clean
    disabled_mods = []
    for mod in src_obj.modifiers:
        if mod.type == 'NODES' or not apply_non_gn_mods:
            if mod.show_viewport:
                mod.show_viewport = False
                disabled_mods.append(mod)

    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = src_obj.evaluated_get(depsgraph)
    try:
        mesh = bpy.data.meshes.new_from_object(eval_obj, preserve_all_data_layers=False, depsgraph=depsgraph)
    finally:
        for mod in disabled_mods:
            mod.show_viewport = True

    # Bake world transform into vertices
    mesh.transform(src_obj.matrix_world)

    # Identify rain-streak material indices
    rain_indices = set()
    for i, m in enumerate(mesh.materials):
        if m and (m.name in RAIN_MAT_NAMES or 'runoff' in m.name.lower() or 'runsoft' in m.name.lower()):
            rain_indices.add(i)

    bm = bmesh.new()
    bm.from_mesh(mesh)

    # Remove rain faces and optional x_clip faces
    del_faces = []
    for f in bm.faces:
        if f.material_index in rain_indices:
            del_faces.append(f)
            continue
        if x_clip is not None:
            cx = f.calc_center_median().x
            if x_clip[0] == 'gt' and cx <= x_clip[1]:
                del_faces.append(f)
            elif x_clip[0] == 'le' and cx > x_clip[1]:
                del_faces.append(f)
    if del_faces:
        bmesh.ops.delete(bm, geom=del_faces, context='FACES')

    if len(bm.faces) == 0:
        bm.free()
        bpy.data.meshes.remove(mesh)
        return None

    # Weld tiny duplicate vertices (tight tolerance so sharp architecture stays crisp)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002)
    # The west entrance has eight single-surface glass panels. Give just these
    # panels an underside for the game's front-face-only glass material.
    if src_obj.name == '西图19 | 雨棚 · 折弧夹层玻璃与钢肋':
        glass = mesh.materials.find('西图19 · 雨棚·夹层玻璃')
        panels = [f for f in bm.faces if f.material_index == glass]
        if len(panels) != 8:
            raise ValueError(f'Unexpected west library canopy: {len(panels)} panels')
        bm.normal_update()
        bmesh.ops.solidify(bm, geom=panels, thickness=0.018)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()

    # Remap materials to clean deduplicated Principled materials & compact slots.
    # CRITICAL: capture remapped polygon material indices BEFORE mesh.materials.clear()
    # because Blender's materials.clear() resets every polygon's material_index to 0!
    old_mats = list(mesh.materials)
    clean_slot_map = {}
    new_mats = []
    slot_remap = {}
    for idx, om in enumerate(old_mats):
        if idx in rain_indices:
            slot_remap[idx] = 0
            continue
        cm = get_or_create_clean_mat(om)
        if cm.name not in clean_slot_map:
            clean_slot_map[cm.name] = len(new_mats)
            new_mats.append(cm)
        slot_remap[idx] = clean_slot_map[cm.name]

    if not new_mats:
        cm = get_or_create_clean_mat(None)
        new_mats = [cm]

    remapped_indices = [slot_remap.get(p.material_index, 0) for p in mesh.polygons]
    mesh.materials.clear()
    for cm in new_mats:
        mesh.materials.append(cm)
    if remapped_indices:
        mesh.polygons.foreach_set('material_index', remapped_indices)

    # Drop unnecessary UV / color / custom layers? Keep 1 UV layer if present for ModelLoader bump maps, strip extras
    while len(mesh.uv_layers) > 1:
        mesh.uv_layers.remove(mesh.uv_layers[-1])
    for ca in list(mesh.color_attributes):
        mesh.color_attributes.remove(ca)
    mesh.validate(clean_customdata=False)

    obj = bpy.data.objects.new(src_obj.name, mesh)
    if target_faces:
        decimate_mesh_object(obj, target_faces, allow_collapse=allow_collapse)
    return obj

def decimate_mesh_object(obj, target_faces, allow_collapse=False):
    """
    Decimate an already-cleaned mesh object in-place while preserving ALL material slots & valid topology.
    For architectural buildings (allow_collapse=False), ONLY uses planar dissolve (delimit MATERIAL+SHARP)
    so inner window backings NEVER pull through outer glass panes and cause Z-fighting!
    """
    cur_faces = len(obj.data.polygons)
    if not target_faces or cur_faces <= target_faces * 1.15:
        obj.data.validate(clean_customdata=False)
        return
    bpy.context.scene.collection.objects.link(obj)
    try:
        # Pass 1: Planar dissolve merges coplanar wall faces while strictly preserving material & sharp boundaries
        if cur_faces > target_faces * 1.2:
            d1 = obj.modifiers.new('PlanarClean', 'DECIMATE')
            d1.decimate_type = 'DISSOLVE'
            d1.angle_limit = math.radians(2.5)
            d1.delimit = {'MATERIAL', 'SHARP'}
            dg = bpy.context.evaluated_depsgraph_get()
            m2 = bpy.data.meshes.new_from_object(obj.evaluated_get(dg), depsgraph=dg)
            m2.validate(clean_customdata=False)
            old_m = obj.data
            obj.data = m2
            bpy.data.meshes.remove(old_m)
            obj.modifiers.remove(d1)
            cur_faces = len(obj.data.polygons)

        # Pass 2: Collapse decimate ONLY for organic/sculpted meshes (statues, curved pavilion tiles)
        if allow_collapse and cur_faces > target_faces * 1.15:
            ratio = max(0.12, min(0.95, target_faces / float(cur_faces)))
            d2 = obj.modifiers.new('CollapseClean', 'DECIMATE')
            d2.decimate_type = 'COLLAPSE'
            d2.ratio = ratio
            d2.use_collapse_triangulate = False
            dg = bpy.context.evaluated_depsgraph_get()
            m3 = bpy.data.meshes.new_from_object(obj.evaluated_get(dg), depsgraph=dg)
            m3.validate(clean_customdata=False)
            old_m = obj.data
            obj.data = m3
            bpy.data.meshes.remove(old_m)
            obj.modifiers.remove(d2)
    finally:
        bpy.context.scene.collection.objects.unlink(obj)

def world_bbox_of_objects(objs):
    minx = miny = minz = 1e18
    maxx = maxy = maxz = -1e18
    for o in objs:
        for v in o.data.vertices:
            co = o.matrix_world @ v.co
            if co.x < minx: minx = co.x
            if co.x > maxx: maxx = co.x
            if co.y < miny: miny = co.y
            if co.y > maxy: maxy = co.y
            if co.z < minz: minz = co.z
            if co.z > maxz: maxz = co.z
    return (minx, maxx, miny, maxy, minz, maxz)

def join_objects(objs, name):
    """Merge a list of cleaned world-space mesh objects into one single mesh object."""
    if not objs:
        return None
    if len(objs) == 1:
        objs[0].name = name
        return objs[0]
    tmp_col = bpy.data.collections.new('__tmp_join__')
    bpy.context.scene.collection.children.link(tmp_col)
    for o in objs:
        tmp_col.objects.link(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = name
    tmp_col.objects.unlink(joined)
    bpy.context.scene.collection.children.unlink(tmp_col)
    bpy.data.collections.remove(tmp_col)
    return joined

def recenter_object_to_local_origin(obj, cx=None, cy=None, z0=None):
    """Shift mesh vertices so object local origin sits at (cx, cy, z0) in V21 space."""
    minx, maxx, miny, maxy, minz, maxz = world_bbox_of_objects([obj])
    if cx is None: cx = (minx + maxx) * 0.5
    if cy is None: cy = (miny + maxy) * 0.5
    if z0 is None: z0 = minz
    t = Matrix.Translation(Vector((-cx, -cy, -z0)))
    obj.data.transform(t)
    obj.location = (0.0, 0.0, 0.0)
    obj.rotation_euler = (0.0, 0.0, 0.0)
    obj.scale = (1.0, 1.0, 1.0)
    return {
        'v21_center': [round(cx, 2), round(cy, 2)],
        'v21_z0': round(z0, 2),
        'mol_xz': [round(v, 2) for v in v21_to_mol_xz(cx, cy)],
        'size': [round(maxx - minx, 2), round(maxz - minz, 2), round(maxy - miny, 2)],  # Three.js (W, H, D)
        'faces': len(obj.data.polygons),
    }

def export_pack(pack_id, objs, manifest_entries):
    """Export list of prepared objects into public/models/v21/<pack_id>.glb & assets_blender/blend/v21/<pack_id>.blend."""
    if not objs:
        print(f"[SKIP] Empty pack {pack_id}")
        return None
    glb_path = os.path.join(GLB_OUT_DIR, f"{pack_id}.glb")
    blend_path = os.path.join(BLEND_OUT_DIR, f"{pack_id}.blend")

    # Link into a temporary clean collection and select only these objects
    tmp_col = bpy.data.collections.new(f"__export_{pack_id}__")
    bpy.context.scene.collection.children.link(tmp_col)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        tmp_col.objects.link(o)
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]

    # Export Draco-compressed glTF 2.0 binary (.glb)
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format='GLB',
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_texcoords=True,
        export_materials='EXPORT',
        export_animations=False,
        export_cameras=False,
        export_lights=False,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=16,
        export_draco_normal_quantization=12,
        export_draco_texcoord_quantization=12,
    )

    # Archive clean editable .blend (only these datablocks!) via libraries.write
    datablocks = set(objs)
    for o in objs:
        if o.data:
            datablocks.add(o.data)
            for m in o.data.materials:
                if m:
                    datablocks.add(m)
    bpy.data.libraries.write(blend_path, datablocks, compress=True)

    # Clean up temp objects & collection from current memory
    for o in objs:
        tmp_col.objects.unlink(o)
        mesh = o.data
        bpy.data.objects.remove(o)
        if mesh and mesh.users == 0:
            bpy.data.meshes.remove(mesh)
    bpy.context.scene.collection.children.unlink(tmp_col)
    bpy.data.collections.remove(tmp_col)

    glb_kb = os.path.getsize(glb_path) / 1024.0
    blend_kb = os.path.getsize(blend_path) / 1024.0
    total_faces = sum(e['faces'] for e in manifest_entries)
    print(f"[PACK] {pack_id:28s} | nodes={len(objs):3d} | faces={total_faces:7,d} | glb={glb_kb:7.1f} KB | blend={blend_kb:7.1f} KB")
    return {
        'id': pack_id,
        'url': f"/models/v21/{pack_id}.glb",
        'glb_kb': round(glb_kb, 1),
        'faces': total_faces,
        'nodes': manifest_entries,
    }

def collect_meshes_from_cols(col_names, exclude_substrings=()):
    out = []
    seen = set()
    for cname in col_names:
        c = bpy.data.collections.get(cname)
        if not c:
            continue
        for o in c.objects:
            if o.name in seen or o.type != 'MESH' or not o.data or len(o.data.polygons) == 0:
                continue
            if o.hide_render or o.hide_viewport:
                continue
            if any(ex in o.name for ex in exclude_substrings):
                continue
            if any(m.type == 'NODES' and m.node_group and '阵列' in m.node_group.name for m in o.modifiers):
                continue
            seen.add(o.name)
            out.append(o)
    return out

def get_objs_by_names(names):
    out = []
    for n in names:
        o = bpy.data.objects.get(n)
        if o and o.type == 'MESH' and o.data and len(o.data.polygons) > 0:
            out.append(o)
    return out

# ---------------------------------------------------------------------------
# MAIN EXTRACTION PIPELINE
# ---------------------------------------------------------------------------
t0 = time.time()
bpy.context.scene.frame_set(993)  # Crisp summer daylight frame (zero snow!)
print("=== STARTING FULL USTC V21 EXTRACTION (Frame 993) ===")

manifest = {
    'version': 'V21',
    'affine': {'ax': AFFINE_AX, 'bx': AFFINE_BX, 'az': AFFINE_AZ, 'bz': AFFINE_BZ},
    'packs': {},
    'replaced_mol_ids': [],
    'enterable_shells': {},
}
replaced_ids = set()

def extract_single_hero_pack(pack_id, src_objs, target_faces_per_obj=None, total_target_faces=None, mol_id=None, kind='landmark', extra_replaces=(), x_clip=None, node_name=None):
    cleaned = []
    for so in src_objs:
        co = bake_clean_mesh_copy(so, target_faces=target_faces_per_obj, x_clip=x_clip)
        if co:
            cleaned.append(co)
    if not cleaned:
        return
    merged = join_objects(cleaned, node_name or pack_id)
    if total_target_faces:
        decimate_mesh_object(merged, total_target_faces)
    merged.data.validate(clean_customdata=False)
    info = recenter_object_to_local_origin(merged)
    info['nodeName'] = merged.name
    info['kind'] = kind
    info['molId'] = mol_id
    if mol_id:
        replaced_ids.add(mol_id)
    for rid in extra_replaces:
        replaced_ids.add(rid)
    pack_info = export_pack(pack_id, [merged], [info])
    if pack_info:
        manifest['packs'][pack_id] = pack_info

# ===========================================================================
# 1. BESPOKE V7-V21 LANDMARKS, GATES, PLAZAS, PAVILIONS & GRANDSTAND (10 packs)
# ===========================================================================
# 1a. East Sports Field Grandstand & Bleachers (V21 — strip flat track-overlapping paving slab)
extract_single_hero_pack(
    'v21_east_grandstand',
    collect_meshes_from_cols(
        ['01 | 有顶主席台', '02 | 南侧露天看台 · 靠体育教学部', '03 | 北侧露天看台 · 靠北弯道'],
        exclude_substrings=('冬 |', '两翼 |', '收口铺地'),
    ),
    total_target_faces=22000,
    mol_id='east_osm_267624862_64',
    kind='landmark',
)

# 1b. West Campus Yexi Lake 1958 Cafe / Academic Exchange Space + Lakeside Deck (V11/V19/V20)
extract_single_hero_pack(
    'v21_west_cafe1958',
    get_objs_by_names(['学术交流空间  ·  校核 1135360042']) +
    collect_meshes_from_cols(
        ['01 | 藤花 · 窗灯 · 露台', 'V20 | 1958 · 临湖水院及二层平台', '02 | 湖岸驳岸、桥面与入口', '03 | 东圆高岸与折角踏步'],
        exclude_substrings=('字稿', '字面', '青色包边'),
    ),
    target_faces_per_obj=6000,
    total_target_faces=24000,
    mol_id='west_osm_1135360042_277',
    kind='landmark',
)

# 1c. West Campus Jici Road Shuttle Bus Station (V20)
extract_single_hero_pack(
    'v21_west_bus_station',
    collect_meshes_from_cols(['V20 | 也西湖 · 济慈路西区校车站']),
    total_target_faces=8500,
    kind='landmark',
)

# 1d. East Campus Main West Gate + 40th Anniv Monument + Walls + Barriers + Calligraphy (strip road-paint & flat paving)
extract_single_hero_pack(
    'v21_east_main_gate',
    get_objs_by_names(['中科大东区正门  ·  OSM 298813543', '中 国 科 学 技 术 大 学']) +
    collect_meshes_from_cols(
        ['01 | 南北两段围墙与铁艺栏杆', '02 | 四十周年题词纪念碑 · 西向', '03 | 前庭 · 弧形铺装与卧石', '01 | 金寨路 · 东区大西门前坡与分流栏'],
        exclude_substrings=('香樟', '植被', '小乔木', '矮篱', '细草', '堆坡', '旧漆线', '排水箅', '拼缝石铺地'),
    ),
    total_target_faces=18000,
    mol_id='east_osm_298813543_157',
    kind='gate',
)

# 1e. Mid Campus Feixi Road West Gate + Guard Booth (strip flat road-overlapping brick paving)
extract_single_hero_pack(
    'v21_mid_west_gate',
    collect_meshes_from_cols(
        ['V20 | 肥西路 · 中区西门及街角', 'V11 | 中区西门实景'],
        exclude_substrings=('树下入口', '路口南侧', '三角区树木', '街景 · 入校', '非机动车', '透水砖'),
    ),
    total_target_faces=9000,
    kind='gate',
)

# 1f. West Campus Feixi Road East Gate + Copper Calligraphy (V13)
extract_single_hero_pack(
    'v21_west_east_gate',
    collect_meshes_from_cols(
        ['V13 | 肥西路与西区东门'],
        exclude_substrings=('槽郢路', '禁停黄网格', '方形井盖', '通行口石槛'),
    ),
    total_target_faces=4500,
    kind='gate',
)

# 1g. East Campus Guo Moruo Plaza (Bronze Statue + Pedestal + Plaque + Pool + 3 Flagpoles + Flowerbeds; strip flat ground slab!)
gmr_statue_obj = bpy.data.objects.get('04 · 郭沫若像  ·  静态铜材造型')
gmr_cleaned = []
if gmr_statue_obj:
    co = bake_clean_mesh_copy(gmr_statue_obj, target_faces=6000, allow_collapse=True)
    if co:
        gmr_cleaned.append(co)
for o in collect_meshes_from_cols(['郭沫若广场'], exclude_substrings=('郭沫若像  ·  静态铜材造型', '01 · 铺装与分格')) + get_objs_by_names(['郭 沫 若 像', '邓小平题']):
    co = bake_clean_mesh_copy(o, target_faces=3000)
    if co:
        gmr_cleaned.append(co)
if gmr_cleaned:
    gmr_merged = join_objects(gmr_cleaned, 'v21_guomoruo_plaza')
    gmr_info = recenter_object_to_local_origin(gmr_merged)
    gmr_info['nodeName'] = 'v21_guomoruo_plaza'
    gmr_info['kind'] = 'plaza'
    gmr_info['molId'] = 'plaza_guomoruo'
    manifest['packs']['v21_guomoruo_plaza'] = export_pack('v21_guomoruo_plaza', [gmr_merged], [gmr_info])

# 1h. Pavilions & Bridges (Multi-node: Yexi Pavilion, Yexi Wood Bridge, Glasses Lake Yijian Pavilion)
def yexi_wood_railings(hardware):
    """The railings are part of the campus-wide path mesh, separate from the planks and fittings."""
    paths = bpy.data.objects['栈桥与亲水步道']
    wood = paths.data.materials.find('科大  |  wood')
    bm = bmesh.new()
    bm.from_mesh(paths.data)
    bm.transform(paths.matrix_world)
    # Clip to this bridge in source coordinates. Omit the path deck at Z=2.98
    # but keep the bottom caps of the posts embedded in it at Z=2.91.
    def is_railing(face):
        x, y, z = face.calc_center_median()
        return (face.material_index == wood and -678.34 < x < -654.34 and 252.39 < y < 272.62
                and (z > 3 or abs(z - 2.91) < 0.001))

    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not is_railing(f)], context='FACES')
    tops = [f.calc_center_median() for f in bm.faces if len(f.verts) == 6 and f.normal.z > 0.99]
    metal = hardware.data.materials.find('科大  |  gunmetal')
    caps = [hardware.matrix_world @ f.center for f in hardware.data.polygons
            if f.material_index == metal and f.normal.z > 0.99]
    # The two shore-end caps have no posts in V21. Match the other hexagonal posts.
    for cap in caps:
        if not any((cap - top).xy.length < 0.01 for top in tops):
            matrix = Matrix.Translation((cap.x, cap.y, 3.43)) @ Matrix.Rotation(math.pi / 6, 4, 'Z')
            bmesh.ops.create_cone(bm, segments=6, radius1=0.064, radius2=0.064, depth=1.04,
                                  cap_ends=True, matrix=matrix)
    if len(caps) != 40 or len(bm.faces) != 40 * 8 + 38 * 6:
        raise ValueError('Unexpected Yexi bridge posts or handrails')
    mesh = bpy.data.meshes.new('Yexi wood railings')
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(get_or_create_clean_mat(paths.data.materials[wood]))
    return bpy.data.objects.new('Yexi wood railings', mesh)

pav_nodes = []
pav_entries = []
for nid, onames, tf in [
    ('yexi_pavilion_v21', ['一心亭 · 也西湖'], 5500),
    ('yexi_bridge_v21', ['西区 · 也西湖 | 木栈桥 · 横铺板与栏杆五金'], 4500),
    ('yijian_pavilion_v21', ['一鉴亭 · 眼镜湖'], 5500),
]:
    sources = get_objs_by_names(onames)
    c_objs = [bake_clean_mesh_copy(o, target_faces=tf, allow_collapse=True) for o in sources]
    c_objs = [x for x in c_objs if x]
    if c_objs:
        if nid == 'yexi_bridge_v21':
            c_objs.append(yexi_wood_railings(sources[0]))
        j = join_objects(c_objs, nid)
        inf = recenter_object_to_local_origin(j)
        inf['nodeName'] = nid
        inf['kind'] = 'pavilion'
        inf['molId'] = None
        pav_nodes.append(j)
        pav_entries.append(inf)
if pav_nodes:
    manifest['packs']['v21_pavilions_lakes'] = export_pack('v21_pavilions_lakes', pav_nodes, pav_entries)

# 1i. Two library inscriptions consist of editable curves, one gold face
# and one bronze backing per character. Their mesh frames are collected separately.
def library_inscription(name):
    collection = bpy.data.collections[name + ' · 正门题字']
    curves = [o for o in collection.objects if o.type == 'CURVE' and not o.hide_render and not o.hide_viewport]
    if len(curves) != 6:
        raise ValueError(f'{name}: expected six inscription layers, found {len(curves)}')
    return curves

# Keep the complete V19 south entrance, including the paved forecourt.
extract_single_hero_pack(
    'v21_west_library_plaza',
    get_objs_by_names(['西区图书馆  ·  OSM 259873139', '西区图书馆 · 字架']) +
    collect_meshes_from_cols(['V19 | 西图南门 · 门厅、石坪与两侧花坛']) +
    library_inscription('西区图书馆'),
    target_faces_per_obj=14000,
    total_target_faces=22000,
    mol_id='west_library',
    kind='landmark',
)

# 1j. Mid Campus Sports Complex (Training Hall West half + Swim Hall + V7 dome/skylight + V8 2F ring deck + V11 court fences;
#     exclude V19 south slope retaining wall & paving which floated across mol-game's flat south road and clipped trees!)
ms_objs = []
gym_src = bpy.data.objects.get('综合体育馆  ·  OSM 865992830')
if gym_src:
    tr_half = bake_clean_mesh_copy(gym_src, target_faces=5000, x_clip=('le', 62.0))
    if tr_half:
        ms_objs.append(tr_half)
for so in (
    get_objs_by_names(['游泳馆  ·  OSM 1135310367']) +
    collect_meshes_from_cols(
        ['V7  |  近景构造 · 栈桥与场馆', 'V8 | 中区体育中心 · 二层平台与三馆衔接', 'V11 | 中区篮球场 · 外围挡球网'],
        exclude_substrings=('木栈桥', '红色折边屋面', '综合馆 · 西门折板'),
    )
):
    co = bake_clean_mesh_copy(so, target_faces=6000)
    if co:
        ms_objs.append(co)
if ms_objs:
    ms_merged = join_objects(ms_objs, 'v21_mid_sports_complex')
    decimate_mesh_object(ms_merged, 22000)
    ms_merged.data.validate(clean_customdata=False)
    ms_info = recenter_object_to_local_origin(ms_merged)
    ms_info['nodeName'] = 'v21_mid_sports_complex'
    ms_info['kind'] = 'landmark'
    ms_info['molId'] = 'mid_training_hall'
    replaced_ids.add('mid_training_hall')
    replaced_ids.add('swim')
    manifest['packs']['v21_mid_sports_complex'] = export_pack('v21_mid_sports_complex', [ms_merged], [ms_info])

# ===========================================================================
# 2. ALL 8 ENTERABLE-INTERIOR BUILDINGS' V21 EXTERIOR SHELLS (8 packs)
# ===========================================================================
ENTERABLE_SHELL_SPECS = [
    ('v21_shell_teach1', ['teach1'], ['第一教学楼  ·  OSM 265575551', '第一教学楼'], 14000, None),
    ('v21_shell_teach2', ['teach2'], ['第二教学楼  ·  OSM 271958257', '第二教学楼'], 14000, None),
    ('v21_shell_teach3', ['teach3a', 'teach3b', 'teach3c'], ['第三教学楼 A、B  ·  OSM 260224955', '第三教学楼 C  ·  OSM 260224953'], 18000, None),
    ('v21_shell_teach5', ['teach5'], ['第五教学楼  ·  OSM 265575547'], 12000, None),
    ('v21_shell_mid_dorm6', ['mid_dorm6'], ['中区学生公寓6号楼  ·  OSM 865992829'], 7500, None),
    ('v21_shell_mid_art', ['art'], ['艺术教学中心 · 西北入口翼  ·  校核 1135310333', '艺教入口 · 集散庭院', '艺术教学中心', 'USTC ARTS EDUCATION CENTER'], 8500, None),
]

EXCLUDED_FROM_CAMPUS_PACKS = {
    '西区图书馆  ·  OSM 259873139',
    '学术交流空间  ·  校核 1135360042',
    '中科大东区正门  ·  OSM 298813543',
    '综合体育馆  ·  OSM 865992830',
    '游泳馆  ·  OSM 1135310367',
    '第一教学楼  ·  OSM 265575551',
    '第二教学楼  ·  OSM 271958257',
    '第三教学楼 A、B  ·  OSM 260224955',
    '第三教学楼 C  ·  OSM 260224953',
    '第五教学楼  ·  OSM 265575547',
    '中区学生公寓6号楼  ·  OSM 865992829',
    '艺术教学中心 · 西北入口翼  ·  校核 1135310333',
}

for pack_id, mol_ids, onames, tf, xclip in ENTERABLE_SHELL_SPECS:
    src = get_objs_by_names(onames)
    extract_single_hero_pack(pack_id, src, total_target_faces=tf, mol_id=None, kind='enterable_shell', x_clip=xclip)
    if pack_id in manifest['packs']:
        manifest['enterable_shells'][pack_id] = mol_ids

# Special enterable shell #7: Mid Gym (East half of 综合体育馆 X > 62.0 + V7 red folded roof + V8 gym west portico)
gym_shell_parts = []
if gym_src:
    gh = bake_clean_mesh_copy(gym_src, target_faces=5000, x_clip=('gt', 62.0))
    if gh:
        gym_shell_parts.append(gh)
for oname in ['中区 · 体育馆 | 红色折边屋面 · 锁缝与檐沟', '综合馆 · 西门折板与玻璃门廊']:
    o = bpy.data.objects.get(oname)
    if o:
        co = bake_clean_mesh_copy(o, target_faces=4000)
        if co:
            gym_shell_parts.append(co)
if gym_shell_parts:
    gj = join_objects(gym_shell_parts, 'v21_shell_mid_gym')
    ginf = recenter_object_to_local_origin(gj)
    ginf['nodeName'] = 'v21_shell_mid_gym'
    ginf['kind'] = 'enterable_shell'
    ginf['molId'] = 'gym'
    manifest['packs']['v21_shell_mid_gym'] = export_pack('v21_shell_mid_gym', [gj], [ginf])
    manifest['enterable_shells']['v21_shell_mid_gym'] = ['gym']

# Special enterable shell #8: East USTC1958 Cafe (2 nodes: 'cafe_shell' toggles on entry, 'cafe_terrace' stays always visible!)
cafe_shell_src = get_objs_by_names(['USTC1958（东区）  ·  OSM 268207470'])
cafe_terrace_src = collect_meshes_from_cols(['V8 | 东区 · USTC1958 咖啡馆'], exclude_substrings=('USTC1958（东区）',))
cafe_nodes = []
cafe_entries = []
if cafe_shell_src:
    cs = join_objects([bake_clean_mesh_copy(o, target_faces=4000) for o in cafe_shell_src], 'cafe_shell')
    if cs:
        inf = recenter_object_to_local_origin(cs)
        inf['nodeName'] = 'cafe_shell'
        inf['kind'] = 'enterable_shell'
        inf['molId'] = 'east_ustc1958_cafe'
        cafe_nodes.append(cs)
        cafe_entries.append(inf)
if cafe_terrace_src:
    ct_parts = [bake_clean_mesh_copy(o, target_faces=2500) for o in cafe_terrace_src]
    ct_parts = [x for x in ct_parts if x]
    ct = join_objects(ct_parts, 'cafe_terrace')
    if ct:
        inf = recenter_object_to_local_origin(ct)
        inf['nodeName'] = 'cafe_terrace'
        inf['kind'] = 'landmark'
        inf['molId'] = None
        cafe_nodes.append(ct)
        cafe_entries.append(inf)
if cafe_nodes:
    manifest['packs']['v21_shell_east_cafe1958'] = export_pack('v21_shell_east_cafe1958', cafe_nodes, cafe_entries)
    manifest['enterable_shells']['v21_shell_east_cafe1958'] = ['east_ustc1958_cafe']

# ===========================================================================
# 3. ALL REMAINING EXTERIOR CAMPUS BUILDINGS (West + Mid + East: ~245 buildings!)
# ===========================================================================
def fix_west_building_winding(mesh, source_name):
    """Fix known inside-out surfaces in local space before single-sided rendering."""
    if '1135310375' in source_name:  # 气膜馆: the two arched end caps originally both face south.
        for face in mesh.polygons:
            if len(face.vertices) > 4 and abs(face.normal.y) > 0.999 and face.center.y * face.normal.y < 0:
                face.flip()
        mesh.update()
    elif '259873143' in source_name:  # 生命科学学院: inverted solid wall and metal posts.
        # Most of this mesh consists of open facade details. Only flip closed,
        # six-sided boxes with all six normals pointing towards their own centre.
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bm.normal_update()
        for seed in bm.faces:
            if seed.tag:
                continue
            shell = [seed]
            seed.tag = True
            for face in shell:
                for edge in face.edges:
                    for other in edge.link_faces:
                        if not other.tag:
                            other.tag = True
                            shell.append(other)
            if len(shell) != 6 or any(len(f.verts) != 4 for f in shell):
                continue
            if not all(e.is_manifold and e.is_contiguous for f in shell for e in f.edges):
                continue
            centre = sum((f.calc_center_median() for f in shell), Vector()) / len(shell)
            if all((f.calc_center_median() - centre).dot(f.normal) < 0 for f in shell):
                for f in shell:
                    mesh.polygons[f.index].flip()
        bm.free()
        mesh.update()

def extract_campus_buildings_pack(pack_id, col_names, extra_grouped_attachments=None):
    """
    Exports EVERY building in col_names as an independent locally-centered child node
    so V21CampusBuilder can snap each individual building to mol-game's terrain.heightAt(x,z)!
    """
    src_objs = collect_meshes_from_cols(col_names)
    nodes = []
    entries = []
    idx = 0
    for so in src_objs:
        if so.name in EXCLUDED_FROM_CAMPUS_PACKS:
            continue
        p = len(so.data.polygons)
        # Smart face budget by architectural prominence
        if p > 35000:
            tf = 8500
        elif p > 18000:
            tf = 6000
        elif p > 8000:
            tf = 4000
        elif p > 3500:
            tf = 2600
        else:
            tf = None  # Keep lightweight buildings untouched!

        parts = [bake_clean_mesh_copy(so, target_faces=tf)]
        if so.name == '东区图书馆  ·  OSM 284161541':
            parts.extend(bake_clean_mesh_copy(o) for o in library_inscription('东区图书馆'))
        if extra_grouped_attachments and so.name in extra_grouped_attachments:
            for att_name in extra_grouped_attachments[so.name]:
                ao = bpy.data.objects.get(att_name)
                if ao and ao.type == 'MESH' and ao.data and len(ao.data.polygons) > 0:
                    parts.append(bake_clean_mesh_copy(ao, target_faces=3500))
        parts = [x for x in parts if x]
        if not parts:
            continue

        node_name = f"{pack_id}_{idx:03d}"
        idx += 1
        obj = join_objects(parts, node_name)
        info = recenter_object_to_local_origin(obj)
        fix_west_building_winding(obj.data, so.name)
        mol_id = match_mol_building(so.name, info['mol_xz'][0], info['mol_xz'][1])
        # Never accidentally tag an enterable building as replaced exterior!
        if mol_id in ('teach1', 'teach2', 'teach3a', 'teach3b', 'teach3c', 'teach5', 'mid_dorm6', 'gym', 'art'):
            mol_id = None
        if mol_id:
            replaced_ids.add(mol_id)
        info['nodeName'] = node_name
        info['v21Name'] = so.name
        info['kind'] = 'building'
        info['molId'] = mol_id
        nodes.append(obj)
        entries.append(info)

    if nodes:
        manifest['packs'][pack_id] = export_pack(pack_id, nodes, entries)

extract_campus_buildings_pack(
    'v21_west_buildings',
    ['01  地标与教学', '02  校舍与街面'],
)

extract_campus_buildings_pack(
    'v21_mid_buildings',
    ['01  地标与教学.002', '02  校舍与街面.003'],
    extra_grouped_attachments={
        '学生生活服务中心  ·  校核 1135310332': [
            '桃李苑 | 两跑灰石踏步与休息平台',
            '桃李苑 | 陶砖侧墙与压顶',
            '桃李苑 | 侧墙垂蔓',
            'V12 | 桃李苑 · 檐口格栅背架',
        ],
    },
)

extract_campus_buildings_pack(
    'v21_east_buildings',
    ['01  地标与教学.001', '02  校舍与街面.002'],
    extra_grouped_attachments={
        '东区图书馆  ·  OSM 284161541': ['东区图书馆 · 铝板拼缝与锚栓'],
    },
)

# ===========================================================================
# 4. ALL CAMPUS GATE 3D CALLIGRAPHY SIGNS (1 multi-node pack)
# ===========================================================================
sign_groups = [
    ('gate_sign_west_north', ['中国科学技术大学.027', '西校区北门']),
    ('gate_sign_west_west', ['中国科学技术大学.028', '西校区西门']),
    ('gate_sign_west_sw', ['中国科学技术大学.029', '西南门']),
    ('gate_sign_mid_north', ['中国科学技术大学.030', '中校区北门']),
    ('gate_sign_east_old_north', ['中国科学技术大学']),
    ('gate_sign_east_north', ['中国科学技术大学.031', '东校区北门']),
    ('gate_sign_east_east', ['中国科学技术大学.032', '东校区东门']),
    ('gate_sign_east_sn', ['中国科学技术大学.033', '东校区小南门']),
    ('gate_sign_east_se', ['中国科学技术大学.034', '东校区东南门']),
    ('gate_sign_east_sw', ['中国科学技术大学.035', '东校区小西门']),
]
sign_nodes = []
sign_entries = []
for sname, onames in sign_groups:
    parts = [bake_clean_mesh_copy(o, target_faces=1800) for o in get_objs_by_names(onames)]
    parts = [x for x in parts if x]
    if parts:
        j = join_objects(parts, sname)
        inf = recenter_object_to_local_origin(j)
        inf['nodeName'] = sname
        inf['kind'] = 'sign'
        inf['molId'] = None
        sign_nodes.append(j)
        sign_entries.append(inf)
if sign_nodes:
    manifest['packs']['v21_gate_signs'] = export_pack('v21_gate_signs', sign_nodes, sign_entries)

# Auto-detect ANY remaining non-enterable mol-game building spatially overlapping a V21 building (>20% overlap)
# so ZERO legacy boxes (like USTC Hospital east_osm_265032063_58, mid_ov_94, west_ov_287) ever Z-fight with V21!
ENTERABLE_IDS = {'teach1', 'teach2', 'teach3a', 'teach3b', 'teach3c', 'teach5', 'mid_dorm6', 'gym', 'art'}
all_v21_boxes = []
for pid, pinfo in manifest['packs'].items():
    if pid == 'v21_gate_signs':
        continue
    for n in pinfo['nodes']:
        if n['kind'] in ('building', 'landmark'):
            all_v21_boxes.append((n['mol_xz'][0], n['mol_xz'][1], n['size'][0], n['size'][2]))

for mb in MOL_BUILDINGS:
    if mb['id'] in ENTERABLE_IDS or mb['id'] in replaced_ids:
        continue
    m_area = max(1.0, mb['w'] * mb['d'])
    for vx, vz, vw, vd in all_v21_boxes:
        ox = min(mb['cx'] + mb['w'] * 0.5, vx + vw * 0.5) - max(mb['cx'] - mb['w'] * 0.5, vx - vw * 0.5)
        oz = min(mb['cz'] + mb['d'] * 0.5, vz + vd * 0.5) - max(mb['cz'] - mb['d'] * 0.5, vz - vd * 0.5)
        if ox > 1.5 and oz > 1.5:
            overlap_area = ox * oz
            if overlap_area / min(m_area, max(1.0, vw * vd)) > 0.20:
                replaced_ids.add(mb['id'])
                break

# Save manifest
manifest['replaced_mol_ids'] = sorted(replaced_ids)
with open(MANIFEST_PATH, 'w', encoding='utf-8') as f:
    json.dump(manifest, f, ensure_ascii=False, indent=2)

tot_glb_mb = sum(p['glb_kb'] for p in manifest['packs'].values()) / 1024.0
tot_faces = sum(p['faces'] for p in manifest['packs'].values())
tot_nodes = sum(len(p['nodes']) for p in manifest['packs'].values())
print(f"\n=== V21 EXTRACTION COMPLETE in {time.time() - t0:.1f}s ===")
print(f"Packs: {len(manifest['packs'])}, Nodes: {tot_nodes}, Total Faces: {tot_faces:,}, Total Draco GLB Size: {tot_glb_mb:.2f} MB")
print(f"Clean Deduplicated Materials: {len(CLEAN_MAT_CACHE)}")
print(f"Replaced mol-game building IDs: {len(replaced_ids)}")
print(f"Manifest saved to: {MANIFEST_PATH}")
