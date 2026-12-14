r"""
USTC 3D Campus Game — Blender 5.3 Hero Character Asset:
Iconic Chubby Golden-Yellow Worshipping Emoji Orb (膜 / 太阳膜).

Faithfully modeled from the 16-frame worshipping yellow emoji sprite sheet:
  - Plump glossy golden-yellow spherical body (warm yellow + subtle orange lower shadow accent)
  - Iconic smug/ecstatic half-lidded almond eyes (dark brown lids + white sclera + pupils)
  - Soft rosy coral-peach blushing cheeks
  - Wide open ecstatic cheering mouth (deep crimson interior + cute pink tongue)
  - Two independent articulated chubby yellow mitten hands (`HandLeft`, `HandRight`)
    with thumb nubs & warm palm shading, pivoted right at the cheek/shoulder joints
    so Three.js can animate all 16 frames (ecstatic upward cheering wave -> full squashed kowtow bow)!

Run headlessly:
    D:\Software\Blender\blender.exe --background --python assets_blender/build_membrane_orb.py

Exports:
  - Editable .blend -> assets_blender/blend/entities/membrane_orb.blend
  - Game-ready .glb -> public/models/entities/membrane_orb.glb

Coordinate convention (Blender Z-up -> glTF/Three.js Y-up with export_yup=True):
  - Blender +X -> Three.js +X (Right)
  - Blender +Z -> Three.js +Y (Up; Z=0 is bottom contact point)
  - Blender -Y -> Three.js +Z (Front face looking toward viewer / movement direction!)
"""
import bpy
import bmesh
import math
import os
from mathutils import Euler, Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_GLB = os.path.join(ROOT, "public", "models", "entities")
OUT_BLEND = os.path.join(ROOT, "assets_blender", "blend", "entities")
os.makedirs(OUT_GLB, exist_ok=True)
os.makedirs(OUT_BLEND, exist_ok=True)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def hex_rgb(h):
    return (((h >> 16) & 255) / 255.0, ((h >> 8) & 255) / 255.0, (h & 255) / 255.0)


def make_mat(name, rgba, roughness=0.45, metallic=0.0, emission=None, emission_strength=0.0, use_vcol=False):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (rgba[0], rgba[1], rgba[2], 1.0)
        if use_vcol:
            vcol_node = nt.nodes.new(type="ShaderNodeVertexColor")
            vcol_node.layer_name = "Color"
            nt.links.new(vcol_node.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission is not None and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (emission[0], emission[1], emission[2], 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def set_smooth(obj, smooth=True):
    if obj.type == "MESH" and obj.data and len(obj.data.polygons) > 0:
        obj.data.polygons.foreach_set("use_smooth", [smooth] * len(obj.data.polygons))
        obj.data.update()


def make_uv_sphere(name, radius, segs=32, rings=20, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), mat=None):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=radius)
    bmesh.ops.scale(bm, vec=scale, verts=bm.verts)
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


def paint_vertical_gradient(obj, top_rgb, mid_rgb, bot_rgb, z_min, z_max):
    """Paints a smooth golden-lemon -> warm honey-amber anime emoji shading gradient via vertex colors."""
    mesh = obj.data
    if not mesh.color_attributes:
        mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
    col_attr = mesh.color_attributes[0]
    span = max(1e-5, z_max - z_min)
    for poly in mesh.polygons:
        for loop_idx in poly.loop_indices:
            v = mesh.vertices[mesh.loops[loop_idx].vertex_index]
            t = max(0.0, min(1.0, (v.co.z - z_min) / span))
            if t >= 0.48:
                u = (t - 0.48) / 0.52
                r = mid_rgb[0] + (top_rgb[0] - mid_rgb[0]) * u
                g = mid_rgb[1] + (top_rgb[1] - mid_rgb[1]) * u
                b = mid_rgb[2] + (top_rgb[2] - mid_rgb[2]) * u
            else:
                u = t / 0.48
                r = bot_rgb[0] + (mid_rgb[0] - bot_rgb[0]) * u
                g = bot_rgb[1] + (mid_rgb[1] - bot_rgb[1]) * u
                b = bot_rgb[2] + (mid_rgb[2] - bot_rgb[2]) * u
            col_attr.data[loop_idx].color = (r, g, b, 1.0)
    mesh.update()


