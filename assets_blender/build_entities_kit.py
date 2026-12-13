"""
USTC 3D Campus Game — Blender 5.x High-Poly Entities, Vehicles, NPCs & Campus Micro-Props Factory.
Run headlessly:
    blender --background --python assets_blender/build_entities_kit.py
Exports editable .blend sources (assets_blender/blend/entities/) and game-ready .glb (public/models/entities/).
"""
import bpy
import bmesh
import math
import os
import random
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_GLB = os.path.join(ROOT, "public", "models", "entities")
OUT_BLEND = os.path.join(ROOT, "assets_blender", "blend", "entities")
os.makedirs(OUT_GLB, exist_ok=True)
os.makedirs(OUT_BLEND, exist_ok=True)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def hex_rgb(h):
    return (((h >> 16) & 255) / 255.0, ((h >> 8) & 255) / 255.0, (h & 255) / 255.0)


def make_mat(name, rgba, roughness=0.68, metallic=0.0, alpha=1.0, emission=None, emission_strength=0.0):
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


def add_bevel(obj, width=0.03, segments=2):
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


def add_sphere(name, r, loc=(0, 0, 0), scale=(1, 1, 1), subdiv=2, mat=None, noise=0.0, seed=1):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=r)
    rng = random.Random(seed)
    for v in bm.verts:
        wob = 1.0 + (noise * (rng.random() - 0.5) if noise > 0 else 0.0)
        v.co.x *= scale[0] * wob
        v.co.y *= scale[1] * wob
        v.co.z *= scale[2] * wob
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
    if mat:
        obj.data.materials.append(mat)
    set_smooth(obj, True)
    return obj


def export_entity(stem):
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
    print(f"  [ENTITY OK] {stem}.glb -> {tris} tris, {os.path.getsize(glb_path)/1024.0:.1f} KB")


# ---------------------------------------------------------------------------
# 1. USTC Campus Shuttle Bus (科大校园班车 — Blue & Cream Anime Coach, facing +Y -> -Z)
# ---------------------------------------------------------------------------
def build_campus_shuttle_bus():
    reset_scene()
    body_white = make_mat("BusWhite", hex_rgb(0xf6f5ef), roughness=0.35)
    ustc_blue = make_mat("BusUSTCBlue", hex_rgb(0x2867b2), roughness=0.32)
    gold_stripe = make_mat("BusStripe", hex_rgb(0xe8a838), roughness=0.35)
    glass = make_mat("BusGlass", hex_rgb(0x3a6482), roughness=0.14, alpha=0.72)
    tire = make_mat("BusTire", hex_rgb(0x262b32), roughness=0.88)
    rim = make_mat("BusRim", hex_rgb(0xd4dce4), roughness=0.3, metallic=0.75)
    headlight = make_mat("BusLight", hex_rgb(0xfff9de), emission=hex_rgb(0xffefc2), emission_strength=0.9)
    taillight = make_mat("BusTail", hex_rgb(0xe8483c), emission=hex_rgb(0xe8483c), emission_strength=0.7)
    roof_ac = make_mat("BusAC", hex_rgb(0xe3e7ec), roughness=0.5)

    # Main rounded bus hull (W=2.45m, L=8.6m, H=2.75m, front at -Y -> +Z in Three.js)
    add_box("BusLower", (2.42, 8.4, 1.05), loc=(0, 0, 0.96), mat=ustc_blue, bevel=0.14)
    add_box("BusStripe", (2.46, 8.44, 0.14), loc=(0, 0, 1.46), mat=gold_stripe, bevel=0.02)
    add_box("BusUpper", (2.38, 8.32, 1.45), loc=(0, 0, 2.22), mat=body_white, bevel=0.18)
    # Panoramic windshield & side windows
    add_box("Windshield", (2.18, 0.14, 1.15), loc=(0, -4.16, 2.18), rot=(0.1, 0, 0), mat=glass, bevel=0.03)
    add_box("RearWindow", (2.06, 0.12, 0.95), loc=(0, 4.15, 2.22), mat=glass)
    for sx in (-1.20, 1.20):
        for wy in (-2.5, -0.7, 1.1, 2.8):
            add_box(f"SideWin_{sx}_{wy}", (0.08, 1.55, 0.98), loc=(sx, wy, 2.22), mat=glass)
    # Roof AC pod + LED route header
    add_box("RoofAC", (1.65, 2.9, 0.34), loc=(0, 0.2, 3.06), mat=roof_ac, bevel=0.08)
    add_box("LedSign", (1.35, 0.12, 0.24), loc=(0, -4.18, 2.82), mat=headlight)
    # Bumpers, headlights, taillights & mirrors
    add_box("FrontBumper", (2.48, 0.26, 0.34), loc=(0, -4.22, 0.56), mat=roof_ac, bevel=0.05)
    add_box("RearBumper", (2.48, 0.24, 0.34), loc=(0, 4.22, 0.56), mat=roof_ac, bevel=0.05)
    for sx in (-0.88, 0.88):
        add_box(f"HeadL_{sx}", (0.36, 0.12, 0.18), loc=(sx, -4.22, 0.95), mat=headlight, bevel=0.02)
        add_box(f"TailL_{sx}", (0.34, 0.12, 0.24), loc=(sx, 4.21, 1.02), mat=taillight, bevel=0.02)
        add_box(f"Mirror_{sx}", (0.14, 0.22, 0.32), loc=(sx * 1.48, -3.95, 2.1), mat=tire, bevel=0.02)
    # 4 Wheels
    for wx in (-1.16, 1.16):
        for wy in (-2.55, 2.55):
            add_cyl(f"Tire_{wx}_{wy}", 0.48, 0.48, 0.28, segs=18, loc=(wx, wy, 0.48), rot=(0, math.pi / 2, 0), mat=tire)
            add_cyl(f"Rim_{wx}_{wy}", 0.28, 0.28, 0.30, segs=12, loc=(wx, wy, 0.48), rot=(0, math.pi / 2, 0), mat=rim)

    export_entity("campus_shuttle_bus")


