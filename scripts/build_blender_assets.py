"""
Iron Horses — Headless Blender 5.0 (`bpy`) Studio 3D Asset Generator.

Sculpts, modifier-stacks (Subdivision Surface, Bevel, Solidify, Boolean, Displace),
bakes smooth normals & subtle cavity/height ambient occlusion, and exports compact
glTF 2.0 binary `.glb` studio models directly into `public/models/`.

Run with:
  uv run --python 3.11 --with bpy python scripts/build_blender_assets.py
"""

import math
import os
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

REPO_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(REPO_DIR, "public", "models")
os.makedirs(OUT_DIR, exist_ok=True)


# ==================== SCENE & MATERIAL HELPERS ====================


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, metallic=0.0, roughness=0.7, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (color[0], color[1], color[2], 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (emission[0], emission[1], emission[2], 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def set_smooth(obj, angle_deg=38.0):
    mesh = obj.data
    if not isinstance(mesh, bpy.types.Mesh):
        return
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()


def add_bevel(obj, width=0.03, segments=2):
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(32.0)
    return mod


def add_subsurf(obj, levels=2):
    mod = obj.modifiers.new(name="Subsurf", type="SUBSURF")
    mod.levels = levels
    mod.render_levels = levels
    return mod


def add_solidify(obj, thickness=0.04, offset=0.0):
    mod = obj.modifiers.new(name="Solidify", type="SOLIDIFY")
    mod.thickness = thickness
    mod.offset = offset
    return mod


def apply_all_modifiers(obj):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = obj.evaluated_get(depsgraph)
    new_mesh = bpy.data.meshes.new_from_object(eval_obj)
    old_mesh = obj.data
    obj.modifiers.clear()
    obj.data = new_mesh
    if old_mesh and old_mesh.users == 0:
        bpy.data.meshes.remove(old_mesh)


def apply_boolean_cut(target_obj, cutter_obj):
    mod = target_obj.modifiers.new(name="BoolCut", type="BOOLEAN")
    mod.operation = "DIFFERENCE"
    mod.solver = "EXACT"
    mod.object = cutter_obj
    apply_all_modifiers(target_obj)
    bpy.data.objects.remove(cutter_obj, do_unlink=True)


def create_mesh_obj(name, bm, mat=None, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), parent=None):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = loc
    obj.rotation_euler = rot
    obj.scale = scale
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    return obj


def make_box(name, size, mat, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.03, segs=2, parent=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    obj = create_mesh_obj(name, bm, mat, loc=loc, rot=rot, parent=parent)
    if bevel > 0:
        add_bevel(obj, width=bevel, segments=segs)
    set_smooth(obj)
    return obj


def make_cylinder(name, radius1, radius2, depth, segs, mat, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), parent=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=radius1,
        radius2=radius2,
        depth=depth,
    )
    obj = create_mesh_obj(name, bm, mat, loc=loc, rot=rot, scale=scale, parent=parent)
    set_smooth(obj)
    return obj


def make_sphere(name, radius, segs, rings, mat, loc=(0, 0, 0), scale=(1, 1, 1), parent=None):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=radius)
    obj = create_mesh_obj(name, bm, mat, loc=loc, scale=scale, parent=parent)
    set_smooth(obj)
    return obj


def make_lathe(name, profile_rz, segs, mat, loc=(0, 0, 0), rot=(0, 0, 0), close_caps=True, parent=None):
    """Builds a smooth revolved surface around Z from [(r, z), ...] points."""
    bm = bmesh.new()
    rings = []
    for r, z in profile_rz:
        ring = []
        rr = max(0.002, r)
        for i in range(segs):
            a = (i / segs) * math.tau
            v = bm.verts.new((math.cos(a) * rr, math.sin(a) * rr, z))
            ring.append(v)
        rings.append(ring)
    for j in range(len(rings) - 1):
        r0 = rings[j]
        r1 = rings[j + 1]
        for i in range(segs):
            inext = (i + 1) % segs
            bm.faces.new((r0[i], r0[inext], r1[inext], r1[i]))
    if close_caps and len(rings) >= 2:
        if profile_rz[0][0] > 0.01:
            bm.faces.new(list(reversed(rings[0])))
        if profile_rz[-1][0] > 0.01:
            bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = create_mesh_obj(name, bm, mat, loc=loc, rot=rot, parent=parent)
    set_smooth(obj)
    return obj


def make_tube(name, points, radius, mat, segs=8, parent=None):
    curve_data = bpy.data.curves.new(name + "_Curve", type="CURVE")
    curve_data.dimensions = "3D"
    curve_data.bevel_depth = radius
    curve_data.bevel_resolution = max(2, segs // 3)
    curve_data.fill_mode = "FULL"
    spline = curve_data.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for idx, pt in enumerate(points):
        spline.points[idx].co = (pt[0], pt[1], pt[2], 1.0)
    curve_obj = bpy.data.objects.new(name + "_TmpCurve", curve_data)
    bpy.context.scene.collection.objects.link(curve_obj)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = curve_obj.evaluated_get(depsgraph)
    mesh = bpy.data.meshes.new_from_object(eval_obj)
    bpy.data.objects.remove(curve_obj, do_unlink=True)
    bpy.data.curves.remove(curve_data, do_unlink=True)

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    set_smooth(obj)
    return obj


def join_objects(objs, target_name, parent=None, pivot_world=(0, 0, 0)):
    """Applies modifiers, joins a list of mesh objects into one clean mesh at `pivot_world`."""
    valid = [o for o in objs if o is not None and o.type == "MESH"]
    if not valid:
        return None
    for o in valid:
        apply_all_modifiers(o)
    bpy.ops.object.select_all(action="DESELECT")
    for o in valid:
        o.select_set(True)
    bpy.context.view_layer.objects.active = valid[0]
    if len(valid) > 1:
        bpy.ops.object.join()
    res = bpy.context.view_layer.objects.active
    res.name = target_name

    # Recenter pivot cleanly to pivot_world so animations rotate around the exact joint!
    mat_world = res.matrix_world.copy()
    pivot_v = Vector(pivot_world)
    inv_shift = Matrix.Translation(-pivot_v) @ mat_world
    res.data.transform(inv_shift)
    res.matrix_world = Matrix.Translation(pivot_v)
    if parent:
        res.parent = parent
        res.matrix_parent_inverse = parent.matrix_world.inverted()
    set_smooth(res)
    return res


def _make_hemisphere_dirs(samples=12):
    """Deterministic Fibonacci hemisphere directions (+Z hemisphere) for fast BVH AO baking."""
    dirs = []
    golden_angle = math.pi * (3.0 - math.sqrt(5.0))
    for i in range(samples):
        z = (i + 0.5) / samples  # 0..1 above surface
        r = math.sqrt(max(0.0, 1.0 - z * z))
        theta = golden_angle * i
        dirs.append(Vector((math.cos(theta) * r, math.sin(theta) * r, z)).normalized())
    return dirs


_HEMI_DIRS = _make_hemisphere_dirs(12)


def bake_painterly_ao(obj, ao_radius=1.2, ao_strength=0.46, ground_h=0.55, edge_boost=0.09, world_z_offset=0.0):
    """
    Bakes fast native C++ BVH raycasted Ambient Occlusion, ground-contact darkening,
    and convex edge-wear highlights into Blender vertex colors (`COLOR_0` in glTF 2.0).
    Uses painterly cool-tinted crevices & warm-tinted sun ridges for a cohesive Firewatch/BotW feel!
    """
    if obj is None or obj.type != "MESH" or len(obj.data.polygons) == 0:
        return
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.normal_update()

    bvh = BVHTree.FromBMesh(bm)
    vert_cols = [None] * len(bm.verts)
    up_fallback = Vector((0.0, 0.0, 1.0))
    alt_fallback = Vector((1.0, 0.0, 0.0))

    for idx, v in enumerate(bm.verts):
        n = v.normal.normalized() if v.normal.length > 1e-5 else up_fallback
        ref = alt_fallback if abs(n.z) > 0.9 else up_fallback
        t_vec = n.cross(ref).normalized()
        b_vec = n.cross(t_vec).normalized()

        # 1. Hemisphere BVH Ambient Occlusion
        origin = v.co + n * 0.015
        hits = 0
        for d in _HEMI_DIRS:
            world_d = t_vec * d.x + b_vec * d.y + n * d.z
            loc, _norm, _fidx, dist = bvh.ray_cast(origin, world_d, ao_radius)
            if loc is not None and dist is not None:
                hits += 1.0 - (dist / ao_radius) * 0.45
        ao = 1.0 - min(1.0, (hits / len(_HEMI_DIRS))) * ao_strength

        # 2. Convex edge highlight / concave crease depth from neighbor dihedral curvature
        curv = 0.0
        if v.link_edges:
            for e in v.link_edges:
                other = e.other_vert(v)
                dv = other.co - v.co
                l = dv.length
                if l > 1e-5:
                    curv += (dv / l).dot(n)
            curv /= len(v.link_edges)
        # Negative curv = convex ridge (catch warm sun wear); positive = concave crevice
        wear = max(-0.14, min(edge_boost, -curv * 0.28))

        # 3. Ground contact AO + gentle top-sky gradient so assets feel planted on terrain
        wz = v.co.z + world_z_offset
        if ground_h > 0.01:
            gt = max(0.0, min(1.0, wz / ground_h))
            ground_ao = 0.78 + 0.22 * (gt * gt * (3.0 - 2.0 * gt))
        else:
            ground_ao = 1.0
        sky_lift = 0.96 + 0.06 * max(0.0, n.z)

        # Compute target LINEAR occlusion in [0.58, 1.04], then encode to sRGB for BYTE_COLOR glTF export
        # so Three.js sRGB->Linear decode reproduces luminous painterly AO (never crushed dark charcoal!)
        val_lin = max(0.58, min(1.04, ao * ground_ao * sky_lift + wear * 0.75))
        shadow_t = max(0.0, min(1.0, (0.94 - val_lin) * 2.2))
        r_lin = max(0.0, min(1.0, val_lin * (1.01 - shadow_t * 0.04)))
        g_lin = max(0.0, min(1.0, val_lin * (1.00 - shadow_t * 0.02)))
        b_lin = max(0.0, min(1.0, val_lin * (0.99 + shadow_t * 0.05)))
        vert_cols[idx] = (r_lin ** (1.0 / 2.2), g_lin ** (1.0 / 2.2), b_lin ** (1.0 / 2.2), 1.0)

    bm.free()

    # Store baked vertex colors in BYTE_COLOR CORNER attribute (exports cleanly as COLOR_0 in glTF 2.0!)
    while len(mesh.color_attributes) > 0:
        mesh.color_attributes.remove(mesh.color_attributes[0])
    ca = mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
    for poly in mesh.polygons:
        for loop_idx in poly.loop_indices:
            v_idx = mesh.loops[loop_idx].vertex_index
            ca.data[loop_idx].color = vert_cols[v_idx]
    mesh.update()


def generate_box_uvs(obj, uv_scale=0.32):
    """Generates clean world-scale triplanar box-projected UVs (`TEXCOORD_0`) so illustrated textures never stretch."""
    if obj is None or obj.type != "MESH" or len(obj.data.polygons) == 0:
        return
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * uv_scale, co.y * uv_scale
            elif ax >= ay and ax >= az:
                u, v = co.y * uv_scale, co.z * uv_scale
            else:
                u, v = co.x * uv_scale, co.z * uv_scale
            loop[uv_layer].uv = (u, v)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def export_glb(filename, ao_radius=1.2, ao_strength=0.46, ground_h=0.55, uv_scale=0.32):
    # Automatically generate clean box-projected UVs + bake painterly BVH Ambient Occlusion before exporting!
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH":
            generate_box_uvs(obj, uv_scale=uv_scale)
            wz_off = obj.matrix_world.translation.z
            bake_painterly_ao(
                obj,
                ao_radius=ao_radius,
                ao_strength=ao_strength,
                ground_h=ground_h,
                world_z_offset=wz_off,
            )

    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_normals=True,
        export_tangents=False,
        export_vertex_color="ACTIVE",
        export_texcoords=True,
    )
    size_kb = os.path.getsize(path) / 1024.0
    print(f"  ✓ Exported {filename} ({size_kb:.1f} KB)")


# ==================== 1. SCULPTED WESTERN COWBOY WRANGLER ====================
# Convention: Blender +Z = Up, -Y = Forward (Three.js +Z), +X = Right


