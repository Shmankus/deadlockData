"""Export the Deadlock map as a .glb for the web app (three.js / React Three Fiber).

Pipeline (each step is cached, so later runs start further along):

  1. Game files -> glTF. ValveResourceFormat's Source2Viewer-CLI (tools/vrf/)
     pulls the map's collision mesh out of your Deadlock install:
     map_export/maps/dl_midtown/world_physics_physics.glb (~310 MB).
  2. glTF -> game-space mesh. Keeps only the layers that are real geometry,
     converts to game coordinates, trims to the playable area:
     map_export/dl_midtown_collision.vtp (~34 MB, ~2.8M triangles).
  3. Mesh -> web .glb. Simplifies it, converts to three.js axes, bakes height
     colours into vertex colours, writes public/models/dl_midtown.glb plus
     dl_midtown.json, then meshopt-compresses the .glb with gltf-transform (Node).

Usage (works from any directory):
    .venv/bin/python scripts/exportMap.py                      # ~500k triangles
    .venv/bin/python scripts/exportMap.py --triangles 1000000  # more detail
    .venv/bin/python scripts/exportMap.py --triangles 0        # keep every triangle
    .venv/bin/python scripts/exportMap.py --no-compress        # skip the Node step

After a game update changes the map, delete map_export/ and run it again.

Coordinates: the web .glb is in game units (inches) but Y-up like three.js:
    three (x, y, z) = (game_x, game_z, -game_y)
Apply the same conversion to positions from the database (see game_to_three).
"""

import argparse
import json
import shutil
import struct
import subprocess
import time
from pathlib import Path

import numpy as np
import pyvista as pv
from matplotlib import colormaps

ROOT = Path(__file__).resolve().parent.parent

# Step 1: game files -> glTF
GAME_DIR = Path("/mnt/linux_storage/Games/steamapps/common/Deadlock/game/citadel")
VRF_CLI = ROOT / "tools/vrf/Source2Viewer-CLI"
EXPORT_DIR = ROOT / "map_export"
SOURCE_GLB = EXPORT_DIR / "maps/dl_midtown/world_physics_physics.glb"

# Step 2: glTF -> game-space mesh
MAP_CACHE = EXPORT_DIR / "dl_midtown_collision.vtp"
# Collision layers that are real, visible geometry. The rest of the export is
# invisible walls (player/NPC clip), sky, and line-of-sight blockers.
SOLID_LAYERS = {
    "physics_group_foliage",                                     # main world (streets, buildings)
    "physics_Citadel_Camera_Can_Pass_Through_solid_foliage",     # props, railings, small structures
    "physics_Citadel_Foliage_foliage",
    "physics_Citadel_BlockCamera_Citadel_Camera_Can_Pass_Through_solid_foliage",
    "physics_Citadel_BlockCamera_solid_foliage",
    "physics_window_glass",
    "physics_blocklight_blocklos_blocksound_solid_concrete",
}
MAP_RADIUS = 10752          # playable area is within +-this on x and y
INCHES_TO_METRES = 0.0254   # the glTF export is in metres; game units are inches

# Step 3: mesh -> web .glb
OUT_DIR = ROOT / "public/models"
NAME = "dl_midtown"
DEFAULT_TRIANGLES = 500_000
MAP_OPACITY = 0.05             # material opacity baked into the .glb
COLORMAP = "gist_earth_r"      # height colouring, same as the old desktop viewer
HEIGHT_RANGE = (-1000, 4000)   # game z (up) mapped onto the colormap
GLTF_TRANSFORM = "@gltf-transform/cli@4.5.1"


# --------------------------------------------------------------------------- #
# Steps 1-2: game-space map mesh
# --------------------------------------------------------------------------- #
def _glb_node_names(path: Path) -> list[str]:
    """Node names from the GLB's JSON header (pyvista doesn't keep them)."""
    with open(path, "rb") as f:
        f.read(12)  # magic, version, length
        chunk_len = struct.unpack("<I", f.read(4))[0]
        f.read(4)   # chunk type "JSON"
        gltf = json.loads(f.read(chunk_len))
    return [node.get("name", "") for node in gltf["nodes"]]


