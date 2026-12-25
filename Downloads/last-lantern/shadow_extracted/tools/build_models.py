#!/usr/bin/env python3
"""Headless Blender script to build stylized 3D GLB assets for Shadow Run: Kai's Path.
Generates:
  - assets/models/kai.glb (anime-style ninja with spiky hair, half mask, layered indigo garb, 6-seg scarf, twin katanas)
  - assets/models/shadow_demon.glb (pursuing shadow oni demon with articulated arms/jaw)
  - assets/models/temple_props.glb (obstacles + layered Bamboo Temple scenery props)
"""
import math
import os
import shutil
import bpy
import bmesh
from mathutils import Vector, Matrix

OUT_DIR = "/workspace/assets/models"
TEX_DIR = "/workspace/assets/textures"
TMP_DIR = "/tmp/shadow_run_tex"
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(TMP_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, roughness=0.55, metallic=0.0, emission=None, emission_strength=0.0, image_path=None):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic

    if image_path and os.path.exists(image_path):
        dst = os.path.join(TMP_DIR, os.path.basename(image_path))
        shutil.copy2(image_path, dst)
        img = bpy.data.images.load(dst, check_existing=True)
        img.pack()
        tex_node = nt.nodes.new("ShaderNodeTexImage")
        tex_node.image = img
        nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = (*color[:3], 1.0)

    if emission is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*emission[:3], 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_uv_and_ao(obj):
    """Ensure mesh has UVMap and vertical-gradient Vertex Color AO ('Col')."""
    mesh = obj.data
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.verify()
    col_layer = bm.loops.layers.color.verify()

    verts_z = [v.co.z for v in bm.verts]
    min_z = min(verts_z) if verts_z else 0.0
    max_z = max(verts_z) if verts_z else 1.0
    span_z = max(max_z - min_z, 1e-4)

    for f in bm.faces:
        n = f.normal
        for loop in f.loops:
            co = loop.vert.co
            if abs(n.z) >= abs(n.x) and abs(n.z) >= abs(n.y):
                u, v = co.x, co.y
            elif abs(n.x) >= abs(n.y):
                u, v = co.y, co.z
            else:
                u, v = co.x, co.z
            loop[uv_layer].uv = (u * 0.5 + 0.5, v * 0.5 + 0.5)
            t = (co.z - min_z) / span_z
            ao = 0.72 + 0.28 * t
            loop[col_layer] = (ao, ao, ao, 1.0)

    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def create_mesh_obj(name, bm, mat, location=(0, 0, 0), parent=None):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    add_uv_and_ao(obj)
    obj.location = location
    if parent:
        obj.parent = parent
    return obj


def bm_tapered_box(sx, sy, sz, taper_top=1.0, taper_bot=1.0, offset=(0, 0, 0), bevel=0.02):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        s = taper_top if v.co.z > 0 else taper_bot
        v.co.x *= sx * s
        v.co.y *= sy * s
        v.co.z *= sz
        v.co.x += offset[0]
        v.co.y += offset[1]
        v.co.z += offset[2]
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect="EDGES")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def bm_cylinder(r_bot, r_top, depth, segs=12, offset=(0, 0, 0), rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r_bot, radius2=r_top, depth=depth)
    if rot != (0, 0, 0):
        mat_r = Matrix.Rotation(rot[0], 4, 'X') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[2], 4, 'Z')
        bmesh.ops.transform(bm, matrix=mat_r, verts=bm.verts)
    for v in bm.verts:
        v.co += Vector(offset)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def bm_icosphere(radius, subdivisions=2, scale=(1, 1, 1), offset=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=radius)
    for v in bm.verts:
        v.co.x *= scale[0]
        v.co.y *= scale[1]
        v.co.z *= scale[2]
        v.co += Vector(offset)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def make_empty(name, location=(0, 0, 0), parent=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.1
    bpy.context.collection.objects.link(e)
    e.location = location
    if parent:
        e.parent = parent
    return e


def export_glb(filepath):
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        export_lights=False,
        export_cameras=False,
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_vertex_color="ACTIVE",
        export_image_format="WEBP",
        export_image_quality=85,
    )