def build_cowboy_glb():
    reset_scene()
    m_hat = make_mat("Mat_Hat", (0.34, 0.19, 0.10), roughness=0.82)
    m_shirt = make_mat("Mat_Shirt", (0.64, 0.18, 0.14), roughness=0.80)
    m_vest = make_mat("Mat_Vest", (0.28, 0.16, 0.09), roughness=0.84)
    m_poncho = make_mat("Mat_Poncho", (0.86, 0.62, 0.34), roughness=0.88)
    m_bandana = make_mat("Mat_Bandana", (0.78, 0.15, 0.12), roughness=0.76)
    m_pants = make_mat("Mat_Pants", (0.16, 0.25, 0.40), roughness=0.88)
    m_chaps = make_mat("Mat_Chaps", (0.46, 0.27, 0.14), roughness=0.82)
    m_boot = make_mat("Mat_Boot", (0.20, 0.11, 0.06), roughness=0.65)
    m_skin = make_mat("Mat_Skin", (0.86, 0.63, 0.47), roughness=0.68)
    m_hair = make_mat("Mat_Hair", (0.14, 0.09, 0.05), roughness=0.85)
    m_brass = make_mat("Mat_Brass", (0.90, 0.68, 0.24), metallic=0.88, roughness=0.22)
    m_rope = make_mat("Mat_Rope", (0.86, 0.72, 0.46), roughness=0.86)
    m_feather = make_mat("Mat_Feather", (0.94, 0.88, 0.72), roughness=0.80)

    root = bpy.data.objects.new("CowboyRoot", None)
    bpy.context.scene.collection.objects.link(root)

    # ---- True 2-Bone Articulated Legs: Thigh (hip Z=0.86) -> Shin+Boot (knee Z=0.46) ----
    for side_tag, sx in [("Left", -0.145), ("Right", 0.145)]:
        hip_parts = []
        thigh = make_lathe(
            f"{side_tag}Leg_Thigh",
            [(0.098, 0.44), (0.116, 0.62), (0.130, 0.82), (0.095, 0.90)],
            14,
            m_pants,
            loc=(sx, 0.0, 0.0),
        )
        hip_parts.append(thigh)
        upper_chap = make_lathe(
            f"{side_tag}Leg_UpperChap",
            [(0.114, 0.45), (0.134, 0.66), (0.128, 0.84)],
            14,
            m_chaps,
            loc=(sx, -0.008, 0.0),
        )
        hip_parts.append(upper_chap)
        # Decorative brass chap concho buttons along outer thigh
        for cz in (0.56, 0.68, 0.78):
            hip_parts.append(
                make_cylinder(
                    f"{side_tag}_Concho_{cz}",
                    0.022,
                    0.022,
                    0.018,
                    8,
                    m_brass,
                    loc=(sx + (0.125 if sx > 0 else -0.125), 0.0, cz),
                    rot=(0, math.pi / 2, 0),
                )
            )
        leg_obj = join_objects(hip_parts, f"{side_tag}Leg", parent=root, pivot_world=(sx, 0.0, 0.86))

        # Child Shin + Boot pivoted at exact knee (sx, 0, 0.46) so legs bend naturally around the saddle!
        shin_parts = []
        knee_cap = make_sphere(f"{side_tag}_Knee", 0.102, 10, 8, m_chaps, loc=(sx, -0.01, 0.46))
        shin_parts.append(knee_cap)
        lower_chap = make_lathe(
            f"{side_tag}_LowerChap",
            [(0.118, 0.24), (0.108, 0.36), (0.112, 0.46)],
            12,
            m_chaps,
            loc=(sx, -0.006, 0.0),
        )
        shin_parts.append(lower_chap)
        shaft = make_lathe(
            f"{side_tag}_BootShaft",
            [(0.092, 0.08), (0.088, 0.22), (0.104, 0.36)],
            14,
            m_boot,
            loc=(sx, 0.0, 0.0),
        )
        shin_parts.append(shaft)
        vamp = make_box(f"{side_tag}_BootFoot", (0.145, 0.31, 0.11), m_boot, loc=(sx, -0.075, 0.065), bevel=0.035, segs=2)
        add_subsurf(vamp, 1)
        shin_parts.append(vamp)
        heel = make_box(f"{side_tag}_Heel", (0.11, 0.085, 0.075), m_boot, loc=(sx, 0.055, 0.038), bevel=0.015)
        shin_parts.append(heel)
        # Spur yoke + brass rowel star wheel
        spur_yoke = make_tube(
            f"{side_tag}_SpurYoke",
            [(sx - 0.065, 0.02, 0.065), (sx - 0.065, 0.095, 0.065), (sx, 0.115, 0.065), (sx + 0.065, 0.095, 0.065), (sx + 0.065, 0.02, 0.065)],
            0.012,
            m_brass,
            segs=5,
        )
        shin_parts.append(spur_yoke)
        spur = make_cylinder(f"{side_tag}_Spur", 0.036, 0.036, 0.016, 10, m_brass, loc=(sx, 0.132, 0.065), rot=(0, math.pi / 2, 0))
        shin_parts.append(spur)

        join_objects(shin_parts, f"{side_tag}Shin", parent=leg_obj, pivot_world=(sx, 0.0, 0.46))

    # ---- Articulated Upper Body (pivot at waist Z=0.86) ----
    ub_parts = []
    torso = make_lathe(
        "Torso",
        [(0.20, 0.84), (0.215, 1.02), (0.265, 1.32), (0.28, 1.50), (0.16, 1.58)],
        16,
        m_shirt,
    )
    torso.scale = (1.14, 0.72, 1.0)
    ub_parts.append(torso)

    # Open-front frontier leather vest underneath the poncho
    vest_back = make_box("VestBack", (0.56, 0.22, 0.56), m_vest, loc=(0, 0.10, 1.22), bevel=0.05, segs=2)
    ub_parts.append(vest_back)
    for sx in (-0.17, 0.17):
        vp = make_box(f"VestFront_{sx}", (0.21, 0.16, 0.54), m_vest, loc=(sx, -0.105, 1.22), bevel=0.04, segs=2)
        ub_parts.append(vp)

    # ICONIC DRAPED SOUTHWESTERN SERAPE PONCHO / MANTLE (Lean Clint Eastwood / Sable V-hem silhouette!)
    bm_poncho = bmesh.new()
    p_rows = 7
    p_cols = 20
    p_grid = []
    for r in range(p_rows):
        t = r / (p_rows - 1)
        # Smooth shoulder-cap rounding (t <= 0.3) transitioning into flat vertical cloth hang (no bulbous egg flare!)
        shoulder_t = math.sin(min(1.0, t / 0.34) * math.pi * 0.5)
        hang_t = max(0.0, (t - 0.34) / 0.66)
        row_v = []
        for c in range(p_cols):
            ang = (c / p_cols) * math.tau
            sin_a = math.sin(ang)
            cos_a = math.cos(ang)
            # Crisp V-pointed drape down back (+Y) & chest (-Y), cut higher over sides/arms so gunbelt & arms read cleanly!
            back_v = (max(0.0, sin_a) ** 1.6) * 0.30
            front_v = (max(0.0, -sin_a) ** 1.6) * 0.24
            side_cut = (abs(cos_a) ** 1.5) * 0.20 + max(0.0, cos_a) * 0.08
            drop = (0.36 + back_v + front_v - side_cut) * (0.28 * shoulder_t + 0.72 * t)
            z = 1.56 - drop
            rx = 0.19 + shoulder_t * 0.145 + hang_t * 0.025
            ry = 0.14 + shoulder_t * 0.068 + hang_t * 0.022
            fold = math.sin(ang * 6.0 + 0.3) * 0.013 * hang_t
            x = cos_a * (rx + fold)
            y = sin_a * (ry + fold) + 0.01 * hang_t
            row_v.append(bm_poncho.verts.new((x, y, z)))
        p_grid.append(row_v)
    for r in range(p_rows - 1):
        for c in range(p_cols):
            cn = (c + 1) % p_cols
            bm_poncho.faces.new((p_grid[r][c], p_grid[r][cn], p_grid[r + 1][cn], p_grid[r + 1][c]))
    poncho = create_mesh_obj("SerapePoncho", bm_poncho, m_poncho)
    add_solidify(poncho, thickness=0.024)
    add_subsurf(poncho, 1)
    set_smooth(poncho)
    ub_parts.append(poncho)

    # Wide gunbelt + brass buckle + leather revolver holster + coiled hip lasso!
    belt = make_cylinder("Gunbelt", 0.26, 0.25, 0.11, 18, m_boot, loc=(0, 0, 0.87), scale=(1.14, 0.78, 1.0))
    ub_parts.append(belt)
    buckle = make_box("Buckle", (0.14, 0.055, 0.105), m_brass, loc=(0, -0.205, 0.87), bevel=0.018)
    ub_parts.append(buckle)
    holster = make_cylinder("Holster", 0.048, 0.075, 0.26, 10, m_boot, loc=(0.285, -0.02, 0.72), rot=(0.15, -0.18, 0))
    ub_parts.append(holster)
    # Revolver grip poking out of holster
    ub_parts.append(make_box("RevolverGrip", (0.045, 0.10, 0.09), m_chaps, loc=(0.29, 0.01, 0.86), rot=(0.35, -0.15, 0), bevel=0.015))
    for coil_i in range(3):
        coil = make_tube(
            f"HipCoil_{coil_i}",
            [
                (-0.295 - coil_i * 0.015, math.cos(a) * 0.14, 0.76 + math.sin(a) * 0.14)
                for a in [k * math.tau / 14 for k in range(15)]
            ],
            0.017,
            m_rope,
            segs=6,
        )
        ub_parts.append(coil)

    # Draped Western bandana collar knotted at throat
    bm_band = bmesh.new()
    v_top_l = bm_band.verts.new((-0.18, -0.05, 1.58))
    v_top_r = bm_band.verts.new((0.18, -0.05, 1.58))
    v_back = bm_band.verts.new((0.0, 0.16, 1.56))
    v_mid_l = bm_band.verts.new((-0.16, -0.19, 1.46))
    v_mid_r = bm_band.verts.new((0.16, -0.19, 1.46))
    v_tip = bm_band.verts.new((0.0, -0.23, 1.28))
    bm_band.faces.new((v_top_l, v_mid_l, v_mid_r, v_top_r))
    bm_band.faces.new((v_mid_l, v_tip, v_mid_r))
    bm_band.faces.new((v_top_l, v_back, v_top_r))
    bandana = create_mesh_obj("Bandana", bm_band, m_bandana)
    add_solidify(bandana, thickness=0.024)
    add_subsurf(bandana, 1)
    set_smooth(bandana)
    ub_parts.append(bandana)

    # Sculpted Expressive Hero Head: jawline, brow ridge, squinting eyes, nose, ears & handlebar mustache!
    neck = make_cylinder("Neck", 0.088, 0.096, 0.16, 12, m_skin, loc=(0, 0.0, 1.60))
    ub_parts.append(neck)
    head = make_sphere("Head", 0.185, 16, 12, m_skin, loc=(0, -0.01, 1.77), scale=(0.90, 0.98, 1.08))
    ub_parts.append(head)
    jaw = make_box("Jaw", (0.20, 0.19, 0.14), m_skin, loc=(0, -0.045, 1.67), bevel=0.05, segs=2)
    add_subsurf(jaw, 1)
    ub_parts.append(jaw)
    brow = make_box("BrowRidge", (0.22, 0.06, 0.045), m_skin, loc=(0, -0.165, 1.815), bevel=0.016)
    ub_parts.append(brow)
    for sx in (-0.062, 0.062):
        ub_parts.append(make_sphere(f"Eye_{sx}", 0.022, 8, 6, m_hair, loc=(sx, -0.178, 1.785), scale=(1.1, 0.65, 0.8)))
        ub_parts.append(make_box(f"Eyebrow_{sx}", (0.065, 0.025, 0.018), m_hair, loc=(sx, -0.186, 1.82), rot=(0, 0.12 if sx > 0 else -0.12, 0)))
    nose = make_box("Nose", (0.045, 0.08, 0.075), m_skin, loc=(0, -0.195, 1.755), rot=(0.25, 0, 0), bevel=0.018)
    ub_parts.append(nose)
    for sx in (-0.168, 0.168):
        ear = make_sphere(f"Ear_{sx}", 0.042, 8, 6, m_skin, loc=(sx, 0.0, 1.76), scale=(0.45, 0.85, 1.15))
        ub_parts.append(ear)
    hair_back = make_sphere("HairCap", 0.196, 16, 12, m_hair, loc=(0, 0.032, 1.79), scale=(0.93, 0.94, 0.98))
    ub_parts.append(hair_back)
    hair_nape = make_box("HairNape", (0.24, 0.12, 0.14), m_hair, loc=(0, 0.125, 1.67), bevel=0.045, segs=2)
    ub_parts.append(hair_nape)
    mustache = make_tube(
        "Mustache",
        [(-0.105, -0.172, 1.675), (-0.05, -0.206, 1.706), (0.0, -0.214, 1.714), (0.05, -0.206, 1.706), (0.105, -0.172, 1.675)],
        0.023,
        m_hair,
        segs=7,
    )
    ub_parts.append(mustache)

    # ---- ICONIC BLENDER-SCULPTED STETSON COWBOY HAT WITH BAND, CONCHO & HAWK FEATHER! ----
    bm_brim = bmesh.new()
    rings_b = []
    for ri, r_frac in enumerate([0.44, 0.65, 0.85, 1.0]):
        ring = []
        for si in range(28):
            a = (si / 28) * math.tau
            x = math.cos(a) * 0.50 * r_frac
            y = math.sin(a) * 0.58 * r_frac
            brim_t = max(0.0, (r_frac - 0.44) / 0.56)
            curl_z = (math.cos(a) ** 2) * 0.155 * (brim_t ** 1.35) - (math.sin(a) ** 2) * 0.05 * brim_t
            ring.append(bm_brim.verts.new((x, y, 1.90 + curl_z)))
        rings_b.append(ring)
    for j in range(len(rings_b) - 1):
        for si in range(28):
            sn = (si + 1) % 28
            bm_brim.faces.new((rings_b[j][si], rings_b[j][sn], rings_b[j + 1][sn], rings_b[j + 1][si]))
    brim_obj = create_mesh_obj("StetsonBrim", bm_brim, m_hat)
    add_solidify(brim_obj, thickness=0.026)
    add_subsurf(brim_obj, 1)
    set_smooth(brim_obj)
    ub_parts.append(brim_obj)

    bm_crown = bmesh.new()
    bmesh.ops.create_cone(bm_crown, cap_ends=True, cap_tris=False, segments=20, radius1=0.228, radius2=0.188, depth=0.32)
    for v in bm_crown.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        y *= 1.16
        x *= 0.94
        if y < -0.02 and z > -0.04:
            x *= 0.84
        if z > 0.06:
            z -= math.exp(-(x * x) / 0.011) * 0.075
        v.co = Vector((x, y, z + 2.04))
    crown_obj = create_mesh_obj("StetsonCrown", bm_crown, m_hat)
    add_subsurf(crown_obj, 1)
    set_smooth(crown_obj)
    ub_parts.append(crown_obj)

    hat_band = make_cylinder("HatBand", 0.236, 0.228, 0.056, 22, m_boot, loc=(0, 0, 1.93), scale=(0.95, 1.16, 1.0))
    ub_parts.append(hat_band)
    concho = make_cylinder("HatConcho", 0.038, 0.038, 0.026, 12, m_brass, loc=(0, -0.268, 1.93), rot=(math.pi / 2, 0, 0))
    ub_parts.append(concho)
    # Iconic tucked frontier hawk feather rising out of left hatband!
    feather = make_box("HatFeather", (0.022, 0.08, 0.34), m_feather, loc=(-0.225, 0.04, 2.08), rot=(-0.28, -0.35, 0.22), bevel=0.008, segs=1)
    ub_parts.append(feather)

    upper_body = join_objects(ub_parts, "UpperBody", parent=root, pivot_world=(0.0, 0.0, 0.86))

    # ---- Wind-Fluttering Red Scarf Tails (child of UpperBody, pivot at back collar!) ----
    sc_parts = []
    for si, (sx_o, slen, drop_z) in enumerate([(-0.055, 0.54, 0.24), (0.055, 0.44, 0.28)]):
        sc_parts.append(
            make_tube(
                f"ScarfRibbon_{si}",
                [
                    (sx_o * 0.5, 0.14, 1.52),
                    (sx_o * 1.4, 0.32, 1.46 - drop_z * 0.35),
                    (sx_o * 1.9, 0.14 + slen, 1.40 - drop_z),
                ],
                0.036,
                m_bandana,
                segs=6,
            )
        )
    join_objects(sc_parts, "ScarfTail", parent=upper_body, pivot_world=(0.0, 0.14, 1.52))

    # ---- Articulated Left Rein Arm (child of UpperBody, pivot at left shoulder!) ----
    la_parts = []
    l_arm = make_tube(
        "LeftArmMesh",
        [(-0.30, 0.0, 1.48), (-0.36, -0.04, 1.24), (-0.36, -0.14, 1.03)],
        0.072,
        m_shirt,
        segs=8,
    )
    la_parts.append(l_arm)
    l_cuff = make_cylinder("LeftCuff", 0.078, 0.074, 0.09, 10, m_boot, loc=(-0.36, -0.12, 1.06), rot=(0.25, 0, 0))
    la_parts.append(l_cuff)
    l_glove = make_sphere("LeftGlove", 0.068, 10, 8, m_boot, loc=(-0.36, -0.16, 0.96), scale=(0.85, 1.15, 1.2))
    la_parts.append(l_glove)
    join_objects(la_parts, "LeftArm", parent=upper_body, pivot_world=(-0.30, 0.0, 1.48))

    # ---- Articulated Right Lasso Arm (child of UpperBody, pivot at right shoulder!) ----
    ra_parts = []
    r_arm = make_tube(
        "RightArmMesh",
        [(0.31, 0.0, 1.48), (0.37, -0.03, 1.24), (0.37, -0.11, 1.03)],
        0.072,
        m_shirt,
        segs=8,
    )
    ra_parts.append(r_arm)
    r_cuff = make_cylinder("RightCuff", 0.078, 0.074, 0.09, 10, m_boot, loc=(0.37, -0.10, 1.06), rot=(0.25, 0, 0))
    ra_parts.append(r_cuff)
    r_glove = make_sphere("RightGlove", 0.068, 10, 8, m_boot, loc=(0.37, -0.13, 0.96), scale=(0.85, 1.15, 1.2))
    ra_parts.append(r_glove)
    join_objects(ra_parts, "RightArm", parent=upper_body, pivot_world=(0.31, 0.0, 1.48))

    export_glb("cowboy.glb", ao_radius=0.9, ao_strength=0.42, ground_h=0.4, uv_scale=1.15)


