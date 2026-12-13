"""
USTC 3D Campus Game — Blender 5.x High-Poly West Campus Batch 2 + Mid Campus Hero Landmarks Factory.
Verified directly against https://map.ustc.edu.cn/ photo cards & Bing real-world site photography!
Run headlessly:
    blender --background --python assets_blender/build_west_mid_batch2.py
Exports editable .blend sources (assets_blender/blend/landmarks/) and game-ready .glb (public/models/landmarks/).
"""
import bpy
import bmesh
import math
import os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_GLB = os.path.join(ROOT, "public", "models", "landmarks")
OUT_BLEND = os.path.join(ROOT, "assets_blender", "blend", "landmarks")
os.makedirs(OUT_GLB, exist_ok=True)
os.makedirs(OUT_BLEND, exist_ok=True)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def hex_rgb(h):
    return (((h >> 16) & 255) / 255.0, ((h >> 8) & 255) / 255.0, (h & 255) / 255.0)


def make_mat(name, rgba, roughness=0.72, metallic=0.0, alpha=1.0):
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


def add_cyl(name, r1, r2, depth, segs=24, loc=(0, 0, 0), rot=(0, 0, 0), mat=None, smooth=True):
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
    print(f"  [HERO2 OK] {stem}.glb -> {tris} tris, {os.path.getsize(glb_path)/1024.0:.1f} KB")


# ---------------------------------------------------------------------------
# 1. 国家同步辐射实验室 (NSRL — Iconic Circular Silver-White Storage Ring Drum + Radial Dome +
#    Clerestory Window Ring + Outer Beamline Annex + Red-Brick Linac Wing + Tall Red-Brick Chimney!)
#    Native footprint ~100 x 56m, scaled onto skl_synchrotron (179 x 88m) at runtime.
# ---------------------------------------------------------------------------
def build_west_synchrotron_hero():
    reset_scene()
    silver = make_mat("NSRLSilver", hex_rgb(0xe3e7ec), roughness=0.42, metallic=0.38)
    roof_metal = make_mat("NSRLRoof", hex_rgb(0xc8cfd8), roughness=0.45, metallic=0.48)
    rib_dark = make_mat("NSRLRib", hex_rgb(0x6e7885), roughness=0.48, metallic=0.55)
    annex_stone = make_mat("NSRLAnnex", hex_rgb(0xd8d2c6), roughness=0.76)
    brick_red = make_mat("NSRLBrick", hex_rgb(0xb85842), roughness=0.78)
    trim_white = make_mat("NSRLTrim", hex_rgb(0xf2efe8), roughness=0.68)
    glass = make_mat("NSRLGlass", hex_rgb(0x3f6f8c), roughness=0.14, alpha=0.72)

    # Circular Storage Ring Hall (环大厅) on East/Center side (X = +12)
    rx = 12.0
    R_outer = 25.0
    R_drum = 20.5
    # Stepped lower 1F-2F outer beamline equipment ring annex
    add_cyl("OuterAnnex", R_outer, R_outer, 6.2, segs=36, loc=(rx, 0, 3.1), mat=annex_stone)
    add_cyl("AnnexCornice", R_outer + 0.5, R_outer + 0.5, 0.45, segs=36, loc=(rx, 0, 6.3), mat=trim_white)
    # Main silver-white cylindrical storage-ring drum + upper dark-glass clerestory ribbon ring
    add_cyl("RingDrumLower", R_drum, R_drum, 8.8, segs=36, loc=(rx, 0, 6.2 + 4.4), mat=silver)
    add_cyl("ClerestoryGlass", R_drum + 0.12, R_drum + 0.12, 2.0, segs=36, loc=(rx, 0, 12.8), mat=glass)
    add_cyl("DrumEave", R_drum + 1.0, R_drum + 0.9, 0.65, segs=36, loc=(rx, 0, 15.2), mat=trim_white)
    # Shallow conical radial-ribbed metallic roof + central ventilation cupola
    add_cyl("RingRoofCone", R_drum + 0.9, 3.8, 3.4, segs=36, loc=(rx, 0, 17.2), mat=roof_metal)
    add_cyl("RoofCupola", 4.2, 4.0, 1.5, segs=24, loc=(rx, 0, 19.3), mat=silver)
    for i in range(24):
        ang = 2 * math.pi * i / 24
        mid_r = (R_drum + 4.2) * 0.5
        add_box(
            f"RoofRib_{i}",
            (R_drum - 3.6, 0.22, 0.28),
            loc=(rx + math.cos(ang) * mid_r, math.sin(ang) * mid_r, 17.35),
            rot=(0, 0.19, ang),
            mat=rib_dark,
        )
    # Vertical architectural drum mullions around clerestory
    for i in range(24):
        ang = 2 * math.pi * i / 24
        add_box(
            f"DrumPier_{i}",
            (0.35, 0.48, 9.2),
            loc=(rx + math.cos(ang) * (R_drum + 0.18), math.sin(ang) * (R_drum + 0.18), 10.6),
            rot=(0, 0, ang),
            mat=trim_white,
        )

    # Adjoining Red-Brick Linear Accelerator & Office Wing extending West (-X)
    add_box("LinacWing", (42.0, 22.0, 11.2), loc=(-26.0, 0, 5.6), mat=brick_red, bevel=0.14)
    for fz in (3.6, 7.2, 11.2):
        add_box(f"LinacBand_{fz}", (42.6, 22.6, 0.42), loc=(-26.0, 0, fz), mat=trim_white, bevel=0.05)
    for sy in (-11.15, 11.15):
        for bx in (-42, -35, -28, -21, -14):
            for fl in (1.9, 5.5, 9.1):
                add_box(f"LWin_{sy}_{bx}_{fl}", (4.2, 0.22, 1.85), loc=(bx, sy, fl), mat=glass)

    # Iconic Tall Red-Brick Vent Smokestack rising behind the complex!
    add_cyl("ChimneyBase", 2.2, 1.8, 6.0, segs=16, loc=(-12.0, 16.5, 3.0), mat=brick_red)
    add_cyl("ChimneyShaft", 1.8, 1.15, 22.0, segs=16, loc=(-12.0, 16.5, 17.0), mat=brick_red)
    add_cyl("ChimneyRing1", 1.55, 1.55, 0.45, segs=16, loc=(-12.0, 16.5, 22.0), mat=trim_white)
    add_cyl("ChimneyRing2", 1.32, 1.32, 0.55, segs=16, loc=(-12.0, 16.5, 27.6), mat=trim_white)

    export_landmark("west_synchrotron_hero")