def load_map() -> pv.PolyData:
    """The map's solid collision geometry in game units (z up), all triangles."""
    if MAP_CACHE.exists():
        return pv.read(MAP_CACHE)

    if not SOURCE_GLB.exists():
        print("Exporting map collision from the game files (one time)...")
        subprocess.run([
            str(VRF_CLI),
            "-i", str(GAME_DIR / "maps/dl_midtown.vpk"),
            "-f", "maps/dl_midtown/world_physics.vmdl_c",
            "--gltf_export_format", "glb",
            "--game", str(GAME_DIR),
            "-o", str(EXPORT_DIR) + "/",
        ], check=True)

    print("Building map mesh (one time)...")
    blocks = pv.read(SOURCE_GLB)  # blocks come back as Node_0, Node_1, ... in glTF node order
    parts = []
    for i, name in enumerate(_glb_node_names(SOURCE_GLB)):
        if name in SOLID_LAYERS:
            part = blocks[i]
            parts.append(part.combine() if isinstance(part, pv.MultiBlock) else part)
    mesh = pv.merge(parts).extract_surface(algorithm="dataset_surface")

    # glTF (X, Y-up, Z) in metres -> game (x, y, z-up) in game units.
    # Found by matching player positions to the floor: x = Z, y = X, z = Y.
    q = mesh.points / INCHES_TO_METRES
    mesh.points = np.c_[q[:, 2], q[:, 0], q[:, 1]]

    # Drop the scenery far outside the playable area
    r = MAP_RADIUS + 1500
    mesh = mesh.clip_box((-r, r, -r, r, -4000, 7000), invert=False).extract_surface(
        algorithm="dataset_surface"
    )
    mesh.clear_data()
    mesh.save(MAP_CACHE)
    return mesh


# --------------------------------------------------------------------------- #
# Step 3: web .glb
# --------------------------------------------------------------------------- #
def game_to_three(xyz: np.ndarray) -> np.ndarray:
    """Game (x, y, z-up) -> three.js (x, y-up, z). Units are unchanged."""
    xyz = np.asarray(xyz, dtype=float)
    return np.c_[xyz[:, 0], xyz[:, 2], -xyz[:, 1]]


def simplify(mesh: pv.PolyData, target_triangles: int) -> pv.PolyData:
    if not target_triangles or mesh.n_cells <= target_triangles:
        return mesh
    reduction = 1 - target_triangles / mesh.n_cells
    print(f"Simplifying {mesh.n_cells:,} -> ~{target_triangles:,} triangles...")
    t = time.time()
    mesh = mesh.decimate(reduction)
    print(f"  done in {time.time() - t:.0f}s ({mesh.n_cells:,} triangles)")
    return mesh


def height_colors(game_z: np.ndarray) -> np.ndarray:
    lo, hi = HEIGHT_RANGE
    t = np.clip((game_z - lo) / (hi - lo), 0, 1)
    rgba = colormaps[COLORMAP](t)            # floats 0-1
    rgba[:, 3] = 1.0
    return np.round(rgba * 255).astype(np.uint8)


def _pad4(data: bytes) -> bytes:
    return data + b"\0" * (-len(data) % 4)


def write_glb(path: Path, positions: np.ndarray, colors: np.ndarray | None,
              indices: np.ndarray) -> None:
    """Write one mesh to a minimal glTF 2.0 binary.

    No normals are stored: three.js's GLTFLoader turns on flatShading when a mesh
    has none, which gives a faceted look and keeps the file smaller.
    """
    positions = np.ascontiguousarray(positions, dtype=np.float32)
    indices = np.ascontiguousarray(indices, dtype=np.uint32).ravel()

    chunks = [positions.tobytes()]
    if colors is not None:
        chunks.append(np.ascontiguousarray(colors, dtype=np.uint8).tobytes())
    chunks.append(indices.tobytes())

    buffer_views, offset = [], 0
    for chunk in chunks:
        buffer_views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(chunk)})
        offset += len(_pad4(chunk))
    for view in buffer_views[:-1]:
        view["target"] = 34962   # ARRAY_BUFFER
    buffer_views[-1]["target"] = 34963   # ELEMENT_ARRAY_BUFFER

    accessors = [{
        "bufferView": 0, "componentType": 5126, "count": len(positions), "type": "VEC3",
        "min": positions.min(axis=0).tolist(), "max": positions.max(axis=0).tolist(),
    }]
    attributes = {"POSITION": 0}
    if colors is not None:
        accessors.append({"bufferView": 1, "componentType": 5121, "normalized": True,
                          "count": len(colors), "type": "VEC4"})
        attributes["COLOR_0"] = 1
    accessors.append({"bufferView": len(chunks) - 1, "componentType": 5125,
                      "count": len(indices), "type": "SCALAR"})

    gltf = {
        "asset": {"version": "2.0", "generator": "deadlockData exportMap.py"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"name": NAME, "mesh": 0}],
        "meshes": [{"name": NAME, "primitives": [{
            "attributes": attributes, "indices": len(accessors) - 1, "material": 0,
        }]}],
        "materials": [{
            "name": "map",
            "doubleSided": True,
            "alphaMode": "BLEND",
            "pbrMetallicRoughness": {
                "baseColorFactor": [1, 1, 1, MAP_OPACITY],
                "metallicFactor": 0, "roughnessFactor": 1,
            },
        }],
        "buffers": [{"byteLength": offset}],
        "bufferViews": buffer_views,
        "accessors": accessors,
    }

    json_chunk = json.dumps(gltf, separators=(",", ":")).encode()
    json_chunk += b" " * (-len(json_chunk) % 4)
    bin_chunk = b"".join(_pad4(c) for c in chunks)
    total = 12 + 8 + len(json_chunk) + 8 + len(bin_chunk)

    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))            # "glTF", v2
        f.write(struct.pack("<II", len(json_chunk), 0x4E4F534A))      # "JSON"
        f.write(json_chunk)
        f.write(struct.pack("<II", len(bin_chunk), 0x004E4942))       # "BIN\0"
        f.write(bin_chunk)


