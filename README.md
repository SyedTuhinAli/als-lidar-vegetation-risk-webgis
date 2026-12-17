# Spessartbahn Rail & Power Corridor Risk Monitor

[![CI](https://github.com/SyedTuhinAli/als-lidar-vegetation-risk-webgis/actions/workflows/ci.yml/badge.svg)](https://github.com/SyedTuhinAli/als-lidar-vegetation-risk-webgis/actions/workflows/ci.yml)
[![Python 3.11+](https://img.shields.io/badge/python-3.11%2B-blue)](pyproject.toml) [![License: All Rights Reserved](https://img.shields.io/badge/license-All%20Rights%20Reserved-lightgrey)](LICENSE)
[![PyTorch](https://img.shields.io/badge/PyTorch-deep%20learning-EE4C2C)](environment-wsl.yml)

**Language:** **English** | [Deutsch](README.de.md)
*This README, every notebook, and the live frontend are all bilingual (EN/DE) — see [docs/LAYOUT.md](docs/LAYOUT.md) for details.*

A full-stack ALS (Airborne Laser Scanning) LiDAR WebGIS that monitors vegetation encroachment risk
(grow-in and fall-in, inspired by NERC FAC-003) along a real German rail
corridor — the Aschaffenburg–Lohr Spessartbahn — and its parallel 380/110/20 kV
power lines. Built end to end: deep-learning point-cloud classification
(RandLA-Net via Myria3D), spatial risk scoring in PostGIS, map-service
publishing via GeoServer, 3D point-cloud rendering via Potree, and a
Leaflet-based frontend for reviewing flagged trees and segments.

This project has been presented to two departments at Deutsche Bahn and
drew interested feedback, including a direct reach-out for further access
and data exchange from the team actually responsible for vegetation
control — it was built against a real operational use case, not a toy
dataset.

A demo video is available here: <https://youtu.be/qs4UApKzuQI>.

![Clicking a flagged tree segment opens its classified 3D point cloud](docs/images/click-opens-3d-view.gif)
*Click a segment in the 2D map (or the priority worklist) and its 3D point cloud streams in, trees color-coded by crown segmentation.*

## Where to start, depending on your background

This repo spans a few different skill sets — jump to whichever part maps to yours:

- **Software engineer** — [`api/`](api/README.md): FastAPI, a thin routes → services → schemas layering, settings read from env, and tests that mock the service layer so they run with no live database. CI (`ruff`, `black`, `pytest`) lives in [`.github/workflows/ci.yml`](.github/workflows/ci.yml). No GIS background needed here.
- **GIS engineer** — [`notebooks/`](notebooks) and [Methodology, illustrated](#methodology-illustrated): the actual classification → corridor-derivation → PostGIS risk-rule → GeoServer-publish pipeline, including the grow-in/fall-in distance logic and the DB Richtlinie 882.9201 / DIN EN 50341-derived thresholds.
- **Geoinformatiker / full-stack geospatial** — [Architecture](#architecture): how PostGIS, GeoServer (WMS/WFS), the API, and the Leaflet/Potree frontend connect into one serving stack end to end.

## Screenshots

![Dashboard — rail segment worklist, 2D map and 3D point-cloud view side by side](docs/images/webgis-dashboard-rail-segment42.png)
*Rail Segment 42 selected from the priority worklist (ranked "High" by the server-computed risk category): 2D map on the left, the segment's classified 3D point cloud — individual tree crowns color-coded — loaded on the right.*

![Dashboard — power span worklist, 2D map and 3D point-cloud view side by side](docs/images/webgis-dashboard-power-span19.png)
*110 kV Span 19 selected from the power worklist (here ranked by raw high/total tree count): conductors and tower structure visible in the 3D view threading through the classified tree crowns.*

## Key results

Numbers below are from the fully corrected pipeline — all 16 tiles,
manually-corrected point clouds (see
[Manual QC and correction](docs/PIPELINE_REFERENCE.md#manual-qc-and-correction)) — run end to
end through Stage 3a/3b. Regenerated from the live database as of
December 2026 via `make_result_charts.py` — see that script's entry
under [Layout](#layout) if you want to refresh them yourself.

**A note on validation:** these numbers come from the pipeline's automated
geometric risk rules, not from a field ground-truth survey of this specific
corridor — DB contacts who reviewed an early presentation of this project
flagged field validation as the natural next step before any operational
use. Treat them as a prioritization tool for where to look, not a certified
inspection result. The underlying ALS point clouds were flown in 2025, so these
numbers are a snapshot of vegetation state that year — tree growth since
then means actual encroachment risk today may be higher or lower,
depending on growth rate and any clearance maintenance performed since.

**Rail** — 4,718 corridor trees scored across 102 chainage segments
(250 m each): 1,064 trees at risk (1,062 via fall-in; grow-in's 76
at-risk trees are almost entirely the same population, adding just 2
more — every grow-in tree is high severity, meaning its crown is
already inside the 6 m clearance zone), 2,992 trees near tunnel
sections (tracked but excluded from segment risk). At the segment
level: **22 high, 13 medium, 2 low-confidence, 27 none, 38 excluded
as tunnel**.

**Power** — 3,814 corridor trees scored across 95 tower-to-tower spans
(89 towers, 3 voltage tiers): 1,958 trees at risk — entirely captured
by the grow-in test (wire-to-treetop clearance, evaluated for every
tree); 1,119 of those are also flagged by the Pythagorean fall-in
reach test. At the span level: **50 high, 6 medium, 7 low-confidence,
32 none** — concentrated at 20 kV (43 of the 50 high spans), the tier
with the tightest clearances.

![Segment and span risk-severity distribution, rail segments and power spans by voltage tier](docs/images/key-results-risk-distribution.png)

**Grow-in vs. fall-in, by voltage tier.** The two risk types behave very
differently depending on infrastructure: rail's grow-in trees are almost all
high severity once they're in the footprint at all (crown already inside the
6 m clearance zone), while fall-in severity scales smoothly with tree height
relative to the corridor:

![Rail grow-in (footprint entry) and fall-in (severity) breakdown](docs/images/key-results-growin-fallin-rail.png)

Power's grow-in/fall-in split is dominated by voltage tier — 20 kV's lower,
closer conductors mean a much larger share of nearby trees score medium or
high on both tests than at 110 kV or 380 kV:

![Power grow-in and fall-in breakdown by voltage tier](docs/images/key-results-growin-fallin-power.png)

## Architecture

Stage 0 (`stage0_classify.ipynb`) is the entry point: it runs the
[FRACTAL-LidarHD](https://huggingface.co/IGNF/FRACTAL-LidarHD_7cl_randlanet)
RandLA-Net model (via [Myria3D](https://github.com/IGNF/myria3d)) over the raw
ALS tiles to produce 7-class-labelled `*_gv7.laz` point clouds, which Stage 1
then consumes. It needs a CUDA GPU and runs under WSL2 — the conda env is
captured in `environment-wsl.yml` (`environment.yml` at the repo root covers
only the Windows-side `pointcloud` env used by Stages 1–5). The GPU stack
itself (PyTorch+CUDA build, PyG wheels, Myria3D) can't be pinned in a plain
`environment.yml` and is installed by the notebook's own Cells 3–4 — see that
file's comments for the manual step. So it's reproducible in principle but
not something a reviewer without matching GPU hardware can run — the
pipeline below starts from the already classified tiles.

The remaining pipeline runs in 10 notebook stages, rail and power processed in
parallel:

[![End-to-end pipeline, from ALS point cloud to browser](docs/images/pipeline-flow.svg)](docs/images/pipeline-flow.svg)
*Vector diagram — click to open and zoom in at any size without blurring.*

Stage 1a is the one exception to "PostGIS starts at Stage 3": it also writes
a thinned `rail_infrastructure_point_preview` table straight after
reclassification, purely so the freshly classified rail points can be
previewed in GeoServer before Stage 2a/3a's risk rules ever run. It's a
leftover QC convenience from an older stage layout, kept because it's
useful, isolated to its own preview table, and doesn't touch any table the
risk rules read or write.

Run them in order: `stage0 → stage1a → stage1b → stage2a → stage2b →
stage3a → stage3b → stage4a → stage4b → stage5a → stage5b`. Rail and power
are independent tracks that converge only in the shared frontend.

**Risk model:** every tree is tested for two independent risk types —
*grow-in* (a tree inside the infrastructure's mandatory clearance zone that
could reach the wires through continued vertical growth) and *fall-in* (a
tree outside that zone but tall enough to reach the infrastructure if it
fell, via a Pythagorean reach test). Severity is tiered by vertical clearance
or horizontal reach margin, with tunnel sections and low-sample segments
handled explicitly rather than silently misclassified.

**Stack:** PyTorch + Myria3D/RandLA-Net (point-cloud classification),
PostgreSQL + PostGIS, GeoServer, Python (laspy/PDAL, GeoPandas, SQLAlchemy),
PotreeConverter, Leaflet + Potree on the frontend.

## Pipeline reference

The illustrated step-by-step methodology (how corridor geometry is derived and how each tree is scored), the manual QC/correction workflow (CloudCompare passes before Stage 3a/3b), every tunable parameter behind the model above, and a glossary of project terms are documented in [docs/PIPELINE_REFERENCE.md](docs/PIPELINE_REFERENCE.md#methodology-illustrated) rather than inline here.

## Layout

```
notebooks/            10-stage LiDAR pipeline (rail + power) — conda, not containerized
run_pipeline.py        headless orchestrator for the notebooks above
api/                   FastAPI service over the pipeline's PostGIS risk output
frontend/              Leaflet + Potree WebGIS (index.html) + its proxy server
scoring.py             tested, pure-Python risk-formula spec backing tests/
docker-compose.yml     PostGIS + GeoServer + API — the always-on serving stack
docs/                  setup guide, pipeline/risk-model reference, full layout
```

Full file-by-file breakdown — what each script/folder does, what's gitignored
and why — is in [docs/LAYOUT.md](docs/LAYOUT.md).

## Setup

Full setup instructions — conda environment, credentials, running the pipeline end to end, the Windows GeoServer permissions workaround, and running the Docker serving stack — are in [docs/SETUP.md](docs/SETUP.md).

## Data sources

Raw ALS point clouds are from the Bavarian Agency for Digitisation,
Broadband and Surveying (LDBV) open geodata portal
(<https://geodaten.bayern.de/opengeodata/>), licensed **CC BY 4.0** — free
to reuse with attribution. Road/rail/power vector context comes from
OpenStreetMap. Attribution: *© Bayerische Vermessungsverwaltung –
geodaten.bayern.de, data changed; © OpenStreetMap contributors.*

## Not included

Raw/processed point-cloud data, GeoPackages, and Potree octrees are excluded
via `.gitignore` — they're several gigabytes, re-generatable from the LDBV
tiles via these notebooks, and not practical to version in git. The derived
risk outputs (exact tree-level encroachment scores tied to real rail/power
infrastructure) are not published here either, since they describe a live
utility corridor rather than being generic sample data. Internal business
documents and presentation materials related to this project are also
excluded.

## License

See [`LICENSE`](LICENSE). This code is shared for review and portfolio
purposes — you're welcome to read it, run it, and verify how it works.
Reuse beyond that (in your own project, commercially or otherwise) requires
asking first.
