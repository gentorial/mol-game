r"""
USTC 3D Campus Game — Blender 5.3 Photo/Satellite-Accurate East & Mid Campus Hero Landmarks Factory.
Verified against amap_mid_satellite.png, amap_east_north_satellite.png, amap_east_south_satellite.png,
and vr.shouxi360 real-world campus photography.

Run headlessly:
    D:\Software\Blender\blender.exe --background --python assets_blender/build_real_landmarks_east_mid.py

Exports editable .blend sources (assets_blender/blend/landmarks/) and game-ready .glb (public/models/landmarks/).
Conventions:
  - Blender Z-up -> Three.js Y-up via export_yup=True (Blender -Y -> Three.js +Z South; Blender +Y -> Three.js -Z North)
  - Grounded cleanly at Z = 0 with below-grade foundation skirts / lakebed pilotis (except roof hero seated at Z = 0)
  - Opaque material names strictly avoid 'glass|window|water|lens|skylight' so ModelLoader keeps them 100% solid.
"""
import bpy
import bmesh
import math
import os
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_GLB = os.path.join(ROOT, "public", "models", "landmarks")
OUT_BLEND = os.path.join(ROOT, "assets_blender", "blend", "landmarks")
os.makedirs(OUT_GLB, exist_ok=True)
os.makedirs(OUT_BLEND, exist_ok=True)


# ---------------------------------------------------------------------------
# Core Blender 5.3 Scene, Material & Geometry Helpers
# ---------------------------------------------------------------------------
def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0


def hex_rgb(h):
    return (((h >> 16) & 255) / 255.0, ((h >> 8) & 255) / 255.0, (h & 255) / 255.0)


