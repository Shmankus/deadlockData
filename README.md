# Deadlock match database and 3D map viewer

Two halves:

1. **Ingest:** downloads Deadlock matches and stores everything about them in a
   local DuckDB database (`deadlock.duckdb`).
2. **Viewer:** queries that database and shows where deaths/kills happened on the
   real game map, in a 3D desktop window you can fly around.

```
deadlock-api.com ──► match history ─┐
                  ──► salts ─────────┼──► addMatch.py ──► deadlock.duckdb ──┐
                  ──► metadata ──────┤        ▲                              │
Valve replay CDN ──► .dem replay ────┘        │ boon (replay parser)         │
                                                                             ▼
Your Deadlock install ──► dl_midtown.vpk ──► Source2Viewer-CLI ──► map mesh ──► queryLocations.py
                                                                                 (3D window)
```

## Files

| Path | What it is |
|---|---|
| `addMatch.py` | Ingests one match: API + replay → database. All the ingest logic lives here. |
| `addAllByPlayer.py` | Gets a player's match history from the API and calls `addMatch` for each one. |
| `queryLocations.py` | The viewer: builds the map mesh, runs a death/kill query, opens the 3D window. |
| `controls.py` | The fly-around camera (`FlyControls`) used by the viewer. |
| `deadlock.duckdb` | The database (~45 MB per match). |
| `tmp_dems/` | Replays while they're being processed. Normally empty; a leftover file means a download was interrupted, and it's safe to delete. |
| `tools/vrf/` | ValveResourceFormat's `Source2Viewer-CLI`, which reads the game's map files. |
| `map_export/` | The exported map and the cached mesh the viewer actually loads. |

## Setup

Requires **Python 3.14+** (replays are zstd-compressed and that uses the built-in
`compression.zstd` module).

```bash
python3.14 -m venv .venv
.venv/bin/pip install boon-deadlock duckdb polars pyarrow pandas requests tqdm pyvista vtk
```

- boon downloads its game-data catalog (hero / ability / item names) to `~/.boon`
  the first time it's needed.
