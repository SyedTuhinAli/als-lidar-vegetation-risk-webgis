# Pipeline reference

[← back to README](../README.md)

**Language:** **English** | [Deutsch](PIPELINE_REFERENCE.de.md)

Deep-dive reference material for the risk-scoring pipeline: the illustrated methodology, the manual QC/correction workflow, every tunable parameter behind the risk model, and project-specific terminology. See the main [README](../README.md) for the overview, architecture, and results.

### Methodology, illustrated

The pipeline's two core ideas — how the corridor footprint/buffer/segment
geometry is derived (Stage 1/2) and how the risk rules score each tree
(Stage 3) — are easier to follow as diagrams than as prose, starting from
Stage 0's classified output over the study area:

![Pipeline input — study area and Stage 0 classification](images/study-area-classification.png)

**Corridor derivation.** Rail and power define their footprint, search
buffer and segmentation unit differently — the power Schutzstreifen width
is legally tiered by voltage, rail's clearance zone is a flat 6 m, and only
rail's 250 m "segment" is an arbitrary linear-referencing unit (a power
span is the real tower-to-tower distance):

![Corridor derivation — rail and power](images/corridor-derivation.png)

**Per-tree risk.** Every tree is scored against the nearest rail/power
structure with two independent tests: *fall-in* (could the tree reach the
wire if it fell, via `reach = √(H²−h²)`?) and *grow-in* (is the wire already
down near canopy height?). Fall-in uses the same thresholds for both
domains; grow-in does not — power's thresholds are anchored at zero
clearance (wire already at/below canopy), rail's are not:

![Risk-tree model — fall-in and grow-in](images/risk-tree-model.png)

**Segment/span aggregation.** Per-tree severities are rolled up into one
risk score per 250 m rail segment or per power span, by count or by
fraction (whichever threshold is reached first), with a minimum-sample
floor so a handful of flagged trees in a mostly-unchecked segment reads as
`low_confidence` rather than a false `none`:

![Segment / span risk aggregation](images/segment-risk-aggregation.svg)

### Manual QC and correction