# ==================== 2. MUSEUM-GRADE CLASSIC 1880s 4-4-0 LOCOMOTIVE ====================


def build_spoked_axle_blender(name, radius, thickness, half_track, mat_wheel, mat_steel, y_pos, z_pos, parent):
    """Builds a complete Left+Right spoked wheelset + steel axle bar as ONE single animated mesh (cuts draw calls 2x!)."""
    parts = []
    hw = thickness * 0.5
    r_out = radius
    r_in = radius - 0.115
    # Connecting steel axle bar between left & right wheels
    parts.append(
        make_cylinder(f"{name}_Axle", max(0.06, radius * 0.11), max(0.06, radius * 0.11), half_track * 2.0, 8, mat_steel, loc=(0, y_pos, z_pos), rot=(0, math.pi / 2, 0))
    )
    for sx in (-half_track, half_track):
        loc = (sx, y_pos, z_pos)
        tire = make_lathe(
            f"{name}_Tire_{sx}",
            [
                (r_in, -hw),
                (r_out + 0.055, -hw),
                (r_out + 0.055, -hw + 0.035),
                (r_out, -hw + 0.055),
                (r_out, hw),
                (r_in, hw),
                (r_in, -hw),
            ],
            16,
            mat_steel,
            loc=loc,
            rot=(0, math.pi / 2, 0),
            close_caps=False,
        )
        parts.append(tire)
        hub = make_cylinder(f"{name}_Hub_{sx}", radius * 0.27, radius * 0.29, thickness * 1.18, 10, mat_wheel, loc=loc, rot=(0, math.pi / 2, 0))
        parts.append(hub)
        for i in range(8):
            a = (i / 8) * math.tau
            sy = math.cos(a) * (radius * 0.52)
            sz = math.sin(a) * (radius * 0.52)
            spoke = make_cylinder(
                f"{name}_Spoke_{sx}_{i}",
                max(0.02, radius * 0.036),
                max(0.028, radius * 0.048),
                radius * 0.78,
                5,
                mat_wheel,
                loc=(loc[0], loc[1] + sy, loc[2] + sz),
                rot=(a + math.pi / 2, 0, 0),
            )
            parts.append(spoke)
        cw_bm = bmesh.new()
        segs_c = 6
        for j in range(segs_c):
            a0 = -0.62 + (j / segs_c) * 1.24
            a1 = -0.62 + ((j + 1) / segs_c) * 1.24
            r0 = radius * 0.44
            r1 = radius * 0.85
            v00 = cw_bm.verts.new((-thickness * 0.32, math.cos(a0) * r0, math.sin(a0) * r0))
            v01 = cw_bm.verts.new((-thickness * 0.32, math.cos(a0) * r1, math.sin(a0) * r1))
            v11 = cw_bm.verts.new((-thickness * 0.32, math.cos(a1) * r1, math.sin(a1) * r1))
            v10 = cw_bm.verts.new((-thickness * 0.32, math.cos(a1) * r0, math.sin(a1) * r0))
            w00 = cw_bm.verts.new((thickness * 0.32, math.cos(a0) * r0, math.sin(a0) * r0))
            w01 = cw_bm.verts.new((thickness * 0.32, math.cos(a0) * r1, math.sin(a0) * r1))
            w11 = cw_bm.verts.new((thickness * 0.32, math.cos(a1) * r1, math.sin(a1) * r1))
            w10 = cw_bm.verts.new((thickness * 0.32, math.cos(a1) * r0, math.sin(a1) * r0))
            cw_bm.faces.new((v00, v01, v11, v10))
            cw_bm.faces.new((w10, w11, w01, w00))
            cw_bm.faces.new((v01, w01, w11, v11))
            cw_bm.faces.new((v10, w10, w00, v00))
        bmesh.ops.recalc_face_normals(cw_bm, faces=cw_bm.faces)
        cw_obj = create_mesh_obj(f"{name}_CW_{sx}", cw_bm, mat_wheel, loc=loc)
        set_smooth(cw_obj)
        parts.append(cw_obj)

    return join_objects(parts, name, parent=parent, pivot_world=(0, y_pos, z_pos))


