#!/usr/bin/env python3
"""Headless Blender script to build detailed, semi-realistic cinematic Bamboo Temple
architectural props for Last Lantern (assets/models/bamboo_temple_props.glb).

Only used for the Bamboo Temple world; temple_props.glb remains untouched for
all obstacles and other worlds (Frozen Fortress, Lava Caves, Moonlit Village).
"""
import math
import os
import shutil
import bpy
import bmesh
from mathutils import Vector, Matrix

OUT_DIR = "/workspace/assets/models"
TEX_DIR = "/workspace/assets/textures"
TMP_DIR = "/tmp/bamboo_temple_tex"
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(TMP_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def load_tex_img(path):
    if not path or not os.path.exists(path):
        return None
    dst = os.path.join(TMP_DIR, os.path.basename(path))
    shutil.copy2(path, dst)
    img = bpy.data.images.load(dst, check_existing=True)
    img.pack()
    return img


def make_mat(name, color, roughness=0.65, metallic=0.0, emission=None, emission_strength=0.0, image_path=None):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic

    img = load_tex_img(image_path)
    if img is not None:
        tex_node = nt.nodes.new("ShaderNodeTexImage")
        tex_node.image = img
        nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = (*color[:3], 1.0)

    if emission is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*emission[:3], 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_uv_and_ao(obj, uv_scale=0.35, moss_top=False):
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
                u, v = co.x * uv_scale, co.y * uv_scale
            elif abs(n.x) >= abs(n.y):
                u, v = co.y * uv_scale, co.z * uv_scale
            else:
                u, v = co.x * uv_scale, co.z * uv_scale
            loop[uv_layer].uv = (u + 0.5, v + 0.5)
            t = (co.z - min_z) / span_z
            ao = 0.62 + 0.38 * t
            if moss_top and n.z > 0.55:
                loop[col_layer] = (ao * 0.72, ao * 0.96, ao * 0.68, 1.0)
            else:
                loop[col_layer] = (ao, ao, ao, 1.0)

    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def create_mesh_obj(name, bm, mat, location=(0, 0, 0), parent=None, uv_scale=0.35, moss_top=False):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    add_uv_and_ao(obj, uv_scale=uv_scale, moss_top=moss_top)
    obj.location = location
    if parent:
        obj.parent = parent
    return obj


def make_empty(name, location=(0, 0, 0), parent=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.1
    bpy.context.collection.objects.link(e)
    e.location = location
    if parent:
        e.parent = parent
    return e


def bm_box(sx, sy, sz, taper_top=1.0, taper_bot=1.0, offset=(0, 0, 0), bevel=0.02):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        s = taper_top if v.co.z > 0 else taper_bot
        v.co.x = v.co.x * sx * s + offset[0]
        v.co.y = v.co.y * sy * s + offset[1]
        v.co.z = v.co.z * sz + offset[2]
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect="EDGES")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def bm_cyl(r_bot, r_top, depth, segs=12, offset=(0, 0, 0), rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r_bot, radius2=r_top, depth=depth)
    if rot != (0, 0, 0):
        mat_r = Matrix.Rotation(rot[0], 4, 'X') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[2], 4, 'Z')
        bmesh.ops.transform(bm, matrix=mat_r, verts=bm.verts)
    for v in bm.verts:
        v.co += Vector(offset)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def bm_curved_pagoda_roof(base_w, base_d, top_w, top_d, height, eave_curl=0.45, segs=4, thickness=0.22, offset=(0, 0, 0)):
    """Builds a traditional Japanese curved concave pagoda roof with upturned eaves."""
    bm = bmesh.new()
    rings = []
    for i in range(segs + 1):
        t = i / float(segs)  # 0 = bottom eave, 1 = top ridge
        # Concave sweep: steeper near top, flaring gracefully out at bottom
        ease = t * t * 0.65 + t * 0.35
        hw = (base_w * 0.5) * (1.0 - ease) + (top_w * 0.5) * ease
        hd = (base_d * 0.5) * (1.0 - ease) + (top_d * 0.5) * ease
        # Upturned corner flare at bottom eave
        curl_factor = (1.0 - t) ** 2.2
        z_base = t * height
        # 8-point perimeter (corners + mid-edges so corners can curl up higher!)
        pts = [
            (-hw, -hd, z_base + eave_curl * curl_factor),
            (0.0, -hd * (1.0 - 0.04 * curl_factor), z_base + eave_curl * 0.18 * curl_factor),
            (hw, -hd, z_base + eave_curl * curl_factor),
            (hw * (1.0 - 0.04 * curl_factor), 0.0, z_base + eave_curl * 0.18 * curl_factor),
            (hw, hd, z_base + eave_curl * curl_factor),
            (0.0, hd * (1.0 - 0.04 * curl_factor), z_base + eave_curl * 0.18 * curl_factor),
            (-hw, hd, z_base + eave_curl * curl_factor),
            (-hw * (1.0 - 0.04 * curl_factor), 0.0, z_base + eave_curl * 0.18 * curl_factor),
        ]
        ring = [bm.verts.new((px + offset[0], py + offset[1], pz + offset[2])) for px, py, pz in pts]
        rings.append(ring)

    # Connect rings
    for r in range(segs):
        a = rings[r]
        b = rings[r + 1]
        for k in range(8):
            kn = (k + 1) % 8
            bm.faces.new((a[k], a[kn], b[kn], b[k]))

    # Cap top
    bm.faces.new(rings[-1])

    # Solidify slightly downward for eaves overhang underside
    ret = bmesh.ops.extrude_face_region(bm, geom=list(bm.faces))
    extruded_verts = [e for e in ret["geom"] if isinstance(e, bmesh.types.BMVert)]
    for v in extruded_verts:
        v.co.z -= thickness
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def bm_displaced_rock(radius, subdiv=2, scale=(1.0, 1.0, 1.0), seed=1.0, offset=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=radius)
    for v in bm.verts:
        nx, ny, nz = v.co.x, v.co.y, v.co.z
        n1 = math.sin(nx * 2.7 + seed) * math.cos(ny * 2.3 - seed * 1.4) * 0.18
        n2 = math.sin(nz * 3.9 + seed * 2.1) * 0.12
        disp = 1.0 + n1 + n2
        v.co.x = v.co.x * scale[0] * disp + offset[0]
        v.co.y = v.co.y * scale[1] * disp + offset[1]
        # Flatten bottom slightly so rocks sit naturally in ground
        z_val = v.co.z * scale[2] * disp
        if z_val < -radius * scale[2] * 0.45:
            z_val = -radius * scale[2] * 0.45
        v.co.z = z_val + offset[2]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def build_bamboo_temple_props():
    clear_scene()

    m_stone = make_mat(
        "BambooTempleStone",
        (0.46, 0.48, 0.45),
        roughness=0.86,
        image_path=os.path.join(TEX_DIR, "bamboo_stone_albedo.png"),
    )
    m_roof = make_mat(
        "CurvedRoofTile",
        (0.18, 0.22, 0.24),
        roughness=0.58,
        image_path=os.path.join(TEX_DIR, "temple_roof_tiles.png"),
    )
    m_wood_dark = make_mat("AgedCedarWood", (0.24, 0.15, 0.10), roughness=0.76)
    m_wood_vermilion = make_mat("TempleLacquerRed", (0.58, 0.14, 0.11), roughness=0.46)
    m_plaster = make_mat("TemplePlaster", (0.86, 0.82, 0.72), roughness=0.82)
    m_gold = make_mat("TempleBronzeGold", (0.82, 0.64, 0.26), roughness=0.34, metallic=0.78)
    m_lantern_glow = make_mat(
        "WarmPaperGlow",
        (1.0, 0.82, 0.48),
        roughness=0.32,
        emission=(1.0, 0.72, 0.30),
        emission_strength=2.2,
    )
    m_moss = make_mat("VelvetMoss", (0.22, 0.44, 0.20), roughness=0.92)
    m_cliff = make_mat(
        "MossyCliffRock",
        (0.30, 0.34, 0.31),
        roughness=0.90,
        image_path=os.path.join(TEX_DIR, "bamboo_stone_albedo.png"),
    )

    # =================================================================
    # 1. BambooPagoda (Grand 2-tier Curved-Roof Temple Pavilion)
    # =================================================================
    pagoda = make_empty("BambooPagoda", (0, 0, 0))
    # Tiered stone foundation + front stone steps
    create_mesh_obj("PagodaBase1", bm_box(8.8, 8.8, 0.75, 0.96, 1.04, (0, 0, 0.375), 0.06), m_stone, parent=pagoda, moss_top=True)
    create_mesh_obj("PagodaBase2", bm_box(7.8, 7.8, 0.55, 0.98, 1.02, (0, 0, 1.02), 0.05), m_stone, parent=pagoda, moss_top=True)
    # Wooden veranda deck & railings
    create_mesh_obj("PagodaDeck", bm_box(7.4, 7.4, 0.22, 1.0, 1.0, (0, 0, 1.40), 0.02), m_wood_dark, parent=pagoda)
    for rx in [-3.45, 3.45]:
        create_mesh_obj(f"PagodaRailX_{rx}", bm_box(0.14, 7.0, 0.14, 1.0, 1.0, (rx, 0, 2.25), 0.01), m_wood_vermilion, parent=pagoda)
    for ry in [-3.45, 3.45]:
        create_mesh_obj(f"PagodaRailY_{ry}", bm_box(7.0, 0.14, 0.14, 1.0, 1.0, (0, ry, 2.25), 0.01), m_wood_vermilion, parent=pagoda)

    # First-floor core walls + warm shoji lattice windows
    create_mesh_obj("PagodaWall1", bm_box(5.4, 5.4, 3.5, 0.98, 1.0, (0, 0, 3.25), 0.03), m_plaster, parent=pagoda)
    create_mesh_obj("PagodaWin1A", bm_box(5.52, 2.4, 1.75, 1.0, 1.0, (0, 0, 3.35), 0.01), m_lantern_glow, parent=pagoda)
    create_mesh_obj("PagodaWin1B", bm_box(2.4, 5.52, 1.75, 1.0, 1.0, (0, 0, 3.35), 0.01), m_lantern_glow, parent=pagoda)
    # 12 perimeter wooden pillars on stone plinths
    pillar_coords = [
        (-3.2, -3.2), (0.0, -3.2), (3.2, -3.2),
        (-3.2, 3.2), (0.0, 3.2), (3.2, 3.2),
        (-3.2, 0.0), (3.2, 0.0),
    ]
    for idx, (px, py) in enumerate(pillar_coords):
        create_mesh_obj(f"PagodaPlinth_{idx}", bm_cyl(0.30, 0.25, 0.24, 8, (px, py, 1.56)), m_stone, parent=pagoda)
        create_mesh_obj(f"PagodaPillar_{idx}", bm_cyl(0.21, 0.19, 3.55, 10, (px, py, 3.35)), m_wood_vermilion, parent=pagoda)
    # Crossbeams under first roof
    create_mesh_obj("PagodaBeam1", bm_box(7.0, 7.0, 0.30, 1.0, 1.0, (0, 0, 5.05), 0.02), m_wood_dark, parent=pagoda)

    # First-tier curved upturned tiled roof
    create_mesh_obj(
        "PagodaRoof1",
        bm_curved_pagoda_roof(10.6, 10.6, 4.6, 4.6, 1.85, eave_curl=0.58, segs=4, thickness=0.22, offset=(0, 0, 5.05)),
        m_roof,
        parent=pagoda,
        uv_scale=0.28,
    )

    # Second-floor core + pillars + warm windows
    create_mesh_obj("PagodaWall2", bm_box(4.2, 4.2, 2.7, 0.97, 1.0, (0, 0, 7.9), 0.03), m_plaster, parent=pagoda)
    create_mesh_obj("PagodaWin2A", bm_box(4.32, 1.7, 1.25, 1.0, 1.0, (0, 0, 7.95), 0.01), m_lantern_glow, parent=pagoda)
    create_mesh_obj("PagodaWin2B", bm_box(1.7, 4.32, 1.25, 1.0, 1.0, (0, 0, 7.95), 0.01), m_lantern_glow, parent=pagoda)
    for px in [-2.25, 2.25]:
        for py in [-2.25, 2.25]:
            create_mesh_obj(f"PagodaPillar2_{px}_{py}", bm_cyl(0.17, 0.15, 2.75, 8, (px, py, 7.95)), m_wood_vermilion, parent=pagoda)

    # Second-tier curved upturned tiled roof + ridge + bronze spire
    create_mesh_obj(
        "PagodaRoof2",
        bm_curved_pagoda_roof(8.4, 8.4, 1.1, 1.1, 2.15, eave_curl=0.62, segs=4, thickness=0.20, offset=(0, 0, 9.2)),
        m_roof,
        parent=pagoda,
        uv_scale=0.28,
    )
    create_mesh_obj("PagodaRidgeCap", bm_box(1.5, 1.5, 0.34, 0.75, 1.0, (0, 0, 11.45), 0.04), m_gold, parent=pagoda)
    create_mesh_obj("PagodaSpire", bm_cyl(0.18, 0.03, 2.35, 8, (0, 0, 12.75)), m_gold, parent=pagoda)

    # =================================================================
    # 2. BambooShrine (Single-Tier Wayside Tea Pavilion / Shrine)
    # =================================================================
    shrine = make_empty("BambooShrine", (0, 0, 0))
    create_mesh_obj("ShrineBase", bm_box(5.6, 4.8, 0.65, 0.96, 1.04, (0, 0, 0.325), 0.05), m_stone, parent=shrine, moss_top=True)
    create_mesh_obj("ShrineFloor", bm_box(5.1, 4.3, 0.18, 1.0, 1.0, (0, 0, 0.72), 0.02), m_wood_dark, parent=shrine)
    # 4 corner wooden pillars + rear sanctuary wall
    for px in [-2.15, 2.15]:
        for py in [-1.75, 1.75]:
            create_mesh_obj(f"ShrinePost_{px}_{py}", bm_cyl(0.17, 0.15, 3.0, 10, (px, py, 2.28)), m_wood_vermilion, parent=shrine)
    create_mesh_obj("ShrineBackWall", bm_box(4.2, 0.28, 2.7, 1.0, 1.0, (0, 1.65, 2.15), 0.02), m_plaster, parent=shrine)
    create_mesh_obj("ShrineAltar", bm_box(2.2, 0.85, 0.95, 1.0, 1.0, (0, 0.85, 1.28), 0.02), m_wood_dark, parent=shrine)
    # Warm hanging paper lanterns under front eaves
    for lx in [-1.35, 1.35]:
        create_mesh_obj(f"ShrineLantern_{lx}", bm_cyl(0.24, 0.24, 0.56, 10, (lx, -1.65, 3.15)), m_lantern_glow, parent=shrine)
        create_mesh_obj(f"ShrineLanternCap_{lx}", bm_cyl(0.26, 0.22, 0.08, 10, (lx, -1.65, 3.45)), m_wood_dark, parent=shrine)
    # Swept curved tiled roof
    create_mesh_obj(
        "ShrineRoof",
        bm_curved_pagoda_roof(7.2, 6.2, 1.6, 0.9, 1.75, eave_curl=0.52, segs=4, thickness=0.18, offset=(0, 0, 3.65)),
        m_roof,
        parent=shrine,
        uv_scale=0.30,
    )
    create_mesh_obj("ShrineRidge", bm_box(2.1, 0.42, 0.28, 0.85, 1.0, (0, 0, 5.48), 0.03), m_gold, parent=shrine)

    # =================================================================
    # 3. BambooStatue (Carved Weathered Stone Guardian on Mossy Pedestal)
    # =================================================================
    statue = make_empty("BambooStatue", (0, 0, 0))
    create_mesh_obj("StatStep1", bm_box(2.7, 2.7, 0.45, 0.92, 1.05, (0, 0, 0.225), 0.05), m_stone, parent=statue, moss_top=True)
    create_mesh_obj("StatStep2", bm_box(2.1, 2.1, 0.55, 0.95, 1.02, (0, 0, 0.72), 0.04), m_stone, parent=statue, moss_top=True)
    create_mesh_obj("StatPlinth", bm_box(1.65, 1.65, 0.75, 0.96, 1.0, (0, 0, 1.35), 0.04), m_stone, parent=statue, moss_top=True)
    # Seated guardian lion/fox torso & haunches
    create_mesh_obj("StatHaunch", bm_displaced_rock(0.66, 2, (1.05, 1.2, 0.95), 1.3, (0, 0.12, 2.18)), m_stone, parent=statue, moss_top=True)
    create_mesh_obj("StatChest", bm_box(1.15, 1.05, 1.15, 0.82, 1.08, (0, -0.10, 2.78), 0.09), m_stone, parent=statue, moss_top=True)
    create_mesh_obj("StatLegL", bm_cyl(0.20, 0.18, 1.05, 8, (-0.36, -0.42, 2.22)), m_stone, parent=statue)
    create_mesh_obj("StatLegR", bm_cyl(0.20, 0.18, 1.05, 8, (0.36, -0.42, 2.22)), m_stone, parent=statue)
    # Sculpted head, snout, ears & moss cap
    create_mesh_obj("StatHead", bm_displaced_rock(0.52, 2, (0.95, 1.12, 1.0), 2.7, (0, -0.22, 3.62)), m_stone, parent=statue, moss_top=True)
    create_mesh_obj("StatSnout", bm_box(0.42, 0.45, 0.30, 0.75, 1.0, (0, -0.68, 3.52), 0.05), m_stone, parent=statue)
    create_mesh_obj("StatEarL", bm_cyl(0.15, 0.025, 0.58, 6, (-0.32, -0.10, 4.18), (0.12, -0.28, 0)), m_stone, parent=statue)
    create_mesh_obj("StatEarR", bm_cyl(0.15, 0.025, 0.58, 6, (0.32, -0.10, 4.18), (0.12, 0.28, 0)), m_stone, parent=statue)
    create_mesh_obj("StatMossPatch", bm_displaced_rock(0.46, 1, (1.35, 1.1, 0.35), 4.1, (0.28, 0.24, 1.82)), m_moss, parent=statue)

    # =================================================================
    # 4. BambooBridge (Arched Vermilion & Timber Temple Footbridge)
    # =================================================================
    bridge = make_empty("BambooBridge", (0, 0, 0))
    # Stone bank abutments on both ends
    for sx in [-4.55, 4.55]:
        create_mesh_obj(f"BridgeAbut_{sx}", bm_box(1.35, 3.2, 0.95, 0.94, 1.06, (sx, 0, 0.475), 0.06), m_stone, parent=bridge, moss_top=True)
    # 9 curved timber deck segments + vermilion posts + curved rail segments
    seg_n = 9
    for i in range(seg_n):
        t = (i - (seg_n - 1) * 0.5) / ((seg_n - 1) * 0.5)  # -1..1
        bx = t * 3.9
        arch_z = (1.0 - t * t) * 1.45 + 0.62
        slope = -t * 0.42
        plank_bm = bm_box(1.08, 2.75, 0.20, 1.0, 1.0, (0, 0, 0), 0.015)
        bmesh.ops.transform(plank_bm, matrix=Matrix.Rotation(slope, 4, 'Y'), verts=plank_bm.verts)
        create_mesh_obj(f"BridgeDeck_{i}", plank_bm, m_wood_dark, location=(bx, 0, arch_z), parent=bridge)

        if i % 2 == 0:
            for ry in [-1.26, 1.26]:
                create_mesh_obj(f"BridgePost_{i}_{ry}", bm_cyl(0.085, 0.075, 1.08, 8, (bx, ry, arch_z + 0.56)), m_wood_vermilion, parent=bridge)
                create_mesh_obj(f"BridgeCap_{i}_{ry}", bm_cyl(0.10, 0.06, 0.16, 8, (bx, ry, arch_z + 1.16)), m_gold, parent=bridge)

        if i < seg_n - 1:
            t_next = ((i + 1) - (seg_n - 1) * 0.5) / ((seg_n - 1) * 0.5)
            bx_n = t_next * 3.9
            az_n = (1.0 - t_next * t_next) * 1.45 + 0.62
            mid_x = (bx + bx_n) * 0.5
            mid_z = (arch_z + az_n) * 0.5
            seg_len = math.hypot(bx_n - bx, az_n - arch_z) + 0.08
            seg_ang = -math.atan2(az_n - arch_z, bx_n - bx)
            for ry in [-1.26, 1.26]:
                rail_bm = bm_box(seg_len, 0.12, 0.12, 1.0, 1.0, (0, 0, 0), 0.015)
                bmesh.ops.transform(rail_bm, matrix=Matrix.Rotation(seg_ang, 4, 'Y'), verts=rail_bm.verts)
                create_mesh_obj(f"BridgeRail_{i}_{ry}", rail_bm, m_wood_vermilion, location=(mid_x, ry, mid_z + 0.96), parent=bridge)

    # =================================================================
    # 5. BambooWaterfallCliff (Sculpted Tiered Mossy Cliff Formation)
    # =================================================================
    wf_cliff = make_empty("BambooWaterfallCliff", (0, 0, 0))
    rock_specs = [
        # Main cliff massif tiers
        (4.8, (1.15, 1.05, 1.65), 1.1, (0.0, 0.0, 6.2)),
        (4.2, (1.05, 1.25, 1.35), 2.3, (-0.4, -3.2, 4.6)),
        (4.1, (1.05, 1.20, 1.40), 3.7, (-0.3, 3.1, 4.9)),
        (3.4, (1.10, 1.15, 1.05), 4.9, (1.2, -1.6, 9.8)),
        (3.2, (1.05, 1.10, 1.00), 6.2, (1.0, 1.8, 10.2)),
        # Lower rocky boulders framing splash basin
        (2.4, (1.1, 1.2, 0.85), 7.4, (-2.6, -3.1, 1.4)),
        (2.3, (1.1, 1.15, 0.80), 8.5, (-2.5, 3.0, 1.3)),
    ]
    for idx, (rad, sc, seed, pos) in enumerate(rock_specs):
        create_mesh_obj(
            f"CliffRock_{idx}",
            bm_displaced_rock(rad, 2, sc, seed, pos),
            m_cliff,
            parent=wf_cliff,
            uv_scale=0.18,
            moss_top=True,
        )
    # Lush moss ledges overhanging upper rim
    for idx, (mx, my, mz) in enumerate([(-2.2, -2.5, 8.8), (-2.1, 2.4, 9.1), (-1.4, 0.0, 12.1)]):
        create_mesh_obj(
            f"CliffMoss_{idx}",
            bm_displaced_rock(1.8, 1, (1.2, 1.4, 0.42), idx * 1.9 + 0.5, (mx, my, mz)),
            m_moss,
            parent=wf_cliff,
        )

    # =================================================================
    # 6. BambooLantern (Carved Stone Toro Lantern with Curved Cap)
    # =================================================================
    lantern = make_empty("BambooLantern", (0, 0, 0))
    create_mesh_obj("ToroBase", bm_cyl(0.42, 0.34, 0.24, 6, (0, 0, 0.12)), m_stone, parent=lantern, moss_top=True)
    create_mesh_obj("ToroPillar", bm_cyl(0.16, 0.13, 1.12, 8, (0, 0, 0.80)), m_stone, parent=lantern)
    create_mesh_obj("ToroTray", bm_cyl(0.24, 0.38, 0.18, 6, (0, 0, 1.45)), m_stone, parent=lantern, moss_top=True)
    create_mesh_obj("ToroCore", bm_cyl(0.18, 0.18, 0.38, 6, (0, 0, 1.73)), m_lantern_glow, parent=lantern)
    # 4 delicate corner struts around firebox
    for a_idx in range(4):
        ang = a_idx * (math.pi * 0.5) + math.pi * 0.25
        create_mesh_obj(f"ToroStrut_{a_idx}", bm_cyl(0.032, 0.032, 0.40, 5, (math.cos(ang) * 0.23, math.sin(ang) * 0.23, 1.73)), m_stone, parent=lantern)
    create_mesh_obj(
        "ToroRoof",
        bm_curved_pagoda_roof(0.96, 0.96, 0.24, 0.24, 0.32, eave_curl=0.10, segs=3, thickness=0.06, offset=(0, 0, 1.92)),
        m_stone,
        parent=lantern,
        moss_top=True,
    )
    create_mesh_obj("ToroFinial", bm_cyl(0.09, 0.02, 0.18, 6, (0, 0, 2.31)), m_stone, parent=lantern)

    # =================================================================
    # 7. BambooPondRim (Organic Mossy Stone Border Around Side Pond)
    # =================================================================
    pond_rim = make_empty("BambooPondRim", (0, 0, 0))
    rim_count = 14
    for i in range(rim_count):
        ang = (i / float(rim_count)) * math.pi * 2.0
        rx = math.cos(ang) * 4.4
        ry = math.sin(ang) * 6.2
        rad = 0.72 + (i % 3) * 0.26
        create_mesh_obj(
            f"PondStone_{i}",
            bm_displaced_rock(rad, 1, (1.25, 1.1, 0.62), i * 1.7, (rx, ry, rad * 0.22)),
            m_cliff,
            parent=pond_rim,
            uv_scale=0.35,
            moss_top=True,
        )

    out_path = os.path.join(OUT_DIR, "bamboo_temple_props.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_lights=False,
        export_cameras=False,
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_vertex_color="ACTIVE",
        export_image_format="WEBP",
        export_image_quality=82,
    )
    print(f"Exported {out_path}")


if __name__ == "__main__":
    build_bamboo_temple_props()
