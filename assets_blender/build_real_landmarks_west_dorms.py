r"""
USTC 3D Campus Game — Blender 5.3 Real-Photo & Satellite-Accurate Hero Landmarks Factory:
West Library (Cruciform 16F Upgrade), Mid Campus 11F Dorm Tower & 3F Courtyard Podium Wing,
East Campus 6F Pitched-Roof Dormitory, and West Teaching 3A-3B Skybridge & Breezeway Portal.

Run headlessly:
    D:\Software\Blender\blender.exe --background --python assets_blender/build_real_landmarks_west_dorms.py

Exports:
  - Editable .blend sources -> assets_blender/blend/landmarks/<stem>.blend
  - Game-ready .glb (Y-up)  -> public/models/landmarks/<stem>.glb

Coordinate convention (Blender Z-up -> glTF/Three.js Y-up with export_yup=True):
  - Blender +X -> Three.js +X (East)
  - Blender +Z -> Three.js +Y (Up; Z=0 is architectural ground datum)
  - Blender -Y -> Three.js +Z (South / primary front plaza facade)
"""
import bpy
import bmesh
import math
import os
from mathutils import Euler, Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_GLB = os.path.join(ROOT, "public", "models", "landmarks")
OUT_BLEND = os.path.join(ROOT, "assets_blender", "blend", "landmarks")
os.makedirs(OUT_GLB, exist_ok=True)
os.makedirs(OUT_BLEND, exist_ok=True)


# ---------------------------------------------------------------------------
# Shared Scene, Material, Geometry & Batching Utilities
# ---------------------------------------------------------------------------
def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def hex_rgb(h):
    return (((h >> 16) & 255) / 255.0, ((h >> 8) & 255) / 255.0, (h & 255) / 255.0)


def make_mat(name, rgba, roughness=0.72, metallic=0.0, alpha=1.0, emission=None, emission_strength=0.0):
    """Creates a clean Principled BSDF material compatible with ModelLoader toon conversion.
    NOTE: ModelLoader marks materials whose name matches /glass|window|water|lens|skylight/i
    or alpha < 0.92 as translucent glass. Keep opaque material names free of those substrings.
    """
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    if not mat.use_nodes:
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


def add_box(name, size, loc=(0, 0, 0), rot=(0, 0, 0), mat=None, bevel=0.0, bevel_segs=2):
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
        add_bevel(obj, bevel, bevel_segs)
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