- The viewer needs Deadlock installed (it reads the map from the game files) and
  `tools/vrf/Source2Viewer-CLI` (the Linux x64 CLI build from
  [ValveResourceFormat releases](https://github.com/ValveResourceFormat/ValveResourceFormat/releases)).
  The game path is `GAME_DIR` at the top of `queryLocations.py`. Both are only
  needed the first time, until the map is cached.

## Usage

```bash
.venv/bin/python addMatch.py 146185989     # one match
.venv/bin/python addAllByPlayer.py         # every match in a player's history
.venv/bin/python queryLocations.py         # open the 3D viewer
```

`addAllByPlayer.py` has the Steam ID hard-coded in the request URL
(`/v1/players/<steam_id>/match-history`). Change it to pull someone else's matches.

---

## How a match gets into the database

`add_match_to_duckdb(match_id)` in `addMatch.py` does this, in order:

1. **Skip if done.** If the match is already in the `matches` table, stop.
2. **Lookup tables.** Refresh `hero_names`, `ability_names`, `modifier_names`
   from boon's catalog (once per run), so IDs elsewhere can be turned into names.
3. **Metadata** (`/v1/matches/{id}/metadata`). Valve's post-game summary: final
   stats, items, deaths with positions and killers, accolades, a stats snapshot
   every 3 minutes, a per-second position path for each player, and a damage
   matrix. Turned into tables by `metadata_tables()`. If this fails, the match
   is skipped and retried next run.
4. **Salts** (`/v1/matches/{id}/salts`). Valve's replay URL contains a secret
   "salt" and a server cluster number; the API knows them. If there's no salt,
   or Valve has already deleted the replay, the match is saved **metadata-only**
   (see below).
5. **Replay download.**
   `http://replay{cluster}.valve.net/1422450/{match_id}_{salt}.dem.bz2`. Despite
   the `.bz2` name, newer replays are actually zstd. The real format is detected
   from the file's first bytes, then it's decompressed to a `.dem` (~400 MB) in
   `tmp_dems/`.
6. **Replay parsing** with [boon](https://pypi.org/project/boon-deadlock/), in
   `replay_tables()`. The replay is a recording of the whole game, so it has
   things the metadata doesn't: every damage instance, kill, ability cast,
   buff/debuff, objective health change, and the state of every player and trooper
   on every tick. The per-tick data is huge, so it's sampled
   (`TICK_SAMPLING`: player state 8×/s, troopers 1×/s; the game runs at 64 ticks/s).
   The `.dem` is deleted once parsed.
7. **Combine.** The API and the replay each know different things about the
   players (API: stats, `account_id`; replay: in-game name, rank, lane). They're
   joined on Steam ID into one `players` table.
8. **Write**, all inside one transaction. Every table is written, and the
   `matches` row goes last.

Each match takes about 20–30 s, mostly the download.

### Matches without a replay

A match is saved without its replay (`matches.has_replay = false`) when any of
these happen, since the metadata is still available:

- the API has no replay salt (old matches, and a few newer ones);
- the salts request is refused with HTTP 400 ("won't be fetched, as it has
  metadata already"), which happens for some older matches;
- the API gives a salt but Valve has deleted the replay (download returns 404).
  Valve deletes replays after about a month.

Network or server errors (timeouts, HTTP 5xx) still fail the match instead, so it's
retried with its replay next run.

- **Has:** everything from the metadata. That includes `players`, `player_deaths`
  (positions and killers, so the viewer works), items, stats, `player_paths`,
  `damage_matrix`.
- **Missing:** every replay table (`damage`, `kills`, `player_ticks`, `troopers`,
  …) and the replay-only fields on `matches` (`build`, `tick_rate`, …) and
  `players` (`rank`, `start_lane`).
- **Names** are looked up from Steam (`/v1/players/steam?account_ids=…`), so
  they're each player's *current* Steam name, not necessarily the one used in that
  match. A player whose lookup fails gets a `NULL` name.
- `team_num` and `matches.winning_team_num` are filled in as the API team + 2, so
  queries using either team numbering work.

Matches ingested before this fallback existed are all `has_replay = true`.

### Why it's safe to cancel or crash

Nothing touches the database until step 8, and step 8 is a single transaction:
either all of a match is saved or none of it is. DuckDB undoes an unfinished
transaction whether the script is stopped with Ctrl+C or killed outright (both
tested). Because the `matches` row is written last and is what step 1 checks, a
half-done match is never mistaken for a finished one; it just gets fetched again
next run. So re-running `addAllByPlayer.py` always picks up where it left off.

Ctrl+C stops the whole batch, not just the current match.

### How the tables are shaped

No schema is written by hand. Each table is created from the first match that has
data for it, and a column is added (`ALTER TABLE`) the first time a match has a
value for it. Nested API objects are flattened into columns; lists become one row
per item. That means:

- New fields Valve adds show up automatically.
- Some tables (`street_brawl_*`, `match_pauses`, …) only exist once a match with
  that data has been ingested.
- Older rows show `NULL` for columns added later.

Table names say where the data came from: `player_*` tables come from the API, and
replay tables are named after boon's datasets (`damage`, `kills`, `player_ticks`,
`troopers`, …). To explore, run `SHOW TABLES` and `DESCRIBE <table>`.

### How the two sources line up

| | Metadata API | Replay |
|---|---|---|
| Player | `account_id` (32-bit) | `steam_id` (64-bit) = `account_id + 76561197960265728` |
| Team | `team` 0 = Hidden King, 1 = Archmother | `team_num` 2 = Hidden King, 3 = Archmother |
| Time | seconds (`game_time_s`, …) | `tick` ÷ 64 |
| Positions | same world units | same world units |

- `hero_id` is unique within a match, so **`(match_id, hero_id)` identifies a
  player in every table**, from either source. `players` has every ID, so it
  bridges everything.
- A player won when `players.team = matches.winning_team`.
  (`player_match_outcome` is *not* a win/loss flag.)
- `tick / 64` matched `game_time_s` to within a second in the match checked;
  matches with pauses drift apart after the pause.
- Positions are in game units (inches), x and y within about ±10,752. Hidden
  King's base is around y = −10,000 and Archmother's around y = +10,000.

---

## How the map is sourced

The viewer doesn't draw a map from the data. It uses the game's own geometry,
taken from your Deadlock install the first time `load_map()` runs:

1. **Game files.** The map lives in
   `…/Deadlock/game/citadel/maps/dl_midtown.vpk` (a Valve archive).
2. **Export.** `Source2Viewer-CLI` pulls out `maps/dl_midtown/world_physics.vmdl_c`
   and converts it to glTF (`map_export/maps/dl_midtown/world_physics_physics.glb`,
   ~310 MB).
3. **Pick the solid layers.** `world_physics` is the **collision mesh**, the
   invisible shape the game uses to decide where players can walk and what blocks
   them. It's split into named layers. `SOLID_LAYERS` keeps the ones that are real
   geometry (streets, buildings, props, glass) and drops invisible walls, player
   clips, sky and line-of-sight blockers. The layer names are read from the GLB's
   JSON header, because pyvista only calls them `Node_0`, `Node_1`, ….
4. **Convert coordinates.** glTF is in metres with Y pointing up; the game is in
   inches with Z up. So divide by 0.0254 and reorder the axes:
   game `x = Z`, `y = X`, `z = Y`.
5. **Trim** everything more than 1,500 units outside the playable area.
6. **Cache** the result as `map_export/dl_midtown_collision.vtp` (~34 MB,
   ~2.7 M triangles). Later runs load this directly, in about a second.

**Why the collision mesh** and not the visual one: it's exactly the surfaces
players stand on, so death positions sit right on it. It's also much simpler, with
no textures or materials to deal with. The downside is it looks blocky, with no
texture or detail.

**How the alignment was checked:** death positions were matched against the
nearest map surface (median 3 units away), and the API's official minimap image
(`/v1/assets/map`) lined up with the mesh viewed from above. Both only work with
the axis order above.

**After a game update changes the map**, delete `map_export/dl_midtown_collision.vtp`
*and* the `.glb` to re-export. Deleting only the `.vtp` rebuilds from the old export.

---

## How the viewer works

`queryLocations.py` is split into two parts: a **query function** that decides
*what* to show, and `show()` that draws it.

```python
df, color_map, title = generate_shmank_sided_death_map()   # or ..._kill_map()
show(df, color_map, title)
```

### Query functions

Each one runs SQL against the database and returns:

- `df`, one row per marker, with at least: `death_pos_x/y/z`, `match_id`,
  `label`, `victim_name`, `victim_hero`, `killer_name`, `killer_hero`, `startTime`.
- `color_map`, `label → (r, g, b)` in 0–1.
- a title shown in the corner of the window.

Positions come from `player_deaths` (the API's death list). That table has the
victim's and killer's positions and the killer's account and hero. The queries
join `players` twice (once as victim, once as killer) for names, and `matches` for
the start time. Because the killer join is an inner `JOIN`, deaths to troopers,
towers or the mid boss (no killer account) are left out.

To add a new view, copy one of the functions, change the `WHERE`, and call it in
the `__main__` block.

### Drawing

- **Map:** the cached mesh, shaded by height with the `bone` colour scale (dark
  low, light high). It's translucent at one opacity everywhere (`MAP_OPACITY`).
  High areas look more solid only because light colours stand out against the
  black background, and because looking through several stacked surfaces adds up.
  *Depth peeling* (`DEPTH_PEELS`) makes VTK draw overlapping see-through walls in
  the right order; lower it if moving around feels slow.
- **Markers:** real 3D spheres (`MARKER_RADIUS` in game units, lifted 40 units off
  the floor because death positions are at the feet). They're sized in the world,
  so they shrink with distance like the buildings do.
- **Clicking** shoots a ray from the mouse; the first sphere it hits is matched to
  the nearest death position, which is highlighted and described in the corner.

### Controls (`controls.py`)

VTK's normal controls orbit around a point, and its built-in keys clash with WASD
(`w` = wireframe, `e` = quit). `FlyControls` replaces them with a noclip-style
camera: the camera is stored as a position plus yaw/pitch, a timer (~60×/s) moves
it while keys are held, and mouse drags turn it.

| Key | Action |
|---|---|
| W A S D | move (W flies the way you're looking) |
| Space / C (or Ctrl) | up / down |
| drag with either button | look around |
| Shift | 4× faster; scroll wheel changes base speed |
| click | details for a marker |
| `[` `]` | map more / less see-through |
| `-` `=` | narrower / wider field of view |
| `,` `.` | smaller / bigger markers |
| R / Q or Esc | reset view / close |

Defaults (speed, field of view, look sensitivity, start position) are constants at
the top of `controls.py`.

---

## Using the database directly

```bash
duckdb deadlock.duckdb
```

```python
import duckdb
con = duckdb.connect("deadlock.duckdb", read_only=True)
df = con.sql("SELECT * FROM players").df()     # .pl() for Polars
```

Only one process can open the file for writing. Use `read_only=True` for
notebooks and the viewer so they can stay open while ingesting.

Names in the lookup tables are internal (`upgrade_kinetic_sash`). Shop items start
with `upgrade_`; `player_items` / `item_purchases` also contain ability unlocks.

## Maintenance

**Re-ingest one match:** delete it from every table, then run `addMatch.py` again.

```python
import duckdb
match_id = 146185989
con = duckdb.connect("deadlock.duckdb")
tables = [t for (t,) in con.execute(
    "SELECT DISTINCT table_name FROM information_schema.columns WHERE column_name = 'match_id'"
).fetchall()]
con.execute("BEGIN")
for t in tables:
    con.execute(f'DELETE FROM "{t}" WHERE match_id = ?', [match_id])
con.execute("COMMIT")
```

**Rebuild everything:** delete or rename `deadlock.duckdb` and run
`addAllByPlayer.py`. Needed after changing `TICK_SAMPLING` if you want old
matches at the new resolution. `deadlock.duckdb.bak`, if present, is from before
the full-data rewrite and can be deleted.

**When a match fails:**

- *HTTP 404 from `/salts` or `/metadata`*: the API doesn't know the match at all,
  so nothing can be saved. (A match whose *replay* is gone is still saved,
  metadata-only.)
- *Network timeouts*: just re-run; finished matches are skipped.
- *`Warning: ... skipping <dataset>`*: boon couldn't parse one replay dataset; the
  rest of the match is still saved.
