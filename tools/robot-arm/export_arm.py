"""
Makes public/demos/robot-arm/arm.glb, the 3D model of Mantis's arm used by the robot arm demo, from Yahboom's STL
meshes. Settings in config.toml; run it with no arguments.

The STLs carry over a million triangles, most of them hidden (the motors' gears, the screws' threads), and no colours.
The script splits each link into its separate parts, drops the parts nobody can see, simplifies the others, and gives
each a material read off a photo of the arm: green anodised aluminium, black plastic, steel, brass.

The result is a tree of named nodes, one per moving piece, each with its origin on its joint. With every joint at zero
the arm stands straight up. Axes as in the robot's kinematics: x = right, y = forward, z = up, in metres.
"""
import os
import shutil
import subprocess
import tomllib
import urllib.request
from pathlib import Path

import fast_simplification
import numpy as np
import pyvista as pv
import trimesh
from trimesh.transformations import euler_matrix, translation_matrix
from trimesh.visual.material import PBRMaterial

HERE = Path(__file__).resolve().parent

MATERIALS = {
    # name: base colour (linear RGB), metalness, roughness
    'green': ((0.010, 0.270, 0.075), 0.30, 0.60),
    'black': ((0.016, 0.017, 0.019), 0.10, 0.55),
    'steel': ((0.620, 0.630, 0.640), 0.90, 0.32),
    'brass': ((0.560, 0.390, 0.130), 0.90, 0.36),
}

# Joint positions with every joint at zero, in metres, from the robot's urdf/arm.urdf: the shoulder is 107.5 mm up, the
# upper arm and the forearm are 82.85 mm each. The gripper's own joints come from the X3 Plus description, measured
# from the grip point (between the fingers), 174.55 mm past the wrist.
JOINT_1 = 0.06605
SHOULDER = 0.10750
LINK = 0.08285
WRIST = SHOULDER + 2 * LINK
GRIP = WRIST + 0.17455


def x3_joint(xyz, rpy=(0, 0, 0)):
    return translation_matrix(xyz) @ euler_matrix(*rpy)


def neutral_poses() -> dict:
    """Pose of each X3 Plus link with every joint at zero. That description has y forward too, like the robot's axes."""
    quarter = np.pi / 2
    poses = {}
    # each link's mesh is drawn around its own joint, pointing along -y
    link = x3_joint((0, 0, 0), (0, 0, quarter)) @ x3_joint((0, 0, 0), (-quarter, 0, 0))
    for name, height in (('arm_link2', SHOULDER), ('arm_link3', SHOULDER + LINK), ('arm_link4', WRIST)):
        poses[name] = translation_matrix((0, 0, height)) @ link
    hand = poses['arm_link4'] @ x3_joint((-0.00215, -0.17455, 0), (quarter, 0, 0))
    poses['arm_link5'] = hand
    fingers = (0, -quarter, 0)
    poses['rlink1'] = hand @ x3_joint((-0.0035, -0.012625, -0.0685), fingers)
    poses['rlink2'] = poses['rlink1'] @ x3_joint((0.03, -0.00075429, 0))
    poses['rlink3'] = hand @ x3_joint((-0.0035, -0.0045, -0.0505), fingers)
    poses['llink1'] = hand @ x3_joint((-0.0035, 0.012375, -0.0685), fingers)
    poses['llink2'] = poses['llink1'] @ x3_joint((0.03, 0.00065104, 0))
    poses['llink3'] = hand @ x3_joint((-0.0035, 0.0045, -0.0505), fingers)
    return poses


# node name: (source file, parent node)
NODES = {
    'stand': ('base_link', None),
    'turret': ('link1', None),
    'upper_arm': ('arm_link2', 'turret'),
    'forearm': ('arm_link3', 'upper_arm'),
    'wrist': ('arm_link4', 'forearm'),
    'hand': ('arm_link5', 'wrist'),
    'right_crank': ('rlink1', 'hand'),
    'right_finger': ('rlink2', 'right_crank'),
    'right_rod': ('rlink3', 'hand'),
    'left_crank': ('llink1', 'hand'),
    'left_finger': ('llink2', 'left_crank'),
    'left_rod': ('llink3', 'hand'),
}


def close(size, *expected) -> bool:
    return all(abs(a - b) < 0.6 for a, b in zip(size, expected))


def material_of(node: str, part: trimesh.Trimesh, largest: bool) -> str | None:
    """Material of one part, by its size in mm (sorted) and place. None = leave the part out."""
    size = np.sort(part.extents) * 1000
    if node == 'stand':
        low, high = part.bounds[:, 2] * 1000
        if size[2] > 200 or high < 6:
            return None  # the plate that carries the Jetson board, and its screws
        if close(size, 3, 3, 36):
            return 'brass'
        if close(size, 7, 65, 65) or close(size, 3, 3, 7):
            return 'steel'
        return 'green' if size[2] > 60 else 'black'
    if node == 'turret':
        return 'green' if largest else 'steel'
    if node in ('upper_arm', 'forearm', 'wrist'):
        if size[2] < 14.5 or close(size, 3, 21, 21) or close(size, 5.6, 21, 21):
            return 'steel'  # screws and the discs on the motors' shafts
        if abs(size[1] - 22.9) < 0.3 and abs(size[2] - 44) < 0.3:
            return 'black'  # a motor's case, in three pieces
        return 'green'
    if node == 'hand':
        if close(size, 15, 21, 23):
            return 'green'
        if size[2] < 26:
            return 'steel'
        return 'black'
    return 'black' if largest else 'steel'  # the gripper's fingers and their bolts


