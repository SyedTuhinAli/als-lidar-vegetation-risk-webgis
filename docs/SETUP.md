# Setup

[← back to README](../README.md)

**Language:** **English** | [Deutsch](SETUP.de.md)

1. Create the conda environment: `conda env create -f environment.yml`. (Stage
   0 needs a separate WSL2 env, `environment-wsl.yml` — see
   [Architecture](../README.md#architecture); skip it if you're starting from the
   already-classified `*_gv7.laz` tiles, which is the common case.)
2. Set credentials as environment variables before launching Jupyter —
   `SPESSARTBAHN_PG_PASSWORD`, `SPESSARTBAHN_GS_PASSWORD` — or run
   `setup_credentials.py` interactively. Nothing is hardcoded in the
   notebooks.
3. Optionally set `SPESSARTBAHN_BASE_DIR` if running the notebooks outside
   the `notebooks/` folder's default layout.
4. PostgreSQL 17 + PostGIS and GeoServer must be reachable locally (or
   adjust the connection settings in each notebook's config cell).
5. Download [PotreeConverter](https://github.com/potree/PotreeConverter/releases)
   (2.1.1 used here; Windows binaries) and unzip it so the executable ends up
   at `006_tools/PotreeConverter_windows_x64/PotreeConverter.exe` relative to
   the project root (or wherever `SPESSARTBAHN_BASE_DIR` points). Only needed
   for Stage 5a/5b — if it's missing, those notebooks print the conversion
   commands instead of running them rather than failing, so you can still
   run the rest of the pipeline without it.
6. Download the [Potree 1.8.2 viewer release](https://github.com/potree/potree/releases/tag/1.8.2)
   and unzip it so its `build/potree` and `libs` folders end up at
   `frontend/potree/Potree_1.8.2/Potree_1.8.2/build/potree` and
   `frontend/potree/Potree_1.8.2/Potree_1.8.2/libs` relative to the project
   root — `frontend/index.html` loads the viewer from those exact paths
   (`potreeBuild` / `potreeLibs`). Only needed to actually view the 3D point
   clouds in the frontend; the map/risk-table side of the UI works without it.

Run the whole pipeline end to end with one command:

```
python run_pipeline.py
```

This runs every stage headlessly via `jupyter nbconvert`, in the order
above, and writes a log per stage to `notebooks/run_logs/`. Use
`--only stage1a stage2a` to run a subset, or `--from-stage stage3a` to
resume partway through after fixing a failure.

### Windows: GeoServer data-directory permissions (local install only)

If GeoServer is a local Windows install rather than the Docker service
below, its data directory (`C:\ProgramData\GeoServer` by default) is
locked down the same way `C:\Program Files` is. Stage 4a/4b's idempotent
publish pattern (`DELETE featureType → poll until gone → delete the
stale on-disk featureType folder → POST fresh`) needs to delete and
recreate files under that directory on every re-run — a non-elevated
Python kernel can't do that by default, and you'll see `Access is
denied` on the `rmdir` step.

One-time fix, run once per workspace in an elevated Command Prompt or
PowerShell:

```
icacls "C:\ProgramData\GeoServer\workspaces\<your-workspace>" /grant "<your-username>:(OI)(CI)F" /T
```

(In PowerShell, keep the whole `<user>:(OI)(CI)F` argument quoted as one
string — unquoted, PowerShell tries to parse `(OI)` as a subexpression.)

If GeoServer itself won't even start (`Unable to create temp dir` in its
startup log), the same permission wall applies to the install directory
— grant Modify on `C:\Program Files\GeoServer` the same way, via its
Properties → Security tab.

**Files that already existed before the `icacls` grant.** `/grant` only
*adds* a new ALLOW entry — it does not clear a conflicting permission a
file already has from whenever it was first created (e.g. back when
GeoServer ran as a Windows Service, under a different security context).
That stale, file-level permission wins over the folder's new inherited
one, so feature-type folders and style files that predate the grant can
still fail with `Access is denied` (Cell 6) or a bare, detail-less `400
Bad Request` (Cell 7's `upload_style`), even after the `icacls` command
above succeeds.

Both stage4a/4b notebooks now work around this automatically: Cell 4
starts GeoServer **elevated** (`Start-Process -Verb RunAs` on
`startup.bat`, one UAC prompt per GeoServer restart) instead of as a
plain background process. Running elevated lets GeoServer's own internal
deletes (Cell 6's `DELETE featureType → poll → rmdir`, Cell 7's
`upload_style`'s `DELETE ?purge=true → poll → POST fresh`) override
these legacy per-file permissions directly, so nothing needs a manual
Shift+Delete in Explorer any more. If GeoServer was already running
non-elevated (started before this fix, or from a previous session), Cell
4 won't restart it — stop the old `java.exe`/`javaw.exe` process first
(Task Manager → Details tab) so the elevated relaunch actually happens.

### Regenerate the "Key results" charts

After Stage 3a/3b (or any time the corrected data changes), the three charts
in the README's "Key results" section can be regenerated straight from the
live database:

```
conda activate pointcloud
set SPESSARTBAHN_PG_PASSWORD=<your local Postgres password>
python make_result_charts.py
```

This writes fresh PNGs into `docs/images/` — review them before committing,
since the underlying category breakdowns (not just the styling) can shift if
the corrected data changed.

### Browse the result locally (no Docker)

With PostGIS and GeoServer already populated by the pipeline above (local
installs, not Docker), the simplest way to actually look at the WebGIS is:

```
frontend\start_webgis.bat
```

Double-click it, or run it from a terminal. It self-elevates, makes sure
GeoServer is up, serves `frontend/` on `http://localhost:8000` (via
`range_server.py`, which also proxies WFS/WMS requests to GeoServer), and
opens the frontend in your browser. This is the primary way the project is
actually used day to day.

Optionally, also run the FastAPI service (`api/`) on a separate port
alongside it, so the sidebar's rail/power worklists rank by the real
PostGIS-computed risk category instead of a client-side tree count — see
`api/README.md`'s "Run locally (without Docker)" section. It's additive:
the map and worklists both work fine without it, just with a cruder
client-side ranking.

### Run the serving stack (PostGIS + GeoServer + API) with Docker

Alternatively, the always-on services don't need PostgreSQL or GeoServer
installed locally at all:

```
cp env.example .env   # fill in real values first
docker compose up --build
```

This starts PostGIS, GeoServer (`kartoza/geoserver:2.25.2`, default admin
credentials overridden from `.env` -- not necessarily the same GeoServer
version as a local Windows install; REST/publish behavior should match but
hasn't been verified line for line against it), and the API at
<http://localhost:8000> (interactive docs at `/docs`).
`make up` / `make down` / `make logs` are shortcuts for the same.

This is a separate scenario from `start_webgis.bat` above, not a
complement to it -- the two aren't meant to run together. `start_webgis.bat`
doesn't wire into this stack regardless: `range_server.py` already binds
`:8000` itself (a collision with the API here), and the frontend's
`CFG.riskApiBase` is hardcoded to `:8001`, not this stack's `:8000`. If you
want the frontend's risk-ranking integration locally, use the non-Docker
`:8001` setup in `api/README.md`'s "Run locally (without Docker)" section
instead.

