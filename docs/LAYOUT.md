# Repository Layout

## Layout

- `notebooks/` — the 10-stage pipeline described above. Produces the data;
  stays on conda, not containerized (one-time heavy processing on large
  local LiDAR tiles, not something every reviewer should re-run). Each
  notebook also has a `*.de.ipynb` counterpart with the same code and a
  German translation of every comment and markdown cell, for German-speaking
  reviewers — the code itself is identical, only the commentary differs.
- `run_pipeline.py` — runs Stage 1a through 5b end to end headlessly via
  `jupyter nbconvert` (one command instead of opening each notebook by hand),
  logging each stage to `notebooks/run_logs/`. `--only`/`--from-stage` to run
  a subset or resume partway through; see [docs/SETUP.md](docs/SETUP.md).
- `api/` — a FastAPI service layer over the pipeline's PostGIS output
  (`routes/` → `services/` → `schemas/`, see `api/README.md` for the
  layering rule, and `tests/` for its test coverage). Interactive docs at
  `/docs` once running. Serves `/risk/rail/segments` and `/risk/power/spans`
  — the same confidence-floored risk categories Stage 4a/4b publish to
  GeoServer. The frontend's sidebar worklists call it opportunistically
  (`fetchRiskAPI` in `frontend/js/worklist.js`) to rank segments/spans by that
  server-computed category instead of a client-side tree count, falling
  back to the client-side count if the API isn't running — the map itself
  still renders entirely from GeoServer's WFS/WMS either way (via
  `range_server.py`'s proxy); see `api/README.md` for how to run the API
  alongside `start_webgis.bat`.
- `frontend/` — the Leaflet + Potree WebGIS (`index.html`), its range/CORS
  proxy server (`range_server.py`), and a Windows launcher
  (`start_webgis.bat`). `index.html` has a built-in EN/DE toggle (top right
  of the header) for German-speaking reviewers — one page, not a separate
  file, since all its content is generated client-side from live GeoServer
  data; switching reloads the page in the chosen language.
- `frontend/js/` — `index.html`'s client-side logic, split by concern
  (`page-setup.js`, `map-core.js`, `worklist.js`, `panels.js`,
  `potree-viewer.js`) and loaded as plain `<script src>` tags in that
  order, no build step or bundler — same global scope as one file would
  have had, just easier to find your way around.
- `scoring.py` + `tests/test_scoring.py` — pure-Python, independently
  tested specification of the Pythagorean fall-in/grow-in formulas and
  the segment/span fraction+count aggregation rule, matched against
  [docs/PIPELINE_REFERENCE.md](docs/PIPELINE_REFERENCE.md#configuration-reference)'s
  threshold values. The actual pipeline still scores via PostGIS SQL in
  Stage 3a/3b -- this exists so those thresholds have CI-runnable test
  coverage without a live database.
- `tests/` — pytest tests for the API and the scoring spec above, run
  against a mocked service layer (no live database needed).
- `docker-compose.yml` — wires PostGIS + GeoServer + the API together; the
  always-on serving stack, separate from the pipeline above.
- `env.example` — documents the environment variables the serving stack
  needs; copy to `.env` (gitignored) and fill in real values.
- `Makefile` — `make up` / `down` / `logs` / `reset-db` / `test` / `lint`.
- `.github/workflows/ci.yml` — lints (`ruff`, `black`), runs the API tests,
  and validates `docker-compose.yml` on every push.
- `environment.yml`, `setup_credentials.py`, `check_geo_stack.py` —
  environment setup helpers for the pipeline (Stages 1–5, Windows). Not
  needed for the Docker serving stack — see `docker-compose.yml` instead.
- `make_result_charts.py` — regenerates the three "Key results" charts above
  directly from `rail_segment_risk`/`powerline_span_risk`/`v_rail_tree_risk`/
  `v_powerline_tree_risk` (Stage 3a/3b's PostGIS output), so they stay in sync
  with the real database instead of being hand-edited exports. Run it in the
  `pointcloud` conda env any time Stage 3a/3b's corrected data changes.
- `environment-wsl.yml` — separate conda env (`mls`) for Stage 0 only, which
  needs WSL2 and a CUDA GPU; see [Architecture](#architecture) above.
- `006_tools/` — not committed (third-party binary, see [docs/SETUP.md](docs/SETUP.md) step 5):
  expected location for `PotreeConverter.exe`, used by Stage 5a/5b to build
  the per-segment/per-span octrees.
- `frontend/potree/` — not committed (third-party viewer + generated octrees,
  see [docs/SETUP.md](docs/SETUP.md) step 6): expected location for the Potree 1.8.2 viewer
  build/libs, plus the per-segment/per-span octrees Stage 5a/5b write.
- `pyproject.toml` — project metadata and lint/format tool config (`ruff`,
  `black`), shared by the pipeline and `api/`. Conda + `environment.yml`
  remains the supported way to set up the pipeline environment; this isn't
  an installable package.
- `docs/SETUP.md`, `docs/PIPELINE_REFERENCE.md` — full setup instructions and the deep-dive pipeline/risk-model reference, split out of this README to keep it skimmable.