def view_directions(count: int) -> np.ndarray:
    i = np.arange(count) + 0.5
    polar = np.arccos(1 - 2 * i / count)
    azimuth = np.pi * (1 + 5 ** 0.5) * i
    return np.stack([np.cos(azimuth) * np.sin(polar), np.sin(azimuth) * np.sin(polar), np.cos(polar)], axis=1)


def visible_pixels(parts: list, views: int, size: int) -> np.ndarray:
    """In how many pixels each part is seen, over views all around the link (each part drawn in its own colour, without
    lighting)."""
    plotter = pv.Plotter(off_screen=True, window_size=(size, size))
    plotter.set_background('black')
    plotter.disable_anti_aliasing()
    for number, part in enumerate(parts, start=1):
        plotter.add_mesh(pv.wrap(part), color=(0, number >> 8, number & 255), lighting=False)
    plotter.enable_parallel_projection()
    bounds = np.array([p.bounds for p in parts])
    low, high = bounds[:, 0].min(axis=0), bounds[:, 1].max(axis=0)
    centre, radius = (low + high) / 2, np.linalg.norm(high - low) / 2
    seen = np.zeros(len(parts) + 1, dtype=np.int64)
    for direction in view_directions(views):
        up = (0, 0, 1) if abs(direction[2]) < 0.9 else (1, 0, 0)
        plotter.camera_position = [centre + direction * radius * 4, centre, up]
        plotter.camera.parallel_scale = radius
        plotter.reset_camera_clipping_range()
        plotter.render()  # screenshot() alone returns the first view again
        image = plotter.screenshot(return_img=True).astype(np.int64)
        found = (image[..., 1] << 8 | image[..., 2]).ravel()
        seen += np.bincount(found[found <= len(parts)], minlength=len(seen))
    plotter.close()
    return seen[1:]


def simplify(part: trimesh.Trimesh, budgets: list) -> trimesh.Trimesh:
    size = part.extents.max() * 1000
    target = next(b['triangles'] for b in budgets if size <= b['size'])
    if len(part.faces) <= target:
        return part
    vertices, faces = fast_simplification.simplify(part.vertices.astype(np.float32), part.faces, target_count=target,
                                                   agg=2)
    return trimesh.Trimesh(vertices, faces)


def build_node(node: str, mesh: trimesh.Trimesh, config: dict) -> dict:
    """The visible parts of one link, simplified and merged by material."""
    parts = [p for p in mesh.split(only_watertight=False) if len(p.faces) > 20]
    largest = max(range(len(parts)), key=lambda i: parts[i].area)
    kept = [(p, material) for i, p in enumerate(parts) if (material := material_of(node, p, i == largest))]
    seen = visible_pixels([p for p, _ in kept], config['views'], config['view_px'])
    kept = [part for part, pixels in zip(kept, seen) if pixels >= config['min_part_px']]
    merged = {}
    for material in dict.fromkeys(m for _, m in kept):
        group = trimesh.util.concatenate([simplify(p, config['budgets']) for p, m in kept if m == material])
        merged[material] = trimesh.graph.smooth_shade(group, angle=np.radians(config['crease_angle']))
    print(f'{node:13} parts {len(parts):3} -> {len(kept):3}   triangles {len(mesh.faces):7,} -> '
          f'{sum(len(m.faces) for m in merged.values()):6,}   {", ".join(merged)}')
    return merged


def download(config: dict) -> Path:
    folder = HERE / config['input_dir']
    folder.mkdir(exist_ok=True)
    for source in config['sources']:
        for name in source['files']:
            if not (folder / name).exists():
                print('downloading', name)
                with urllib.request.urlopen(source['url'] + name) as response:
                    (folder / name).write_bytes(response.read())
    return folder


def main():
    config = tomllib.loads((HERE / 'config.toml').read_text(encoding='utf-8'))
    folder = download(config)
    poses = neutral_poses()
    poses['base_link'] = np.eye(4)
    poses['link1'] = translation_matrix((0, 0, JOINT_1))

    scene = trimesh.Scene(base_frame='arm')
    materials = {name: PBRMaterial(name=name, baseColorFactor=(*colour, 1.0), metallicFactor=metal,
                                   roughnessFactor=rough)
                 for name, (colour, metal, rough) in MATERIALS.items()}
    total = 0
    for node, (source, parent) in NODES.items():
        mesh = trimesh.load(folder / f'{source}.STL')
        mesh.merge_vertices()
        origin = poses[source][:3, 3]
        aligned = poses[source].copy()
        aligned[:3, 3] = 0
        mesh.apply_transform(aligned)  # the robot's axes, origin still on the joint
        offset = origin - (poses[NODES[parent][0]][:3, 3] if parent else 0)
        scene.graph.update(frame_to=node, frame_from=parent or 'arm', matrix=translation_matrix(offset))
        for material, geometry in build_node(node, mesh, config).items():
            geometry.visual = trimesh.visual.TextureVisuals(material=materials[material])
            name = f'{node}_{material}'
            scene.add_geometry(geometry, node_name=name, geom_name=name, parent_node_name=node)
            total += len(geometry.faces)

    output = (HERE / config['output']).resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    raw = folder / 'arm_uncompressed.glb'
    raw.write_bytes(scene.export(file_type='glb', include_normals=True))
    npx = shutil.which('npx.cmd') or shutil.which('npx')  # .cmd on Windows, where plain npx is a shell script
    if npx is None:
        raise SystemExit('npx not found: install Node, it runs gltfpack')
    subprocess.run([npx, '--yes', config['gltfpack'], '-i', str(raw), '-o', str(output), '-kn', '-km', '-cc'],
                   check=True, env={'NODE_OPTIONS': '--use-system-ca', **os.environ})  # the PC's TLS needs it
    print(f'{total:,} triangles, {raw.stat().st_size:,} bytes -> {output.stat().st_size:,} bytes: {output}')


if __name__ == '__main__':
    main()
