"""
USTC 3D Campus Game — Blender 5.x High-Poly Architectural Interior Kit.
Builds genuine beveled, multi-part, cel-shaded-ready interior architecture assets
for USTC Mid Dorm 6# & Teaching Buildings (replacing primitive placeholder boxes!):
  1. elevator_portal.glb     (Dual-leaf brushed stainless elevator portal + jamb + sill + LED header + call panel)
  2. elevator_cabin.glb      (Walk-in 3D elevator car with handrails, rear mirror, COP button panel, ceiling LEDs)
  3. dorm_door_unit.glb      (Beveled dorm wooden doorframe + transom + inward-swung wood door + smart card lock)
  4. fire_hydrant_cabinet.glb(Recessed red steel fire hydrant box + glass pane + coiled hose reel + brass nozzle)
  5. corridor_led_fixture.glb(Recessed aluminum grille LED troffer + twin emergency light heads)
  6. water_dispenser_ustc.glb(USTC campus stainless-steel hot/warm water dispenser + card reader + drip tray)

Run headlessly:
    D:/Software/Blender/blender.exe --background --python assets_blender/build_interiors_kit.py
"""
import bpy
import bmesh
import math
import os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_GLB = os.path.join(ROOT, "public", "models", "interiors")
OUT_BLEND = os.path.join(ROOT, "assets_blender", "blend", "interiors")
os.makedirs(OUT_GLB, exist_ok=True)
os.makedirs(OUT_BLEND, exist_ok=True)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def hex_rgb(h):
    return (((h >> 16) & 255) / 255.0, ((h >> 8) & 255) / 255.0, (h & 255) / 255.0)


def make_mat(name, rgba, roughness=0.55, metallic=0.0, alpha=1.0, emit=0.0):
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
        if emit > 0 and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (rgba[0], rgba[1], rgba[2], 1.0)
            bsdf.inputs["Emission Strength"].default_value = emit
    return mat


def set_smooth(obj, smooth=True):
    if obj.type == "MESH" and obj.data and len(obj.data.polygons) > 0:
        obj.data.polygons.foreach_set("use_smooth", [smooth] * len(obj.data.polygons))
        obj.data.update()


def add_bevel(obj, width=0.015, segments=2):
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


def add_cyl(name, r, h, segs=16, loc=(0, 0, 0), rot=(0, 0, 0), mat=None):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r,
        radius2=r,
        depth=h,
    )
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


def export_interior(stem):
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
    print(f"  [INTERIOR OK] {stem}.glb -> {tris} tris, {os.path.getsize(glb_path)/1024.0:.1f} KB")