# ---------------------------------------------------------------------------
# 2. Stylized Anime City Car (for Jinzhai Viaduct & Huangshan Road traffic)
# ---------------------------------------------------------------------------
def build_traffic_car():
    reset_scene()
    paint = make_mat("CarPaint", hex_rgb(0xf2f4f7), roughness=0.28, metallic=0.2)
    cabin_glass = make_mat("CarGlass", hex_rgb(0x3b5870), roughness=0.14, alpha=0.75)
    tire = make_mat("CarTire", hex_rgb(0x22262c), roughness=0.88)
    rim = make_mat("CarRim", hex_rgb(0xcbd2da), roughness=0.3, metallic=0.7)
    hl = make_mat("CarHL", hex_rgb(0xfff7d6), emission=hex_rgb(0xfff0b8), emission_strength=0.9)
    tl = make_mat("CarTL", hex_rgb(0xe8423a), emission=hex_rgb(0xe8423a), emission_strength=0.7)

    add_box("Chassis", (1.82, 4.35, 0.68), loc=(0, 0, 0.62), mat=paint, bevel=0.14)
    add_box("Cabin", (1.56, 2.15, 0.62), loc=(0, 0.15, 1.20), mat=paint, bevel=0.14)
    add_box("GlassWrap", (1.60, 1.92, 0.46), loc=(0, 0.15, 1.22), mat=cabin_glass, bevel=0.06)
    for sx in (-0.65, 0.65):
        add_box(f"HL_{sx}", (0.34, 0.12, 0.16), loc=(sx, -2.16, 0.68), mat=hl, bevel=0.02)
        add_box(f"TL_{sx}", (0.34, 0.12, 0.16), loc=(sx, 2.16, 0.70), mat=tl, bevel=0.02)
    for wx in (-0.88, 0.88):
        for wy in (-1.32, 1.32):
            add_cyl(f"W_{wx}_{wy}", 0.34, 0.34, 0.22, segs=16, loc=(wx, wy, 0.34), rot=(0, math.pi / 2, 0), mat=tire)
            add_cyl(f"R_{wx}_{wy}", 0.20, 0.20, 0.24, segs=10, loc=(wx, wy, 0.34), rot=(0, math.pi / 2, 0), mat=rim)

    export_entity("traffic_car")