# =====================================================================
# 1. KAI (Anime-Style Ninja) — facing -Y in Blender (+Z up -> -Z forward in Three.js!)
# =====================================================================
def build_kai():
    clear_scene()
    m_primary = make_mat("OutfitPrimary", (0.11, 0.14, 0.30), roughness=0.58)
    m_accent = make_mat("OutfitAccent", (0.21, 0.27, 0.48), roughness=0.48, metallic=0.14)
    m_scarf = make_mat("ScarfMat", (0.88, 0.11, 0.18), roughness=0.52, emission=(0.32, 0.02, 0.04), emission_strength=0.22)
    m_mask = make_mat("MaskMat", (0.08, 0.09, 0.16), roughness=0.62)
    m_hair = make_mat("HairMat", (0.06, 0.07, 0.12), roughness=0.55)
    m_skin = make_mat("SkinMat", (0.88, 0.72, 0.60), roughness=0.55)
    m_eyes = make_mat("EyeGlow", (1.0, 0.72, 0.10), roughness=0.18, emission=(1.0, 0.68, 0.08), emission_strength=2.8)
    m_steel = make_mat("SteelMat", (0.82, 0.87, 0.94), roughness=0.20, metallic=0.88)
    m_wrap = make_mat("WrapMat", (0.14, 0.13, 0.17), roughness=0.70)
    m_gold = make_mat("GoldMat", (0.92, 0.72, 0.24), roughness=0.28, metallic=0.84)

    root = make_empty("KaiRoot", (0, 0, 0))
    # Hips at z=0.90m (sleek anime heroic proportions, total height ~1.78m, grounded at z=0)
    hips = make_empty("Hips", (0, 0, 0.90), parent=root)
    create_mesh_obj("Pelvis", bm_tapered_box(0.30, 0.20, 0.15, 1.04, 0.88, (0, 0, 0), 0.02), m_primary, parent=hips)
    # Layered shinobi obi belt & flowing haori coat tails
    create_mesh_obj("ObiSash", bm_tapered_box(0.35, 0.24, 0.09, 1.02, 0.98, (0, 0, 0.055), 0.015), m_scarf, parent=hips)
    create_mesh_obj("ObiKnot", bm_tapered_box(0.11, 0.08, 0.09, 1.0, 0.9, (0, 0.13, 0.05), 0.012), m_scarf, parent=hips)
    create_mesh_obj("HaoriFlapL", bm_tapered_box(0.14, 0.22, 0.28, 0.82, 1.18, (-0.15, 0.03, -0.11), 0.012), m_primary, parent=hips)
    create_mesh_obj("HaoriFlapR", bm_tapered_box(0.14, 0.22, 0.28, 0.82, 1.18, (0.15, 0.03, -0.11), 0.012), m_primary, parent=hips)
    create_mesh_obj("HaoriBackFlap", bm_tapered_box(0.28, 0.05, 0.30, 0.88, 1.16, (0, 0.125, -0.12), 0.01), m_accent, parent=hips)

    # Torso (layered indigo shinobi vest over dark wrap)
    torso = make_empty("Torso", (0, 0, 0.08), parent=hips)
    create_mesh_obj("ChestInner", bm_tapered_box(0.34, 0.21, 0.43, 1.16, 0.82, (0, 0, 0.215), 0.025), m_wrap, parent=torso)
    create_mesh_obj("HaoriVest", bm_tapered_box(0.39, 0.25, 0.40, 1.18, 0.86, (0, 0.005, 0.22), 0.028), m_primary, parent=torso)
    create_mesh_obj("ChestPlate", bm_tapered_box(0.32, 0.27, 0.22, 1.08, 0.90, (0, -0.01, 0.28), 0.02), m_accent, parent=torso)
    create_mesh_obj("ChestTrim", bm_tapered_box(0.35, 0.26, 0.045, 1.0, 1.0, (0, -0.005, 0.14), 0.008), m_gold, parent=torso)
    # Layered angular shoulder guards
    create_mesh_obj("PauldronL", bm_tapered_box(0.16, 0.20, 0.11, 0.78, 1.15, (-0.24, 0, 0.39), 0.018), m_accent, parent=torso)
    create_mesh_obj("PauldronR", bm_tapered_box(0.16, 0.20, 0.11, 0.78, 1.15, (0.24, 0, 0.39), 0.018), m_accent, parent=torso)

    # Storm Ronin articulated torn-edge travel cloak (4 segments, short enough to never hide path/obstacles)
    m_cloak = make_mat("CloakMat", (0.07, 0.11, 0.24), roughness=0.60)
    cloak_root = make_empty("StormCloak", (0.0, 0.14, 0.42), parent=torso)
    prev_c = cloak_root
    for ci in range(4):
        c_pos = (0.0, 0.0, 0.0) if ci == 0 else (0.0, 0.02, -0.22)
        c_seg = make_empty(f"CloakSeg{ci}", c_pos, parent=prev_c)
        cw = 0.46 + ci * 0.055
        ch = 0.23
        create_mesh_obj(f"CloakMesh{ci}", bm_tapered_box(cw, 0.028, ch, 0.94, 1.06, (0, 0.01, -ch * 0.5), 0.004), m_cloak, parent=c_seg)
        if ci == 3:
            # Torn-edge triangular hem tatters along bottom edge
            for ti, tx in enumerate([-0.22, -0.08, 0.07, 0.21]):
                tatter = bm_cylinder(0.055, 0.006, 0.15, 4, (tx, 0.01, -ch - 0.05), (math.pi, 0, 0))
                create_mesh_obj(f"CloakTatter{ti}", tatter, m_cloak, parent=c_seg)
        prev_c = c_seg

    # Twin crossed katanas on back (+Y is back, -Y is forward)
    for side, ang in [("L", 0.56), ("R", -0.56)]:
        scab = make_empty(f"BackSword{side}", (0.0, 0.155, 0.24), parent=torso)
        scab.rotation_euler = (0.0, ang, 0.0)
        create_mesh_obj(f"Scabbard{side}", bm_tapered_box(0.042, 0.030, 0.66, 0.96, 0.68, (0, 0, 0.02), 0.005), m_wrap, parent=scab)
        create_mesh_obj(f"ScabbardTip{side}", bm_tapered_box(0.036, 0.028, 0.07, 0.9, 0.6, (0, 0, -0.32), 0.004), m_gold, parent=scab)
        create_mesh_obj(f"Guard{side}", bm_cylinder(0.052, 0.052, 0.018, 10, (0, 0, 0.35)), m_gold, parent=scab)
        create_mesh_obj(f"Hilt{side}", bm_cylinder(0.017, 0.019, 0.17, 8, (0, 0, 0.44)), m_scarf, parent=scab)
        create_mesh_obj(f"Pommel{side}", bm_cylinder(0.021, 0.019, 0.026, 8, (0, 0, 0.53)), m_gold, parent=scab)

    # Scarf collar + 6 long dynamic trailing anime scarf segments
    create_mesh_obj("ScarfCollar", bm_cylinder(0.155, 0.168, 0.11, 14, (0, 0.005, 0.44)), m_scarf, parent=torso)
    prev = torso
    for i in range(6):
        pos = (0.0, 0.14, 0.43) if i == 0 else (0.0, 0.24, -0.012)
        seg = make_empty(f"ScarfSeg{i}", pos, parent=prev)
        w = 0.17 - i * 0.017
        t = 0.024 - i * 0.002
        create_mesh_obj(f"ScarfMesh{i}", bm_tapered_box(w, 0.27, t, 0.92, 1.02, (0, 0.125, 0), 0.005), m_scarf, parent=seg)
        prev = seg

    # Anime Head: exposed upper face, half mask, glowing amber eyes, dramatic spiky dark hair
    head = make_empty("Head", (0, 0, 0.46), parent=torso)
    m_hair_streak = make_mat("HairStreakMat", (0.06, 0.07, 0.12), roughness=0.50)
    create_mesh_obj("HeadUpper", bm_icosphere(0.165, 2, (0.94, 0.98, 1.06), (0, 0.0, 0.16)), m_skin, parent=head)
    create_mesh_obj("HalfMask", bm_tapered_box(0.28, 0.26, 0.15, 1.04, 0.80, (0, -0.025, 0.085), 0.025), m_mask, parent=head)
    create_mesh_obj("MaskBridge", bm_tapered_box(0.24, 0.08, 0.045, 1.0, 0.9, (0, -0.145, 0.135), 0.01), m_mask, parent=head)
    create_mesh_obj("Headband", bm_cylinder(0.168, 0.172, 0.052, 14, (0, 0.0, 0.215)), m_scarf, parent=head)
    create_mesh_obj("HeadbandPlate", bm_tapered_box(0.12, 0.032, 0.046, 1.0, 1.0, (0, -0.162, 0.215), 0.005), m_steel, parent=head)
    eye_l = create_mesh_obj("EyeL", bm_tapered_box(0.062, 0.024, 0.026, 0.85, 1.0, (-0.056, -0.158, 0.165), 0.004), m_eyes, parent=head)
    eye_l.rotation_euler = (0.0, -0.12, 0.0)
    eye_r = create_mesh_obj("EyeR", bm_tapered_box(0.062, 0.024, 0.026, 0.85, 1.0, (0.056, -0.158, 0.165), 0.004), m_eyes, parent=head)
    eye_r.rotation_euler = (0.0, 0.12, 0.0)

    # Spiky dark anime hair crown + swept-back spikes + distinct HairStreak locks
    create_mesh_obj("HairCap", bm_icosphere(0.172, 2, (1.0, 1.05, 0.92), (0, 0.025, 0.215)), m_hair, parent=head)
    hair_spikes = [
        (0.0, 0.10, 0.32, -0.58, 0.0, 0.072, 0.26, False),
        (-0.08, 0.09, 0.30, -0.52, 0.34, 0.064, 0.24, False),
        (0.08, 0.09, 0.30, -0.52, -0.34, 0.064, 0.24, True),  # teal streak lock on Storm Ronin
        (-0.14, 0.06, 0.25, -0.45, 0.65, 0.056, 0.21, False),
        (0.14, 0.06, 0.25, -0.45, -0.65, 0.056, 0.21, False),
        (0.0, 0.16, 0.24, -0.95, 0.0, 0.066, 0.24, False),
        (-0.09, 0.15, 0.21, -0.88, 0.38, 0.056, 0.22, False),
        (0.09, 0.15, 0.21, -0.88, -0.38, 0.056, 0.22, True),  # rear streak lock
        (-0.08, -0.12, 0.25, 0.45, 0.22, 0.044, 0.13, False),
        (0.07, -0.12, 0.25, 0.45, -0.22, 0.044, 0.13, True),  # front bang streak
    ]
    for idx, (hx, hy, hz, rx, rz, rad, length, is_streak) in enumerate(hair_spikes):
        tuft = bm_cylinder(rad, 0.008, length, 6, (hx, hy, hz), (rx, 0, rz))
        create_mesh_obj(f"HairSpike{idx}", tuft, m_hair_streak if is_streak else m_hair, parent=head)

    # Arms (wide haori sleeve cuff + cloth forearm wraps + Dual Katanas)
    for side, sx in [("L", -0.25), ("R", 0.25)]:
        uarm = make_empty(f"UpperArm{side}", (sx, 0, 0.37), parent=torso)
        create_mesh_obj(f"UpperArmMesh{side}", bm_tapered_box(0.145, 0.145, 0.26, 0.86, 1.24, (0, 0, -0.12), 0.016), m_primary, parent=uarm)
        farm = make_empty(f"Forearm{side}", (0, 0, -0.26), parent=uarm)
        create_mesh_obj(f"ForearmMesh{side}", bm_tapered_box(0.096, 0.096, 0.26, 1.02, 0.80, (0, 0, -0.125), 0.014), m_wrap, parent=farm)
        create_mesh_obj(f"ArmBracer{side}", bm_tapered_box(0.106, 0.106, 0.14, 1.0, 0.90, (0, 0, -0.14), 0.010), m_accent, parent=farm)
        create_mesh_obj(f"Hand{side}", bm_tapered_box(0.078, 0.084, 0.09, 1.0, 0.84, (0, 0, -0.265), 0.012), m_wrap, parent=farm)

        blade_pivot = make_empty(f"HandSword{side}", (0, -0.02, -0.265), parent=farm)
        create_mesh_obj(f"BladeHilt{side}", bm_cylinder(0.016, 0.016, 0.15, 8, (0, 0, 0), (math.pi / 2, 0, 0)), m_scarf, parent=blade_pivot)
        create_mesh_obj(f"BladeGuard{side}", bm_cylinder(0.048, 0.048, 0.018, 10, (0, -0.08, 0), (math.pi / 2, 0, 0)), m_gold, parent=blade_pivot)
        create_mesh_obj(f"BladeSteel{side}", bm_tapered_box(0.016, 0.68, 0.044, 0.45, 1.0, (0, -0.43, 0), 0.003), m_steel, parent=blade_pivot)

    # Legs (shin guards + ninja sandals grounded at z=0.0)
    for side, sx in [("L", -0.105), ("R", 0.105)]:
        thigh = make_empty(f"Thigh{side}", (sx, 0, -0.04), parent=hips)
        create_mesh_obj(f"ThighMesh{side}", bm_tapered_box(0.145, 0.155, 0.43, 1.06, 0.82, (0, 0, -0.205), 0.018), m_wrap, parent=thigh)
        shin = make_empty(f"Shin{side}", (0, 0, -0.42), parent=thigh)
        create_mesh_obj(f"ShinMesh{side}", bm_tapered_box(0.112, 0.118, 0.38, 1.0, 0.78, (0, 0, -0.185), 0.014), m_wrap, parent=shin)
        create_mesh_obj(f"ShinGuard{side}", bm_tapered_box(0.128, 0.056, 0.25, 0.96, 0.84, (0, -0.056, -0.175), 0.01), m_accent, parent=shin)
        create_mesh_obj(f"Foot{side}", bm_tapered_box(0.118, 0.23, 0.07, 0.94, 1.06, (0, -0.05, -0.405), 0.012), m_mask, parent=shin)
        create_mesh_obj(f"SandalStrap{side}", bm_tapered_box(0.124, 0.12, 0.035, 1.0, 1.0, (0, -0.06, -0.37), 0.006), m_scarf, parent=shin)

    export_glb(os.path.join(OUT_DIR, "kai.glb"))
    print("Exported kai.glb")