def build_classic_loco_glb():
    reset_scene()
    m_pri = make_mat("Mat_Primary", (0.12, 0.28, 0.56), metallic=0.45, roughness=0.38)
    m_sec = make_mat("Mat_Secondary", (0.82, 0.62, 0.22), metallic=0.68, roughness=0.28)
    m_iron = make_mat("Mat_Iron", (0.11, 0.12, 0.15), metallic=0.72, roughness=0.46)
    m_brass = make_mat("Mat_Brass", (0.86, 0.65, 0.24), metallic=0.90, roughness=0.20)
    m_copper = make_mat("Mat_Copper", (0.72, 0.38, 0.19), metallic=0.84, roughness=0.28)
    m_wheel = make_mat("Mat_Wheel", (0.58, 0.12, 0.11), metallic=0.42, roughness=0.40)
    m_steel = make_mat("Mat_Steel", (0.82, 0.86, 0.90), metallic=0.92, roughness=0.20)
    m_coal = make_mat("Mat_Coal", (0.07, 0.08, 0.10), metallic=0.30, roughness=0.72)
    m_cab_in = make_mat("Mat_CabInterior", (0.12, 0.08, 0.06), roughness=0.90, emission=(0.35, 0.12, 0.03), emission_strength=0.4)
    m_glow = make_mat("Mat_Glow", (1.0, 0.95, 0.78), roughness=0.1, emission=(1.0, 0.82, 0.42), emission_strength=2.4)
    m_ember = make_mat("Mat_Ember", (1.0, 0.38, 0.08), roughness=0.8, emission=(1.0, 0.28, 0.02), emission_strength=2.2)
    m_tail = make_mat("Mat_Tail", (1.0, 0.16, 0.12), roughness=0.2, emission=(1.0, 0.12, 0.08), emission_strength=2.0)

    root = bpy.data.objects.new("LocoRoot", None)
    bpy.context.scene.collection.objects.link(root)

    # Note: In Blender, nose points along -Y (which exports to Three.js +Z)!
    frame_len = 6.2
    boiler_r = 0.85
    boiler_len = 4.35
    boiler_y = -0.65  # center of boiler in Blender Y (forward is -Y)
    smokebox_len = 1.25
    smokebox_y = boiler_y - boiler_len * 0.5 + smokebox_len * 0.34
    door_front_y = smokebox_y - smokebox_len * 0.5

    body_parts = []

    # ---- Forged Iron Chassis, Running Apron & Boiler Saddle ----
    body_parts.append(make_box("Frame", (1.64, frame_len, 0.46), m_iron, loc=(0, 0, 0.88), bevel=0.05))
    body_parts.append(make_box("DeckApron", (2.16, frame_len + 0.3, 0.12), m_iron, loc=(0, 0, 1.13), bevel=0.03))
    body_parts.append(make_box("BoilerSaddle", (1.76, smokebox_len * 0.85, 0.90), m_iron, loc=(0, smokebox_y, 1.32), bevel=0.06))

    # ---- Riveted Tapered Boiler Barrel, Belpaire Firebox & Smokebox ----
    body_parts.append(
        make_cylinder("Boiler", boiler_r * 1.04, boiler_r, boiler_len, 28, m_pri, loc=(0, boiler_y, 1.98), rot=(math.pi / 2, 0, 0))
    )
    body_parts.append(
        make_box("BelpaireFirebox", (boiler_r * 1.92, 1.32, boiler_r * 1.56), m_pri, loc=(0, boiler_y + boiler_len * 0.44, 1.74), bevel=0.14, segs=3)
    )
    body_parts.append(
        make_cylinder("Smokebox", boiler_r * 1.06, boiler_r * 1.06, smokebox_len, 28, m_iron, loc=(0, smokebox_y, 1.98), rot=(math.pi / 2, 0, 0))
    )
    # Dished hinged cast-iron smokebox door + 10 radial clamp bolts + central lock wheel + brass numberplate!
    door = make_lathe(
        "SmokeboxDoor",
        [(boiler_r * 0.88, 0.0), (boiler_r * 0.84, 0.08), (boiler_r * 0.64, 0.20), (boiler_r * 0.32, 0.26), (0.01, 0.28)],
        24,
        m_iron,
        loc=(0, door_front_y, 1.98),
        rot=(math.pi / 2, 0, 0),
    )
    body_parts.append(door)
    for i in range(10):
        a = (i / 10) * math.tau
        body_parts.append(
            make_box(
                f"DogClamp_{i}",
                (0.055, 0.08, 0.13),
                m_brass,
                loc=(math.cos(a) * boiler_r * 0.82, door_front_y - 0.06, 1.98 + math.sin(a) * boiler_r * 0.82),
                rot=(0, a, 0),
                bevel=0.01,
            )
        )
    body_parts.append(
        make_cylinder("NumberPlate", 0.25, 0.26, 0.08, 18, m_brass, loc=(0, door_front_y - 0.25, 1.98), rot=(math.pi / 2, 0, 0))
    )

    # Raised Brass Boiler Jacket Straps (Bands)
    for dy in (-1.35, -0.45, 0.45, 1.35):
        by = boiler_y + dy
        if by < smokebox_y + smokebox_len * 0.45 or by > boiler_y + boiler_len * 0.46:
            continue
        band = make_lathe(
            f"BoilerBand_{dy}",
            [(boiler_r + 0.01, -0.035), (boiler_r + 0.055, -0.02), (boiler_r + 0.055, 0.02), (boiler_r + 0.01, 0.035)],
            26,
            m_brass,
            loc=(0, by, 1.98),
            rot=(math.pi / 2, 0, 0),
            close_caps=False,
        )
        body_parts.append(band)

    # ---- Walkways, Brass Handrails, Copper Boiler Plumbing & External Steam Cylinders ----
    for sx in (-1, 1):
        body_parts.append(make_box(f"Walkway_{sx}", (0.34, boiler_len + 0.65, 0.09), m_iron, loc=(sx * (boiler_r + 0.16), boiler_y, 1.48), bevel=0.02))
        # Sweeping brass handrail + stanchions
        body_parts.append(
            make_cylinder(f"Handrail_{sx}", 0.028, 0.028, boiler_len + 0.4, 8, m_brass, loc=(sx * (boiler_r + 0.21), boiler_y, 2.22), rot=(math.pi / 2, 0, 0))
        )
        for sy_off in (-1.6, -0.8, 0.0, 0.8, 1.6):
            body_parts.append(
                make_cylinder(f"Stanchion_{sx}_{sy_off}", 0.02, 0.02, 0.22, 6, m_brass, loc=(sx * (boiler_r + 0.12), boiler_y + sy_off, 2.22), rot=(0, math.pi / 2, 0))
            )
        # Copper feedwater pipe + sweeping copper sand delivery pipe from sand dome to front drivers!
        body_parts.append(
            make_cylinder(f"FeedPipe_{sx}", 0.044, 0.044, boiler_len * 0.82, 8, m_copper, loc=(sx * (boiler_r + 0.08), boiler_y + 0.15, 1.36), rot=(math.pi / 2, 0, 0))
        )
        body_parts.append(
            make_tube(
                f"SandPipe_{sx}",
                [
                    (sx * 0.28, boiler_y - 0.42, 3.06),
                    (sx * (boiler_r + 0.12), boiler_y - 0.44, 2.55),
                    (sx * (boiler_r + 0.16), boiler_y - 0.36, 1.62),
                    (sx * 0.94, boiler_y - 0.30, 0.85),
                ],
                0.028,
                m_copper,
                segs=8,
            )
        )
        # External cast-iron steam cylinder + upper piston valve chest + brass front cylinder head + steel crosshead slidebars!
        body_parts.append(
            make_cylinder(f"SteamCyl_{sx}", 0.35, 0.35, 1.18, 18, m_iron, loc=(sx * 1.10, smokebox_y + 0.12, 0.90), rot=(math.pi / 2, 0, 0))
        )
        body_parts.append(
            make_cylinder(f"ValveChest_{sx}", 0.19, 0.19, 0.96, 14, m_iron, loc=(sx * 1.02, smokebox_y + 0.12, 1.28), rot=(math.pi / 2, 0, 0))
        )
        body_parts.append(
            make_cylinder(f"CylHead_{sx}", 0.33, 0.33, 0.07, 18, m_brass, loc=(sx * 1.10, smokebox_y - 0.48, 0.90), rot=(math.pi / 2, 0, 0))
        )
        for bar_z in (1.03, 0.77):
            body_parts.append(make_box(f"SlideBar_{sx}_{bar_z}", (0.065, 1.28, 0.06), m_steel, loc=(sx * 1.08, smokebox_y + 1.26, bar_z), bevel=0.01))

    # ---- Sculpted Lathe-Turned Victorian Sand Dome, Brass Steam Dome, 5-Pipe Chime Whistle, Bell & Diamond Stack ----
    sand_dome = make_lathe(
        "SandDome",
        [(0.49, 0.0), (0.45, 0.12), (0.37, 0.28), (0.36, 0.56), (0.41, 0.70), (0.37, 0.86), (0.20, 0.96), (0.01, 1.0)],
        22,
        m_pri,
        loc=(0, boiler_y - 0.42, 2.66),
    )
    body_parts.append(sand_dome)
    steam_dome = make_lathe(
        "SteamDome",
        [(0.51, 0.0), (0.47, 0.14), (0.38, 0.30), (0.38, 0.62), (0.44, 0.76), (0.38, 0.92), (0.22, 1.04), (0.01, 1.08)],
        22,
        m_brass,
        loc=(0, boiler_y + 0.72, 2.68),
    )
    body_parts.append(steam_dome)
    # 5-pipe brass chime whistle
    for idx_w, (wx, wh) in enumerate([(0.34, 0.46), (0.41, 0.39), (0.37, 0.52), (0.44, 0.34), (0.31, 0.42)]):
        body_parts.append(make_cylinder(f"Whistle_{idx_w}", 0.032, 0.032, wh, 8, m_brass, loc=(wx, boiler_y + 0.92, 2.90 + wh * 0.5)))

    # Flared Diamond Spark-Arrester Smokestack with riveted crown band
    stack_y = smokebox_y - 0.04
    stack = make_lathe(
        "DiamondStack",
        [(0.34, 0.0), (0.24, 0.18), (0.21, 0.72), (0.39, 1.04), (0.58, 1.26), (0.48, 1.48), (0.34, 1.58), (0.26, 1.50), (0.22, 1.24)],
        22,
        m_iron,
        loc=(0, stack_y, 2.74),
    )
    body_parts.append(stack)
    stack_rim = make_lathe(
        "StackBrassRim",
        [(0.54, 1.21), (0.61, 1.26), (0.54, 1.32), (0.50, 1.26)],
        22,
        m_brass,
        loc=(0, stack_y, 2.74),
        close_caps=False,
    )
    body_parts.append(stack_rim)

    # Ornate Cast-Bronze Bell in Scrolled Yoke
    bell_y = stack_y + 0.74
    body_parts.append(
        make_tube(
            "BellYoke",
            [(-0.24, bell_y, 2.78), (-0.23, bell_y, 3.06), (0.0, bell_y, 3.16), (0.23, bell_y, 3.06), (0.24, bell_y, 2.78)],
            0.034,
            m_iron,
            segs=8,
        )
    )
    bell = make_lathe("BrassBell", [(0.21, 0.0), (0.14, 0.09), (0.11, 0.24), (0.04, 0.30)], 18, m_brass, loc=(0, bell_y, 2.82))
    body_parts.append(bell)

    # Ornate Victorian Box Headlamp + Brass Chimney + Bezel + Glowing Lens!
    body_parts.append(make_box("LampBracket", (0.52, 0.58, 0.10), m_iron, loc=(0, door_front_y + 0.04, 2.58), bevel=0.02))
    body_parts.append(make_box("LampBox", (0.50, 0.52, 0.54), m_iron, loc=(0, door_front_y + 0.02, 2.90), bevel=0.045, segs=3))
    body_parts.append(
        make_lathe("LampChimney", [(0.11, 0.0), (0.08, 0.14), (0.13, 0.22), (0.09, 0.26)], 14, m_brass, loc=(0, door_front_y + 0.02, 3.16))
    )
    body_parts.append(make_cylinder("LampLens", 0.19, 0.19, 0.08, 18, m_glow, loc=(0, door_front_y - 0.24, 2.90), rot=(math.pi / 2, 0, 0)))
    body_parts.append(
        make_lathe(
            "LampBezel",
            [(0.18, -0.04), (0.24, -0.02), (0.24, 0.04), (0.18, 0.04)],
            18,
            m_brass,
            loc=(0, door_front_y - 0.24, 2.90),
            rot=(math.pi / 2, 0, 0),
            close_caps=False,
        )
    )

    # ---- Beveled 11-Bar Slatted Iron Cowcatcher (Pilot) ----
    pilot_y = -frame_len * 0.5
    body_parts.append(make_box("PilotBeam", (2.28, 0.34, 0.28), m_iron, loc=(0, pilot_y, 1.08), bevel=0.04))
    body_parts.append(make_box("FrontCoupler", (0.32, 0.40, 0.24), m_brass, loc=(0, pilot_y - 0.28, 1.08), bevel=0.04))
    # Bottom V-skirt rails
    cw_w = 2.02
    cw_l = 1.65
    for sx in (-1, 1):
        body_parts.append(
            make_tube(
                f"PilotSkirt_{sx}",
                [(sx * cw_w * 0.5, pilot_y, 0.24), (0.0, pilot_y - cw_l, 0.24)],
                0.06,
                m_iron,
                segs=6,
            )
        )
    for i in range(11):
        u = (i / 10) * 2.0 - 1.0
        top_x = u * cw_w * 0.45
        bot_x = u * cw_w * 0.49
        bot_y = pilot_y - (1.0 - abs(u)) * cw_l
        body_parts.append(
            make_tube(
                f"PilotSlat_{i}",
                [(top_x, pilot_y, 1.04), (bot_x, bot_y, 0.24)],
                0.036,
                m_iron,
                segs=6,
            )
        )

    # ---- BOOLEAN-CUT ARCHITECTURAL VICTORIAN ENGINEER CAB ----
    cab_y = frame_len * 0.5 - 1.12
    cab_len = 2.22
    cab_outer = make_box("CabShell", (2.24, cab_len, 2.26), m_pri, loc=(0, cab_y, 2.22), bevel=0.06, segs=3)
    # Boolean hollow interior cavity
    cab_cavity = make_box("CabCavity", (1.92, cab_len - 0.32, 1.96), m_iron, loc=(0, cab_y + 0.16, 2.34), bevel=0.0)
    apply_boolean_cut(cab_outer, cab_cavity)
    # Boolean-cut twin arched Victorian side windows straight through BOTH side walls!
    for wy_off in (-0.48, 0.48):
        w_box = make_box(f"WinCutBox_{wy_off}", (2.6, 0.68, 0.72), m_iron, loc=(0, cab_y + wy_off, 2.66), bevel=0.0)
        apply_boolean_cut(cab_outer, w_box)
        w_arch = make_cylinder(f"WinCutArch_{wy_off}", 0.34, 0.34, 2.6, 16, m_iron, loc=(0, cab_y + wy_off, 3.02), rot=(0, math.pi / 2, 0))
        apply_boolean_cut(cab_outer, w_arch)
    body_parts.append(cab_outer)

    # Brass wainscoting belt trim + cab doorway brass grab irons
    body_parts.append(make_box("CabBelt", (2.30, cab_len + 0.06, 0.08), m_brass, loc=(0, cab_y, 2.26), bevel=0.02))
    for sx in (-1.15, 1.15):
        body_parts.append(make_cylinder(f"CabGrab_{sx}", 0.022, 0.022, 1.38, 8, m_brass, loc=(sx, cab_y + cab_len * 0.46, 2.22)))

    # Detailed Cab Interior: Recessed dark backhead + Glowing Cast-Iron Firebox Door + Twin Brass Gauges!
    body_parts.append(make_box("CabBackhead", (1.84, 0.34, 1.56), m_cab_in, loc=(0, cab_y - 0.72, 2.15), bevel=0.04))
    body_parts.append(make_box("FireboxGrate", (0.76, 0.16, 0.44), m_ember, loc=(0, cab_y - 0.56, 1.92), bevel=0.03))
    for gx in (-0.36, 0.36):
        body_parts.append(make_cylinder(f"Gauge_{gx}", 0.11, 0.11, 0.06, 12, m_brass, loc=(gx, cab_y - 0.54, 2.52), rot=(math.pi / 2, 0, 0)))

    # Sweeping Curved Clerestory Cab Roof + Raised Skylight Ventilator Monitor!
    bm_roof = bmesh.new()
    segs_r = 16
    r_w = 2.64
    r_l = cab_len + 0.72
    row_f = []
    row_b = []
    for i in range(segs_r + 1):
        u = i / segs_r
        x = (u - 0.5) * r_w
        z = 3.30 + (1.0 - (2.0 * u - 1.0) ** 2) * 0.44
        row_f.append(bm_roof.verts.new((x, cab_y - r_l * 0.46, z)))
        row_b.append(bm_roof.verts.new((x, cab_y + r_l * 0.54, z)))
    for i in range(segs_r):
        bm_roof.faces.new((row_f[i], row_f[i + 1], row_b[i + 1], row_b[i]))
    roof_obj = create_mesh_obj("CabRoof", bm_roof, m_sec)
    add_solidify(roof_obj, thickness=0.09)
    add_bevel(roof_obj, width=0.025, segments=2)
    set_smooth(roof_obj)
    body_parts.append(roof_obj)

    # Sculpted Western Leather Saddle + Brass Horn + Saddlebags + Slatted Cab Roofwalk + Sweeping Reins!
    m_saddle = make_mat("Mat_Saddle", (0.46, 0.25, 0.12), roughness=0.78)
    m_blanket = make_mat("Mat_Blanket", (0.78, 0.22, 0.16), roughness=0.90)
    m_wood = make_mat("Mat_Wood", (0.50, 0.34, 0.18), roughness=0.86)
    sad_y = cab_y - 0.12
    # Slatted wooden roofwalk rails & brass cab-roof grip bar (breaks up the flat roof from the rear camera!)
    for rx_walk in (-0.98, 0.98):
        body_parts.append(make_box(f"RoofWalk_{rx_walk}", (0.28, cab_len + 0.45, 0.06), m_wood, loc=(rx_walk, cab_y + 0.04, 3.60), rot=(0, -0.22 if rx_walk > 0 else 0.22, 0), bevel=0.015))
    body_parts.append(make_box("RoofRearEaveTrim", (2.68, 0.10, 0.12), m_brass, loc=(0, cab_y + r_l * 0.54, 3.36), bevel=0.02))
    body_parts.append(make_box("SaddleBlanket", (1.36, 1.24, 0.09), m_blanket, loc=(0, sad_y, 3.74), bevel=0.025))
    body_parts.append(make_box("SaddleSeat", (0.78, 0.90, 0.16), m_saddle, loc=(0, sad_y, 3.84), bevel=0.05))
    body_parts.append(make_box("SaddleCantle", (0.74, 0.20, 0.32), m_saddle, loc=(0, sad_y + 0.40, 3.99), rot=(0.25, 0, 0), bevel=0.05))
    body_parts.append(make_box("SaddlePommel", (0.66, 0.18, 0.27), m_saddle, loc=(0, sad_y - 0.38, 3.96), rot=(-0.2, 0, 0), bevel=0.05))
    body_parts.append(make_cylinder("SaddleHorn", 0.052, 0.082, 0.20, 10, m_brass, loc=(0, sad_y - 0.42, 4.15)))
    # Twin stitched leather frontier saddlebags & brass buckles draped behind the saddle!
    for sx in (-0.54, 0.54):
        body_parts.append(make_box(f"SaddleFender_{sx}", (0.08, 0.36, 0.44), m_saddle, loc=(sx, sad_y - 0.04, 3.68), rot=(0, sx * 0.52, 0), bevel=0.02))
        body_parts.append(make_box(f"Stirrup_{sx}", (0.06, 0.18, 0.18), m_brass, loc=(sx * 1.18, sad_y - 0.06, 3.46), bevel=0.015))
        body_parts.append(make_box(f"SaddleBag_{sx}", (0.24, 0.46, 0.36), m_saddle, loc=(sx * 1.12, sad_y + 0.44, 3.68), rot=(0, sx * 0.32, 0), bevel=0.04))
        body_parts.append(make_box(f"BagStrap_{sx}", (0.26, 0.08, 0.24), m_brass, loc=(sx * 1.14, sad_y + 0.44, 3.74), rot=(0, sx * 0.32, 0), bevel=0.01))
    # Sweeping leather reins running from saddle horn forward to the brass steam dome!
    for sx in (-0.22, 0.22):
        body_parts.append(
            make_tube(
                f"LeatherRein_{sx}",
                [
                    (sx * 0.9, sad_y - 0.36, 4.12),
                    (sx * 1.25, sad_y - 1.15, 3.42),
                    (sx * 1.15, boiler_y + 0.72, 3.25),
                ],
                0.024,
                m_saddle,
                segs=6,
            )
        )

    # Extra Authentic Mechanical Hero Detail: Westinghouse Air Brake Compressor Pump + Check Valve + Front Marker Lamps + Pilot Chains!
    body_parts.append(make_cylinder("AirPumpUpper", 0.22, 0.22, 0.52, 12, m_iron, loc=(-1.04, boiler_y + 0.85, 1.98)))
    body_parts.append(make_cylinder("AirPumpLower", 0.18, 0.18, 0.42, 12, m_brass, loc=(-1.04, boiler_y + 0.85, 1.54)))
    body_parts.append(make_cylinder("CheckValve", 0.13, 0.11, 0.26, 10, m_brass, loc=(0.94, boiler_y - 0.72, 2.02), rot=(0, math.pi / 2, 0)))
    # Twin Brass Front Classification Marker Lamps + Flagstaffs flanking the smokebox!
    for sx in (-1.04, 1.04):
        body_parts.append(make_cylinder(f"FrontMarkerPost_{sx}", 0.032, 0.032, 0.62, 8, m_brass, loc=(sx, pilot_y + 0.04, 1.50)))
        body_parts.append(make_cylinder(f"FrontMarkerLamp_{sx}", 0.10, 0.11, 0.22, 10, m_brass, loc=(sx, pilot_y + 0.04, 1.88)))
        body_parts.append(make_sphere(f"FrontMarkerLens_{sx}", 0.07, 8, 6, m_glow, loc=(sx, pilot_y - 0.06, 1.88)))
        # Hanging iron safety chain on pilot beam
        body_parts.append(make_tube(f"PilotChain_{sx}", [(sx * 0.65, pilot_y - 0.16, 1.06), (sx * 0.46, pilot_y - 0.24, 0.86), (sx * 0.28, pilot_y - 0.16, 1.04)], 0.022, m_iron, segs=5))

    body_mesh = join_objects(body_parts, "LocoBody", parent=root, pivot_world=(0, 0, 0))

    # ---- Animated Spoked Flanged Driving & Pilot Wheelsets + Connecting Rods ----
    drive_r = 0.76
    wheel_ys = [2.22, 0.06, -2.10]  # rear driver, main driver, front pilot (Blender Y)
    for wi, wy in enumerate(wheel_ys):
        r = drive_r * 0.62 if wi == 2 else drive_r
        build_spoked_axle_blender(f"Wheel_{wi}", r, 0.19, 0.94, m_wheel, m_steel, wy, r, parent=root)

    # Fluted Steel Main Connecting Rods + Crosshead Blocks
    for si, sx in enumerate((-1.10, 1.10)):
        r_parts = [
            make_box(f"RodBar_{si}", (0.09, 3.05, 0.13), m_steel, loc=(sx, 0.15, drive_r), bevel=0.02),
            make_box(f"Crosshead_{si}", (0.16, 0.42, 0.24), m_brass, loc=(sx, -1.35, drive_r + 0.05), bevel=0.02),
        ]
        join_objects(r_parts, f"Rod_{si}", parent=root, pivot_world=(sx, 0.15, drive_r))

    # ---- ARTICULATED HERO VICTORIAN COAL TENDER (ENGINEERED FOR RICH REAR-3/4 SILHOUETTE!) ----
    hitch_y = frame_len * 0.5 + 0.26
    tender_pivot = bpy.data.objects.new("Tender", None)
    bpy.context.scene.collection.objects.link(tender_pivot)
    tender_pivot.location = (0, hitch_y, 0)
    tender_pivot.parent = root

    t_len = 3.45
    t_cy = hitch_y + t_len * 0.5 + 0.34
    back_y = hitch_y + t_len + 0.36
    t_parts = []
    # Heavy underframe + timber rear buffer beam + iron knuckle coupler + hanging safety chains!
    t_parts.append(make_box("TenderFrame", (2.06, t_len + 0.32, 0.28), m_iron, loc=(0, t_cy, 0.82), bevel=0.04))
    t_parts.append(make_box("RearBufferBeam", (2.28, 0.24, 0.32), m_wood, loc=(0, back_y + 0.12, 0.82), bevel=0.03))
    t_parts.append(make_box("RearCoupler", (0.30, 0.34, 0.22), m_iron, loc=(0, back_y + 0.34, 0.82), bevel=0.03))
    for sx in (-0.65, 0.65):
        t_parts.append(make_tube(f"RearChain_{sx}", [(sx, back_y + 0.24, 0.78), (sx * 0.75, back_y + 0.28, 0.56), (sx * 0.45, back_y + 0.24, 0.76)], 0.024, m_iron, segs=5))

    # HOLLOW RECESSED COAL BUNKER WALLS (replaces solid box!) + embossed vertical rivet ribs & brass livery belt!
    t_parts.append(make_box("TenderFloor", (2.06, t_len, 0.64), m_pri, loc=(0, t_cy, 1.24), bevel=0.05))
    t_parts.append(make_box("TenderRearDeck", (2.06, 0.92, 1.28), m_pri, loc=(0, back_y - 0.46, 1.56), bevel=0.06))
    for sx in (-0.96, 0.96):
        t_parts.append(make_box(f"BunkerWall_{sx}", (0.16, t_len, 1.32), m_pri, loc=(sx, t_cy, 1.58), bevel=0.04))
        # Raised brass side livery stripe & vertical corner angle irons
        t_parts.append(make_box(f"TenderStripe_{sx}", (0.06, t_len - 0.16, 0.11), m_brass, loc=(sx + (0.09 if sx > 0 else -0.09), t_cy, 1.62), bevel=0.015))
    # Flared scalloped Victorian upper coping rim wrapping all 4 edges cleanly!
    for sx in (-1.06, 1.06):
        t_parts.append(make_box(f"CopingSide_{sx}", (0.24, t_len + 0.22, 0.15), m_sec, loc=(sx, t_cy, 2.26), rot=(0, -0.35 if sx > 0 else 0.35, 0), bevel=0.03))
    t_parts.append(make_box("CopingRear", (2.34, 0.24, 0.15), m_sec, loc=(0, back_y + 0.04, 2.26), rot=(0.35, 0, 0), bevel=0.03))
    t_parts.append(make_box("CopingFront", (2.32, 0.20, 0.14), m_sec, loc=(0, hitch_y + 0.32, 2.24), rot=(-0.3, 0, 0), bevel=0.03))

    # Multi-chunk angular gleaming anthracite coal mound + fireman's brass-ferrule coal shovel!
    coal_chunks = [
        ((0.0, t_cy - 0.32, 2.15), (0.86, 1.05, 0.56)),
        ((-0.44, t_cy - 0.65, 2.08), (0.48, 0.55, 0.44)),
        ((0.46, t_cy - 0.52, 2.10), (0.50, 0.62, 0.42)),
        ((0.08, t_cy + 0.22, 2.05), (0.64, 0.48, 0.38)),
        ((-0.36, t_cy + 0.05, 2.18), (0.42, 0.44, 0.36)),
        ((0.35, t_cy - 0.12, 2.26), (0.38, 0.42, 0.34)),
    ]
    for ci, (cloc, csc) in enumerate(coal_chunks):
        cbm = bmesh.new()
        bmesh.ops.create_icosphere(cbm, subdivisions=1, radius=1.0)
        for v in cbm.verts:
            j = 0.80 + 0.32 * math.sin(v.co.x * 6.4 + ci * 2.1) * math.cos(v.co.y * 5.8 - v.co.z * 5.2)
            v.co.x *= csc[0] * j
            v.co.y *= csc[1] * j
            v.co.z *= csc[2] * j
        c_obj = create_mesh_obj(f"CoalChunk_{ci}", cbm, m_coal, loc=cloc)
        t_parts.append(c_obj)
    # Fireman's coal shovel planted upright at an angle in the coal heap!
    t_parts.append(make_cylinder("ShovelHandle", 0.028, 0.028, 1.15, 6, m_wood, loc=(0.42, t_cy + 0.12, 2.62), rot=(0.35, 0.22, 0)))
    t_parts.append(make_box("ShovelGrip", (0.16, 0.04, 0.04), m_iron, loc=(0.54, t_cy + 0.30, 3.10), rot=(0.35, 0.22, 0), bevel=0.01))

    # Rich Rear Deck Dressing: Water-Fill Manhole + Wooden Tool Locker + Iron Handbrake Wheel + Boarding Ladder!
    t_parts.append(make_cylinder("WaterHatch", 0.34, 0.36, 0.18, 14, m_iron, loc=(-0.22, back_y - 0.42, 2.26)))
    t_parts.append(make_box("ToolLocker", (0.76, 0.44, 0.36), m_wood, loc=(0.44, back_y - 0.44, 2.34), bevel=0.03))
    t_parts.append(make_box("ToolHasp", (0.12, 0.46, 0.10), m_brass, loc=(0.44, back_y - 0.44, 2.40), bevel=0.01))
    # Vertical iron handbrake shaft + spoked wheel on rear-left corner
    t_parts.append(make_cylinder("BrakeShaft", 0.032, 0.032, 1.15, 8, m_iron, loc=(-0.82, back_y + 0.08, 2.15)))
    t_parts.append(
        make_lathe(
            "BrakeWheelRim",
            [(0.22, -0.025), (0.28, -0.025), (0.28, 0.025), (0.22, 0.025)],
            14,
            m_iron,
            loc=(-0.82, back_y + 0.08, 2.72),
            close_caps=False,
        )
    )
    for bsp in range(4):
        t_parts.append(make_box(f"BrakeSpoke_{bsp}", (0.50, 0.03, 0.03), m_iron, loc=(-0.82, back_y + 0.08, 2.72), rot=(0, 0, bsp * math.pi / 4)))

    # Rear Boarding Iron Ladder
    for lx in (0.56, 0.90):
        t_parts.append(make_cylinder(f"LadderRail_{lx}", 0.024, 0.024, 1.48, 6, m_iron, loc=(lx, back_y + 0.06, 1.56)))
    for r_i in range(5):
        t_parts.append(make_cylinder(f"LadderRung_{r_i}", 0.020, 0.020, 0.36, 6, m_iron, loc=(0.73, back_y + 0.06, 1.0 + r_i * 0.28), rot=(0, math.pi / 2, 0)))

    # Twin Corner Brass Ruby Marker Lanterns + Ornate Center Rear Brass Backup Lamp!
    for sx in (-0.98, 0.98):
        t_parts.append(make_cylinder(f"RearMarker_{sx}", 0.10, 0.11, 0.26, 10, m_brass, loc=(sx, back_y + 0.10, 2.38)))
        t_parts.append(make_sphere(f"RearMarkerLens_{sx}", 0.072, 8, 6, m_tail, loc=(sx, back_y + 0.20, 2.38)))
    t_parts.append(make_box("TailLampHousing", (0.30, 0.26, 0.38), m_brass, loc=(0, back_y + 0.08, 1.90), bevel=0.035))
    t_parts.append(make_sphere("TailLampLens", 0.12, 10, 8, m_tail, loc=(0, back_y + 0.21, 1.90)))
    # Brass rear nameplate frame on tender back
    t_parts.append(make_box("RearNumberBadge", (0.72, 0.06, 0.26), m_brass, loc=(0, back_y + 0.03, 1.38), bevel=0.015))

    join_objects(t_parts, "TenderBodyMesh", parent=tender_pivot, pivot_world=(0, hitch_y, 0))
    for twi, twy in enumerate((hitch_y + 1.15, hitch_y + t_len - 0.22)):
        build_spoked_axle_blender(f"TenderWheel_{twi}", 0.46, 0.15, 0.90, m_wheel, m_steel, twy, 0.46, parent=tender_pivot)

    export_glb("loco_classic.glb")