# ---------------------------------------------------------------------------
# 3. USTC Curved Glass Bus Shelter (济慈路×英才路公交站)
# ---------------------------------------------------------------------------
def build_bus_stop_ustc():
    reset_scene()
    steel = make_mat("StopSteel", hex_rgb(0x3a495c), roughness=0.38, metallic=0.68)
    ustc_blue = make_mat("StopBlue", hex_rgb(0x2867b2), roughness=0.45)
    glass = make_mat("StopGlass", hex_rgb(0x7ac0e0), roughness=0.14, alpha=0.52)
    wood = make_mat("StopWood", hex_rgb(0xc68b58), roughness=0.65)
    board = make_mat("StopBoard", hex_rgb(0xfaf8f2), roughness=0.4, emission=hex_rgb(0xfffdf2), emission_strength=0.25)

    W = 6.2
    add_box("CurbPad", (W + 0.8, 2.6, 0.14), loc=(0, 0, 0.07), mat=make_mat("StopCurb", hex_rgb(0xd8d2c6)), bevel=0.03)
    for sx in (-2.7, 0.0, 2.7):
        add_cyl(f"Post_{sx}", 0.075, 0.075, 2.75, segs=10, loc=(sx, 0.78, 1.48), mat=steel)
        add_box(f"RoofArm_{sx}", (0.10, 2.35, 0.10), loc=(sx, 0.0, 2.86), rot=(-0.12, 0, 0), mat=steel, bevel=0.02)
    # Arched glass roof canopy
    add_box("CanopyGlass", (W + 0.5, 2.45, 0.08), loc=(0, 0.0, 2.94), rot=(-0.12, 0, 0), mat=glass)
    add_box("FrontFascia", (W + 0.5, 0.14, 0.28), loc=(0, -1.2, 2.82), mat=ustc_blue, bevel=0.02)
    # Back glass panels + illuminated route map light-box
    add_box("BackGlassL", (2.4, 0.06, 1.95), loc=(-1.35, 0.78, 1.55), mat=glass)
    add_box("RouteBox", (1.65, 0.22, 1.95), loc=(1.35, 0.74, 1.45), mat=steel, bevel=0.03)
    add_box("RouteFace", (1.42, 0.24, 1.65), loc=(1.35, 0.74, 1.48), mat=board)
    # Waiting bench
    add_box("BenchSeat", (2.4, 0.44, 0.07), loc=(-1.35, 0.35, 0.48), mat=wood, bevel=0.015)
    for bx in (-2.2, -0.5):
        add_cyl(f"BLeg_{bx}", 0.035, 0.035, 0.44, segs=8, loc=(bx, 0.35, 0.24), mat=steel)

    export_entity("bus_stop_ustc")


# ---------------------------------------------------------------------------
# 4. USTC Directional Campus Signpost (校园指示路牌)
# ---------------------------------------------------------------------------
def build_signpost_ustc():
    reset_scene()
    stone = make_mat("SignStone", hex_rgb(0xd4cec2), roughness=0.78)
    steel = make_mat("SignSteel", hex_rgb(0x4b5563), roughness=0.38, metallic=0.65)
    blue = make_mat("SignUSTCBlue", hex_rgb(0x2867b2), roughness=0.45)
    white = make_mat("SignWhite", hex_rgb(0xf7f5ef), roughness=0.5)

    add_box("Base", (0.52, 0.52, 0.28), loc=(0, 0, 0.14), mat=stone, bevel=0.03)
    add_cyl("Pole", 0.065, 0.055, 2.85, segs=12, loc=(0, 0, 1.56), mat=steel)
    add_sphere("Finial", 0.095, loc=(0, 0, 3.04), subdiv=2, mat=blue)
    # 3 directional sign blades at staggered angles
    for idx, (z, yaw) in enumerate(((2.62, 0.0), (2.28, 1.15), (1.94, -1.05))):
        add_box(f"Blade_{idx}", (1.05, 0.05, 0.24), loc=(math.cos(yaw) * 0.46, math.sin(yaw) * 0.46, z), rot=(0, 0, yaw), mat=blue, bevel=0.015)
        add_box(f"TextBar_{idx}", (0.78, 0.06, 0.08), loc=(math.cos(yaw) * 0.46, math.sin(yaw) * 0.46, z), rot=(0, 0, yaw), mat=white)

    export_entity("signpost_ustc")