def compress(path: Path) -> bool:
    """Quantize + meshopt-compress in place with gltf-transform (needs Node)."""
    if not shutil.which("npx"):
        print("npx not found; skipping compression (the .glb still works, just bigger).")
        return False
    tmp = path.with_suffix(".tmp.glb")
    print("Compressing with gltf-transform (meshopt)...")
    result = subprocess.run(
        ["npx", "--yes", GLTF_TRANSFORM, "meshopt", str(path), str(tmp)],
    )
    if result.returncode != 0 or not tmp.exists():
        print("Compression failed; keeping the uncompressed .glb.")
        tmp.unlink(missing_ok=True)
        return False
    tmp.replace(path)
    return True


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--out", type=Path, default=OUT_DIR, help="output folder")
    ap.add_argument("--triangles", type=int, default=DEFAULT_TRIANGLES,
                    help="target triangle count after simplifying (0 = keep all)")
    ap.add_argument("--no-colors", action="store_true",
                    help="don't bake height colours (colour it in a shader instead)")
    ap.add_argument("--no-compress", action="store_true", help="skip the meshopt step")
    args = ap.parse_args()

    mesh = load_map()   # game units, z-up, triangles only
    mesh = simplify(mesh, args.triangles)

    faces = mesh.faces.reshape(-1, 4)
    assert (faces[:, 0] == 3).all(), "expected an all-triangle mesh"
    game_xyz = np.asarray(mesh.points, dtype=float)

    positions = game_to_three(game_xyz)
    colors = None if args.no_colors else height_colors(game_xyz[:, 2])

    args.out.mkdir(parents=True, exist_ok=True)
    glb = args.out / f"{NAME}.glb"
    write_glb(glb, positions, colors, faces[:, 1:])
    raw_mb = glb.stat().st_size / 1e6
    compressed = False if args.no_compress else compress(glb)

    meta = {
        "file": glb.name,
        "units": "game units (inches); 1 unit = 0.0254 m",
        "axes": "three (x, y, z) = (game_x, game_z, -game_y)",
        "triangles": int(mesh.n_cells),
        "vertices": int(mesh.n_points),
        "bounds_three": {"min": positions.min(axis=0).round(1).tolist(),
                         "max": positions.max(axis=0).round(1).tolist()},
        "vertex_colors": None if args.no_colors else {
            "colormap": COLORMAP, "game_height_range": list(HEIGHT_RANGE)},
        "default_opacity": MAP_OPACITY,
        "compression": "EXT_meshopt_compression" if compressed else None,
    }
    (args.out / f"{NAME}.json").write_text(json.dumps(meta, indent=2) + "\n")

    print(f"\nWrote {glb}  ({glb.stat().st_size / 1e6:.1f} MB"
          + (f", {raw_mb:.1f} MB before compression)" if compressed else ")"))
    print(f"      {args.out / (NAME + '.json')}")
    print(f"{meta['triangles']:,} triangles, {meta['vertices']:,} vertices")


if __name__ == "__main__":
    main()