# ---------------------------------------------------------------------------
# 2. 西区生命科学楼 (10F-12F Light-Beige Stone Slab Split by Recessed Vertical Dark-Glass Atrium!)
#    Native 54 x 42 x 38m, South front facing -Y (-> +Z in Three.js).
# ---------------------------------------------------------------------------
def build_west_life_science_hero():
    reset_scene()
    stone = make_mat("LifeStone", hex_rgb(0xe8dfd0), roughness=0.72)
    trim = make_mat("LifeTrim", hex_rgb(0xf4f0e8), roughness=0.68)
    glass = make_mat("LifeGlass", hex_rgb(0x3a6d8c), roughness=0.14, alpha=0.72)
    steel = make_mat("LifeSteel", hex_rgb(0x454e59), roughness=0.4, metallic=0.6)

    # Twin symmetrical 10F stone wings flanking central recessed vertical dark-glass atrium
    H = 36.0
    for sx in (-16.0, 16.0):
        add_box(f"Wing_{sx}", (20.0, 32.0, H), loc=(sx, 0, H * 0.5), mat=stone, bevel=0.14)
        for fl in range(1, 10):
            fz = fl * 3.6
            add_box(f"Band_{sx}_{fl}", (20.5, 32.5, 0.28), loc=(sx, 0, fz), mat=trim)
            for sy_sign in (-1, 1):
                add_box(f"RibWin_{sx}_{fl}_{sy_sign}", (16.5, 0.22, 1.85), loc=(sx, sy_sign * 16.08, fz - 1.65), mat=glass)
    # Recessed dark-glass central vertical atrium core + mullions
    add_box("CenterAtrium", (14.0, 26.0, H + 1.8), loc=(0, 1.0, (H + 1.8) * 0.5), mat=glass)
    for mx in (-5.5, -2.75, 0, 2.75, 5.5):
        add_box(f"AtrMull_{mx}", (0.24, 0.35, H + 1.8), loc=(mx, -12.05, (H + 1.8) * 0.5), mat=steel)
    for fl in range(1, 10):
        add_box(f"AtrTrans_{fl}", (14.2, 0.35, 0.22), loc=(0, -12.05, fl * 3.6), mat=steel)
    # Entrance canopy & stepped mechanical roof crown
    add_box("EntryCanopy", (18.0, 5.5, 0.55), loc=(0, -14.8, 4.4), mat=trim, bevel=0.06)
    add_box("CrownFrame", (52.0, 32.6, 1.4), loc=(0, 0, H + 0.7), mat=trim, bevel=0.08)
    add_box("MechPent", (28.0, 18.0, 3.8), loc=(0, 2.0, H + 3.2), mat=stone, bevel=0.08)

    export_landmark("west_life_science_hero")