# ---------------------------------------------------------------------------
# 5. Adorable Anime USTC Campus Cat (科大校猫 — Ginger/White sitting cat!)
# ---------------------------------------------------------------------------
def build_campus_cat():
    reset_scene()
    ginger = make_mat("CatGinger", hex_rgb(0xe89b4c), roughness=0.78)
    cream = make_mat("CatCream", hex_rgb(0xfaf4e6), roughness=0.8)
    ear_pink = make_mat("CatPink", hex_rgb(0xf2a7b0), roughness=0.72)
    eye_dark = make_mat("CatEye", hex_rgb(0x22262e), roughness=0.2)

    # Plump sitting body + chest tuft + rounded head + ears + curled tail
    add_sphere("Body", 0.24, loc=(0, 0.04, 0.22), scale=(0.88, 1.12, 0.96), subdiv=2, mat=ginger)
    add_sphere("Chest", 0.16, loc=(0, -0.14, 0.20), scale=(0.85, 0.65, 0.95), subdiv=2, mat=cream)
    add_sphere("Head", 0.175, loc=(0, -0.12, 0.46), scale=(1.06, 0.96, 0.92), subdiv=3, mat=ginger)
    add_sphere("Muzzle", 0.075, loc=(0, -0.26, 0.42), scale=(1.25, 0.72, 0.78), subdiv=2, mat=cream)
    for sx in (-1, 1):
        add_cyl(f"Ear_{sx}", 0.065, 0.012, 0.12, segs=6, loc=(sx * 0.11, -0.10, 0.62), rot=(0.15, sx * 0.28, 0), mat=ginger)
        add_cyl(f"EarIn_{sx}", 0.038, 0.008, 0.09, segs=6, loc=(sx * 0.11, -0.125, 0.61), rot=(0.15, sx * 0.28, 0), mat=ear_pink)
        add_sphere(f"Eye_{sx}", 0.024, loc=(sx * 0.068, -0.265, 0.48), subdiv=2, mat=eye_dark)
        add_cyl(f"Paw_{sx}", 0.048, 0.042, 0.22, segs=8, loc=(sx * 0.085, -0.16, 0.11), mat=cream)
    # Curled tail wrapping around side
    add_cyl("TailBase", 0.042, 0.035, 0.26, segs=8, loc=(0.16, 0.18, 0.08), rot=(1.3, 0, -0.7), mat=ginger)
    add_sphere("TailTip", 0.045, loc=(0.24, 0.04, 0.10), subdiv=2, mat=cream)

    export_entity("campus_cat")


# ---------------------------------------------------------------------------
# 6. Stylized Anime USTC Professor NPC (科大授课教授)
# ---------------------------------------------------------------------------
def build_professor_npc():
    reset_scene()
    skin = make_mat("ProfSkin", hex_rgb(0xf7d6ba), roughness=0.72)
    hair = make_mat("ProfHair", hex_rgb(0x3b3f4a), roughness=0.8)
    jacket = make_mat("ProfJacket", hex_rgb(0x4a5f7a), roughness=0.75)
    shirt = make_mat("ProfShirt", hex_rgb(0xf4f6f8), roughness=0.7)
    pants = make_mat("ProfPants", hex_rgb(0x2f3640), roughness=0.82)
    glasses = make_mat("ProfGlass", hex_rgb(0x22262e), roughness=0.25, metallic=0.6)

    for sx in (-0.12, 0.12):
        add_cyl(f"Leg_{sx}", 0.085, 0.095, 0.72, segs=10, loc=(sx, 0, 0.36), mat=pants)
    add_box("Torso", (0.46, 0.26, 0.64), loc=(0, 0, 1.02), mat=jacket, bevel=0.06)
    add_box("ShirtFront", (0.14, 0.28, 0.42), loc=(0, -0.02, 1.08), mat=shirt, bevel=0.02)
    add_cyl("ArmL", 0.068, 0.058, 0.56, segs=10, loc=(-0.31, -0.04, 1.02), rot=(0.22, 0, 0.12), mat=jacket)
    add_cyl("ArmR", 0.068, 0.058, 0.56, segs=10, loc=(0.31, -0.14, 1.08), rot=(0.78, 0, -0.15), mat=jacket)
    add_cyl("Pointer", 0.012, 0.008, 0.65, segs=6, loc=(0.34, -0.52, 1.32), rot=(1.1, 0, -0.15), mat=shirt)
    add_sphere("Head", 0.21, loc=(0, 0, 1.56), scale=(0.95, 0.96, 1.05), subdiv=3, mat=skin)
    add_sphere("HairCap", 0.225, loc=(0, 0.03, 1.62), scale=(1.0, 0.98, 0.82), subdiv=2, mat=hair)
    for sx in (-0.075, 0.075):
        add_box(f"Lens_{sx}", (0.11, 0.03, 0.075), loc=(sx, -0.195, 1.56), mat=glasses, bevel=0.008)

    export_entity("professor_npc")