# =====================================================================
# 2. SHADOW DEMON (Pursuing Oni) — facing -Y in Blender
# =====================================================================
def build_shadow_demon():
    clear_scene()
    m_body = make_mat("DemonBody", (0.07, 0.05, 0.11), roughness=0.55, metallic=0.18)
    m_armor = make_mat("DemonArmor", (0.14, 0.07, 0.19), roughness=0.42, metallic=0.35)
    m_vein = make_mat("DemonVein", (0.95, 0.12, 0.28), roughness=0.25, emission=(1.0, 0.10, 0.22), emission_strength=2.6)
    m_horn = make_mat("DemonHorn", (0.22, 0.17, 0.20), roughness=0.45)

    root = make_empty("DemonRoot", (0, 0, 0))
    torso = make_empty("DemonTorso", (0, 0, 1.65), parent=root)
    create_mesh_obj("LowerShadow", bm_cylinder(0.45, 0.92, 1.65, 10, (0, 0, -0.825)), m_body, parent=torso)
    create_mesh_obj("UpperTorso", bm_tapered_box(1.75, 1.05, 1.35, 1.25, 0.72, (0, 0, 0.62), 0.08), m_body, parent=torso)
    create_mesh_obj("ChestCore", bm_icosphere(0.36, 2, (1.1, 0.65, 1.2), (0, -0.45, 0.68)), m_vein, parent=torso)
    for side, sx in [("L", -1.12), ("R", 1.12)]:
        create_mesh_obj(f"DemonPauldron{side}", bm_tapered_box(0.68, 0.78, 0.55, 1.2, 0.8, (sx, 0, 1.18), 0.05), m_armor, parent=torso)
        create_mesh_obj(f"DemonSpike{side}", bm_cylinder(0.16, 0.02, 0.75, 6, (sx * 1.12, 0, 1.68), (0, -0.35 if side == "L" else 0.35, 0)), m_horn, parent=torso)

    head = make_empty("DemonHead", (0, -0.15, 1.48), parent=torso)
    create_mesh_obj("DemonSkull", bm_icosphere(0.56, 2, (1.05, 1.05, 1.12), (0, 0, 0.35)), m_armor, parent=head)
    create_mesh_obj("DemonEyeL", bm_tapered_box(0.22, 0.10, 0.09, 0.8, 1.0, (-0.22, -0.52, 0.42), 0.015), m_vein, parent=head)
    create_mesh_obj("DemonEyeR", bm_tapered_box(0.22, 0.10, 0.09, 0.8, 1.0, (0.22, -0.52, 0.42), 0.015), m_vein, parent=head)
    create_mesh_obj("HornL", bm_cylinder(0.15, 0.02, 0.95, 8, (-0.42, -0.08, 0.96), (-0.35, -0.42, 0)), m_horn, parent=head)
    create_mesh_obj("HornR", bm_cylinder(0.15, 0.02, 0.95, 8, (0.42, -0.08, 0.96), (-0.35, 0.42, 0)), m_horn, parent=head)

    jaw = make_empty("DemonJaw", (0, -0.25, 0.12), parent=head)
    create_mesh_obj("JawMesh", bm_tapered_box(0.58, 0.48, 0.24, 1.0, 0.85, (0, -0.15, -0.05), 0.03), m_body, parent=jaw)
    create_mesh_obj("MouthGlow", bm_tapered_box(0.42, 0.18, 0.12, 1.0, 1.0, (0, -0.26, 0.04), 0.01), m_vein, parent=jaw)

    for side, sx in [("L", -1.18), ("R", 1.18)]:
        arm = make_empty(f"DemonArm{side}", (sx, -0.1, 1.05), parent=torso)
        create_mesh_obj(f"DemonUpperArm{side}", bm_tapered_box(0.42, 0.44, 0.95, 1.05, 0.85, (0, -0.18, -0.35), 0.04), m_body, parent=arm)
        create_mesh_obj(f"DemonForearm{side}", bm_tapered_box(0.38, 0.42, 0.95, 1.1, 0.85, (0, -0.68, -0.78), 0.04), m_armor, parent=arm)
        for ci, cx in enumerate([-0.14, 0.0, 0.14]):
            create_mesh_obj(
                f"Claw{side}{ci}",
                bm_cylinder(0.055, 0.008, 0.45, 6, (cx, -1.18, -0.95), (1.15, 0, 0)),
                m_vein,
                parent=arm,
            )

    export_glb(os.path.join(OUT_DIR, "shadow_demon.glb"))
    print("Exported shadow_demon.glb")


