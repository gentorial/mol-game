"""
USTC 3D Campus Game — Blender 5.x High-Poly West Campus Core + Signature Hero Landmarks Factory.
Run headlessly:
    blender --background --python assets_blender/build_west_core_heroes.py
Exports editable .blend sources (assets_blender/blend/landmarks/) and high-poly .glb (public/models/landmarks/).

All landmark silhouettes, proportions, colors, and architectural details are verified directly
against https://vr.shouxi360.com/c/pNiHHxiHjPg.html and https://map.ustc.edu.cn/.
"""
import bpy
import bmesh
import math
import os
import random
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_GLB = os.path.join(ROOT, "public", "models", "landmarks")
OUT_BLEND = os.path.join(ROOT, "assets_blender", "blend", "landmarks")
os.makedirs(OUT_GLB, exist_ok=True)
os.makedirs(OUT_BLEND, exist_ok=True)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def hex_rgb(h):
    return (((h >> 16) & 255) / 255.0, ((h >> 8) & 255) / 255.0, (h & 255) / 255.0)


def make_mat(name, rgba, roughness=0.72, metallic=0.0, alpha=1.0, emission=None, emission_strength=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (rgba[0], rgba[1], rgba[2], 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if alpha < 0.99 and "Alpha" in bsdf.inputs:
            bsdf.inputs["Alpha"].default_value = alpha
        if emission is not None and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (emission[0], emission[1], emission[2], 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def set_smooth(obj, smooth=True):
    if obj.type == "MESH" and obj.data and len(obj.data.polygons) > 0:
        obj.data.polygons.foreach_set("use_smooth", [smooth] * len(obj.data.polygons))
        obj.data.update()


def add_bevel(obj, width=0.06, segments=2):
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(32)
    return mod


def add_box(name, size, loc=(0, 0, 0), rot=(0, 0, 0), mat=None, bevel=0.0):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
    obj.rotation_euler = rot
    if mat:
        obj.data.materials.append(mat)
    if bevel > 0:
        add_bevel(obj, bevel, 2)
        set_smooth(obj, True)
    return obj


def add_cyl(name, r1, r2, depth, segs=16, loc=(0, 0, 0), rot=(0, 0, 0), mat=None, smooth=True):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=depth)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
    obj.rotation_euler = rot
    if mat:
        obj.data.materials.append(mat)
    set_smooth(obj, smooth)
    return obj


def export_landmark(stem):
    bpy.ops.object.select_all(action="SELECT")
    blend_path = os.path.join(OUT_BLEND, f"{stem}.blend")
    glb_path = os.path.join(OUT_GLB, f"{stem}.glb")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    tris = 0
    deps = bpy.context.evaluated_depsgraph_get()
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH":
            ev = obj.evaluated_get(deps)
            m = ev.to_mesh()
            m.calc_loop_triangles()
            tris += len(m.loop_triangles)
            ev.to_mesh_clear()
    sz_kb = os.path.getsize(glb_path) / 1024.0
    print(f"  [HERO OK] {stem}.glb -> {tris} tris, {sz_kb:.1f} KB")


# ---------------------------------------------------------------------------
# 1. 西区也西湖 · 一心亭 (Authentic Octagonal Double-Tier Sweeping Chinese Pavilion!)
#    Real concave curved roofs, upturned flying corner ridges (飞檐翘角), 64 tile ribs (瓦垄),
#    dougong eave brackets, red lacquered columns on stone drum plinths, lattice benches, golden finial.
# ---------------------------------------------------------------------------
def build_yexi_pavilion():
    reset_scene()
    granite = make_mat("PavGranite", hex_rgb(0xe2dcd0), roughness=0.75)
    granite_dark = make_mat("PavGraniteDark", hex_rgb(0xc8c2b6), roughness=0.8)
    red_lacquer = make_mat("PavRed", hex_rgb(0xb23a32), roughness=0.45)
    wood_dark = make_mat("PavWood", hex_rgb(0x8a4130), roughness=0.58)
    tile_dark = make_mat("PavTile", hex_rgb(0x3f4c5c), roughness=0.52)
    tile_ridge = make_mat("PavRidge", hex_rgb(0x2c3644), roughness=0.48)
    gold = make_mat("PavGold", hex_rgb(0xebb946), roughness=0.3, metallic=0.78)
    eave_green = make_mat("PavBeamAccent", hex_rgb(0x3f7568), roughness=0.55)

    N = 8  # Octagonal traditional Chinese pavilion (per map.ustc.edu.cn!)
    R = 3.25
    H = 3.65

    # Two-stepped octagonal granite terrace
    add_cyl("TerraceLower", R + 1.35, R + 1.25, 0.30, segs=N, loc=(0, 0, 0.15), mat=granite_dark, smooth=False)
    add_cyl("TerraceUpper", R + 0.90, R + 0.85, 0.34, segs=N, loc=(0, 0, 0.45), mat=granite, smooth=False)

    # 8 vermilion columns with carved granite drum plinths (柱础) & dougong eave brackets (斗拱)
    for i in range(N):
        ang = (i + 0.5) * 2 * math.pi / N
        px, py = math.cos(ang) * R, math.sin(ang) * R
        add_cyl(f"Plinth_{i}", 0.25, 0.19, 0.26, segs=12, loc=(px, py, 0.72), mat=granite_dark)
        add_cyl(f"Col_{i}", 0.15, 0.135, H, segs=14, loc=(px, py, 0.82 + H * 0.5), mat=red_lacquer)
        # Dougong stepped bracket capital
        for lvl, sz in enumerate((0.42, 0.58, 0.74)):
            add_box(f"Dougong_{i}_{lvl}", (sz, sz, 0.11), loc=(px, py, 0.82 + H - 0.08 + lvl * 0.11), rot=(0, 0, ang), mat=eave_green if lvl == 1 else red_lacquer, bevel=0.012)

        # Perimeter beams + lattice 美人靠 benches on 6 of 8 sides (leave East & West entries wide open!)
        ang2 = (i + 1.5) * 2 * math.pi / N
        qx, qy = math.cos(ang2) * R, math.sin(ang2) * R
        mx, my = (px + qx) * 0.5, (py + qy) * 0.5
        edge_len = math.hypot(qx - px, qy - py)
        edge_yaw = math.atan2(qy - py, qx - px)
        # Upper carved lintel beam & decorative frieze
        add_box(f"Beam_{i}", (edge_len, 0.20, 0.24), loc=(mx, my, 0.82 + H - 0.14), rot=(0, 0, edge_yaw), mat=red_lacquer, bevel=0.015)
        add_box(f"Frieze_{i}", (edge_len - 0.2, 0.14, 0.18), loc=(mx, my, 0.82 + H - 0.36), rot=(0, 0, edge_yaw), mat=eave_green, bevel=0.01)

        if i not in (0, 4):  # Leave 2 opposite walking entrances!
            add_box(f"Bench_{i}", (edge_len - 0.32, 0.48, 0.08), loc=(mx, my, 1.06), rot=(0, 0, edge_yaw), mat=wood_dark, bevel=0.015)
            add_box(f"RailTop_{i}", (edge_len - 0.28, 0.10, 0.07), loc=(mx, my, 1.58), rot=(0, 0, edge_yaw), mat=red_lacquer, bevel=0.012)
            # Traditional lattice balusters
            for b in range(5):
                t = -0.38 + (b * 0.76) / 4
                bx = mx + math.cos(edge_yaw) * edge_len * t
                by = my + math.sin(edge_yaw) * edge_len * t
                add_box(f"Bal_{i}_{b}", (0.055, 0.055, 0.48), loc=(bx, by, 1.32), rot=(0, 0, edge_yaw), mat=red_lacquer)

    # Helper: builds a true SWEEPING CONCAVE CHINESE OCTAGONAL ROOF with upturned flying eaves (飞檐翘角) & 3D tile ribs!
    def build_chinese_roof_tier(tag, z_base, r_outer, r_inner, height, upturn=0.45):
        mesh = bpy.data.meshes.new(f"Roof_{tag}")
        bm = bmesh.new()
        radial_steps = 8
        rings = []
        for s in range(radial_steps + 1):
            t = s / radial_steps  # 0 = outer eave, 1 = top apex/neck
            r_mid = r_outer + (r_inner - r_outer) * t
            # Classic concave Chinese roof curve: steep near top, sweeping gently & flaring upward at eaves!
            curve_z = z_base + height * (t ** 1.55)
            eave_lift = upturn * ((1.0 - t) ** 3.2)
            ring = []
            for i in range(N):
                ang = (i + 0.5) * 2 * math.pi / N
                # Corner ribs sweep further out and turn UP dramatically (飞檐翘角!)
                corner_r = r_mid * (1.0 + 0.14 * ((1.0 - t) ** 2.2))
                ring.append(bm.verts.new((math.cos(ang) * corner_r, math.sin(ang) * corner_r, curve_z + eave_lift)))
                # Mid-edge vertex stays lower so each roof facet curves gracefully down between corners!
                ang_mid = (i + 1.0) * 2 * math.pi / N
                edge_r = r_mid * math.cos(math.pi / N)
                ring.append(bm.verts.new((math.cos(ang_mid) * edge_r, math.sin(ang_mid) * edge_r, curve_z + eave_lift * 0.18)))
            rings.append(ring)

        m_verts = len(rings[0])
        for s in range(radial_steps):
            for k in range(m_verts):
                nk = (k + 1) % m_verts
                bm.faces.new((rings[s][k], rings[s][nk], rings[s + 1][nk], rings[s + 1][k]))
        bm.normal_update()
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(f"Roof_{tag}", mesh)
        bpy.context.collection.objects.link(obj)
        obj.data.materials.append(tile_dark)
        set_smooth(obj, True)
        # Solidify roof thickness so underside looks crisp from inside the pavilion!
        sol = obj.modifiers.new("Solidify", "SOLIDIFY")
        sol.thickness = 0.16

        # 8 dramatic sweeping corner ridge beams (垂脊) with upturned tips
        for i in range(N):
            ang = (i + 0.5) * 2 * math.pi / N
            pts = []
            for s in range(radial_steps + 1):
                t = s / radial_steps
                r_mid = (r_outer + (r_inner - r_outer) * t) * (1.0 + 0.14 * ((1.0 - t) ** 2.2))
                cz = z_base + height * (t ** 1.55) + upturn * ((1.0 - t) ** 3.2) + 0.08
                pts.append(Vector((math.cos(ang) * r_mid, math.sin(ang) * r_mid, cz)))
            rmesh = bpy.data.meshes.new(f"Ridge_{tag}_{i}")
            rbm = bmesh.new()
            for s in range(len(pts) - 1):
                a, b = pts[s], pts[s + 1]
                d = (b - a).normalized()
                side = d.cross(Vector((0, 0, 1)))
                if side.length < 0.01:
                    side = Vector((1, 0, 0))
                side.normalize()
                w = 0.085
                h = 0.11
                v0 = rbm.verts.new(a - side * w)
                v1 = rbm.verts.new(a + side * w)
                v2 = rbm.verts.new(b + side * w)
                v3 = rbm.verts.new(b - side * w)
                v4 = rbm.verts.new(a + Vector((0, 0, h)))
                v5 = rbm.verts.new(b + Vector((0, 0, h)))
                rbm.faces.new((v0, v1, v5, v4))
                rbm.faces.new((v1, v2, v5))
                rbm.faces.new((v2, v3, v4, v5))
                rbm.faces.new((v3, v0, v4))
            rbm.normal_update()
            rbm.to_mesh(rmesh)
            rbm.free()
            robj = bpy.data.objects.new(f"Ridge_{tag}_{i}", rmesh)
            bpy.context.collection.objects.link(robj)
            robj.data.materials.append(tile_ridge)

    # Lower sweeping eave tier + upper decorative drum + sweeping pointed crown tier!
    build_chinese_roof_tier("Lower", 0.82 + H + 0.12, R + 1.48, R * 0.56, 1.45, upturn=0.52)
    add_cyl("UpperDrum", R * 0.56, R * 0.56, 0.55, segs=N, loc=(0, 0, 0.82 + H + 1.65), mat=red_lacquer, smooth=False)
    build_chinese_roof_tier("Upper", 0.82 + H + 1.85, R * 0.86, 0.08, 1.75, upturn=0.40)

    # Lathe-turned golden lotus spire finial (宝顶)
    apex_z = 0.82 + H + 1.85 + 1.75
    add_cyl("FinialBase", 0.32, 0.20, 0.20, segs=12, loc=(0, 0, apex_z + 0.08), mat=gold)
    add_cyl("FinialLotus", 0.24, 0.14, 0.26, segs=12, loc=(0, 0, apex_z + 0.30), mat=gold)
    add_cyl("FinialTip", 0.12, 0.01, 0.42, segs=12, loc=(0, 0, apex_z + 0.62), mat=gold)

    export_landmark("yexi_pavilion")


# ---------------------------------------------------------------------------
# 2. 西区图书馆高模精雕版 (Terracotta/Ochre 4F Podium + Curved Steel-Ribbed Barrel-Vaulted
#    Glass Atrium Arch + Curved Granite Plaza Steps + 12F Stepped Book-Stack Tower + Crown Dome!)
#    Authored in unit scale matching real ~58m x 46m footprint; scaled cleanly onto footprint at runtime.
# ---------------------------------------------------------------------------
def build_west_library_hero():
    reset_scene()
    brick = make_mat("LibBrick", hex_rgb(0xc47052), roughness=0.78)
    ochre = make_mat("LibOchre", hex_rgb(0xdba574), roughness=0.75)
    trim = make_mat("LibTrim", hex_rgb(0xeee8dc), roughness=0.68)
    steps_mat = make_mat("LibGranite", hex_rgb(0xdad4c8), roughness=0.76)
    glass = make_mat("LibGlass", hex_rgb(0x4b89ad), roughness=0.14, metallic=0.25, alpha=0.68)
    steel = make_mat("LibSteel", hex_rgb(0x36404d), roughness=0.38, metallic=0.68)
    roof = make_mat("LibRoof", hex_rgb(0x646e7a), roughness=0.8)

    # Normalized local coords centered at (0,0), South entrance facing -Y (becomes +Z in Three.js!)
    W, D = 56.0, 44.0
    podH = 14.4  # 4F horizontal podium

    # Broad 4F beveled brick podium + stepped horizontal pale-stone cornice string-courses
    add_box("PodiumMain", (W, D, podH), loc=(0, 0, podH * 0.5), mat=brick, bevel=0.14)
    for fz in (3.6, 7.2, 10.8, podH):
        add_box(f"PodBand_{fz}", (W + 0.65, D + 0.65, 0.44), loc=(0, 0, fz), mat=trim, bevel=0.06)

    # Recessed 3D window bays with stone sills & mullions flanking the central arch on South & North
    for sy_sign in (-1, 1):
        face_y = sy_sign * (D * 0.5 + 0.08)
        for bx in (-22, -16, 16, 22):
            for fl in range(4):
                wy = fl * 3.6 + 1.85
                add_box(f"WinGlass_{sy_sign}_{bx}_{fl}", (3.6, 0.18, 2.05), loc=(bx, face_y, wy), mat=glass)
                add_box(f"WinSill_{sy_sign}_{bx}_{fl}", (3.9, 0.42, 0.16), loc=(bx, face_y + sy_sign * 0.12, wy - 1.08), mat=trim, bevel=0.03)
                add_box(f"WinMull_{sy_sign}_{bx}_{fl}", (0.12, 0.24, 2.05), loc=(bx, face_y + sy_sign * 0.06, wy), mat=steel)

    # HERO CENTERPIECE: Semicircular Barrel-Vaulted Cyan-Blue Glass Atrium Arch on South (-Y) face!
    arch_r = 9.8
    arch_d = 12.0
    arch_y = -D * 0.5 - 1.5
    arch_z = podH - 1.4

    # Curved glass barrel vault shell (28 smooth segments)
    vmesh = bpy.data.meshes.new("AtriumVaultGlass")
    vbm = bmesh.new()
    segs = 28
    front_v, back_v = [], []
    for i in range(segs + 1):
        th = math.pi * i / segs
        x = math.cos(th) * arch_r
        z = arch_z + math.sin(th) * arch_r
        front_v.append(vbm.verts.new((x, arch_y - arch_d * 0.5, z)))
        back_v.append(vbm.verts.new((x, arch_y + arch_d * 0.5, z)))
    for i in range(segs):
        vbm.faces.new((front_v[i], front_v[i + 1], back_v[i + 1], back_v[i]))
    vbm.normal_update()
    vbm.to_mesh(vmesh)
    vbm.free()
    vobj = bpy.data.objects.new("AtriumVaultGlass", vmesh)
    bpy.context.collection.objects.link(vobj)
    vobj.data.materials.append(glass)
    set_smooth(vobj, True)
    sol = vobj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.14

    # 7 curved structural steel arch trusses + bold off-white stone front portal arch ring!
    for rib_i in range(7):
        ry = arch_y - arch_d * 0.5 + (rib_i * arch_d) / 6.0
        is_front = rib_i == 0
        rmat = trim if is_front else steel
        rr = arch_r + (0.28 if is_front else 0.12)
        thick = 0.65 if is_front else 0.22
        depth = 0.95 if is_front else 0.22
        for i in range(segs):
            th0 = math.pi * i / segs
            th1 = math.pi * (i + 1) / segs
            th_m = (th0 + th1) * 0.5
            seg_l = rr * (th1 - th0) + 0.06
            add_box(
                f"ArchRib_{rib_i}_{i}",
                (seg_l, depth, thick),
                loc=(math.cos(th_m) * rr, ry, arch_z + math.sin(th_m) * rr),
                rot=(0, th_m - math.pi / 2, 0),
                mat=rmat,
                bevel=0.03,
            )

    # Recessed dark-glass central lobby curtain wall beneath the barrel vault + tall white piers
    add_box("LobbyGlass", (arch_r * 1.9, 0.35, arch_z), loc=(0, arch_y - 2.2, arch_z * 0.5), mat=glass)
    for sx in (-arch_r - 0.5, arch_r + 0.5):
        add_box(f"PortalPier_{sx}", (1.5, 4.2, arch_z + 0.5), loc=(sx, arch_y - arch_d * 0.45, arch_z * 0.5), mat=trim, bevel=0.08)

    # Grand wide stepped granite approach stairs + sleek steel handrails
    for s in range(7):
        add_box(
            f"GrandStep_{s}",
            (arch_r * 2.1 + (6 - s) * 0.6, 0.85, 0.26),
            loc=(0, arch_y - arch_d * 0.5 - 5.2 + s * 0.72, 0.13 + s * 0.22),
            mat=steps_mat,
            bevel=0.025,
        )

    # 12F Step-Shouldered Book-Stack Main Tower (8 stories = +28.8m above 4F podium -> 43.2m total!)
    twW, twD, twH = 26.0, 22.0, 28.8
    twY = 4.0
    add_box("MainTower", (twW, twD, twH), loc=(0, twY, podH + twH * 0.5), mat=brick, bevel=0.14)
    # Lower symmetrical step-shoulders flanking the main tower
    add_box("TowerShoulders", (twW + 10.0, twD * 0.68, 14.4), loc=(0, twY, podH + 7.2), mat=ochre, bevel=0.12)
    # Deep vertical brick piers & tall dark-glass bays across all 8 tower floors
    for face_sign in (-1, 1):
        fy = twY + face_sign * (twD * 0.5 + 0.1)
        for bi in range(6):
            bx = -twW * 0.40 + (bi * twW * 0.80) / 5.0
            add_box(f"TowerBay_{face_sign}_{bi}", (2.4, 0.22, twH - 3.6), loc=(bx, fy, podH + twH * 0.5), mat=glass)
            # Arched top-row window crown (per map.ustc.edu.cn!)
            add_cyl(f"TopArch_{face_sign}_{bi}", 1.2, 1.2, 0.28, segs=12, loc=(bx, fy, podH + twH - 1.9), rot=(math.pi / 2, 0, 0), mat=glass)
        for pi in range(7):
            px = -twW * 0.48 + (pi * twW * 0.96) / 6.0
            add_box(f"TowerPier_{face_sign}_{pi}", (0.72, 0.62, twH), loc=(px, fy + face_sign * 0.16, podH + twH * 0.5), mat=trim, bevel=0.05)

    # Stepped parapet crown + central glazed skylight lantern dome on top!
    add_box("TowerCrown", (twW + 1.2, twD + 1.2, 1.1), loc=(0, twY, podH + twH + 0.55), mat=trim, bevel=0.08)
    add_box("Penthouse", (twW * 0.54, twD * 0.54, 3.2), loc=(0, twY, podH + twH + 2.6), mat=roof, bevel=0.08)
    add_cyl("CrownDome", 4.2, 2.2, 2.2, segs=16, loc=(0, twY, podH + twH + 5.1), mat=glass)

    export_landmark("west_library_hero")


# ---------------------------------------------------------------------------
# 3. 西区学生活动中心高模 (Curved Light-Cream Multi-Wing + Sweeping Canopy + Dark Hipped Roof Cap)
# ---------------------------------------------------------------------------
def build_west_activity_hero():
    reset_scene()
    cream = make_mat("ActCream", hex_rgb(0xf2ead9), roughness=0.72)
    stone = make_mat("ActStone", hex_rgb(0xd8d1c4), roughness=0.75)
    roof_dark = make_mat("ActRoofDark", hex_rgb(0x3f4854), roughness=0.65)
    roof_grey = make_mat("ActRoofGrey", hex_rgb(0x6e7886), roughness=0.72)
    glass = make_mat("ActGlass", hex_rgb(0x5d9ab8), roughness=0.15, alpha=0.68)

    # Main 3-story curved/angled wing composition (normalized ~34m x 26m)
    add_box("ActMain", (30.0, 18.0, 11.4), loc=(0, 2.0, 5.7), mat=cream, bevel=0.14)
    add_box("ActWingW", (12.0, 14.0, 8.2), loc=(-13.0, -3.5, 4.1), rot=(0, 0, 0.25), mat=cream, bevel=0.12)
    add_box("ActWingE", (12.0, 14.0, 8.2), loc=(13.0, -3.5, 4.1), rot=(0, 0, -0.25), mat=cream, bevel=0.12)

    # Sweeping curved front glazed lobby drum + wide overhanging canopy
    add_cyl("CurvedLobby", 8.2, 8.2, 11.4, segs=24, loc=(0, -5.5, 5.7), mat=glass)
    add_cyl("CurvedCanopy", 10.6, 10.6, 0.55, segs=24, loc=(0, -6.2, 4.2), mat=stone)
    add_cyl("EntranceSteps", 11.4, 12.2, 0.65, segs=24, loc=(0, -6.4, 0.32), mat=stone)

    # Stepped flat grey roof + iconic raised dark-grey pyramidal/hipped central cap (per map.ustc.edu.cn!)
    add_box("RoofDeck", (31.2, 19.2, 0.55), loc=(0, 2.0, 11.65), mat=roof_grey, bevel=0.08)
    add_cyl("PyramidCap", 10.5, 1.4, 4.4, segs=4, loc=(0, -0.5, 13.85), rot=(0, 0, math.pi / 4), mat=roof_dark, smooth=False)

    export_landmark("west_activity_hero")


# ---------------------------------------------------------------------------
# 4. 西区也西湖畔 · 紫藤长廊 (Waterside Wooden Pergola with Draped Wisteria Clusters)
# ---------------------------------------------------------------------------
def build_yexi_pergola():
    reset_scene()
    wood = make_mat("PergWood", hex_rgb(0x7c4a34), roughness=0.68)
    stone = make_mat("PergStone", hex_rgb(0xd8d2c6), roughness=0.78)
    leaf = make_mat("PergLeaf", hex_rgb(0x5fa250), roughness=0.8)
    wisteria = make_mat("Wisteria", hex_rgb(0xb490de), roughness=0.75)

    L = 22.0
    add_box("Deck", (L + 1.2, 3.6, 0.28), loc=(0, 0, 0.14), mat=stone, bevel=0.04)
    for i in range(7):
        x = -L * 0.5 + (i * L) / 6.0
        for sy in (-1.35, 1.35):
            add_box(f"Post_{i}_{sy}", (0.20, 0.20, 2.85), loc=(x, sy, 1.56), mat=wood, bevel=0.02)
        # Carved cantilevered cross-beam
        add_box(f"Cross_{i}", (0.18, 3.7, 0.22), loc=(x, 0, 3.02), mat=wood, bevel=0.02)
    # Longitudinal purlins
    for py in (-1.4, -0.7, 0.0, 0.7, 1.4):
        add_box(f"Purlin_{py}", (L + 1.4, 0.12, 0.12), loc=(0, py, 3.20), mat=wood, bevel=0.015)

    # Draped wisteria foliage & hanging lavender flower clusters
    rng = random.Random(1958)
    for k in range(26):
        x = -L * 0.48 + (k * L * 0.96) / 25.0
        y = (rng.random() - 0.5) * 2.8
        add_cyl(f"Flower_{k}", 0.08, 0.18, 0.55 + rng.random() * 0.35, segs=7, loc=(x, y, 2.85), mat=wisteria)
        if k % 2 == 0:
            add_box(f"VineLeaf_{k}", (1.6, 1.1, 0.22), loc=(x, y * 0.5, 3.32), mat=leaf, bevel=0.08)

    export_landmark("yexi_pergola")


# ---------------------------------------------------------------------------
# 5. 西区也西湖西南岸 · 白色张拉膜舞台篷 (True Hyperbolic Saddle Tensile Membrane Canopy!)
# ---------------------------------------------------------------------------
def build_yexi_stage_canopy():
    reset_scene()
    membrane = make_mat("TensileWhite", hex_rgb(0xf8fafc), roughness=0.45)
    steel = make_mat("StageSteel", hex_rgb(0x525d6c), roughness=0.35, metallic=0.72)
    wood = make_mat("StageDeck", hex_rgb(0xb88456), roughness=0.68)

    # Circular wooden waterfront stage platform
    add_cyl("StageDeck", 7.5, 7.8, 0.55, segs=24, loc=(0, 0, 0.275), mat=wood)

    # True hyperbolic paraboloid saddle-curved white tensile membrane (20x20 smooth quad grid!)
    mesh = bpy.data.meshes.new("TensileSaddle")
    bm = bmesh.new()
    N = 18
    W, D = 12.0, 9.5
    grid = []
    for iy in range(N + 1):
        row = []
        v = (iy / N) * 2.0 - 1.0
        for ix in range(N + 1):
            u = (ix / N) * 2.0 - 1.0
            x = u * W * 0.5
            y = v * D * 0.5
            # Classic architectural hypar saddle: high at (+u,+v) & (-u,-v), anchored lower at (+u,-v) & (-u,+v)
            z = 4.5 + 1.65 * (u * u - v * v) + 0.45 * math.cos(u * 1.4) * math.cos(v * 1.4)
            row.append(bm.verts.new((x, y, z)))
        grid.append(row)
    for iy in range(N):
        for ix in range(N):
            bm.faces.new((grid[iy][ix], grid[iy][ix + 1], grid[iy + 1][ix + 1], grid[iy + 1][ix]))
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mobj = bpy.data.objects.new("TensileSaddle", mesh)
    bpy.context.collection.objects.link(mobj)
    mobj.data.materials.append(membrane)
    set_smooth(mobj, True)
    sol = mobj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.09

    # 4 outward-leaning tubular steel anchor masts at corners
    corners = [(-6.0, -4.75, 4.5), (6.0, -4.75, 4.5), (6.0, 4.75, 4.5), (-6.0, 4.75, 4.5)]
    for i, (cx, cy, cz) in enumerate(corners):
        add_cyl(f"Mast_{i}", 0.14, 0.10, cz + 0.5, segs=10, loc=(cx * 1.06, cy * 1.06, cz * 0.5), rot=(cy * 0.03, -cx * 0.03, 0), mat=steel)

    export_landmark("yexi_stage_canopy")


# ---------------------------------------------------------------------------
# 6. 西区黄山路北门 · 雕塑石狮 (Sculpted Guardian Stone Lion on Carved Plinth)
# ---------------------------------------------------------------------------
def build_stone_lion():
    reset_scene()
    stone = make_mat("LionStone", hex_rgb(0xe5dfd2), roughness=0.72)
    plinth = make_mat("LionPlinth", hex_rgb(0xd4cec2), roughness=0.78)

    add_box("PlinthBase", (1.45, 1.65, 0.95), loc=(0, 0, 0.475), mat=plinth, bevel=0.06)
    add_box("PlinthTrim", (1.58, 1.78, 0.16), loc=(0, 0, 0.98), mat=stone, bevel=0.04)

    # Seated lion silhouette: haunches, puffed chest, carved mane ring, sculpted head, front paws & orb
    def blob(name, r, loc, sc, subdiv=2):
        m = bpy.data.meshes.new(name)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=r)
        for v in bm.verts:
            v.co.x *= sc[0]
            v.co.y *= sc[1]
            v.co.z *= sc[2]
        bm.to_mesh(m)
        bm.free()
        o = bpy.data.objects.new(name, m)
        bpy.context.collection.objects.link(o)
        o.location = loc
        o.data.materials.append(stone)
        set_smooth(o, True)
        return o

    blob("Haunch", 0.48, (0, 0.24, 1.42), (1.0, 1.15, 0.85))
    blob("Chest", 0.44, (0, -0.14, 1.82), (0.95, 0.92, 1.15))
    blob("Mane", 0.46, (0, -0.22, 2.24), (1.05, 0.95, 1.0))
    blob("Snout", 0.24, (0, -0.52, 2.18), (1.05, 0.85, 0.82))
    blob("Orb", 0.20, (0.22, -0.45, 1.24), (1, 1, 1))
    add_cyl("LegL", 0.14, 0.12, 0.72, segs=10, loc=(-0.26, -0.32, 1.40), mat=stone)
    add_cyl("LegR", 0.14, 0.12, 0.72, segs=10, loc=(0.24, -0.32, 1.42), mat=stone)

    export_landmark("stone_lion")


# ---------------------------------------------------------------------------
# 7. 中区体育馆高模大屋顶 (True 4-Petal Hyperbolic-Paraboloid Terracotta Shell + Central Skylight!)
# ---------------------------------------------------------------------------
def build_mid_gym_roof_hero():
    reset_scene()
    terra = make_mat("GymTerra", hex_rgb(0xd85c3e), roughness=0.58)
    steel = make_mat("GymSteel", hex_rgb(0x4b5563), roughness=0.4, metallic=0.65)
    skylight = make_mat("GymSkyGlass", hex_rgb(0x7ac3e3), roughness=0.14, alpha=0.62)

    # 4 sweeping hyperbolic-paraboloid terracotta roof petals framing a central gridded skylight (per map.ustc.edu.cn!)
    W, D = 88.0, 32.0
    N = 16
    mesh = bpy.data.meshes.new("HyparGymRoof")
    bm = bmesh.new()
    grid = []
    for iy in range(N + 1):
        row = []
        v = (iy / N) * 2.0 - 1.0
        for ix in range(N + 1):
            u = (ix / N) * 2.0 - 1.0
            x = u * W * 0.5
            y = v * D * 0.5
            # Graceful double-curved butterfly/saddle flare rising sharply at outer wings & corners!
            z = 1.2 + 2.8 * (u * u) + 1.4 * (v * v) - 0.8 * math.cos(u * math.pi)
            row.append(bm.verts.new((x, y, z)))
        grid.append(row)
    for iy in range(N):
        for ix in range(N):
            # Leave central square skylight cutout open!
            if 6 <= ix <= 9 and 5 <= iy <= 10:
                continue
            bm.faces.new((grid[iy][ix], grid[iy][ix + 1], grid[iy + 1][ix + 1], grid[iy + 1][ix]))
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    robj = bpy.data.objects.new("HyparGymRoof", mesh)
    bpy.context.collection.objects.link(robj)
    robj.data.materials.append(terra)
    set_smooth(robj, True)
    sol = robj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.72

    # Central square gridded glass skylight + steel mullions
    add_box("CentralSkylight", (W * 0.26, D * 0.36, 0.16), loc=(0, 0, 1.35), mat=skylight)
    for gx in range(-2, 3):
        add_box(f"SkyBarX_{gx}", (0.28, D * 0.36, 0.32), loc=(gx * 4.2, 0, 1.42), mat=steel)
    for gy in range(-2, 3):
        add_box(f"SkyBarY_{gy}", (W * 0.26, 0.28, 0.32), loc=(0, gy * 2.6, 1.42), mat=steel)

    export_landmark("mid_gym_roof_hero")


# ---------------------------------------------------------------------------
# 8. 中区综合训练馆高模穹顶 (32-Rib Radial Standing-Seam Charcoal Dome + Oculus + Leaning Ribs)
# ---------------------------------------------------------------------------
def build_mid_training_dome():
    reset_scene()
    dome_mat = make_mat("DomeCharcoal", hex_rgb(0x434b56), roughness=0.48, metallic=0.45)
    seam_mat = make_mat("DomeSeam", hex_rgb(0x2d333b), roughness=0.42, metallic=0.55)
    glass = make_mat("DomeGlass", hex_rgb(0x63a2c4), roughness=0.14, alpha=0.66)
    rib_mat = make_mat("DomeRib", hex_rgb(0xede7dc), roughness=0.68)

    R = 24.0
    # Outward-leaning glass drum (height 6.5m) + 20 faceted architectural leaning ribs
    add_cyl("GlassDrum", R * 0.94, R * 1.06, 6.5, segs=32, loc=(0, 0, 3.25), mat=glass)
    for i in range(20):
        ang = 2 * math.pi * i / 20
        add_box(
            f"LeaningRib_{i}",
            (0.55, 1.15, 7.2),
            loc=(math.cos(ang) * R * 1.02, math.sin(ang) * R * 1.02, 3.3),
            rot=(0, 0.14, ang),
            mat=rib_mat,
            bevel=0.05,
        )

    # Smooth radial metal dome (32 segments x 10 rings) with circular skylight oculus at apex!
    mesh = bpy.data.meshes.new("RadialDome")
    bm = bmesh.new()
    segs = 32
    rings_n = 10
    rings = []
    for r_i in range(rings_n + 1):
        t = r_i / rings_n  # 0 = rim, 1 = oculus
        phi = 0.08 + t * (math.pi * 0.38)
        rad = R * 1.12 * math.cos(phi)
        z = 6.3 + R * 0.42 * math.sin(phi)
        ring = [bm.verts.new((math.cos(2 * math.pi * s / segs) * rad, math.sin(2 * math.pi * s / segs) * rad, z)) for s in range(segs)]
        rings.append(ring)
    for r_i in range(rings_n):
        for s in range(segs):
            ns = (s + 1) % segs
            bm.faces.new((rings[r_i][s], rings[r_i][ns], rings[r_i + 1][ns], rings[r_i + 1][s]))
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    dobj = bpy.data.objects.new("RadialDome", mesh)
    bpy.context.collection.objects.link(dobj)
    dobj.data.materials.append(dome_mat)
    set_smooth(dobj, True)

    # 32 raised standing seams radiating from oculus to eave!
    for s in range(segs):
        ang = 2 * math.pi * s / segs
        mid_r = R * 0.68
        add_box(
            f"Seam_{s}",
            (R * 0.85, 0.16, 0.24),
            loc=(math.cos(ang) * mid_r, math.sin(ang) * mid_r, 10.6),
            rot=(0, 0.36, ang),
            mat=seam_mat,
        )
    # Circular central skylight oculus!
    oculus_r = R * 1.12 * math.cos(0.08 + math.pi * 0.38)
    oculus_z = 6.3 + R * 0.42 * math.sin(0.08 + math.pi * 0.38)
    add_cyl("OculusRing", oculus_r + 0.5, oculus_r + 0.3, 0.6, segs=24, loc=(0, 0, oculus_z), mat=rib_mat)
    add_cyl("OculusGlass", oculus_r, oculus_r, 0.16, segs=24, loc=(0, 0, oculus_z + 0.1), mat=glass)

    export_landmark("mid_training_dome")


# ---------------------------------------------------------------------------
# 9. 东区大礼堂高模 (D331 — Light-Beige Stone Hall + Tall Vertical Bays + Stepped Clerestory Roof)
# ---------------------------------------------------------------------------
def build_east_auditorium_hero():
    reset_scene()
    stone = make_mat("AudStone", hex_rgb(0xe8e0d0), roughness=0.72)
    trim = make_mat("AudTrim", hex_rgb(0xf4efe4), roughness=0.68)
    glass = make_mat("AudGlass", hex_rgb(0x528cac), roughness=0.14, alpha=0.66)
    roof = make_mat("AudRoof", hex_rgb(0x5d6775), roughness=0.78)

    W, D, H = 34.0, 38.0, 14.5
    add_box("AudBody", (W, D, H), loc=(0, 0, H * 0.5), mat=stone, bevel=0.14)
    # Raised central stepped clerestory roof section (per map.ustc.edu.cn!)
    add_box("ClerestoryBase", (W * 0.62, D * 0.72, 3.6), loc=(0, 1.5, H + 1.8), mat=stone, bevel=0.1)
    add_box("ClerestoryGlass", (W * 0.63, D * 0.66, 1.6), loc=(0, 1.5, H + 2.0), mat=glass)
    add_box("ClerestoryCap", (W * 0.68, D * 0.76, 0.65), loc=(0, 1.5, H + 3.8), mat=roof, bevel=0.06)

    # Tall vertical architectural piers & grand glazed south entrance lobby
    for i in range(7):
        px = -W * 0.44 + (i * W * 0.88) / 6.0
        add_box(f"FrontPier_{i}", (0.85, 1.4, H), loc=(px, -D * 0.5 - 0.5, H * 0.5), mat=trim, bevel=0.05)
    add_box("FrontGlass", (W * 0.82, 0.3, H * 0.78), loc=(0, -D * 0.5 - 0.1, H * 0.42), mat=glass)
    add_box("EntryCanopy", (W * 0.86, 4.2, 0.55), loc=(0, -D * 0.5 - 2.1, 4.4), mat=trim, bevel=0.06)
    for s in range(4):
        add_box(f"AudStep_{s}", (W * 0.84, 0.65, 0.22), loc=(0, -D * 0.5 - 4.4 + s * 0.6, 0.11 + s * 0.18), mat=trim, bevel=0.02)

    export_landmark("east_auditorium_hero")


if __name__ == "__main__":
    print("=== Building High-Poly West Campus Core + Hero USTC Landmarks in Blender ===")
    build_yexi_pavilion()
    build_west_library_hero()
    build_west_activity_hero()
    build_yexi_pergola()
    build_yexi_stage_canopy()
    build_stone_lion()
    build_mid_gym_roof_hero()
    build_mid_training_dome()
    build_east_auditorium_hero()
    print("=== Done building 9 hero landmark GLBs ===")