# ---------------------------------------------------------------------------
# 7. Stylized Anime USTC Campus Security Guard NPC (保安大叔)
# ---------------------------------------------------------------------------
def build_security_guard_npc():
    reset_scene()
    skin = make_mat("GuardSkin", hex_rgb(0xf2cca8), roughness=0.74)
    navy = make_mat("GuardNavy", hex_rgb(0x283e5c), roughness=0.78)
    vest = make_mat("GuardVest", hex_rgb(0x9ce842), roughness=0.45, emission=hex_rgb(0x78c426), emission_strength=0.18)
    cap_visor = make_mat("GuardVisor", hex_rgb(0x1f242b), roughness=0.35)

    for sx in (-0.12, 0.12):
        add_cyl(f"Leg_{sx}", 0.09, 0.10, 0.74, segs=10, loc=(sx, 0, 0.37), mat=navy)
    add_box("Torso", (0.48, 0.28, 0.64), loc=(0, 0, 1.04), mat=navy, bevel=0.06)
    add_box("HiVisVest", (0.50, 0.30, 0.44), loc=(0, 0, 1.04), mat=vest, bevel=0.04)
    for sx in (-0.32, 0.32):
        add_cyl(f"Arm_{sx}", 0.07, 0.06, 0.56, segs=10, loc=(sx, 0, 1.02), rot=(0, 0, -sx * 0.25), mat=navy)
    add_sphere("Head", 0.205, loc=(0, 0, 1.57), scale=(0.98, 0.98, 1.04), subdiv=3, mat=skin)
    add_cyl("CapCrown", 0.22, 0.24, 0.12, segs=14, loc=(0, 0, 1.76), mat=navy)
    add_box("CapVisor", (0.28, 0.18, 0.025), loc=(0, -0.18, 1.71), rot=(0.15, 0, 0), mat=cap_visor, bevel=0.008)

    export_entity("security_guard_npc")


# ---------------------------------------------------------------------------
# 8. Dual-Bin Campus Recycling Station & Anime Flowerbed
# ---------------------------------------------------------------------------
def build_trash_bin_recycle():
    reset_scene()
    frame = make_mat("BinFrame", hex_rgb(0x4b5563), roughness=0.5, metallic=0.5)
    blue = make_mat("BinBlue", hex_rgb(0x3a82c4), roughness=0.55)
    green = make_mat("BinGreen", hex_rgb(0x529c64), roughness=0.55)

    add_box("Base", (1.08, 0.48, 0.08), loc=(0, 0, 0.04), mat=frame, bevel=0.015)
    add_box("BinL", (0.44, 0.40, 0.82), loc=(-0.25, 0, 0.48), mat=blue, bevel=0.025)
    add_box("BinR", (0.44, 0.40, 0.82), loc=(0.25, 0, 0.48), mat=green, bevel=0.025)
    add_box("RoofHood", (1.16, 0.56, 0.12), loc=(0, 0, 1.06), mat=frame, bevel=0.03)
    for sx in (-0.50, 0.50):
        add_box(f"Post_{sx}", (0.05, 0.05, 1.02), loc=(sx, 0, 0.54), mat=frame)

    export_entity("trash_bin_recycle")