def make_mat(name, rgba, roughness=0.70, metallic=0.0, alpha=1.0, emission=None, emission_strength=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    if mat.node_tree is None:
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


def add_edge_split(obj, angle_deg=35.0):
    mod = obj.modifiers.new(name="EdgeSplit", type="EDGE_SPLIT")
    mod.use_edge_angle = True
    mod.split_angle = math.radians(angle_deg)
    return mod


def add_bevel(obj, width=0.05, segments=2):
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(32)
    return mod


def add_solidify(obj, thickness=0.2, offset=0.0):
    mod = obj.modifiers.new(name="Solidify", type="SOLIDIFY")
    mod.thickness = thickness
    mod.offset = offset
    return mod


def _xform_mat(loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    m_loc = Matrix.Translation(Vector(loc))
    m_rot = Matrix.Rotation(rot[2], 4, "Z") @ Matrix.Rotation(rot[1], 4, "Y") @ Matrix.Rotation(rot[0], 4, "X")
    m_scl = Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    return m_loc @ m_rot @ m_scl


class MeshGroup:
    """Accumulates clean architectural primitives sharing one material into a single organized Blender object."""

    def __init__(self, name, mat):
        self.name = name
        self.mat = mat
        self.bm = bmesh.new()

    def box(self, size, loc=(0, 0, 0), rot=(0, 0, 0)):
        mat = _xform_mat(loc, rot, size)
        bmesh.ops.create_cube(self.bm, size=1.0, matrix=mat)
        return self

    def box_z(self, x0, x1, y0, y1, z0, z1):
        """Adds an axis-aligned box by explicit bounds [x0,x1] x [y0,y1] x [z0,z1]."""
        sx, sy, sz = abs(x1 - x0), abs(y1 - y0), abs(z1 - z0)
        if sx < 1e-4 or sy < 1e-4 or sz < 1e-4:
            return self
        return self.box((sx, sy, sz), loc=((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5))

    def cyl(self, r1, r2, depth, segs=20, loc=(0, 0, 0), rot=(0, 0, 0)):
        mat = _xform_mat(loc, rot, (1, 1, 1))
        bmesh.ops.create_cone(
            self.bm,
            cap_ends=True,
            cap_tris=False,
            segments=segs,
            radius1=r1,
            radius2=r2,
            depth=depth,
            matrix=mat,
        )
        return self

    def beam(self, p0, p1, width, height, up_hint=(0, 0, 1)):
        """Adds a rectangular beam spanning from 3D point p0 to p1."""
        v0 = Vector(p0)
        v1 = Vector(p1)
        delta = v1 - v0
        length = delta.length
        if length < 1e-4:
            return self
        fwd = delta / length
        up_v = Vector(up_hint)
        side = fwd.cross(up_v)
        if side.length < 1e-4:
            side = fwd.cross(Vector((1, 0, 0)))
        side.normalize()
        up_ortho = side.cross(fwd).normalized()
        mid = (v0 + v1) * 0.5
        rot_m = Matrix((
            (fwd.x, side.x, up_ortho.x, mid.x),
            (fwd.y, side.y, up_ortho.y, mid.y),
            (fwd.z, side.z, up_ortho.z, mid.z),
            (0.0, 0.0, 0.0, 1.0),
        ))
        scl_m = Matrix.Diagonal((length, width, height, 1.0))
        bmesh.ops.create_cube(self.bm, size=1.0, matrix=rot_m @ scl_m)
        return self

    def prism_2d(self, pts_xy, z0, z1):
        """Extrudes a CCW 2D polygon cleanly from z0 to z1 with solid top & bottom caps."""
        n = len(pts_xy)
        bot = [self.bm.verts.new((x, y, z0)) for x, y in pts_xy]
        top = [self.bm.verts.new((x, y, z1)) for x, y in pts_xy]
        self.bm.faces.new(list(reversed(bot)))
        self.bm.faces.new(top)
        for i in range(n):
            ni = (i + 1) % n
            self.bm.faces.new((bot[i], bot[ni], top[ni], top[i]))
        return self

    def finish(self, bevel=0.0, bevel_segs=1, smooth=False, edge_split=None):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        self.bm.normal_update()
        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        if self.mat:
            obj.data.materials.append(self.mat)
        if bevel > 0:
            add_bevel(obj, bevel, bevel_segs)
        if smooth:
            set_smooth(obj, True)
            if edge_split is not None:
                add_edge_split(obj, edge_split)
        else:
            set_smooth(obj, False)
        return obj


def rounded_rect_pts(w, d, r, corner_segs=6, cx=0.0, cy=0.0, wave_amp=0.0, wave_freq=2.0):
    """Generates CCW 2D points for a rounded rectangle with optional architectural wave undulation along X."""
    hw = w * 0.5
    hd = d * 0.5
    r = min(r, hw * 0.48, hd * 0.48)
    pts = []

    def add_arc(acx, acy, a0, a1):
        for i in range(corner_segs + 1):
            a = a0 + (a1 - a0) * (i / corner_segs)
            pts.append((cx + acx + math.cos(a) * r, cy + acy + math.sin(a) * r))

    def add_straight_x(x_start, x_end, y_const, sign_y, steps=16):
        for i in range(1, steps):
            t = i / steps
            x = x_start + (x_end - x_start) * t
            u = (x - cx) / max(1.0, hw - r)
            undul = wave_amp * math.cos(u * math.pi * wave_freq) * sign_y
            pts.append((x, y_const + undul))

    # Bottom-right corner -> top-right -> top-left -> bottom-left (CCW)
    add_arc(hw - r, -hd + r, -math.pi * 0.5, 0.0)
    add_arc(hw - r, hd - r, 0.0, math.pi * 0.5)
    if wave_amp > 0:
        add_straight_x(cx + hw - r, cx - hw + r, cy + hd, 1.0)
    add_arc(-hw + r, hd - r, math.pi * 0.5, math.pi)
    add_arc(-hw + r, -hd + r, math.pi, math.pi * 1.5)
    if wave_amp > 0:
        add_straight_x(cx - hw + r, cx + hw - r, cy - hd, -1.0)
    return pts


def build_curved_ribbon_band(name, pts_xy, z0, z1, thickness, mat, smooth=True):
    """Builds a closed thick curved wall band following a CCW 2D loop (for rounded curtain glass or parapets)."""
    n = len(pts_xy)
    bm = bmesh.new()
    outer_b, outer_t, inner_b, inner_t = [], [], [], []
    for i in range(n):
        p_prev = Vector((pts_xy[(i - 1) % n][0], pts_xy[(i - 1) % n][1], 0.0))
        p_curr = Vector((pts_xy[i][0], pts_xy[i][1], 0.0))
        p_next = Vector((pts_xy[(i + 1) % n][0], pts_xy[(i + 1) % n][1], 0.0))
        t1 = (p_curr - p_prev).normalized()
        t2 = (p_next - p_curr).normalized()
        n1 = Vector((t1.y, -t1.x, 0.0))
        n2 = Vector((t2.y, -t2.x, 0.0))
        nrm = (n1 + n2)
        if nrm.length < 1e-4:
            nrm = n1
        else:
            nrm.normalize()
        # Outward miter projection
        denom = max(0.5, nrm.dot(n1))
        offset = nrm * (thickness * 0.5 / denom)
        po = p_curr + offset
        pi = p_curr - offset
        outer_b.append(bm.verts.new((po.x, po.y, z0)))
        outer_t.append(bm.verts.new((po.x, po.y, z1)))
        inner_b.append(bm.verts.new((pi.x, pi.y, z0)))
        inner_t.append(bm.verts.new((pi.x, pi.y, z1)))

    for i in range(n):
        ni = (i + 1) % n
        bm.faces.new((outer_b[i], outer_b[ni], outer_t[ni], outer_t[i]))
        bm.faces.new((inner_b[ni], inner_b[i], inner_t[i], inner_t[ni]))
        bm.faces.new((outer_t[i], outer_t[ni], inner_t[ni], inner_t[i]))
        bm.faces.new((inner_b[i], inner_b[ni], outer_b[ni], outer_b[i]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    if smooth:
        set_smooth(obj, True)
        add_edge_split(obj, 36.0)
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

    deps = bpy.context.evaluated_depsgraph_get()
    tris = 0
    min_v = [float("inf"), float("inf"), float("inf")]
    max_v = [float("-inf"), float("-inf"), float("-inf")]
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH":
            ev = obj.evaluated_get(deps)
            m = ev.to_mesh()
            m.calc_loop_triangles()
            tris += len(m.loop_triangles)
            mw = obj.matrix_world
            for v in m.vertices:
                wco = mw @ v.co
                for k in range(3):
                    if wco[k] < min_v[k]:
                        min_v[k] = wco[k]
                    if wco[k] > max_v[k]:
                        max_v[k] = wco[k]
            ev.to_mesh_clear()

    w = max_v[0] - min_v[0]
    d = max_v[1] - min_v[1]
    h = max_v[2] - min_v[2]
    sz_kb = os.path.getsize(glb_path) / 1024.0
    print(
        f"  [HERO OK] {stem}.glb | {sz_kb:6.1f} KB | {tris:6d} tris | "
        f"BBox WxDxH = {w:5.1f} x {d:5.1f} x {h:4.1f} m (Z: {min_v[2]:+.2f}..{max_v[2]:+.2f})"
    )


# ---------------------------------------------------------------------------
# 1. 中区体育馆大屋顶 (mid_gym_roof_hero.glb) — MAJOR UPGRADE!
#    Match amap_mid_satellite.png + vr.shouxi360:
#    ~52m x 58m terracotta/orange-brown (0xc85d3d) 4-petal hipped/hyperbolic
#    wing roof, seated at Z=0 relative to roof eave, rising ~8.5m to curved
#    wing tips, with crisp white architectural fascia ribs, translucent
#    cyan-glass clerestory skylight bands, roof drainage channels, and
#    diagonal structural fins.
# ---------------------------------------------------------------------------
def build_mid_gym_roof_hero():
    reset_scene()
    terra = make_mat("GymTerraRoof", hex_rgb(0xc85d3d), roughness=0.58)
    terra_rib = make_mat("GymTerraSeam", hex_rgb(0xa8472b), roughness=0.54)
    white_fascia = make_mat("GymWhiteFascia", hex_rgb(0xf2f4f7), roughness=0.50)
    channel_dark = make_mat("GymDrainChannel", hex_rgb(0x3e4752), roughness=0.42, metallic=0.55)
    steel_dark = make_mat("GymSteelTruss", hex_rgb(0x46515e), roughness=0.40, metallic=0.62)
    cyan_glass = make_mat("GymClerestoryGlass", hex_rgb(0x6ec3e2), roughness=0.14, alpha=0.66)
    sky_glass = make_mat("GymSkylightGlass", hex_rgb(0x7fd0ec), roughness=0.12, alpha=0.64)

    W, D = 50.8, 56.8
    hw, hd = W * 0.5, D * 0.5
    s_in = 0.29  # Central skylight cutout ratio (~14.7m x 16.5m)

    def petal_z(r, t_abs):
        """
        r in [0, 1]: 0 at central skylight rim, 1 at outer wing eave.
        t_abs in [0, 1]: 0 at petal center spine, 1 at diagonal corner wing seam.
        Sweeps from Z=5.45m at inner crown -> Z=2.05m at mid-eave, while flaring dramatically
        upward along the 4 diagonal wings to Z=8.20m (fascia crown ~8.50m) soaring hyperbolic wing tips!
        """
        z_mid = 5.45 - 3.40 * (r ** 1.15)
        z_corner = 5.25 + 2.95 * (r ** 1.48)
        blend = t_abs ** 1.72
        camber = 0.32 * math.sin(r * math.pi) * (1.0 - 0.55 * blend)
        return z_mid * (1.0 - blend) + z_corner * blend + camber

    def petal_pt(quad, r, t):
        """Maps petal local coords (r in [0,1], t in [-1,1]) into 3D (x, y, z) on quadrant 0..3."""
        s = s_in + (1.0 - s_in) * r
        # Leave a clean architectural gap along the diagonal seam for recessed drainage channels + white fascia ribs
        seam_inset = 0.986
        u_eff = s
        v_eff = s * t * seam_inset
        if quad == 0:    # East (+X)
            x, y = u_eff * hw, v_eff * hd
        elif quad == 1:  # West (-X)
            x, y = -u_eff * hw, -v_eff * hd
        elif quad == 2:  # North (+Y)
            x, y = -v_eff * hw, u_eff * hd
        else:            # South (-Y)
            x, y = v_eff * hw, -u_eff * hd
        return Vector((x, y, petal_z(r, abs(t))))

    # A. 4 Sculpted Smooth Terracotta Roof Petals + Standing-Seam Roof Ribs
    ribs_grp = MeshGroup("GymRoofSeams", terra_rib)
    nr, nt = 14, 18
    for q in range(4):
        bm = bmesh.new()
        grid = []
        for ir in range(nr + 1):
            r = ir / nr
            row = []
            for it in range(nt + 1):
                t = (it / nt) * 2.0 - 1.0
                row.append(bm.verts.new(petal_pt(q, r, t)))
            grid.append(row)
        for ir in range(nr):
            for it in range(nt):
                bm.faces.new((grid[ir][it], grid[ir + 1][it], grid[ir + 1][it + 1], grid[ir][it + 1]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.normal_update()
        mesh = bpy.data.meshes.new(f"GymTerracottaPetal_{q}")
        bm.to_mesh(mesh)
        bm.free()
        pobj = bpy.data.objects.new(f"GymTerracottaPetal_{q}", mesh)
        bpy.context.collection.objects.link(pobj)
        pobj.data.materials.append(terra)
        set_smooth(pobj, True)
        add_solidify(pobj, thickness=0.52, offset=-1.0)
        add_edge_split(pobj, 42.0)

        # Standing-seam architectural terracotta ribs radiating across each petal
        for k in range(-4, 5):
            tk = k / 4.8
            for ir in range(nr):
                p0 = petal_pt(q, ir / nr, tk) + Vector((0, 0, 0.08))
                p1 = petal_pt(q, (ir + 1) / nr, tk) + Vector((0, 0, 0.08))
                ribs_grp.beam(p0, p1, width=0.22, height=0.18)

    ribs_grp.finish(bevel=0.0, smooth=False)

    # B. Crisp White Architectural Fascia Ribs (outer sweeping wing eaves + 4 paired diagonal spine ribs + skylight curb)
    fascia_grp = MeshGroup("GymWhiteFasciaRibs", white_fascia)
    drain_grp = MeshGroup("GymDrainageChannels", channel_dark)

    # Outer curved sweeping eave fascia along all 4 sides
    eave_segs = 20
    for q in range(4):
        for it in range(eave_segs):
            t0 = (it / eave_segs) * 2.0 - 1.0
            t1 = ((it + 1) / eave_segs) * 2.0 - 1.0
            p0 = petal_pt(q, 1.0, t0) + Vector((0, 0, -0.18))
            p1 = petal_pt(q, 1.0, t1) + Vector((0, 0, -0.18))
            fascia_grp.beam(p0, p1, width=0.68, height=0.72)

    # 4 Diagonal recessed roof drainage channels flanked by crisp white architectural spine ribs
    diag_dirs = [(1, 1), (-1, 1), (-1, -1), (1, -1)]
    for sx, sy in diag_dirs:
        perp = Vector((-sy * hd, sx * hw, 0.0)).normalized()
        for ir in range(nr):
            r0, r1 = ir / nr, (ir + 1) / nr
            s0 = s_in + (1.0 - s_in) * r0
            s1 = s_in + (1.0 - s_in) * r1
            c0 = Vector((sx * s0 * hw, sy * s0 * hd, petal_z(r0, 1.0)))
            c1 = Vector((sx * s1 * hw, sy * s1 * hd, petal_z(r1, 1.0)))
            # Recessed dark metal gutter trough right on diagonal
            drain_grp.beam(c0 + Vector((0, 0, -0.26)), c1 + Vector((0, 0, -0.26)), width=0.92, height=0.28)
            # Paired crisp white architectural fascia ribs framing the drainage channel
            for side_s in (-0.52, 0.52):
                fascia_grp.beam(
                    c0 + perp * side_s + Vector((0, 0, 0.02)),
                    c1 + perp * side_s + Vector((0, 0, 0.02)),
                    width=0.34,
                    height=0.58,
                )
        # Sculpted wing-tip white prow cap at each soaring corner
        tip = Vector((sx * hw, sy * hd, petal_z(1.0, 1.0) - 0.14))
        fascia_grp.box((1.35, 1.35, 0.72), loc=tip, rot=(0, 0, math.atan2(sy * hd, sx * hw)))

    # C. Perimeter Clerestory Skylight Band + Collar Seated Cleanly at Z = 0.0
    col_hw, col_hd = hw * 0.84, hd * 0.84  # 43.68m x 48.72m seated cleanly on gym main walls!
    collar_grp = MeshGroup("GymEaveCollar", white_fascia)
    clere_glass_grp = MeshGroup("GymPerimeterClerestory", cyan_glass)
    truss_grp = MeshGroup("GymSteelMullions", steel_dark)

    # Continuous Z=0.0..0.34m eave ring collar (guarantees clean seating at Z=0!)
    collar_grp.box_z(-col_hw - 0.4, col_hw + 0.4, -col_hd - 0.4, -col_hd + 0.6, 0.0, 0.36)
    collar_grp.box_z(-col_hw - 0.4, col_hw + 0.4, col_hd - 0.6, col_hd + 0.4, 0.0, 0.36)
    collar_grp.box_z(-col_hw - 0.4, -col_hw + 0.6, -col_hd + 0.6, col_hd - 0.6, 0.0, 0.36)
    collar_grp.box_z(col_hw - 0.6, col_hw + 0.4, -col_hd + 0.6, col_hd - 0.6, 0.0, 0.36)

    # Perimeter translucent cyan-glass clerestory band rising cleanly to meet the curved roof soffit
    clere_segs = 14
    for side_sign in (-1, 1):
        # North & South clerestory bands
        y_wall = side_sign * col_hd
        for i in range(clere_segs):
            u0 = -0.84 + 1.68 * (i / clere_segs)
            u1 = -0.84 + 1.68 * ((i + 1) / clere_segs)
            um = (u0 + u1) * 0.5
            r_loc = (0.84 - s_in) / (1.0 - s_in)
            t_loc = min(1.0, abs(um) / 0.84)
            z_top = max(2.15, petal_z(r_loc, t_loc) - 0.38)
            clere_glass_grp.box_z(u0 * hw, u1 * hw, y_wall - 0.12, y_wall + 0.12, 0.36, z_top)
            truss_grp.box_z(u0 * hw - 0.09, u0 * hw + 0.09, y_wall - 0.22, y_wall + 0.22, 0.36, z_top + 0.08)
            truss_grp.box_z(u0 * hw, u1 * hw, y_wall - 0.20, y_wall + 0.20, z_top - 0.18, z_top + 0.06)
        # East & West clerestory bands
        x_wall = side_sign * col_hw
        for i in range(clere_segs):
            v0 = -0.84 + 1.68 * (i / clere_segs)
            v1 = -0.84 + 1.68 * ((i + 1) / clere_segs)
            vm = (v0 + v1) * 0.5
            r_loc = (0.84 - s_in) / (1.0 - s_in)
            t_loc = min(1.0, abs(vm) / 0.84)
            z_top = max(2.15, petal_z(r_loc, t_loc) - 0.38)
            clere_glass_grp.box_z(x_wall - 0.12, x_wall + 0.12, v0 * hd, v1 * hd, 0.36, z_top)
            truss_grp.box_z(x_wall - 0.22, x_wall + 0.22, v0 * hd - 0.09, v0 * hd + 0.09, 0.36, z_top + 0.08)
            truss_grp.box_z(x_wall - 0.20, x_wall + 0.20, v0 * hd, v1 * hd, z_top - 0.18, z_top + 0.06)

    # D. Diagonal Structural Fins (bracing cleanly from Z=0 collar up to cantilevered terracotta wing soffits!)
    fins_grp = MeshGroup("GymDiagonalFins", terra)
    fin_caps_grp = MeshGroup("GymDiagonalFinCaps", white_fascia)
    for side_sign in (-1, 1):
        # 7 angled diagonal structural fins on North & South
        for i in range(7):
            t_val = -0.78 + (i * 1.56) / 6.0
            x_base = t_val * col_hw
            p_base = Vector((x_base, side_sign * (col_hd + 0.05), 0.72))
            q_idx = 2 if side_sign > 0 else 3
            p_top = petal_pt(q_idx, 0.95, (-t_val if side_sign > 0 else t_val)) + Vector((0, 0, -0.40))
            fins_grp.beam(p_base, p_top, width=0.52, height=1.05)
            collar_grp.box_z(x_base - 0.36, x_base + 0.36, side_sign * col_hd - 0.45, side_sign * col_hd + 0.45, 0.0, 0.85)
            fin_caps_grp.beam(p_base + Vector((0, side_sign * 0.38, 0.08)), p_top + Vector((0, side_sign * 0.38, 0.08)), width=0.26, height=0.22)
        # 7 angled diagonal structural fins on East & West
        for i in range(7):
            t_val = -0.78 + (i * 1.56) / 6.0
            y_base = t_val * col_hd
            p_base = Vector((side_sign * (col_hw + 0.05), y_base, 0.72))
            q_idx = 0 if side_sign > 0 else 1
            p_top = petal_pt(q_idx, 0.95, (t_val if side_sign > 0 else -t_val)) + Vector((0, 0, -0.40))
            fins_grp.beam(p_base, p_top, width=0.52, height=1.05)
            collar_grp.box_z(side_sign * col_hw - 0.45, side_sign * col_hw + 0.45, y_base - 0.36, y_base + 0.36, 0.0, 0.85)
            fin_caps_grp.beam(p_base + Vector((side_sign * 0.38, 0, 0.08)), p_top + Vector((side_sign * 0.38, 0, 0.08)), width=0.26, height=0.22)

    # 4 Monumental Corner Diagonal Strut Fins reaching the soaring hyperbolic wing tips (cleanly seated >= Z=0!)
    for sx, sy in diag_dirs:
        p_base = Vector((sx * col_hw, sy * col_hd, 0.85))
        p_tip = Vector((sx * hw * 0.95, sy * hd * 0.95, petal_z(0.95, 1.0) - 0.48))
        fins_grp.beam(p_base, p_tip, width=0.68, height=1.22)
        collar_grp.box_z(sx * col_hw - 0.55, sx * col_hw + 0.55, sy * col_hd - 0.55, sy * col_hd + 0.55, 0.0, 1.05)
        fin_caps_grp.beam(p_base + Vector((0, 0, 0.58)), p_tip + Vector((0, 0, 0.58)), width=0.38, height=0.22)

    # E. Central Raised Rectangular Gridded Skylight Lantern (~15.4m x 17.2m, Z=5.15..7.25m)
    sky_hw, sky_hd = s_in * hw + 0.35, s_in * hd + 0.35
    z_curb = 5.25
    z_eave = 6.20
    z_apex = 7.35

    # White structural curb framing central cutout
    fascia_grp.box_z(-sky_hw, sky_hw, -sky_hd, -sky_hd + 0.55, z_curb - 0.35, z_curb + 0.35)
    fascia_grp.box_z(-sky_hw, sky_hw, sky_hd - 0.55, sky_hd, z_curb - 0.35, z_curb + 0.35)
    fascia_grp.box_z(-sky_hw, -sky_hw + 0.55, -sky_hd + 0.55, sky_hd - 0.55, z_curb - 0.35, z_curb + 0.35)
    fascia_grp.box_z(sky_hw - 0.55, sky_hw, -sky_hd + 0.55, sky_hd - 0.55, z_curb - 0.35, z_curb + 0.35)

    # Vertical clerestory glass band around central skylight lantern
    clere_glass_grp.box_z(-sky_hw + 0.25, sky_hw - 0.25, -sky_hd + 0.18, -sky_hd + 0.34, z_curb + 0.30, z_eave)
    clere_glass_grp.box_z(-sky_hw + 0.25, sky_hw - 0.25, sky_hd - 0.34, sky_hd - 0.18, z_curb + 0.30, z_eave)
    clere_glass_grp.box_z(-sky_hw + 0.18, -sky_hw + 0.34, -sky_hd + 0.25, sky_hd - 0.25, z_curb + 0.30, z_eave)
    clere_glass_grp.box_z(sky_hw - 0.34, sky_hw - 0.18, -sky_hd + 0.25, sky_hd - 0.25, z_curb + 0.30, z_eave)

    # Pitched hipped translucent cyan-glass skylight canopy
    bm_sky = bmesh.new()
    v0 = bm_sky.verts.new((-sky_hw, -sky_hd, z_eave))
    v1 = bm_sky.verts.new((sky_hw, -sky_hd, z_eave))
    v2 = bm_sky.verts.new((sky_hw, sky_hd, z_eave))
    v3 = bm_sky.verts.new((-sky_hw, sky_hd, z_eave))
    r0 = bm_sky.verts.new((0.0, -sky_hd * 0.28, z_apex))
    r1 = bm_sky.verts.new((0.0, sky_hd * 0.28, z_apex))
    bm_sky.faces.new((v0, v1, r0))
    bm_sky.faces.new((v1, v2, r1, r0))
    bm_sky.faces.new((v2, v3, r1))
    bm_sky.faces.new((v3, v0, r0, r1))
    bmesh.ops.recalc_face_normals(bm_sky, faces=bm_sky.faces)
    bm_sky.normal_update()
    msky = bpy.data.meshes.new("GymCentralSkylight")
    bm_sky.to_mesh(msky)
    bm_sky.free()
    sobj = bpy.data.objects.new("GymCentralSkylight", msky)
    bpy.context.collection.objects.link(sobj)
    sobj.data.materials.append(sky_glass)
    add_solidify(sobj, thickness=0.14, offset=-0.5)

    # Space-frame grid steel ribs across central skylight
    truss_grp.beam((0.0, -sky_hd * 0.28, z_apex + 0.06), (0.0, sky_hd * 0.28, z_apex + 0.06), 0.34, 0.34)
    for sx, sy, ry in [(-1, -1, -sky_hd * 0.28), (1, -1, -sky_hd * 0.28), (1, 1, sky_hd * 0.28), (-1, 1, sky_hd * 0.28)]:
        truss_grp.beam((sx * sky_hw, sy * sky_hd, z_eave + 0.05), (0.0, ry, z_apex + 0.05), 0.28, 0.28)
    for iy in range(-3, 4):
        yy = iy * (sky_hd * 0.26)
        ry_clamped = max(-sky_hd * 0.28, min(sky_hd * 0.28, yy))
        truss_grp.beam((-sky_hw, yy, z_eave + 0.04), (0.0, ry_clamped, z_apex + 0.04), 0.20, 0.22)
        truss_grp.beam((sky_hw, yy, z_eave + 0.04), (0.0, ry_clamped, z_apex + 0.04), 0.20, 0.22)
    for ix in (-0.65, -0.32, 0.32, 0.65):
        xx = ix * sky_hw
        zz = z_eave + (1.0 - abs(ix)) * (z_apex - z_eave)
        yy_span = sky_hd * (0.28 + 0.72 * abs(ix))
        truss_grp.beam((xx, -yy_span, zz + 0.04), (xx, yy_span, zz + 0.04), 0.16, 0.18)

    fascia_grp.finish(bevel=0.03, bevel_segs=1)
    drain_grp.finish(bevel=0.0)
    collar_grp.finish(bevel=0.03, bevel_segs=1)
    clere_glass_grp.finish(bevel=0.0)
    truss_grp.finish(bevel=0.0)
    fins_grp.finish(bevel=0.04, bevel_segs=1)
    fin_caps_grp.finish(bevel=0.02, bevel_segs=1)

    export_landmark("mid_gym_roof_hero")


# ---------------------------------------------------------------------------
# 2. 中区游泳馆 (mid_swim_hall_hero.glb) — NEW!
#    Match amap_mid_satellite.png + vr.shouxi360:
#    ~50m x 32m x 13m tall (+ -2.5m stone plinth):
#    pale grey-white vertical architectural fin/louver facade (0xe2e6ea),
#    bold deep recessed terracotta-orange (0xc86442) monumental entrance
#    portal frame on front (-Y), double-height blue-tinted glass curtain wall
#    (0x6da9cc) behind vertical mullions, dark blue-grey flat roof (0x4b5868)
#    with raised central skylight monitor & rooftop HVAC units.
# ---------------------------------------------------------------------------
def build_mid_swim_hall_hero():
    reset_scene()
    plinth_mat = make_mat("SwimPlinthStone", hex_rgb(0xc8c5bd), roughness=0.80)
    facade_white = make_mat("SwimFacadeWhite", hex_rgb(0xe2e6ea), roughness=0.66)
    fin_bright = make_mat("SwimFinLouver", hex_rgb(0xf0f3f6), roughness=0.58)
    portal_terra = make_mat("SwimPortalTerra", hex_rgb(0xc86442), roughness=0.64)
    portal_deep = make_mat("SwimPortalTrim", hex_rgb(0xa84d2e), roughness=0.62)
    mullion_steel = make_mat("SwimMullionSteel", hex_rgb(0x3a4654), roughness=0.40, metallic=0.55)
    dark_backing = make_mat("SwimInteriorShadow", hex_rgb(0x243442), roughness=0.85)
    blue_glass = make_mat("SwimCurtainGlass", hex_rgb(0x6da9cc), roughness=0.14, alpha=0.68)
    roof_slate = make_mat("SwimRoofDeck", hex_rgb(0x4b5868), roughness=0.72)
    hvac_metal = make_mat("SwimHVACUnit", hex_rgb(0xb8c0c9), roughness=0.50, metallic=0.35)
    warm_light = make_mat("SwimCanopyLight", hex_rgb(0xfff1d2), roughness=0.3, emission=hex_rgb(0xffe8b8), emission_strength=0.65)

    W, D = 48.8, 28.0
    hw, hd = W * 0.5, D * 0.5
    z_plinth = 0.55
    z_roof = 11.10
    z_parapet = 11.70

    # A. -2.5m Grounded Stone Plinth & Ceremonial Entrance Steps
    plinth = MeshGroup("SwimPlinth", plinth_mat)
    plinth.box_z(-hw - 0.4, hw + 0.4, -hd - 0.4, hd + 0.4, -2.50, z_plinth)
    # Front plaza terrace + 3 crisp wide entrance steps facing -Y
    plinth.box_z(-11.4, 11.4, -hd - 1.9, -hd - 0.4, -2.50, z_plinth)
    for s in range(3):
        y_step = -hd - 1.9 - (s + 1) * 0.48
        z_top = z_plinth - (s + 1) * 0.18
        plinth.box_z(-10.8 - s * 0.3, 10.8 + s * 0.3, y_step, y_step + 0.52, -2.50 if s == 2 else z_top - 0.35, z_top)
    plinth.finish(bevel=0.04, bevel_segs=1)

    # B. Main Natatorium Volume (recessed behind outer louvers) + Parapet + Horizontal Sun Ledges
    shell = MeshGroup("SwimMainShell", facade_white)
    # Main solid core box (with portal cutout recessed on South -Y)
    shell.box_z(-hw, hw, -hd + 2.4, hd, z_plinth, z_roof)
    # Flanking South wings left & right of the recessed terracotta portal
    portal_hw = 10.6
    shell.box_z(-hw, -portal_hw, -hd, -hd + 2.4, z_plinth, z_roof)
    shell.box_z(portal_hw, hw, -hd, -hd + 2.4, z_plinth, z_roof)
    # Upper spandrel above the recessed portal frame
    shell.box_z(-portal_hw, portal_hw, -hd, -hd + 2.4, 9.75, z_roof)
    # Crisp 4-sided roof parapet wall
    shell.box_z(-hw - 0.25, hw + 0.25, -hd - 0.25, -hd + 0.45, z_roof, z_parapet)
    shell.box_z(-hw - 0.25, hw + 0.25, hd - 0.45, hd + 0.25, z_roof, z_parapet)
    shell.box_z(-hw - 0.25, -hw + 0.45, -hd + 0.45, hd - 0.45, z_roof, z_parapet)
    shell.box_z(hw - 0.45, hw + 0.25, -hd + 0.45, hd - 0.45, z_roof, z_parapet)
    # Mid-height horizontal architectural string ledges
    shell.box_z(-hw - 0.5, -portal_hw - 0.1, -hd - 0.55, -hd + 0.1, 5.65, 6.05)
    shell.box_z(portal_hw + 0.1, hw + 0.5, -hd - 0.55, -hd + 0.1, 5.65, 6.05)
    shell.box_z(-hw - 0.5, hw + 0.5, hd - 0.1, hd + 0.55, 5.65, 6.05)
    shell.box_z(-hw - 0.55, -hw + 0.1, -hd - 0.5, hd + 0.5, 5.65, 6.05)
    shell.box_z(hw - 0.1, hw + 0.55, -hd - 0.5, hd + 0.5, 5.65, 6.05)
    shell.finish(bevel=0.06, bevel_segs=1)

    # C. Crisp Pale Grey-White Vertical Architectural Fin/Louver Facade
    fins = MeshGroup("SwimVerticalLouvers", fin_bright)
    # South flanking louvers (left & right of terracotta portal)
    for side in (-1, 1):
        for i in range(10):
            fx = side * (portal_hw + 1.15 + i * 1.32)
            if abs(fx) < hw - 0.3:
                fins.box_z(fx - 0.14, fx + 0.14, -hd - 0.62, -hd + 0.06, z_plinth + 0.1, z_parapet - 0.08)
    # North full-length louver rhythm
    for i in range(35):
        fx = -hw + 1.0 + i * ((W - 2.0) / 34.0)
        fins.box_z(fx - 0.14, fx + 0.14, hd - 0.06, hd + 0.62, z_plinth + 0.1, z_parapet - 0.08)
    # East & West louver rhythm
    for sx in (-1, 1):
        for i in range(21):
            fy = -hd + 1.0 + i * ((D - 2.0) / 20.0)
            x0, x1 = (sx * hw - 0.06, sx * hw + 0.62) if sx > 0 else (sx * hw - 0.62, sx * hw + 0.06)
            fins.box_z(x0, x1, fy - 0.14, fy + 0.14, z_plinth + 0.1, z_parapet - 0.08)
    fins.finish(bevel=0.025, bevel_segs=1)

    # D. Bold Deep Recessed Terracotta-Orange Monumental Entrance Portal Frame on Front (-Y)
    portal = MeshGroup("SwimPortalFrame", portal_terra)
    portal_trim = MeshGroup("SwimPortalInnerTrim", portal_deep)
    y_port_front = -hd - 2.20   # Projects proud by 2.2m -> total D = 32.0m!
    y_port_back = -hd + 2.35    # Deeply recessed 4.55m portal tunnel!
    z_port_top = 9.75
    jamb_w = 1.85
    # Twin thick monumental terracotta jambs & thick cantilevered header lintel
    portal.box_z(-portal_hw, -portal_hw + jamb_w, y_port_front, y_port_back, z_plinth, z_port_top)
    portal.box_z(portal_hw - jamb_w, portal_hw, y_port_front, y_port_back, z_plinth, z_port_top)
    portal.box_z(-portal_hw - 0.15, portal_hw + 0.15, y_port_front, y_port_back, z_port_top - 1.55, z_port_top)
    # Inner stepped dark-terracotta shadow reveal frame & slim intermediate entrance canopy
    portal_trim.box_z(-portal_hw + jamb_w, -portal_hw + jamb_w + 0.35, y_port_front + 0.35, y_port_back, z_plinth, z_port_top - 1.55)
    portal_trim.box_z(portal_hw - jamb_w - 0.35, portal_hw - jamb_w, y_port_front + 0.35, y_port_back, z_plinth, z_port_top - 1.55)
    portal_trim.box_z(-portal_hw + jamb_w, portal_hw - jamb_w, y_port_front + 0.35, y_port_back, z_port_top - 1.85, z_port_top - 1.55)
    # Recessed lower entrance wind canopy inside portal
    portal_trim.box_z(-portal_hw + jamb_w + 0.35, portal_hw - jamb_w - 0.35, y_port_front + 0.6, y_port_back, 4.15, 4.48)
    portal.finish(bevel=0.07, bevel_segs=2)
    portal_trim.finish(bevel=0.03, bevel_segs=1)

    # Warm recessed LED entrance strip under portal header
    lights = MeshGroup("SwimPortalLights", warm_light)
    lights.box_z(-portal_hw + 2.5, portal_hw - 2.5, y_port_front + 1.0, y_port_front + 1.45, z_port_top - 1.92, z_port_top - 1.84)
    lights.box_z(-portal_hw + 2.8, portal_hw - 2.8, y_port_front + 1.2, y_port_front + 1.55, 4.10, 4.16)
    lights.finish()

    # E. Double-Height Blue-Tinted Glass Curtain Wall + Vertical Mullions + Interior Shadow Backing
    backing = MeshGroup("SwimGlassBacking", dark_backing)
    glass = MeshGroup("SwimCurtainGlazing", blue_glass)
    mullions = MeshGroup("SwimSteelMullions", mullion_steel)

    # Main recessed double-height portal curtain wall
    y_gl = -hd + 2.22
    gl_hw = portal_hw - jamb_w - 0.32
    backing.box_z(-gl_hw, gl_hw, y_gl + 0.16, y_gl + 0.35, z_plinth, z_port_top - 1.85)
    glass.box_z(-gl_hw, gl_hw, y_gl - 0.04, y_gl + 0.10, z_plinth, z_port_top - 1.85)
    for i in range(9):
        mx = -gl_hw + (i * 2.0 * gl_hw) / 8.0
        mullions.box_z(mx - 0.08, mx + 0.08, y_gl - 0.22, y_gl + 0.16, z_plinth, z_port_top - 1.85)
    for tz in (3.45, 5.65, 7.80):
        mullions.box_z(-gl_hw, gl_hw, y_gl - 0.18, y_gl + 0.14, tz - 0.08, tz + 0.08)
    # Recessed double entry door frame
    mullions.box_z(-2.6, 2.6, y_gl - 0.28, y_gl + 0.05, 3.15, 3.35)
    for dx in (-2.55, -0.04, 2.55):
        mullions.box_z(dx - 0.08, dx + 0.08, y_gl - 0.28, y_gl + 0.05, z_plinth, 3.35)

    # Flanking & perimeter natatorium daylighting glazing ribbons behind the vertical louvers
    for side in (-1, 1):
        # South flanking glass bands (1F & 2F)
        x_a = side * (portal_hw + 1.2)
        x_b = side * (hw - 1.4)
        x0, x1 = min(x_a, x_b), max(x_a, x_b)
        for z0, z1 in ((1.4, 5.4), (6.3, 10.2)):
            backing.box_z(x0, x1, -hd - 0.02, -hd + 0.12, z0, z1)
            glass.box_z(x0, x1, -hd - 0.14, -hd - 0.03, z0, z1)
    # North full-span double-tier natatorium daylight windows
    for z0, z1 in ((1.4, 5.4), (6.3, 10.2)):
        backing.box_z(-hw + 1.8, hw - 1.8, hd - 0.12, hd + 0.02, z0, z1)
        glass.box_z(-hw + 1.8, hw - 1.8, hd + 0.03, hd + 0.14, z0, z1)
    # East & West double-tier windows
    for sx in (-1, 1):
        for z0, z1 in ((1.4, 5.4), (6.3, 10.2)):
            bx0, bx1 = (sx * hw - 0.12, sx * hw + 0.02) if sx > 0 else (sx * hw - 0.02, sx * hw + 0.12)
            gx0, gx1 = (sx * hw + 0.03, sx * hw + 0.14) if sx > 0 else (sx * hw - 0.14, sx * hw - 0.03)
            backing.box_z(bx0, bx1, -hd + 1.8, hd - 1.8, z0, z1)
            glass.box_z(gx0, gx1, -hd + 1.8, hd - 1.8, z0, z1)

    backing.finish()
    glass.finish()
    mullions.finish(bevel=0.015, bevel_segs=1)

    # F. Dark Blue-Grey Flat Roof + Raised Central Skylight Monitor + Rooftop HVAC Units
    roof = MeshGroup("SwimRoofDeck", roof_slate)
    roof.box_z(-hw + 0.4, hw - 0.4, -hd + 0.4, hd - 0.4, z_roof - 0.2, z_roof + 0.08)
    # Dark parapet coping cap
    roof.box_z(-hw - 0.32, hw + 0.32, -hd - 0.32, -hd + 0.52, z_parapet, z_parapet + 0.16)
    roof.box_z(-hw - 0.32, hw + 0.32, hd - 0.52, hd + 0.32, z_parapet, z_parapet + 0.16)
    roof.box_z(-hw - 0.32, -hw + 0.52, -hd + 0.52, hd - 0.52, z_parapet, z_parapet + 0.16)
    roof.box_z(hw - 0.52, hw + 0.32, -hd + 0.52, hd - 0.52, z_parapet, z_parapet + 0.16)
    roof.finish(bevel=0.02, bevel_segs=1)

    # Raised central skylight monitor (26.4m x 9.6m, rising cleanly to Z=13.0m!)
    mon_hw, mon_hd = 13.2, 4.8
    mon_y = 0.8
    mon_frame = MeshGroup("SwimMonitorFrame", facade_white)
    mon_glass = MeshGroup("SwimSkylightGlass", blue_glass)
    mon_ribs = MeshGroup("SwimMonitorSteel", mullion_steel)
    # Monitor base curb & end walls
    mon_frame.box_z(-mon_hw, mon_hw, mon_y - mon_hd, mon_y + mon_hd, z_roof, z_roof + 0.55)
    mon_frame.box_z(-mon_hw, -mon_hw + 0.55, mon_y - mon_hd, mon_y + mon_hd, z_roof + 0.55, z_roof + 1.35)
    mon_frame.box_z(mon_hw - 0.55, mon_hw, mon_y - mon_hd, mon_y + mon_hd, z_roof + 0.55, z_roof + 1.35)
    # Side clerestory glass strip
    mon_glass.box_z(-mon_hw + 0.5, mon_hw - 0.5, mon_y - mon_hd + 0.1, mon_y - mon_hd + 0.25, z_roof + 0.55, z_roof + 1.25)
    mon_glass.box_z(-mon_hw + 0.5, mon_hw - 0.5, mon_y + mon_hd - 0.25, mon_y + mon_hd - 0.1, z_roof + 0.55, z_roof + 1.25)
    # Gabled skylight glass roof panels (Z=12.40 at eaves -> Z=13.00 at ridge!)
    bm_ms = bmesh.new()
    va = bm_ms.verts.new((-mon_hw, mon_y - mon_hd, z_roof + 1.25))
    vb = bm_ms.verts.new((mon_hw, mon_y - mon_hd, z_roof + 1.25))
    vc = bm_ms.verts.new((mon_hw, mon_y + mon_hd, z_roof + 1.25))
    vd = bm_ms.verts.new((-mon_hw, mon_y + mon_hd, z_roof + 1.25))
    vr0 = bm_ms.verts.new((-mon_hw, mon_y, 13.00))
    vr1 = bm_ms.verts.new((mon_hw, mon_y, 13.00))
    bm_ms.faces.new((va, vb, vr1, vr0))
    bm_ms.faces.new((vc, vd, vr0, vr1))
    bmesh.ops.recalc_face_normals(bm_ms, faces=bm_ms.faces)
    bm_ms.normal_update()
    mms = bpy.data.meshes.new("SwimMonitorSkylightTop")
    bm_ms.to_mesh(mms)
    bm_ms.free()
    mobj = bpy.data.objects.new("SwimMonitorSkylightTop", mms)
    bpy.context.collection.objects.link(mobj)
    mobj.data.materials.append(blue_glass)
    add_solidify(mobj, thickness=0.12)
    # Monitor steel trusses & ridge cap
    mon_ribs.beam((-mon_hw - 0.1, mon_y, 13.02), (mon_hw + 0.1, mon_y, 13.02), 0.26, 0.24)
    for i in range(9):
        rx = -mon_hw + (i * 2.0 * mon_hw) / 8.0
        mon_ribs.beam((rx, mon_y - mon_hd, z_roof + 1.26), (rx, mon_y, 13.00), 0.18, 0.22)
        mon_ribs.beam((rx, mon_y + mon_hd, z_roof + 1.26), (rx, mon_y, 13.00), 0.18, 0.22)
        mon_ribs.box_z(rx - 0.08, rx + 0.08, mon_y - mon_hd - 0.04, mon_y - mon_hd + 0.24, z_roof + 0.55, z_roof + 1.26)
        mon_ribs.box_z(rx - 0.08, rx + 0.08, mon_y + mon_hd - 0.24, mon_y + mon_hd + 0.04, z_roof + 0.55, z_roof + 1.26)
    mon_frame.finish(bevel=0.03, bevel_segs=1)
    mon_glass.finish()
    mon_ribs.finish()

    # Rooftop Pool-Dehumidification HVAC Units & Exhaust Fans
    hvac = MeshGroup("SwimRooftopHVAC", hvac_metal)
    hvac_dark = MeshGroup("SwimHVACVents", mullion_steel)
    # West & East large air-handling equipment boxes + duct manifolds
    for sx in (-1, 1):
        ux = sx * 18.2
        hvac.box_z(ux - 2.6, ux + 2.6, 5.2, 11.2, z_roof + 0.05, z_roof + 1.55)
        hvac.box_z(ux - 1.2, ux + 1.2, 2.2, 5.2, z_roof + 0.25, z_roof + 1.05)  # duct trunk
        hvac_dark.box_z(ux - 2.2, ux + 2.2, 11.15, 11.28, z_roof + 0.35, z_roof + 1.25)
        # Dual circular roof exhaust fan cowls
        for fy in (-6.5, -2.5):
            hvac.cyl(0.82, 0.72, 0.78, segs=16, loc=(ux, fy, z_roof + 0.44))
            hvac_dark.cyl(0.62, 0.62, 0.12, segs=16, loc=(ux, fy, z_roof + 0.84))
    hvac.finish(bevel=0.03, bevel_segs=1, smooth=True, edge_split=35.0)
    hvac_dark.finish(smooth=True, edge_split=35.0)

    export_landmark("mid_swim_hall_hero")


# ---------------------------------------------------------------------------
# 3. 中区 AI@USTC 山坡展馆 (mid_ai_pavilion_hero.glb) — NEW!
#    Match amap_mid_satellite.png + vr.shouxi360 real photos:
#    ~34m x 22m x 9.5m tall (+ -2.0m foundation skirt):
#    elevated modern 2F undulating light-stone & pale-blue glass curtain-wall
#    pavilion resting on round white cylindrical pilotis columns, overhanging
#    crisp off-white cantilevered roof canopy with dark charcoal roof deck &
#    rooftop skylight box, wide front terraced granite steps, PLUS foreground
#    curved white-grey stone monument wall backed by a bold royal-blue
#    (0x2358b8) ribbed arch!
# ---------------------------------------------------------------------------
def build_mid_ai_pavilion_hero():
    reset_scene()
    granite = make_mat("AI_GranitePlinth", hex_rgb(0xd6d2c9), roughness=0.76)
    granite_dark = make_mat("AI_GraniteTrim", hex_rgb(0x9a9891), roughness=0.80)
    white_pilotis = make_mat("AI_WhitePilotis", hex_rgb(0xf4f6f8), roughness=0.52)
    light_stone = make_mat("AI_UndulStone", hex_rgb(0xebe8e1), roughness=0.64)
    roof_white = make_mat("AI_RoofCanopy", hex_rgb(0xf6f7f9), roughness=0.52)
    roof_charcoal = make_mat("AI_RoofCharcoal", hex_rgb(0x3a424d), roughness=0.68)
    mullion_steel = make_mat("AI_AnodizedSteel", hex_rgb(0x465463), roughness=0.38, metallic=0.58)
    dark_backing = make_mat("AI_InnerShadow", hex_rgb(0x283a4a), roughness=0.84)
    pale_glass = make_mat("AI_CurtainGlass", hex_rgb(0x7db9db), roughness=0.14, alpha=0.64)
    mon_stone = make_mat("AI_MonumentWall", hex_rgb(0xe6e8ec), roughness=0.68)
    royal_blue = make_mat("AI_RoyalBlueArch", hex_rgb(0x2358b8), roughness=0.44, metallic=0.18)
    royal_blue_rib = make_mat("AI_RoyalBlueRib", hex_rgb(0x1a4494), roughness=0.40, metallic=0.25)
    emblem_silver = make_mat("AI_EmblemPlaque", hex_rgb(0xdde4ee), roughness=0.32, metallic=0.65)

    # Pavilion centered slightly back (+Y) so foreground curved monument wall + blue arch fit inside 22m depth!
    pav_y = 2.9  # Roof canopy Y: 2.9 - 8.1 = -5.2 to +11.0; monument ensemble Y: -8.2 to -11.0 -> total D = 22.0m!
    z_deck = 0.85
    z_2f = 4.25
    z_roof_bot = 8.15
    z_roof_top = 8.72

    # A. Sloped-Hill Granite Terrace Podium (-2.0m skirt) & Wide Front Terraced Granite Steps
    plinth = MeshGroup("AI_GraniteTerrace", granite)
    trim = MeshGroup("AI_StepCoping", granite_dark)
    # Main terrace podium beneath pavilion
    plinth.box_z(-16.2, 16.2, pav_y - 7.8, pav_y + 7.6, -2.00, z_deck)
    # Extended front courtyard deck connecting to the curved monument ensemble
    plinth.box_z(-12.8, 12.8, -10.8, pav_y - 7.8, -2.00, 0.05)
    # Wide front terraced granite steps (6 steps descending from Z=0.85 down to Z=0.05)
    step_w = 16.4
    for s in range(6):
        y_f = pav_y - 7.8 - (s + 1) * 0.44
        z_t = z_deck - (s + 1) * 0.13
        plinth.box_z(-step_w * 0.5, step_w * 0.5, y_f, y_f + 0.48, -2.00 if s == 5 else z_t - 0.30, z_t)
    # Sleek granite cheek walls framing the wide steps
    for sx in (-1, 1):
        cx0 = sx * (step_w * 0.5 + 0.35)
        plinth.box_z(cx0 - 0.35, cx0 + 0.35, pav_y - 10.6, pav_y - 7.7, -2.00, z_deck + 0.25)
        trim.box_z(cx0 - 0.42, cx0 + 0.42, pav_y - 10.65, pav_y - 7.65, z_deck + 0.25, z_deck + 0.34)
    plinth.finish(bevel=0.035, bevel_segs=1)
    trim.finish(bevel=0.02, bevel_segs=1)

    # B. Round White Cylindrical Pilotis Columns (1F Open Airy Colonnade!) + Recessed 1F Glazed Lobby
    pilotis = MeshGroup("AI_PilotisColumns", white_pilotis)
    col_xs = [-13.2, -7.9, -2.6, 2.6, 7.9, 13.2]
    col_ys = [pav_y - 5.2, pav_y + 5.2]
    for cx in col_xs:
        for cy in col_ys:
            pilotis.cyl(0.36, 0.34, z_2f - z_deck + 0.15, segs=20, loc=(cx, cy, (z_deck + z_2f) * 0.5))
            # Crisp base collar & top capital ring
            pilotis.cyl(0.46, 0.42, 0.18, segs=20, loc=(cx, cy, z_deck + 0.09))
            pilotis.cyl(0.42, 0.52, 0.22, segs=20, loc=(cx, cy, z_2f - 0.08))
    pilotis.finish(smooth=True, edge_split=35.0)

    # Recessed 1F reception glass box inside pilotis colonnade
    lobby_back = MeshGroup("AI_LobbyShadow", dark_backing)
    lobby_glass = MeshGroup("AI_LobbyGlass", pale_glass)
    mullions = MeshGroup("AI_CurtainMullions", mullion_steel)
    lobby_back.box_z(-9.0, 9.0, pav_y - 3.6, pav_y + 3.6, z_deck, z_2f)
    lobby_glass.box_z(-9.25, 9.25, pav_y - 3.85, pav_y + 3.85, z_deck + 0.05, z_2f - 0.05)
    for i in range(9):
        mx = -9.1 + i * (18.2 / 8.0)
        for sy in (-3.88, 3.88):
            mullions.box_z(mx - 0.06, mx + 0.06, pav_y + sy - 0.08, pav_y + sy + 0.08, z_deck, z_2f)
    # 1F entrance glass doors
    mullions.box_z(-2.2, 2.2, pav_y - 3.96, pav_y - 3.80, z_deck + 2.45, z_deck + 2.60)
    lobby_back.finish()
    lobby_glass.finish()

    # C. Elevated Modern 2F Undulating Light-Stone & Pale-Blue Glass Curtain-Wall Pavilion
    pts_slab = rounded_rect_pts(31.8, 13.8, r=2.6, corner_segs=7, cx=0.0, cy=pav_y, wave_amp=0.48, wave_freq=1.5)
    pts_glass = rounded_rect_pts(29.2, 11.4, r=2.1, corner_segs=7, cx=0.0, cy=pav_y, wave_amp=0.38, wave_freq=1.5)
    pts_core = rounded_rect_pts(27.8, 10.0, r=1.8, corner_segs=6, cx=0.0, cy=pav_y, wave_amp=0.25, wave_freq=1.5)
    pts_rail = rounded_rect_pts(31.3, 13.3, r=2.45, corner_segs=7, cx=0.0, cy=pav_y, wave_amp=0.45, wave_freq=1.5)

    stone_2f = MeshGroup("AI_UndulatingStone2F", light_stone)
    # 2F cantilevered undulating floor slab
    stone_2f.prism_2d(pts_slab, z_2f, z_2f + 0.56)
    # Sculpted upper undulating stone frieze band right under the roof canopy
    stone_2f.prism_2d(pts_slab, z_roof_bot - 0.42, z_roof_bot)
    stone_2f.finish(bevel=0.0, smooth=True, edge_split=34.0)

    # Recessed shadow core inside 2F pavilion so glass has real architectural depth
    core_2f = MeshGroup("AI_Core2FShadow", dark_backing)
    core_2f.prism_2d(pts_core, z_2f + 0.56, z_roof_bot - 0.42)
    core_2f.finish(smooth=True, edge_split=36.0)

    # Continuous wrap-around undulating pale-blue 2F glass curtain wall + perimeter glass balcony balustrade
    build_curved_ribbon_band("AI_Curved2FGlass", pts_glass, z_2f + 0.54, z_roof_bot - 0.40, 0.16, pale_glass, smooth=True)
    build_curved_ribbon_band("AI_BalconyGlassRail", pts_rail, z_2f + 0.56, z_2f + 1.56, 0.08, pale_glass, smooth=True)
    build_curved_ribbon_band("AI_BalconyHandrail", pts_rail, z_2f + 1.56, z_2f + 1.64, 0.10, mullion_steel, smooth=True)

    # Vertical mullions & crisp white vertical architectural sunshade fins around the undulating 2F facade
    fins_2f = MeshGroup("AI_FacadeFins2F", light_stone)
    n_gl = len(pts_glass)
    for i in range(0, n_gl, 2):
        px, py = pts_glass[i]
        mullions.box_z(px - 0.07, px + 0.07, py - 0.07, py + 0.07, z_2f + 0.54, z_roof_bot - 0.40)
    # Expressive angled shading fins on East & West flanks
    for sx in (-1, 1):
        for iy in range(-3, 4):
            fy = pav_y + iy * 1.45
            fins_2f.box((0.55, 0.16, z_roof_bot - z_2f - 0.96), loc=(sx * 14.95, fy, (z_2f + z_roof_bot) * 0.5), rot=(0, 0, sx * 0.25))
    mullions.finish(bevel=0.01, bevel_segs=1)
    fins_2f.finish(bevel=0.02, bevel_segs=1)

    # D. Overhanging Crisp Off-White Cantilevered Roof Canopy + Dark Charcoal Roof Deck + Skylight Box
    pts_roof_outer = rounded_rect_pts(34.0, 16.2, r=3.0, corner_segs=8, cx=0.0, cy=pav_y, wave_amp=0.35, wave_freq=1.5)
    pts_roof_inner = rounded_rect_pts(32.0, 14.2, r=2.5, corner_segs=8, cx=0.0, cy=pav_y, wave_amp=0.30, wave_freq=1.5)
    roof_canopy = MeshGroup("AI_CantileverRoof", roof_white)
    roof_canopy.prism_2d(pts_roof_outer, z_roof_bot, z_roof_top)
    roof_canopy.finish(smooth=True, edge_split=34.0)

    # Recessed dark charcoal roof membrane deck
    roof_deck = MeshGroup("AI_RoofDeckCharcoal", roof_charcoal)
    roof_deck.prism_2d(pts_roof_inner, z_roof_top - 0.02, z_roof_top + 0.08)
    roof_deck.finish(smooth=True, edge_split=36.0)

    # Rooftop skylight box (11.6m x 5.4m, rising cleanly to Z=9.50m!)
    sky_frame = MeshGroup("AI_RoofLanternFrame", roof_white)
    sky_glass = MeshGroup("AI_RoofSkylightGlass", pale_glass)
    sky_steel = MeshGroup("AI_RoofLanternSteel", mullion_steel)
    sky_frame.box_z(-5.8, 5.8, pav_y - 2.7, pav_y + 2.7, z_roof_top, z_roof_top + 0.35)
    sky_glass.box_z(-5.5, 5.5, pav_y - 2.4, pav_y + 2.4, z_roof_top + 0.35, 9.44)
    # Crisp overhanging top cap ribs over skylight box
    sky_steel.box_z(-5.7, 5.7, pav_y - 2.6, pav_y - 2.45, 9.38, 9.50)
    sky_steel.box_z(-5.7, 5.7, pav_y + 2.45, pav_y + 2.6, 9.38, 9.50)
    for i in range(7):
        rx = -5.5 + i * (11.0 / 6.0)
        sky_steel.box_z(rx - 0.09, rx + 0.09, pav_y - 2.55, pav_y + 2.55, z_roof_top + 0.35, 9.50)
    sky_frame.finish(bevel=0.03, bevel_segs=1)
    sky_glass.finish()
    sky_steel.finish()

    # E. Foreground Curved White-Grey Stone Monument Wall Backed by Bold Royal-Blue (0x2358b8) Ribbed Arch!
    # Curved monument wall: concave arc centered at Y=-10.2, welcoming visitors from -Y!
    wall_segs = 20
    arc_cx, arc_cy = 0.0, -2.6  # Center of curvature behind the wall
    arc_r = 7.8                 # Wall sits around Y = -10.4 (center) to -9.3 (tips), span ~10.8m!
    half_ang = 0.68             # ~78 deg gentle sweep

    def build_curved_wall_mesh(name, r_in, r_out, z0, z1, a_half, mat):
        bm = bmesh.new()
        ob, ot, ib, it_v = [], [], [], []
        for i in range(wall_segs + 1):
            ang = -math.pi * 0.5 - a_half + (2.0 * a_half * i / wall_segs)
            ca, sa = math.cos(ang), math.sin(ang)
            ob.append(bm.verts.new((arc_cx + ca * r_out, arc_cy + sa * r_out, z0)))
            ot.append(bm.verts.new((arc_cx + ca * r_out, arc_cy + sa * r_out, z1)))
            ib.append(bm.verts.new((arc_cx + ca * r_in, arc_cy + sa * r_in, z0)))
            it_v.append(bm.verts.new((arc_cx + ca * r_in, arc_cy + sa * r_in, z1)))
        for i in range(wall_segs):
            bm.faces.new((ob[i], ob[i + 1], ot[i + 1], ot[i]))
            bm.faces.new((ib[i + 1], ib[i], it_v[i], it_v[i + 1]))
            bm.faces.new((ot[i], ot[i + 1], it_v[i + 1], it_v[i]))
            bm.faces.new((ib[i], ib[i + 1], ob[i + 1], ob[i]))
        # End caps
        bm.faces.new((ib[0], ob[0], ot[0], it_v[0]))
        bm.faces.new((ob[-1], ib[-1], it_v[-1], ot[-1]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.normal_update()
        mesh = bpy.data.meshes.new(name)
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        obj.data.materials.append(mat)
        set_smooth(obj, True)
        add_edge_split(obj, 36.0)
        return obj

    # Monument stepped plinth (grounded to -2.0m!) + main curved white-grey stone wall + brushed-metal AI@USTC accent bar
    build_curved_wall_mesh("AI_MonumentPlinth", arc_r - 0.55, arc_r + 0.55, -2.00, 0.42, half_ang + 0.04, granite_dark)
    build_curved_wall_mesh("AI_MonumentStoneWall", arc_r - 0.34, arc_r + 0.34, 0.42, 2.72, half_ang, mon_stone)
    build_curved_wall_mesh("AI_MonumentCap", arc_r - 0.40, arc_r + 0.40, 2.72, 2.86, half_ang + 0.01, white_pilotis)
    # Sleek royal-blue & brushed-silver graphic accent band on front of curved monument wall
    build_curved_wall_mesh("AI_MonumentAccentBlue", arc_r + 0.34, arc_r + 0.42, 1.38, 1.54, half_ang * 0.72, royal_blue)
    build_curved_wall_mesh("AI_MonumentPlaqueSilver", arc_r + 0.34, arc_r + 0.44, 1.62, 2.18, half_ang * 0.58, emblem_silver)

    # Bold Royal-Blue (0x2358b8) Ribbed Arch rising right behind the curved monument wall!
    arch_y = -8.85
    arch_rx = 6.25   # Total arch span 12.5m framing the monument wall!
    arch_rz = 5.75   # Arch crest rises cleanly to Z = 6.15m!
    arch_z0 = 0.40
    arch_depth = 1.65
    arch_thick = 0.48
    arch_segs = 28

    bm_arch = bmesh.new()
    f_in, f_out, b_in, b_out = [], [], [], []
    for i in range(arch_segs + 1):
        th = math.pi * (i / arch_segs)  # 0 (right foot) to pi (left foot)
        ct, st = math.cos(th), math.sin(th)
        # Slightly sweeping arch profile
        xi = ct * (arch_rx - arch_thick)
        zi = arch_z0 + st * (arch_rz - arch_thick)
        xo = ct * (arch_rx + arch_thick * 0.35)
        zo = arch_z0 + st * (arch_rz + arch_thick * 0.35)
        f_in.append(bm_arch.verts.new((xi, arch_y - arch_depth * 0.5, zi)))
        f_out.append(bm_arch.verts.new((xo, arch_y - arch_depth * 0.5, zo)))
        b_in.append(bm_arch.verts.new((xi, arch_y + arch_depth * 0.5, zi)))
        b_out.append(bm_arch.verts.new((xo, arch_y + arch_depth * 0.5, zo)))
    for i in range(arch_segs):
        bm_arch.faces.new((f_out[i], f_out[i + 1], b_out[i + 1], b_out[i]))
        bm_arch.faces.new((b_in[i], b_in[i + 1], f_in[i + 1], f_in[i]))
        bm_arch.faces.new((f_in[i], f_in[i + 1], f_out[i + 1], f_out[i]))
        bm_arch.faces.new((b_out[i], b_out[i + 1], b_in[i + 1], b_in[i]))
    bm_arch.faces.new((f_in[0], f_out[0], b_out[0], b_in[0]))
    bm_arch.faces.new((b_in[-1], b_out[-1], f_out[-1], f_in[-1]))
    bmesh.ops.recalc_face_normals(bm_arch, faces=bm_arch.faces)
    bm_arch.normal_update()
    march = bpy.data.meshes.new("AI_RoyalBlueArchShell")
    bm_arch.to_mesh(march)
    bm_arch.free()
    aobj = bpy.data.objects.new("AI_RoyalBlueArchShell", march)
    bpy.context.collection.objects.link(aobj)
    aobj.data.materials.append(royal_blue)
    set_smooth(aobj, True)
    add_edge_split(aobj, 36.0)

    # 13 Crisp Radiating Structural Royal-Blue Arch Ribs + Steel Anchors!
    arch_ribs = MeshGroup("AI_RoyalBlueArchRibs", royal_blue_rib)
    arch_shoes = MeshGroup("AI_ArchFootShoes", mullion_steel)
    for k in range(13):
        th = math.pi * (0.04 + 0.92 * k / 12.0)
        ct, st = math.cos(th), math.sin(th)
        p_mid = Vector((ct * arch_rx, arch_y, arch_z0 + st * arch_rz))
        # Normal pointing outward along ellipse
        nrm = Vector((ct / arch_rx, 0.0, st / arch_rz)).normalized()
        rot_y = math.atan2(nrm.x, nrm.z)
        arch_ribs.box((0.26, arch_depth + 0.38, arch_thick + 0.44), loc=p_mid, rot=(0.0, rot_y, 0.0))
    # Twin arch footing pedestals anchored cleanly to the courtyard slab
    for sx in (-1, 1):
        arch_shoes.box_z(sx * arch_rx - 0.72, sx * arch_rx + 0.72, arch_y - arch_depth * 0.58, arch_y + arch_depth * 0.58, 0.0, arch_z0 + 0.15)
    arch_ribs.finish(bevel=0.025, bevel_segs=1)
    arch_shoes.finish(bevel=0.03, bevel_segs=1)

    export_landmark("mid_ai_pavilion_hero")


# ---------------------------------------------------------------------------
# 4. 东区老图书馆 (east_old_library_hero.glb) — NEW!
#    Match amap_east_south_satellite.png (south of Guo Moruo Plaza):
#    ~108m x 34m x 18m tall (+ -2.0m foundation skirt):
#    classic symmetrical E-W modernist academic wings (4F) flanking a wider
#    stepped central tower block (5F-6F), warm cream-beige stone cladding
#    (0xeae0cc) with crisp horizontal floor ledges, deeply recessed dark-framed
#    window bays, ceremonial front granite staircase + covered columned portico
#    facing North (+Y), and solid light-grey flat roof with parapet & rooftop
#    mechanical penthouse.
# ---------------------------------------------------------------------------
def build_east_old_library_hero():
    reset_scene()
    cream_stone = make_mat("OldLibCreamStone", hex_rgb(0xeae0cc), roughness=0.72)
    cream_trim = make_mat("OldLibLedgeCream", hex_rgb(0xf4eee2), roughness=0.66)
    plinth_granite = make_mat("OldLibPlinthStone", hex_rgb(0xd4cdc0), roughness=0.78)
    frame_bronze = make_mat("OldLibFrameDark", hex_rgb(0x3a424c), roughness=0.46, metallic=0.45)
    dark_backing = make_mat("OldLibInnerShadow", hex_rgb(0x23303b), roughness=0.86)
    bay_glass = make_mat("OldLibBayGlass", hex_rgb(0x4d7a96), roughness=0.14, alpha=0.68)
    roof_grey = make_mat("OldLibRoofGrey", hex_rgb(0xbec4cc), roughness=0.74)
    coping_slate = make_mat("OldLibCopingSlate", hex_rgb(0x5b6470), roughness=0.58)
    door_wood = make_mat("OldLibPortalWood", hex_rgb(0x7a4834), roughness=0.58)

    # Dimensions: Total W = 108.0m (-54..+54), D = 34.0m (-15.0..+19.0), H = 18.0m!
    wing_hw = 53.8     # Wings span X: -53.8..-18.6 and +18.6..+53.8
    wing_hd = 11.4     # Wing depth = 22.8m
    cen_hw = 19.2      # Wider stepped central tower block: 38.4m x 26.8m!
    cen_hd = 13.4

    z_base = 1.00      # Raised ceremonial granite plinth
    fl_h = 3.35
    z_wing_roof = z_base + 4 * fl_h   # 14.40m (4F)
    z_cen_5f = z_base + 4.65 * fl_h   # 16.58m (5F main central tower)
    z_attic = 17.55                   # Stepped 6F attic clerestory

    # A. -2.0m Granite Foundation Plinth + Ceremonial North (+Y) Granite Staircase + South Rear Porch
    plinth = MeshGroup("OldLibPlinthAndSteps", plinth_granite)
    # Grounded plinth skirt under wings & central tower
    plinth.box_z(-wing_hw - 0.2, wing_hw + 0.2, -wing_hd - 0.3, wing_hd + 0.3, -2.00, z_base)
    plinth.box_z(-cen_hw - 0.3, cen_hw + 0.3, -cen_hd - 0.3, cen_hd + 0.3, -2.00, z_base)
    # North (+Y) covered portico landing terrace
    port_hw = 11.2
    y_port_outer = cen_hd + 3.6  # +17.0m
    plinth.box_z(-port_hw - 0.4, port_hw + 0.4, cen_hd, y_port_outer, -2.00, z_base)
    # Ceremonial North (+Y) front granite staircase (6 crisp wide steps descending North to Y=+19.0m!)
    for s in range(6):
        y0 = y_port_outer + s * 0.34
        y1 = y0 + 0.38
        zt = z_base - (s + 1) * (z_base / 6.0)
        plinth.box_z(-10.2 - s * 0.15, 10.2 + s * 0.15, y0, y1, -2.00 if s == 5 else zt - 0.35, zt)
    # Flanking solid granite cheek-walls & entrance pedestals on North steps
    for sx in (-1, 1):
        cx = sx * 10.75
        plinth.box_z(cx - 0.55, cx + 0.55, y_port_outer - 0.2, y_port_outer + 2.04, -2.00, z_base + 0.35)
    # South (-Y) secondary academic entrance porch & steps (reaches Y=-15.0m -> total D = 34.0m!)
    plinth.box_z(-7.8, 7.8, -cen_hd - 0.9, -cen_hd, -2.00, z_base)
    for s in range(3):
        plinth.box_z(-6.5, 6.5, -cen_hd - 1.25 - s * 0.25, -cen_hd - 0.90 - s * 0.25, -2.00 if s == 2 else 0.0, z_base - (s + 1) * 0.30)
    plinth.finish(bevel=0.04, bevel_segs=1)

    # B. Main Symmetrical E-W Cream-Beige Academic Wings (4F) + Wider Stepped Central Tower (5F-6F)
    walls = MeshGroup("OldLibCreamWalls", cream_stone)
    # E & W 4F wings
    walls.box_z(-wing_hw, -cen_hw + 0.2, -wing_hd, wing_hd, z_base, z_wing_roof)
    walls.box_z(cen_hw - 0.2, wing_hw, -wing_hd, wing_hd, z_base, z_wing_roof)
    # Central wider stepped 5F tower block
    walls.box_z(-cen_hw, cen_hw, -cen_hd, cen_hd, z_base, z_cen_5f)
    # Central 6F stepped upper clerestory attic block
    walls.box_z(-12.2, 12.2, -9.8, 9.8, z_cen_5f, z_attic)
    # 4-sided stone parapets on wings & central tower
    p_h = 0.85
    for sx_a, sx_b in ((-wing_hw, -cen_hw), (cen_hw, wing_hw)):
        walls.box_z(sx_a, sx_b, -wing_hd, -wing_hd + 0.55, z_wing_roof, z_wing_roof + p_h)
        walls.box_z(sx_a, sx_b, wing_hd - 0.55, wing_hd, z_wing_roof, z_wing_roof + p_h)
    walls.box_z(-wing_hw, -wing_hw + 0.55, -wing_hd + 0.55, wing_hd - 0.55, z_wing_roof, z_wing_roof + p_h)
    walls.box_z(wing_hw - 0.55, wing_hw, -wing_hd + 0.55, wing_hd - 0.55, z_wing_roof, z_wing_roof + p_h)
    # Central 5F parapet
    walls.box_z(-cen_hw, cen_hw, -cen_hd, -cen_hd + 0.55, z_cen_5f, z_cen_5f + p_h)
    walls.box_z(-cen_hw, cen_hw, cen_hd - 0.55, cen_hd, z_cen_5f, z_cen_5f + p_h)
    walls.box_z(-cen_hw, -cen_hw + 0.55, -cen_hd + 0.55, cen_hd - 0.55, z_cen_5f, z_cen_5f + p_h)
    walls.box_z(cen_hw - 0.55, cen_hw, -cen_hd + 0.55, cen_hd - 0.55, z_cen_5f, z_cen_5f + p_h)
    walls.finish(bevel=0.06, bevel_segs=1)

    # C. Crisp Horizontal Floor Ledges, Cornices, Classical Pilasters & Covered North Columned Portico
    ledges = MeshGroup("OldLibLedgesAndPilasters", cream_trim)
    # Horizontal floor ledges wrapping all 4 floors of wings
    for fl in range(1, 5):
        fz = z_base + fl * fl_h
        ledge_h = 0.42 if fl == 4 else 0.28
        ledge_out = 0.52 if fl == 4 else 0.30
        ledges.box_z(-wing_hw - ledge_out, -cen_hw + 0.1, -wing_hd - ledge_out, wing_hd + ledge_out, fz - ledge_h * 0.5, fz + ledge_h * 0.5)
        ledges.box_z(cen_hw - 0.1, wing_hw + ledge_out, -wing_hd - ledge_out, wing_hd + ledge_out, fz - ledge_h * 0.5, fz + ledge_h * 0.5)
    # Horizontal ledges wrapping the central 5F tower block
    for fz, lh, lo in [(z_base + fl_h, 0.30, 0.34), (z_base + 2 * fl_h, 0.30, 0.34), (z_base + 3 * fl_h, 0.30, 0.34), (z_base + 4 * fl_h, 0.34, 0.40), (z_cen_5f, 0.54, 0.62)]:
        ledges.box_z(-cen_hw - lo, cen_hw + lo, -cen_hd - lo, cen_hd + lo, fz - lh * 0.5, fz + lh * 0.5)
    # 6F attic cornice
    ledges.box_z(-12.6, 12.6, -10.2, 10.2, z_attic - 0.24, z_attic + 0.22)

    # Vertical architectural pilasters dividing bays on wings & central tower (North & South)
    for wing_sign in (-1, 1):
        for i in range(9):
            px = wing_sign * (20.4 + i * 4.05)
            for sy in (-1, 1):
                ledges.box_z(px - 0.28, px + 0.28, sy * (wing_hd - 0.05), sy * (wing_hd + 0.32), z_base, z_wing_roof)
    # Monumental vertical pilasters on Central Tower (7 tall fluted square piers on North & South)
    for i in range(7):
        px = -16.8 + i * 5.6
        for sy in (-1, 1):
            ledges.box_z(px - 0.44, px + 0.44, sy * (cen_hd - 0.05), sy * (cen_hd + 0.46), z_base, z_cen_5f)

    # Covered Columned Portico on North (+Y) facing Guo Moruo Plaza!
    z_port_eave = z_base + 5.20  # Double-height ceremonial entrance portico!
    ledges.box_z(-port_hw - 0.4, port_hw + 0.4, cen_hd - 0.2, y_port_outer + 0.35, z_port_eave, z_port_eave + 0.78)
    # Upper portico balcony stone parapet rail
    ledges.box_z(-port_hw - 0.2, port_hw + 0.2, y_port_outer - 0.12, y_port_outer + 0.22, z_port_eave + 0.78, z_port_eave + 1.55)
    ledges.box_z(-port_hw - 0.2, -port_hw + 0.18, cen_hd, y_port_outer, z_port_eave + 0.78, z_port_eave + 1.55)
    ledges.box_z(port_hw - 0.18, port_hw + 0.2, cen_hd, y_port_outer, z_port_eave + 0.78, z_port_eave + 1.55)
    # South rear entrance flat canopy
    ledges.box_z(-7.6, 7.6, -cen_hd - 2.6, -cen_hd + 0.1, z_base + 3.6, z_base + 4.05)
    ledges.finish(bevel=0.035, bevel_segs=1)

    # 6 Stately Round Cream-Stone Portico Columns facing North (+Y)!
    port_cols = MeshGroup("OldLibPorticoColumns", cream_trim)
    for i in range(6):
        cx = -9.5 + i * 3.8
        cy = y_port_outer - 0.55
        port_cols.cyl(0.42, 0.37, z_port_eave - z_base - 0.45, segs=20, loc=(cx, cy, z_base + (z_port_eave - z_base) * 0.5))
        port_cols.box_z(cx - 0.55, cx + 0.55, cy - 0.55, cy + 0.55, z_base, z_base + 0.38)
        port_cols.box_z(cx - 0.54, cx + 0.54, cy - 0.54, cy + 0.54, z_port_eave - 0.32, z_port_eave)
    # 2 slender square columns for South rear canopy
    for sx in (-6.2, 6.2):
        port_cols.box_z(sx - 0.28, sx + 0.28, -cen_hd - 2.2, -cen_hd - 1.65, z_base, z_base + 3.6)
    port_cols.finish(smooth=True, edge_split=34.0)

    # D. Deeply Recessed Dark-Framed Window Bays (Wings + Central Tower + End Walls + North Entrance Doors)
    backing = MeshGroup("OldLibBayShadow", dark_backing)
    glass = MeshGroup("OldLibBayGlazing", bay_glass)
    frames = MeshGroup("OldLibDarkFrames", frame_bronze)
    sills = MeshGroup("OldLibBaySills", cream_trim)
    doors = MeshGroup("OldLibPortalDoors", door_wood)

    def add_recessed_bay(cx, face_y, sign_y, cz, bw, bh, panes=3):
        """Creates a deeply recessed multi-pane dark-framed window bay with sill & shadow reveal."""
        # Outer dark frame surround projecting proud slightly + recessed shadow backing & glass
        y_surf = face_y
        y_gl = face_y + sign_y * 0.04
        y_bk = face_y - sign_y * 0.05
        y_fr_out = face_y + sign_y * 0.14
        backing.box_z(cx - bw * 0.5, cx + bw * 0.5, min(y_bk, y_gl), max(y_bk, y_gl), cz - bh * 0.5, cz + bh * 0.5)
        glass.box_z(cx - bw * 0.48, cx + bw * 0.48, min(y_gl, y_gl + sign_y * 0.06), max(y_gl, y_gl + sign_y * 0.06), cz - bh * 0.48, cz + bh * 0.48)
        # Perimeter dark frame & interior mullions
        frames.box_z(cx - bw * 0.52, cx + bw * 0.52, min(y_surf, y_fr_out), max(y_surf, y_fr_out), cz + bh * 0.45, cz + bh * 0.54)
        frames.box_z(cx - bw * 0.52, cx + bw * 0.52, min(y_surf, y_fr_out), max(y_surf, y_fr_out), cz - bh * 0.54, cz - bh * 0.45)
        for p in range(panes + 1):
            mx = cx - bw * 0.50 + (p * bw) / panes
            mw = 0.11 if (p == 0 or p == panes) else 0.065
            frames.box_z(mx - mw, mx + mw, min(y_surf, y_fr_out), max(y_surf, y_fr_out), cz - bh * 0.50, cz + bh * 0.50)
        # Horizontal transom bar
        frames.box_z(cx - bw * 0.50, cx + bw * 0.50, min(y_surf, y_fr_out), max(y_surf, y_fr_out), cz + bh * 0.18, cz + bh * 0.24)
        # Crisp projecting stone sill
        sills.box_z(cx - bw * 0.56, cx + bw * 0.56, min(y_surf, face_y + sign_y * 0.28), max(y_surf, face_y + sign_y * 0.28), cz - bh * 0.58, cz - bh * 0.46)

    # Wing bays (8 bays per wing x 4 floors x North/South)
    for wing_sign in (-1, 1):
        for i in range(8):
            bx = wing_sign * (22.42 + i * 4.05)
            for fl in range(4):
                bz = z_base + fl * fl_h + 1.72
                for sy in (-1, 1):
                    add_recessed_bay(bx, sy * wing_hd, sy, bz, 2.95, 1.98, panes=3)

    # Central 5F tower bays (6 wide bays x 5 floors on North & South; skip 1F center on North for ceremonial doors)
    for i in range(6):
        bx = -14.0 + i * 5.6
        for fl in range(5):
            bz = z_base + fl * fl_h + 1.75
            bh = 2.15 if fl < 4 else 1.75
            if fl == 4:
                bz = z_base + 4 * fl_h + 1.15
            for sy in (-1, 1):
                if sy == 1 and fl == 0 and abs(bx) < 8.6:
                    continue
                if sy == -1 and fl == 0 and abs(bx) < 3.5:
                    continue
                add_recessed_bay(bx, sy * cen_hd, sy, bz, 3.85, bh, panes=4)

    # East & West wing end-wall window bays (3 bays x 4 floors)
    for sx in (-1, 1):
        fx = sx * wing_hw
        for iy in (-6.8, 0.0, 6.8):
            for fl in range(4):
                bz = z_base + fl * fl_h + 1.72
                x_bk0, x_bk1 = (fx - 0.05, fx + 0.05) if sx > 0 else (fx - 0.05, fx + 0.05)
                x_gl0, x_gl1 = (fx + 0.04, fx + 0.10) if sx > 0 else (fx - 0.10, fx - 0.04)
                x_fr0, x_fr1 = (fx, fx + 0.15) if sx > 0 else (fx - 0.15, fx)
                backing.box_z(x_bk0, x_bk1, iy - 1.5, iy + 1.5, bz - 0.98, bz + 0.98)
                glass.box_z(x_gl0, x_gl1, iy - 1.46, iy + 1.46, bz - 0.94, bz + 0.94)
                frames.box_z(x_fr0, x_fr1, iy - 1.54, iy + 1.54, bz + 0.88, bz + 1.02)
                frames.box_z(x_fr0, x_fr1, iy - 1.54, iy + 1.54, bz - 1.02, bz - 0.88)
                for p in (-1.5, 0.0, 1.5):
                    frames.box_z(x_fr0, x_fr1, iy + p - 0.07, iy + p + 0.07, bz - 0.98, bz + 0.98)

    # Ceremonial North (+Y) sheltered wood-and-glass main library entrance portal
    doors.box_z(-7.2, 7.2, cen_hd - 0.15, cen_hd + 0.25, z_base, z_base + 4.3)
    glass.box_z(-6.4, 6.4, cen_hd + 0.12, cen_hd + 0.28, z_base + 0.35, z_base + 3.95)
    for dx in (-6.4, -3.2, 0.0, 3.2, 6.4):
        doors.box_z(dx - 0.14, dx + 0.14, cen_hd + 0.12, cen_hd + 0.34, z_base, z_base + 4.3)
    doors.box_z(-6.5, 6.5, cen_hd + 0.12, cen_hd + 0.34, z_base + 2.85, z_base + 3.05)

    backing.finish()
    glass.finish()
    frames.finish()
    sills.finish(bevel=0.02, bevel_segs=1)
    doors.finish(bevel=0.02, bevel_segs=1)

    # E. Solid Light-Grey Flat Roof + Parapet Coping + Rooftop Mechanical Penthouse (Peak Z = 18.0m!)
    roof = MeshGroup("OldLibFlatRoof", roof_grey)
    coping = MeshGroup("OldLibRoofCoping", coping_slate)
    pent = MeshGroup("OldLibMechPenthouse", cream_stone)

    # Solid flat roof slabs on both 4F wings + 5F central block + 6F attic
    roof.box_z(-wing_hw + 0.5, -cen_hw, -wing_hd + 0.5, wing_hd - 0.5, z_wing_roof - 0.15, z_wing_roof + 0.10)
    roof.box_z(cen_hw, wing_hw - 0.5, -wing_hd + 0.5, wing_hd - 0.5, z_wing_roof - 0.15, z_wing_roof + 0.10)
    roof.box_z(-cen_hw + 0.5, cen_hw - 0.5, -cen_hd + 0.5, cen_hd - 0.5, z_cen_5f - 0.15, z_cen_5f + 0.10)
    roof.box_z(-12.0, 12.0, -9.6, 9.6, z_attic - 0.1, z_attic + 0.06)

    # Dark slate parapet coping caps
    for sx_a, sx_b in ((-wing_hw - 0.08, -cen_hw), (cen_hw, wing_hw + 0.08)):
        coping.box_z(sx_a, sx_b, -wing_hd - 0.08, -wing_hd + 0.62, z_wing_roof + p_h, z_wing_roof + p_h + 0.14)
        coping.box_z(sx_a, sx_b, wing_hd - 0.62, wing_hd + 0.08, z_wing_roof + p_h, z_wing_roof + p_h + 0.14)
    coping.box_z(-wing_hw - 0.08, -wing_hw + 0.62, -wing_hd + 0.62, wing_hd - 0.62, z_wing_roof + p_h, z_wing_roof + p_h + 0.14)
    coping.box_z(wing_hw - 0.62, wing_hw + 0.08, -wing_hd + 0.62, wing_hd - 0.62, z_wing_roof + p_h, z_wing_roof + p_h + 0.14)
    coping.box_z(-cen_hw - 0.08, cen_hw + 0.08, -cen_hd - 0.08, -cen_hd + 0.62, z_cen_5f + p_h, z_cen_5f + p_h + 0.14)
    coping.box_z(-cen_hw - 0.08, cen_hw + 0.08, cen_hd - 0.62, cen_hd + 0.08, z_cen_5f + p_h, z_cen_5f + p_h + 0.14)
    coping.box_z(-cen_hw - 0.08, -cen_hw + 0.62, -cen_hd + 0.62, cen_hd - 0.62, z_cen_5f + p_h, z_cen_5f + p_h + 0.14)
    coping.box_z(cen_hw - 0.62, cen_hw + 0.08, -cen_hd + 0.62, cen_hd - 0.62, z_cen_5f + p_h, z_cen_5f + p_h + 0.14)

    # Central rooftop mechanical penthouse + stair bulkheads (peaking cleanly at Z = 18.0m!)
    pent.box_z(-6.8, 6.8, -4.4, 4.4, z_attic, 17.92)
    coping.box_z(-7.0, 7.0, -4.6, 4.6, 17.92, 18.06)
    # Louvered mechanical vents on penthouse
    for sy in (-4.46, 4.46):
        coping.box_z(-4.8, 4.8, sy - 0.08, sy + 0.08, z_attic + 0.15, 17.80)
    # Wing rooftop stair-access bulkheads
    for sx in (-36.0, 36.0):
        pent.box_z(sx - 3.2, sx + 3.2, -3.0, 3.0, z_wing_roof, z_wing_roof + 2.1)
        coping.box_z(sx - 3.4, sx + 3.4, -3.2, 3.2, z_wing_roof + 2.1, z_wing_roof + 2.24)

    roof.finish()
    coping.finish(bevel=0.02, bevel_segs=1)
    pent.finish(bevel=0.04, bevel_segs=1)

    export_landmark("east_old_library_hero")


# ---------------------------------------------------------------------------
# 5. 东区水上报告厅 (east_water_hall_hero.glb) — NEW!
#    Match vr.shouxi360 + amap_east_north_satellite.png:
#    ~32m x 28m x 10.5m tall (pilotis extending down to Z = -3.0m into lakebed!):
#    iconic pure-white (0xf3f5f8) modernist 2F rounded/cantilevered auditorium
#    box elevated ~2.6m over its reflecting pool on two rows of slender round
#    white concrete pilotis columns, wrap-around recessed cyan-blue ribbon
#    windows with vertical white fins, crisp overhanging roof eave with dark
#    slate top, and lakeside timber-railed approach bridge!
# ---------------------------------------------------------------------------
def build_east_water_hall_hero():
    reset_scene()
    # IMPORTANT: Never include 'water' in opaque material names (ModelLoader regex /water/i!)
    pure_white = make_mat("WH_PureWhiteConc", hex_rgb(0xf3f5f8), roughness=0.56)
    inner_white = make_mat("WH_InnerCoreWall", hex_rgb(0xe3e7ee), roughness=0.68)
    pile_grey = make_mat("WH_LakebedPileCap", hex_rgb(0xbcc2ca), roughness=0.80)
    slate_roof = make_mat("WH_SlateRoofTop", hex_rgb(0x3f4956), roughness=0.66)
    dark_steel = make_mat("WH_DarkSteelRail", hex_rgb(0x2f3742), roughness=0.38, metallic=0.62)
    dark_backing = make_mat("WH_InnerShadow", hex_rgb(0x213342), roughness=0.86)
    cyan_glass = make_mat("WH_CyanRibbonGlass", hex_rgb(0x5ca4c8), roughness=0.14, alpha=0.66)
    timber_deck = make_mat("WH_TimberDeck", hex_rgb(0xa87a52), roughness=0.70)
    timber_rail = make_mat("WH_TimberRail", hex_rgb(0x8c5e3a), roughness=0.64)

    # Auditorium centered slightly North (+Y) so bridge extends South (-Y) inside 32m x 28m footprint!
    hall_y = 3.2   # Roof eave Y: 3.2 - 10.7 = -7.5 to +13.9; bridge end Y = -14.1 -> total D = 28.0m!
    z_deck_bot = 2.60
    z_deck_top = 3.22
    z_roof_bot = 8.95
    z_roof_top = 9.60

    # A. Two Main Rows (+ Inner Support Row) of Slender Round White Concrete Pilotis Down to Z = -3.0m!
    pilotis = MeshGroup("WH_WhitePilotis", pure_white)
    pile_caps = MeshGroup("WH_LakebedFootings", pile_grey)
    col_xs = [-12.0, -7.2, -2.4, 2.4, 7.2, 12.0]
    for cy in (hall_y - 6.0, hall_y + 6.0):
        for cx in col_xs:
            # Slender round white concrete column from Z=-3.0m lakebed up to Z=+2.62m slab underside
            pilotis.cyl(0.32, 0.29, 5.62, segs=20, loc=(cx, cy, -0.19))
            # Subtle flared capital collar meeting underside beam
            pilotis.cyl(0.34, 0.44, 0.24, segs=20, loc=(cx, cy, z_deck_bot - 0.12))
            # Submerged lakebed footing collar at Z=-3.0..-2.55m
            pile_caps.cyl(0.56, 0.48, 0.45, segs=16, loc=(cx, cy, -2.775))
    # Inner structural row supporting the heavy auditorium core
    for cx in (-8.4, -2.8, 2.8, 8.4):
        pilotis.cyl(0.34, 0.31, 5.62, segs=20, loc=(cx, hall_y, -0.19))
        pile_caps.cyl(0.58, 0.50, 0.45, segs=16, loc=(cx, hall_y, -2.775))
    # Longitudinal & transverse underside concrete transfer beams (gives real structural gravity!)
    beams = MeshGroup("WH_UndersideBeams", pure_white)
    for cy in (hall_y - 6.0, hall_y, hall_y + 6.0):
        beams.box_z(-12.6, 12.6, cy - 0.34, cy + 0.34, z_deck_bot - 0.34, z_deck_bot + 0.04)
    for cx in col_xs:
        beams.box_z(cx - 0.28, cx + 0.28, hall_y - 6.5, hall_y + 6.5, z_deck_bot - 0.28, z_deck_bot + 0.04)
    pilotis.finish(smooth=True, edge_split=35.0)
    pile_caps.finish(smooth=True, edge_split=35.0)
    beams.finish(bevel=0.03, bevel_segs=1)

    # B. Pure-White Modernist 2F Rounded/Cantilevered Auditorium Box
    pts_deck = rounded_rect_pts(30.2, 19.6, r=2.5, corner_segs=8, cx=0.0, cy=hall_y)
    pts_rail = rounded_rect_pts(29.7, 19.1, r=2.35, corner_segs=8, cx=0.0, cy=hall_y)
    pts_glass = rounded_rect_pts(27.2, 16.4, r=2.0, corner_segs=8, cx=0.0, cy=hall_y)
    pts_core = rounded_rect_pts(25.6, 14.8, r=1.7, corner_segs=7, cx=0.0, cy=hall_y)
    pts_roof_eave = rounded_rect_pts(32.0, 21.4, r=2.9, corner_segs=8, cx=0.0, cy=hall_y)
    pts_roof_slate = rounded_rect_pts(30.2, 19.6, r=2.4, corner_segs=8, cx=0.0, cy=hall_y)

    slab = MeshGroup("WH_CantileverDeckSlab", pure_white)
    slab.prism_2d(pts_deck, z_deck_bot, z_deck_top)
    # Crisp pure-white mid-height architectural ribbon fascia dividing upper & lower glass bands
    slab.prism_2d(rounded_rect_pts(27.9, 17.1, r=2.1, corner_segs=8, cx=0.0, cy=hall_y), 5.95, 6.45)
    # Subtle pure-white upper frieze right beneath cantilevered roof overhang
    slab.prism_2d(rounded_rect_pts(27.8, 17.0, r=2.1, corner_segs=8, cx=0.0, cy=hall_y), z_roof_bot - 0.42, z_roof_bot)
    slab.finish(smooth=True, edge_split=34.0)

    # Inner acoustic lecture hall core wall (visible cleanly behind recessed cyan ribbon glazing)
    core = MeshGroup("WH_AuditoriumCore", inner_white)
    core.prism_2d(pts_core, z_deck_top, z_roof_bot - 0.40)
    core.finish(smooth=True, edge_split=36.0)

    # Dark interior window shadow strip right behind cyan glass
    build_curved_ribbon_band("WH_GlassShadowBand", rounded_rect_pts(26.8, 16.0, r=1.9, corner_segs=8, cx=0.0, cy=hall_y), z_deck_top + 0.08, z_roof_bot - 0.42, 0.16, dark_backing, smooth=True)

    # C. Wrap-Around Recessed Cyan-Blue Ribbon Windows + Vertical White Architectural Fins
    build_curved_ribbon_band("WH_LowerRibbonGlass", pts_glass, z_deck_top + 0.04, 5.96, 0.14, cyan_glass, smooth=True)
    build_curved_ribbon_band("WH_UpperRibbonGlass", pts_glass, 6.44, z_roof_bot - 0.40, 0.14, cyan_glass, smooth=True)

    # Vertical pure-white sun-shading fins + dark mullions wrapping all 4 facades & rounded corners!
    fins = MeshGroup("WH_VerticalWhiteFins", pure_white)
    mullions = MeshGroup("WH_SteelMullionsAndRails", dark_steel)

    # Straight sides (South, North, East, West) crisp fin rhythm
    for sy in (-1, 1):
        fy = hall_y + sy * 8.38
        for i in range(17):
            fx = -11.4 + i * (22.8 / 16.0)
            if sy == -1 and abs(fx) < 2.4:
                continue  # Keep main entrance doorway clear at bridge landing!
            fins.box_z(fx - 0.11, fx + 0.11, fy - 0.30, fy + 0.30, z_deck_top + 0.02, z_roof_bot - 0.02)
            mullions.box_z(fx - 0.05, fx + 0.05, hall_y + sy * 8.20 - 0.07, hall_y + sy * 8.20 + 0.07, z_deck_top + 0.02, z_roof_bot - 0.40)
    for sx in (-1, 1):
        fx = sx * 13.78
        for i in range(9):
            fy = hall_y - 6.0 + i * 1.50
            fins.box_z(fx - 0.30, fx + 0.30, fy - 0.11, fy + 0.11, z_deck_top + 0.02, z_roof_bot - 0.02)
            mullions.box_z(sx * 13.60 - 0.07, sx * 13.60 + 0.07, fy - 0.05, fy + 0.05, z_deck_top + 0.02, z_roof_bot - 0.40)

    # Corner radiating white fins around all 4 rounded corners!
    for sx, sy, a0 in [(1, 1, 0.0), (-1, 1, math.pi * 0.5), (-1, -1, math.pi), (1, -1, math.pi * 1.5)]:
        ccx = sx * (13.6 - 2.0)
        ccy = hall_y + sy * (8.2 - 2.0)
        for k in (1, 2, 3):
            ang = a0 + (k * math.pi * 0.5) / 4.0
            rx = ccx + math.cos(ang) * 2.18
            ry = ccy + math.sin(ang) * 2.18
            fins.box((0.58, 0.22, z_roof_bot - z_deck_top - 0.04), loc=(rx, ry, (z_deck_top + z_roof_bot) * 0.5), rot=(0, 0, ang))

    # Crisp thin dark-steel balcony perimeter railings (leaving bridge entry opening on South -Y clear!)
    n_r = len(pts_rail)
    for i in range(n_r):
        p0 = pts_rail[i]
        p1 = pts_rail[(i + 1) % n_r]
        mx = (p0[0] + p1[0]) * 0.5
        my = (p0[1] + p1[1]) * 0.5
        # Leave 5.2m wide bridge entry gap on South edge clear!
        if my < hall_y - 8.5 and abs(mx) < 2.65:
            continue
        for rz in (z_deck_top + 0.38, z_deck_top + 0.72, z_deck_top + 1.08):
            mullions.beam((p0[0], p0[1], rz), (p1[0], p1[1], rz), width=0.06, height=0.06)
        if i % 2 == 0:
            mullions.box_z(p0[0] - 0.035, p0[0] + 0.035, p0[1] - 0.035, p0[1] + 0.035, z_deck_top, z_deck_top + 1.10)

    fins.finish(bevel=0.02, bevel_segs=1)
    mullions.finish(bevel=0.01, bevel_segs=1)

    # D. Crisp Overhanging Modernist Roof Eave (Pure White) with Dark Slate Top + Low Clerestory Monitor (Z=10.5m!)
    roof_eave = MeshGroup("WH_OverhangingRoofEave", pure_white)
    roof_eave.prism_2d(pts_roof_eave, z_roof_bot, z_roof_top)
    roof_eave.finish(smooth=True, edge_split=34.0)

    roof_top = MeshGroup("WH_SlateRoofDeck", slate_roof)
    roof_top.prism_2d(pts_roof_slate, z_roof_top - 0.02, z_roof_top + 0.08)
    # Low modernist rooftop clerestory monitor / acoustic penthouse (peaking at Z=10.5m)
    roof_top.box_z(-9.2, 9.2, hall_y - 4.2, hall_y + 4.2, z_roof_top + 0.06, 10.50)
    roof_top.finish(bevel=0.03, bevel_segs=1, smooth=True, edge_split=34.0)

    mon_trim = MeshGroup("WH_RoofMonitorCap", pure_white)
    mon_trim.box_z(-9.6, 9.6, hall_y - 4.6, hall_y + 4.6, 10.22, 10.52)
    mon_trim.finish(bevel=0.03, bevel_segs=1)

    # E. Lakeside Timber-Railed Approach Bridge extending South (-Y) from Y=-6.6m to Y=-14.1m!
    br_y0 = hall_y - 9.8   # -6.6m (meets cantilevered deck smoothly)
    br_y1 = -14.1          # Lakeside bank landing (total D = 13.9 - (-14.1) = 28.0m!)
    br_z0 = z_deck_top - 0.06  # 3.16m at auditorium deck
    br_z1 = 0.55               # 0.55m at lakeside stone bank
    br_hw = 2.65               # 5.3m wide graceful timber walkway

    br_steel = MeshGroup("WH_BridgeStringers", dark_steel)
    br_deck = MeshGroup("WH_BridgeTimberDeck", timber_deck)
    br_rails = MeshGroup("WH_BridgeTimberRails", timber_rail)
    br_piers = MeshGroup("WH_BridgeLakePiers", pure_white)

    # Twin longitudinal steel stringer girders sloping gently from lakeside up to cantilevered deck
    for sx in (-br_hw + 0.35, br_hw - 0.35):
        br_steel.beam((sx, br_y0, br_z0 - 0.24), (sx, br_y1, br_z1 - 0.24), width=0.28, height=0.38)
    # Bridge lakebed piers extending down to Z=-3.0m
    for frac in (0.38, 0.78):
        py = br_y0 + (br_y1 - br_y0) * frac
        pz = br_z0 + (br_z1 - br_z0) * frac - 0.32
        for sx in (-br_hw + 0.55, br_hw - 0.55):
            br_piers.cyl(0.24, 0.22, pz - (-3.0), segs=16, loc=(sx, py, (pz - 3.0) * 0.5))
    # Lakeside stone abutment footing (keeps total Y span cleanly 28.0m!)
    br_piers.box_z(-br_hw - 0.2, br_hw + 0.2, br_y1, br_y1 + 0.65, -3.0, br_z1)

    # Individual timber deck planks & slight stair-ramp treads along the approach bridge
    n_planks = 24
    for i in range(n_planks):
        t0 = i / n_planks
        t1 = (i + 0.86) / n_planks
        tm = (t0 + t1) * 0.5
        py = br_y0 + (br_y1 - br_y0) * tm
        pz = br_z0 + (br_z1 - br_z0) * tm
        plank_len = abs(br_y1 - br_y0) * (0.86 / n_planks)
        slope = math.atan2(br_z0 - br_z1, br_y0 - br_y1)
        br_deck.box((br_hw * 2.0, plank_len, 0.12), loc=(0.0, py, pz), rot=(slope, 0.0, 0.0))

    # Timber top handrails, steel vertical posts & horizontal stainless cable rails along both bridge edges
    for sx in (-br_hw + 0.08, br_hw - 0.08):
        br_rails.beam((sx, br_y0, br_z0 + 1.06), (sx, br_y1, br_z1 + 1.06), width=0.14, height=0.10)
        for rz_off in (0.34, 0.62, 0.86):
            br_steel.beam((sx, br_y0, br_z0 + rz_off), (sx, br_y1, br_z1 + rz_off), width=0.035, height=0.035)
        for k in range(7):
            frac = k / 6.0
            py = br_y0 + (br_y1 - br_y0) * frac
            pz = br_z0 + (br_z1 - br_z0) * frac
            br_steel.box_z(sx - 0.045, sx + 0.045, py - 0.045, py + 0.045, pz - 0.04, pz + 1.06)

    br_steel.finish(bevel=0.01, bevel_segs=1)
    br_deck.finish(bevel=0.015, bevel_segs=1)
    br_rails.finish(bevel=0.015, bevel_segs=1)
    br_piers.finish(smooth=True, edge_split=35.0)

    export_landmark("east_water_hall_hero")


# ---------------------------------------------------------------------------
# 6. 东区图书馆 (east_library_hero.glb) — NEW!
#    Match vr.shouxi360 + amap_east_south_satellite.png:
#    ~116m x 36m x 24.5m tall (+ -2.0m foundation skirt):
#    6F monumental terracotta-red & off-white vertical structural pier rhythm,
#    grand recessed front entry portal (-Y) with monumental 2F exterior stone
#    staircases, deeply recessed multi-pane glass atrium curtain wall, crisp
#    overhanging roof cornice, and elevated rooftop reading skylight lantern!
# ---------------------------------------------------------------------------
def build_east_library_hero():
    reset_scene()
    terra_red = make_mat("ELibTerraRed", hex_rgb(0xc85f42), roughness=0.72)
    off_white = make_mat("ELibWhitePier", hex_rgb(0xf0ebe0), roughness=0.66)
    granite = make_mat("ELibGraniteStep", hex_rgb(0xd8d2c6), roughness=0.78)
    plinth_dark = make_mat("ELibPlinthBase", hex_rgb(0xbcb5a8), roughness=0.82)
    steel_dark = make_mat("ELibFrameCharcoal", hex_rgb(0x36404b), roughness=0.42, metallic=0.52)
    dark_backing = make_mat("ELibInnerShadow", hex_rgb(0x212f3b), roughness=0.86)
    atrium_glass = make_mat("ELibAtriumGlass", hex_rgb(0x4e88ab), roughness=0.14, alpha=0.66)
    sky_glass = make_mat("ELibSkylightGlass", hex_rgb(0x69add0), roughness=0.12, alpha=0.64)
    roof_slate = make_mat("ELibRoofSlate", hex_rgb(0x4f5966), roughness=0.72)

    # Exact footprint: Total W = 116.0m (-58..+58), D = 36.0m (-21.2..+14.8), H = 24.5m!
    wing_hw = 57.2    # Main wings X: -57.2..+57.2 (cornice reaches +-58.0m -> W = 116.0m!)
    wing_hd = 13.2    # Wings Y: -13.2..+13.2
    cen_hw = 22.4     # Central stepped pavilion X: -22.4..+22.4
    cen_hd = 14.4     # Central pavilion Y: -14.4..+14.4 (North cornice reaches +14.8m!)

    z_plinth = 0.60
    z_2f = 3.90
    fl_h = 3.50
    z_roof = z_plinth + 6 * fl_h  # 21.60m (6 full stories!)

    # A. -2.0m Grounded Granite Foundation Plinth + Monumental 2F Exterior Stone Staircases (-Y)
    plinth = MeshGroup("ELibPlinthAndStairs", granite)
    plinth_b = MeshGroup("ELibFoundationSkirt", plinth_dark)
    # Below-grade foundation skirt under entire library massing
    plinth_b.box_z(-wing_hw - 0.3, wing_hw + 0.3, -wing_hd - 0.3, wing_hd + 0.3, -2.00, 0.05)
    plinth_b.box_z(-cen_hw - 0.3, cen_hw + 0.3, -cen_hd - 0.3, cen_hd + 0.3, -2.00, 0.05)
    # Above-grade granite plinth
    plinth.box_z(-wing_hw - 0.2, wing_hw + 0.2, -wing_hd - 0.2, wing_hd + 0.2, 0.0, z_plinth)
    plinth.box_z(-cen_hw - 0.2, cen_hw + 0.2, -cen_hd - 0.2, cen_hd + 0.2, 0.0, z_plinth)

    # Elevated 2F grand entry terrace platform (Y=-17.2..-11.6, Z=3.85m) supported over 1F colonnade undercroft
    port_hw = 14.2
    y_port_front = -17.0
    plinth.box_z(-port_hw + 0.6, port_hw - 0.6, y_port_front + 0.4, -cen_hd + 2.8, z_2f - 0.45, z_2f)
    # Sheltered 1F undercroft podium floor & ground apron extending to stair base (Y=-20.6m -> total D = 36.0m!)
    plinth_b.box_z(-port_hw - 0.8, port_hw + 0.8, -20.6, -cen_hd, -2.00, 0.05)

    # Monumental 2F Exterior Stone Staircase (14 crisp wide granite steps rising from Y=-20.6 to Y=-16.4!)
    n_steps = 14
    stair_w = 19.6
    for s in range(n_steps):
        frac0 = s / n_steps
        frac1 = (s + 1) / n_steps
        y0 = -20.6 + frac0 * 4.2
        y1 = -20.6 + frac1 * 4.2 + 0.08
        z_top = frac1 * z_2f
        plinth.box_z(-stair_w * 0.5, stair_w * 0.5, y0, y1, 0.0, z_top)
    # Flanking monumental stepped granite cheek walls + intermediate landing wings
    for sx in (-1, 1):
        cx = sx * (stair_w * 0.5 + 0.75)
        plinth.box_z(cx - 0.75, cx + 0.75, -20.6, -16.4, -2.00, z_2f + 0.55)
        # Flanking side secondary granite steps climbing to 2F side terrace balconies
        for s in range(8):
            sy_pos = -16.4 + s * 0.32
            plinth.box_z(sx * (port_hw + 0.4), sx * (port_hw + 3.6), sy_pos, sy_pos + 0.36, 0.0, z_plinth + (s + 1) * 0.41)
    # North (+Y) secondary library rear entry steps
    for s in range(3):
        plinth.box_z(-8.0, 8.0, cen_hd + s * 0.35, cen_hd + (s + 1) * 0.38, -2.00 if s == 2 else 0.0, z_plinth - s * 0.2)

    plinth.finish(bevel=0.04, bevel_segs=1)
    plinth_b.finish()

    # B. 6F Terracotta-Red Main Library Massing (Wings + Central Block)
    terra = MeshGroup("ELibTerracottaBody", terra_red)
    # East & West 6F book-stack wings
    terra.box_z(-wing_hw, -cen_hw + 0.2, -wing_hd, wing_hd, z_plinth, z_roof)
    terra.box_z(cen_hw - 0.2, wing_hw, -wing_hd, wing_hd, z_plinth, z_roof)
    # Central 6F reading block (recessed deeply on South -Y behind grand portal atrium!)
    terra.box_z(-cen_hw, cen_hw, -cen_hd + 3.4, cen_hd, z_plinth, z_roof)
    # Flanking South central shoulders left/right of recessed atrium
    terra.box_z(-cen_hw, -11.6, -cen_hd, -cen_hd + 3.4, z_plinth, z_roof)
    terra.box_z(11.6, cen_hw, -cen_hd, -cen_hd + 3.4, z_plinth, z_roof)
    # Upper terracotta parapet bands around wings
    terra.box_z(-wing_hw, wing_hw, -wing_hd, -wing_hd + 0.6, z_roof, z_roof + 0.65)
    terra.box_z(-wing_hw, wing_hw, wing_hd - 0.6, wing_hd, z_roof, z_roof + 0.65)
    terra.finish(bevel=0.06, bevel_segs=1)

    # C. Bold Off-White Vertical Structural Pier Rhythm + Grand Recessed Portal Frame + Overhanging Cornice
    white = MeshGroup("ELibWhitePiersAndPortal", off_white)

    # Rhythmic off-white vertical structural piers across entire 114.4m South & North facades!
    # Wing piers (9 bays -> 10 piers per wing)
    for wing_sign in (-1, 1):
        for i in range(9):
            px = wing_sign * (23.2 + i * 4.15)
            for sy in (-1, 1):
                white.box_z(px - 0.42, px + 0.42, sy * (wing_hd - 0.15), sy * (wing_hd + 0.78), z_plinth, z_roof + 0.1)
    # Central block North piers (11 tall vertical piers) & South flanking piers
    for i in range(11):
        px = -20.5 + i * 4.10
        white.box_z(px - 0.44, px + 0.44, cen_hd - 0.15, cen_hd + 0.82, z_plinth, z_roof + 0.1)
        if abs(px) > 13.5:
            white.box_z(px - 0.44, px + 0.44, -cen_hd - 0.82, -cen_hd + 0.15, z_plinth, z_roof + 0.1)
    # East & West end-wall vertical structural piers (7 piers each end)
    for sx in (-1, 1):
        for i in range(7):
            py = -11.4 + i * 3.80
            x0, x1 = (wing_hw - 0.15, wing_hw + 0.78) if sx > 0 else (-wing_hw - 0.78, -wing_hw + 0.15)
            white.box_z(x0, x1, py - 0.42, py + 0.42, z_plinth, z_roof + 0.1)

    # Horizontal off-white architectural string courses across all 6 stories
    for fl in range(1, 6):
        fz = z_plinth + fl * fl_h
        white.box_z(-wing_hw - 0.45, -cen_hw + 0.1, -wing_hd - 0.42, wing_hd + 0.42, fz - 0.24, fz + 0.24)
        white.box_z(cen_hw - 0.1, wing_hw + 0.45, -wing_hd - 0.42, wing_hd + 0.42, fz - 0.24, fz + 0.24)
        white.box_z(-cen_hw - 0.45, cen_hw + 0.45, cen_hd - 0.1, cen_hd + 0.48, fz - 0.24, fz + 0.24)
        white.box_z(-cen_hw - 0.45, -11.6, -cen_hd - 0.48, -cen_hd + 0.1, fz - 0.24, fz + 0.24)
        white.box_z(11.6, cen_hw + 0.45, -cen_hd - 0.48, -cen_hd + 0.1, fz - 0.24, fz + 0.24)

    # GRAND RECESSED FRONT ENTRY PORTAL FRAME (Monumental stepped off-white square frame on South -Y!)
    z_port_top = 16.40
    pylon_w = 2.60
    # Outer monumental twin pylons & deep cantilevered lintel
    white.box_z(-port_hw, -port_hw + pylon_w, y_port_front, -cen_hd + 3.5, 0.0, z_port_top)
    white.box_z(port_hw - pylon_w, port_hw, y_port_front, -cen_hd + 3.5, 0.0, z_port_top)
    white.box_z(-port_hw - 0.4, port_hw + 0.4, y_port_front - 0.2, -cen_hd + 3.5, z_port_top - 2.25, z_port_top)
    # Inner stepped coffered portal reveal frame
    white.box_z(-port_hw + pylon_w, -port_hw + pylon_w + 0.75, y_port_front + 0.75, -cen_hd + 3.5, z_2f, z_port_top - 2.25)
    white.box_z(port_hw - pylon_w - 0.75, port_hw - pylon_w, y_port_front + 0.75, -cen_hd + 3.5, z_2f, z_port_top - 2.25)
    white.box_z(-port_hw + pylon_w, port_hw - pylon_w, y_port_front + 0.75, -cen_hd + 3.5, z_port_top - 2.85, z_port_top - 2.25)
    # Sheltered 1F undercroft colonnade piers supporting 2F grand terrace
    for cx in (-9.6, -4.8, 0.0, 4.8, 9.6):
        white.box_z(cx - 0.45, cx + 0.45, y_port_front + 0.8, y_port_front + 1.8, 0.0, z_2f - 0.40)

    # Crisp Overhanging Roof Cornice (exact 116.0m total X span!)
    white.box_z(-58.0, 58.0, -wing_hd - 1.0, wing_hd + 1.0, z_roof - 0.15, z_roof + 0.78)
    white.box_z(-cen_hw - 1.1, cen_hw + 1.1, -cen_hd - 1.2, cen_hd + 1.1, z_roof - 0.15, z_roof + 0.92)
    # Recessed interior gallery floor-slab edges visible through the 5-story glass atrium!
    for fl in range(2, 6):
        fz = z_plinth + fl * fl_h
        white.box_z(-11.4, 11.4, -cen_hd + 3.3, -cen_hd + 4.4, fz - 0.25, fz + 0.25)

    white.finish(bevel=0.05, bevel_segs=1)

    # D. Deeply Recessed Multi-Pane Glass Atrium Curtain Wall + Perimeter 6F Reading-Room Glazing
    backing = MeshGroup("ELibWindowBacking", dark_backing)
    glass = MeshGroup("ELibAtriumGlazing", atrium_glass)
    mullions = MeshGroup("ELibSteelMullions", steel_dark)

    # Soaring 5-story deeply recessed front atrium curtain wall (W=22.4m, Z=3.9..20.8m)
    y_atr = -cen_hd + 3.10
    atr_hw = 11.2
    backing.box_z(-atr_hw, atr_hw, y_atr + 0.35, y_atr + 0.55, z_2f, z_roof - 0.6)
    glass.box_z(-atr_hw, atr_hw, y_atr - 0.06, y_atr + 0.10, z_2f, z_roof - 0.6)
    # Dense vertical dark-steel mullions & horizontal structural transoms across multi-pane atrium
    for i in range(13):
        mx = -atr_hw + i * (2.0 * atr_hw / 12.0)
        mw = 0.11 if i % 3 == 0 else 0.065
        mullions.box_z(mx - mw, mx + mw, y_atr - 0.26, y_atr + 0.18, z_2f, z_roof - 0.6)
    for k in range(1, 11):
        tz = z_2f + k * ((z_roof - 0.6 - z_2f) / 10.0)
        mullions.box_z(-atr_hw, atr_hw, y_atr - 0.20, y_atr + 0.16, tz - 0.06, tz + 0.06)
    # 2F main entrance glass doors + handrails along the grand exterior staircase
    mullions.box_z(-3.4, 3.4, y_atr - 0.34, y_atr + 0.05, z_2f + 2.85, z_2f + 3.05)
    for sx in (-stair_w * 0.5 + 0.25, -3.2, 3.2, stair_w * 0.5 - 0.25):
        mullions.beam((sx, -20.4, 0.95), (sx, -16.4, z_2f + 0.95), width=0.07, height=0.07)
        for frac in (0.0, 0.33, 0.66, 1.0):
            py = -20.4 + frac * 4.0
            pz = frac * z_2f
            mullions.box_z(sx - 0.04, sx + 0.04, py - 0.04, py + 0.04, pz, pz + 0.96)

    # Recessed 6F reading-room glazing bays between vertical white piers on wings (South & North)
    for wing_sign in (-1, 1):
        for i in range(8):
            bx = wing_sign * (25.275 + i * 4.15)
            for fl in range(6):
                bz = z_plinth + fl * fl_h + 1.82
                for sy in (-1, 1):
                    fy = sy * wing_hd
                    backing.box_z(bx - 1.62, bx + 1.62, fy - 0.04, fy + 0.04, bz - 1.02, bz + 1.02)
                    glass.box_z(bx - 1.58, bx + 1.58, min(fy, fy + sy * 0.10), max(fy, fy + sy * 0.10), bz - 0.98, bz + 0.98)
                    mullions.box_z(bx - 0.06, bx + 0.06, min(fy, fy + sy * 0.18), max(fy, fy + sy * 0.18), bz - 1.02, bz + 1.02)
                    mullions.box_z(bx - 1.62, bx + 1.62, min(fy, fy + sy * 0.16), max(fy, fy + sy * 0.16), bz + 0.25, bz + 0.33)
    # Central North facade reading-room glazing bays (10 bays x 6 floors)
    for i in range(10):
        bx = -18.45 + i * 4.10
        for fl in range(6):
            bz = z_plinth + fl * fl_h + 1.82
            fy = cen_hd
            backing.box_z(bx - 1.58, bx + 1.58, fy - 0.04, fy + 0.04, bz - 1.02, bz + 1.02)
            glass.box_z(bx - 1.54, bx + 1.54, fy, fy + 0.10, bz - 0.98, bz + 0.98)
            mullions.box_z(bx - 0.06, bx + 0.06, fy, fy + 0.18, bz - 1.02, bz + 1.02)
    # South central flanking bays (outside grand portal)
    for sx in (-1, 1):
        for bx_abs in (16.4, 20.4):
            bx = sx * bx_abs
            for fl in range(6):
                bz = z_plinth + fl * fl_h + 1.82
                fy = -cen_hd
                backing.box_z(bx - 1.35, bx + 1.35, fy - 0.04, fy + 0.04, bz - 1.02, bz + 1.02)
                glass.box_z(bx - 1.31, bx + 1.31, fy - 0.10, fy, bz - 0.98, bz + 0.98)
                mullions.box_z(bx - 0.06, bx + 0.06, fy - 0.18, fy, bz - 1.02, bz + 1.02)
    # East & West end-wall window bays (6 bays x 6 floors)
    for sx in (-1, 1):
        fx = sx * wing_hw
        for i in range(6):
            by = -9.5 + i * 3.80
            for fl in range(6):
                bz = z_plinth + fl * fl_h + 1.82
                backing.box_z(fx - 0.04, fx + 0.04, by - 1.45, by + 1.45, bz - 1.02, bz + 1.02)
                glass.box_z(min(fx, fx + sx * 0.10), max(fx, fx + sx * 0.10), by - 1.42, by + 1.42, bz - 0.98, bz + 0.98)
                mullions.box_z(min(fx, fx + sx * 0.16), max(fx, fx + sx * 0.16), by - 0.06, by + 0.06, bz - 1.02, bz + 1.02)

    backing.finish()
    glass.finish()
    mullions.finish()

    # E. Dark Slate Flat Roof + Elevated Rooftop Reading Skylight Lantern (Peak Z = 24.5m!)
    roof = MeshGroup("ELibRoofDeck", roof_slate)
    roof.box_z(-wing_hw + 0.5, wing_hw - 0.5, -wing_hd + 0.5, wing_hd - 0.5, z_roof - 0.1, z_roof + 0.12)
    roof.box_z(-cen_hw + 0.5, cen_hw - 0.5, -cen_hd + 0.5, cen_hd - 0.5, z_roof - 0.1, z_roof + 0.16)
    roof.finish()

    # Elevated Rooftop Reading Skylight Lantern (34.4m x 15.2m, rising cleanly from Z=21.7 to Z=24.50m!)
    lan_hw, lan_hd = 17.2, 7.6
    z_lan_eave = 23.35
    z_lan_peak = 24.50
    lan_white = MeshGroup("ELibLanternStructure", off_white)
    lan_glass = MeshGroup("ELibLanternClerestoryGlass", sky_glass)
    lan_steel = MeshGroup("ELibLanternTrusses", steel_dark)

    # Lantern perimeter base curb + off-white clerestory structural piers + eave cornice
    lan_white.box_z(-lan_hw, lan_hw, -lan_hd, lan_hd, z_roof + 0.10, z_roof + 0.72)
    for sy in (-1, 1):
        for i in range(9):
            px = -lan_hw + 0.4 + i * ((2.0 * lan_hw - 0.8) / 8.0)
            lan_white.box_z(px - 0.34, px + 0.34, sy * (lan_hd - 0.45), sy * (lan_hd + 0.15), z_roof + 0.70, z_lan_eave)
    for sx in (-1, 1):
        for i in range(4):
            py = -lan_hd + 0.4 + i * ((2.0 * lan_hd - 0.8) / 3.0)
            lan_white.box_z(sx * (lan_hw - 0.45), sx * (lan_hw + 0.15), py - 0.34, py + 0.34, z_roof + 0.70, z_lan_eave)
    # Lantern crisp overhanging white cornice frame
    lan_white.box_z(-lan_hw - 0.55, lan_hw + 0.55, -lan_hd - 0.55, -lan_hd + 0.45, z_lan_eave - 0.25, z_lan_eave + 0.18)
    lan_white.box_z(-lan_hw - 0.55, lan_hw + 0.55, lan_hd - 0.45, lan_hd + 0.55, z_lan_eave - 0.25, z_lan_eave + 0.18)
    lan_white.box_z(-lan_hw - 0.55, -lan_hw + 0.45, -lan_hd + 0.45, lan_hd - 0.45, z_lan_eave - 0.25, z_lan_eave + 0.18)
    lan_white.box_z(lan_hw - 0.45, lan_hw + 0.55, -lan_hd + 0.45, lan_hd - 0.45, z_lan_eave - 0.25, z_lan_eave + 0.18)

    # Vertical clerestory glass band around lantern
    lan_glass.box_z(-lan_hw + 0.3, lan_hw - 0.3, -lan_hd + 0.15, -lan_hd + 0.30, z_roof + 0.70, z_lan_eave - 0.20)
    lan_glass.box_z(-lan_hw + 0.3, lan_hw - 0.3, lan_hd - 0.30, lan_hd - 0.15, z_roof + 0.70, z_lan_eave - 0.20)
    lan_glass.box_z(-lan_hw + 0.15, -lan_hw + 0.30, -lan_hd + 0.3, lan_hd - 0.3, z_roof + 0.70, z_lan_eave - 0.20)
    lan_glass.box_z(lan_hw - 0.30, lan_hw - 0.15, -lan_hd + 0.3, lan_hd - 0.3, z_roof + 0.70, z_lan_eave - 0.20)

    # Pitched hipped cyan-blue skylight glass roof crowning the reading lantern!
    bm_lg = bmesh.new()
    v0 = bm_lg.verts.new((-lan_hw, -lan_hd, z_lan_eave))
    v1 = bm_lg.verts.new((lan_hw, -lan_hd, z_lan_eave))
    v2 = bm_lg.verts.new((lan_hw, lan_hd, z_lan_eave))
    v3 = bm_lg.verts.new((-lan_hw, lan_hd, z_lan_eave))
    r0 = bm_lg.verts.new((-lan_hw * 0.62, 0.0, z_lan_peak))
    r1 = bm_lg.verts.new((lan_hw * 0.62, 0.0, z_lan_peak))
    bm_lg.faces.new((v0, v1, r1, r0))
    bm_lg.faces.new((v1, v2, r1))
    bm_lg.faces.new((v2, v3, r0, r1))
    bm_lg.faces.new((v3, v0, r0))
    bmesh.ops.recalc_face_normals(bm_lg, faces=bm_lg.faces)
    bm_lg.normal_update()
    mlg = bpy.data.meshes.new("ELibLanternSkylightRoof")
    bm_lg.to_mesh(mlg)
    bm_lg.free()
    lobj = bpy.data.objects.new("ELibLanternSkylightRoof", mlg)
    bpy.context.collection.objects.link(lobj)
    lobj.data.materials.append(sky_glass)
    add_solidify(lobj, thickness=0.14)

    # Dark steel trusses & skylight rafters across lantern glass
    lan_steel.beam((-lan_hw * 0.62, 0.0, z_lan_peak + 0.05), (lan_hw * 0.62, 0.0, z_lan_peak + 0.05), 0.28, 0.26)
    for sx, rx in [(-1, -lan_hw * 0.62), (1, lan_hw * 0.62)]:
        for sy in (-1, 1):
            lan_steel.beam((sx * lan_hw, sy * lan_hd, z_lan_eave + 0.04), (rx, 0.0, z_lan_peak + 0.04), 0.22, 0.22)
    for i in range(9):
        px = -lan_hw * 0.62 + i * (1.24 * lan_hw / 8.0)
        lan_steel.beam((px, -lan_hd, z_lan_eave + 0.04), (px, 0.0, z_lan_peak + 0.04), 0.16, 0.18)
        lan_steel.beam((px, lan_hd, z_lan_eave + 0.04), (px, 0.0, z_lan_peak + 0.04), 0.16, 0.18)

    # Symmetrical flanking rooftop mechanical penthouses on East & West wings
    for sx in (-38.0, 38.0):
        lan_white.box_z(sx - 5.5, sx + 5.5, -4.5, 4.5, z_roof + 0.1, z_roof + 2.35)
        lan_steel.box_z(sx - 5.7, sx + 5.7, -4.7, 4.7, z_roof + 2.35, z_roof + 2.52)
        for sy in (-4.55, 4.55):
            lan_steel.box_z(sx - 3.8, sx + 3.8, sy - 0.08, sy + 0.08, z_roof + 0.55, z_roof + 1.95)

    lan_white.finish(bevel=0.04, bevel_segs=1)
    lan_glass.finish()
    lan_steel.finish()

    export_landmark("east_library_hero")


if __name__ == "__main__":
    print("=== Building 6 Photo/Satellite-Accurate USTC East & Mid Campus Hero Landmarks (Blender 5.3) ===")
    build_mid_gym_roof_hero()
    build_mid_swim_hall_hero()
    build_mid_ai_pavilion_hero()
    build_east_old_library_hero()
    build_east_water_hall_hero()
    build_east_library_hero()
    print("=== Done building all 6 East & Mid Campus hero GLBs + BLENDs ===")