The pipeline is not fully automatic end to end — several points in the
workflow need a manual pass in [CloudCompare](https://www.cloudcompare.org/)
before the risk-scoring stage (3a/3b) is allowed to run, and every later
notebook reads the *corrected* file, never the raw automated output:

- **Separating rail infrastructure from vegetation.** The automated
  reclassification (Stage 1a) isn't perfect — points get missed or wrongly
  promoted between the rail class and vegetation. Stage 2a exports
  single-class QC point clouds (rail infrastructure in white, vegetation in
  green) specifically so the two can be checked and manually fixed side by
  side in CloudCompare. The corrected file
  (`rail_infrastructure_white_corrected.laz`) is what Stage 3a actually
  loads — rerunning Stage 2a regenerates the original uncorrected QC file
  but never overwrites your corrections.
- **Power towers and wires.** Stage 1b's automated OSM-distance promotion
  reliably finds *a* powerline, but not reliably the right class per point —
  towers are frequently missing or only OSM-positioned rather than real,
  wires routinely need recovering from the unresolved/vegetation classes,
  and vegetation sometimes gets stuck on the wire class. Stage 1b prints an
  explicit per-tile correction checklist for CloudCompare: fix towers →
  class `15`, wires → class `14` (recovering missed points from classes
  `1`/`5`), then vegetation stuck on wires back to class `5`. Stage 2b then
  reconstructs tower-to-tower spans *per voltage tier* from that corrected
  cloud, and that reconstruction itself needs a second manual pass — each
  tier gets its own QC file (`qc_big_380kV.laz`, `qc_medium_110kV.laz`,
  `qc_small_20kV.laz`), and only the `*_corrected.laz` counterpart of each
  is read downstream; rerunning Stage 2b never touches your corrections,
  and a missing corrected file just means that tier's algorithm-derived
  spans are kept as-is.
- **Tunnel sections.** ALS can't see underground, so tunnel segments have to
  be excluded from most detectors. Stage 1a/2a flag tunnels from the OSM
  `tunnel=yes` tag unioned with a manually-drawn tunnel-zone polygon, since
  OSM's tagging alone isn't always complete — the QC export splits tunnel
  (purple) from surface (white) so gaps in the OSM tagging are visible and
  can be corrected by hand.
- **Tree segmentation.** The watershed/treetop detector is good but not
  perfect — it can fragment one crown into several "trees" or merge two
  touching crowns into one, and no single distance threshold fixes both
  failure modes at once. Stage 2a/2b export a tree-colored QC LAZ (each
  detected tree gets its own hue, golden-angle rotated so neighbours are
  visually distinct) specifically for reviewing and correcting these
  splits/merges in CloudCompare before Stage 3 scores risk per tree — an
  under- or over-segmented tree feeds directly into the wrong grow-in/fall-in
  geometry otherwise.


### Configuration reference

The diagrams above show the shape of the model; these are the actual
numbers behind it, for anyone who wants to check the methodology without
opening every notebook's Config cell. **This table is a read-only summary —
the Config cell named in each row is the single source of truth.** If a
value here ever looks wrong, trust the notebook, not this table.

The "Per-tree risk" rows below (the Pythagorean reach test, both grow-in
tiers, and the segment/span fraction+count rule) also have an
independently-tested, pure-Python specification: `scoring.py` (repo root)
+ `tests/test_scoring.py`. That module is *not* in the pipeline's
execution path -- the real scoring runs as PostGIS SQL inside Stage
3a/3b, same as always -- it exists so these exact threshold values have
automated test coverage without needing a live PostGIS instance in CI.

| Parameter | Value | Controls | Source |
|---|---|---|---|
| `EPSG` / `SRID` | `25832` (ETRS89/UTM32N) | CRS for every tile, OSM extract and PostGIS table | all notebooks, Config cell |
| **Corridor footprint / geometry** | | | |
| Power `VOLTAGE_HALFWIDTH` | 380kV→40m, 220kV→35m, 60kV→25m half-width, `DEFAULT_HALFWIDTH`=20m, `+EXTRA_MARGIN_M`=10m | Legally-tiered Schutzstreifen extraction buffer width (DIN EN 50341 / VDE 0210) | `stage1b_power_corridor_reclass.ipynb`, Cell 1 |
| Rail catenary HAG band | `RAIL_HAG_MIN`=4.5m, `RAIL_HAG_MAX`=7.5m | Height window for detecting contact/messenger wire (EN 50119 / Ril 997 nominal 5.0–5.75m, + margin) | `stage1a_rail_infrastructure.ipynb`, Cell 1 |
| Rail clearance zone | `CLEARANCE_ZONE_WIDTH_M`=6.0m | DB's Rueckschnittzone — flat, zero-tolerance vegetation-free zone from the real track centerline | `stage3a_postgis_rail.ipynb`, Cell 1 |
| Vegetation search buffer | `VEG_SEARCH_BUFFER_M`=30m | How far from the rail centerline trees get segmented at all (wider than the clearance zone — covers fall-in reach, not just grow-in) | `stage2a_rail_derivation.ipynb`, Cell 1 |
| Rail segment length | `SEGMENT_LENGTH_M`=250m | Fixed chainage unit for aggregating rail risk (vs. power's real tower-to-tower span) | `stage3a_postgis_rail.ipynb`, Cell 1 |
| **Per-tree risk (Pythagorean danger-tree model)** | | | |
| Fall-in margin | `FALL_IN_MARGIN_HIGH`=1.0, `FALL_IN_MARGIN_MED`=1.3 | `horiz_dist_m <= margin × reach_m` → severity; shared formula and margins for rail and power | `stage3a` Cell 1 / `stage3b` Cell 1 |
| Grow-in clearance (rail) | `GROW_IN_HIGH_M`=3.0m, `GROW_IN_MED_M`=8.0m | Vertical clearance thresholds, footprint candidates only | `stage3a_postgis_rail.ipynb`, Cell 1 |
| Grow-in clearance (power) | `GROW_IN_BUFFER_MED_M`=3.0m (HIGH is clearance ≤ 0) | Same model, power's clearance is anchored at zero (wire already at/below canopy) — this is the asymmetry the diagram calls out | `stage3b_postgis_power.ipynb`, Cell 1 |
| Minimum sample floor | `MIN_TREES_FOR_FRACTION`=5 | Below this many trees, a segment/span can't be scored by fraction alone — falls back to `low_confidence` | `stage3a` Cell 1 / `stage3b` Cell 1 |
| **Tree detection** | | | |
| Tree size floor | `TREE_MIN_HEIGHT`=10.0m, `TREE_MIN_CROWN_R`=1.5m, `MIN_TREE_POINTS`=20 | Minimum size for something to count as a tree, both corridors | `stage2a` Cell 1 / `stage2b` Cell 1 |


### Glossary

Terms used throughout the notebooks without re-explaining them each time:

| Term | Meaning |
|---|---|
| ALS | Airborne Laser Scanning — the LiDAR survey method used for the raw point clouds (as opposed to mobile/terrestrial scanning). |
| HAG | Height Above Ground — a point's elevation above the locally interpolated ground surface, not above sea level. |
| CHM | Canopy Height Model — a raster giving the height of vegetation at each pixel, derived from HAG. |
| IDW | Inverse-Distance Weighting — an interpolation method that estimates a value at a point from nearby known values, weighted by distance. |
| LAS classification codes | Integer point-class labels inside LAS/LAZ files (e.g. `2` = ground, `5` = high vegetation); some codes here are project-specific "tier" codes assigned during processing, not the generic LAS standard. |
| gv7 | A tile-file naming suffix used by the LDBV point-cloud tiles this project consumes. |
| Schutzstreifen | German legal/regulatory term for the mandatory safety corridor that must stay clear around overhead power lines (DIN VDE 0210 / DIN EN 50341). |
| grow-in / fall-in | The two risk types scored in Stage 3 — see the README's "Methodology, illustrated" section. |
| WMS / WFS | Web Map Service / Web Feature Service — the OGC standards GeoServer uses to serve, respectively, rendered map images and raw vector features over HTTP. |
| workspace / store | GeoServer organizational units: a workspace groups related layers (like a namespace); a store is the data connection (here, the PostGIS database) a workspace publishes from. |
| SQL-view feature type | A GeoServer layer backed by a custom SQL query instead of a plain table — lets a layer show computed/joined data live from PostGIS. |
| SLD | Styled Layer Descriptor — the XML format GeoServer uses to define how a layer is rendered (colors, symbols, thresholds). |
| octree | A tree data structure that splits 3D space into recursively smaller cubes, letting a viewer load only the detail level needed for the current zoom. |
| Potree | A WebGL point-cloud renderer that reads data pre-organized as an octree, used here for the browser-based 3D views. |

