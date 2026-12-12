import bz2
import shutil
import sys
import time
from compression import zstd
from pathlib import Path

import boon
import duckdb
import polars as pl
import requests
from boon import Demo


DEADLOCK_APP_ID = 1422450
DB_PATH = "deadlock.duckdb"
ZSTD_MAGIC = b"\x28\xb5\x2f\xfd"
API = "https://api.deadlock-api.com/v1"

# Steam64 ID = 32-bit account ID + this offset
STEAM64_BASE = 76561197960265728

# The two per-tick replay datasets are huge at the full 64 ticks/second,
# so keep one row every N ticks (8 = 8 samples/s, 64 = 1 sample/s).
TICK_SAMPLING = {"player_ticks": 8, "troopers": 64}

# TICK_SAMPLING = {"player_ticks": 1, "troopers": 1}

# Replay datasets whose name clashes with a metadata table
BOON_TABLE_NAMES = {"objectives": "objective_events", "mid_boss": "mid_boss_events"}
# Valve deletes replays after about a month. A match saved without a replay is
# checked for one again on later runs while it's younger than this.
REPLAY_RECHECK_DAYS = 40

STREET_BRAWL_DATASETS = {"street_brawl_ticks", "street_brawl_rounds"}
STREET_BRAWL_GAME_MODE = 4

# Metadata match-level lists -> table name. Unlisted lists go to "match_<key>".
MATCH_LIST_TABLES = {
    "objectives": "objective_summary",
    "mid_boss": "mid_boss_summary",
    "teams": "team_tracked_stats",
    "street_brawl_rounds": "street_brawl_rounds_api",
}
# Metadata per-player lists -> table name. Unlisted lists go to "player_<key>".
PLAYER_LIST_TABLES = {
    "death_details": "player_deaths",
    "power_up_buffs": "player_power_ups",
    "player_tracked_stats": "player_tracked_stats",
}
# Per-player lists of plain numbers stay as a list column on `players`
PLAYER_LIST_COLUMNS = {"stats_type_stat"}


# --------------------------------------------------------------------------- #
# Downloading
# --------------------------------------------------------------------------- #


def get_salts(match_id: int) -> tuple[int | None, int | None]:
    """(cluster_id, replay_salt). replay_salt is None when the API has no replay info:
    it's missing for old matches and some newer ones, and the API refuses (HTTP 400)
    to look it up for matches whose metadata it already has. Server/network errors
    still raise, so the match is retried next run instead of saved without a replay."""
    resp = requests.get(f"{API}/matches/{match_id}/salts", timeout=15)
    if 400 <= resp.status_code < 500:
        print(f"Match {match_id}: no replay info from the API ({resp.status_code}: {resp.text[:120]})")
        return None, None
    resp.raise_for_status()
    data = resp.json()
    return data.get("cluster_id"), data.get("replay_salt")


def get_player_names(account_ids: list[int]) -> dict[int, str]:
    """Current Steam names, for matches without a replay (which is where names
    normally come from). Returns {} if the lookup fails; the match still gets saved."""
    try:
        resp = requests.get(
            f"{API}/players/steam",
            params={"account_ids": ",".join(str(a) for a in account_ids)},
            timeout=15,
        )
        resp.raise_for_status()
        return {p["account_id"]: p.get("personaname") for p in resp.json()}
    except Exception as e:
        print(f"Warning: could not look up player names: {e}")
        return {}


def get_metadata(match_id: int) -> dict:
    resp = requests.get(f"{API}/matches/{match_id}/metadata", timeout=60)
    resp.raise_for_status()
    return resp.json()