def build_curved_patch(name, u_pts, v_pts, r_x, r_y, r_z, center_z, r_offset, mat):
    """Projects a watertight closed 3D face feature relief smoothly onto the front (-Y) surface of the orb!"""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()

    def surf_pt(ang_x, ang_z, roff):
        # ang_x in [-pi/2, pi/2] (horizontal around -Y), ang_z in [-pi/2, pi/2] (elevation from equator)
        cz = math.cos(ang_z)
        sz = math.sin(ang_z)
        cx = math.cos(ang_x)
        sx = math.sin(ang_x)
        nx = sx * cz
        ny = -cx * cz
        nz = sz
        return Vector((
            nx * (r_x + roff),
            ny * (r_y + roff),
            center_z + nz * (r_z + roff),
        ))

    n = len(u_pts)
    # Closed manifold: front cap + rim + back cap -> 100% outward normals guaranteed!
    cu = sum(u_pts) / n
    cv = sum(v_pts) / n
    c_front = bm.verts.new(surf_pt(cu, cv, r_offset))
    c_back = bm.verts.new(surf_pt(cu, cv, r_offset - 0.028))
    front_ring = [bm.verts.new(surf_pt(u_pts[i], v_pts[i], r_offset)) for i in range(n)]
    back_ring = [bm.verts.new(surf_pt(u_pts[i], v_pts[i], r_offset - 0.028)) for i in range(n)]

    for i in range(n):
        ni = (i + 1) % n
        bm.faces.new((c_front, front_ring[i], front_ring[ni]))
        bm.faces.new((front_ring[i], back_ring[i], back_ring[ni], front_ring[ni]))
        bm.faces.new((c_back, back_ring[ni], back_ring[i]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    set_smooth(obj, True)
    return obj


def build_mitten_hand(name, side_sign, mat_hand, mat_crease):
    """Builds an adorable plump cartoon golden-yellow mitten hand with rounded thumb nub,
    local origin at the shoulder/cheek attachment joint so Three.js can wave & kowtow smoothly!
    Local +X = outward (multiplied by side_sign), local -Y = forward (Three.js +Z), local +Z = up.
    """
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()

    # 1. Main plump chubby arm + rounded mitten palm extending forward (-Y) & slightly outward (side_sign * +X)
    segs = 20
    rings = 14
    ret = bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0)
    verts_palm = ret["verts"]
    for v in verts_palm:
        # Elongate into a cute tapered paddle mitten (length ~0.52m along -Y, width ~0.20m, height ~0.22m)
        x = v.co.x * 0.145
        y = (v.co.y - 0.85) * 0.285  # Runs from Y = +0.04 (tucked into orb) to Y = -0.53 (fingertip!)
        z = v.co.z * 0.185
        # Slightly flatten palm paddle near fingertip & widen nicely like the emoji mitten
        tip_t = max(0.0, min(1.0, (-y) / 0.52))
        x *= (0.86 + 0.24 * math.sin(tip_t * math.pi * 0.85))
        z *= (0.78 + 0.36 * tip_t)
        v.co = Vector((x + side_sign * 0.04 * tip_t, y, z))

    # 2. Cute rounded thumb nub protruding upward/inward on the upper edge of the mitten!
    ret_t = bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=10, radius=1.0)
    verts_thumb = ret_t["verts"]
    m_thumb = (
        Matrix.Translation((-side_sign * 0.03, -0.34, 0.155))
        @ Euler((0.42, -side_sign * 0.38, side_sign * 0.22), "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((0.068, 0.115, 0.082, 1.0))
    )
    bmesh.ops.transform(bm, matrix=m_thumb, verts=verts_thumb)

    # 3. Subtle warm rounded finger lobe bump at outer mitten tip for expressive silhouette
    ret_f = bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=10, radius=1.0)
    verts_f = ret_f["verts"]
    m_f = (
        Matrix.Translation((side_sign * 0.04, -0.45, -0.02))
        @ Matrix.Diagonal((0.095, 0.125, 0.125, 1.0))
    )
    bmesh.ops.transform(bm, matrix=m_f, verts=verts_f)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    # Pivot right at the cheek/side joint of the golden orb!
    obj.location = (side_sign * 0.56, -0.26, 0.64)
    obj.data.materials.append(mat_hand)
    set_smooth(obj, True)
    return obj