# ==================== 3. ART DECO DREYFUSS / LOEWY BULLET STREAMLINER ====================


def build_streamliner_glb():
    reset_scene()
    m_pri = make_mat("Mat_Primary", (0.14, 0.36, 0.72), metallic=0.68, roughness=0.18)
    m_sec = make_mat("Mat_Secondary", (0.86, 0.24, 0.18), metallic=0.72, roughness=0.22)
    m_iron = make_mat("Mat_Iron", (0.12, 0.14, 0.18), metallic=0.75, roughness=0.42)
    m_steel = make_mat("Mat_Steel", (0.88, 0.91, 0.95), metallic=0.95, roughness=0.14)
    m_brass = make_mat("Mat_Brass", (0.88, 0.66, 0.24), metallic=0.90, roughness=0.20)
    m_wheel = make_mat("Mat_Wheel", (0.76, 0.20, 0.16), metallic=0.55, roughness=0.30)
    m_glass = make_mat("Mat_Glass", (0.08, 0.14, 0.22), metallic=0.82, roughness=0.06)
    m_glow = make_mat("Mat_Glow", (1.0, 0.96, 0.82), roughness=0.1, emission=(1.0, 0.88, 0.56), emission_strength=2.6)
    m_tail = make_mat("Mat_Tail", (1.0, 0.16, 0.12), roughness=0.2, emission=(1.0, 0.12, 0.08), emission_strength=2.0)
    m_saddle = make_mat("Mat_Saddle", (0.46, 0.24, 0.12), roughness=0.78)
    m_blanket = make_mat("Mat_Blanket", (0.78, 0.22, 0.16), roughness=0.90)

    root = bpy.data.objects.new("StreamlinerRoot", None)
    bpy.context.scene.collection.objects.link(root)

    body_parts = []
    # Sweeping Dreyfuss / Raymond Loewy S1 aerodynamic torpedo bullet shroud!
    shroud_bm = bmesh.new()
    stations = [
        (-4.55, 0.20, 1.32, 0.34),
        (-4.05, 0.78, 1.48, 0.80),
        (-3.20, 1.12, 1.62, 1.12),
        (-2.00, 1.18, 1.68, 1.22),
        (0.50, 1.20, 1.72, 1.24),
        (2.85, 1.20, 1.72, 1.24),
        (3.22, 1.06, 1.68, 1.12),
    ]
    rings = []
    for y_pos, rx, cz, rz in stations:
        ring = []
        for i in range(20):
            a = (i / 20) * math.tau
            x = math.cos(a) * rx
            z = cz + math.sin(a) * rz
            if z < 0.62:
                z = 0.62
            ring.append(shroud_bm.verts.new((x, y_pos, z)))
        rings.append(ring)
    for j in range(len(rings) - 1):
        for i in range(20):
            inext = (i + 1) % 20
            shroud_bm.faces.new((rings[j][i], rings[j][inext], rings[j + 1][inext], rings[j + 1][i]))
    shroud_bm.faces.new(list(reversed(rings[0])))
    shroud_bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(shroud_bm, faces=shroud_bm.faces)
    shroud = create_mesh_obj("AeroShroud", shroud_bm, m_pri)
    add_subsurf(shroud, 1)
    set_smooth(shroud)
    body_parts.append(shroud)

    # Iconic Dreyfuss Nose Chrome Waterfall Grille Slats (7 curved Art Deco nose ribs!)
    for gi in range(-3, 4):
        gx = gi * 0.14
        body_parts.append(
            make_tube(
                f"NoseGrille_{gi}",
                [(gx * 0.45, -4.48 + abs(gi) * 0.08, 1.58), (gx * 0.85, -4.34 + abs(gi) * 0.10, 1.10), (gx * 0.95, -4.15 + abs(gi) * 0.10, 0.52)],
                0.034,
                m_steel,
                segs=6,
            )
        )
    # Swept aerodynamic lower nose plow splitter
    body_parts.append(make_box("AeroPlow", (2.15, 0.85, 0.24), m_steel, loc=(0, -3.95, 0.46), rot=(0.24, 0, 0), bevel=0.06))

    # Tall Sculpted Dorsal Art-Deco Speed Fin sweeping from nose to cockpit!
    body_parts.append(make_box("DorsalFin", (0.16, 4.9, 0.54), m_sec, loc=(0, -1.05, 2.98), bevel=0.05, segs=2))
    body_parts.append(make_box("DorsalFinTrim", (0.22, 4.7, 0.09), m_steel, loc=(0, -1.05, 3.24), bevel=0.02))

    # Swept Stainless-Chrome Art Deco Speed-Wings + 4 Glowing Engine Vent Portholes along both flanks!
    for sx in (-1, 1):
        for rz in (1.12, 1.38, 1.64):
            body_parts.append(
                make_tube(
                    f"ChromeRib_{sx}_{rz}",
                    [
                        (sx * 0.24, -4.38, rz),
                        (sx * 1.02, -3.60, rz),
                        (sx * 1.24, -1.8, rz),
                        (sx * 1.24, 3.05, rz),
                    ],
                    0.048,
                    m_steel,
                    segs=6,
                )
            )
        # Flared Deco side-wing fairing blades
        body_parts.append(make_box(f"SideWing_{sx}", (0.16, 3.8, 0.24), m_sec, loc=(sx * 1.26, -0.4, 1.98), bevel=0.04))
        for py in (-1.4, -0.5, 0.4):
            body_parts.append(make_cylinder(f"VentRing_{sx}_{py}", 0.18, 0.18, 0.12, 10, m_steel, loc=(sx * 1.15, py, 2.34), rot=(0, math.pi / 2, 0)))
            body_parts.append(make_cylinder(f"VentGlow_{sx}_{py}", 0.12, 0.12, 0.14, 10, m_glow, loc=(sx * 1.16, py, 2.34), rot=(0, math.pi / 2, 0)))

    # Split Raked Art Deco V-Windshield with Chrome Center Divider!
    body_parts.append(make_box("Windshield", (2.02, 0.96, 0.68), m_glass, loc=(0, 1.28, 2.62), rot=(0.38, 0, 0), bevel=0.10, segs=2))
    body_parts.append(make_box("WindshieldDivider", (0.12, 1.02, 0.72), m_steel, loc=(0, 1.26, 2.64), rot=(0.38, 0, 0), bevel=0.02))

    # Recessed Torpedo Chrome Cyclops Headlamp + Swept Bezel
    body_parts.append(make_cylinder("StreamLampLens", 0.28, 0.28, 0.20, 16, m_glow, loc=(0, -4.34, 1.98), rot=(math.pi / 2, 0, 0)))
    body_parts.append(
        make_lathe(
            "StreamLampBezel",
            [(0.26, -0.06), (0.38, -0.02), (0.38, 0.10), (0.26, 0.10)],
            18,
            m_steel,
            loc=(0, -4.34, 1.98),
            rot=(math.pi / 2, 0, 0),
            close_caps=False,
        )
    )
    body_parts.append(make_cylinder("AeroStack", 0.28, 0.22, 0.48, 14, m_iron, loc=(0, -1.65, 3.04)))
    body_parts.append(make_box("StreamFrame", (1.62, 6.6, 0.40), m_iron, loc=(0, -0.2, 0.68), bevel=0.04))

    # Racing Western Leather Saddle strapped onto the Streamliner's rear dorsal deck!
    sad_y = 2.02
    body_parts.append(make_box("StreamBlanket", (1.26, 1.12, 0.08), m_blanket, loc=(0, sad_y, 2.94), bevel=0.02))
    body_parts.append(make_box("StreamSaddle", (0.76, 0.86, 0.16), m_saddle, loc=(0, sad_y, 3.04), bevel=0.05))
    body_parts.append(make_box("StreamCantle", (0.72, 0.18, 0.28), m_saddle, loc=(0, sad_y + 0.36, 3.16), rot=(0.25, 0, 0), bevel=0.04))
    body_parts.append(make_cylinder("StreamHorn", 0.048, 0.078, 0.18, 10, m_brass, loc=(0, sad_y - 0.38, 3.26)))

    join_objects(body_parts, "LocoBody", parent=root, pivot_world=(0, 0, 0))

    for wi, wy in enumerate((2.1, 0.6, -0.9, -2.4)):
        r = 0.56 if wi == 3 else 0.72
        build_spoked_axle_blender(f"Wheel_{wi}", r, 0.18, 0.90, m_wheel, m_steel, wy, r, parent=root)

    for si, sx in enumerate((-1.06, 1.06)):
        rod = make_box(f"Rod_{si}", (0.08, 3.1, 0.11), m_steel, loc=(sx, 0.3, 0.72), bevel=0.02)
        join_objects([rod], f"Rod_{si}", parent=root, pivot_world=(sx, 0.3, 0.72))

    # Tapered Boat-Tail Art Deco Observation Tender with 3 Swept Chrome Tail Fins + Twin Ruby Turbines!
    hitch_y = 3.36
    tender_pivot = bpy.data.objects.new("Tender", None)
    bpy.context.scene.collection.objects.link(tender_pivot)
    tender_pivot.location = (0, hitch_y, 0)
    tender_pivot.parent = root

    t_parts = []
    t_body = make_box("AeroTenderBody", (2.22, 3.45, 1.92), m_pri, loc=(0, hitch_y + 1.85, 1.56), bevel=0.22, segs=2)
    add_subsurf(t_body, 1)
    t_parts.append(t_body)
    # 3 Swept Art Deco tail fins (center dorsal + twin side flare fins!)
    t_parts.append(make_box("TailFinCenter", (0.14, 2.8, 0.52), m_sec, loc=(0, hitch_y + 2.15, 2.66), rot=(-0.12, 0, 0), bevel=0.04))
    for sx in (-1.08, 1.08):
        t_parts.append(make_box(f"TailFinSide_{sx}", (0.14, 2.9, 0.36), m_sec, loc=(sx, hitch_y + 2.05, 1.96), bevel=0.04))
        t_parts.append(make_cylinder(f"TenderTrim_{sx}", 0.048, 0.048, 3.35, 8, m_steel, loc=(sx * 1.05, hitch_y + 1.85, 1.38), rot=(math.pi / 2, 0, 0)))
        t_parts.append(make_cylinder(f"TailPod_{sx}", 0.16, 0.14, 0.42, 10, m_steel, loc=(sx * 0.72, hitch_y + 3.52, 1.62), rot=(math.pi / 2, 0, 0)))
        t_parts.append(make_sphere(f"TailPodGlow_{sx}", 0.11, 8, 6, m_tail, loc=(sx * 0.72, hitch_y + 3.72, 1.62)))
    t_parts.append(make_sphere("AeroTailLamp", 0.14, 10, 8, m_tail, loc=(0, hitch_y + 3.62, 2.08)))
    join_objects(t_parts, "TenderBodyMesh", parent=tender_pivot, pivot_world=(0, hitch_y, 0))

    for twi, twy in enumerate((hitch_y + 1.05, hitch_y + 2.65)):
        build_spoked_axle_blender(f"TenderWheel_{twi}", 0.45, 0.15, 0.88, m_wheel, m_steel, twy, 0.45, parent=tender_pivot)

    export_glb("loco_streamliner.glb")