def download_and_extract_dem(
    match_id: int, cluster_id: int, replay_salt: int, tmp_dir: str = "./tmp_dems"
) -> Path:
    out_dir = Path(tmp_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    bz2_path = out_dir / f"{match_id}_{replay_salt}.dem.bz2"
    dem_path = out_dir / f"{match_id}.dem"

    url = f"http://replay{cluster_id}.valve.net/{DEADLOCK_APP_ID}/{match_id}_{replay_salt}.dem.bz2"
    with requests.get(url, stream=True, timeout=60) as resp:
        resp.raise_for_status()
        with open(bz2_path, "wb") as f:
            shutil.copyfileobj(resp.raw, f)

    # Valve serves these as ".dem.bz2", but newer replays are actually zstd.
    # Detect the real format from the file's magic bytes.
    try:
        with open(bz2_path, "rb") as f:
            magic = f.read(4)
        if magic == ZSTD_MAGIC:
            opener = zstd.open
        elif magic[:3] == b"BZh":
            opener = bz2.open
        else:
            raise ValueError(f"Unknown replay compression (magic bytes {magic.hex()})")

        with opener(bz2_path, "rb") as src, open(dem_path, "wb") as dst:
            shutil.copyfileobj(src, dst)
    except Exception:
        dem_path.unlink(missing_ok=True)
        raise
    finally:
        bz2_path.unlink(missing_ok=True)

    return dem_path


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #


def _flatten(d: dict, prefix: str = "") -> dict:
    """Flatten nested dicts into prefixed keys ({"pos": {"x": 1}} -> {"pos_x": 1})."""
    out = {}
    for k, v in d.items():
        key = f"{prefix}{k}"
        if isinstance(v, dict):
            out.update(_flatten(v, f"{key}_"))
        else:
            out[key] = v
    return out


def _rows_frame(rows: list[dict]) -> pl.DataFrame | None:
    if not rows:
        return None
    return pl.DataFrame(rows, infer_schema_length=None)


def _list_rows(items: list, extra: dict) -> list[dict]:
    """Turn a metadata list (of dicts or plain values) into flat table rows."""
    return [
        {**extra, **(_flatten(x) if isinstance(x, dict) else {"value": x})}
        for x in items
    ]


def _has_null_type(dtype: pl.DataType) -> bool:
    if dtype == pl.Null:
        return True
    if isinstance(dtype, (pl.List, pl.Array)):
        return _has_null_type(dtype.inner)
    if isinstance(dtype, pl.Struct):
        return any(_has_null_type(f.dtype) for f in dtype.fields)
    return False


def _write_table(con: duckdb.DuckDBPyConnection, name: str, df: pl.DataFrame | None):
    """Append df to table `name`, creating the table or adding new columns as needed."""
    if df is None or df.is_empty():
        return
    # Columns with no values have no real type yet (e.g. always-empty lists).
    # Skip them; they get added later by a match that has values.
    df = df.select([c for c, t in df.schema.items() if not _has_null_type(t)])

    exists = con.execute(
        "SELECT 1 FROM information_schema.tables WHERE table_name = ?", [name]
    ).fetchone()
    if not exists:
        con.execute(f'CREATE TABLE "{name}" AS SELECT * FROM df LIMIT 0')
    else:
        existing = {r[0] for r in con.execute(f'DESCRIBE "{name}"').fetchall()}
        for col, col_type, *_ in con.execute("DESCRIBE SELECT * FROM df").fetchall():
            if col not in existing:
                con.execute(f'ALTER TABLE "{name}" ADD COLUMN "{col}" {col_type}')
    con.execute(f'INSERT INTO "{name}" BY NAME SELECT * FROM df')


_names_refreshed = False


def _refresh_name_tables(con: duckdb.DuckDBPyConnection):
    """Lookup tables for hero / ability / modifier IDs (once per process)."""
    global _names_refreshed
    if _names_refreshed:
        return
    for table, fn, id_col in [
        ("hero_names", boon.hero_names, "hero_id"),
        ("ability_names", boon.ability_names, "ability_id"),
        ("modifier_names", boon.modifier_names, "modifier_id"),
    ]:
        try:
            mapping = fn()
        except Exception as e:
            print(f"Warning: could not load {table}: {e}")
            continue
        df = pl.DataFrame(
            {id_col: list(mapping.keys()), "name": list(mapping.values())},
            schema={id_col: pl.Int64, "name": pl.String},
        )
        con.execute(f"CREATE OR REPLACE TABLE {table} AS SELECT * FROM df")
    _names_refreshed = True


# --------------------------------------------------------------------------- #
# Metadata API -> tables
# --------------------------------------------------------------------------- #


def metadata_tables(meta: dict, match_id: int) -> tuple[dict, pl.DataFrame, dict]:
    """Returns (match row, players frame, {table_name: frame})."""
    mi = meta["match_info"]
    tables: dict[str, list[dict]] = {}
    match_row: dict = {"match_id": match_id}

    def add(table: str, rows: list[dict]):
        tables.setdefault(table, []).extend(rows)

    player_list = mi.get("players") or []
    slot_to_account = {p["player_slot"]: p["account_id"] for p in player_list}
    account_to_hero = {p["account_id"]: p["hero_id"] for p in player_list}

    # ---- match-level fields ----
    for key, val in mi.items():
        if key in ("players", "match_id", "match_paths", "damage_matrix"):
            continue
        if key == "custom_user_stats":
            add("custom_stat_names", [{"id": s["id"], "name": s["name"]} for s in val])
        elif isinstance(val, list):
            table = MATCH_LIST_TABLES.get(
                key, key if key.startswith("match_") else f"match_{key}"
            )
            add(table, _list_rows(val, {"match_id": match_id}))
        elif isinstance(val, dict):
            match_row.update(_flatten(val, f"{key}_"))
        else:
            match_row[key] = val

    net_worth = {0: 0, 1: 0}
    for p in player_list:
        if p.get("team") in net_worth:
            net_worth[p["team"]] += p.get("net_worth") or 0
    match_row["net_worth_team_0"] = net_worth[0]
    match_row["net_worth_team_1"] = net_worth[1]

    add("banned_heroes", [
        {"match_id": match_id, "hero_id": h} for h in meta.get("banned_hero_ids") or []
    ])

    # ---- per-player fields ----
    build_ids = meta.get("hero_build_ids") or {}
    pregame_ids = meta.get("pregame_hero_ids") or {}
    player_rows = []
    for p in player_list:
        acct = p["account_id"]
        ids = {"match_id": match_id, "account_id": acct,
               "player_slot": p["player_slot"], "hero_id": p["hero_id"]}
        row = {**ids, "steam_id": acct + STEAM64_BASE,
               "hero_build_id": build_ids.get(str(acct)),
               "pregame_hero_id": pregame_ids.get(str(acct))}

        for key, val in p.items():
            if key in ids:
                continue
            if key == "stats":
                for snap in val:
                    t = {**ids, "time_stamp_s": snap["time_stamp_s"]}
                    add("player_gold_sources", _list_rows(snap.get("gold_sources") or [], t))
                    add("player_custom_stats", [
                        {**t, "stat_id": s["id"], "value": s["value"]}
                        for s in snap.get("custom_user_stats") or []
                    ])
                    add("player_stats", [{**ids, **_flatten({
                        k: v for k, v in snap.items()
                        if k not in ("gold_sources", "custom_user_stats")
                    })}])
            elif key == "power_up_buffs":
                # One row per pickup
                for buff in val:
                    base = {**ids, **{k: v for k, v in buff.items()
                                      if not isinstance(v, list)}}
                    times = buff.get("pickup_times_s") or []
                    values = buff.get("pickup_stat_values") or []
                    add("player_power_ups", [
                        {**base, "pickup_time_s": t,
                         "pickup_stat_value": values[i] if i < len(values) else None}
                        for i, t in enumerate(times)
                    ] or [base])
            elif key == "death_details":
                rows = _list_rows(val, ids)
                for r in rows:
                    r["killer_account_id"] = slot_to_account.get(r.get("killer_player_slot"))
                    r["killer_hero_id"] = account_to_hero.get(r["killer_account_id"])
                add("player_deaths", rows)
            elif isinstance(val, list) and key not in PLAYER_LIST_COLUMNS:
                table = PLAYER_LIST_TABLES.get(
                    key, key if key.startswith("player_") else f"player_{key}"
                )
                add(table, _list_rows(val, ids))
            elif isinstance(val, dict):
                row.update(_flatten(val, f"{key}_"))
            else:
                row[key] = val
        player_rows.append(row)

    frames = {name: _rows_frame(rows) for name, rows in tables.items()}

    # ---- per-second positions / health for every player ----
    mp = mi.get("match_paths") or {}
    path_frames = []
    for path in mp.get("paths") or []:
        n = len(path.get("x_pos") or [])
        if n == 0:
            continue
        series = {k: v for k, v in path.items() if isinstance(v, list) and len(v) == n}
        acct = slot_to_account.get(path["player_slot"])
        path_frames.append(
            pl.DataFrame(series, infer_schema_length=None).with_columns(
                match_id=pl.lit(match_id),
                account_id=pl.lit(acct),
                player_slot=pl.lit(path["player_slot"]),
                hero_id=pl.lit(account_to_hero.get(acct)),
                time_s=pl.int_range(n) * mp.get("interval_s", 1.0),
                # Positions are quantized into 0..resolution across the bounding box
                x=pl.lit(path["x_min"]) + pl.col("x_pos") / mp["x_resolution"]
                  * (path["x_max"] - path["x_min"]),
                y=pl.lit(path["y_min"]) + pl.col("y_pos") / mp["y_resolution"]
                  * (path["y_max"] - path["y_min"]),
            )
        )
    if path_frames:
        frames["player_paths"] = pl.concat(path_frames, how="diagonal_relaxed")

    # ---- cumulative damage by dealer -> target -> source over time ----
    dm = mi.get("damage_matrix") or {}
    sample_times = dm.get("sample_time_s") or []
    details = dm.get("source_details") or {}
    dm_rows = []
    for dealer in dm.get("damage_dealers") or []:
        d_slot = dealer["dealer_player_slot"]
        d_acct = slot_to_account.get(d_slot)
        for src in dealer.get("damage_sources") or []:
            idx = src["source_details_index"]
            src_info = {
                k if k.startswith("source_") else f"source_{k}": v[idx]
                for k, v in details.items() if idx < len(v)
            }
            for tgt in src.get("damage_to_players") or []:
                t_slot = tgt["target_player_slot"]
                t_acct = slot_to_account.get(t_slot)
                for t, dmg in zip(sample_times, tgt.get("damage") or []):
                    dm_rows.append({
                        "match_id": match_id,
                        "sample_time_s": t,
                        "dealer_player_slot": d_slot,
                        "dealer_account_id": d_acct,
                        "dealer_hero_id": account_to_hero.get(d_acct),
                        "target_player_slot": t_slot,
                        "target_account_id": t_acct,
                        "target_hero_id": account_to_hero.get(t_acct),
                        **src_info,
                        "damage": dmg,
                    })
    frames["damage_matrix"] = _rows_frame(dm_rows)

    return match_row, _rows_frame(player_rows), frames


# --------------------------------------------------------------------------- #
# Replay (boon) -> tables
# --------------------------------------------------------------------------- #


def replay_tables(dem_path: Path, match_id: int) -> tuple[dict, pl.DataFrame, dict]:
    """Returns (match fields, players frame, {table_name: frame})."""
    demo = Demo(str(dem_path), preload=False)

    datasets = [
        ds for ds in Demo.available_datasets()
        if ds not in STREET_BRAWL_DATASETS or demo.game_mode == STREET_BRAWL_GAME_MODE
    ]
    # Loading together lets boon share parser passes; fall back to one at a
    # time so a single broken dataset doesn't lose the rest.
    try:
        demo.load(*datasets)
    except Exception:
        for ds in list(datasets):
            try:
                demo.load(ds)
            except Exception as e:
                print(f"Warning: match {match_id}: skipping {ds}: {e}")
                datasets.remove(ds)

    frames = {}
    for ds in datasets:
        df = getattr(demo, ds)
        if ds in TICK_SAMPLING and "tick" in df.columns:
            df = df.filter(pl.col("tick") % TICK_SAMPLING[ds] == 0)
        frames[BOON_TABLE_NAMES.get(ds, ds)] = df.with_columns(match_id=pl.lit(match_id))

    # Fallback for banned_heroes when the metadata has none
    frames["replay_banned_heroes"] = demo.banned_heroes.select("hero_id").with_columns(
        match_id=pl.lit(match_id)
    )

    match_fields = {}
    for attr in ["build", "map_name", "total_ticks", "tick_rate", "game_start_tick",
                 "game_over_tick", "pregame_seconds", "regulation_seconds",
                 "winning_team_num"]:
        try:
            match_fields[attr] = getattr(demo, attr)
        except Exception:
            match_fields[attr] = None

    return match_fields, pl.DataFrame(demo.players), frames


# --------------------------------------------------------------------------- #
# Ingest
# --------------------------------------------------------------------------- #


def add_match_to_duckdb(match_id: int, db_path: str = DB_PATH) -> bool:
    con = duckdb.connect(db_path)

    con.execute("""
        CREATE TABLE IF NOT EXISTS matches (
            match_id BIGINT PRIMARY KEY,
            cluster_id INTEGER,
            replay_salt BIGINT,
            ingested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    # Matches ingested before the metadata-only fallback all had replays
    con.execute("ALTER TABLE matches ADD COLUMN IF NOT EXISTS has_replay BOOLEAN DEFAULT true")
    # Normally added by the first match's metadata; needed up front for the
    # replay re-check below (seconds since 1970, as the API gives it)
    con.execute("ALTER TABLE matches ADD COLUMN IF NOT EXISTS start_time BIGINT")
    con.execute("""
        CREATE TABLE IF NOT EXISTS custom_stat_names (id INTEGER PRIMARY KEY, name VARCHAR)
    """)

    existing = con.execute(
        "SELECT has_replay, start_time FROM matches WHERE match_id = ?", [match_id]
    ).fetchone()
    # A match saved earlier without a replay gets another try while Valve might
    # still have the replay; if there is one now, the match is re-saved with it.
    retry_replay = False
    if existing:
        has_replay, start_time = existing
        too_old = start_time is not None and time.time() - start_time > REPLAY_RECHECK_DAYS * 86400
        if has_replay or too_old:
            print(f"Match {match_id} is ALREADY in {db_path}.")
            con.close()
            return False
        retry_replay = True
        print(f"Match {match_id} is in {db_path} without a replay. Checking for one...")
    else:
        print(f"Match {match_id} not found. Fetching and parsing...")

    dem_path = None
    in_transaction = False
    try:
        _refresh_name_tables(con)

        # 1. Replay info (cheap). A match already saved without a replay only
        # needs work if there's a replay now.
        cluster_id, replay_salt = get_salts(match_id)
        if retry_replay and replay_salt is None:
            print(f"Match {match_id}: still no replay.")
            return False

        # 2. Metadata API (cheap, so fail fast before the big download)
        match_row, api_players, tables = metadata_tables(get_metadata(match_id), match_id)

        # 3. Replay, if Valve still has it. Valve deletes replays after about a
        # month, sometimes while the API still hands out the salt (download -> 404).
        if replay_salt is not None:
            try:
                dem_path = download_and_extract_dem(match_id, cluster_id, replay_salt)
            except requests.HTTPError as e:
                if e.response is None or e.response.status_code != 404:
                    raise
                print(f"Match {match_id}: replay has been deleted by Valve.")
        if retry_replay and dem_path is None:
            print(f"Match {match_id}: still no replay.")
            return False

        match_row.update(cluster_id=cluster_id, replay_salt=replay_salt,
                         has_replay=dem_path is not None)

        if dem_path is None:
            # 4a. No replay: save the metadata on its own. Names come from Steam
            # (current names, not the ones used in the match), and team_num is
            # derived from the API team so queries using either numbering still work.
            if api_players is None:
                raise ValueError("no replay and no players in the metadata")
            print(f"Match {match_id}: replay not available, saving metadata only.")
            if match_row.get("winning_team") is not None:
                match_row["winning_team_num"] = match_row["winning_team"] + 2
            names = get_player_names(api_players["account_id"].to_list())
            players = api_players.with_columns(
                player_name=pl.col("account_id").replace_strict(
                    names, default=None, return_dtype=pl.String),
                team_num=pl.col("team") + 2,
            )
        else:
            # 4b. Replay
            demo_fields, demo_players, demo_tables = replay_tables(dem_path, match_id)
            dem_path.unlink()
            dem_path = None

            match_row.update(demo_fields)
            replay_bans = demo_tables.pop("replay_banned_heroes")
            tables.update(demo_tables)
            if tables.get("banned_heroes") is None:
                tables["banned_heroes"] = replay_bans

            # players: one row per player with both the API stats and the replay's
            # name / team_num (2/3) / lane / rank. API `team` is 0/1.
            if api_players is None:
                players = demo_players.with_columns(match_id=pl.lit(match_id))
            else:
                players = api_players.with_columns(pl.col("steam_id").cast(pl.UInt64)).join(
                    demo_players.drop("hero_id").with_columns(pl.col("steam_id").cast(pl.UInt64)),
                    on="steam_id", how="full", coalesce=True,
                ).with_columns(match_id=pl.lit(match_id))
        stat_names_df = tables.pop("custom_stat_names", None)

        # 5. Insert inside a transaction so partial failures don't corrupt state
        con.execute("BEGIN TRANSACTION")
        in_transaction = True

        if retry_replay:
            # Replace the metadata-only copy: remove this match from every table
            # with a match_id column, then write it again below with the replay.
            # (A rollback puts the old copy back if anything fails.)
            match_tables = con.execute("""
                SELECT c.table_name FROM information_schema.columns c
                JOIN information_schema.tables t USING (table_schema, table_name)
                WHERE c.column_name = 'match_id' AND t.table_type = 'BASE TABLE'
                  AND c.table_schema = 'main'
            """).fetchall()
            for (table,) in match_tables:
                con.execute(f'DELETE FROM "{table}" WHERE match_id = ?', [match_id])

        _write_table(con, "players", players)
        for name, df in tables.items():
            _write_table(con, name, df)
        if stat_names_df is not None:
            con.execute(
                "INSERT OR IGNORE INTO custom_stat_names SELECT DISTINCT id, name "
                "FROM stat_names_df"
            )
        # Written last: the `matches` row marks the match as fully ingested
        _write_table(con, "matches", pl.DataFrame([match_row], infer_schema_length=None))

        con.execute("COMMIT")

        print(f"Match {match_id} {'REPLAY ADDED' if retry_replay else 'ADDED'} to {db_path}.")
        return True

    except Exception:
        if in_transaction:
            con.execute("ROLLBACK")
        raise
    finally:
        # Clean up extracted .dem file to save disk space
        if dem_path is not None and dem_path.exists():
            dem_path.unlink()
        con.close()


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python addMatch.py <match_id>")
        sys.exit(1)

    target_match_id = int(sys.argv[1])
    add_match_to_duckdb(target_match_id)
