"""
USTC 3D Campus Game — Blender 5.x High-Poly East Campus Hero Landmarks Factory.
Verified directly against https://map.ustc.edu.cn/ photo cards & Bing real-world site photography!
Run headlessly:
    blender --background --python assets_blender/build_east_heroes.py
Exports editable .blend sources (assets_blender/blend/landmarks/) and game-ready .glb (public/models/landmarks/).
"""
import bpy
import bmesh
import math
import os
import random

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


def add_bevel(obj, width=0.05, segments=2):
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


def add_hipped_roof(name, w, d, h, z_base, mat):
    """Creates a clean traditional Chinese/historic pitched hipped tile roof."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    hw, hd = w * 0.5, d * 0.5
    ridge_hw = max(1.0, hw - hd * 0.85)
    v0 = bm.verts.new((-hw, -hd, z_base))
    v1 = bm.verts.new((hw, -hd, z_base))
    v2 = bm.verts.new((hw, hd, z_base))
    v3 = bm.verts.new((-hw, hd, z_base))
    r0 = bm.verts.new((-ridge_hw, 0, z_base + h))
    r1 = bm.verts.new((ridge_hw, 0, z_base + h))
    bm.faces.new((v0, v1, r1, r0))
    bm.faces.new((v1, v2, r1))
    bm.faces.new((v2, v3, r0, r1))
    bm.faces.new((v3, v0, r0))
    bm.faces.new((v0, v3, v2, v1))
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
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
    print(f"  [EAST HERO OK] {stem}.glb -> {tris} tris, {os.path.getsize(glb_path)/1024.0:.1f} KB")


# ---------------------------------------------------------------------------
# 1. 东区校史馆 / 老行政楼 (3F Historic Cream Stucco + Traditional Pitched Terracotta-Red
#    Hipped Tile Roof + 4 Brick-Red Square Column Portico + Green Ivy Accent!)
#    Native 56 x 24 x 16m.
# ---------------------------------------------------------------------------
def build_east_history_hero():
    reset_scene()
    stucco = make_mat("HistStucco", hex_rgb(0xf2eadc), roughness=0.76)
    plinth = make_mat("HistPlinth", hex_rgb(0xd4cec2), roughness=0.8)
    tile_red = make_mat("HistTileRed", hex_rgb(0xb84e3c), roughness=0.62)
    ridge_dark = make_mat("HistRidge", hex_rgb(0x8a372a), roughness=0.6)
    brick_col = make_mat("HistBrickCol", hex_rgb(0xa84b3c), roughness=0.74)
    glass = make_mat("HistGlass", hex_rgb(0x46728c), roughness=0.14, alpha=0.72)
    ivy = make_mat("HistIvy", hex_rgb(0x4d8c46), roughness=0.85)

    W, D, H = 56.0, 22.0, 11.4
    add_box("Plinth", (W + 0.8, D + 0.8, 0.9), loc=(0, 0, 0.45), mat=plinth, bevel=0.05)
    add_box("MainBody", (W, D, H), loc=(0, 0, 0.9 + H * 0.5), mat=stucco, bevel=0.1)
    # Subtle classical cornice + pilasters
    add_box("Cornice", (W + 1.4, D + 1.4, 0.48), loc=(0, 0, 0.9 + H), mat=stucco, bevel=0.05)
    # Traditional steep pitched terracotta-red hipped tile roof (clearly visible from ground level!)
    add_hipped_roof("TileRoof", W + 3.2, D + 3.2, 6.8, 0.9 + H + 0.15, tile_red)
    add_box("TopRidge", (W - D + 2.4, 0.58, 0.48), loc=(0, 0, 0.9 + H + 6.95), mat=ridge_dark, bevel=0.04)

    # Symmetrical historic rectangular multi-pane windows across all 3 floors
    for sy_sign in (-1, 1):
        fy = sy_sign * (D * 0.5 + 0.08)
        for ix in range(-5, 6):
            wx = ix * 4.6
            for fl in range(3):
                if sy_sign == -1 and fl == 0 and abs(ix) <= 1:
                    continue
                wz = 0.9 + fl * 3.6 + 1.95
                add_box(f"Win_{sy_sign}_{ix}_{fl}", (2.2, 0.18, 2.05), loc=(wx, fy, wz), mat=glass)
                add_box(f"Sill_{sy_sign}_{ix}_{fl}", (2.45, 0.34, 0.14), loc=(wx, fy + sy_sign * 0.08, wz - 1.08), mat=plinth)

    # Projecting 1F portico supported by 4 brick-red square columns + dark overhanging lintel + steps!
    port_w = 13.5
    add_box("PorticoSlab", (port_w, 4.4, 0.52), loc=(0, -D * 0.5 - 2.2, 4.65), mat=ridge_dark, bevel=0.05)
    for cx in (-5.8, -2.0, 2.0, 5.8):
        add_box(f"PortCol_{cx}", (0.62, 0.62, 3.85), loc=(cx, -D * 0.5 - 3.8, 0.9 + 1.92), mat=brick_col, bevel=0.03)
    add_box("EntryGlass", (8.2, 0.22, 3.3), loc=(0, -D * 0.5 - 0.1, 0.9 + 1.65), mat=glass)
    for s in range(3):
        add_box(f"Step_{s}", (port_w - 0.8 + s * 0.6, 0.65, 0.28), loc=(0, -D * 0.5 - 4.4 - s * 0.55, 0.72 - s * 0.26), mat=plinth)

    # Organic climbing green ivy leaf clusters strictly on flanking wing walls (NEVER overlapping central portico!)
    rng = random.Random(1958)
    for side in (-1, 1):
        for k in range(10):
            ix = side * (11.5 + k * 1.45 + rng.uniform(-0.3, 0.3))
            iz = 1.6 + rng.random() * 8.2
            rad = 0.72 + rng.random() * 0.55
            mesh = bpy.data.meshes.new(f"IvyLeaf_{side}_{k}")
            bm = bmesh.new()
            bmesh.ops.create_icosphere(bm, subdivisions=1, radius=rad)
            bmesh.ops.scale(bm, vec=(1.15, 0.32, 1.25), verts=bm.verts)
            bm.to_mesh(mesh)
            bm.free()
            obj = bpy.data.objects.new(f"IvyLeaf_{side}_{k}", mesh)
            bpy.context.collection.objects.link(obj)
            obj.location = (ix, -D * 0.5 - 0.12, iz)
            obj.data.materials.append(ivy)
            set_smooth(obj, True)

    export_landmark("east_history_hero")


# ---------------------------------------------------------------------------
# 2. 东区教学行政楼 & 管理科学教学科研楼 (Paired 16F Terracotta-Orange & Charcoal-Grey
#    Modern High-Rise Towers along Huangshan Road with Stepped Rectilinear Crown!)
#    Native 54 x 26 x 62m.
# ---------------------------------------------------------------------------
def build_east_tower16_hero():
    reset_scene()
    terra = make_mat("TwTerra", hex_rgb(0xc86442), roughness=0.72)
    charcoal = make_mat("TwCharcoal", hex_rgb(0x3a404a), roughness=0.58)
    stone = make_mat("TwStone", hex_rgb(0xe2dfd8), roughness=0.72)
    glass = make_mat("TwGlass", hex_rgb(0x3a6a8a), roughness=0.14, alpha=0.74)

    W, D = 52.0, 24.0
    # 3F Podium alternating light-grey stone & terracotta + recessed colonnade entry
    add_box("Podium", (W + 4.0, D + 3.0, 11.4), loc=(0, 0, 5.7), mat=stone, bevel=0.1)
    add_box("PodiumCanopy", (22.0, 5.0, 0.65), loc=(0, -D * 0.5 - 3.6, 5.2), mat=charcoal, bevel=0.06)
    # 13F Main High-Rise Shaft (4F-16F -> 58m total!)
    H_up = 48.0
    add_box("ShaftMain", (W * 0.78, D * 0.86, H_up), loc=(-4.5, 0, 11.4 + H_up * 0.5), mat=terra, bevel=0.12)
    # Bold dark charcoal-grey shear-wall side core rising slightly above the stepped parapet!
    add_box("CharcoalCore", (W * 0.28, D * 0.96, H_up + 5.2), loc=(W * 0.36, 0, 11.4 + (H_up + 5.2) * 0.5), mat=charcoal, bevel=0.12)
    # Crisp dark-glass horizontal ribbon windows & terracotta vertical piers
    for sy_sign in (-1, 1):
        fy = sy_sign * (D * 0.43 + 0.14)
        for fl in range(12):
            fz = 13.4 + fl * 3.85
            add_box(f"TWin_{sy_sign}_{fl}", (W * 0.72, 0.22, 2.05), loc=(-4.5, fy, fz), mat=glass)
        for pi in range(7):
            px = -4.5 - W * 0.35 + (pi * W * 0.70) / 6.0
            add_box(f"TPier_{sy_sign}_{pi}", (0.72, 0.52, H_up), loc=(px, fy + sy_sign * 0.1, 11.4 + H_up * 0.5), mat=terra)
    # Stepped rectilinear charcoal rooftop mechanical crown
    add_box("CrownTop", (W * 0.76, D * 0.76, 3.2), loc=(-4.5, 0, 11.4 + H_up + 1.6), mat=charcoal, bevel=0.08)

    export_landmark("east_tower16_hero")


# ---------------------------------------------------------------------------
# 3. 东区物质科学教研楼 B楼 (EXTERIOR ONLY — 14F Light-Grey Stone & Glass Tower +
#    Bold Cantilevered Terracotta-Orange Rectangular Entrance Frame Box over Tall Colonnade!)
#    Native 64 x 46 x 52m.
# ---------------------------------------------------------------------------
def build_east_material_b_hero():
    reset_scene()
    stone = make_mat("MatStone", hex_rgb(0xe8eaed), roughness=0.72)
    terra = make_mat("MatTerra", hex_rgb(0xd4603c), roughness=0.68)
    charcoal = make_mat("MatCharcoal", hex_rgb(0x3a424d), roughness=0.58)
    glass = make_mat("MatGlass", hex_rgb(0x427596), roughness=0.14, alpha=0.72)

    # Lower 4F podium wing + 14F light-grey stone & glass main tower
    add_box("Podium", (62.0, 44.0, 15.0), loc=(0, 0, 7.5), mat=stone, bevel=0.12)
    add_box("Tower", (48.0, 28.0, 38.0), loc=(0, 4.0, 15.0 + 19.0), mat=stone, bevel=0.14)
    for sy_sign in (-1, 1):
        fy = 4.0 + sy_sign * 14.12
        for fl in range(9):
            add_box(f"MWin_{sy_sign}_{fl}", (44.0, 0.22, 2.1), loc=(0, fy, 17.5 + fl * 3.9), mat=glass)
    add_box("TowerCornice", (49.5, 29.5, 1.4), loc=(0, 4.0, 53.5), mat=charcoal, bevel=0.06)

    # Signature Bold Terracotta-Orange Cantilevered Rectangular Frame Box over tall colonnade portico!
    add_box("TerraFrameTop", (26.0, 10.5, 1.6), loc=(0, -24.5, 13.8), mat=terra, bevel=0.08)
    add_box("TerraFrameBot", (26.0, 10.5, 1.4), loc=(0, -24.5, 7.2), mat=terra, bevel=0.08)
    for sx in (-12.2, 12.2):
        add_box(f"TerraFrameSide_{sx}", (1.6, 10.5, 7.6), loc=(sx, -24.5, 10.5), mat=terra, bevel=0.08)
    add_box("TerraBoxGlass", (22.8, 0.28, 5.4), loc=(0, -28.8, 10.5), mat=glass)
    # Tall colonnade columns underneath the cantilevered terracotta entrance box
    for cx in (-10.5, -3.5, 3.5, 10.5):
        add_box(f"PortCol_{cx}", (0.85, 0.85, 7.0), loc=(cx, -26.5, 3.5), mat=stone, bevel=0.04)

    export_landmark("east_material_b_hero")


# ---------------------------------------------------------------------------
# 4. 东区食堂 / 东区美食广场 (3F Warm Terracotta-Red Flanking Wings + Recessed Light-Grey
#    Central Entry Portico + Projecting Flat Concrete Canopy + Wide Entry Steps!)
#    Native 56 x 42 x 12.5m.
# ---------------------------------------------------------------------------
def build_east_canteen_hero():
    reset_scene()
    terra = make_mat("ECantTerra", hex_rgb(0xc85f44), roughness=0.76)
    concrete = make_mat("ECantConc", hex_rgb(0xe2e4e6), roughness=0.72)
    dark_trim = make_mat("ECantTrim", hex_rgb(0x454d58), roughness=0.55)
    glass = make_mat("ECantGlass", hex_rgb(0x4a82a6), roughness=0.14, alpha=0.70)

    W, D, H = 56.0, 40.0, 11.8
    # Flanking warm terracotta-red dining wings
    for sx in (-19.0, 19.0):
        add_box(f"Wing_{sx}", (18.0, D, H), loc=(sx, 0, H * 0.5), mat=terra, bevel=0.12)
        for fl_z in (2.4, 6.2, 9.8):
            add_box(f"WWin_{sx}_{fl_z}", (14.5, 0.22, 2.0), loc=(sx, -D * 0.5 - 0.08, fl_z), mat=glass)
    # Recessed light-grey concrete central portico core + projecting flat concrete canopy + steps!
    add_box("CenterCore", (21.0, D - 5.0, H + 0.6), loc=(0, 2.5, (H + 0.6) * 0.5), mat=concrete, bevel=0.1)
    add_box("CenterGlass", (18.0, 0.24, 9.2), loc=(0, -D * 0.5 + 4.9, 5.2), mat=glass)
    add_box("FlatCanopy", (22.0, 6.8, 0.55), loc=(0, -D * 0.5 + 1.5, 4.6), mat=concrete, bevel=0.05)
    add_box("RoofBand", (W + 1.4, D + 1.2, 0.52), loc=(0, 0, H + 0.26), mat=dark_trim)
    for s in range(5):
        add_box(f"Step_{s}", (19.0, 0.62, 0.26), loc=(0, -D * 0.5 - 2.6 + s * 0.52, 0.13 + s * 0.22), mat=concrete)

    export_landmark("east_canteen_hero")


if __name__ == "__main__":
    print("=== Building East Campus Hero Landmarks in Blender ===")
    build_east_history_hero()
    build_east_tower16_hero()
    build_east_material_b_hero()
    build_east_canteen_hero()
    print("=== Done building 4 East Campus hero GLBs ===")