# =====================================================================
# 3. TEMPLE PROPS PACK (Obstacles + Layered Scenery Props)
# =====================================================================
def build_temple_props():
    clear_scene()
    m_stone = make_mat("TempleStone", (0.45, 0.48, 0.50), roughness=0.82, image_path=os.path.join(TEX_DIR, "stone_path.png"))
    m_lantern_glow = make_mat("LanternGlow", (1.0, 0.78, 0.35), roughness=0.25, emission=(1.0, 0.72, 0.26), emission_strength=2.5)
    m_torii_red = make_mat("ToriiRed", (0.76, 0.14, 0.12), roughness=0.52)
    m_torii_dark = make_mat("ToriiDark", (0.14, 0.15, 0.19), roughness=0.62)
    m_jade = make_mat("JadeMat", (0.14, 0.85, 0.55), roughness=0.22, metallic=0.18, emission=(0.08, 0.65, 0.40), emission_strength=0.65)
    m_gold = make_mat("CoinGold", (0.94, 0.76, 0.24), roughness=0.25, metallic=0.88)
    m_log = make_mat("LogWood", (0.34, 0.22, 0.14), roughness=0.86)
    m_moss = make_mat("LogMoss", (0.20, 0.46, 0.22), roughness=0.88)
    m_bamboo = make_mat("BambooMat", (0.28, 0.62, 0.28), roughness=0.45, image_path=os.path.join(TEX_DIR, "bamboo_bark.png"))
    m_shoji = make_mat("ShojiPaper", (0.95, 0.90, 0.80), roughness=0.68, image_path=os.path.join(TEX_DIR, "shoji_gate.png"))
    m_shoji_frame = make_mat("ShojiFrame", (0.22, 0.13, 0.08), roughness=0.65)
    m_spike_steel = make_mat("SpikeSteel", (0.72, 0.76, 0.82), roughness=0.26, metallic=0.86)
    m_warn = make_mat("SpikeWarn", (1.0, 0.22, 0.10), roughness=0.35, emission=(1.0, 0.20, 0.06), emission_strength=2.2)
    m_wall_cream = make_mat("TempleWall", (0.86, 0.83, 0.75), roughness=0.78)
    m_roof_slate = make_mat("RoofSlate", (0.16, 0.22, 0.25), roughness=0.62)

    # --- A. StoneLantern ---
    lantern = make_empty("StoneLantern", (0, 0, 0))
    create_mesh_obj("LanternBase", bm_tapered_box(0.62, 0.62, 0.24, 0.82, 1.0, (0, 0, 0.12), 0.02), m_stone, parent=lantern)
    create_mesh_obj("LanternPillar", bm_cylinder(0.18, 0.15, 1.15, 8, (0, 0, 0.815)), m_stone, parent=lantern)
    create_mesh_obj("LanternTray", bm_tapered_box(0.56, 0.56, 0.16, 1.1, 0.75, (0, 0, 1.47), 0.02), m_stone, parent=lantern)
    create_mesh_obj("LanternCore", bm_tapered_box(0.32, 0.32, 0.38, 1.0, 1.0, (0, 0, 1.74), 0.01), m_lantern_glow, parent=lantern)
    create_mesh_obj("LanternRoof", bm_tapered_box(0.86, 0.86, 0.28, 0.28, 1.08, (0, 0, 2.06), 0.03), m_stone, parent=lantern)
    create_mesh_obj("LanternFinial", bm_icosphere(0.10, 1, (1, 1, 1.3), (0, 0, 2.26)), m_stone, parent=lantern)

    # --- B. ToriiGate ---
    torii = make_empty("ToriiGate", (0, 0, 0))
    for side, sx in [("L", -3.9), ("R", 3.9)]:
        create_mesh_obj(f"ToriiFoot{side}", bm_cylinder(0.46, 0.40, 0.70, 10, (sx, 0, 0.35)), m_torii_dark, parent=torii)
        create_mesh_obj(f"ToriiPillar{side}", bm_cylinder(0.34, 0.28, 5.2, 10, (sx, 0, 3.2)), m_torii_red, parent=torii)
    create_mesh_obj("ToriiNuki", bm_tapered_box(9.6, 0.32, 0.36, 1.0, 1.0, (0, 0, 4.75), 0.03), m_torii_red, parent=torii)
    create_mesh_obj("ToriiKasagi", bm_tapered_box(10.8, 0.68, 0.44, 1.05, 0.92, (0, 0, 5.75), 0.04), m_torii_red, parent=torii)
    create_mesh_obj("ToriiCap", bm_tapered_box(11.1, 0.78, 0.22, 1.02, 0.98, (0, 0, 6.08), 0.03), m_torii_dark, parent=torii)
    create_mesh_obj("ToriiPlaque", bm_tapered_box(0.95, 0.26, 0.78, 1.0, 1.0, (0, 0, 5.25), 0.02), m_torii_dark, parent=torii)

    # --- C. JadeCoin ---
    coin = make_empty("JadeCoin", (0, 0, 0))
    create_mesh_obj("CoinRim", bm_cylinder(0.36, 0.36, 0.09, 8, (0, 0, 0.36), (math.pi / 2, 0, 0)), m_gold, parent=coin)
    create_mesh_obj("CoinDisc", bm_cylinder(0.30, 0.30, 0.11, 8, (0, 0, 0.36), (math.pi / 2, 0, 0)), m_jade, parent=coin)
    create_mesh_obj("CoinCenter", bm_tapered_box(0.11, 0.13, 0.11, 1.0, 1.0, (0, 0, 0.36), 0.005), m_gold, parent=coin)

    # --- D. FallenLog ---
    log = make_empty("FallenLog", (0, 0, 0))
    create_mesh_obj("LogTrunk", bm_cylinder(0.41, 0.37, 2.05, 10, (0, 0, 0.41), (0, math.pi / 2, 0)), m_log, parent=log)
    create_mesh_obj("LogMossA", bm_icosphere(0.24, 1, (1.8, 0.9, 0.45), (-0.35, -0.05, 0.76)), m_moss, parent=log)
    create_mesh_obj("LogMossB", bm_icosphere(0.20, 1, (1.5, 0.8, 0.40), (0.42, 0.06, 0.74)), m_moss, parent=log)

    # --- E. BambooBeam ---
    beam = make_empty("BambooBeam", (0, 0, 0))
    for side, sx in [("L", -1.02), ("R", 1.02)]:
        create_mesh_obj(f"BeamPost{side}", bm_cylinder(0.11, 0.095, 2.15, 8, (sx, 0, 1.075)), m_bamboo, parent=beam)
    create_mesh_obj("BeamBarA", bm_cylinder(0.15, 0.15, 2.30, 10, (0, 0, 1.48), (0, math.pi / 2, 0)), m_bamboo, parent=beam)
    create_mesh_obj("BeamBarB", bm_cylinder(0.13, 0.13, 2.25, 10, (0, 0, 1.82), (0, math.pi / 2, 0)), m_bamboo, parent=beam)
    create_mesh_obj("BeamSign", bm_tapered_box(1.55, 0.08, 0.42, 1.0, 1.0, (0, -0.14, 1.64), 0.01), m_torii_red, parent=beam)

    # --- F. ShojiGate ---
    shoji = make_empty("ShojiGate", (0, 0, 0))
    create_mesh_obj("ShojiPanel", bm_tapered_box(1.88, 0.10, 2.18, 1.0, 1.0, (0, 0, 1.18), 0.008), m_shoji, parent=shoji)
    create_mesh_obj("ShojiPostL", bm_tapered_box(0.14, 0.18, 2.36, 1.0, 1.0, (-0.98, 0, 1.18), 0.015), m_shoji_frame, parent=shoji)
    create_mesh_obj("ShojiPostR", bm_tapered_box(0.14, 0.18, 2.36, 1.0, 1.0, (0.98, 0, 1.18), 0.015), m_shoji_frame, parent=shoji)
    create_mesh_obj("ShojiTop", bm_tapered_box(2.22, 0.22, 0.18, 1.0, 1.0, (0, 0, 2.32), 0.015), m_shoji_frame, parent=shoji)
    create_mesh_obj("ShojiSeal", bm_tapered_box(0.42, 0.14, 0.42, 1.0, 1.0, (0, -0.02, 1.25), 0.01), m_warn, parent=shoji)

    # --- G. SpikeTrap ---
    trap = make_empty("SpikeTrap", (0, 0, 0))
    create_mesh_obj("TrapBase", bm_tapered_box(1.95, 1.35, 0.14, 0.95, 1.0, (0, 0, 0.07), 0.015), m_stone, parent=trap)
    create_mesh_obj("TrapWarnStrip", bm_tapered_box(1.88, 0.16, 0.05, 1.0, 1.0, (0, -0.58, 0.15), 0.006), m_warn, parent=trap)
    spikes_grp = make_empty("SpikeBlades", (0, 0, 0.10), parent=trap)
    for ix in [-0.62, -0.21, 0.21, 0.62]:
        for iy in [-0.26, 0.26]:
            create_mesh_obj(
                f"Spike_{ix:.1f}_{iy:.1f}",
                bm_cylinder(0.11, 0.012, 0.92, 6, (ix, iy, 0.46)),
                m_spike_steel,
                parent=spikes_grp,
            )

    # --- H. TempleBuilding (2-tier Pagoda Shrine, ~8m wide, 12.5m tall) ---
    pagoda = make_empty("TempleBuilding", (0, 0, 0))
    create_mesh_obj("PagodaFoundation", bm_tapered_box(7.8, 7.8, 1.2, 0.94, 1.04, (0, 0, 0.6), 0.08), m_stone, parent=pagoda)
    create_mesh_obj("PagodaCore1", bm_tapered_box(5.6, 5.6, 3.6, 0.96, 1.0, (0, 0, 3.0), 0.05), m_wall_cream, parent=pagoda)
    create_mesh_obj("PagodaWindow1", bm_tapered_box(5.78, 2.2, 1.6, 1.0, 1.0, (0, 0, 3.0), 0.02), m_lantern_glow, parent=pagoda)
    create_mesh_obj("PagodaWindow1B", bm_tapered_box(2.2, 5.78, 1.6, 1.0, 1.0, (0, 0, 3.0), 0.02), m_lantern_glow, parent=pagoda)
    for px in [-2.6, 2.6]:
        for py in [-2.6, 2.6]:
            create_mesh_obj(f"PagodaCol_{px}_{py}", bm_cylinder(0.24, 0.22, 3.6, 8, (px, py, 3.0)), m_torii_red, parent=pagoda)
    create_mesh_obj("PagodaRoof1", bm_tapered_box(8.8, 8.8, 1.35, 0.56, 1.08, (0, 0, 5.45), 0.08), m_roof_slate, parent=pagoda)
    create_mesh_obj("PagodaCore2", bm_tapered_box(4.2, 4.2, 2.8, 0.95, 1.0, (0, 0, 7.4), 0.04), m_torii_red, parent=pagoda)
    create_mesh_obj("PagodaWindow2", bm_tapered_box(4.36, 1.6, 1.1, 1.0, 1.0, (0, 0, 7.4), 0.02), m_lantern_glow, parent=pagoda)
    create_mesh_obj("PagodaRoof2", bm_tapered_box(7.0, 7.0, 1.45, 0.30, 1.10, (0, 0, 9.45), 0.08), m_roof_slate, parent=pagoda)
    create_mesh_obj("PagodaSpire", bm_cylinder(0.22, 0.04, 2.2, 8, (0, 0, 11.2)), m_gold, parent=pagoda)

    # --- I. GuardianStatue (Carved Stone Temple Fox/Guardian on Pedestal, ~4.2m tall) ---
    statue = make_empty("GuardianStatue", (0, 0, 0))
    create_mesh_obj("StatueBase", bm_tapered_box(2.6, 2.6, 0.85, 0.88, 1.06, (0, 0, 0.425), 0.05), m_stone, parent=statue)
    create_mesh_obj("StatuePlinth", bm_tapered_box(1.9, 1.9, 0.75, 0.94, 1.0, (0, 0, 1.225), 0.04), m_stone, parent=statue)
    create_mesh_obj("StatueBody", bm_tapered_box(1.35, 1.55, 1.55, 0.74, 1.08, (0, 0, 2.35), 0.08), m_stone, parent=statue)
    create_mesh_obj("StatueHead", bm_icosphere(0.62, 2, (0.95, 1.1, 1.0), (0, -0.15, 3.45)), m_stone, parent=statue)
    create_mesh_obj("StatueEarL", bm_cylinder(0.18, 0.03, 0.65, 6, (-0.36, -0.05, 4.10), (0.1, -0.25, 0)), m_stone, parent=statue)
    create_mesh_obj("StatueEarR", bm_cylinder(0.18, 0.03, 0.65, 6, (0.36, -0.05, 4.10), (0.1, 0.25, 0)), m_stone, parent=statue)
    create_mesh_obj("StatueOrb", bm_icosphere(0.24, 1, (1, 1, 1), (0, -0.78, 2.55)), m_jade, parent=statue)
    create_mesh_obj("StatueMoss", bm_icosphere(0.55, 1, (1.4, 1.1, 0.35), (0.3, 0.2, 1.62)), m_moss, parent=statue)

    # --- J. GardenBridge (Arched Vermilion Temple Footbridge, ~8.5m span) ---
    bridge = make_empty("GardenBridge", (0, 0, 0))
    for i in range(5):
        t = (i - 2) / 2.0  # -1..1
        bx = t * 3.4
        arch_z = (1.0 - t * t) * 1.15 + 0.55
        rot_y = -t * 0.32
        deck_bm = bm_tapered_box(1.9, 2.6, 0.24, 1.0, 1.0, (0, 0, 0), 0.02)
        bmesh.ops.transform(deck_bm, matrix=Matrix.Rotation(rot_y, 4, 'Y'), verts=deck_bm.verts)
        create_mesh_obj(f"BridgeDeck{i}", deck_bm, m_log, location=(bx, 0, arch_z), parent=bridge)
        for ry in [-1.18, 1.18]:
            create_mesh_obj(f"BridgePost_{i}_{ry}", bm_cylinder(0.09, 0.08, 1.05, 6, (bx, ry, arch_z + 0.55)), m_torii_red, parent=bridge)
    for ry in [-1.18, 1.18]:
        create_mesh_obj(f"BridgeRail_{ry}", bm_tapered_box(8.4, 0.14, 0.14, 1.0, 1.0, (0, ry, 2.08), 0.02), m_torii_red, parent=bridge)

    # --- K. FortressTower (Frozen Mountain Fortress Watchtower, ~7m wide, 14m tall) ---
    m_snow = make_mat("SnowCap", (0.90, 0.95, 0.99), roughness=0.45)
    m_ice = make_mat("IceCrystal", (0.58, 0.86, 0.98), roughness=0.18, metallic=0.12, emission=(0.12, 0.45, 0.72), emission_strength=0.45)
    tower = make_empty("FortressTower", (0, 0, 0))
    create_mesh_obj("FortressBase", bm_tapered_box(6.4, 6.4, 5.5, 0.82, 1.08, (0, 0, 2.75), 0.12), m_stone, parent=tower)
    create_mesh_obj("FortressSnowLedge", bm_tapered_box(5.8, 5.8, 0.42, 1.0, 0.95, (0, 0, 5.55), 0.06), m_snow, parent=tower)
    create_mesh_obj("FortressRoom", bm_tapered_box(4.6, 4.6, 3.8, 0.96, 1.0, (0, 0, 7.6), 0.06), m_torii_dark, parent=tower)
    create_mesh_obj("FortressBeacon", bm_tapered_box(4.78, 1.6, 1.2, 1.0, 1.0, (0, 0, 7.7), 0.02), m_ice, parent=tower)
    create_mesh_obj("FortressRoof", bm_tapered_box(7.4, 7.4, 1.85, 0.34, 1.08, (0, 0, 10.35), 0.08), m_roof_slate, parent=tower)
    create_mesh_obj("FortressSnowRoof", bm_tapered_box(7.1, 7.1, 0.45, 0.36, 1.04, (0, 0, 11.35), 0.06), m_snow, parent=tower)
    create_mesh_obj("FortressSpire", bm_cylinder(0.20, 0.04, 2.0, 8, (0, 0, 12.4)), m_ice, parent=tower)

    # --- L. SnowBoulder (Rolling snow/ice boulder hazard, radius ~0.88m, grounded at z=0) ---
    boulder = make_empty("SnowBoulder", (0, 0, 0))
    create_mesh_obj("BoulderCore", bm_icosphere(0.86, 2, (1.02, 0.96, 0.98), (0, 0, 0.86)), m_snow, parent=boulder)
    create_mesh_obj("BoulderIceA", bm_icosphere(0.42, 1, (1.1, 0.8, 1.0), (0.48, 0.25, 1.05)), m_ice, parent=boulder)
    create_mesh_obj("BoulderIceB", bm_icosphere(0.38, 1, (0.9, 1.1, 0.85), (-0.45, -0.32, 0.72)), m_ice, parent=boulder)

    export_glb(os.path.join(OUT_DIR, "temple_props.glb"))
    print("Exported temple_props.glb")


if __name__ == "__main__":
    build_kai()
    build_shadow_demon()
    build_temple_props()