def build_membrane_orb():
    reset_scene()

    # Neutral bright-to-warm-shadow vertex gradient on body & hands lets Three.js tint
    # EVERY academy department color cleanly (pink, sky-blue, mint, purple, orange, gold)
    # without muddy yellow multiplication, while keeping the iconic 3D emoji shading!
    mat_body = make_mat("MembraneGoldYellow", (1.0, 1.0, 1.0), roughness=0.38, use_vcol=True)
    mat_hand = make_mat("MembraneHandGold", (1.0, 1.0, 1.0), roughness=0.40, use_vcol=True)
    mat_lid = make_mat("MembraneEyeDark", hex_rgb(0x3a1c0d), roughness=0.55)
    mat_sclera = make_mat("MembraneEyeWhite", hex_rgb(0xffffff), roughness=0.25, emission=hex_rgb(0xffffff), emission_strength=0.12)
    mat_blush = make_mat("MembraneRosyBlush", hex_rgb(0xff8e72), roughness=0.65)
    mat_mouth = make_mat("MembraneMouthCrimson", hex_rgb(0x7c1c19), roughness=0.60)
    mat_tongue = make_mat("MembraneTonguePink", hex_rgb(0xff6b72), roughness=0.50)

    top_shade = (1.0, 1.0, 1.0)
    mid_shade = (0.97, 0.96, 0.94)
    bot_shade = (0.80, 0.77, 0.74)

    # 1. Plump Chubby Emoji Orb Body (radius ~0.72m, bottom tangent cleanly at Z = 0.0!)
    r_x, r_y, r_z = 0.74, 0.72, 0.70
    cz = r_z
    body = make_uv_sphere(
        "OrbBody",
        radius=1.0,
        segs=36,
        rings=24,
        loc=(0, 0, cz),
        scale=(r_x, r_y, r_z),
        mat=mat_body,
    )
    paint_vertical_gradient(body, top_shade, mid_shade, bot_shade, -r_z, r_z)

    # 2. Iconic Smug/Ecstatic Half-Lidded Almond Eyes (left & right, close together, slightly above equator!)
    eye_elev = 0.37  # +21 deg elevation so face grins up cheerfully!
    for side in (-1, 1):
        eu_c = side * 0.22
        n_eye = 20
        u_out, v_out = [], []
        u_wh, v_wh = [], []
        u_pup, v_pup = [], []
        for i in range(n_eye):
            th = 2.0 * math.pi * i / n_eye
            # Wide flat squinty ecstatic almond shape matching the emoji meme!
            rx_o, rz_o = 0.148, 0.064
            du = math.cos(th) * rx_o
            dv = math.sin(th) * rz_o - side * du * 0.06
            u_out.append(eu_c + du)
            v_out.append(eye_elev + dv)

            # Inner bright white sclera
            u_wh.append(eu_c + du * 0.76)
            v_wh.append(eye_elev + dv * 0.58 - 0.004)

            # Dark glossy pupil nestled right inside the squinted almond eye
            u_pup.append(eu_c + math.cos(th) * 0.052)
            v_pup.append(eye_elev + math.sin(th) * 0.036 + 0.008)

        tag = "L" if side == -1 else "R"
        build_curved_patch(f"OrbEyeLid_{tag}", u_out, v_out, r_x, r_y, r_z, cz, 0.012, mat_lid)
        build_curved_patch(f"OrbEyeWhite_{tag}", u_wh, v_wh, r_x, r_y, r_z, cz, 0.022, mat_sclera)
        build_curved_patch(f"OrbEyePupil_{tag}", u_pup, v_pup, r_x, r_y, r_z, cz, 0.031, mat_lid)

        # Cute soft rosy coral-peach cheek blush directly beneath outer corner of eye!
        u_bl, v_bl = [], []
        for i in range(16):
            th = 2.0 * math.pi * i / 16
            u_bl.append(side * 0.34 + math.cos(th) * 0.115)
            v_bl.append(eye_elev - 0.135 + math.sin(th) * 0.056)
        build_curved_patch(f"OrbBlush_{tag}", u_bl, v_bl, r_x, r_y, r_z, cz, 0.009, mat_blush)

    # 3. Iconic Wide Open Ecstatic Laughing D-Shaped Mouth (dark-brown lip outline + crimson cavity + pink tongue!)
    mouth_elev = 0.15
    n_m = 24
    u_mo, v_mo = [], []
    u_m, v_m = [], []
    for i in range(n_m):
        th = 2.0 * math.pi * i / n_m
        c_t = math.cos(th)
        s_t = math.sin(th)
        du = c_t * 0.245
        dv = (s_t * 0.042 - 0.012 * (1.0 - c_t * c_t)) if s_t >= 0 else (s_t * 0.215)
        u_mo.append(du * 1.09)
        v_mo.append(mouth_elev + dv * 1.11 + (0.012 if s_t >= 0 else -0.010))
        u_m.append(du)
        v_m.append(mouth_elev + dv)
    build_curved_patch("OrbMouthOutline", u_mo, v_mo, r_x, r_y, r_z, cz, 0.011, mat_lid)
    build_curved_patch("OrbMouthCavity", u_m, v_m, r_x, r_y, r_z, cz, 0.019, mat_mouth)

    # Cute rounded pink tongue nestled at the lower half of the open laughing mouth!
    u_t, v_t = [], []
    for i in range(18):
        th = 2.0 * math.pi * i / 18
        c_t = math.cos(th)
        s_t = math.sin(th)
        du = c_t * 0.172
        dv = -0.105 + (s_t * 0.068 if s_t >= 0 else s_t * 0.085)
        u_t.append(du)
        v_t.append(mouth_elev + dv)
    build_curved_patch("OrbMouthTongue", u_t, v_t, r_x, r_y, r_z, cz, 0.028, mat_tongue)

    # 4. Articulated Independent Left & Right Chubby Mitten Hands!
    hl = build_mitten_hand("HandLeft", -1, mat_hand, mat_blush)
    hr = build_mitten_hand("HandRight", 1, mat_hand, mat_blush)
    paint_vertical_gradient(hl, top_shade, mid_shade, bot_shade, -0.22, 0.24)
    paint_vertical_gradient(hr, top_shade, mid_shade, bot_shade, -0.22, 0.24)

    # Save editable .blend and export game-ready Y-up .glb
    bpy.ops.object.select_all(action="SELECT")
    blend_path = os.path.join(OUT_BLEND, "membrane_orb.blend")
    glb_path = os.path.join(OUT_GLB, "membrane_orb.glb")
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

    deps = bpy.context.evaluated_depsgraph_get()
    tris = 0
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH":
            ev = obj.evaluated_get(deps)
            m = ev.to_mesh()
            m.calc_loop_triangles()
            tris += len(m.loop_triangles)
            ev.to_mesh_clear()
    print(f"  [HERO OK] membrane_orb.glb -> {tris:,} tris | {os.path.getsize(glb_path)/1024:.1f} KB")


if __name__ == "__main__":
    build_membrane_orb()