# ==================== 4. RANCH ENGINE ROUNDHOUSE BARN ====================


def build_ranch_barn_glb():
    reset_scene()
    m_barn = make_mat("Mat_BarnRed", (0.62, 0.19, 0.14), roughness=0.84)
    m_wood = make_mat("Mat_Timber", (0.48, 0.32, 0.18), roughness=0.88)
    m_trim = make_mat("Mat_Trim", (0.92, 0.87, 0.76), roughness=0.80)
    m_roof = make_mat("Mat_Roof", (0.28, 0.21, 0.16), roughness=0.90)
    m_stone = make_mat("Mat_Stone", (0.52, 0.44, 0.36), roughness=0.92)
    m_iron = make_mat("Mat_Iron", (0.16, 0.18, 0.21), metallic=0.78, roughness=0.45)
    m_win = make_mat("Mat_WindowGlow", (0.98, 0.78, 0.40), roughness=0.25, emission=(0.96, 0.70, 0.32), emission_strength=0.65)

    parts = []
    # DEEP STONE MASONRY FOUNDATION SKIRT (extends -2.2m below ground so barn NEVER floats on any slope!)
    parts.append(make_box("BarnFoundation", (13.6, 18.0, 2.85), m_stone, loc=(0, 0, -0.78), bevel=0.08))
    parts.append(make_box("FoundationLedge", (13.85, 18.25, 0.26), m_stone, loc=(0, 0, 0.62), bevel=0.04))

    # Main timber barn shell + architectural vertical board-and-batten ribs
    parts.append(make_box("BarnCore", (13.0, 17.4, 6.45), m_barn, loc=(0, 0, 3.85), bevel=0.05))
    for y_rib in [-7.5, -5.0, -2.5, 0.0, 2.5, 5.0, 7.5]:
        parts.append(make_box(f"BattenSide_{y_rib}", (13.18, 0.18, 6.42), m_barn, loc=(0, y_rib, 3.85), bevel=0.02))

    # Authentic Gambrel Roof + Exposed Overhanging Rafters + Ridge Beam + Ventilator Cupola!
    bm_g = bmesh.new()
    pts_xz = [(-7.35, 6.85), (-4.45, 10.65), (0.0, 12.45), (4.45, 10.65), (7.35, 6.85)]
    f_verts = [bm_g.verts.new((x, -9.65, z)) for x, z in pts_xz]
    b_verts = [bm_g.verts.new((x, 9.65, z)) for x, z in pts_xz]
    for i in range(len(pts_xz) - 1):
        bm_g.faces.new((f_verts[i], f_verts[i + 1], b_verts[i + 1], b_verts[i]))
    gable_bm = bmesh.new()
    for y_end in (-8.72, 8.72):
        gv = [gable_bm.verts.new((x, y_end, z)) for x, z in [(-6.5, 7.0), (-4.25, 10.5), (0.0, 12.25), (4.25, 10.5), (6.5, 7.0)]]
        gable_bm.faces.new(gv if y_end > 0 else list(reversed(gv)))
    gable_obj = create_mesh_obj("GableWalls", gable_bm, m_barn)
    add_solidify(gable_obj, thickness=0.22)
    parts.append(gable_obj)

    roof = create_mesh_obj("GambrelRoof", bm_g, m_roof)
    add_solidify(roof, thickness=0.30)
    add_bevel(roof, width=0.04, segments=1)
    parts.append(roof)

    # Cream fascia trim boards along gambrel gable ends + ridge beam
    parts.append(make_box("RidgeBeam", (0.34, 19.6, 0.32), m_trim, loc=(0, 0, 12.55), bevel=0.03))
    for yr in (-8.4, -5.6, -2.8, 0.0, 2.8, 5.6, 8.4):
        for sx in (-6.95, 6.95):
            parts.append(make_box(f"RafterTail_{sx}_{yr}", (0.85, 0.16, 0.22), m_wood, loc=(sx, yr, 6.72), bevel=0.02))

    # Roof Cupola Ventilator Tower + Mini Peak Roof + Weathervane spire
    parts.append(make_box("CupolaBase", (2.4, 2.6, 1.9), m_trim, loc=(0, 0, 12.95), bevel=0.05))
    parts.append(make_box("CupolaLouver", (2.54, 2.74, 0.82), m_wood, loc=(0, 0, 13.15), bevel=0.02))
    parts.append(make_cylinder("CupolaRoof", 2.1, 0.05, 1.45, 4, m_roof, loc=(0, 0, 14.52), rot=(0, 0, math.pi / 4)))
    parts.append(make_cylinder("WeatherSpire", 0.04, 0.03, 1.45, 6, m_iron, loc=(0, 0, 15.65)))
    parts.append(make_box("WeatherArrow", (1.25, 0.06, 0.14), m_iron, loc=(0, 0, 16.05), bevel=0.01))

    # Cream corner pilasters + X-Braced Double Sliding Engine Doors on Iron Roller Track (+X side faces Corral!)
    for sx in (-6.52, 6.52):
        for sy in (-8.72, 8.72):
            parts.append(make_box(f"Corner_{sx}_{sy}", (0.48, 0.48, 6.65), m_trim, loc=(sx, sy, 3.85), bevel=0.04))

    parts.append(make_box("SlideDoor", (0.32, 5.8, 5.15), m_barn, loc=(6.62, 0, 3.22), bevel=0.04))
    parts.append(make_box("DoorTrack", (0.20, 11.4, 0.20), m_iron, loc=(6.84, 0, 6.02), bevel=0.02))
    for dy_bar in (-2.85, 0.0, 2.85):
        parts.append(make_box(f"DoorStile_{dy_bar}", (0.38, 0.24, 5.20), m_trim, loc=(6.68, dy_bar, 3.22), bevel=0.02))
    for dz_bar in (0.75, 5.75):
        parts.append(make_box(f"DoorRail_{dz_bar}", (0.38, 5.9, 0.24), m_trim, loc=(6.68, 0, dz_bar), bevel=0.02))
    for ang_x in (0.82, -0.82):
        parts.append(make_box(f"XBrace_{ang_x}", (0.36, 3.35, 0.20), m_trim, loc=(6.70, -1.42, 3.25), rot=(ang_x, 0, 0), bevel=0.02))
        parts.append(make_box(f"XBraceR_{ang_x}", (0.36, 3.35, 0.20), m_trim, loc=(6.70, 1.42, 3.25), rot=(ang_x, 0, 0), bevel=0.02))

    # Covered Timber Porch Lean-To Awning flanking the barn door on corral side (+X) with wooden posts!
    for py_aw in (-6.2, 6.2):
        parts.append(make_box(f"PorchRoof_{py_aw}", (3.2, 4.4, 0.18), m_roof, loc=(8.0, py_aw, 4.65), rot=(0, 0.28, 0), bevel=0.03))
        for dy_p in (-1.9, 1.9):
            parts.append(make_box(f"PorchPost_{py_aw}_{dy_p}", (0.26, 0.26, 4.65), m_wood, loc=(9.35, py_aw + dy_p, 2.15), bevel=0.02))

    # Real Mullioned Hayloft Window + Open Hinged Plank Shutters + Hay-Hoist Beam & Pulley (ZERO floating white square!)
    parts.append(make_box("LoftFrame", (0.34, 2.3, 2.5), m_trim, loc=(6.58, 0, 8.75), bevel=0.04))
    parts.append(make_box("LoftPane", (0.24, 1.85, 2.05), m_win, loc=(6.60, 0, 8.75), bevel=0.01))
    # Dark wood window muntin crossbars breaking up the glass authentically!
    parts.append(make_box("LoftMuntinV", (0.32, 0.12, 2.12), m_wood, loc=(6.68, 0, 8.75), bevel=0.01))
    parts.append(make_box("LoftMuntinH", (0.32, 1.92, 0.12), m_wood, loc=(6.68, 0, 8.75), bevel=0.01))
    for sy_sh in (-1.52, 1.52):
        parts.append(make_box(f"LoftShutter_{sy_sh}", (0.14, 0.92, 2.35), m_wood, loc=(6.70, sy_sh, 8.75), bevel=0.02))

    # Side Mullioned Stable Windows along both gable ends (-Y and +Y) for rich 360-degree silhouette!
    for y_end in (-8.78, 8.78):
        for wx in (-3.2, 3.2):
            parts.append(make_box(f"SideWinF_{y_end}_{wx}", (1.85, 0.28, 1.95), m_trim, loc=(wx, y_end, 4.15), bevel=0.03))
            parts.append(make_box(f"SideWinG_{y_end}_{wx}", (1.45, 0.20, 1.55), m_win, loc=(wx, y_end + (0.04 if y_end > 0 else -0.04), 4.15)))
            parts.append(make_box(f"SideWinMV_{y_end}_{wx}", (0.10, 0.28, 1.62), m_wood, loc=(wx, y_end + (0.08 if y_end > 0 else -0.08), 4.15)))
            parts.append(make_box(f"SideWinMH_{y_end}_{wx}", (1.52, 0.28, 0.10), m_wood, loc=(wx, y_end + (0.08 if y_end > 0 else -0.08), 4.15)))

    parts.append(make_box("HoistBeam", (2.6, 0.34, 0.34), m_wood, loc=(7.65, 0, 10.95), bevel=0.03))
    parts.append(make_cylinder("HoistPulley", 0.32, 0.32, 0.14, 14, m_iron, loc=(8.65, 0, 10.48), rot=(math.pi / 2, 0, 0)))

    join_objects(parts, "RanchBarn", pivot_world=(0, 0, 0))
    export_glb("ranch_barn.glb", ao_radius=3.2, ao_strength=0.48, ground_h=1.35, uv_scale=0.22)


# ==================== 5. BANDED RAILROAD TRESTLE WATER TOWER ====================


def build_water_tower_glb():
    reset_scene()
    m_wood = make_mat("Mat_Wood", (0.50, 0.34, 0.20), roughness=0.88)
    m_roof = make_mat("Mat_Roof", (0.25, 0.18, 0.13), roughness=0.90)
    m_iron = make_mat("Mat_Iron", (0.14, 0.16, 0.19), metallic=0.78, roughness=0.44)
    m_stone = make_mat("Mat_Stone", (0.48, 0.44, 0.38), roughness=0.92)

    parts = []
    # Deep stone pier footings (extends -1.6m below ground!) + 4 heavy trestle timber columns + X-bracing bents
    for lx in (-1.75, 1.75):
        for ly in (-1.75, 1.75):
            parts.append(make_box(f"Pier_{lx}_{ly}", (0.95, 0.95, 2.30), m_stone, loc=(lx, ly, -0.45), bevel=0.06))
            parts.append(make_box(f"Post_{lx}_{ly}", (0.42, 0.42, 6.8), m_wood, loc=(lx, ly, 3.85), bevel=0.03))
    # Horizontal timber girts & diagonal X-braces
    for hz in (2.6, 5.2, 7.1):
        parts.append(make_box(f"GirtX1_{hz}", (3.9, 0.26, 0.26), m_wood, loc=(0, -1.75, hz), bevel=0.02))
        parts.append(make_box(f"GirtX2_{hz}", (3.9, 0.26, 0.26), m_wood, loc=(0, 1.75, hz), bevel=0.02))
        parts.append(make_box(f"GirtY1_{hz}", (0.26, 3.9, 0.26), m_wood, loc=(-1.75, 0, hz), bevel=0.02))
        parts.append(make_box(f"GirtY2_{hz}", (0.26, 3.9, 0.26), m_wood, loc=(1.75, 0, hz), bevel=0.02))
    for ang in (0.68, -0.68):
        parts.append(make_box(f"BraceF_{ang}", (4.1, 0.18, 0.18), m_wood, loc=(0, -1.75, 3.9), rot=(0, ang, 0), bevel=0.02))
        parts.append(make_box(f"BraceB_{ang}", (4.1, 0.18, 0.18), m_wood, loc=(0, 1.75, 3.9), rot=(0, ang, 0), bevel=0.02))

    # Stave-built circular wooden water tank (24 beveled individual stave ribs + floor deck!)
    parts.append(make_cylinder("TankDeck", 3.1, 3.1, 0.24, 24, m_wood, loc=(0, 0, 7.22)))
    parts.append(make_cylinder("TankCore", 2.74, 2.78, 4.45, 24, m_wood, loc=(0, 0, 9.55)))
    # 6 bolted wrought-iron tension hoops!
    for hz in (7.55, 8.15, 8.85, 9.65, 10.50, 11.35):
        hoop = make_lathe(
            f"Hoop_{hz}",
            [(2.76, -0.05), (2.86, -0.04), (2.86, 0.04), (2.76, 0.05)],
            24,
            m_iron,
            loc=(0, 0, hz),
            close_caps=False,
        )
        parts.append(hoop)
    # Conical cedar roof + turned wood finial
    parts.append(make_cylinder("RoofCone", 3.45, 0.06, 2.35, 24, m_roof, loc=(0, 0, 12.90)))
    parts.append(make_lathe("Finial", [(0.16, 0.0), (0.09, 0.35), (0.14, 0.55), (0.02, 0.95)], 12, m_iron, loc=(0, 0, 14.0)))
    # Hinged tapered iron locomotive water delivery spout pointing toward -X (corral side!)
    parts.append(make_cylinder("WaterSpout", 0.44, 0.24, 3.8, 12, m_iron, loc=(-3.65, 0, 7.45), rot=(0, math.pi * 0.36, 0)))
    # Access ladder up the +Y side
    for lx in (-0.3, 0.3):
        parts.append(make_cylinder(f"LadderSide_{lx}", 0.045, 0.045, 11.4, 8, m_wood, loc=(lx, 2.95, 5.7)))
    for rz in range(1, 18):
        parts.append(make_cylinder(f"Rung_{rz}", 0.03, 0.03, 0.62, 6, m_wood, loc=(0, 2.95, rz * 0.62), rot=(0, math.pi / 2, 0)))

    join_objects(parts, "WaterTower", pivot_world=(0, 0, 0))
    export_glb("water_tower.glb", ao_radius=2.8, ao_strength=0.50, ground_h=1.25)


# ==================== 6. RIBBED SONORAN SAGUARO CACTUS ====================