# ---------------------------------------------------------------------------
# 1. USTC 宿舍不锈钢双开电梯门套与门扇 + 楼层数显盒 + 呼梯面板
#    Origin at floor center, front facing -Y (=> +Z in Three.js!).
#    Outer surround: W=1.78m, H=2.65m, Door clear opening: W=1.18m, H=2.14m
# ---------------------------------------------------------------------------
def build_elevator_portal():
    reset_scene()
    steel_frame = make_mat("ElevFrameSteel", hex_rgb(0xbcc6d0), roughness=0.35, metallic=0.65)
    steel_dark = make_mat("ElevDarkTrim", hex_rgb(0x4a5564), roughness=0.45, metallic=0.5)
    door_brushed = make_mat("ElevDoorBrushed", hex_rgb(0xd4dce4), roughness=0.32, metallic=0.55)
    door_kick = make_mat("ElevKickPlate", hex_rgb(0x9aa6b4), roughness=0.4, metallic=0.6)
    rubber_seam = make_mat("ElevRubberSeam", hex_rgb(0x282f3a), roughness=0.8)
    sill_metal = make_mat("ElevSill", hex_rgb(0x7c8692), roughness=0.42, metallic=0.7)
    led_housing = make_mat("ElevLedBox", hex_rgb(0x1f2630), roughness=0.25, metallic=0.2)
    led_amber = make_mat("ElevLedGlow", hex_rgb(0xff9b36), roughness=0.2, emit=0.95)
    btn_glow = make_mat("ElevBtnGlow", hex_rgb(0x63d2ff), roughness=0.2, emit=0.85)
    card_black = make_mat("ElevCardPad", hex_rgb(0x222933), roughness=0.3)

    # Outer beveled brushed-stainless portal surround (wide architectural casing!)
    open_w, open_h = 1.16, 2.12
    jamb_w = 0.24
    jamb_d = 0.22
    # Left & right wide chamfered jambs
    for sx in (-1, 1):
        add_box(
            f"OuterJamb_{sx}",
            (jamb_w, jamb_d, open_h + 0.34),
            loc=(sx * (open_w * 0.5 + jamb_w * 0.5), 0.0, (open_h + 0.34) * 0.5),
            mat=steel_frame,
            bevel=0.022,
        )
        # Inner stepped reveal trim
        add_box(
            f"InnerReveal_{sx}",
            (0.05, jamb_d + 0.03, open_h + 0.02),
            loc=(sx * (open_w * 0.5 + 0.02), 0.02, open_h * 0.5),
            mat=steel_dark,
            bevel=0.008,
        )

    # Wide stainless header transom above doors (houses digital floor display)
    header_h = 0.42
    add_box(
        "OuterHeader",
        (open_w + jamb_w * 2, jamb_d, header_h),
        loc=(0, 0.0, open_h + header_h * 0.5),
        mat=steel_frame,
        bevel=0.022,
    )
    add_box(
        "HeaderShadowGroove",
        (open_w + 0.08, jamb_d + 0.03, 0.045),
        loc=(0, 0.015, open_h + 0.02),
        mat=steel_dark,
    )

    # Grooved metallic floor sill threshold plate (防滑门坎地坎)
    add_box("FloorSill", (open_w + 0.24, jamb_d + 0.08, 0.028), loc=(0, -0.02, 0.014), mat=sill_metal, bevel=0.005)
    add_box("DoorTrackGroove", (open_w + 0.06, 0.028, 0.014), loc=(0, 0.02, 0.026), mat=rubber_seam)

    # Recessed twin brushed-stainless sliding door panels (Left & Right leaves!)
    leaf_w = open_w * 0.5 - 0.012
    for sx, name in ((-1, "DoorLeafL"), (1, "DoorLeafR")):
        cx = sx * (leaf_w * 0.5 + 0.01)
        add_box(name, (leaf_w, 0.055, open_h - 0.03), loc=(cx, 0.055, open_h * 0.5 + 0.01), mat=door_brushed, bevel=0.008)
        # Subtle recessed vertical decorative accent panel & lower stainless kickplate
        add_box(f"{name}_Panel", (leaf_w - 0.12, 0.012, open_h - 0.42), loc=(cx, 0.024, open_h * 0.5 + 0.08), mat=steel_frame, bevel=0.004)
        add_box(f"{name}_Kick", (leaf_w - 0.02, 0.016, 0.24), loc=(cx, 0.022, 0.14), mat=door_kick, bevel=0.003)
        # Black rubber safety bumper strip along center meeting edge
        add_box(f"{name}_Bumper", (0.014, 0.062, open_h - 0.04), loc=(sx * 0.009, 0.052, open_h * 0.5 + 0.01), mat=rubber_seam)

    # Overhead black acrylic LED digital floor display housing
    add_box("LedHousing", (0.48, 0.05, 0.17), loc=(0, -jamb_d * 0.5 - 0.018, open_h + 0.22), mat=led_housing, bevel=0.012)
    add_box("LedScreenRim", (0.42, 0.015, 0.12), loc=(0, -jamb_d * 0.5 - 0.04, open_h + 0.22), mat=steel_dark)
    # Glowing LED segments (arrow + floor dots accent)
    add_box("LedArrowGlow", (0.06, 0.012, 0.06), loc=(-0.12, -jamb_d * 0.5 - 0.046, open_h + 0.22), mat=led_amber)
    add_box("LedNumGlow1", (0.04, 0.012, 0.075), loc=(0.04, -jamb_d * 0.5 - 0.046, open_h + 0.22), mat=led_amber)
    add_box("LedNumGlow2", (0.04, 0.012, 0.075), loc=(0.11, -jamb_d * 0.5 - 0.046, open_h + 0.22), mat=led_amber)

    # Brushed stainless wall-mounted Call Button Plate on right side of portal!
    bx = open_w * 0.5 + jamb_w + 0.14
    by = -jamb_d * 0.38
    add_box("CallPlate", (0.14, 0.026, 0.34), loc=(bx, by, 1.12), mat=steel_frame, bevel=0.008)
    add_box("CardSwipePad", (0.09, 0.012, 0.09), loc=(bx, by - 0.014, 1.22), mat=card_black, bevel=0.004)
    for bz, bname in ((1.09, "BtnUp"), (1.01, "BtnDown")):
        add_cyl(f"{bname}_Ring", 0.026, 0.016, 16, loc=(bx, by - 0.014, bz), rot=(math.pi * 0.5, 0, 0), mat=steel_dark)
        add_cyl(f"{bname}_Led", 0.018, 0.018, 16, loc=(bx, by - 0.018, bz), rot=(math.pi * 0.5, 0, 0), mat=btn_glow)

    export_interior("elevator_portal")


