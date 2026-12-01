"""Show death locations on the real Deadlock map in a desktop 3D window.

The map is the game's own collision geometry, exported from your Deadlock install
with ValveResourceFormat (tools/vrf/Source2Viewer-CLI) the first time this runs,
then cached in map_export/. Delete the cache after a map update to re-export.

Controls (fly around like a noclip camera in a game):
    W A S D       move (W flies the way you're looking)
    Space / C     up / down
    drag mouse    look around (left or right button)
    Shift         fly faster;  scroll wheel changes the base speed
    click         show details for a death
    [  ]          map more / less see-through
    -  =          narrower / wider field of view
    ,  .          smaller / bigger death markers
    R             back to the starting view;  Q / Esc  close
"""

import json
import struct
import subprocess
import sys
import time
from pathlib import Path

import duckdb
import numpy as np
import pyvista as pv
from vtkmodules.vtkRenderingCore import vtkCellPicker

from datetime import datetime
from zoneinfo import ZoneInfo


my_id = 906921224

GAME_DIR = Path("/mnt/linux_storage/Games/steamapps/common/Deadlock/game/citadel")
VRF_CLI = Path("tools/vrf/Source2Viewer-CLI")
EXPORT_DIR = Path("map_export")
GLB = EXPORT_DIR / "maps/dl_midtown/world_physics_physics.glb"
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
MAP_OPACITY = 0.05   # 1.0 = solid; "[" and "]" adjust it while the window is open
DEPTH_PEELS = 4      # translucency quality; lower it if rotating feels slow
MAP_RADIUS = 10752         # playable area is within +-this on x and y
INCHES_TO_METRES = 0.0254   # the glTF export is in metres; game units are inches


def _glb_node_names(path: Path) -> list[str]:
    """Node names from the GLB's JSON header (pyvista doesn't keep them)."""
    with open(path, "rb") as f:
        f.read(12)  # magic, version, length
        chunk_len = struct.unpack("<I", f.read(4))[0]
        f.read(4)   # chunk type "JSON"
        gltf = json.loads(f.read(chunk_len))
    return [node.get("name", "") for node in gltf["nodes"]]


def load_map() -> pv.PolyData:
    if MAP_CACHE.exists():
        return pv.read(MAP_CACHE)

    if not GLB.exists():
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
    blocks = pv.read(GLB)  # blocks come back as Node_0, Node_1, ... in glTF node order
    parts = []
    for i, name in enumerate(_glb_node_names(GLB)):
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


from controls import FlyControls
# --------------------------------------------------------------------------- #
# Window
# --------------------------------------------------------------------------- #
MARKER_RADIUS = 60        # death sphere size in game units
HELP_TEXT = (
    "W A S D  move        Space / C  up / down\n"
    "drag mouse  look around    Shift  fast\n"
    "scroll  flying speed    click  death info\n"
    "[ ]  map see-through    - =  field of view\n"
    ", .  marker size\n"
    "R  reset    Q  quit"
)