def build_flowerbed_anime():
    reset_scene()
    stone = make_mat("FlowerStone", hex_rgb(0xe2dcd0), roughness=0.76)
    soil = make_mat("FlowerSoil", hex_rgb(0x6e5442), roughness=0.92)
    leaf = make_mat("FlowerLeaf", hex_rgb(0x5ca44e), roughness=0.78)
    blossom1 = make_mat("BlossomPink", hex_rgb(0xf28db2), roughness=0.68)
    blossom2 = make_mat("BlossomGold", hex_rgb(0xf5c84c), roughness=0.68)
    blossom3 = make_mat("BlossomWhite", hex_rgb(0xfaf8f2), roughness=0.68)

    add_cyl("Rim", 2.15, 2.25, 0.46, segs=16, loc=(0, 0, 0.23), mat=stone)
    add_cyl("Soil", 1.92, 1.92, 0.42, segs=16, loc=(0, 0, 0.24), mat=soil)
    rng = random.Random(2026)
    for i in range(14):
        ang = (i * 2 * math.pi) / 14 + rng.random() * 0.2
        rad = 0.65 + (i % 3) * 0.42
        add_sphere(f"Bush_{i}", 0.42, loc=(math.cos(ang) * rad, math.sin(ang) * rad, 0.56), scale=(1.1, 1.1, 0.72), subdiv=2, mat=leaf, noise=0.14, seed=i)
    add_sphere("CenterBush", 0.62, loc=(0, 0, 0.72), scale=(1.15, 1.15, 0.75), subdiv=2, mat=leaf, noise=0.12, seed=99)
    for k in range(22):
        ang = rng.random() * 2 * math.pi
        rad = rng.random() * 1.55
        bm = (blossom1, blossom2, blossom3)[k % 3]
        add_sphere(f"Fl_{k}", 0.13 + rng.random() * 0.05, loc=(math.cos(ang) * rad, math.sin(ang) * rad, 0.82 + (1.6 - rad) * 0.16), subdiv=1, mat=bm)

    export_entity("flowerbed_anime")


# ---------------------------------------------------------------------------
# 9. Jinzhai Road Elevated Highway Viaduct Y-Pier (金寨路高架桥标准Y型桥墩)
# ---------------------------------------------------------------------------
def build_viaduct_pier():
    reset_scene()
    concrete = make_mat("PierConcrete", hex_rgb(0xd4d6d9), roughness=0.8)
    cap_dark = make_mat("PierCap", hex_rgb(0xbec2c8), roughness=0.78)
    trim = make_mat("PierBase", hex_rgb(0x8e959e), roughness=0.82)

    # Ground pedestal + chamfered octagonal concrete shaft + flared V/Y twin support arms (H = 9.5m)
    add_box("Pedestal", (3.6, 2.8, 0.8), loc=(0, 0, 0.4), mat=trim, bevel=0.08)
    add_box("Shaft", (2.4, 1.9, 6.4), loc=(0, 0, 3.8), mat=concrete, bevel=0.22)
    # Flared cantilevered hammerhead cap supporting the 6-lane elevated box girder (width 22m!)
    add_box("CapCore", (18.5, 2.5, 1.45), loc=(0, 0, 8.6), mat=cap_dark, bevel=0.14)
    for sx in (-1, 1):
        add_box(f"Haunch_{sx}", (7.6, 2.1, 1.65), loc=(sx * 4.4, 0, 7.2), rot=(0, sx * 0.24, 0), mat=concrete, bevel=0.12)

    export_entity("viaduct_pier")


if __name__ == "__main__":
    print("=== Building High-Poly Campus Entities, Vehicles, NPCs & Viaduct Kit in Blender ===")
    build_campus_shuttle_bus()
    build_traffic_car()
    build_bus_stop_ustc()
    build_signpost_ustc()
    build_campus_cat()
    build_professor_npc()
    build_security_guard_npc()
    build_trash_bin_recycle()
    build_flowerbed_anime()
    build_viaduct_pier()
    print("=== Done building 10 entity & environment GLBs ===")