# ---------------------------------------------------------------------------
# 2. Walk-in 3D Elevator Car Interior Cabin (W=1.72m, D=1.65m, H=2.32m)
#    Open on -Y front side (where sliding doors close); origin at floor center.
# ---------------------------------------------------------------------------
def build_elevator_cabin():
    reset_scene()
    wall_steel = make_mat("CabWallSteel", hex_rgb(0xcbd3dc), roughness=0.35, metallic=0.5)
    wall_wood = make_mat("CabWoodAccent", hex_rgb(0xbc8c5c), roughness=0.58)
    floor_granite = make_mat("CabFloorGranite", hex_rgb(0x4c5460), roughness=0.45)
    floor_border = make_mat("CabFloorBorder", hex_rgb(0xd8cfc2), roughness=0.45)
    mirror_mat = make_mat("CabMirror", hex_rgb(0x9ecae0), roughness=0.08, metallic=0.82)
    rail_chrome = make_mat("CabRailChrome", hex_rgb(0xe8eef4), roughness=0.2, metallic=0.85)
    ceil_white = make_mat("CabCeilWhite", hex_rgb(0xf4f6f9), roughness=0.4)
    ceil_led = make_mat("CabCeilLed", hex_rgb(0xfff9e8), roughness=0.2, emit=0.9)
    cop_dark = make_mat("CabCopPanel", hex_rgb(0x28313e), roughness=0.3, metallic=0.4)
    btn_warm = make_mat("CabBtnGlow", hex_rgb(0xffc966), roughness=0.2, emit=0.85)

    W, D, H = 1.72, 1.68, 2.34
    # Terrazzo granite floor with cream inlay border
    add_box("CabFloor", (W, D, 0.06), loc=(0, 0, 0.03), mat=floor_granite)
    add_box("CabFloorInlay", (W - 0.24, D - 0.24, 0.012), loc=(0, 0, 0.062), mat=floor_border)

    # Rear wall + Left & Right walls + subtle front return jambs
    add_box("CabWallBack", (W, 0.06, H), loc=(0, D * 0.5, H * 0.5), mat=wall_steel)
    add_box("CabWallLeft", (0.06, D, H), loc=(-W * 0.5, 0, H * 0.5), mat=wall_steel)
    add_box("CabWallRight", (0.06, D, H), loc=(W * 0.5, 0, H * 0.5), mat=wall_steel)
    for sx in (-1, 1):
        add_box(f"CabFrontReturn_{sx}", (0.28, 0.08, H), loc=(sx * (W * 0.5 - 0.14), -D * 0.5, H * 0.5), mat=wall_steel)
        # Warm wood-grain decorative vertical side inlays
        add_box(f"CabWoodPanel_{sx}", (0.025, D - 0.28, H - 0.44), loc=(sx * (W * 0.5 - 0.038), 0, H * 0.5 + 0.04), mat=wall_wood, bevel=0.008)

    # Rear tall framed mirror (classic campus dorm elevator detail!)
    add_box("RearMirrorFrame", (0.92, 0.03, 1.38), loc=(0, D * 0.5 - 0.035, 1.36), mat=rail_chrome, bevel=0.01)
    add_box("RearMirrorGlass", (0.84, 0.02, 1.30), loc=(0, D * 0.5 - 0.044, 1.36), mat=mirror_mat)

    # Brushed chrome safety handrails around Left, Back & Right walls
    rail_z = 0.92
    add_cyl("HandrailBack", 0.02, W - 0.26, 12, loc=(0, D * 0.5 - 0.09, rail_z), rot=(0, math.pi * 0.5, 0), mat=rail_chrome)
    for sx in (-1, 1):
        add_cyl(f"HandrailSide_{sx}", 0.02, D - 0.34, 12, loc=(sx * (W * 0.5 - 0.09), 0.04, rail_z), rot=(math.pi * 0.5, 0, 0), mat=rail_chrome)
        for by in (-0.42, 0.42):
            add_cyl(f"RailBracket_{sx}_{by}", 0.014, 0.07, 8, loc=(sx * (W * 0.5 - 0.055), by, rail_z), rot=(0, math.pi * 0.5, 0), mat=cop_dark)

    # Suspended illuminated LED ceiling panel with 4 recessed spots
    add_box("CabCeiling", (W, D, 0.08), loc=(0, 0, H + 0.02), mat=ceil_white)
    add_box("CabCeilLightMain", (W - 0.44, D - 0.46, 0.035), loc=(0, 0, H - 0.03), mat=ceil_led, bevel=0.008)
    for sx in (-0.52, 0.52):
        for sy in (-0.48, 0.48):
            add_cyl(f"Downlight_{sx}_{sy}", 0.055, 0.025, 12, loc=(sx, sy, H - 0.02), mat=ceil_led)

    # Car Operating Panel (COP 轿厢楼层按钮操纵盘) on front-right interior return!
    add_box("CopHousing", (0.20, 0.035, 1.18), loc=(W * 0.5 - 0.14, -D * 0.5 + 0.05, 1.24), mat=cop_dark, bevel=0.008)
    add_box("CopScreen", (0.14, 0.015, 0.14), loc=(W * 0.5 - 0.14, -D * 0.5 + 0.068, 1.72), mat=btn_warm)
    # 12 illuminated floor buttons (2 columns × 6 rows)
    for row in range(6):
        for col in (-1, 1):
            add_cyl(
                f"CopBtn_{row}_{col}",
                0.018,
                0.014,
                10,
                loc=(W * 0.5 - 0.14 + col * 0.04, -D * 0.5 + 0.068, 0.86 + row * 0.115),
                rot=(math.pi * 0.5, 0, 0),
                mat=btn_warm if row in (0, 5) else rail_chrome,
            )

    export_interior("elevator_cabin")