class MeshBatch:
    """Accumulates repeated architectural geometry sharing one material into a single clean mesh."""

    def __init__(self):
        self.bm = bmesh.new()

    def add_box(self, size, loc=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0)):
        ret = bmesh.ops.create_cube(self.bm, size=1.0)
        verts = ret["verts"]
        m_scale = Matrix.Diagonal((size[0], size[1], size[2], 1.0))
        m_rot = Euler(rot, "XYZ").to_matrix().to_4x4()
        m_trans = Matrix.Translation(loc)
        bmesh.ops.transform(self.bm, matrix=m_trans @ m_rot @ m_scale, verts=verts)

    def add_cyl(self, r1, r2, depth, segs=12, loc=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0)):
        ret = bmesh.ops.create_cone(
            self.bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=depth
        )
        verts = ret["verts"]
        m_rot = Euler(rot, "XYZ").to_matrix().to_4x4()
        m_trans = Matrix.Translation(loc)
        bmesh.ops.transform(self.bm, matrix=m_trans @ m_rot, verts=verts)

    def build(self, name, mat, bevel=0.0, bevel_segs=1, smooth=False):
        if len(self.bm.verts) == 0:
            self.bm.free()
            return None
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        mesh = bpy.data.meshes.new(name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        if mat:
            obj.data.materials.append(mat)
        if bevel > 0:
            add_bevel(obj, bevel, bevel_segs)
            set_smooth(obj, True)
        elif smooth:
            set_smooth(obj, True)
        return obj


def add_recessed_window_strip(
    recess_batch,
    glass_batch,
    frame_batch,
    sill_batch,
    axis,
    face_coord,
    out_sign,
    center_u,
    z_mid,
    span_u,
    win_h,
    mullion_count=3,
    has_transom=True,
    sill_proj=0.22,
):
    """Builds a richly detailed 3D recessed ribbon or bay window along either X ('Y' face) or Y ('X' face).
    axis == 'Y': wall lies at y = face_coord, normal = (0, out_sign, 0), window spans X around center_u.
    axis == 'X': wall lies at x = face_coord, normal = (out_sign, 0, 0), window spans Y around center_u.
    """
    depth_rec = 0.24
    frame_t = 0.09
    frame_d = 0.22

    def pt(u, offset_n, z):
        if axis == "Y":
            return (u, face_coord + out_sign * offset_n, z)
        return (face_coord + out_sign * offset_n, u, z)

    def sz(du, dn, dz):
        return (du, dn, dz) if axis == "Y" else (dn, du, dz)

    # 1. Dark opaque interior backing behind glass (prevents hollow see-through look!)
    recess_batch.add_box(sz(span_u, 0.08, win_h), pt(center_u, -0.02, z_mid))
    # 2. Translucent tinted glass pane sitting proud of dark recess
    glass_batch.add_box(sz(span_u - 0.10, 0.06, win_h - 0.10), pt(center_u, 0.06, z_mid))
    # 3. Outer dark-charcoal perimeter frame (head, sill rail, left/right jambs)
    frame_batch.add_box(sz(span_u + 0.06, frame_d, frame_t), pt(center_u, 0.11, z_mid + win_h * 0.5 - frame_t * 0.5))
    frame_batch.add_box(sz(span_u + 0.06, frame_d, frame_t), pt(center_u, 0.11, z_mid - win_h * 0.5 + frame_t * 0.5))
    for side in (-1.0, 1.0):
        frame_batch.add_box(
            sz(frame_t, frame_d, win_h),
            pt(center_u + side * (span_u * 0.5 - frame_t * 0.5), 0.11, z_mid),
        )
    # 4. Vertical mullions
    if mullion_count > 1:
        for i in range(1, mullion_count):
            u = center_u - span_u * 0.5 + (span_u * i) / mullion_count
            frame_batch.add_box(sz(0.075, 0.16, win_h - 0.08), pt(u, 0.10, z_mid))
    # 5. Horizontal transom bar
    if has_transom:
        frame_batch.add_box(sz(span_u - 0.08, 0.14, 0.065), pt(center_u, 0.10, z_mid + win_h * 0.18))
    # 6. Projecting stone/concrete sill ledge
    if sill_batch is not None and sill_proj > 0:
        sill_batch.add_box(
            sz(span_u + 0.24, sill_proj + depth_rec * 0.5, 0.14),
            pt(center_u, sill_proj * 0.5, z_mid - win_h * 0.5 - 0.07),
        )


def add_ac_unit(ac_body_batch, ac_dark_batch, axis, face_coord, out_sign, u_pos, z_base):
    """Adds a crisp anime-stylized wall-mounted white AC outdoor condenser unit with fan grille & brackets."""
    w, d, h = 0.82, 0.34, 0.56

    def pt(u, offset_n, z):
        if axis == "Y":
            return (u, face_coord + out_sign * offset_n, z)
        return (face_coord + out_sign * offset_n, u, z)

    def sz(du, dn, dz):
        return (du, dn, dz) if axis == "Y" else (dn, du, dz)

    # White condenser casing
    ac_body_batch.add_box(sz(w, d, h), pt(u_pos, d * 0.5 + 0.05, z_base + h * 0.5))
    # Recessed circular/square dark fan vent + side service louver
    if axis == "Y":
        ac_dark_batch.add_cyl(
            0.20, 0.20, 0.05, segs=8,
            loc=pt(u_pos - 0.14, d + 0.05, z_base + h * 0.5),
            rot=(math.pi / 2, 0, 0),
        )
    else:
        ac_dark_batch.add_cyl(
            0.20, 0.20, 0.05, segs=8,
            loc=pt(u_pos - 0.14, d + 0.05, z_base + h * 0.5),
            rot=(0, math.pi / 2, 0),
        )
    ac_dark_batch.add_box(sz(0.14, 0.05, 0.34), pt(u_pos + 0.22, d + 0.04, z_base + h * 0.5))
    # Twin L-brackets underneath
    for su in (-0.28, 0.28):
        ac_dark_batch.add_box(sz(0.05, d + 0.06, 0.04), pt(u_pos + su, d * 0.5 + 0.03, z_base - 0.02))
        ac_dark_batch.add_box(sz(0.05, 0.04, 0.26), pt(u_pos + su, 0.03, z_base - 0.13))


def add_arch_spandrel_along_y(name, x_center, thickness_x, y0, y1, z_spring, z_top, arch_rise, mat, segs=16):
    """Creates a clean watertight arched spandrel spanning Y=[y0..y1] with open walkway underneath."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    y_mid = (y0 + y1) * 0.5
    half_span = (y1 - y0) * 0.5
    hx = thickness_x * 0.5

    front_arch, front_top = [], []
    back_arch, back_top = [], []
    for i in range(segs + 1):
        th = math.pi * i / segs
        y = y_mid - math.cos(th) * half_span
        z_a = z_spring + math.sin(th) * arch_rise
        front_arch.append(bm.verts.new((x_center - hx, y, z_a)))
        front_top.append(bm.verts.new((x_center - hx, y, z_top)))
        back_arch.append(bm.verts.new((x_center + hx, y, z_a)))
        back_top.append(bm.verts.new((x_center + hx, y, z_top)))

    for i in range(segs):
        # Front (-X) & Back (+X) faces
        bm.faces.new((front_arch[i], front_arch[i + 1], front_top[i + 1], front_top[i]))
        bm.faces.new((back_arch[i + 1], back_arch[i], back_top[i], back_top[i + 1]))
        # Curved arch underside soffit
        bm.faces.new((front_arch[i + 1], front_arch[i], back_arch[i], back_arch[i + 1]))
        # Top cap
        bm.faces.new((front_top[i], front_top[i + 1], back_top[i + 1], back_top[i]))

    # End caps at y0 and y1
    bm.faces.new((back_arch[0], front_arch[0], front_top[0], back_top[0]))
    bm.faces.new((front_arch[-1], back_arch[-1], back_top[-1], front_top[-1]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    set_smooth(obj, False)
    return obj


def export_landmark(stem):
    """Saves editable .blend and exports Three.js-ready Y-up .glb, printing exact stats & bbox."""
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
    min_co = Vector((1e9, 1e9, 1e9))
    max_co = Vector((-1e9, -1e9, -1e9))
    deps = bpy.context.evaluated_depsgraph_get()
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        ev = obj.evaluated_get(deps)
        m = ev.to_mesh()
        m.calc_loop_triangles()
        tris += len(m.loop_triangles)
        mw = obj.matrix_world
        for v in m.vertices:
            w = mw @ v.co
            if w.x < min_co.x:
                min_co.x = w.x
            if w.y < min_co.y:
                min_co.y = w.y
            if w.z < min_co.z:
                min_co.z = w.z
            if w.x > max_co.x:
                max_co.x = w.x
            if w.y > max_co.y:
                max_co.y = w.y
            if w.z > max_co.z:
                max_co.z = w.z
        ev.to_mesh_clear()

    w_x = max_co.x - min_co.x
    d_y = max_co.y - min_co.y
    h_above = max_co.z
    h_total = max_co.z - min_co.z
    glb_kb = os.path.getsize(glb_path) / 1024.0
    blend_kb = os.path.getsize(blend_path) / 1024.0
    print(
        f"  [HERO OK] {stem}.glb -> {tris:,} tris | GLB {glb_kb:.1f} KB | BLEND {blend_kb:.1f} KB | "
        f"W(X)={w_x:.2f}m x D(Y)={d_y:.2f}m x H_above0={h_above:.2f}m (Z=[{min_co.z:.2f}, {max_co.z:.2f}], H_total={h_total:.2f}m)"
    )


# ---------------------------------------------------------------------------
# 1. 西区图书馆 (West Campus Library — Major Upgrade!)
#    Target: ~86m (X) x 62m (Y) x 52m (Z above 0) + -2.5m granite foundation skirt.
#    Authentic stepped cruciform / cross-shaped 16F reading tower rising above a wide
#    terracotta-red brick 3F podium (0xb85f46), semicircular steel-ribbed barrel-vaulted
#    glass atrium arch on South (-Y), grand granite stairs, recessed dark-mullioned ribbon
#    windows on EVERY floor of all 4 cruciform arms, vertical concrete corner fins,
#    and crisp stepped light-grey flat roof with central glass skylight!
# ---------------------------------------------------------------------------
def build_west_library_hero():
    reset_scene()
    brick = make_mat("LibBrickTerra", hex_rgb(0xb85f46), roughness=0.76)
    brick_deep = make_mat("LibBrickAccent", hex_rgb(0x9c4c37), roughness=0.78)
    concrete = make_mat("LibConcreteFin", hex_rgb(0xebe5d8), roughness=0.68)
    granite = make_mat("LibGranitePlinth", hex_rgb(0xd5cfc2), roughness=0.78)
    roof_grey = make_mat("LibRoofLightGrey", hex_rgb(0xc6ccd4), roughness=0.76)
    steel = make_mat("LibSteelCharcoal", hex_rgb(0x333c48), roughness=0.40, metallic=0.62)
    recess_dark = make_mat("LibRecessInterior", hex_rgb(0x232e3a), roughness=0.88)
    glass = make_mat("LibAtriumGlass", hex_rgb(0x4a86aa), roughness=0.14, metallic=0.22, alpha=0.68)
    skylight_glass = make_mat("LibSkylightGlass", hex_rgb(0x74b8da), roughness=0.12, metallic=0.18, alpha=0.66)

    # Batch accumulators for crisp high-detail facade elements
    b_recess = MeshBatch()
    b_glass = MeshBatch()
    b_steel = MeshBatch()
    b_conc = MeshBatch()
    b_brick = MeshBatch()
    b_granite = MeshBatch()

    # Footprint dimensions:
    # Podium: 84.8m wide (X) x 51.2m deep (Y = -23.6 .. +27.6), cornice & corner fins reach 86.0m!
    # Front atrium barrel vault + grand stairs project South to Y = -33.9 -> total D(Y) = 62.0m!
    pod_w = 84.8
    pod_d = 51.2
    pod_cy = 2.0  # Y range: -23.6 to +27.6
    pod_y_south = pod_cy - pod_d * 0.5  # -23.6
    pod_y_north = pod_cy + pod_d * 0.5  # +27.6
    pod_h = 11.4  # 3F x 3.8m

    # Deep foundation granite plinth skirt (Z = -2.5 .. 0.0) + subtle 0.35m podium base curb
    add_box("FoundationPlinth", (pod_w + 0.8, pod_d + 0.8, 2.5), loc=(0, pod_cy, -1.25), mat=granite)
    add_box("EntryPlazaPlinth", (34.0, 11.0, 2.5), loc=(0, pod_y_south - 4.8, -1.25), mat=granite)

    # Wide 3F terracotta-red brick podium + crisp pale-concrete horizontal bands & parapet
    add_box("PodiumMain", (pod_w, pod_d, pod_h), loc=(0, pod_cy, pod_h * 0.5), mat=brick, bevel=0.14)
    add_box("PodiumBaseDado", (pod_w + 0.35, pod_d + 0.35, 0.65), loc=(0, pod_cy, 0.325), mat=granite, bevel=0.04)
    for fz in (3.8, 7.6, pod_h):
        add_box(f"PodBand_{fz:.1f}", (pod_w + 0.8, pod_d + 0.8, 0.42), loc=(0, pod_cy, fz), mat=concrete, bevel=0.05)

    # Podium light-grey flat roof deck + crisp parapet rim (Z = 11.4 .. 12.15)
    add_box("PodiumRoofDeck", (pod_w - 0.6, pod_d - 0.6, 0.25), loc=(0, pod_cy, pod_h + 0.12), mat=roof_grey)
    par_h = 0.68
    b_conc.add_box((pod_w + 0.2, 0.48, par_h), (0, pod_y_north - 0.24, pod_h + par_h * 0.5))
    b_conc.add_box((pod_w + 0.2, 0.48, par_h), (0, pod_y_south + 0.24, pod_h + par_h * 0.5))
    b_conc.add_box((0.48, pod_d, par_h), (-pod_w * 0.5 + 0.24, pod_cy, pod_h + par_h * 0.5))
    b_conc.add_box((0.48, pod_d, par_h), (pod_w * 0.5 - 0.24, pod_cy, pod_h + par_h * 0.5))

    # Podium vertical concrete corner fins & rhythmic facade pilasters
    for sx in (-1, 1):
        for sy in (-1, 1):
            cx = sx * (pod_w * 0.5 + 0.16)
            cy = pod_cy + sy * (pod_d * 0.5 + 0.16)
            b_conc.add_box((0.82, 0.82, pod_h + 0.8), (cx, cy, (pod_h + 0.8) * 0.5))

    # Podium 3F recessed ribbon windows on South (-Y, flanking central arch), North (+Y), East & West
    for fl in range(3):
        z_mid = fl * 3.8 + 2.05
        # South face (-Y): 3 bays West of atrium + 3 bays East of atrium
        for bx in (-35.5, -26.5, -17.8, 17.8, 26.5, 35.5):
            add_recessed_window_strip(
                b_recess, b_glass, b_steel, b_conc,
                "Y", pod_y_south, -1, bx, z_mid, 6.8, 2.15, mullion_count=4,
            )
        # North face (+Y): 9 continuous bays
        for i in range(9):
            bx = -35.6 + i * 8.9
            add_recessed_window_strip(
                b_recess, b_glass, b_steel, b_conc,
                "Y", pod_y_north, 1, bx, z_mid, 6.9, 2.15, mullion_count=4,
            )
        # East (+X) & West (-X) podium flanks: 5 bays each
        for sx in (-1, 1):
            for i in range(5):
                by = pod_cy - 19.2 + i * 9.6
                add_recessed_window_strip(
                    b_recess, b_glass, b_steel, b_conc,
                    "X", sx * (pod_w * 0.5), sx, by, z_mid, 7.2, 2.15, mullion_count=4,
                )

    # Terracotta intermediate piers on podium flanks
    for bx in (-31.0, -22.2, 22.2, 31.0):
        b_brick.add_box((0.95, 0.55, pod_h), (bx, pod_y_south - 0.12, pod_h * 0.5))
    for i in range(8):
        bx = -31.15 + i * 8.9
        b_brick.add_box((0.95, 0.55, pod_h), (bx, pod_y_north + 0.12, pod_h * 0.5))

    # -----------------------------------------------------------------------
    # HERO FRONT ENTRANCE (-Y): Semicircular Steel-Ribbed Barrel-Vaulted Glass Atrium Arch
    # -----------------------------------------------------------------------
    arch_r = 10.6
    arch_d = 12.6
    arch_y_front = -30.2  # Projects 6.5m in front of South podium wall
    arch_y_back = arch_y_front + arch_d
    arch_y_mid = (arch_y_front + arch_y_back) * 0.5
    arch_z = 9.4  # Spring line at top of grand 2.5F lobby portal; crown hits Z=20.0m!

    # Twin monumental concrete & terracotta portal flank piers framing the arch
    for sx in (-1, 1):
        px = sx * (arch_r + 1.15)
        add_box(f"AtriumFlankPier_{sx}", (2.1, arch_d + 0.6, arch_z + 1.8), loc=(px, arch_y_mid, (arch_z + 1.8) * 0.5), mat=concrete, bevel=0.08)
        add_box(f"AtriumButtress_{sx}", (1.3, arch_d - 1.2, arch_z + 0.6), loc=(px + sx * 1.45, arch_y_mid + 0.6, (arch_z + 0.6) * 0.5), mat=brick_deep, bevel=0.06)

    # Smooth 32-segment semicircular barrel-vault glass shell (Solidified!)
    vmesh = bpy.data.meshes.new("AtriumBarrelVaultGlass")
    vbm = bmesh.new()
    segs = 32
    front_v, back_v = [], []
    for i in range(segs + 1):
        th = math.pi * i / segs
        x = math.cos(th) * arch_r
        z = arch_z + math.sin(th) * arch_r
        front_v.append(vbm.verts.new((x, arch_y_front, z)))
        back_v.append(vbm.verts.new((x, arch_y_back, z)))
    for i in range(segs):
        vbm.faces.new((front_v[i], front_v[i + 1], back_v[i + 1], back_v[i]))
    bmesh.ops.recalc_face_normals(vbm, faces=vbm.faces)
    vbm.to_mesh(vmesh)
    vbm.free()
    vobj = bpy.data.objects.new("AtriumBarrelVaultGlass", vmesh)
    bpy.context.collection.objects.link(vobj)
    vobj.data.materials.append(glass)
    set_smooth(vobj, True)
    sol = vobj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.16

    # Semicircular front glazed tympanum wall filling the arch front + deep recessed lobby glass wall
    tmesh = bpy.data.meshes.new("AtriumTympanumGlass")
    tbm = bmesh.new()
    center_v = tbm.verts.new((0, arch_y_front + 0.45, arch_z))
    ring_v = [tbm.verts.new((math.cos(math.pi * i / segs) * (arch_r - 0.15), arch_y_front + 0.45, arch_z + math.sin(math.pi * i / segs) * (arch_r - 0.15))) for i in range(segs + 1)]
    for i in range(segs):
        tbm.faces.new((center_v, ring_v[i], ring_v[i + 1]))
    bmesh.ops.recalc_face_normals(tbm, faces=tbm.faces)
    tbm.to_mesh(tmesh)
    tbm.free()
    tobj = bpy.data.objects.new("AtriumTympanumGlass", tmesh)
    bpy.context.collection.objects.link(tobj)
    tobj.data.materials.append(glass)
    sol_t = tobj.modifiers.new("Solidify", "SOLIDIFY")
    sol_t.thickness = 0.10

    # Deep recessed atrium interior backdrop + lower glass curtain wall & dark steel portal grid
    add_box("AtriumLobbyBacking", (arch_r * 1.92, 0.4, arch_z + arch_r * 0.65), loc=(0, arch_y_front + 2.4, (arch_z + arch_r * 0.65) * 0.5), mat=recess_dark)
    add_box("AtriumLowerGlass", (arch_r * 1.96, 0.14, arch_z - 1.4), loc=(0, arch_y_front + 0.55, 1.4 + (arch_z - 1.4) * 0.5), mat=glass)
    # Curtain wall vertical mullions + horizontal transoms across the semicircular tympanum & lower lobby
    for mx in (-8.4, -5.6, -2.8, 0.0, 2.8, 5.6, 8.4):
        top_z = arch_z + math.sqrt(max(0.0, (arch_r - 0.15) ** 2 - mx * mx))
        h_m = top_z - 1.4
        b_steel.add_box((0.16, 0.28, h_m), (mx, arch_y_front + 0.42, 1.4 + h_m * 0.5))
    for tz in (4.2, 6.8, arch_z, arch_z + 3.2, arch_z + 6.4):
        if tz <= arch_z:
            hw = arch_r - 0.1
        else:
            dz = tz - arch_z
            hw = math.sqrt(max(0.0, (arch_r - 0.15) ** 2 - dz * dz))
        if hw > 0.6:
            b_steel.add_box((hw * 2.0, 0.28, 0.18), (0, arch_y_front + 0.42, tz))
    # Entrance door vestibule canopy at top of grand stairs
    add_box("AtriumEntryCanopy", (12.4, 3.2, 0.42), loc=(0, arch_y_front - 0.9, 4.6), mat=steel, bevel=0.04)

    # 9 curved structural steel barrel-vault arch ribs + bold front stone arch ring + 7 longitudinal purlins!
    n_ribs = 9
    for rib_i in range(n_ribs):
        ry = arch_y_front + (rib_i * arch_d) / (n_ribs - 1)
        is_front = rib_i == 0
        rr = arch_r + (0.34 if is_front else 0.16)
        thick = 0.78 if is_front else 0.24
        depth = 0.95 if is_front else 0.22
        target_batch = b_conc if is_front else b_steel
        for i in range(segs):
            th0 = math.pi * i / segs
            th1 = math.pi * (i + 1) / segs
            th_m = (th0 + th1) * 0.5
            seg_l = rr * (th1 - th0) + 0.08
            target_batch.add_box(
                (seg_l, depth, thick),
                (math.cos(th_m) * rr, ry, arch_z + math.sin(th_m) * rr),
                (0.0, math.pi / 2.0 - th_m, 0.0),
            )
    # 7 longitudinal steel barrel-vault purlins tying all 9 arch trusses together
    for k in range(1, 8):
        th = math.pi * k / 8.0
        pr = arch_r + 0.18
        b_steel.add_box(
            (0.18, arch_d + 0.1, 0.20),
            (math.cos(th) * pr, arch_y_mid, arch_z + math.sin(th) * pr),
            (0.0, math.pi / 2.0 - th, 0.0),
        )

    # Grand ceremonial granite entrance platform & 8 broad steps (Y = -33.9 .. -28.0, Z = 0.0 .. 1.6m!)
    add_box("GrandTerrace", (25.6, 3.2, 1.6), loc=(0, arch_y_front + 0.4, 0.8), mat=granite, bevel=0.04)
    n_steps = 8
    for s in range(n_steps):
        step_w = 24.4 + (n_steps - 1 - s) * 0.45
        step_y = arch_y_front - 3.7 + s * 0.50
        step_h = 0.20 * (s + 1)
        b_granite.add_box((step_w, 0.54, step_h), (0, step_y, step_h * 0.5))
    # Stepped granite cheek walls & sleek brushed steel handrails flanking grand stairs
    for sx in (-1, 1):
        b_granite.add_box((0.95, 4.4, 1.25), (sx * 13.4, arch_y_front - 1.9, 0.625))
        for rx_off in (-7.2, 0.0, 7.2):
            b_steel.add_box((0.08, 4.1, 0.08), (rx_off, arch_y_front - 1.9, 1.65), (0.38, 0, 0))
            for st_i in range(3):
                b_steel.add_box((0.07, 0.07, 0.95), (rx_off, arch_y_front - 3.6 + st_i * 1.6, 0.65 + st_i * 0.55))

    # -----------------------------------------------------------------------
    # STEPPED CRUCIFORM / CROSS-SHAPED 16F READING TOWER (Z = 11.4m -> 52.0m!)
    # Matches amap_west_south_satellite.png unmistakable cross-shaped plan!
    # -----------------------------------------------------------------------
    tw_cy = 3.2  # Slightly back from the barrel-vault atrium so the arch breathes heroically!
    z_pod_top = pod_h  # 11.4m

    # Helper to populate recessed ribbon windows on all exposed faces of a rectangular tower bar
    def detail_tower_block(x0, x1, y0, y1, z_start, n_floors, floor_h, skip_faces=()):
        w_blk = x1 - x0
        d_blk = y1 - y0
        cx = (x0 + x1) * 0.5
        cy = (y0 + y1) * 0.5
        h_blk = n_floors * floor_h

        # Vertical pale-concrete corner fins anchoring all 4 corners!
        for sx in (x0, x1):
            for sy in (y0, y1):
                dx = -0.18 if sx == x0 else 0.18
                dy = -0.18 if sy == y0 else 0.18
                b_conc.add_box((0.88, 0.88, h_blk + 0.5), (sx + dx, sy + dy, z_start + h_blk * 0.5 + 0.15))

        for fl in range(n_floors):
            fz_bot = z_start + fl * floor_h
            fz_mid = fz_bot + floor_h * 0.54
            fz_top = fz_bot + floor_h
            # Crisp light-concrete spandrel belt every floor
            b_conc.add_box((w_blk + 0.36, d_blk + 0.36, 0.24), (cx, cy, fz_top))

            # Ribbon windows on South (-Y) & North (+Y) faces
            if w_blk >= 10.0:
                bay_span = w_blk - 2.6
                mulls = max(3, int(round(bay_span / 2.2)))
                if "S" not in skip_faces:
                    add_recessed_window_strip(
                        b_recess, b_glass, b_steel, None,
                        "Y", y0, -1, cx, fz_mid, bay_span, floor_h * 0.56, mullion_count=mulls, has_transom=False,
                    )
                if "N" not in skip_faces:
                    add_recessed_window_strip(
                        b_recess, b_glass, b_steel, None,
                        "Y", y1, 1, cx, fz_mid, bay_span, floor_h * 0.56, mullion_count=mulls, has_transom=False,
                    )
            # Ribbon windows on West (-X) & East (+X) faces
            if d_blk >= 10.0:
                bay_span = d_blk - 2.6
                mulls = max(3, int(round(bay_span / 2.2)))
                if "W" not in skip_faces:
                    add_recessed_window_strip(
                        b_recess, b_glass, b_steel, None,
                        "X", x0, -1, cy, fz_mid, bay_span, floor_h * 0.56, mullion_count=mulls, has_transom=False,
                    )
                if "E" not in skip_faces:
                    add_recessed_window_strip(
                        b_recess, b_glass, b_steel, None,
                        "X", x1, 1, cy, fz_mid, bay_span, floor_h * 0.56, mullion_count=mulls, has_transom=False,
                    )

    # Central 16F Core Square (20m x 20m, rising 13 floors above 3F podium -> Z = 11.4 .. 49.4m!)
    fl_h = 2.92  # 13 upper floors x 2.923m = 38.0m -> top at 49.4m + parapet/skylight = 52.0m!
    core_w = 20.0
    core_d = 20.0
    core_h = 13 * fl_h  # 37.96m -> top = 49.36m
    add_box("TowerCore16F", (core_w, core_d, core_h), loc=(0, tw_cy, z_pod_top + core_h * 0.5), mat=brick, bevel=0.12)
    # 4 corner concrete fins on central 16F core
    for sx in (-1, 1):
        for sy in (-1, 1):
            b_conc.add_box(
                (1.1, 1.1, core_h + 0.9),
                (sx * (core_w * 0.5 + 0.15), tw_cy + sy * (core_d * 0.5 + 0.15), z_pod_top + (core_h + 0.9) * 0.5),
            )

    # CRUCIFORM ARM TIER A (Lower-Mid 4F–10F = 7 floors -> Z = 11.4 .. 31.84m):
    # Outer East/West & North/South arms creating the bold cross footprint!
    tier_a_floors = 7
    tier_a_h = tier_a_floors * fl_h  # 20.44m -> top = 31.84m
    # West Arm (-X: -28.0 .. -10.0) & East Arm (+X: +10.0 .. +28.0), Y width = 15.2m
    arm_ew_d = 15.2
    for side in (-1, 1):
        ax0 = -28.0 if side == -1 else 10.0
        ax1 = -10.0 if side == -1 else 28.0
        add_box(
            f"CruciformArmEW_Low_{side}",
            (ax1 - ax0, arm_ew_d, tier_a_h),
            loc=((ax0 + ax1) * 0.5, tw_cy, z_pod_top + tier_a_h * 0.5),
            mat=brick,
            bevel=0.10,
        )
        # Stepped light-grey flat roof terrace on outer arm top
        add_box(
            f"RoofTerraceEW_Low_{side}",
            (ax1 - ax0 - 0.4, arm_ew_d - 0.4, 0.25),
            loc=((ax0 + ax1) * 0.5, tw_cy, z_pod_top + tier_a_h + 0.12),
            mat=roof_grey,
        )
        add_box(
            f"ParapetEW_Low_{side}",
            (ax1 - ax0 + 0.3, arm_ew_d + 0.3, 0.65),
            loc=((ax0 + ax1) * 0.5, tw_cy, z_pod_top + tier_a_h + 0.32),
            mat=concrete,
            bevel=0.04,
        )
        detail_tower_block(
            ax0, ax1, tw_cy - arm_ew_d * 0.5, tw_cy + arm_ew_d * 0.5,
            z_pod_top, tier_a_floors, fl_h,
            skip_faces=("E",) if side == -1 else ("W",),
        )

    # South Arm (-Y: tw_cy-21.0 .. tw_cy-10.0) & North Arm (+Y: tw_cy+10.0 .. tw_cy+21.0), X width = 15.2m
    arm_ns_w = 15.2
    for side in (-1, 1):
        ay0 = tw_cy - 21.0 if side == -1 else tw_cy + 10.0
        ay1 = tw_cy - 10.0 if side == -1 else tw_cy + 21.0
        add_box(
            f"CruciformArmNS_Low_{side}",
            (arm_ns_w, ay1 - ay0, tier_a_h),
            loc=(0, (ay0 + ay1) * 0.5, z_pod_top + tier_a_h * 0.5),
            mat=brick,
            bevel=0.10,
        )
        add_box(
            f"RoofTerraceNS_Low_{side}",
            (arm_ns_w - 0.4, ay1 - ay0 - 0.4, 0.25),
            loc=(0, (ay0 + ay1) * 0.5, z_pod_top + tier_a_h + 0.12),
            mat=roof_grey,
        )
        add_box(
            f"ParapetNS_Low_{side}",
            (arm_ns_w + 0.3, ay1 - ay0 + 0.3, 0.65),
            loc=(0, (ay0 + ay1) * 0.5, z_pod_top + tier_a_h + 0.32),
            mat=concrete,
            bevel=0.04,
        )
        detail_tower_block(
            -arm_ns_w * 0.5, arm_ns_w * 0.5, ay0, ay1,
            z_pod_top, tier_a_floors, fl_h,
            skip_faces=("N",) if side == -1 else ("S",),
        )

    # CRUCIFORM ARM TIER B (Upper-Mid 11F–14F = 4 floors -> Z = 31.84 .. 43.52m):
    # Stepped-in inner cruciform arms creating iconic wedding-cake cross skyline!
    z_tier_b = z_pod_top + tier_a_h  # 31.84m
    tier_b_floors = 4
    tier_b_h = tier_b_floors * fl_h  # 11.68m -> top = 43.52m
    arm_b_span = 14.4
    for side in (-1, 1):
        # East / West stepped inner arms (extend 10.5m from core edge -> ±20.5m)
        ax0 = -20.5 if side == -1 else 10.0
        ax1 = -10.0 if side == -1 else 20.5
        add_box(
            f"CruciformArmEW_Up_{side}",
            (ax1 - ax0, arm_b_span, tier_b_h),
            loc=((ax0 + ax1) * 0.5, tw_cy, z_tier_b + tier_b_h * 0.5),
            mat=brick,
            bevel=0.10,
        )
        add_box(
            f"RoofTerraceEW_Up_{side}",
            (ax1 - ax0 - 0.3, arm_b_span - 0.3, 0.25),
            loc=((ax0 + ax1) * 0.5, tw_cy, z_tier_b + tier_b_h + 0.12),
            mat=roof_grey,
        )
        add_box(
            f"ParapetEW_Up_{side}",
            (ax1 - ax0 + 0.3, arm_b_span + 0.3, 0.62),
            loc=((ax0 + ax1) * 0.5, tw_cy, z_tier_b + tier_b_h + 0.31),
            mat=concrete,
            bevel=0.04,
        )
        detail_tower_block(
            ax0, ax1, tw_cy - arm_b_span * 0.5, tw_cy + arm_b_span * 0.5,
            z_tier_b, tier_b_floors, fl_h,
            skip_faces=("E",) if side == -1 else ("W",),
        )
        # North / South stepped inner arms (extend 6.5m from core edge -> ±16.5m)
        ay0 = tw_cy - 16.5 if side == -1 else tw_cy + 10.0
        ay1 = tw_cy - 10.0 if side == -1 else tw_cy + 16.5
        add_box(
            f"CruciformArmNS_Up_{side}",
            (arm_b_span, ay1 - ay0, tier_b_h),
            loc=(0, (ay0 + ay1) * 0.5, z_tier_b + tier_b_h * 0.5),
            mat=brick,
            bevel=0.10,
        )
        add_box(
            f"RoofTerraceNS_Up_{side}",
            (arm_b_span - 0.3, ay1 - ay0 - 0.3, 0.25),
            loc=(0, (ay0 + ay1) * 0.5, z_tier_b + tier_b_h + 0.12),
            mat=roof_grey,
        )
        add_box(
            f"ParapetNS_Up_{side}",
            (arm_b_span + 0.3, ay1 - ay0 + 0.3, 0.62),
            loc=(0, (ay0 + ay1) * 0.5, z_tier_b + tier_b_h + 0.31),
            mat=concrete,
            bevel=0.04,
        )
        detail_tower_block(
            -arm_b_span * 0.5, arm_b_span * 0.5, ay0, ay1,
            z_tier_b, tier_b_floors, fl_h,
            skip_faces=("N",) if side == -1 else ("S",),
        )

    # CRUCIFORM CROWN TIER C (15F–16F = 2 top floors on central core -> Z = 43.52 .. 49.36m):
    # Exposed ribbon windows wrapping all 4 sides of the 16F crown!
    z_tier_c = z_tier_b + tier_b_h  # 43.52m
    detail_tower_block(
        -core_w * 0.5, core_w * 0.5, tw_cy - core_d * 0.5, tw_cy + core_d * 0.5,
        z_tier_c, 2, fl_h,
    )

    # Crisp stepped light-grey flat roof crown + parapet + central glazed skylight lantern (reaches Z = 52.0m!)
    z_roof = z_pod_top + core_h  # 49.36m
    add_box("CrownRoofSlab", (core_w + 1.0, core_d + 1.0, 0.68), loc=(0, tw_cy, z_roof + 0.34), mat=concrete, bevel=0.06)
    add_box("CrownRoofDeck", (core_w - 0.6, core_d - 0.6, 0.26), loc=(0, tw_cy, z_roof + 0.68), mat=roof_grey)
    # Stepped light-grey mechanical collar ring + central square steel-mullioned glass skylight!
    add_box("SkylightCurb", (11.6, 11.6, 0.72), loc=(0, tw_cy, z_roof + 1.05), mat=roof_grey, bevel=0.05)
    # Glazed hipped-pyramid skylight (9.6m x 9.6m rising cleanly to Z = 52.0m!)
    smesh = bpy.data.meshes.new("CentralSkylightGlass")
    sbm = bmesh.new()
    shw = 4.9
    sz0 = z_roof + 1.38
    sz1 = 52.0
    sv0 = sbm.verts.new((-shw, tw_cy - shw, sz0))
    sv1 = sbm.verts.new((shw, tw_cy - shw, sz0))
    sv2 = sbm.verts.new((shw, tw_cy + shw, sz0))
    sv3 = sbm.verts.new((-shw, tw_cy + shw, sz0))
    sv_top = sbm.verts.new((0.0, tw_cy, sz1))
    sbm.faces.new((sv0, sv1, sv_top))
    sbm.faces.new((sv1, sv2, sv_top))
    sbm.faces.new((sv2, sv3, sv_top))
    sbm.faces.new((sv3, sv0, sv_top))
    sbm.faces.new((sv3, sv2, sv1, sv0))
    bmesh.ops.recalc_face_normals(sbm, faces=sbm.faces)
    sbm.to_mesh(smesh)
    sbm.free()
    sobj = bpy.data.objects.new("CentralSkylightGlass", smesh)
    bpy.context.collection.objects.link(sobj)
    sobj.data.materials.append(skylight_glass)

    # Steel skylight hip rafters & horizontal mullion frame
    b_steel.add_box((10.0, 0.22, 0.24), (0, tw_cy - shw, sz0 + 0.08))
    b_steel.add_box((10.0, 0.22, 0.24), (0, tw_cy + shw, sz0 + 0.08))
    b_steel.add_box((0.22, 10.0, 0.24), (-shw, tw_cy, sz0 + 0.08))
    b_steel.add_box((0.22, 10.0, 0.24), (shw, tw_cy, sz0 + 0.08))
    diag_l = math.hypot(shw * math.sqrt(2), sz1 - sz0)
    slope_ang = math.atan2(sz1 - sz0, shw * math.sqrt(2))
    for i in range(4):
        ang = math.pi * 0.25 + i * math.pi * 0.5
        mid_r = shw * math.sqrt(2) * 0.5
        b_steel.add_box(
            (diag_l, 0.18, 0.20),
            (math.cos(ang) * mid_r, tw_cy + math.sin(ang) * mid_r, (sz0 + sz1) * 0.5),
            (0.0, slope_ang, ang),
        )

    # Flush batched detail meshes
    b_recess.build("LibWindowRecesses", recess_dark)
    b_glass.build("LibRibbonGlass", glass)
    b_steel.build("LibSteelMullions", steel)
    b_conc.build("LibConcreteFinsAndTrims", concrete)
    b_brick.build("LibBrickPiers", brick_deep)
    b_granite.build("LibGrandStairs", granite)

    export_landmark("west_library_hero")


# ---------------------------------------------------------------------------
# 2. 中区宿舍裙楼 / 创寰宇学府连廊翼 (Mid Campus 3F Courtyard Podium Wing)
#    Target: EXACTLY 10.0m wide (X) x 26.0m long (Y) x 11.2m tall (Z above 0)
#            + buried -2.0m courtyard foundation apron (1F walkway 100% open & walkable!).
#    Butter-yellow stone cladding (0xecd28f), 3 open walkable 1F colonnade archways with
#    sturdy chamfered piers, double-height 2F-3F dark-charcoal mullioned glass curtain wall
#    recessed cleanly between vertical butter-yellow stone fins, horizontal projecting cornice
#    ledges, and crisp dark slate flat roof parapet (0x445360)!
# ---------------------------------------------------------------------------
def build_mid_dorm_podium_wing():
    reset_scene()
    butter = make_mat("PodButterStone", hex_rgb(0xecd28f), roughness=0.72)
    butter_trim = make_mat("PodButterTrim", hex_rgb(0xdfc178), roughness=0.74)
    granite = make_mat("PodGraniteBase", hex_rgb(0xd8d2c6), roughness=0.78)
    slate_roof = make_mat("PodSlateParapet", hex_rgb(0x445360), roughness=0.60)
    roof_deck = make_mat("PodRoofDeck", hex_rgb(0x7c858f), roughness=0.82)
    charcoal = make_mat("PodMullionCharcoal", hex_rgb(0x323b46), roughness=0.40, metallic=0.58)
    recess_dark = make_mat("PodInteriorBack", hex_rgb(0x222c37), roughness=0.88)
    ceiling_warm = make_mat("PodColonnadeCeil", hex_rgb(0xf4efe4), roughness=0.75)
    glass = make_mat("PodCurtainGlass", hex_rgb(0x4b80a0), roughness=0.14, metallic=0.20, alpha=0.68)
    led_warm = make_mat("PodSoffitLamp", hex_rgb(0xfff4d8), roughness=0.35, emission=hex_rgb(0xffe9b5), emission_strength=0.45)

    W, L, H = 10.0, 26.0, 11.2
    h_1f = 3.85  # Clear walkable 1F colonnade height!
    # Main stone body width slightly inside 10.0m so projecting cornice ledges hit exact 10.0m x 26.0m!
    body_w = 9.40
    body_l = 25.40

    b_mull = MeshBatch()
    b_glass = MeshBatch()
    b_trim = MeshBatch()
    b_granite = MeshBatch()
    b_lamp = MeshBatch()

    # Buried ground foundation slab (Z = -2.0 .. 0.0) + raised butter-yellow entry plinth apron
    add_box("FoundationSlab", (W + 0.4, L - 0.1, 2.0), loc=(0, 0, -1.0), mat=granite)
    add_box("EntryApronBase", (W + 0.55, L - 0.2, 0.46), loc=(0, 0, 0.23), mat=butter_trim, bevel=0.03)

    # 1F REAL-PHOTO FLAT-LINTEL RECESSED GLASS ENTRY PORTICO + FLANKING WINDOWS (NO colonial arches!)
    # Solid inner 1F lobby/activity core recessed behind the outer facade columns!
    add_box("LobbyInnerCore1F", (body_w - 2.6, body_l - 1.2, h_1f - 0.25), loc=(0, 0, (h_1f - 0.25) * 0.5 + 0.2), mat=recess_dark)
    # Central recessed glass double-door vestibule on BOTH East (+X) and West (-X) faces + wide granite steps!
    door_w = 5.4
    for sx in (-1, 1):
        gx = sx * (body_w * 0.5 - 1.25)
        b_glass.add_box((0.08, door_w, 2.75), (gx, 0.0, 0.45 + 1.375))
        # Door frames & transom bars
        for dy in (-door_w * 0.5, -1.35, 0.0, 1.35, door_w * 0.5):
            b_mull.add_box((0.16, 0.10, 2.82), (gx + sx * 0.04, dy, 0.45 + 1.41))
        b_mull.add_box((0.18, door_w + 0.2, 0.14), (gx + sx * 0.04, 0.0, 3.22))
        # Wide granite entrance steps + twin dark side ramps leading up to the 1F entrance!
        for st in range(3):
            step_x = sx * (body_w * 0.5 + 0.22 + st * 0.34)
            step_h = 0.44 - st * 0.13
            b_granite.add_box((0.36, door_w + 0.8, step_h), (step_x, 0.0, step_h * 0.5))
        for ry in (-door_w * 0.5 - 0.65, door_w * 0.5 + 0.65):
            b_mull.add_box((1.15, 0.48, 0.26), (sx * (body_w * 0.5 + 0.55), ry, 0.16))
        # Flanking 1F dark recessed window bays left & right of entrance vestibule
        for wy in (-7.2, 7.2):
            b_glass.add_box((0.08, 4.6, 2.45), (sx * (body_w * 0.5 - 0.55), wy, 1.78))
            for k in range(4):
                my = wy - 2.3 + (4.6 * k) / 3.0
                b_mull.add_box((0.16, 0.09, 2.50), (sx * (body_w * 0.5 - 0.50), my, 1.78))
            b_mull.add_box((0.16, 4.7, 0.10), (sx * (body_w * 0.5 - 0.50), wy, 0.56))
            b_mull.add_box((0.16, 4.7, 0.10), (sx * (body_w * 0.5 - 0.50), wy, 3.02))
        # Solid butter-yellow 1F structural flanking piers framing the flat entrance portico!
        for py, pd in ((-11.6, 2.2), (-3.7, 1.35), (3.7, 1.35), (11.6, 2.2)):
            add_box(f"EntryPier1F_{sx}_{py:.1f}", (1.15, pd, h_1f - 0.3), loc=(sx * (body_w * 0.5 - 0.52), py, 0.35 + (h_1f - 0.3) * 0.5), mat=butter, bevel=0.05)
        b_lamp.add_box((0.55, 3.2, 0.08), (sx * (body_w * 0.5 - 0.55), 0.0, h_1f - 0.14))

    # Crisp flat lintel soffit & butter-yellow 1F/2F sign beam ("2/4号楼 出入口" / "3号楼 出入口"!)
    add_box("LintelBeam1F2F", (W, L, 0.78), loc=(0, 0, h_1f + 0.04), mat=butter, bevel=0.04)

    # -----------------------------------------------------------------------
    # 2F–3F DOUBLE-HEIGHT CHARCOAL-GRIDDED GLASS CURTAIN WALL + VERTICAL FINS + LATTICE SCREENS!
    # Matches the exact USTC real photo of 3# / 2-4# / 5-6# yellow entry pavilions!
    # -----------------------------------------------------------------------
    z_cw_bot = h_1f + 0.42  # 4.27m
    z_cw_top = 9.75         # Leaves generous 1.05m top butter-yellow calligraphy frieze band!
    cw_h = z_cw_top - z_cw_bot
    cw_zmid = (z_cw_bot + z_cw_top) * 0.5

    core_w = body_w - 1.25  # 8.15m
    core_l = body_l - 1.25  # 24.15m
    add_box("UpperInteriorCore", (core_w, core_l, cw_h), loc=(0, 0, cw_zmid), mat=recess_dark)
    add_box("Floor3SlabInner", (core_w + 0.45, core_l + 0.45, 0.24), loc=(0, 0, 7.0), mat=charcoal)

    glass_x = core_w * 0.5 + 0.22  # 4.295m
    glass_y = core_l * 0.5 + 0.22  # 12.295m

    # Wide uninterrupted central gridded glass curtain wall spanning Y = -8.4 .. +8.4 on East & West!
    center_glass_span = 16.8
    for sx in (-1, 1):
        b_glass.add_box((0.08, center_glass_span, cw_h - 0.08), (sx * glass_x, 0.0, cw_zmid))
        # Fine authentic square/rectangular charcoal mullion grid (11 vertical x 4 horizontal!)
        for k in range(11):
            my = -center_glass_span * 0.5 + (center_glass_span * k) / 10.0
            b_mull.add_box((0.18, 0.09, cw_h), (sx * (glass_x + 0.05), my, cw_zmid))
        for r in range(5):
            tz = z_cw_bot + (cw_h * r) / 4.0
            b_mull.add_box((0.18, center_glass_span + 0.1, 0.14 if r in (0, 2, 4) else 0.08), (sx * (glass_x + 0.05), 0.0, tz))

        # Flanking vertical butter-yellow stone fins & dark-grey decorative square lattice screens on left & right!
        for side_y in (-1, 1):
            for fy in (8.85, 10.55, 12.15):
                add_box(
                    f"PhotoFin_{sx}_{side_y}_{fy:.1f}",
                    (0.72, 0.48, cw_h + 0.12),
                    loc=(sx * (body_w * 0.5 - 0.28), side_y * fy, cw_zmid),
                    mat=butter,
                    bevel=0.03,
                )
            # Dark charcoal decorative square-grid lattice screen tucked between outer vertical fins!
            lat_y = side_y * 9.70
            for lk in range(4):
                ly = lat_y - 0.55 + (1.10 * lk) / 3.0
                b_mull.add_box((0.14, 0.07, cw_h), (sx * (body_w * 0.5 - 0.18), ly, cw_zmid))
            for lr in range(8):
                lz = z_cw_bot + (cw_h * lr) / 7.0
                b_mull.add_box((0.14, 1.18, 0.07), (sx * (body_w * 0.5 - 0.18), lat_y, lz))
            # Narrow outer slit window between 10.55 and 12.15
            b_glass.add_box((0.08, 1.15, cw_h - 0.10), (sx * glass_x, side_y * 11.35, cw_zmid))

    # End-facade (-Y / +Y) clean butter-yellow return walls (seamlessly abutting North & South 11F dorm towers!)
    for sy in (-1, 1):
        add_box(f"EndWallReturn_{sy}", (body_w, 0.65, cw_h + 0.2), loc=(0, sy * (body_l * 0.5 - 0.32), cw_zmid), mat=butter, bevel=0.04)

    # Tall Top Butter-Yellow Calligraphy Frieze Band ("創 寰 宇 學 府   育 天 下 英 才", Z = 9.75 .. 10.75!)
    add_box("UpperCalligraphyFrieze", (W, L, 1.02), loc=(0, 0, z_cw_top + 0.51), mat=butter, bevel=0.04)
    add_box("TopFriezeLip", (W + 0.16, L + 0.16, 0.18), loc=(0, 0, z_cw_top + 1.02), mat=butter_trim, bevel=0.03)

    # -----------------------------------------------------------------------
    # CRISP DARK SLATE FLAT ROOF PARAPET (0x445360) -> exact Z = 11.20m!
    # -----------------------------------------------------------------------
    z_par_bot = z_cw_top + 1.06  # 10.81m
    z_par_top = H  # 11.20m
    par_h = z_par_top - z_par_bot  # 0.39m
    par_t = 0.46
    # Perimeter dark-slate parapet walls (exact 10.0m x 26.0m outer envelope)
    add_box("RoofParapetW", (par_t, L, par_h), loc=(-W * 0.5 + par_t * 0.5, 0, z_par_bot + par_h * 0.5), mat=slate_roof, bevel=0.03)
    add_box("RoofParapetE", (par_t, L, par_h), loc=(W * 0.5 - par_t * 0.5, 0, z_par_bot + par_h * 0.5), mat=slate_roof, bevel=0.03)
    add_box("RoofParapetS", (W - par_t * 2, par_t, par_h), loc=(0, -L * 0.5 + par_t * 0.5, z_par_bot + par_h * 0.5), mat=slate_roof, bevel=0.03)
    add_box("RoofParapetN", (W - par_t * 2, par_t, par_h), loc=(0, L * 0.5 - par_t * 0.5, z_par_bot + par_h * 0.5), mat=slate_roof, bevel=0.03)
    # Recessed flat waterproof roof deck + subtle rooftop vent/access curb
    add_box("RoofMembraneDeck", (W - par_t * 1.8, L - par_t * 1.8, 0.20), loc=(0, 0, z_par_bot + 0.14), mat=roof_deck)
    add_box("RoofHatch", (2.2, 2.8, 0.34), loc=(0, 0, z_par_bot + 0.38), mat=slate_roof, bevel=0.03)

    b_mull.build("PodCharcoalMullions", charcoal)
    b_glass.build("PodCurtainWallGlass", glass)
    b_trim.build("PodStoneCapitals", butter_trim, bevel=0.02, bevel_segs=1)
    b_granite.build("PodGranitePlinths", granite, bevel=0.02, bevel_segs=1)
    b_lamp.build("PodColonnadeLamps", led_warm)

    export_landmark("mid_dorm_podium_wing")


# ---------------------------------------------------------------------------
# 3. 中区 11F 学生公寓高模 (Mid Campus 11F Dormitory Tower — 1#–6#)
#    Target: 54.0m wide (X) x 18.0m deep (Y) x 37.5m roofline (38.8m penthouse/solar),
#            grounded at Z=0 with -2.5m plinth skirt!
#    Vertical color & material split:
#      - 1F (0..3.8m): recessed open-look stone arcade + entrance vestibule canopy + butter-yellow piers
#      - 2F (3.8..7.2m): butter-yellow (0xecd28f) horizontal stone band with recessed windows
#      - 3F–10F (7.2..33.4m): terracotta-red brick (0xb55e44) with rhythmic deeply recessed
#        dark-charcoal window bays, projecting balcony slabs with thin dark railings, white AC
#        outdoor unit boxes beside balconies, and crisp light-cream horizontal floor trim bands
#      - 11F (33.4..36.8m): recessed continuous glass gallery band
#      - Roof (36.8..38.8m): cantilevered dark teal-slate overhanging flat roof (0x3e5260) +
#        sloped rooftop solar collector rows & elevator machine penthouse!
# ---------------------------------------------------------------------------
def build_mid_dorm_tower_hero():
    reset_scene()
    terra = make_mat("MidDormTerraBrick", hex_rgb(0xb55e44), roughness=0.76)
    butter = make_mat("MidDormButterStone", hex_rgb(0xecd28f), roughness=0.72)
    cream = make_mat("MidDormCreamTrim", hex_rgb(0xf2ebdc), roughness=0.68)
    granite = make_mat("MidDormGranite", hex_rgb(0xd2ccc0), roughness=0.78)
    roof_teal = make_mat("MidDormTealSlate", hex_rgb(0x3e5260), roughness=0.56)
    roof_deck = make_mat("MidDormRoofDeck", hex_rgb(0x88919a), roughness=0.82)
    charcoal = make_mat("MidDormCharcoal", hex_rgb(0x323b46), roughness=0.42, metallic=0.58)
    recess_dark = make_mat("MidDormRecessBack", hex_rgb(0x232d38), roughness=0.88)
    ac_white = make_mat("MidDormACWhite", hex_rgb(0xf2f4f6), roughness=0.52)
    solar_panel = make_mat("MidDormSolarCollector", hex_rgb(0x1f3654), roughness=0.22, metallic=0.45)
    solar_tank = make_mat("MidDormSolarTank", hex_rgb(0xe6ebf0), roughness=0.36, metallic=0.35)
    glass = make_mat("MidDormGlass", hex_rgb(0x4c81a2), roughness=0.14, metallic=0.20, alpha=0.68)

    W, D = 54.0, 18.0
    # Main tower structural envelope fits strictly inside 54.0m x 18.0m (roof cantilever hits exact 54.0 x 18.0!)
    body_w = 51.6
    body_d = 15.2  # South wall at -7.6, balconies reach -8.55; North wall at +7.6; roof overhang = ±9.0!

    b_recess = MeshBatch()
    b_glass = MeshBatch()
    b_charcoal = MeshBatch()
    b_cream = MeshBatch()
    b_butter = MeshBatch()
    b_terra = MeshBatch()
    b_ac_white = MeshBatch()
    b_solar = MeshBatch()
    b_tank = MeshBatch()
    b_granite = MeshBatch()

    # -2.5m deep foundation plinth skirt (grounded cleanly at Z=0!)
    add_box("PlinthSkirt", (body_w + 1.0, body_d + 1.4, 2.5), loc=(0, 0, -1.25), mat=granite)

    # -----------------------------------------------------------------------
    # 1F–10F (Z = 0.0 .. 33.4m): PURE TERRACOTTA-RED BRICK ALL THE WAY FROM GROUND TO ROOF!
    # Verified from real photo: Mid Dorm main towers are solid terracotta red brick top-to-bottom
    # with ZERO 1F arcade pillars and ZERO butter-yellow band (only the middle 3F skirt pavilion is yellow!).
    # -----------------------------------------------------------------------
    z3_bot, z10_top = 7.2, 33.4
    # Solid terracotta-red brick 1F-2F lower walls (Z = 0.0 .. 7.2m, NO pillars, NO yellow!)
    add_box("TowerTerraBase1F2F", (body_w, body_d, z3_bot), loc=(0, 0, z3_bot * 0.5), mat=terra, bevel=0.10)
    add_box("GraniteBaseDado", (body_w + 0.35, body_d + 0.35, 0.65), loc=(0, 0, 0.325), mat=granite)
    for fl_low in range(2):
        fz_low = fl_low * 3.6
        b_cream.add_box((body_w + 0.45, body_d + 0.45, 0.18), (0, 0, fz_low + 3.6))
        for bay_i in range(10):
            bx = -22.5 + bay_i * 5.0
            for sy in (-1, 1):
                add_recessed_window_strip(
                    b_recess, b_glass, b_charcoal, b_cream,
                    "Y", sy * (body_d * 0.5), sy, bx, fz_low + 1.95, 3.4, 1.85, mullion_count=3, sill_proj=0.16,
                )
        for sx in (-1, 1):
            for py in (-3.6, 3.6):
                add_recessed_window_strip(
                    b_recess, b_glass, b_charcoal, b_cream,
                    "X", sx * (body_w * 0.5), sx, py, fz_low + 1.95, 3.6, 1.85, mullion_count=3, sill_proj=0.16,
                )

    # 3F–10F (Z = 7.2 .. 33.4m, 8 floors x 3.275m): Terracotta-red brick main shaft + balconies & AC units!
    n_mid_floors = 8
    fl_h = (z10_top - z3_bot) / n_mid_floors  # 3.275m
    add_box("TowerTerraShaft", (body_w, body_d, z10_top - z3_bot), loc=(0, 0, (z3_bot + z10_top) * 0.5), mat=terra, bevel=0.12)

    # Bold vertical terracotta brick pilasters running continuously from 1F to 10F!
    for i in range(11):
        px = -25.0 + i * 5.0
        is_center = i in (4, 5, 6)
        pw = 0.65 if is_center else 0.52
        b_terra.add_box((pw, 0.55, z10_top), (px, -body_d * 0.5 - 0.14, z10_top * 0.5))
        b_terra.add_box((pw, 0.42, z10_top), (px, body_d * 0.5 + 0.10, z10_top * 0.5))

    for fl in range(n_mid_floors):
        fz = z3_bot + fl * fl_h
        # Crisp light-cream horizontal floor trim band wrapping the entire tower every floor!
        b_cream.add_box((body_w + 0.55, body_d + 0.55, 0.22), (0, 0, fz + fl_h))

        # 10 rhythmic bays across X
        for bay_i in range(10):
            bx = -22.5 + bay_i * 5.0
            is_central_lobby = bay_i in (4, 5)

            # SOUTH (-Y) FACADE: Projecting dorm balconies + thin dark railings + white AC condensers!
            if is_central_lobby:
                # Central vertical elevator/study hall recessed tall window bay
                add_recessed_window_strip(
                    b_recess, b_glass, b_charcoal, b_cream,
                    "Y", -body_d * 0.5, -1, bx, fz + 1.72, 3.6, 2.05, mullion_count=3, sill_proj=0.22,
                )
            else:
                # Deeply recessed dorm balcony sliding glass door + side window
                add_recessed_window_strip(
                    b_recess, b_glass, b_charcoal, None,
                    "Y", -body_d * 0.5, -1, bx - 0.35, fz + 1.48, 2.75, 2.38, mullion_count=3, has_transom=True,
                )
                # Projecting cream balcony slab (projects 0.95m outward to Y = -8.55!)
                bal_w = 3.15
                bal_d = 0.96
                bal_y = -body_d * 0.5 - bal_d * 0.5
                b_cream.add_box((bal_w, bal_d, 0.20), (bx - 0.25, bal_y, fz + 0.10))
                # Low solid cream balcony toe-curb + thin dark-charcoal metal railings (top rail + pickets!)
                b_cream.add_box((bal_w, 0.12, 0.26), (bx - 0.25, -body_d * 0.5 - bal_d + 0.06, fz + 0.32))
                rail_z_top = fz + 1.12
                rail_y = -body_d * 0.5 - bal_d + 0.06
                b_charcoal.add_box((bal_w, 0.06, 0.06), (bx - 0.25, rail_y, rail_z_top))
                b_charcoal.add_box((bal_w, 0.04, 0.04), (bx - 0.25, rail_y, fz + 0.72))
                # Side return handrails
                for side in (-1, 1):
                    rx = (bx - 0.25) + side * (bal_w * 0.5 - 0.03)
                    b_charcoal.add_box((0.06, bal_d, 0.06), (rx, bal_y, rail_z_top))
                    b_charcoal.add_box((0.05, 0.05, 0.94), (rx, rail_y, fz + 0.65))
                # Vertical slender railing pickets
                for p_i in range(1, 5):
                    px_r = (bx - 0.25) - bal_w * 0.5 + (bal_w * p_i) / 5.0
                    b_charcoal.add_box((0.038, 0.038, 0.72), (px_r, rail_y, fz + 0.74))
                # Crisp white AC outdoor unit box mounted neatly beside every balcony!
                add_ac_unit(b_ac_white, b_charcoal, "Y", -body_d * 0.5, -1, bx + 1.72, fz + 0.42)

            # NORTH (+Y) FACADE: Rhythmic deeply recessed dark-charcoal dorm/corridor window bays
            add_recessed_window_strip(
                b_recess, b_glass, b_charcoal, b_cream,
                "Y", body_d * 0.5, 1, bx, fz + 1.74, 3.35, 1.88, mullion_count=3, sill_proj=0.18,
            )
            if bay_i in (1, 3, 6, 8):
                add_ac_unit(b_ac_white, b_charcoal, "Y", body_d * 0.5, 1, bx + 2.15, fz + 0.65)

        # EAST (+X) & WEST (-X) GABLE ENDS: Vertical stairwell window ribbons + dorm side windows
        for sx in (-1, 1):
            add_recessed_window_strip(
                b_recess, b_glass, b_charcoal, b_cream,
                "X", sx * (body_w * 0.5), sx, 0.0, fz + 1.65, 2.8, 2.15, mullion_count=2, sill_proj=0.16,
            )
            for sy_w in (-4.4, 4.4):
                add_recessed_window_strip(
                    b_recess, b_glass, b_charcoal, b_cream,
                    "X", sx * (body_w * 0.5), sx, sy_w, fz + 1.75, 2.1, 1.75, mullion_count=2, sill_proj=0.16,
                )

    # -----------------------------------------------------------------------
    # 11F (Z = 33.4 .. 36.8m): Recessed continuous glass gallery band!
    # -----------------------------------------------------------------------
    z11_bot, z11_top = 33.4, 36.8
    h_11f = z11_top - z11_bot  # 3.4m
    # Recessed interior core (inset 0.75m from terracotta shaft face!)
    g11_w = body_w - 1.5
    g11_d = body_d - 1.5
    add_box("Floor11GalleryCore", (g11_w - 0.4, g11_d - 0.4, h_11f), loc=(0, 0, z11_bot + h_11f * 0.5), mat=recess_dark)
    # Continuous perimeter glazed gallery curtain wall + dense dark-charcoal mullions
    for sy in (-1, 1):
        b_glass.add_box((g11_w, 0.08, h_11f - 0.16), (0, sy * (g11_d * 0.5), z11_bot + h_11f * 0.5))
        b_charcoal.add_box((g11_w + 0.1, 0.18, 0.14), (0, sy * (g11_d * 0.5 + 0.04), z11_bot + 0.10))
        b_charcoal.add_box((g11_w + 0.1, 0.18, 0.14), (0, sy * (g11_d * 0.5 + 0.04), z11_bot + 1.25))
        b_charcoal.add_box((g11_w + 0.1, 0.18, 0.14), (0, sy * (g11_d * 0.5 + 0.04), z11_top - 0.10))
        for m_i in range(25):
            mx = -g11_w * 0.5 + (g11_w * m_i) / 24.0
            b_charcoal.add_box((0.09, 0.18, h_11f), (mx, sy * (g11_d * 0.5 + 0.04), z11_bot + h_11f * 0.5))
    for sx in (-1, 1):
        b_glass.add_box((0.08, g11_d, h_11f - 0.16), (sx * (g11_w * 0.5), 0, z11_bot + h_11f * 0.5))
        for m_i in range(7):
            my = -g11_d * 0.5 + (g11_d * m_i) / 6.0
            b_charcoal.add_box((0.18, 0.09, h_11f), (sx * (g11_w * 0.5 + 0.04), my, z11_bot + h_11f * 0.5))
    # Slender butter-yellow corner & structural columns visible outside the recessed 11F glass gallery
    for sx in (-1, 1):
        for sy in (-1, 1):
            b_butter.add_box((0.72, 0.72, h_11f), (sx * (body_w * 0.5 - 0.3), sy * (body_d * 0.5 - 0.3), z11_bot + h_11f * 0.5))
    for px in (-15.0, -5.0, 5.0, 15.0):
        for sy in (-1, 1):
            b_butter.add_box((0.52, 0.52, h_11f), (px, sy * (body_d * 0.5 - 0.3), z11_bot + h_11f * 0.5))

    # -----------------------------------------------------------------------
    # ROOF (Z = 36.8 .. 38.8m): Cantilevered dark teal-slate overhanging flat roof (0x3e5260)
    #   (exact 54.0m x 18.0m!) + sloped rooftop solar collector rows & elevator machine penthouse!
    # -----------------------------------------------------------------------
    # Bold cantilevered teal-slate overhanging flat roof fascia (hits EXACT 54.0m x 18.0m x 37.50m!)
    add_box("CantileverTealRoof", (W, D, 0.70), loc=(0, 0, z11_top + 0.35), mat=roof_teal, bevel=0.07)
    add_box("RoofSoffitLip", (W - 0.8, D - 0.8, 0.18), loc=(0, 0, z11_top + 0.06), mat=cream)
    add_box("RoofWaterproofDeck", (W - 1.6, D - 1.6, 0.14), loc=(0, 0, z11_top + 0.68), mat=roof_deck)

    # Central elevator machine penthouse & twin stairwell roof hoods (reaching exact Z = 38.80m!)
    add_box("ElevatorPenthouse", (9.6, 6.2, 1.18), loc=(0, 0.8, z11_top + 0.70 + 0.59), mat=cream, bevel=0.06)
    add_box("ElevatorPentCap", (10.2, 6.8, 0.22), loc=(0, 0.8, z11_top + 0.70 + 1.19), mat=roof_teal, bevel=0.04)
    for sx in (-21.0, 21.0):
        add_box(f"StairHood_{sx}", (4.4, 4.2, 1.00), loc=(sx, 1.6, z11_top + 0.70 + 0.50), mat=cream, bevel=0.05)
        add_box(f"StairHoodCap_{sx}", (4.8, 4.6, 0.20), loc=(sx, 1.6, z11_top + 0.70 + 1.00), mat=roof_teal, bevel=0.03)

    # Sloped South-facing (-Y) rooftop solar collector rows (evacuated-tube arrays + insulated header tanks!)
    z_deck = z11_top + 0.74
    tilt_rad = math.radians(28.0)
    # 2 long rows on West wing & 2 long rows on East wing + 1 front row in center
    solar_segments = [
        (-18.5, -6.8, -4.6), (-18.5, -6.8, -1.2), (-18.5, -6.8, 2.4),
        (6.8, 18.5, -4.6), (6.8, 18.5, -1.2), (6.8, 18.5, 2.4),
        (-4.6, 4.6, -5.0),
    ]
    for x_a, x_b, sy in solar_segments:
        seg_len = x_b - x_a
        n_panels = max(2, int(round(seg_len / 2.9)))
        step_x = seg_len / n_panels
        for pi in range(n_panels):
            px = x_a + (pi + 0.5) * step_x
            pw = step_x - 0.26
            # Tilted dark-navy solar collector panel facing South (-Y)
            b_solar.add_box((pw, 1.85, 0.08), (px, sy, z_deck + 0.56), (tilt_rad, 0.0, 0.0))
            # Insulated silver-white cylindrical header tank along high North edge of collector
            b_tank.add_cyl(0.22, 0.22, pw + 0.08, segs=10, loc=(px, sy + 0.84, z_deck + 1.08), rot=(0.0, math.pi / 2.0, 0.0))
            # Twin steel A-frame support struts
            for st_x in (-pw * 0.36, pw * 0.36):
                b_charcoal.add_box((0.06, 0.06, 0.92), (px + st_x, sy + 0.78, z_deck + 0.46))
                b_charcoal.add_box((0.06, 0.06, 0.24), (px + st_x, sy - 0.76, z_deck + 0.12))
                b_charcoal.add_box((0.05, 1.62, 0.05), (px + st_x, sy, z_deck + 0.05))

    # Build batched meshes
    b_recess.build("MidDormWindowRecesses", recess_dark)
    b_glass.build("MidDormWindowsGlass", glass)
    b_charcoal.build("MidDormMullionsAndRailings", charcoal)
    b_cream.build("MidDormBalconiesAndTrims", cream)
    b_butter.build("MidDormButterPiers", butter)
    b_terra.build("MidDormTerraPilasters", terra)
    b_ac_white.build("MidDormACUnits", ac_white)
    b_solar.build("MidDormSolarPanels", solar_panel)
    b_tank.build("MidDormSolarTanks", solar_tank, smooth=True)
    b_granite.build("MidDormGraniteDetails", granite)

    export_landmark("mid_dorm_tower_hero")


# ---------------------------------------------------------------------------
# 4. 东区 6F 红瓦坡顶宿舍 (East Campus 6F Red-Tile Hipped-Roof Dormitory — 320#–323#)
#    Target: 48.0m wide (X) x 14.5m deep (Y) x 23.5m tall (Z above 0) + -2.0m foundation skirt.
#    Warm cream-sand stucco (0xf1e3c8) + terracotta brick base trim, 6 floors of recessed
#    twin-pane balcony windows with dark railings & small AC condensers, central projecting
#    stairwell bay with tall vertical glass strip, overhanging white eave cornice, and crisp
#    terracotta-red clay tile hipped pitched roof (0xb64c38) with ridge caps & subtle dormers!
# ---------------------------------------------------------------------------
def build_east_dorm_pitched_hero():
    reset_scene()
    stucco = make_mat("EDormCreamStucco", hex_rgb(0xf1e3c8), roughness=0.76)
    brick_base = make_mat("EDormTerraBrick", hex_rgb(0xb5533d), roughness=0.78)
    eave_white = make_mat("EDormEaveWhite", hex_rgb(0xf7f3ea), roughness=0.66)
    tile_red = make_mat("EDormClayTileRed", hex_rgb(0xb64c38), roughness=0.58)
    ridge_dark = make_mat("EDormClayRidge", hex_rgb(0x8a3425), roughness=0.54)
    charcoal = make_mat("EDormCharcoal", hex_rgb(0x343d48), roughness=0.44, metallic=0.52)
    recess_dark = make_mat("EDormRecessBack", hex_rgb(0x232d38), roughness=0.88)
    granite = make_mat("EDormGranite", hex_rgb(0xd4cec2), roughness=0.78)
    ac_white = make_mat("EDormACWhite", hex_rgb(0xf2f4f6), roughness=0.52)
    glass = make_mat("EDormGlass", hex_rgb(0x4b7e9d), roughness=0.14, metallic=0.18, alpha=0.68)

    W_eave, D_eave, H_total = 48.0, 14.5, 23.5
    body_w = 46.0
    body_d = 12.2  # Main stucco wall Y = ±6.1m; balconies reach -6.9m; entry & white eave reach ±7.25m (14.5m exact!)
    n_floors = 6
    fl_h = 3.08
    wall_h = n_floors * fl_h  # 18.48m

    b_recess = MeshBatch()
    b_glass = MeshBatch()
    b_charcoal = MeshBatch()
    b_white = MeshBatch()
    b_stucco = MeshBatch()
    b_brick = MeshBatch()
    b_ac = MeshBatch()
    b_ridge = MeshBatch()
    b_granite = MeshBatch()

    # -2.0m buried foundation skirt + visible terracotta-brick 1F base dado trim (Z = 0.0 .. 1.05m)
    add_box("PlinthSkirt", (body_w + 0.6, body_d + 0.6, 2.0), loc=(0, 0, -1.0), mat=granite)
    add_box("MainStuccoBody", (body_w, body_d, wall_h), loc=(0, 0, wall_h * 0.5), mat=stucco, bevel=0.10)
    add_box("BrickBaseDado", (body_w + 0.34, body_d + 0.34, 1.05), loc=(0, 0, 0.525), mat=brick_base, bevel=0.04)
    add_box("BrickBaseCap", (body_w + 0.48, body_d + 0.48, 0.14), loc=(0, 0, 1.08), mat=eave_white)

    # Subtle terracotta brick horizontal accent trim bands at 1F/2F & 6F frieze + corner pilasters
    add_box("BrickBelt1F", (body_w + 0.28, body_d + 0.28, 0.22), loc=(0, 0, fl_h), mat=brick_base)
    add_box("BrickFriezeTop", (body_w + 0.32, body_d + 0.32, 0.34), loc=(0, 0, wall_h - 0.18), mat=brick_base)
    for sx in (-1, 1):
        for sy in (-1, 1):
            b_brick.add_box((0.55, 0.55, wall_h), (sx * (body_w * 0.5 - 0.12), sy * (body_d * 0.5 - 0.12), wall_h * 0.5))

    # Central Projecting Stairwell Bay (X = -3.1 .. +3.1m) with tall continuous vertical glass strip!
    stair_w = 6.2
    stair_proj = 0.42
    add_box("CentralStairBay", (stair_w, body_d + stair_proj * 2.0, wall_h + 0.25), loc=(0, 0, (wall_h + 0.25) * 0.5), mat=stucco, bevel=0.08)
    add_box("StairBayBrickBase", (stair_w + 0.24, body_d + stair_proj * 2.0 + 0.24, 1.05), loc=(0, 0, 0.525), mat=brick_base, bevel=0.03)

    # Tall vertical stairwell glass strip on BOTH South (-Y) & North (+Y) faces (Z = 3.45 .. 17.85m!)
    strip_z0, strip_z1 = 3.45, 17.85
    strip_h = strip_z1 - strip_z0
    strip_zm = (strip_z0 + strip_z1) * 0.5
    for sy in (-1, 1):
        fy = sy * (body_d * 0.5 + stair_proj)
        # White vertical stone frame surround flanking the stairwell glass strip
        for side_x in (-1.52, 1.52):
            b_white.add_box((0.36, 0.26, strip_h + 0.5), (side_x, fy + sy * 0.08, strip_zm))
        b_white.add_box((3.4, 0.32, 0.28), (0, fy + sy * 0.10, strip_z1 + 0.14))
        # Dark recess + continuous vertical glass strip + 2 vertical mullions + floor landing transoms
        b_recess.add_box((2.68, 0.10, strip_h), (0, fy - sy * 0.02, strip_zm))
        b_glass.add_box((2.58, 0.06, strip_h - 0.10), (0, fy + sy * 0.06, strip_zm))
        for mx in (-1.30, -0.44, 0.44, 1.30):
            b_charcoal.add_box((0.08, 0.18, strip_h), (mx, fy + sy * 0.09, strip_zm))
        for fl in range(1, n_floors + 1):
            tz = fl * fl_h + 0.35
            if tz <= strip_z1:
                b_charcoal.add_box((2.68, 0.22, 0.16), (0, fy + sy * 0.10, tz))

    # 1F Main Entrance Portal at base of central stairwell bay (-Y, neatly tucked within Y >= -7.25m!)
    fy_s = -(body_d * 0.5 + stair_proj)
    add_box("EntryCanopy", (4.6, 0.72, 0.28), loc=(0, fy_s - 0.36, 3.15), mat=eave_white, bevel=0.04)
    add_box("EntryDoorRecess", (2.6, 0.16, 2.55), loc=(0, fy_s + 0.02, 1.42), mat=recess_dark)
    add_box("EntryDoorGlass", (2.4, 0.08, 2.40), loc=(0, fy_s - 0.06, 1.42), mat=glass)
    b_charcoal.add_box((2.55, 0.18, 0.12), (0, fy_s - 0.08, 2.66))
    b_charcoal.add_box((0.10, 0.18, 2.50), (0, fy_s - 0.08, 1.42))
    for s in range(3):
        b_granite.add_box((3.8 + s * 0.32, 0.28, 0.14 * (3 - s)), (0, fy_s - 0.14 - s * 0.24, 0.07 * (3 - s)))

    # 10 Flanking Dormitory Bays (5 West: X=-20.4..-5.6, 5 East: X=+5.6..+20.4) across all 6 floors!
    bay_xs = (-20.4, -16.7, -13.0, -9.3, -5.6, 5.6, 9.3, 13.0, 16.7, 20.4)
    for fl in range(n_floors):
        fz = fl * fl_h
        for bx in bay_xs:
            # SOUTH (-Y): Recessed twin-pane balcony windows + projecting balcony slabs + dark railings + AC unit!
            if fl == 0:
                # 1F slightly raised dorm window with protective dark security grille bars
                add_recessed_window_strip(
                    b_recess, b_glass, b_charcoal, b_white,
                    "Y", -body_d * 0.5, -1, bx, fz + 1.92, 2.35, 1.58, mullion_count=2, sill_proj=0.18,
                )
            else:
                add_recessed_window_strip(
                    b_recess, b_glass, b_charcoal, None,
                    "Y", -body_d * 0.5, -1, bx - 0.24, fz + 1.52, 2.15, 2.15, mullion_count=2, has_transom=True,
                )
                # Projecting balcony slab + cream lower parapet + thin dark railing!
                bal_w = 2.55
                bal_d = 0.78
                bal_y = -body_d * 0.5 - bal_d * 0.5
                rail_y = -body_d * 0.5 - bal_d + 0.06
                b_white.add_box((bal_w, bal_d, 0.16), (bx - 0.22, bal_y, fz + 0.08))
                b_stucco.add_box((bal_w, 0.12, 0.42), (bx - 0.22, rail_y, fz + 0.36))
                b_charcoal.add_box((bal_w, 0.055, 0.055), (bx - 0.22, rail_y, fz + 1.04))
                for side in (-1, 1):
                    rx = (bx - 0.22) + side * (bal_w * 0.5 - 0.03)
                    b_charcoal.add_box((0.055, bal_d, 0.055), (rx, bal_y, fz + 1.04))
                    b_stucco.add_box((0.12, bal_d, 0.42), (rx, bal_y, fz + 0.36))
                for p_i in range(1, 5):
                    px_r = (bx - 0.22) - bal_w * 0.5 + (bal_w * p_i) / 5.0
                    b_charcoal.add_box((0.036, 0.036, 0.48), (px_r, rail_y, fz + 0.79))
                # Small white AC condenser box beside balcony!
                add_ac_unit(b_ac, b_charcoal, "Y", -body_d * 0.5, -1, bx + 1.38, fz + 0.48)

            # NORTH (+Y): Crisp recessed twin-pane corridor/room windows with white sills
            add_recessed_window_strip(
                b_recess, b_glass, b_charcoal, b_white,
                "Y", body_d * 0.5, 1, bx, fz + 1.72, 2.25, 1.65, mullion_count=2, sill_proj=0.16,
            )

        # EAST & WEST GABLE ENDS: Centered twin-pane hallway windows on all 6 floors
        for sx in (-1, 1):
            for wy in (-2.6, 2.6):
                add_recessed_window_strip(
                    b_recess, b_glass, b_charcoal, b_white,
                    "X", sx * (body_w * 0.5), sx, wy, fz + 1.72, 2.1, 1.65, mullion_count=2, sill_proj=0.16,
                )

    # -----------------------------------------------------------------------
    # OVERHANGING WHITE EAVE CORNICE (48.0m x 14.5m exact!)
    # -----------------------------------------------------------------------
    z_eave = wall_h  # 18.48m
    add_box("EaveSoffitStep", (W_eave - 0.6, D_eave - 0.6, 0.24), loc=(0, 0, z_eave + 0.10), mat=eave_white, bevel=0.03)
    add_box("EaveCornice", (W_eave, D_eave, 0.34), loc=(0, 0, z_eave + 0.34), mat=eave_white, bevel=0.04)

    # -----------------------------------------------------------------------
    # TERRACOTTA-RED CLAY TILE HIPPED PITCHED ROOF (0xb64c38) + RIDGE CAPS + DORMERS!
    # Base at Z = 18.80m, peak ridge at Z = 23.25m, ridge cap reaches EXACT Z = 23.50m!
    # -----------------------------------------------------------------------
    z_roof_base = z_eave + 0.32  # 18.80m
    roof_h = 4.45  # Ridge apex at 23.25m (+ 0.25m ridge cap = 23.50m!)
    hw = W_eave * 0.5  # 24.0m
    hd = D_eave * 0.5  # 7.25m
    ridge_hw = hw - hd * 0.92  # ~17.33m (classic ~45° hip geometry!)

    rmesh = bpy.data.meshes.new("ClayTileHippedRoof")
    rbm = bmesh.new()
    v0 = rbm.verts.new((-hw, -hd, z_roof_base))
    v1 = rbm.verts.new((hw, -hd, z_roof_base))
    v2 = rbm.verts.new((hw, hd, z_roof_base))
    v3 = rbm.verts.new((-hw, hd, z_roof_base))
    r0 = rbm.verts.new((-ridge_hw, 0.0, z_roof_base + roof_h))
    r1 = rbm.verts.new((ridge_hw, 0.0, z_roof_base + roof_h))
    rbm.faces.new((v0, v1, r1, r0))
    rbm.faces.new((v1, v2, r1))
    rbm.faces.new((v2, v3, r0, r1))
    rbm.faces.new((v3, v0, r0))
    rbm.faces.new((v3, v2, v1, v0))
    bmesh.ops.recalc_face_normals(rbm, faces=rbm.faces)
    rbm.to_mesh(rmesh)
    rbm.free()
    robj = bpy.data.objects.new("ClayTileHippedRoof", rmesh)
    bpy.context.collection.objects.link(robj)
    robj.data.materials.append(tile_red)

    # Raised 3D clay-tile roof ribs running down South & North slopes (gives real clay tile silhouette!)
    b_tiles = MeshBatch()
    slope_len_sn = math.hypot(hd, roof_h)
    slope_ang_sn = math.atan2(roof_h, hd)
    for i in range(37):
        tx = -hw + 1.0 + i * ((W_eave - 2.0) / 36.0)
        # Determine upper Y & Z on the hipped roof at this X
        if abs(tx) <= ridge_hw:
            y_top, z_top = 0.0, z_roof_base + roof_h
        else:
            frac = max(0.0, (hw - abs(tx)) / (hw - ridge_hw))
            y_top = hd * (1.0 - frac)
            z_top = z_roof_base + roof_h * frac
        run_y = hd - y_top
        if run_y < 0.8:
            continue
        rib_l = math.hypot(run_y, z_top - z_roof_base)
        for sy in (-1, 1):
            y_mid = sy * (y_top + run_y * 0.5)
            z_mid = (z_roof_base + z_top) * 0.5 + 0.05
            b_tiles.add_box((0.12, rib_l, 0.11), (tx, y_mid, z_mid), (-sy * slope_ang_sn, 0.0, 0.0))

    # Horizontal main ridge cap (reaches exact Z = 23.50m!) + 4 diagonal hip ridge caps
    b_ridge.add_box((ridge_hw * 2.0 + 0.4, 0.42, 0.34), (0, 0, z_roof_base + roof_h + 0.08))
    # Decorative subtle ridge finials at both ridge ends
    for sx in (-ridge_hw, ridge_hw):
        b_ridge.add_box((0.46, 0.46, 0.44), (sx, 0, z_roof_base + roof_h + 0.03))
    # 4 diagonal hip caps connecting ridge ends to the 4 eave corners
    hip_corners = [
        ((-ridge_hw, 0.0), (-hw, -hd)),
        ((-ridge_hw, 0.0), (-hw, hd)),
        ((ridge_hw, 0.0), (hw, -hd)),
        ((ridge_hw, 0.0), (hw, hd)),
    ]
    for (ax, ay), (bx, by) in hip_corners:
        p0 = Vector((ax, ay, z_roof_base + roof_h + 0.05))
        p1 = Vector((bx, by, z_roof_base + 0.05))
        dv = p1 - p0
        hip_l = dv.length
        yaw = math.atan2(dv.y, dv.x)
        horiz = math.hypot(dv.x, dv.y)
        pitch = -math.atan2(dv.z, horiz)
        mid = (p0 + p1) * 0.5
        b_ridge.add_box((hip_l, 0.34, 0.28), mid, (0.0, pitch, yaw))

    # Subtle pitched-roof dormers: 1 central stairwell pediment dormer + 2 flanking attic vent dormers on South & North!
    dormer_specs = [
        (0.0, 4.4, 2.25, 2.35),    # Central stairwell gable crown dormer
        (-13.0, 2.5, 1.55, 1.65),  # West attic roof dormer
        (13.0, 2.5, 1.55, 1.65),   # East attic roof dormer
    ]
    for dx, dw, dh, d_depth in dormer_specs:
        for sy in (-1, 1):
            y_face = sy * (hd - 1.65 if dx == 0.0 else hd - 2.35)
            z_d_bot = z_roof_base + (0.65 if dx == 0.0 else 1.25)
            # Stucco dormer body
            b_stucco.add_box((dw, d_depth, dh), (dx, y_face - sy * d_depth * 0.5, z_d_bot + dh * 0.5))
            # Recessed dormer window
            b_recess.add_box((dw * 0.56, 0.10, dh * 0.52), (dx, y_face - sy * 0.02, z_d_bot + dh * 0.46))
            b_glass.add_box((dw * 0.52, 0.06, dh * 0.48), (dx, y_face + sy * 0.05, z_d_bot + dh * 0.46))
            b_charcoal.add_box((dw * 0.58, 0.14, 0.09), (dx, y_face + sy * 0.07, z_d_bot + dh * 0.70))
            b_charcoal.add_box((0.08, 0.14, dh * 0.52), (dx, y_face + sy * 0.07, z_d_bot + dh * 0.46))
            # Mini pitched red-tile gable roof over dormer
            d_pitch = math.radians(28.0)
            r_half = (dw * 0.5 + 0.35) / math.cos(d_pitch)
            for r_side in (-1, 1):
                b_ridge.add_box(
                    (r_half, d_depth + 0.55, 0.16),
                    (dx + r_side * (dw * 0.27), y_face - sy * (d_depth * 0.46), z_d_bot + dh + 0.28),
                    (0.0, r_side * d_pitch, 0.0),
                )

    b_recess.build("EDormWindowRecesses", recess_dark)
    b_glass.build("EDormWindowsGlass", glass)
    b_charcoal.build("EDormFramesAndRailings", charcoal)
    b_white.build("EDormWhiteTrimsAndBalconies", eave_white)
    b_stucco.build("EDormStuccoDetails", stucco)
    b_brick.build("EDormBrickCorners", brick_base)
    b_ac.build("EDormACUnits", ac_white)
    b_tiles.build("EDormRoofTileRibs", tile_red)
    b_ridge.build("EDormRoofRidgesAndDormerCaps", ridge_dark)
    b_granite.build("EDormEntrySteps", granite)

    export_landmark("east_dorm_pitched_hero")


# ---------------------------------------------------------------------------
# 5. 西区三教 3A–3B 连廊与 1F 架空穿堂门户 (West Teaching 3A ↔ 3B Skybridge & Breezeway Portal)
#    Target: 22.0m span (X) x 14.0m deep (Y) x 16.5m main roof / 20.5m triangular gable peak!
#    Clear walkable open 1F breezeway (Z = 0..4.2m) with wide pale granite entry steps at base,
#    twin sturdy square off-white concrete columns supporting the elevated 2F-5F enclosed
#    skybridge (Z = 4.2..16.5m), textured warm brown-pebble (0x8e725c) upper facade with
#    rhythmic dark-framed classroom windows + white wall-mounted AC outdoor units, and the
#    unmistakable iconic triangular open-frame concrete rooftop gable landmark (Z = 16.5..20.5m)!
# ---------------------------------------------------------------------------
def build_teach3_skybridge_hero():
    reset_scene()
    pebble = make_mat("T3BrownPebble", hex_rgb(0x8e725c), roughness=0.84)
    pebble_groove = make_mat("T3PebbleGroove", hex_rgb(0x745c49), roughness=0.86)
    concrete_white = make_mat("T3OffWhiteConcrete", hex_rgb(0xefece4), roughness=0.70)
    crown_concrete = make_mat("T3GableConcrete", hex_rgb(0xe8e5dc), roughness=0.68)
    granite = make_mat("T3GraniteSteps", hex_rgb(0xdad4c8), roughness=0.78)
    roof_slate = make_mat("T3RoofSlate", hex_rgb(0x6c747e), roughness=0.78)
    charcoal = make_mat("T3FrameCharcoal", hex_rgb(0x2f3742), roughness=0.42, metallic=0.55)
    recess_dark = make_mat("T3RecessBack", hex_rgb(0x212a34), roughness=0.88)
    ac_white = make_mat("T3ACWhite", hex_rgb(0xf3f5f7), roughness=0.52)
    glass = make_mat("T3ClassroomGlass", hex_rgb(0x4b7d9c), roughness=0.14, metallic=0.18, alpha=0.68)
    led_warm = make_mat("T3BreezewayLED", hex_rgb(0xfff6e0), roughness=0.35, emission=hex_rgb(0xffefc8), emission_strength=0.55)

    span_x = 22.0   # X = -11.0 .. +11.0
    depth_y = 14.0  # Total Y = -7.0 .. +7.0 (including front granite steps & cantilevered 5F balcony!)
    bridge_d = 11.2  # Enclosed bridge body Y = -5.4 .. +5.8 (leaves Y = -7.0..-5.4 for steps & balcony!)
    bridge_cy = 0.2
    y_front = bridge_cy - bridge_d * 0.5  # -5.4
    y_back = bridge_cy + bridge_d * 0.5   # +5.8

    b_recess = MeshBatch()
    b_glass = MeshBatch()
    b_charcoal = MeshBatch()
    b_white = MeshBatch()
    b_granite = MeshBatch()
    b_ac = MeshBatch()
    b_groove = MeshBatch()
    b_led = MeshBatch()

    # -----------------------------------------------------------------------
    # 1F CLEAR WALKABLE OPEN BREEZEWAY (Z = 0.0 .. 4.2m)
    # -----------------------------------------------------------------------
    # Wide pale granite entry steps at base (3 broad full-span steps on South -Y + subtle back threshold!)
    # Buried -1.2m apron strictly beneath Z=0 so walkway never floats on terrain yet stays 100% open!
    add_box("BreezewayFoundationApron", (span_x, depth_y, 1.2), loc=(0, 0, -0.60), mat=granite)
    # Flush raised breezeway granite terrace pavement (Z = 0.0 .. 0.36m, Y = -5.65 .. +6.25m)
    add_box("BreezewayTerrace", (span_x, 11.9, 0.36), loc=(0, 0.30, 0.18), mat=granite, bevel=0.02)
    # 3 wide pale granite approach steps on South (-Y) front (Y = -7.0 .. -5.65)
    for s in range(3):
        step_y = -6.78 + s * 0.45
        step_h = 0.12 * (s + 1)
        b_granite.add_box((span_x, 0.48, step_h), (0, step_y, step_h * 0.5))
    # 2 broad granite exit steps on North (+Y) side (Y = +6.25 .. +7.00)
    for s in range(2):
        step_y = 6.42 + s * 0.38
        step_h = 0.12 * (2 - s)
        b_granite.add_box((span_x, 0.42, step_h), (0, step_y, step_h * 0.5))

    # TWIN STURDY SQUARE OFF-WHITE CONCRETE COLUMNS supporting the elevated skybridge!
    # Iconic front pair (Y = -4.55) + structural rear pair (Y = +4.95) -> 100% open walkable central & side spans!
    col_xs = (-4.4, 4.4)
    col_ys = (y_front + 0.85, y_back - 0.85)  # -4.55 and +4.95
    for cx in col_xs:
        for cy in col_ys:
            # Square chamfered granite plinth collar (Z = 0.36 .. 0.82)
            b_granite.add_box((1.12, 1.12, 0.46), (cx, cy, 0.59))
            # Sturdy square off-white concrete column shaft (0.94m x 0.94m, Z = 0.82 .. 4.02)
            add_box(f"BreezewayCol_{cx:.1f}_{cy:.1f}", (0.94, 0.94, 3.22), loc=(cx, cy, 0.82 + 1.61), mat=concrete_white, bevel=0.08)
            # Molded column capital head transferring load into the 2F transfer girder (Z = 3.98 .. 4.24)
            b_white.add_box((1.22, 1.22, 0.26), (cx, cy, 4.11))

    # Breezeway structural soffit transfer beams + coffered ceiling + warm recessed LED strips (Z = 4.20m)
    add_box("BridgeTransferSlab", (span_x, bridge_d + 0.3, 0.44), loc=(0, bridge_cy, 4.22), mat=concrete_white, bevel=0.05)
    for cx in col_xs:
        b_white.add_box((0.72, bridge_d - 0.4, 0.30), (cx, bridge_cy, 3.92))
    for lx in (-7.6, 0.0, 7.6):
        b_led.add_box((0.45, 7.6, 0.06), (lx, bridge_cy, 3.98))

    # -----------------------------------------------------------------------
    # ELEVATED 2F ENCLOSED SKYBRIDGE GALLERY (Z = 4.44 .. 7.55m)
    # Crisp white concrete waist-high parapet + continuous recessed dark-framed gallery windows!
    # -----------------------------------------------------------------------
    z2_bot, z2_top = 4.44, 7.55
    # Crisp off-white concrete 2F bridge apron & waist-high parapet band (iconic white horizontal bar!)
    add_box("Bridge2FWhiteParapet", (span_x, bridge_d + 0.16, 1.24), loc=(0, bridge_cy, z2_bot + 0.62), mat=concrete_white, bevel=0.04)
    # Recessed 2F upper bridge enclosed gallery body
    add_box("Bridge2FUpperCore", (span_x, bridge_d - 0.36, z2_top - (z2_bot + 1.24)), loc=(0, bridge_cy, (z2_bot + 1.24 + z2_top) * 0.5), mat=concrete_white)
    # Continuous dark-framed gallery window band on South (-Y) & North (+Y) + handrail cap
    for sy in (-1, 1):
        fy_2f = bridge_cy + sy * (bridge_d * 0.5 - 0.18)
        b_charcoal.add_box((span_x - 0.2, 0.12, 0.08), (0, bridge_cy + sy * (bridge_d * 0.5 + 0.06), z2_bot + 1.28))
        for bay_i in range(6):
            bx = -9.0 + bay_i * 3.6
            add_recessed_window_strip(
                b_recess, b_glass, b_charcoal, None,
                "Y", fy_2f, sy, bx, z2_bot + 2.15, 3.15, 1.55, mullion_count=3, has_transom=False,
            )

    # -----------------------------------------------------------------------
    # UPPER 3F–5F TEXTURED WARM BROWN-PEBBLE SKYBRIDGE BODY (Z = 7.55 .. 16.50m)
    # 3 crisp upper stories x 2.983m with dark-framed classroom windows + white AC units!
    # -----------------------------------------------------------------------
    z_up_bot, z_up_top = 7.55, 16.50
    up_h = z_up_top - z_up_bot  # 8.95m (3 floors x 2.983m)
    up_fl_h = up_h / 3.0

    add_box("BridgeUpperPebbleBody", (span_x, bridge_d, up_h), loc=(0, bridge_cy, (z_up_bot + z_up_top) * 0.5), mat=pebble, bevel=0.09)
    # Crisp horizontal off-white transition band at 2F/3F & roof fascia cap at Z = 16.50m (exact 22.0m span!)
    add_box("BridgeBand2F3F", (span_x, bridge_d + 0.30, 0.24), loc=(0, bridge_cy, z_up_bot), mat=concrete_white, bevel=0.03)
    add_box("BridgeRoofFascia", (span_x, bridge_d + 0.40, 0.38), loc=(0, bridge_cy, z_up_top - 0.08), mat=concrete_white, bevel=0.04)
    # Recessed dark-slate waterproof roof deck inside parapet
    add_box("BridgeRoofDeck", (span_x - 0.5, bridge_d - 0.5, 0.18), loc=(0, bridge_cy, z_up_top + 0.02), mat=roof_slate)

    # Subtle architectural pebble-panel horizontal reveal grooves + 6 rhythmic classroom bays per floor
    for fl in range(3):
        fz = z_up_bot + fl * up_fl_h
        if fl > 0:
            b_groove.add_box((span_x - 0.02, bridge_d + 0.08, 0.12), (0, bridge_cy, fz))
        for bay_i in range(6):
            bx = -9.0 + bay_i * 3.6
            # Skip center 2 bays on 5F front (-Y) behind cantilevered balcony? NO — put balcony doors there!
            for sy in (-1, 1):
                fy = y_front if sy == -1 else y_back
                is_5f_center_front = (fl == 2 and sy == -1 and bay_i in (2, 3))
                if is_5f_center_front:
                    # 5F glazed balcony access door + transom right under the triangular concrete gable!
                    add_recessed_window_strip(
                        b_recess, b_glass, b_charcoal, None,
                        "Y", fy, sy, bx, fz + 1.48, 2.75, 2.25, mullion_count=3, has_transom=True,
                    )
                else:
                    add_recessed_window_strip(
                        b_recess, b_glass, b_charcoal, b_white,
                        "Y", fy, sy, bx, fz + 1.62, 2.82, 1.68, mullion_count=3, has_transom=True, sill_proj=0.16,
                    )
            # Authentic USTC white wall-mounted AC outdoor units neatly aligned between classroom bays!
            if bay_i in (0, 1, 3, 4):
                ac_x = bx + 1.80
                if not (fl == 2 and abs(ac_x) < 3.8):
                    add_ac_unit(b_ac, b_charcoal, "Y", y_front, -1, ac_x, fz + 0.62)
                add_ac_unit(b_ac, b_charcoal, "Y", y_back, 1, ac_x, fz + 0.62)

    # Cantilevered 5F light-concrete center balcony directly underneath the triangular rooftop gable!
    # Projects cleanly to Y = -7.0m (matching exact 14.0m depth envelope!)
    z_5f = z_up_bot + 2.0 * up_fl_h  # 13.52m
    add_box("Balcony5FSlab", (7.8, 1.60, 0.34), loc=(0, y_front - 0.80, z_5f + 0.12), mat=crown_concrete, bevel=0.04)
    add_box("Balcony5FParapet", (7.6, 0.28, 1.05), loc=(0, y_front - 1.46, z_5f + 0.78), mat=crown_concrete, bevel=0.03)
    for sx in (-3.66, 3.66):
        add_box(f"Balcony5FSide_{sx:.1f}", (0.28, 1.56, 1.05), loc=(sx, y_front - 0.78, z_5f + 0.78), mat=crown_concrete, bevel=0.03)
    b_charcoal.add_box((7.5, 0.06, 0.06), (0, y_front - 1.46, z_5f + 1.38))

    # -----------------------------------------------------------------------
    # ICONIC TRIANGULAR OPEN-FRAME CONCRETE ROOFTOP GABLE LANDMARK (Z = 16.50 .. 20.50m!)
    # Centered directly above the twin white columns & 5F balcony!
    # -----------------------------------------------------------------------
    z_g_base = 16.50
    g_peak_z = 20.00  # Rafter apex + sculptural apex fin cap hits EXACT 20.50m!
    g_half_span = 4.35
    g_y = y_front - 0.35  # Slightly cantilevered over front facade (-5.75m)
    g_depth = 1.48        # Bold monumental 3D concrete thickness!

    g_rise = g_peak_z - z_g_base  # 3.50m
    rafter_len = math.hypot(g_half_span, g_rise) + 0.32
    rafter_ang = math.atan2(g_rise, g_half_span)

    # Twin sloped monumental concrete A-frame rafters (TRUE open-frame interior!)
    for side in (-1, 1):
        add_box(
            f"GableRafter_{side}",
            (rafter_len, g_depth, 0.70),
            loc=(side * g_half_span * 0.5, g_y, z_g_base + g_rise * 0.5 + 0.06),
            rot=(0.0, side * rafter_ang, 0.0),
            mat=crown_concrete,
            bevel=0.06,
        )
    # Horizontal concrete base tie-beam + sturdy side anchor pedestals seated on roof deck
    add_box("GableBaseTieBeam", (g_half_span * 2.15, g_depth * 0.92, 0.48), loc=(0, g_y, z_g_base + 0.24), mat=crown_concrete, bevel=0.05)
    for side in (-1, 1):
        add_box(f"GableFootPier_{side}", (0.85, 2.2, 0.70), loc=(side * g_half_span, g_y + 0.65, z_g_base + 0.35), mat=crown_concrete, bevel=0.04)
    # Central vertical open-frame concrete spine pier + mid horizontal cross-strut + sculptural apex fin cap!
    add_box("GableCenterSpine", (0.44, g_depth * 0.84, g_rise + 0.20), loc=(0, g_y, z_g_base + g_rise * 0.5 + 0.06), mat=crown_concrete, bevel=0.04)
    add_box("GableMidCrossBar", (g_half_span * 1.15, g_depth * 0.68, 0.32), loc=(0, g_y, z_g_base + g_rise * 0.46), mat=crown_concrete, bevel=0.03)
    add_box("GableApexFin", (0.82, g_depth + 0.16, 0.80), loc=(0, g_y, 20.10), mat=crown_concrete, bevel=0.05)
    # Rear structural ridge brace tying the iconic concrete gable cleanly back onto the 5F roof deck!
    add_box("GableRearBrace", (0.58, 3.8, 0.56), loc=(0, g_y + 1.85, z_g_base + g_rise * 0.44), rot=(-0.62, 0.0, 0.0), mat=crown_concrete, bevel=0.04)

    # Flush batched detail meshes
    b_recess.build("T3WindowRecesses", recess_dark)
    b_glass.build("T3WindowsGlass", glass)
    b_charcoal.build("T3WindowFrames", charcoal)
    b_white.build("T3ConcreteTrims", concrete_white)
    b_granite.build("T3GraniteStepsAndPlinths", granite)
    b_ac.build("T3ACUnits", ac_white)
    b_groove.build("T3FacadeGrooves", pebble_groove)
    b_led.build("T3BreezewayLEDs", led_warm)

    export_landmark("teach3_skybridge_hero")


if __name__ == "__main__":
    print("=== Building 5 Real-Photo & Satellite-Accurate USTC Hero Landmarks (Blender 5.3) ===")
    build_west_library_hero()
    build_mid_dorm_podium_wing()
    build_mid_dorm_tower_hero()
    build_east_dorm_pitched_hero()
    build_teach3_skybridge_hero()
    print("=== Finished exporting all 5 hero landmarks (.blend + .glb) ===")