def show(df, color_map, mapType):
    map_mesh = load_map()

    pl = pv.Plotter(window_size=(1400, 1000),
                    title="Deadlock death locations")
    pl.set_background("black")
    # Draws translucent surfaces in the right order (otherwise overlapping walls flicker)
    pl.enable_depth_peeling(number_of_peels=DEPTH_PEELS)
    map_actor = pl.add_mesh(
        map_mesh,
        scalars=map_mesh.points[:, 2], cmap="gist_earth_r", clim=(-1000, 4000),
        show_scalar_bar=False, pickable=False, opacity=MAP_OPACITY,
    )

    xyz = df[["death_pos_x", "death_pos_y", "death_pos_z"]].to_numpy(float).copy()
    xyz[:, 2] += 40  # death position is at the feet; lift the marker onto the floor
    deaths = pv.PolyData(xyz)
    deaths["rgb"] = np.array([color_map[lbl] for lbl in df["label"]])

    # Real 3D spheres (not screen-sized dots), so markers keep the same size in the
    # world: small far away, bigger as you fly up to them, just like the map.
    marker = {"radius": MARKER_RADIUS}

    def draw_markers():
        sphere = pv.Sphere(radius=marker["radius"], theta_resolution=16, phi_resolution=12)
        spheres = deaths.glyph(geom=sphere, scale=False, orient=False)
        return pl.add_mesh(spheres, scalars="rgb", rgb=True, smooth_shading=True,
                        name="deaths", reset_camera=False)

    deaths_actor = draw_markers()

    # ---- interactive window ----
    picker = vtkCellPicker()
    picker.SetTolerance(0.002)
    picker.PickFromListOn()
    picker.AddPickList(deaths_actor)

    def on_click(x, y):
        if not picker.Pick(x, y, 0, pl.renderer):
            return
        # The click hit some sphere's surface; the death is the nearest sphere centre
        i = int(np.argmin(np.linalg.norm(xyz - picker.GetPickPosition(), axis=1)))
        row = df.iloc[i]
        pl.add_mesh(pv.Sphere(radius=marker["radius"] * 1.4, center=xyz[i]), color="white",
                    opacity=0.5, name="selected", pickable=False, reset_camera=False)
        pl.add_text(
            f"{row.killer_name} ({row.killer_hero}) killed {row.victim_name} ({row.victim_hero})\n"
       
            f"match {row.match_id} at {datetime.fromtimestamp(row.startTime, tz=ZoneInfo("America/New_York")).strftime("%m-%d-%Y %I:%M:%S %p %Z")}",
            position="lower_left", font_size=11, color="white", name="info",
        )
        pl.render()

    def update_status():
        pl.add_text(
            f"{mapType}    "
            f"speed {fly.speed:.0f}    fov {pl.camera.GetViewAngle():.0f}    "
            f"map opacity {map_actor.GetProperty().GetOpacity():.2f}    "
            f"marker size {marker['radius']:.0f}",
            position="upper_left", font_size=10, color="gray", name="status")
        pl.render()

    def on_key(key):
        # "[" / "]" make the map more / less see-through
        step = {"bracketleft": -0.01, "bracketright": +0.01}.get(key)
        if step is not None:
            prop = map_actor.GetProperty()
            prop.SetOpacity(float(np.clip(prop.GetOpacity() + step, 0.00, 1.0)))
            update_status()
        # "-" / "=" narrow / widen the field of view
        step = {"minus": -5, "equal": +5, "plus": +5}.get(key)
        if step is not None:
            pl.camera.SetViewAngle(float(np.clip(pl.camera.GetViewAngle() + step, 30, 120)))
            pl.renderer.ResetCameraClippingRange()
            update_status()
        # "," / "." smaller / bigger death markers
        factor = {"comma": 0.8, "period": 1.25}.get(key)
        if factor is not None:
            nonlocal deaths_actor
            marker["radius"] = float(np.clip(marker["radius"] * factor, 10, 1500))
            picker.DeletePickList(deaths_actor)
            deaths_actor = draw_markers()
            picker.AddPickList(deaths_actor)
            pl.remove_actor("selected")
            update_status()

    fly = FlyControls(pl, on_click, on_key, update_status)
    pl.add_text(HELP_TEXT, position="lower_right", font_size=9, color="gray", name="help")
    update_status()
    pl.show()



# --------------------------------------------------------------------------- #
# Deaths
# --------------------------------------------------------------------------- #