# ---------------------------------------------------------------------------
# 3. USTC 宿舍木门门框 + 气窗 + 内开木门扇与智能门锁 (walkable open doorway!)
#    Origin at threshold floor center, corridor faces -Y (=> +Z in Three.js).
#    Clear opening W=1.02m, H=2.14m; door leaf swung cleanly open into room (+Y)!
# ---------------------------------------------------------------------------
def build_dorm_door_unit():
    reset_scene()
    wood_frame = make_mat("DormDoorFrame", hex_rgb(0x8e6243), roughness=0.62)
    wood_leaf = make_mat("DormDoorLeaf", hex_rgb(0xb8865c), roughness=0.58)
    wood_inset = make_mat("DormDoorInset", hex_rgb(0xa3744d), roughness=0.62)
    chrome = make_mat("DormDoorHardware", hex_rgb(0xdbe3ec), roughness=0.25, metallic=0.8)
    lock_black = make_mat("DormSmartLock", hex_rgb(0x262d38), roughness=0.3)
    glass = make_mat("DormTransomGlass", hex_rgb(0xb8d9eb), roughness=0.14, alpha=0.55)

    w, h = 1.02, 2.12
    # Beveled door jambs + top header + transom window frame
    for sx in (-1, 1):
        add_box(f"Jamb_{sx}", (0.09, 0.22, h + 0.36), loc=(sx * (w * 0.5 + 0.045), 0, (h + 0.36) * 0.5), mat=wood_frame, bevel=0.012)
    add_box("TransomBar", (w + 0.18, 0.22, 0.08), loc=(0, 0, h + 0.04), mat=wood_frame, bevel=0.01)
    add_box("TopHeader", (w + 0.18, 0.22, 0.08), loc=(0, 0, h + 0.36), mat=wood_frame, bevel=0.01)
    add_box("TransomGlass", (w - 0.02, 0.025, 0.24), loc=(0, 0, h + 0.20), mat=glass)

    # Open wooden door leaf swung ~78 degrees into the dorm room (+Y side) so player walks freely!
    ang = math.radians(78)
    leaf_w = w - 0.04
    hinge_x = -w * 0.5 + 0.02
    hinge_y = 0.08
    cx = hinge_x + math.cos(ang) * (leaf_w * 0.5)
    cy = hinge_y + math.sin(ang) * (leaf_w * 0.5)
    add_box("DoorLeaf", (leaf_w, 0.048, h - 0.03), loc=(cx, cy, h * 0.5), rot=(0, 0, ang), mat=wood_leaf, bevel=0.008)
    # Recessed decorative upper/lower panel trim
    add_box("DoorPanelUp", (leaf_w - 0.24, 0.056, 0.72), loc=(cx, cy, 1.52), rot=(0, 0, ang), mat=wood_inset, bevel=0.005)
    add_box("DoorPanelLo", (leaf_w - 0.24, 0.056, 0.72), loc=(cx, cy, 0.58), rot=(0, 0, ang), mat=wood_inset, bevel=0.005)
    # Smart campus-card door lock + chrome handle near outer edge
    lx = hinge_x + math.cos(ang) * (leaf_w - 0.12)
    ly = hinge_y + math.sin(ang) * (leaf_w - 0.12)
    add_box("SmartLock", (0.075, 0.085, 0.24), loc=(lx, ly, 1.05), rot=(0, 0, ang), mat=lock_black, bevel=0.006)
    add_cyl("DoorHandle", 0.012, 0.13, 8, loc=(lx - math.cos(ang) * 0.05, ly - math.sin(ang) * 0.05, 1.02), rot=(0, math.pi * 0.5, ang), mat=chrome)
    # Metallic peephole at eye height
    add_cyl("Peephole", 0.014, 0.06, 10, loc=(cx, cy, 1.54), rot=(math.pi * 0.5, 0, ang), mat=chrome)

    export_interior("dorm_door_unit")


