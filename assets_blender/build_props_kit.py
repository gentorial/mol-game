"""
USTC 3D Campus Game — Blender 5.x High-Poly Modular Foliage, Furniture, Vehicles & Statue Factory.
Run headlessly:
    blender --background --python assets_blender/build_props_kit.py
Exports both editable .blend sources (assets_blender/blend/) and game-ready .glb (public/models/props/).
"""
import bpy
import bmesh
import math
import os
import random
from mathutils import Vector, Matrix, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_GLB = os.path.join(ROOT, "public", "models", "props")
OUT_BLEND = os.path.join(ROOT, "assets_blender", "blend", "props")
os.makedirs(OUT_GLB, exist_ok=True)
os.makedirs(OUT_BLEND, exist_ok=True)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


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


def hex_rgb(h):
    return (((h >> 16) & 255) / 255.0, ((h >> 8) & 255) / 255.0, (h & 255) / 255.0)


def set_smooth(obj, smooth=True):
    if obj.type == "MESH" and obj.data and len(obj.data.polygons) > 0:
        obj.data.polygons.foreach_set("use_smooth", [smooth] * len(obj.data.polygons))
        obj.data.update()


def add_bevel(obj, width=0.02, segments=2):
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


def add_sphere(name, radius, loc=(0, 0, 0), scale=(1, 1, 1), subdiv=2, mat=None, noise=0.0, seed=1):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=radius)
    rng = random.Random(seed)
    if noise > 0:
        for v in bm.verts:
            d = v.co.normalized()
            wob = 1.0 + noise * (
                math.sin(d.x * 4.2 + seed) * math.cos(d.y * 3.7 - seed) * 0.65
                + (rng.random() - 0.5) * 0.5
            )
            v.co.x *= scale[0] * wob
            v.co.y *= scale[1] * wob
            v.co.z *= scale[2] * wob
    else:
        for v in bm.verts:
            v.co.x *= scale[0]
            v.co.y *= scale[1]
            v.co.z *= scale[2]
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
    if mat:
        obj.data.materials.append(mat)
    set_smooth(obj, True)
    return obj


