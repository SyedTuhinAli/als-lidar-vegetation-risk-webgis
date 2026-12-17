# api/

**Language:** **English** | [Deutsch](README.de.md)

FastAPI backend serving risk data from PostGIS. Two endpoints —
`/risk/rail/segments` and `/risk/power/spans` — return the same
server-computed, confidence-floored risk categories Stage 4a/4b already
publish to GeoServer, as paginated GeoJSON. The frontend's rail/power
worklist panels call these opportunistically (see `fetchRiskAPI` in
`frontend/js/worklist.js`) to rank segments/spans by the real PostGIS category instead
of a client-side tree-count approximation, and fall back to the old
client-side counts if the API isn't reachable — so the map still works
with GeoServer alone if you skip running this service. Layering rule,
enforced by convention (not by any tool):

- **`routes/`** — thin. Validate the request, call one `services/` function,
  return the response. No SQL, no business logic.
- **`services/`** — the only modules allowed to query PostGIS. Shape results
  into the dicts/models `schemas/` defines.
- **`schemas/`** — the response contracts (Pydantic models). Defines what the
  frontend receives, independent of table/column names.
- **`config.py`** — the only place credentials and connection settings are
  read from the environment.
- **`db.py`** — the only place the SQLAlchemy engine is created.

**No auth, and `CORS_ORIGINS` defaults to `*`** — a deliberate choice for
this portfolio/demo deployment: both endpoints are read-only and the data
isn't sensitive. Don't treat this as a template for a production API
without adding authentication first.

## Run locally (without Docker), alongside `start_webgis.bat`

`start_webgis.bat` already serves the frontend on `:8000` (via
`range_server.py`), so run the API on a **different** port — `:8001` — to
avoid a port clash. The frontend's `CFG.riskApiBase` expects exactly this
port for local (non-Docker) use.

Only `PG_*` and `CORS_ORIGINS` matter here — `config.py`'s `Settings` has no
`GS_*` fields at all (those exist only for docker-compose's `geoserver`
container; see `env.example`'s comments), so there's no need to set them for
this API. Easiest is a `.env` file inside `api/`:

```
cd api
pip install -r requirements.txt
cp ../env.example .env
# edit .env: PG_HOST=localhost, PG_PASS=<your real local Postgres password>
# (SCHEMA_NAME defaults to "spessart" -- only add it if your pipeline uses
# a different PostGIS schema name)
uvicorn main:app --reload --port 8001
```

The API's own CORS middleware (`CORS_ORIGINS`, default `*`) allows the
frontend on `:8000` to fetch it on `:8001` directly — no proxy needed.
Interactive API docs: <http://localhost:8001/docs>.

## Run via Docker Compose

From the repo root: `docker compose up --build`. Reads `.env` (copy
`env.example` to `.env` and fill in real values first). This publishes the
API on `:8000` — the always-on serving-stack scenario described in the
main README, separate from the `start_webgis.bat` + `:8001` local-dev setup
above (the two aren't meant to run at the same time; the compose stack has
no frontend container of its own yet).