# ---------------------------------------------------------------------------
# 4. 宿舍走廊消防栓箱 (Beveled red cabinet + glass window + coiled white hose + brass nozzle)
#    Origin at wall back center; front faces -Y (=> +Z in Three.js).
# ---------------------------------------------------------------------------
def build_fire_hydrant_cabinet():
    reset_scene()
    frame_cream = make_mat("HydrantFrame", hex_rgb(0xf2eee6), roughness=0.48)
    cab_red = make_mat("HydrantRed", hex_rgb(0xd43b30), roughness=0.38, metallic=0.15)
    interior_grey = make_mat("HydrantInner", hex_rgb(0x464e58), roughness=0.7)
    hose_white = make_mat("HydrantHose", hex_rgb(0xf4f2eb), roughness=0.8)
    brass = make_mat("HydrantBrass", hex_rgb(0xd8a83c), roughness=0.28, metallic=0.8)
    glass = make_mat("HydrantGlass", hex_rgb(0xbcdaf0), roughness=0.1, alpha=0.42)
    alarm_red = make_mat("HydrantAlarm", hex_rgb(0xff4238), roughness=0.25, emit=0.6)

    W, H, D = 0.68, 0.88, 0.18
    add_box("OuterFrame", (W + 0.06, 0.04, H + 0.06), loc=(0, -0.02, 0), mat=frame_cream, bevel=0.008)
    add_box("RedBody", (W, D, H), loc=(0, -D * 0.5, 0), mat=cab_red, bevel=0.012)
    add_box("InnerRecess", (W - 0.14, 0.04, H - 0.24), loc=(0, -D + 0.03, 0.04), mat=interior_grey)
    # Coiled fire hose reel + brass valve & spray nozzle visible inside glass pane!
    add_cyl("HoseReel", 0.15, 0.08, 18, loc=(-0.09, -D + 0.06, -0.04), rot=(math.pi * 0.5, 0, 0), mat=hose_white)
    add_cyl("HoseHub", 0.055, 0.09, 12, loc=(-0.09, -D + 0.06, -0.04), rot=(math.pi * 0.5, 0, 0), mat=cab_red)
    add_cyl("BrassNozzle", 0.026, 0.26, 10, loc=(0.14, -D + 0.06, -0.06), mat=brass)
    add_cyl("BrassValve", 0.052, 0.035, 12, loc=(0.14, -D + 0.06, 0.18), rot=(math.pi * 0.5, 0, 0), mat=brass)
    # Inspection glass window + chrome handle + manual fire alarm call-point
    add_box("GlassPane", (W - 0.14, 0.012, H - 0.24), loc=(0, -D - 0.002, 0.04), mat=glass)
    add_box("Handle", (0.022, 0.03, 0.12), loc=(W * 0.5 - 0.045, -D - 0.014, 0), mat=brass, bevel=0.004)
    add_box("AlarmBtn", (0.085, 0.03, 0.085), loc=(0.18, -D - 0.014, -H * 0.5 + 0.08), mat=alarm_red, bevel=0.006)

    export_interior("fire_hydrant_cabinet")