def build_saguaro_cactus_glb():
    reset_scene()
    m_cactus = make_mat("Mat_Cactus", (0.24, 0.39, 0.19), roughness=0.86)

    def make_pleated_branch(name, spine_pts, radii, ribs=10):
        bm = bmesh.new()
        rings = []
        for idx, (pt, rad) in enumerate(zip(spine_pts, radii)):
            p = Vector(pt)
            if idx == 0:
                tangent = (Vector(spine_pts[1]) - p).normalized()
            elif idx == len(spine_pts) - 1:
                tangent = (p - Vector(spine_pts[idx - 1])).normalized()
            else:
                tangent = (Vector(spine_pts[idx + 1]) - Vector(spine_pts[idx - 1])).normalized()
            up_ref = Vector((0, 1, 0)) if abs(tangent.y) < 0.9 else Vector((1, 0, 0))
            side = tangent.cross(up_ref).normalized()
            binorm = tangent.cross(side).normalized()
            ring = []
            segs = ribs * 2
            for s in range(segs):
                a = (s / segs) * math.tau
                pleat = 1.0 + (0.14 if s % 2 == 0 else -0.10)
                offset = (side * math.cos(a) + binorm * math.sin(a)) * (rad * pleat)
                ring.append(bm.verts.new(p + offset))
            rings.append(ring)
        for j in range(len(rings) - 1):
            n = len(rings[j])
            for s in range(n):
                sn = (s + 1) % n
                bm.faces.new((rings[j][s], rings[j][sn], rings[j + 1][sn], rings[j + 1][s]))
        bm.faces.new(rings[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        obj = create_mesh_obj(name, bm, m_cactus)
        set_smooth(obj)
        return obj

    parts = []
    # Main ribbed trunk (4.6m tall)
    parts.append(
        make_pleated_branch(
            "Trunk",
            [(0, 0, 0.0), (0, 0, 1.2), (0.04, 0.02, 2.6), (0.02, -0.02, 3.9), (0, 0, 4.65), (0, 0, 4.9)],
            [0.36, 0.42, 0.40, 0.36, 0.28, 0.06],
            ribs=10,
        )
    )
    # Right graceful curved arm
    parts.append(
        make_pleated_branch(
            "ArmR",
            [(0.28, 0, 1.85), (0.85, 0.05, 1.88), (1.18, 0.08, 2.25), (1.22, 0.08, 3.25), (1.20, 0.08, 3.85), (1.20, 0.08, 4.05)],
            [0.24, 0.28, 0.29, 0.27, 0.21, 0.05],
            ribs=8,
        )
    )
    # Left higher curved arm
    parts.append(
        make_pleated_branch(
            "ArmL",
            [(-0.26, 0, 2.45), (-0.78, -0.06, 2.52), (-1.04, -0.10, 2.90), (-1.06, -0.10, 3.85), (-1.04, -0.10, 4.30), (-1.04, -0.10, 4.48)],
            [0.22, 0.26, 0.26, 0.24, 0.19, 0.05],
            ribs=8,
        )
    )
    join_objects(parts, "SaguaroCactus", pivot_world=(0, 0, 0))
    export_glb("saguaro_cactus.glb")


# ==================== 7. MONUMENT VALLEY NATURAL SANDSTONE ARCH (RIDE-THROUGH!) ====================


def build_sandstone_arch_glb():
    reset_scene()
    m_rock = make_mat("Mat_Sandstone", (0.76, 0.38, 0.22), roughness=0.92)

    # Sculpt a rugged, asymmetric Monument Valley / Utah Delicate-Arch natural fractured sandstone arch!
    # Broad stepped talus buttresses + jagged fractured rock slabs + flattish irregular keystone bridge (28m wide, 18m tall).
    bm = bmesh.new()
    arch_steps = 26
    ring_segs = 12
    rings = []

    for i in range(arch_steps + 1):
        t = i / arch_steps  # 0 = left buttress base, 0.5 = jagged rock bridge top, 1 = right buttress base
        # Asymmetric natural geological arch centerline (taller shoulder on left, slightly sloped weathered lintel)
        ang = math.pi * (1.0 - t)
        cx = math.cos(ang) * 14.0 + math.sin(t * math.pi * 2.0) * 0.85
        # Flatten the crown slightly like a natural horizontal sedimentary sandstone bridge rather than a geometric semicircle!
        s_ang = math.sin(ang)
        arch_curve = (s_ang ** 0.78) * 16.2 + (0.5 - t) * 1.15 * s_ang
        cz = arch_curve - 1.6

        # Wide terraced talus bases flaring dramatically at the ground, slender wind-eroded angular keystone span!
        edge_d = abs(2.0 * t - 1.0)
        base_flare = 1.0 + 1.65 * (edge_d ** 2.1)
        rx = 2.05 * base_flare + 0.35 * math.sin(t * 17.0)
        ry = 2.85 * base_flare + 0.45 * math.cos(t * 13.0)

        # Approximate centerline tangent for clean cross-section frames
        t_prev = max(0.0, t - 0.02)
        t_next = min(1.0, t + 0.02)
        a0 = math.pi * (1.0 - t_prev)
        a1 = math.pi * (1.0 - t_next)
        p0 = Vector((math.cos(a0) * 14.0, 0.0, (math.sin(a0) ** 0.78) * 16.2))
        p1 = Vector((math.cos(a1) * 14.0, 0.0, (math.sin(a1) ** 0.78) * 16.2))
        tangent = (p1 - p0).normalized()
        side = Vector((0, 1, 0))
        norm = side.cross(tangent).normalized()

        ring = []
        for s in range(ring_segs):
            a = (s / ring_segs) * math.tau
            # Blocky fractured octagonal-slab profile instead of round tube cross-section!
            ca = math.cos(a)
            sa = math.sin(a)
            boxy = 1.0 / max(abs(ca), abs(sa), 0.72) * 0.86
            lx = ca * rx * boxy
            ly = sa * ry * boxy

            px = cx + norm.x * lx
            py = ly
            pz = cz + norm.z * lx

            # Stepped horizontal Utah sandstone strata ledges + jagged cliff fracture displacement
            step_z = math.floor(pz * 0.65) / 0.65
            strata_ledge = 0.88 + 0.24 * math.sin(step_z * 1.9 + px * 0.14)
            crag = 1.0 + 0.14 * math.sin(px * 0.72 + py * 1.15 - pz * 0.85) + 0.09 * math.cos(pz * 2.1 + px * 0.45)
            # Flatten bottom of keystone slightly for authentic horizontal sandstone slab underside
            if 0.25 < t < 0.75 and norm.z * ca < -0.3:
                pz += 0.45 * math.sin(t * math.pi)
            ring.append(bm.verts.new((px * (0.94 + 0.06 * crag), py * strata_ledge * crag, pz)))
        rings.append(ring)

    for j in range(len(rings) - 1):
        for s in range(ring_segs):
            sn = (s + 1) % ring_segs
            bm.faces.new((rings[j][s], rings[j][sn], rings[j + 1][sn], rings[j + 1][s]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])

    # Add sculpted craggy talus rock boulders hugging the base of both pillars so it anchors naturally into the prairie!
    for side_x, seed_off in [(-14.2, 1.0), (13.8, 3.7)]:
        for bi in range(4):
            ang_b = seed_off + bi * 1.55
            brx = 3.2 + (bi % 2) * 1.3
            bry = 2.8 + ((bi + 1) % 2) * 1.1
            brz = 2.6 + (bi % 3) * 0.9
            bx = side_x + math.cos(ang_b) * 3.6
            by = math.sin(ang_b) * 3.2
            bz = brz * 0.55 - 0.5
            ret = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
            for v in ret["verts"]:
                j = 0.82 + 0.30 * math.sin(v.co.x * 4.3 + bi * 2.1) * math.cos(v.co.z * 3.7 - v.co.y * 2.9)
                v.co.x = bx + v.co.x * brx * j
                v.co.y = by + v.co.y * bry * j
                v.co.z = bz + (v.co.z * 0.78 if v.co.z > 0.4 else v.co.z) * brz * j

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    arch = create_mesh_obj("SandstoneArch", bm, m_rock)
    # Bevel sharp rock facet edges lightly + auto-smooth for sculpted Firewatch/BotW sandstone planes (never raw spiky tris!)
    add_bevel(arch, width=0.14, segments=1)
    apply_all_modifiers(arch)
    set_smooth(arch)
    export_glb("sandstone_arch.glb", ao_radius=6.0, ao_strength=0.55, ground_h=2.4)


# ==================== 8. SCULPTED STRATIFIED MESA BOULDER ====================


def build_mesa_boulder_glb():
    reset_scene()
    m_rock = make_mat("Mat_Boulder", (0.72, 0.36, 0.21), roughness=0.90)

    # Multi-slab beveled Monument Valley red-rock boulder cluster (replaces raw icosahedrons!)
    parts = []
    slabs = [
        ((0.0, 0.0, 0.72), (1.75, 1.48, 0.92), (0.04, -0.05, 0.2)),
        ((0.95, 0.42, 0.42), (1.05, 0.96, 0.62), (-0.06, 0.08, 1.1)),
        ((-0.88, -0.35, 0.48), (1.12, 0.92, 0.68), (0.05, 0.06, -0.8)),
        ((0.12, -0.18, 1.32), (1.18, 0.96, 0.46), (-0.03, 0.04, 0.5)),
    ]
    for idx, (loc, scale, rot) in enumerate(slabs):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
        for v in bm.verts:
            # Stepped horizontal sandstone strata + flat mesa-style cap
            y_flat = v.co.z
            if y_flat > 0.52:
                y_flat = 0.52 + (y_flat - 0.52) * 0.28
            elif y_flat < -0.58:
                y_flat = -0.58 + (y_flat + 0.58) * 0.25
            ledge = 1.0 + 0.14 * math.sin(y_flat * 7.2 + idx * 1.4) + 0.08 * math.cos(v.co.x * 3.1 - v.co.y * 2.8)
            v.co.x *= scale[0] * ledge
            v.co.y *= scale[1] * ledge
            v.co.z = y_flat * scale[2]
        obj = create_mesh_obj(f"BoulderSlab_{idx}", bm, m_rock, loc=loc, rot=rot)
        set_smooth(obj)
        parts.append(obj)

    join_objects(parts, "MesaBoulder", pivot_world=(0, 0, 0))
    export_glb("mesa_boulder.glb", ao_radius=1.8, ao_strength=0.52, ground_h=0.65)


# ==================== 9. PAINTERLY BOTW DESERT SAGE & CHAMISA SHRUB ====================


def build_desert_bush_glb():
    reset_scene()
    m_wood = make_mat("Mat_Twig", (0.44, 0.30, 0.18), roughness=0.90)
    m_leaf = make_mat("Mat_SageLeaf", (0.58, 0.68, 0.32), roughness=0.84)
    m_bloom = make_mat("Mat_ChamisaBloom", (0.94, 0.78, 0.24), roughness=0.78)

    parts = []
    # Woody gnarled desert shrub stems at base
    for i in range(5):
        a = (i / 5) * math.tau + 0.3
        parts.append(
            make_tube(
                f"Stem_{i}",
                [(0, 0, 0.0), (math.cos(a) * 0.24, math.sin(a) * 0.24, 0.28), (math.cos(a) * 0.48, math.sin(a) * 0.48, 0.52)],
                0.042,
                m_wood,
                segs=6,
            )
        )

    # Soft organic Subsurf-sculpted painterly foliage crowns (smooth curved cushions, ZERO spiky icosahedrons!)
    canopies = [
        ((0.0, 0.0, 0.56), (0.64, 0.58, 0.42), m_leaf),
        ((0.46, 0.22, 0.44), (0.48, 0.46, 0.34), m_leaf),
        ((-0.44, 0.26, 0.46), (0.50, 0.45, 0.35), m_leaf),
        ((0.20, -0.44, 0.42), (0.46, 0.44, 0.32), m_leaf),
        ((-0.34, -0.36, 0.40), (0.44, 0.42, 0.30), m_leaf),
        ((0.18, 0.08, 0.80), (0.38, 0.36, 0.28), m_bloom),
        ((-0.22, -0.10, 0.76), (0.34, 0.32, 0.24), m_bloom),
    ]
    for idx, (loc, sc, mat) in enumerate(canopies):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=7, v_segments=5, radius=1.0)
        for v in bm.verts:
            puff = 0.88 + 0.16 * math.sin(v.co.x * 3.8 + idx) * math.cos(v.co.y * 3.4 - v.co.z * 2.9)
            v.co.x *= sc[0] * puff
            v.co.y *= sc[1] * puff
            v.co.z *= sc[2] * puff
        obj = create_mesh_obj(f"Canopy_{idx}", bm, mat, loc=loc)
        set_smooth(obj)
        parts.append(obj)

    join_objects(parts, "DesertBush", pivot_world=(0, 0, 0))
    export_glb("desert_bush.glb", ao_radius=0.85, ao_strength=0.45, ground_h=0.45)


# ==================== 10. DESTRUCTIBLE RAILROAD FREIGHT CRATE ====================


def build_wood_crate_glb():
    reset_scene()
    m_plank = make_mat("Mat_CrateWood", (0.64, 0.43, 0.24), roughness=0.84)
    m_frame = make_mat("Mat_CrateFrame", (0.48, 0.30, 0.16), roughness=0.86)
    m_iron = make_mat("Mat_Iron", (0.16, 0.18, 0.21), metallic=0.76, roughness=0.44)

    parts = []
    # Recessed inner wooden box
    parts.append(make_box("CrateCore", (1.26, 1.26, 1.26), m_plank, loc=(0, 0, 0.68), bevel=0.03))
    # Outer framed perimeter rails & corner posts
    for sx in (-0.64, 0.64):
        for sy in (-0.64, 0.64):
            parts.append(make_box(f"Post_{sx}_{sy}", (0.14, 0.14, 1.36), m_frame, loc=(sx, sy, 0.68), bevel=0.02))
            # Iron corner bracket bolts
            for bz in (0.12, 1.24):
                parts.append(make_box(f"Iron_{sx}_{sy}_{bz}", (0.18, 0.18, 0.14), m_iron, loc=(sx, sy, bz), bevel=0.015))
    for sz in (0.08, 1.28):
        for sy in (-0.64, 0.64):
            parts.append(make_box(f"RailX_{sz}_{sy}", (1.36, 0.14, 0.14), m_frame, loc=(0, sy, sz), bevel=0.02))
        for sx in (-0.64, 0.64):
            parts.append(make_box(f"RailY_{sz}_{sx}", (0.14, 1.36, 0.14), m_frame, loc=(sx, 0, sz), bevel=0.02))
    # Diagonal X-brace planks on front/back/sides
    for sy in (-0.65, 0.65):
        parts.append(make_box(f"DiagF_{sy}", (1.52, 0.08, 0.14), m_frame, loc=(0, sy, 0.68), rot=(0, 0.78, 0), bevel=0.015))
    for sx in (-0.65, 0.65):
        parts.append(make_box(f"DiagS_{sx}", (0.08, 1.52, 0.14), m_frame, loc=(sx, 0, 0.68), rot=(0.78, 0, 0), bevel=0.015))

    join_objects(parts, "WoodCrate", pivot_world=(0, 0, 0))
    export_glb("wood_crate.glb", ao_radius=0.8, ao_strength=0.48, ground_h=0.35)


# ==================== 11. FRONTIER CROSSROADS TRAIL SIGNPOST ====================


def build_signpost_glb():
    reset_scene()
    m_post = make_mat("Mat_SignTimber", (0.42, 0.28, 0.17), roughness=0.88)
    m_board = make_mat("Mat_SignBoard", (0.68, 0.50, 0.30), roughness=0.84)
    m_iron = make_mat("Mat_Iron", (0.18, 0.19, 0.22), metallic=0.75, roughness=0.48)
    m_stone = make_mat("Mat_Stone", (0.62, 0.36, 0.24), roughness=0.92)

    parts = []
    # Cairn stones anchoring the base
    for i in range(5):
        a = (i / 5) * math.tau
        parts.append(
            make_sphere(
                f"Cairn_{i}",
                0.28 + (i % 2) * 0.08,
                8,
                6,
                m_stone,
                loc=(math.cos(a) * 0.30, math.sin(a) * 0.30, 0.16),
                scale=(1.1, 0.9, 0.65),
            )
        )
    # Main weathered timber post
    parts.append(make_box("SignPost", (0.24, 0.24, 3.85), m_post, loc=(0, 0, 1.92), bevel=0.03))
    parts.append(make_box("PostCap", (0.30, 0.30, 0.10), m_iron, loc=(0, 0, 3.88), bevel=0.02))

    # Three directional weathered arrow boards (pointing toward Meadow, River Ford, Painted Gorge / Echo Mesa!)
    boards = [
        (3.42, 0.0, 1.45),
        (2.96, 1.45, 1.38),
        (2.50, -1.35, 1.32),
    ]
    for idx, (bz, yaw, length) in enumerate(boards):
        bm = bmesh.new()
        hw = length * 0.5
        hh = 0.18
        ht = 0.04
        # Pointed arrow board silhouette along +X
        pts = [(-hw * 0.35, -hh), (hw * 0.72, -hh), (hw, 0.0), (hw * 0.72, hh), (-hw * 0.35, hh)]
        fv = [bm.verts.new((px, -ht, pz)) for px, pz in pts]
        bv = [bm.verts.new((px, ht, pz)) for px, pz in pts]
        bm.faces.new(list(reversed(fv)))
        bm.faces.new(bv)
        for k in range(len(pts)):
            kn = (k + 1) % len(pts)
            bm.faces.new((fv[k], fv[kn], bv[kn], bv[k]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        b_obj = create_mesh_obj(f"ArrowBoard_{idx}", bm, m_board, loc=(0, 0, bz), rot=(0, 0, yaw))
        add_bevel(b_obj, width=0.015, segments=1)
        set_smooth(b_obj)
        parts.append(b_obj)

    join_objects(parts, "FrontierSignpost", pivot_world=(0, 0, 0))
    export_glb("signpost.glb", ao_radius=1.0, ao_strength=0.45, ground_h=0.55)


# ==================== 12. TWISTED DESERT JUNIPER / COTTONWOOD TREE ====================


def build_juniper_tree_glb():
    reset_scene()
    m_bark = make_mat("Mat_Bark", (0.38, 0.25, 0.16), roughness=0.92)
    m_leaf = make_mat("Mat_TreeLeaf", (0.34, 0.49, 0.26), roughness=0.86)
    m_leaf_hi = make_mat("Mat_TreeLeafLight", (0.50, 0.62, 0.30), roughness=0.84)

    parts = []
    # Gnarled twisted Southwestern juniper trunk + buttress roots extending -0.6m into ground!
    parts.append(
        make_tube(
            "TrunkMain",
            [(0.0, 0.0, -0.6), (0.08, -0.05, 0.8), (-0.12, 0.14, 2.2), (0.10, 0.08, 3.5), (0.28, -0.18, 4.55)],
            0.34,
            m_bark,
            segs=7,
        )
    )
    branches = [
        [(0.0, 0.06, 2.1), (-0.95, 0.55, 2.85), (-1.75, 0.88, 3.45)],
        [(0.04, 0.08, 2.7), (1.05, 0.62, 3.35), (1.85, 0.95, 3.85)],
        [(-0.08, 0.10, 2.9), (-0.55, -1.05, 3.55), (-0.95, -1.65, 4.10)],
        [(0.12, -0.04, 3.4), (0.95, -0.82, 4.05), (1.42, -1.18, 4.55)],
    ]
    for bi, pts in enumerate(branches):
        parts.append(make_tube(f"Branch_{bi}", pts, 0.15, m_bark, segs=6))

    # Layered sculptural BotW / Moebius stylized foliage cushions (crisp comic silhouettes, low poly!)
    clouds = [
        ((0.22, -0.12, 5.10), (1.75, 1.55, 0.98), m_leaf_hi),
        ((-1.65, 0.82, 3.85), (1.45, 1.32, 0.84), m_leaf),
        ((1.82, 0.92, 4.20), (1.40, 1.25, 0.82), m_leaf_hi),
        ((-0.92, -1.55, 4.45), (1.35, 1.22, 0.78), m_leaf),
        ((1.35, -1.12, 4.82), (1.28, 1.18, 0.76), m_leaf_hi),
        ((-0.35, 0.25, 4.45), (1.65, 1.48, 0.92), m_leaf),
    ]
    for ci, (loc, sc, mat) in enumerate(clouds):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
        for v in bm.verts:
            puff = 0.86 + 0.18 * math.sin(v.co.x * 3.4 + ci * 1.7) * math.cos(v.co.y * 3.1 - v.co.z * 2.6)
            v.co.x *= sc[0] * puff
            v.co.y *= sc[1] * puff
            v.co.z = (v.co.z * 0.72 if v.co.z < 0 else v.co.z) * sc[2] * puff
        obj = create_mesh_obj(f"Canopy_{ci}", bm, mat, loc=loc)
        set_smooth(obj)
        parts.append(obj)

    join_objects(parts, "JuniperTree", pivot_world=(0, 0, 0))
    export_glb("juniper_tree.glb", ao_radius=2.2, ao_strength=0.45, ground_h=1.2)


# ==================== 13. STACKED WESTERN GOLDEN HAY BALES ====================


def build_hay_bale_glb():
    reset_scene()
    m_hay = make_mat("Mat_Hay", (0.86, 0.68, 0.26), roughness=0.92)
    m_twine = make_mat("Mat_Twine", (0.34, 0.22, 0.12), roughness=0.90)

    parts = []
    bales = [
        ((-0.58, 0.0, 0.36), (1.05, 1.55, 0.72), (0, 0, 0.08)),
        ((0.62, 0.12, 0.36), (1.05, 1.55, 0.72), (0, 0, -0.14)),
        ((0.02, -0.04, 1.06), (1.05, 1.52, 0.70), (0, 0, 0.32)),
    ]
    for bi, (loc, sz, rot) in enumerate(bales):
        parts.append(make_box(f"Hay_{bi}", sz, m_hay, loc=loc, rot=rot, bevel=0.09, segs=1))
        for ty in (-0.38, 0.38):
            parts.append(
                make_box(
                    f"Twine_{bi}_{ty}",
                    (sz[0] + 0.04, 0.05, sz[2] + 0.04),
                    m_twine,
                    loc=(loc[0] - math.sin(rot[2]) * ty, loc[1] + math.cos(rot[2]) * ty, loc[2]),
                    rot=rot,
                    bevel=0.01,
                )
            )
    join_objects(parts, "HayBaleStack", pivot_world=(0, 0, 0))
    export_glb("hay_bale.glb", ao_radius=1.0, ao_strength=0.45, ground_h=0.4)


# ==================== 14. RANCH WATER TROUGH & HANGING LANTERN HITCHING POST ====================


def build_water_trough_glb():
    reset_scene()
    m_wood = make_mat("Mat_Timber", (0.46, 0.30, 0.17), roughness=0.88)
    m_iron = make_mat("Mat_Iron", (0.16, 0.18, 0.21), metallic=0.78, roughness=0.45)
    m_water = make_mat("Mat_TroughWater", (0.20, 0.64, 0.72), roughness=0.14)
    m_glow = make_mat("Mat_Glow", (1.0, 0.90, 0.56), roughness=0.15, emission=(1.0, 0.80, 0.38), emission_strength=2.2)

    parts = []
    # Wooden trough box + iron reinforcement bands + turquoise water surface
    parts.append(make_box("TroughBase", (2.6, 0.96, 0.14), m_wood, loc=(0, 0, 0.24), bevel=0.02))
    for sy in (-0.44, 0.44):
        parts.append(make_box(f"TroughWall_{sy}", (2.64, 0.10, 0.76), m_wood, loc=(0, sy, 0.56), bevel=0.02))
    for sx in (-1.28, 1.28):
        parts.append(make_box(f"TroughEnd_{sx}", (0.10, 0.96, 0.76), m_wood, loc=(sx, 0, 0.56), bevel=0.02))
        parts.append(make_box(f"TroughLeg_{sx}", (0.18, 0.88, 0.26), m_wood, loc=(sx * 0.82, 0, 0.12), bevel=0.02))
        parts.append(make_box(f"Band_{sx}", (0.08, 1.02, 0.08), m_iron, loc=(sx * 0.65, 0, 0.62), bevel=0.01))
    parts.append(make_box("WaterSurface", (2.44, 0.80, 0.08), m_water, loc=(0, 0, 0.80), bevel=0.01))

    # Adjacent tall frontier lantern post with bracket & warm glowing brass lantern!
    parts.append(make_box("LanternPost", (0.20, 0.20, 3.65), m_wood, loc=(-1.85, 0, 1.75), bevel=0.025))
    parts.append(make_box("LanternArm", (0.85, 0.12, 0.12), m_wood, loc=(-1.48, 0, 3.35), bevel=0.015))
    parts.append(make_cylinder("LanternCap", 0.24, 0.08, 0.18, 8, m_iron, loc=(-1.12, 0, 3.06)))
    parts.append(make_cylinder("LanternGlass", 0.14, 0.13, 0.28, 8, m_glow, loc=(-1.12, 0, 2.86)))
    parts.append(make_cylinder("LanternBase", 0.19, 0.16, 0.09, 8, m_iron, loc=(-1.12, 0, 2.68)))

    join_objects(parts, "WaterTroughLantern", pivot_world=(0, 0, 0))
    export_glb("water_trough.glb", ao_radius=1.2, ao_strength=0.45, ground_h=0.45)


# ==================== 15. MONUMENT VALLEY LAYERED SANDSTONE OUTCROP SPIRE ====================


def build_cliff_outcrop_glb():
    reset_scene()
    m_rock = make_mat("Mat_Sandstone", (0.76, 0.37, 0.21), roughness=0.90)

    parts = []
    # Dramatic stepped Monument Valley / Sable red-rock monolith cluster with broad talus plinth!
    towers = [
        ((0.0, 0.0, 3.2), (2.4, 2.1, 4.4), (0.04, -0.03, 0.15)),
        ((2.2, 0.8, 1.8), (1.85, 1.65, 2.6), (-0.05, 0.06, 0.9)),
        ((-2.0, -0.6, 1.4), (1.95, 1.55, 2.1), (0.03, 0.04, -0.6)),
    ]
    for ti, (loc, sc, rot) in enumerate(towers):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
        for v in bm.verts:
            # Flat mesa-tabletop top + stepped horizontal erosion shelves!
            z_norm = v.co.z
            if z_norm > 0.55:
                z_norm = 0.55 + (z_norm - 0.55) * 0.20
            shelf = 0.86 + 0.22 * math.sin(z_norm * 8.5 + ti * 1.9) + 0.10 * math.cos(v.co.x * 2.8 - v.co.y * 2.4)
            taper = 1.18 - max(0.0, z_norm) * 0.34
            v.co.x *= sc[0] * shelf * taper
            v.co.y *= sc[1] * shelf * taper
            v.co.z = z_norm * sc[2]
        obj = create_mesh_obj(f"Outcrop_{ti}", bm, m_rock, loc=loc, rot=rot)
        set_smooth(obj)
        parts.append(obj)

    join_objects(parts, "CliffOutcrop", pivot_world=(0, 0, 0))
    export_glb("cliff_outcrop.glb", ao_radius=3.2, ao_strength=0.50, ground_h=1.5, uv_scale=0.18)


# ==================== 16. FRONTIER TELEGRAPH POLE WITH GLASS INSULATORS ====================


def build_telegraph_pole_glb():
    reset_scene()
    m_wood = make_mat("Mat_Timber", (0.44, 0.29, 0.17), roughness=0.90)
    m_iron = make_mat("Mat_Iron", (0.18, 0.19, 0.22), metallic=0.72, roughness=0.48)
    m_glass = make_mat("Mat_Insulator", (0.28, 0.78, 0.82), roughness=0.18)

    parts = []
    # Weathered tapered frontier pole extending -0.8m below grade + slight organic lean!
    parts.append(make_cylinder("MainPole", 0.24, 0.15, 8.6, 8, m_wood, loc=(0, 0, 3.5), rot=(0.03, -0.02, 0)))
    # Double wooden telegraph crossarms + diagonal iron braces + glowing turquoise glass insulators!
    for arm_z, arm_w in [(7.25, 2.3), (6.45, 1.8)]:
        parts.append(make_box(f"CrossArm_{arm_z}", (arm_w, 0.16, 0.18), m_wood, loc=(0, 0, arm_z), bevel=0.02))
        for sx in (-1, 1):
            parts.append(make_box(f"Brace_{arm_z}_{sx}", (0.65, 0.05, 0.05), m_iron, loc=(sx * 0.34, 0.06, arm_z - 0.28), rot=(0, sx * 0.78, 0)))
            parts.append(make_cylinder(f"Insulator_{arm_z}_{sx}", 0.065, 0.045, 0.14, 8, m_glass, loc=(sx * (arm_w * 0.42), 0, arm_z + 0.14)))
    join_objects(parts, "TelegraphPole", pivot_world=(0, 0, 0))
    export_glb("telegraph_pole.glb", ao_radius=1.2, ao_strength=0.44, ground_h=0.9)


# ==================== 17. ROLLING DESERT TUMBLEWEED ====================


def build_tumbleweed_glb():
    reset_scene()
    m_twig = make_mat("Mat_Twig", (0.58, 0.42, 0.24), roughness=0.92)
    parts = []
    # Tangled spherical desert twig lattice (crisp comic-book desert silhouette!)
    for i in range(10):
        a = (i / 10) * math.tau
        tilt = (i % 3 - 1) * 0.75
        pts = []
        for k in range(9):
            th = (k / 8) * math.tau
            r = 0.62 + 0.14 * math.sin(th * 3 + i)
            x = math.cos(th) * r
            y = math.sin(th) * r * math.cos(tilt)
            z = math.sin(th) * r * math.sin(tilt)
            # Rotate around Z by a
            rx = x * math.cos(a) - y * math.sin(a)
            ry = x * math.sin(a) + y * math.cos(a)
            pts.append((rx, ry, z))
        parts.append(make_tube(f"TwigLoop_{i}", pts, 0.028, m_twig, segs=4))
    join_objects(parts, "Tumbleweed", pivot_world=(0, 0, 0))
    export_glb("tumbleweed.glb", ao_radius=0.8, ao_strength=0.45, ground_h=0.0)


if __name__ == "__main__":
    print(f"Building Iron Horses studio GLB assets with Blender {bpy.app.version_string}...")
    build_cowboy_glb()
    build_classic_loco_glb()
    build_streamliner_glb()
    build_ranch_barn_glb()
    build_water_tower_glb()
    build_saguaro_cactus_glb()
    build_sandstone_arch_glb()
    build_mesa_boulder_glb()
    build_desert_bush_glb()
    build_wood_crate_glb()
    build_signpost_glb()
    build_juniper_tree_glb()
    build_hay_bale_glb()
    build_water_trough_glb()
    build_cliff_outcrop_glb()
    build_telegraph_pole_glb()
    build_tumbleweed_glb()
    print("All 17 UV-mapped studio GLB assets generated with BVH-baked painterly AO!")
