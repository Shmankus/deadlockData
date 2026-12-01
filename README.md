# Deadlock match database and web viewer

Three parts:

1. **Ingest** (Python, `scripts/`): downloads Deadlock matches and stores
   everything about them in a local DuckDB database (`scripts/deadlock.duckdb`).
2. **Web app** (React + Vite): queries that database through the Vite dev server
   and shows the results in the browser.
3. **Map export** (Python, `scripts/exportMap.py`): pulls the game's map out of
   your Deadlock install and converts it to a compressed `.glb` the web app can
   draw in 3D (see [Map](#map)).

```
deadlock-api.com ──► match history ─┐
                  ──► salts ─────────┼──► scripts/addMatch.py ──► scripts/deadlock.duckdb
                  ──► metadata ──────┤        ▲                            │
Valve replay CDN ──► .dem replay ────┘        │ boon (replay parser)       │ native DuckDB (read-only)
                                                                           ▼
                                   browser (src/) ──POST /api/query──► Vite dev server (server/duckdbApi.ts)
```

## Files

| Path | What it is |
|---|---|
| `scripts/addMatch.py` | Ingests one match: API + replay → database. All the ingest logic lives here. |
| `scripts/addAllByPlayer.py` | Gets a player's match history from the API and calls `addMatch` for each one. |
| `scripts/deadlock.duckdb` | The database (~45 MB per match with a replay). |
| `scripts/tmp_dems/` | Replays while they're being processed. Created on demand and normally empty; a leftover file means a download was interrupted, and it's safe to delete. |
| `server/duckdbApi.ts` | Vite plugin that serves `POST /api/query`: runs SQL on the database and returns rows as JSON. |
| `src/db.ts` | `query()`, the browser-side helper for calling `/api/query`. |
| `src/App.tsx` | The React app. |
| `vite.config.ts` | Vite config; sets the database path. |
| `scripts/exportMap.py` | Map export: game files → `map_export/` → `public/models/dl_midtown.glb`. See [Map](#map). |
| `tools/vrf/` | ValveResourceFormat's `Source2Viewer-CLI`, which reads the map out of the game's `.vpk` files. |
| `map_export/` | Intermediate map files: the raw collision mesh from the game, and a cleaned-up copy in game coordinates. |
| `public/models/dl_midtown.glb` | The map for the web app (~2.4 MB, meshopt-compressed). `dl_midtown.json` next to it records its axes, bounds and colours. |

## Setup

**Ingest** requires **Python 3.14+** (replays are zstd-compressed and that uses
the built-in `compression.zstd` module).

```bash
python3.14 -m venv .venv
.venv/bin/pip install boon-deadlock duckdb polars pyarrow pandas requests tqdm
```

boon downloads its game-data catalog (hero / ability / item names) to `~/.boon`
the first time it's needed.

**Map export** needs a few more Python packages, Deadlock installed, and Node.js
(for compression):

```bash
.venv/bin/pip install pyvista numpy matplotlib
```

**Web app** requires Node.js (tested with 24).

```bash
npm install
```

The Python `duckdb` package and the npm `@duckdb/node-api` package must be on the
same major version (both 2.x now). A database file written by a newer DuckDB
can't be opened by an older one.

## Usage

The ingest scripts open `deadlock.duckdb` and `tmp_dems/` relative to the current
directory, so **run them from inside `scripts/`**. Run from anywhere else, they
create a new, empty database there.

```bash
cd scripts
../.venv/bin/python addMatch.py 146185989     # one match
../.venv/bin/python addAllByPlayer.py         # every match in a player's history
```

`addAllByPlayer.py` has the Steam ID hard-coded in the request URL
(`/v1/players/<steam_id>/match-history`). Change it to pull someone else's matches.

To start the web app (from the project root):

```bash
npm run dev       # http://localhost:5173
```

To (re-)export the map (works from any directory):

```bash
.venv/bin/python scripts/exportMap.py
```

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
   `scripts/tmp_dems/`.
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
  (positions and killers), items, stats, `player_paths`,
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

## How the web app queries the database

The browser never sees the database file. It sends SQL to the Vite dev server,
which runs it with native DuckDB (`@duckdb/node-api`) and returns the result as
JSON.

```ts
import { query } from "./db";

const { rows } = await query<{ hero: string; deaths: number }>(
  `SELECT h.name AS hero, COUNT(*) AS deaths
   FROM player_deaths d JOIN hero_names h USING (hero_id)
   WHERE d.match_id = $1 GROUP BY 1 ORDER BY 2 DESC`,
  [146705448],
);
```

- **Parameters:** use `$1`, `$2`, … placeholders and pass values in the second
  argument, rather than building SQL strings from user input.
- **Response:** `{ columns, rows, truncated }`. `rows` is an array of objects
  keyed by column name.
- **Row limit:** results stop at 50,000 rows (`MAX_ROWS` in
  `server/duckdbApi.ts`), with `truncated: true` when cut off. 50,000 rows of
  `player_ticks` is already ~65 MB of JSON, so aggregate in SQL instead of
  fetching raw ticks.
- **Numbers:** BIGINT columns (`COUNT(*)`, `match_id`, `account_id`, …) come back
  as plain JS numbers. Values above 2^53, which a JS number can't hold exactly,
  come back as strings. That includes **64-bit `steam_id`s**, so compare those as
  strings or use `account_id` instead.
- **Read-only and sandboxed:** the database is opened read-only, and queries
  can't read or write other files on disk (`read_csv`, `COPY … TO` and `ATTACH`
  are blocked).
- **Running ingest at the same time:** the server only holds the database open
  while a query is running, so `addMatch.py` can write between queries. A query
  sent while `addMatch.py` holds its write lock fails with HTTP 503 and a "Could
  not set lock" error; retry it once the write finishes.
- **Cancelling:** pass an `AbortSignal` as the third argument. Aborting the fetch
  (or reloading the page) also stops the query on the server.
- **Database path:** `scripts/deadlock.duckdb` by default; set `DUCKDB_PATH` to
  use another file, e.g. `DUCKDB_PATH=/path/to/other.duckdb npm run dev`.

`/api/query` exists only in `npm run dev` and `npm run preview`. A static
`npm run build` output has no server, so it can't query the database on its own.

**Why not DuckDB-WASM in the browser:** it has to load the database into browser
memory, which for a multi-GB file exhausts RAM. It also lags behind: the latest
DuckDB-WASM can't open files written by DuckDB 2.x.

---

## Map

The web app's 3D map is the game's own geometry, taken from your Deadlock install
by `scripts/exportMap.py`. It runs three steps, and each one is cached, so a
re-run starts from the latest file that already exists:

```
Deadlock install ──► Source2Viewer-CLI ──► map_export/maps/dl_midtown/world_physics_physics.glb
 (dl_midtown.vpk)      (tools/vrf/)              │  keep solid layers, game coordinates, trim
                                                 ▼
                                      map_export/dl_midtown_collision.vtp
                                                 │  simplify, three.js axes, height colours,
                                                 ▼  meshopt compression
                                      public/models/dl_midtown.glb  (+ dl_midtown.json)
```

1. **Game files → glTF.** `Source2Viewer-CLI` pulls
   `maps/dl_midtown/world_physics.vmdl_c` out of
   `…/Deadlock/game/citadel/maps/dl_midtown.vpk` (the install path is `GAME_DIR`
   in the script). The result (~310 MB) is the map's **collision mesh**: the
   invisible shape the game uses for walking and blocking, so death positions sit
   right on it.
2. **Clean up** into `map_export/dl_midtown_collision.vtp` (~34 MB, ~2.8M
   triangles). The collision mesh is split into named layers, and only the ones
   that are real geometry are kept:
   `physics_group_foliage` (streets, buildings),
   `physics_Citadel_Camera_Can_Pass_Through_solid_foliage` (props, railings),
   `physics_Citadel_Foliage_foliage`,
   `physics_Citadel_BlockCamera_Citadel_Camera_Can_Pass_Through_solid_foliage`,
   `physics_Citadel_BlockCamera_solid_foliage`, `physics_window_glass`,
   `physics_blocklight_blocklos_blocksound_solid_concrete`. The rest are
   invisible walls, player clips, sky and line-of-sight blockers. The mesh is
   converted to game coordinates and trimmed to the playable area (±10,752
   units on x and y, plus 1,500).
3. **Web export** to `public/models/dl_midtown.glb`:
   - Simplified to ~500k triangles (`--triangles N` to change; `0` keeps all).
   - Height colouring (`gist_earth_r` over game z −1,000 to 4,000) baked into
     vertex colours (`--no-colors` to skip and colour it in a shader instead).
   - Material is double-sided and translucent (opacity 0.05). There are no
     normals, so three.js draws it flat-shaded.
   - Compressed with `@gltf-transform/cli` (meshopt), via `npx`, from ~11.5 MB to
     ~2.4 MB. drei's `useGLTF` decodes this automatically. Skipped if Node is
     missing or with `--no-compress`.
   - `dl_midtown.json` next to it records the axes, bounds, colours and whether
     it's compressed.

**Loading it in React** (React Three Fiber + drei; `public/` is served at `/`):

```tsx
const { scene } = useGLTF("/models/dl_midtown.glb");
return <primitive object={scene} />;
```

**Coordinates.** Database positions and the map line up once both use the same
axes. The web `.glb` stays in game units (inches) but is Y-up like three.js:

```
three (x, y, z) = (game_x, game_z, -game_y)
```

Apply that to `death_pos_x/y/z` (and any other position) before placing it in the
scene. `game_to_three()` in the script does the same thing in Python. Death
positions are at the player's feet; the old desktop viewer raised markers 40 units
so they sat on the floor.

The raw glTF from step 1 is in metres with Y up, so step 2 divides by 0.0254 and
reorders the axes: game `x = Z`, `y = X`, `z = Y`. This was checked by matching
death positions to the nearest map surface (median 3 units away) and by lining up
the API's minimap image (`/v1/assets/map`) with the mesh viewed from above.

**After a game update changes the map**, delete `map_export/` and run the script
again. Deleting only the `.vtp` rebuilds it from the old game export.

`map_export/`, `public/models/` and `tools/` are gitignored, since they contain
Valve's game files and geometry. A fresh clone has to run the export, which needs
Deadlock installed and `tools/vrf/` downloaded from
[ValveResourceFormat's releases](https://github.com/ValveResourceFormat/ValveResourceFormat/releases).

---

## Using the database directly

```bash
duckdb scripts/deadlock.duckdb
```

```python
import duckdb
con = duckdb.connect("scripts/deadlock.duckdb", read_only=True)
df = con.sql("SELECT * FROM players").df()     # .pl() for Polars
```

Only one process can open the file for writing, and while it does, no other
process can open it at all (not even read-only). Use `read_only=True` for
notebooks so ingest can run while they're closed. Close them before running
`addMatch.py`, or it fails to get its lock. The web app handles this itself; see
[above](#how-the-web-app-queries-the-database).

Names in the lookup tables are internal (`upgrade_kinetic_sash`). Shop items start
with `upgrade_`; `player_items` / `item_purchases` also contain ability unlocks.

## Maintenance

**Re-ingest one match:** delete it from every table, then run `addMatch.py` again.

```python
import duckdb
match_id = 146185989
con = duckdb.connect("scripts/deadlock.duckdb")
tables = [t for (t,) in con.execute(
    "SELECT DISTINCT table_name FROM information_schema.columns WHERE column_name = 'match_id'"
).fetchall()]
con.execute("BEGIN")
for t in tables:
    con.execute(f'DELETE FROM "{t}" WHERE match_id = ?', [match_id])
con.execute("COMMIT")
```

**Rebuild everything:** delete or rename `scripts/deadlock.duckdb` and run
`addAllByPlayer.py` (from `scripts/`). Needed after changing `TICK_SAMPLING` if you want old
matches at the new resolution.

**When a match fails:**

- *HTTP 404 from `/salts` or `/metadata`*: the API doesn't know the match at all,
  so nothing can be saved. (A match whose *replay* is gone is still saved,
  metadata-only.)
- *Network timeouts*: just re-run; finished matches are skipped.
- *`Warning: ... skipping <dataset>`*: boon couldn't parse one replay dataset; the
  rest of the match is still saved.