def generate_shmank_sided_death_map():
    conn = duckdb.connect("deadlock.duckdb", read_only=True)
    df = conn.execute("""
        SELECT d.death_pos_x, d.death_pos_y, d.death_pos_z,
        d.match_id,
        printf('%d:%02d', d.game_time_s // 60, d.game_time_s % 60) AS time,
        coalesce(h.name, 'hero ' || d.hero_id) AS hero,
        
        p.team AS team,
        p.player_name  AS victim_name,
        h.name         AS victim_hero,
        kp.player_name AS killer_name,
        k.name         AS killer_hero,
        m.start_time   AS startTime
        
        FROM player_deaths d
        LEFT JOIN hero_names h ON h.hero_id = d.hero_id
        LEFT JOIN hero_names k ON k.hero_id = d.killer_hero_id
        JOIN players p  ON p.match_id  = d.match_id AND p.account_id  = d.account_id
        JOIN players kp ON kp.match_id = d.match_id AND kp.account_id = d.killer_account_id
        JOIN matches m  ON m.match_id  = d.match_id
        WHERE p.account_id = 906921224;

    """).df()

    # Each team gets its own gradient; each hero on that team gets one shade of it.
    # Keyed by hero AND team, since a hero can be on either team in different matches.
    TEAM_NAMES = {0: "Hidden King", 1: "Archmother"}
    TEAM_GRADIENTS = {
        0: ((215, 25, 28), (215, 25, 28)),    # red to red
        1: ((130, 220, 255), (130, 220, 255)),  # blue to blue
    }
    df["team_name"] = df["team"].map(TEAM_NAMES)
    df["label"] = df["hero"] + " (" + df["team_name"] + ")"

    color_map = {}
    for team, (start, end) in TEAM_GRADIENTS.items():
        heroes = sorted(df.loc[df["team"] == team, "hero"].unique())
        for i, hero in enumerate(heroes):
            t = i / max(len(heroes) - 1, 1)
            rgb = [(s + (e - s) * t) / 255 for s, e in zip(start, end)]
            color_map[f"{hero} ({TEAM_NAMES[team]})"] = rgb
    return df, color_map, "Shmank Deaths"

def generate_shmank_sided_kill_map():
    conn = duckdb.connect("deadlock.duckdb", read_only=True)
    df = conn.execute("""
        SELECT d.death_pos_x, d.death_pos_y, d.death_pos_z,
        d.match_id,
        printf('%d:%02d', d.game_time_s // 60, d.game_time_s % 60) AS time,
        coalesce(h.name, 'hero ' || d.hero_id) AS hero,
        
        p.team AS team,
        p.player_name  AS victim_name,
        h.name         AS victim_hero,
        kp.player_name AS killer_name,
        k.name         AS killer_hero,
        m.start_time   AS startTime
        
        FROM player_deaths d
        LEFT JOIN hero_names h ON h.hero_id = d.hero_id
        LEFT JOIN hero_names k ON k.hero_id = d.killer_hero_id
        JOIN players p  ON p.match_id  = d.match_id AND p.account_id  = d.account_id
        JOIN players kp ON kp.match_id = d.match_id AND kp.account_id = d.killer_account_id
        JOIN matches m  ON m.match_id  = d.match_id
        WHERE d.killer_account_id = 906921224;

    """).df()

    # Each team gets its own gradient; each hero on that team gets one shade of it.
    # Keyed by hero AND team, since a hero can be on either team in different matches.
    TEAM_NAMES = {0: "Hidden King", 1: "Archmother"}
    TEAM_GRADIENTS = {
        0: ((215, 25, 28), (215, 25, 28)),    # red to red
        1: ((130, 220, 255), (130, 220, 255)),  # blue to blue
    }
    df["team_name"] = df["team"].map(TEAM_NAMES)
    df["label"] = df["hero"] + " (" + df["team_name"] + ")"

    color_map = {}
    for team, (start, end) in TEAM_GRADIENTS.items():
        heroes = sorted(df.loc[df["team"] == team, "hero"].unique())
        for i, hero in enumerate(heroes):
            t = i / max(len(heroes) - 1, 1)
            rgb = [(s + (e - s) * t) / 255 for s, e in zip(start, end)]
            color_map[f"{hero} ({TEAM_NAMES[team]})"] = rgb
    return df, color_map, "Shmank Kills"


if __name__ == "__main__":
    df, color_map, mapType = generate_shmank_sided_death_map()

    show(df, color_map, mapType)