def add_tube_along(name, points, radii, segs=10, mat=None, cap_end=True):
    """Creates a smooth organic lofted branch/pipe along 3D waypoints."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rings = []
    for idx, pt in enumerate(points):
        p = Vector(pt)
        if idx == 0:
            tangent = (Vector(points[1]) - p).normalized()
        elif idx == len(points) - 1:
            tangent = (p - Vector(points[idx - 1])).normalized()
        else:
            tangent = (Vector(points[idx + 1]) - Vector(points[idx - 1])).normalized()
        up = Vector((0, 0, 1)) if abs(tangent.z) < 0.92 else Vector((1, 0, 0))
        side1 = tangent.cross(up).normalized()
        side2 = tangent.cross(side1).normalized()
        r = radii[idx]
        ring = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            # Subtle organic bark flare at root base
            flare = 1.0 + (0.18 * math.cos(5 * ang) if idx == 0 else 0.0)
            vpos = p + (side1 * math.cos(ang) + side2 * math.sin(ang)) * r * flare
            ring.append(bm.verts.new(vpos))
        rings.append(ring)

    for i in range(len(rings) - 1):
        rA, rB = rings[i], rings[i + 1]
        for s in range(segs):
            ns = (s + 1) % segs
            bm.faces.new((rA[s], rA[ns], rB[ns], rB[s]))
    if cap_end and len(rings) > 0:
        bm.faces.new(rings[-1])
        bm.faces.new(list(reversed(rings[0])))

    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    set_smooth(obj, True)
    return obj


def add_torus(name, major_r, minor_r, maj_segs=24, min_segs=10, loc=(0, 0, 0), rot=(0, 0, 0), mat=None):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rings = []
    for i in range(maj_segs):
        th = 2.0 * math.pi * i / maj_segs
        ct, st = math.cos(th), math.sin(th)
        ring = []
        for j in range(min_segs):
            ph = 2.0 * math.pi * j / min_segs
            r = major_r + minor_r * math.cos(ph)
            x = r * ct
            y = r * st
            z = minor_r * math.sin(ph)
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)
    for i in range(maj_segs):
        ni = (i + 1) % maj_segs
        for j in range(min_segs):
            nj = (j + 1) % min_segs
            bm.faces.new((rings[i][j], rings[ni][j], rings[ni][nj], rings[i][nj]))
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
    obj.rotation_euler = rot
    if mat:
        obj.data.materials.append(mat)
    set_smooth(obj, True)
    return obj


def export_asset(stem):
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
    print(f"  [OK] {stem}.glb -> {tris} tris, {sz_kb:.1f} KB")


# ---------------------------------------------------------------------------
# 1. High-Poly Anime Deciduous Campus Tree (Ghibli/Shinkai multi-branch + cloud canopy)
# ---------------------------------------------------------------------------
def build_tree_deciduous():
    reset_scene()
    bark = make_mat("Bark", hex_rgb(0x6e503b), roughness=0.88)
    leaf_hi = make_mat("LeafHi", hex_rgb(0x88cb5e), roughness=0.75)
    leaf_mid = make_mat("LeafMid", hex_rgb(0x5fa64d), roughness=0.78)
    leaf_lo = make_mat("LeafLo", hex_rgb(0x448242), roughness=0.82)

    # Flared curving trunk
    add_tube_along(
        "Trunk",
        [(0, 0, -0.15), (0.04, 0.02, 0.9), (-0.06, 0.06, 2.0), (0.02, -0.04, 3.2), (0.05, 0.0, 4.1)],
        [0.36, 0.25, 0.21, 0.16, 0.11],
        segs=10,
        mat=bark,
    )
    # 5 forked primary limbs reaching into the crown
    branches = [
        [(0, 0, 2.7), (0.8, 0.4, 3.6), (1.5, 0.7, 4.3)],
        [(0, 0, 2.85), (-0.9, 0.5, 3.7), (-1.6, 0.9, 4.4)],
        [(0, 0, 2.95), (0.2, -0.9, 3.8), (0.4, -1.65, 4.5)],
        [(0, 0, 3.2), (-0.7, -0.8, 4.1), (-1.2, -1.3, 4.9)],
        [(0, 0, 3.3), (0.7, -0.3, 4.3), (1.1, -0.5, 5.1)],
    ]
    for idx, pts in enumerate(branches):
        add_tube_along(f"Branch_{idx}", pts, [0.12, 0.075, 0.04], segs=7, mat=bark)

    # 13 overlapping organic bumpy cloud-foliage clusters (3-tone sunlit gradient)
    puffs = [
        ((0.0, 0.0, 5.55), 1.55, (1.15, 1.1, 0.82), leaf_hi),
        ((1.35, 0.55, 4.65), 1.25, (1.15, 1.0, 0.8), leaf_mid),
        ((-1.45, 0.75, 4.75), 1.32, (1.1, 1.05, 0.82), leaf_hi),
        ((0.35, -1.45, 4.6), 1.3, (1.15, 1.0, 0.8), leaf_mid),
        ((-1.15, -1.15, 4.9), 1.18, (1.05, 1.05, 0.82), leaf_mid),
        ((1.1, -0.85, 5.05), 1.12, (1.0, 1.0, 0.8), leaf_hi),
        ((-0.45, 1.35, 4.85), 1.15, (1.1, 1.0, 0.8), leaf_mid),
        ((0.85, 1.25, 4.35), 0.98, (1.1, 1.0, 0.75), leaf_lo),
        ((-1.55, -0.25, 4.2), 1.0, (1.1, 0.95, 0.72), leaf_lo),
        ((1.55, -0.1, 4.15), 0.96, (1.1, 0.95, 0.72), leaf_lo),
        ((-0.2, -0.2, 4.3), 1.35, (1.15, 1.15, 0.72), leaf_lo),
        ((0.5, 0.4, 6.05), 0.95, (1.1, 1.0, 0.75), leaf_hi),
        ((-0.55, -0.35, 5.85), 0.92, (1.05, 1.0, 0.78), leaf_hi),
    ]
    for i, (loc, r, sc, mat) in enumerate(puffs):
        add_sphere(f"Crown_{i}", r, loc=loc, scale=sc, subdiv=2, mat=mat, noise=0.14, seed=100 + i * 7)

    export_asset("tree_deciduous")


# ---------------------------------------------------------------------------
# 2. High-Poly USTC Metasequoia (水杉 — Flared Buttressed Trunk + 8 Drooping Feathery Tiers)
# ---------------------------------------------------------------------------
def build_tree_metasequoia():
    reset_scene()
    bark = make_mat("MetaBark", hex_rgb(0x7c5339), roughness=0.9)
    fol_top = make_mat("MetaTop", hex_rgb(0x95c758), roughness=0.76)
    fol_mid = make_mat("MetaMid", hex_rgb(0x69ab52), roughness=0.8)
    fol_low = make_mat("MetaLow", hex_rgb(0x4c8848), roughness=0.84)

    # Tall tapered fluted buttress trunk (13.5m)
    add_tube_along(
        "MetaTrunk",
        [(0, 0, -0.4), (0, 0, 0.8), (0.04, 0, 3.0), (-0.03, 0.03, 6.5), (0.02, -0.02, 10.2), (0, 0, 13.0)],
        [0.62, 0.36, 0.27, 0.21, 0.14, 0.05],
        segs=12,
        mat=bark,
    )

    # 8 scalloped organic conifer foliage tiers
    tiers = [
        (3.4, 2.55, 1.9, fol_low),
        (4.8, 2.38, 1.85, fol_low),
        (6.2, 2.15, 1.8, fol_mid),
        (7.5, 1.9, 1.75, fol_mid),
        (8.8, 1.62, 1.7, fol_mid),
        (10.0, 1.32, 1.6, fol_top),
        (11.1, 1.0, 1.5, fol_top),
        (12.2, 0.65, 1.45, fol_top),
    ]
    for idx, (z, rad, h, mat) in enumerate(tiers):
        mesh = bpy.data.meshes.new(f"MetaTier_{idx}")
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=True, segments=14, radius1=rad, radius2=rad * 0.16, depth=h)
        # Organic scalloped drooping branch lobes
        for v in bm.verts:
            ang = math.atan2(v.co.y, v.co.x)
            if v.co.z < 0:
                lobe = 1.0 + 0.18 * math.sin(7 * ang + idx * 1.1)
                v.co.x *= lobe
                v.co.y *= lobe
                v.co.z -= 0.18 * (lobe - 0.9)
        bm.normal_update()
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(f"MetaTier_{idx}", mesh)
        bpy.context.collection.objects.link(obj)
        obj.location = (0, 0, z + h * 0.5)
        obj.data.materials.append(mat)
        set_smooth(obj, True)

    export_asset("tree_metasequoia")


# ---------------------------------------------------------------------------
# 3. High-Poly USTC Yuquan Cherry Blossom Tree (樱花树)
# ---------------------------------------------------------------------------
def build_tree_sakura():
    reset_scene()
    bark = make_mat("SakuraBark", hex_rgb(0x523f3c), roughness=0.88)
    pink1 = make_mat("SakuraLight", hex_rgb(0xfde2ec), roughness=0.72)
    pink2 = make_mat("SakuraMid", hex_rgb(0xf8b9d2), roughness=0.75)
    pink3 = make_mat("SakuraDeep", hex_rgb(0xeb92b5), roughness=0.78)

    add_tube_along(
        "SakuraTrunk",
        [(0, 0, -0.15), (0.06, 0.03, 0.9), (-0.08, 0.05, 1.9), (0.02, -0.05, 2.7)],
        [0.34, 0.24, 0.20, 0.15],
        segs=10,
        mat=bark,
    )
    limbs = [
        [(0, 0, 2.3), (1.1, 0.5, 3.1), (2.1, 0.9, 3.6)],
        [(0, 0, 2.4), (-1.2, 0.6, 3.2), (-2.2, 1.0, 3.7)],
        [(0, 0, 2.45), (0.3, -1.2, 3.25), (0.5, -2.1, 3.75)],
        [(0, 0, 2.5), (-0.8, -1.0, 3.4), (-1.5, -1.7, 4.0)],
        [(0, 0, 2.55), (0.9, -0.7, 3.5), (1.6, -1.2, 4.1)],
    ]
    for i, pts in enumerate(limbs):
        add_tube_along(f"Limb_{i}", pts, [0.12, 0.075, 0.04], segs=7, mat=bark)

    puffs = [
        ((0.0, 0.0, 4.85), 1.45, (1.25, 1.2, 0.72), pink1),
        ((1.8, 0.8, 4.05), 1.32, (1.2, 1.05, 0.72), pink2),
        ((-1.9, 0.9, 4.15), 1.35, (1.15, 1.05, 0.74), pink1),
        ((0.45, -1.8, 4.0), 1.28, (1.2, 1.0, 0.72), pink2),
        ((-1.35, -1.5, 4.25), 1.2, (1.1, 1.05, 0.72), pink3),
        ((1.45, -1.0, 4.35), 1.15, (1.1, 1.0, 0.72), pink1),
        ((-0.5, 1.6, 4.15), 1.2, (1.15, 1.0, 0.7), pink2),
        ((0.95, 1.4, 3.85), 1.02, (1.1, 1.0, 0.68), pink3),
        ((-1.6, -0.3, 3.75), 1.05, (1.1, 1.0, 0.65), pink3),
        ((1.7, -0.1, 3.75), 1.0, (1.1, 1.0, 0.65), pink3),
        ((0.0, 0.0, 3.95), 1.4, (1.2, 1.2, 0.65), pink2),
    ]
    for i, (loc, r, sc, mat) in enumerate(puffs):
        add_sphere(f"Blossom_{i}", r, loc=loc, scale=sc, subdiv=2, mat=mat, noise=0.14, seed=220 + i * 9)

    export_asset("tree_sakura")


# ---------------------------------------------------------------------------
# 4. High-Poly USTC Triple-Globe Street Lamp (Doubao Image 1)
# ---------------------------------------------------------------------------
def build_street_lamp():
    reset_scene()
    iron = make_mat("LampIron", hex_rgb(0x3a434f), roughness=0.45, metallic=0.65)
    trim = make_mat("LampTrim", hex_rgb(0x5b6778), roughness=0.4, metallic=0.7)
    globe = make_mat("LampGlobe", hex_rgb(0xfff9e6), roughness=0.18, emission=hex_rgb(0xffe9a8), emission_strength=0.65)

    # Molded stepped pedestal + fluted tapered pole
    add_cyl("BaseFoot", 0.24, 0.18, 0.35, segs=12, loc=(0, 0, 0.175), mat=iron)
    add_cyl("BaseCollar", 0.17, 0.11, 0.55, segs=12, loc=(0, 0, 0.625), mat=trim)
    add_cyl("Pole", 0.095, 0.055, 4.3, segs=12, loc=(0, 0, 3.0), mat=iron)
    add_cyl("CrownRing", 0.12, 0.10, 0.14, segs=12, loc=(0, 0, 4.95), mat=trim)

    # Top central globe + 2 graceful S-curved side arms with globes
    add_sphere("TopGlobe", 0.26, loc=(0, 0, 5.42), subdiv=3, mat=globe)
    for sx in (-1, 1):
        add_tube_along(
            f"Arm_{sx}",
            [(0, 0, 4.75), (sx * 0.28, 0, 4.82), (sx * 0.52, 0, 5.02), (sx * 0.58, 0, 5.18)],
            [0.038, 0.032, 0.028, 0.035],
            segs=8,
            mat=iron,
        )
        add_cyl(f"Holder_{sx}", 0.08, 0.11, 0.08, segs=10, loc=(sx * 0.58, 0, 5.18), mat=trim)
        add_sphere(f"SideGlobe_{sx}", 0.22, loc=(sx * 0.58, 0, 5.38), subdiv=3, mat=globe)

    export_asset("street_lamp_ustc")


def check_furniture_joints(joints, clearance=()):
    """Check actual beveled surfaces before saving. Slanted parts can overlap in bounds alone."""
    from mathutils.bvhtree import BVHTree

    deps = bpy.context.evaluated_depsgraph_get()
    trees = {}

    def tree(name):
        if name not in trees:
            obj = bpy.context.scene.objects[name]
            bm = bmesh.new()
            bm.from_object(obj, deps)
            bm.transform(obj.matrix_world)
            trees[name] = BVHTree.FromBMesh(bm)
            bm.free()
        return trees[name]

    for a, b in joints:
        if not tree(a).overlap(tree(b)):
            raise ValueError(f"Detached furniture parts: {a}, {b}")
    for a, b in clearance:
        if tree(a).overlap(tree(b)):
            raise ValueError(f"Furniture clipping: {a}, {b}")


# ---------------------------------------------------------------------------
# 5. High-Poly Classroom Lecture Desk + Contoured Orange Chairs (Doubao Image 2)
# ---------------------------------------------------------------------------
def build_classroom_desk_chair():
    reset_scene()
    wood = make_mat("DeskWood", hex_rgb(0xe3be88), roughness=0.58)
    wood_edge = make_mat("DeskEdge", hex_rgb(0xc4955e), roughness=0.62)
    steel = make_mat("DeskSteel", hex_rgb(0x4b5563), roughness=0.38, metallic=0.65)
    orange = make_mat("ChairOrange", hex_rgb(0xe89048), roughness=0.55)
    orange_dark = make_mat("ChairOrangeDark", hex_rgb(0xd47632), roughness=0.6)

    # 1.65m wide double lecture desk (aligned along X, facing +Y -> -Z in Three.js)
    W = 1.65
    # Contoured beveled desktop + modesty panel + steel under-rack
    add_box("Desktop", (W, 0.52, 0.045), loc=(0, 0, 0.74), mat=wood, bevel=0.012)
    add_box("ModestyPanel", (W - 0.12, 0.025, 0.35), loc=(0, 0.21, 0.548), mat=wood_edge, bevel=0.006)
    add_box("BookShelf", (W - 0.21, 0.34, 0.02), loc=(0, 0, 0.59), mat=steel, bevel=0.005)
    joints = [("ModestyPanel", "Desktop")]
    for sx in (-W * 0.44, W * 0.44):
        add_cyl(f"LegF_{sx}", 0.022, 0.022, 0.73, segs=8, loc=(sx, 0.18, 0.365), mat=steel)
        add_cyl(f"LegB_{sx}", 0.022, 0.022, 0.73, segs=8, loc=(sx, -0.18, 0.365), mat=steel)
        add_cyl(f"FootBar_{sx}", 0.02, 0.02, 0.44, segs=8, loc=(sx, 0, 0.02), rot=(math.pi / 2, 0, 0), mat=steel)
        joints.extend([("BookShelf", f"LegF_{sx}"), ("BookShelf", f"LegB_{sx}")])

    # Both uprights and the backrest lean away from the desktop about the seat edge.
    tilt = 0.14
    leg_z = 0.39 * math.cos(tilt) + 0.015 * math.sin(tilt)
    leg_y = -0.60 + (0.44 - leg_z) * math.tan(tilt)
    back_y = -0.60 + (0.44 - 0.70) * math.tan(tilt) + 0.03
    for idx, cx in enumerate((-0.42, 0.42)):
        # Curved seat pan
        add_box(f"Seat_{idx}", (0.46, 0.42, 0.045), loc=(cx, -0.44, 0.44), mat=orange, bevel=0.016)
        # Tilted contoured backrest
        add_box(f"Back_{idx}", (0.46, 0.045, 0.34), loc=(cx, back_y, 0.70), rot=(tilt, 0, 0), mat=orange_dark, bevel=0.016)
        # Tubular chair legs & back supports
        for lx in (-0.19, 0.19):
            add_cyl(f"CLegF_{idx}_{lx}", 0.015, 0.015, 0.43, segs=8, loc=(cx + lx, -0.28, 0.215), mat=steel)
            add_cyl(f"CLegB_{idx}_{lx}", 0.015, 0.015, 0.78, segs=8, loc=(cx + lx, leg_y, leg_z), rot=(tilt, 0, 0), mat=steel)
            joints.extend([(f"Back_{idx}", f"CLegB_{idx}_{lx}"), (f"Seat_{idx}", f"CLegB_{idx}_{lx}")])

    check_furniture_joints(joints)
    export_asset("classroom_desk_chair")


# ---------------------------------------------------------------------------
# 6. High-Poly USTC Dorm Loft Unit (上床下桌 + 梯子 + 护栏 + 枕头被褥 + 书架 + 课本)
# ---------------------------------------------------------------------------
def build_dorm_loft_unit():
    reset_scene()
    steel = make_mat("LoftSteel", hex_rgb(0x636e7c), roughness=0.45, metallic=0.55)
    wood = make_mat("LoftWood", hex_rgb(0xd4a472), roughness=0.62)
    wood_dark = make_mat("LoftWoodDark", hex_rgb(0xa87a4d), roughness=0.68)
    sheet = make_mat("BedSheet", hex_rgb(0x95c5e8), roughness=0.82)
    pillow = make_mat("Pillow", hex_rgb(0xfaf8f2), roughness=0.85)
    quilt = make_mat("Quilt", hex_rgb(0x6da4d4), roughness=0.85)
    chair_col = make_mat("DormChair", hex_rgb(0xe89c54), roughness=0.6)

    W, L = 0.94, 1.94
    # 4 corner steel frame posts
    for sx in (-W / 2, W / 2):
        for sy in (-L / 2, L / 2):
            add_box(f"Post_{sx}_{sy}", (0.045, 0.045, 2.25), loc=(sx, sy, 1.125), mat=steel, bevel=0.006)

    # Upper bed platform + guardrail + headboard
    add_box("BedDeck", (W, L, 0.07), loc=(0, 0, 1.82), mat=wood_dark, bevel=0.01)
    add_box("Mattress", (W - 0.06, L - 0.06, 0.14), loc=(0, 0, 1.92), mat=sheet, bevel=0.04)
    # Plump pillow & folded duvet quilt
    add_sphere("PillowMesh", 0.24, loc=(0, L * 0.34, 2.04), scale=(1.55, 0.95, 0.42), subdiv=2, mat=pillow, noise=0.04)
    add_box("Duvet", (W - 0.1, L * 0.56, 0.11), loc=(0, -L * 0.14, 2.03), mat=quilt, bevel=0.045)

    # Leave a clear opening over the ladder and anchor both guard rails to the bed.
    rails = (L * 0.22, L * 0.46)
    guard_length = rails[0] + L / 2
    guard_y = rails[0] - guard_length / 2
    add_box("GuardPost", (0.035, 0.035, 0.42), loc=(W / 2, rails[0], 2.03), mat=steel)
    add_box("GuardFront", (0.03, guard_length, 0.03), loc=(W / 2, guard_y, 2.22), mat=steel, bevel=0.006)
    add_box("GuardFrontMid", (0.025, guard_length, 0.025), loc=(W / 2, guard_y, 2.06), mat=steel, bevel=0.005)
    add_box("GuardBack", (0.03, L, 0.03), loc=(-W / 2, 0, 2.22), mat=steel, bevel=0.006)
    joints = [("GuardPost", "BedDeck")]
    for guard in ("GuardFront", "GuardFrontMid"):
        joints.extend([(guard, "GuardPost"), (guard, f"Post_{W / 2}_{-L / 2}")])

    # Use the same sloping centerline for both rails and every rung.
    tilt, radius, top = 0.08, 0.018, 1.86
    foot = radius * math.sin(tilt)
    mid = (foot + top) / 2

    def ladder_x(z):
        return W / 2 + (top - z) * math.tan(tilt)

    for ly in rails:
        add_cyl(f"LadRail_{ly}", radius, radius, (top - foot) / math.cos(tilt), segs=8,
                loc=(ladder_x(mid), ly, mid), rot=(0, -tilt, 0), mat=steel)
        joints.append((f"LadRail_{ly}", "BedDeck"))
    for r in range(5):
        rz = 0.32 + r * 0.34
        add_cyl(f"LadRung_{r}", 0.015, 0.015, rails[1] - rails[0], segs=8,
                loc=(ladder_x(rz), sum(rails) / 2, rz), rot=(math.pi / 2, 0, 0), mat=steel)
        joints.extend((f"LadRung_{r}", f"LadRail_{ly}") for ly in rails)

    # The desk spans a floor-standing end panel and the wardrobe.
    add_box("DeskEnd", (W - 0.02, 0.04, 0.745), loc=(0, -L / 2 + 0.03, 0.3725), mat=wood)
    add_box("StudyDesk", (W - 0.04, L * 0.68 + 0.01, 0.045), loc=(0, -L * 0.14, 0.76), mat=wood, bevel=0.01)
    add_box("Wardrobe", (W - 0.04, L * 0.28, 1.78), loc=(0, L * 0.34, 0.89), mat=wood, bevel=0.012)
    add_box("BookHutch", (0.28, L * 0.66, 0.62), loc=(-W / 2 + 0.16, -L * 0.14, 1.09), mat=wood_dark, bevel=0.008)
    # The chair clears the desktop and the backpack placed beside it in game.
    cx, cy = 0.32, -0.36
    add_box("ChairSeat", (0.42, 0.40, 0.045), loc=(cx, cy, 0.45), mat=chair_col, bevel=0.015)
    add_box("ChairBack", (0.045, 0.38, 0.34), loc=(cx + 0.19, cy, 0.63), mat=chair_col, bevel=0.015)
    add_cyl("ChairStem", 0.025, 0.03, 0.42, segs=8, loc=(cx, cy, 0.22), mat=steel)
    add_cyl("ChairFoot", 0.22, 0.22, 0.04, segs=10, loc=(cx, cy, 0.02), mat=steel)

    joints.extend(("DeskEnd", f"Post_{sx}_{-L / 2}") for sx in (-W / 2, W / 2))
    joints.extend([("StudyDesk", "DeskEnd"), ("StudyDesk", "Wardrobe"),
                   ("StudyDesk", "BookHutch"), ("ChairBack", "ChairSeat")])
    check_furniture_joints(joints, clearance=[("ChairBack", "StudyDesk")])
    export_asset("dorm_loft_unit")


# ---------------------------------------------------------------------------
# 7. High-Poly Campus Park Bench (Slatted Wood + Cast-Iron Scrolled Arms)
# ---------------------------------------------------------------------------
def build_bench_campus():
    reset_scene()
    wood = make_mat("BenchWood", hex_rgb(0xc68b58), roughness=0.65)
    iron = make_mat("BenchIron", hex_rgb(0x363e4a), roughness=0.45, metallic=0.65)

    tilt = 0.20
    # Account for the beveled bottom edge when setting the feet on the ground.
    leg_bevel = 0.008
    leg_z = 0.44 * math.cos(tilt) + (0.03 - leg_bevel) * math.sin(tilt)
    joints = []
    for i in range(4):
        add_box(f"SeatSlat_{i}", (1.75, 0.095, 0.032), loc=(0, -0.16 + i * 0.11, 0.44), mat=wood, bevel=0.008)
    for i in range(3):
        z = 0.556 + i * 0.14
        y = -0.25 - (z - leg_z) * math.tan(tilt) + 0.04
        add_box(f"BackSlat_{i}", (1.75, 0.032, 0.10), loc=(0, y, z), rot=(tilt, 0, 0), mat=wood, bevel=0.008)
    for sx in (-0.74, 0.74):
        add_box(f"LegF_{sx}", (0.05, 0.06, 0.41), loc=(sx, 0.16, 0.205), mat=iron, bevel=0.008)
        add_box(f"LegB_{sx}", (0.05, 0.06, 0.88), loc=(sx, -0.25, leg_z), rot=(tilt, 0, 0), mat=iron, bevel=leg_bevel)
        add_box(f"SeatRail_{sx}", (0.06, 0.46, 0.052), loc=(sx, -0.025, 0.402), mat=iron)
        add_box(f"ArmPost_{sx}", (0.04, 0.05, 0.17), loc=(sx, 0.16, 0.535), mat=iron)
        add_box(f"Arm_{sx}", (0.055, 0.49, 0.032), loc=(sx, -0.04, 0.626), mat=iron, bevel=0.008)
        joints.extend((f"SeatSlat_{i}", f"SeatRail_{sx}") for i in range(4))
        joints.extend((f"BackSlat_{i}", f"LegB_{sx}") for i in range(3))
        joints.extend([(f"LegF_{sx}", f"SeatRail_{sx}"), (f"LegB_{sx}", f"SeatRail_{sx}"),
                       (f"Arm_{sx}", f"LegB_{sx}"), (f"Arm_{sx}", f"ArmPost_{sx}"), (f"ArmPost_{sx}", "SeatSlat_3")])

    check_furniture_joints(joints)
    export_asset("bench_campus")


# ---------------------------------------------------------------------------
# 8. Sculpted Organic Trimmed Campus Hedge (Doubao Image 1)
# ---------------------------------------------------------------------------
def build_hedge_trimmed():
    reset_scene()
    hedge_brown = make_mat("HedgeRedLeaf", hex_rgb(0x885648), roughness=0.88)
    hedge_hi = make_mat("HedgeHighlight", hex_rgb(0x9e6756), roughness=0.85)

    mesh = bpy.data.meshes.new("HedgeBase")
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(2.6, 1.15, 1.05), verts=bm.verts)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=3, use_grid_fill=True)
    rng = random.Random(404)
    for v in bm.verts:
        # Round top corners + organic leafy puff displacement
        if v.co.z > 0.25:
            v.co.x *= 0.94
            v.co.y *= 0.90
        n = 0.065 * (math.sin(v.co.x * 5.0) * math.cos(v.co.y * 5.0) + (rng.random() - 0.5))
        v.co += v.co.normalized() * n
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("HedgeMain", mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = (0, 0, 0.52)
    obj.data.materials.append(hedge_brown)
    set_smooth(obj, True)
    # Soft top organic leaf tufts
    for i, x in enumerate((-0.8, 0.0, 0.8)):
        add_sphere(f"Tuft_{i}", 0.42, loc=(x, 0, 0.92), scale=(1.2, 1.05, 0.55), subdiv=2, mat=hedge_hi, noise=0.14, seed=55 + i)

    export_asset("hedge_trimmed")


# ---------------------------------------------------------------------------
# 9. High-Poly Campus Bicycle (自行车)
# ---------------------------------------------------------------------------
def build_bike_campus():
    reset_scene()
    frame_col = make_mat("BikeFrame", hex_rgb(0x4b94d9), roughness=0.35, metallic=0.55)
    tire_col = make_mat("BikeTire", hex_rgb(0x282d34), roughness=0.85)
    rim_col = make_mat("BikeRim", hex_rgb(0xd2d8df), roughness=0.3, metallic=0.8)
    seat_col = make_mat("BikeSeat", hex_rgb(0x3a322d), roughness=0.7)
    basket_col = make_mat("BikeBasket", hex_rgb(0x525d6b), roughness=0.45, metallic=0.6)

    # Wheels at X = -0.54 (rear) and +0.54 (front), Z = 0.34
    for wx, tag in ((-0.54, "Rear"), (0.54, "Front")):
        add_torus(f"Tire_{tag}", 0.32, 0.032, 24, 10, loc=(wx, 0, 0.35), rot=(math.pi / 2, 0, 0), mat=tire_col)
        add_torus(f"Rim_{tag}", 0.285, 0.014, 24, 8, loc=(wx, 0, 0.35), rot=(math.pi / 2, 0, 0), mat=rim_col)
        add_cyl(f"Hub_{tag}", 0.025, 0.025, 0.09, segs=8, loc=(wx, 0, 0.35), rot=(math.pi / 2, 0, 0), mat=rim_col)
        for sp in range(8):
            ang = sp * math.pi / 8
            add_cyl(
                f"Spoke_{tag}_{sp}",
                0.004,
                0.004,
                0.56,
                segs=4,
                loc=(wx, 0, 0.35),
                rot=(0, ang, 0),
                mat=rim_col,
                smooth=False,
            )

    # Diamond tubular frame
    add_tube_along("TopTube", [(-0.18, 0, 0.78), (0.36, 0, 0.80)], [0.022, 0.022], segs=8, mat=frame_col)
    add_tube_along("DownTube", [(-0.08, 0, 0.36), (0.37, 0, 0.76)], [0.024, 0.024], segs=8, mat=frame_col)
    add_tube_along("SeatTube", [(-0.08, 0, 0.36), (-0.21, 0, 0.92)], [0.022, 0.020], segs=8, mat=frame_col)
    add_tube_along("ForkL", [(0.36, 0.04, 0.84), (0.54, 0.04, 0.35)], [0.018, 0.014], segs=6, mat=frame_col)
    add_tube_along("ForkR", [(0.36, -0.04, 0.84), (0.54, -0.04, 0.35)], [0.018, 0.014], segs=6, mat=frame_col)
    add_tube_along("StayL", [(-0.54, 0.04, 0.35), (-0.19, 0.03, 0.76)], [0.014, 0.014], segs=6, mat=frame_col)
    add_tube_along("StayR", [(-0.54, -0.04, 0.35), (-0.19, -0.03, 0.76)], [0.014, 0.014], segs=6, mat=frame_col)
    add_tube_along("Handlebar", [(0.34, -0.28, 0.98), (0.38, -0.10, 0.96), (0.38, 0.10, 0.96), (0.34, 0.28, 0.98)], [0.018, 0.015, 0.015, 0.018], segs=8, mat=rim_col)
    add_tube_along("Stem", [(0.36, 0, 0.80), (0.38, 0, 0.96)], [0.018, 0.018], segs=8, mat=rim_col)

    # Contoured saddle + wire front basket
    add_sphere("Saddle", 0.13, loc=(-0.22, 0, 0.95), scale=(1.2, 0.65, 0.35), subdiv=2, mat=seat_col)
    add_box("Basket", (0.24, 0.30, 0.20), loc=(0.50, 0, 0.80), mat=basket_col, bevel=0.02)

    export_asset("bike_campus")


# ---------------------------------------------------------------------------
# 10. High-Poly Campus Electric Scooter (电动车)
# ---------------------------------------------------------------------------
def build_ebike_campus():
    reset_scene()
    body_col = make_mat("EbikeBody", hex_rgb(0xf4f1e8), roughness=0.32, metallic=0.12)
    accent_col = make_mat("EbikeAccent", hex_rgb(0x4798d6), roughness=0.35, metallic=0.2)
    tire_col = make_mat("EbikeTire", hex_rgb(0x252a30), roughness=0.88)
    rim_col = make_mat("EbikeRim", hex_rgb(0xcbd2da), roughness=0.3, metallic=0.75)
    seat_col = make_mat("EbikeSeat", hex_rgb(0x3a3532), roughness=0.72)
    lamp_col = make_mat("EbikeLamp", hex_rgb(0xfffbe6), roughness=0.15, emission=hex_rgb(0xfff3c4), emission_strength=0.75)

    for wx, tag in ((-0.56, "Rear"), (0.56, "Front")):
        add_torus(f"Tire_{tag}", 0.22, 0.065, 22, 10, loc=(wx, 0, 0.285), rot=(math.pi / 2, 0, 0), mat=tire_col)
        add_cyl(f"Hub_{tag}", 0.15, 0.15, 0.09, segs=12, loc=(wx, 0, 0.285), rot=(math.pi / 2, 0, 0), mat=rim_col)

    # Footboard deck + rear sculpted body + contoured front fairing shield
    add_box("Footboard", (0.76, 0.38, 0.12), loc=(0.0, 0, 0.28), mat=seat_col, bevel=0.025)
    add_box("RearBody", (0.68, 0.40, 0.34), loc=(-0.42, 0, 0.56), mat=body_col, bevel=0.06)
    add_box("RearAccent", (0.54, 0.42, 0.14), loc=(-0.42, 0, 0.58), mat=accent_col, bevel=0.03)
    add_box("FrontShield", (0.24, 0.42, 0.62), loc=(0.44, 0, 0.68), rot=(0, -0.22, 0), mat=body_col, bevel=0.06)
    add_box("FrontAccent", (0.26, 0.26, 0.38), loc=(0.46, 0, 0.72), rot=(0, -0.22, 0), mat=accent_col, bevel=0.04)

    # Cushioned seat, LED headlight, handlebars & mirrors
    add_box("CushionSeat", (0.58, 0.30, 0.12), loc=(-0.38, 0, 0.78), mat=seat_col, bevel=0.045)
    add_sphere("Headlight", 0.085, loc=(0.56, 0, 0.86), scale=(0.65, 1.1, 0.85), subdiv=2, mat=lamp_col)
    add_tube_along("Handlebar", [(0.36, -0.32, 1.02), (0.39, 0, 1.01), (0.36, 0.32, 1.02)], [0.02, 0.022, 0.02], segs=8, mat=seat_col)

    export_asset("ebike_campus")


# ---------------------------------------------------------------------------
# 11. High-Poly Sculpted Bronze Academic Statue (郭沫若像 / 严济慈像)
# ---------------------------------------------------------------------------
def build_statue_bronze():
    reset_scene()
    granite = make_mat("StatuePlinth", hex_rgb(0x282d35), roughness=0.35, metallic=0.1)
    stone = make_mat("StatueSteps", hex_rgb(0xded8cc), roughness=0.72)
    bronze = make_mat("SculptedBronze", hex_rgb(0x524236), roughness=0.42, metallic=0.68)

    # Stepped classical plinth
    add_box("BaseStep", (2.6, 2.4, 0.36), loc=(0, 0, 0.18), mat=stone, bevel=0.04)
    add_box("PlinthBody", (1.65, 1.45, 1.95), loc=(0, 0, 1.33), mat=granite, bevel=0.05)
    add_box("PlinthCap", (1.82, 1.62, 0.18), loc=(0, 0, 2.38), mat=granite, bevel=0.03)

    # Sculpted bronze standing figure in academic long coat (Z = 2.48 .. 5.45)
    # Draped lower coat with realistic vertical folds (fluted tapered cylinder)
    mesh = bpy.data.meshes.new("CoatSkirt")
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=20, radius1=0.58, radius2=0.40, depth=1.55)
    for v in bm.verts:
        ang = math.atan2(v.co.y, v.co.x)
        fold = 1.0 + 0.06 * math.sin(6 * ang) + 0.04 * math.cos(4 * ang)
        v.co.x *= fold * 1.08
        v.co.y *= fold * 0.82
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    coat = bpy.data.objects.new("CoatSkirt", mesh)
    bpy.context.collection.objects.link(coat)
    coat.location = (0, 0, 3.24)
    coat.data.materials.append(bronze)
    set_smooth(coat, True)

    # Torso, draped lapels, arms & scroll, sculpted head
    add_sphere("Torso", 0.44, loc=(0, 0, 4.35), scale=(1.12, 0.72, 1.25), subdiv=2, mat=bronze, noise=0.04)
    add_tube_along("ArmL", [(-0.42, 0, 4.65), (-0.54, -0.10, 4.18), (-0.28, -0.30, 4.02)], [0.14, 0.12, 0.10], segs=10, mat=bronze)
    add_tube_along("ArmR", [(0.42, 0, 4.65), (0.50, -0.05, 4.15), (0.36, -0.22, 3.85)], [0.14, 0.12, 0.10], segs=10, mat=bronze)
    add_cyl("Scroll", 0.055, 0.055, 0.46, segs=10, loc=(-0.22, -0.34, 4.02), rot=(0.2, 1.35, 0), mat=bronze)
    add_cyl("Neck", 0.13, 0.14, 0.24, segs=10, loc=(0, 0, 4.88), mat=bronze)
    add_sphere("Head", 0.25, loc=(0, -0.02, 5.14), scale=(0.92, 1.02, 1.15), subdiv=3, mat=bronze, noise=0.03)
    add_sphere("HairVolume", 0.26, loc=(0, 0.04, 5.20), scale=(0.98, 1.02, 0.92), subdiv=2, mat=bronze, noise=0.06)

    export_asset("statue_bronze")


if __name__ == "__main__":
    print("=== Building High-Poly Campus Props & Foliage Kit in Blender ===")
    build_tree_deciduous()
    build_tree_metasequoia()
    build_tree_sakura()
    build_street_lamp()
    build_classroom_desk_chair()
    build_dorm_loft_unit()
    build_bench_campus()
    build_hedge_trimmed()
    build_bike_campus()
    build_ebike_campus()
    build_statue_bronze()
    print("=== Done building 11 high-poly prop GLBs ===")