# ---------------------------------------------------------------------------
# 3. 西区新学生食堂 / 芳华与西苑餐厅 (2F-3F Stone & Warm Brick + Grand Exterior 2F Staircase!)
#    Native 46 x 34 x 12.5m.
# ---------------------------------------------------------------------------
def build_west_canteen_hero():
    reset_scene()
    stone = make_mat("CantStone", hex_rgb(0xdcd6cb), roughness=0.76)
    brick = make_mat("CantBrick", hex_rgb(0xc67c5c), roughness=0.78)
    trim = make_mat("CantTrim", hex_rgb(0xf2eee5), roughness=0.68)
    canopy_dark = make_mat("CantCanopy", hex_rgb(0x46505e), roughness=0.52)
    glass = make_mat("CantGlass", hex_rgb(0x528db0), roughness=0.14, alpha=0.68)

    W, D, H = 46.0, 32.0, 11.4
    add_box("Base1F", (W, D, 4.2), loc=(0, 0, 2.1), mat=stone, bevel=0.1)
    add_box("Upper23F", (W + 1.2, D + 0.8, 7.2), loc=(0, 0, 4.2 + 3.6), mat=brick, bevel=0.12)
    add_box("RoofSlab", (W + 2.4, D + 2.2, 0.65), loc=(0, 0, H + 0.32), mat=trim, bevel=0.06)
    # Wide horizontal dining hall windows on South & North
    for sy_sign in (-1, 1):
        fy = sy_sign * (D * 0.5 + 0.45)
        for fl_z in (2.2, 6.0, 9.5):
            add_box(f"CWin_{sy_sign}_{fl_z}", (W - 5.0, 0.22, 2.1), loc=(0, fy, fl_z), mat=glass)
    # Projecting dark-grey entrance canopy + grand exterior staircase ascending to 2F dining terrace!
    add_box("EntryCanopy", (18.0, 4.6, 0.48), loc=(0, -D * 0.5 - 2.3, 4.35), mat=canopy_dark, bevel=0.05)
    add_box("Terrace2F", (16.0, 4.2, 0.36), loc=(0, -D * 0.5 - 2.1, 4.05), mat=stone, bevel=0.04)
    for s in range(12):
        add_box(
            f"Stair_{s}",
            (9.5, 0.52, 0.34),
            loc=(0, -D * 0.5 - 8.6 + s * 0.44, 0.17 + s * 0.32),
            mat=stone,
            bevel=0.02,
        )

    export_landmark("west_canteen_hero")


# ---------------------------------------------------------------------------
# 4. 中区桃李苑食堂 / 学生生活活动中心 (White Vertical-Fin Facade + Terracotta Core Tower +
#    Double-Height Glazed Lower Dining + Wide Exterior Entrance Staircase!)
#    Native 56 x 40 x 19m.
# ---------------------------------------------------------------------------
def build_mid_taoliyuan_hero():
    reset_scene()
    white_fin = make_mat("TaoWhite", hex_rgb(0xf2f0ea), roughness=0.65)
    terra = make_mat("TaoTerra", hex_rgb(0xd4623f), roughness=0.72)
    stone = make_mat("TaoStone", hex_rgb(0xdcd6cb), roughness=0.76)
    glass = make_mat("TaoGlass", hex_rgb(0x4d89ad), roughness=0.14, alpha=0.68)

    W, D = 54.0, 36.0
    # Lower double-height glazed dining podium (7.6m)
    add_box("DiningBase", (W, D, 7.6), loc=(0, 0, 3.8), mat=stone, bevel=0.1)
    add_box("DiningGlassS", (W - 3.0, 0.25, 6.4), loc=(0, -D * 0.5 - 0.08, 3.9), mat=glass)
    add_box("DiningGlassN", (W - 3.0, 0.25, 6.4), loc=(0, D * 0.5 + 0.08, 3.9), mat=glass)
    # Upper white vertical-fin wing (3F-4F)
    add_box("UpperWing", (W + 1.0, D - 2.0, 7.8), loc=(0, 0, 7.6 + 3.9), mat=white_fin, bevel=0.12)
    for i in range(17):
        fx = -W * 0.46 + (i * W * 0.92) / 16.0
        add_box(f"FinS_{i}", (0.34, 1.1, 7.8), loc=(fx, -D * 0.5 + 0.6, 11.5), mat=white_fin, bevel=0.03)
        add_box(f"FinN_{i}", (0.34, 1.1, 7.8), loc=(fx, D * 0.5 - 0.6, 11.5), mat=white_fin, bevel=0.03)
    # Iconic Terracotta-Orange Accent Core Tower rising on East side!
    add_box("TerraCore", (15.0, 16.0, 19.5), loc=(16.5, -2.0, 9.75), mat=terra, bevel=0.12)
    add_box("TerraGlass", (11.0, 0.28, 13.5), loc=(16.5, -10.1, 11.2), mat=glass)
    # Wide exterior grand staircase & entrance terrace on South plaza
    add_box("PodiumDeck", (20.0, 4.5, 0.42), loc=(-6.0, -D * 0.5 - 2.25, 3.6), mat=stone, bevel=0.04)
    for s in range(10):
        add_box(
            f"TaoStep_{s}",
            (14.0, 0.58, 0.36),
            loc=(-6.0, -D * 0.5 - 8.2 + s * 0.48, 0.18 + s * 0.34),
            mat=stone,
            bevel=0.02,
        )

    export_landmark("mid_taoliyuan_hero")


if __name__ == "__main__":
    print("=== Building West Batch 2 & Mid Campus Hero Landmarks in Blender ===")
    build_west_synchrotron_hero()
    build_west_life_science_hero()
    build_west_canteen_hero()
    build_mid_taoliyuan_hero()
    print("=== Done building 4 West/Mid Batch 2 hero GLBs ===")