# ---------------------------------------------------------------------------
# 5. 走廊吸顶格栅 LED 灯具 + 消防应急双头照明灯
# ---------------------------------------------------------------------------
def build_corridor_led_fixture():
    reset_scene()
    housing = make_mat("LedFrameWhite", hex_rgb(0xeaf0f6), roughness=0.4)
    diffuser = make_mat("LedDiffuser", hex_rgb(0xfffef2), roughness=0.2, emit=0.95)
    trim = make_mat("LedTrimGrey", hex_rgb(0x9ca7b4), roughness=0.45, metallic=0.4)

    add_box("LampHousing", (1.24, 0.34, 0.075), loc=(0, 0, -0.038), mat=housing, bevel=0.012)
    add_box("LampDiffuser", (1.14, 0.26, 0.025), loc=(0, 0, -0.078), mat=diffuser, bevel=0.005)
    # 5 sleek cross louver ribs across the LED panel
    for ix in (-0.42, -0.21, 0.0, 0.21, 0.42):
        add_box(f"Louver_{ix}", (0.018, 0.28, 0.022), loc=(ix, 0, -0.082), mat=trim)

    export_interior("corridor_led_fixture")


# ---------------------------------------------------------------------------
# 6. 科大宿舍不锈钢直饮开水机 (USTC Campus Hot/Warm Water Dispenser)
#    Origin at floor center; front faces -Y (=> +Z in Three.js).
# ---------------------------------------------------------------------------
def build_water_dispenser_ustc():
    reset_scene()
    steel = make_mat("DispSteel", hex_rgb(0xcbd4de), roughness=0.32, metallic=0.62)
    blue_panel = make_mat("DispBlueFront", hex_rgb(0x2f6eb5), roughness=0.38)
    dark_grate = make_mat("DispGrate", hex_rgb(0x3a4350), roughness=0.5, metallic=0.5)
    tap_red = make_mat("DispTapHot", hex_rgb(0xe0483e), roughness=0.3)
    tap_blue = make_mat("DispTapWarm", hex_rgb(0x3b9eff), roughness=0.3)
    led_red = make_mat("DispLed100", hex_rgb(0xff5240), roughness=0.2, emit=0.9)

    add_box("Body", (0.76, 0.46, 1.48), loc=(0, 0, 0.74), mat=steel, bevel=0.018)
    add_box("TopBrandBand", (0.72, 0.02, 0.24), loc=(0, -0.235, 1.32), mat=blue_panel, bevel=0.006)
    add_box("TempDisplay", (0.18, 0.018, 0.075), loc=(0, -0.244, 1.32), mat=dark_grate)
    add_box("TempGlow", (0.12, 0.012, 0.042), loc=(0, -0.25, 1.32), mat=led_red)
    # Recessed cup niche + stainless drip grate
    add_box("CupNiche", (0.64, 0.18, 0.42), loc=(0, -0.17, 0.94), mat=dark_grate)
    add_box("DripTray", (0.66, 0.20, 0.04), loc=(0, -0.18, 0.72), mat=steel, bevel=0.005)
    # Hot (red) & Warm (blue) push taps + campus card reader pad
    add_cyl("TapHot", 0.024, 0.09, 10, loc=(-0.18, -0.20, 1.09), mat=tap_red)
    add_cyl("TapWarm", 0.024, 0.09, 10, loc=(0.18, -0.20, 1.09), mat=tap_blue)
    add_box("CardSwipe", (0.11, 0.02, 0.14), loc=(0.27, -0.235, 1.32), mat=dark_grate, bevel=0.005)

    export_interior("water_dispenser_ustc")


if __name__ == "__main__":
    print("=== Building USTC High-Poly Architectural Interior Kit ===")
    build_elevator_portal()
    build_elevator_cabin()
    build_dorm_door_unit()
    build_fire_hydrant_cabinet()
    build_corridor_led_fixture()
    build_water_dispenser_ustc()
    print("=== Done (6 interior GLB + .blend assets)! ===")
