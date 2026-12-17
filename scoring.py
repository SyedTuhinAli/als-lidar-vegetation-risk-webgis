"""Pure-Python reference implementation of the risk-scoring formulas documented
in docs/PIPELINE_REFERENCE.md's config table: the Pythagorean danger-tree
model (fall-in reach test + grow-in clearance tiers) and the segment/span
fraction+count aggregation rule with its low_confidence floor.

IMPORTANT -- this module is NOT in the pipeline's execution path. The actual
scoring runs as PostGIS SQL (CTEs + CASE expressions) inside the Stage 3a
(rail) and Stage 3b (power) notebooks, directly against the live spatial
data in PostGIS -- that materialized output is what GeoServer publishes and
what the API reads. Nothing here is imported by the pipeline, the API, or
the frontend.

This module exists purely so the documented threshold values have an
independently testable, pure-Python specification: a regression check, with
no PostGIS/GDAL stack needed, that the formulas behave the way the SQL is
supposed to. If you change a threshold or the scoring logic, change it in
BOTH places -- the notebook SQL (source of truth for actual results) and
here (the tested spec) -- and re-run the tests in tests/test_scoring.py.

Threshold values and their SQL source cells (see docs/PIPELINE_REFERENCE.md
for the full table):
  - FALL_IN_MARGIN_HIGH / FALL_IN_MARGIN_MED: stage3a Cell 1 / stage3b Cell 1
  - RAIL_GROW_IN_HIGH_M / RAIL_GROW_IN_MED_M: stage3a_postgis_rail.ipynb, Cell 1
  - RAIL_CLEARANCE_ZONE_WIDTH_M: stage3a_postgis_rail.ipynb, Cell 1
  - POWER_GROW_IN_BUFFER_MED_M: stage3b_postgis_power.ipynb, Cell 1
  - MIN_TREES_FOR_FRACTION: stage3a Cell 1 / stage3b Cell 1
  - RAIL_SEG_HIGH_FRAC / RAIL_SEG_HIGH_COUNT: stage3a_postgis_rail.ipynb, Cell 9
  - POWER_SEG_HIGH_FRAC / POWER_SEG_HIGH_COUNT: stage3b_postgis_power.ipynb, Cell 8
"""

from __future__ import annotations

import math
from typing import Optional

# -- Shared Pythagorean fall-in margins (same for rail and power: both run the
# same reach formula against each domain's own real measured geometry) --------
FALL_IN_MARGIN_HIGH = 1.0  # horiz_dist_m <= this x reach_m -> HIGH
FALL_IN_MARGIN_MED = 1.3  # horiz_dist_m <= this x reach_m -> MEDIUM

# -- Rail grow-in: two-step test (footprint gate, then severity tier) --------
RAIL_CLEARANCE_ZONE_WIDTH_M = 6.0  # m, from the real track centerline (footprint gate)
RAIL_GROW_IN_HIGH_M = 3.0  # m; vertical_clearance_m < this -> HIGH (footprint candidates only)
RAIL_GROW_IN_MED_M = 8.0  # m; vertical_clearance_m < this -> MEDIUM (footprint candidates only)

# -- Power grow-in: single-step test anchored at zero clearance --------------
POWER_GROW_IN_BUFFER_MED_M = 3.0  # 0 < vertical_clearance_m <= this -> MEDIUM (HIGH is <= 0)

# -- Segment/span fraction+count aggregation ---------------------------------
MIN_TREES_FOR_FRACTION = 5  # below this many trees, the fraction path is disabled
RAIL_SEG_HIGH_FRAC = 0.30
RAIL_SEG_HIGH_COUNT = 15
POWER_SEG_HIGH_FRAC = 0.20
POWER_SEG_HIGH_COUNT = 10


def pythagorean_reach(height_m: float, wire_height_local: float) -> float:
    """How far a tree's tip reaches horizontally when it passes through the
    height of the nearest structure, if it fell -- sqrt(H^2 - h^2). Mirrors
    the SQL: ``CASE WHEN can_reach THEN sqrt(GREATEST(height_m^2 -
    wire_height_local^2, 0)) ELSE 0 END``, where ``can_reach`` is
    ``height_m > wire_height_local``. A tree that doesn't even clear the
    reference point's local height can't reach it by falling -- reach is 0.
    """
    if height_m <= wire_height_local:
        return 0.0
    return math.sqrt(max(height_m**2 - wire_height_local**2, 0.0))


def fall_in_severity(
    horiz_dist_m: float,
    reach_m: float,
    margin_high: float = FALL_IN_MARGIN_HIGH,
    margin_med: float = FALL_IN_MARGIN_MED,
) -> Optional[str]:
    """Fall-in severity from the Pythagorean reach test. None if the tree
    can't reach the structure at all (reach_m == 0, i.e. not can_reach) or if
    its horizontal distance is beyond even the medium margin.
    """
    if reach_m <= 0:
        return None
    if horiz_dist_m <= margin_high * reach_m:
        return "high"
    if horiz_dist_m <= margin_med * reach_m:
        return "medium"
    return None


def rail_grow_in_severity(
    horiz_dist_m: float,
    crown_r_m: float,
    vertical_clearance_m: float,
    clearance_zone_width_m: float = RAIL_CLEARANCE_ZONE_WIDTH_M,
    high_m: float = RAIL_GROW_IN_HIGH_M,
    med_m: float = RAIL_GROW_IN_MED_M,
) -> tuple[bool, Optional[str]]:
    """Rail's two-step grow-in test. Returns (in_clearance_zone, severity).

    Step 1 -- footprint gate: the tree is a grow-in CANDIDATE only if its
    crown touches the clearance-zone footprint: (horiz_dist_m - crown_r_m) <=
    clearance_zone_width_m. Step 2 -- severity, for footprint candidates
    only: tiered by vertical_clearance_m. Outside the footprint, severity is
    None ("not evaluable"), never the string "none" -- a footprint candidate
    that doesn't meet either tier gets "none" instead, a real (and distinct)
    outcome meaning "evaluated, not severe."
    """
    in_clearance_zone = (horiz_dist_m - crown_r_m) <= clearance_zone_width_m
    if not in_clearance_zone:
        return in_clearance_zone, None
    if vertical_clearance_m < high_m:
        return in_clearance_zone, "high"
    if vertical_clearance_m < med_m:
        return in_clearance_zone, "medium"
    return in_clearance_zone, "none"


def power_grow_in_severity(
    vertical_clearance_m: float,
    buffer_med_m: float = POWER_GROW_IN_BUFFER_MED_M,
) -> Optional[str]:
    """Power's single-step grow-in test, anchored at zero clearance (the wire
    is already at/below the tree's own canopy top): HIGH if
    vertical_clearance_m <= 0, MEDIUM if <= buffer_med_m, else None.
    """
    if vertical_clearance_m <= 0:
        return "high"
    if vertical_clearance_m <= buffer_med_m:
        return "medium"
    return None


def combined_severity(grow_in: Optional[str], fall_in: Optional[str]) -> Optional[str]:
    """Combine grow-in and fall-in into one severity: high if either is high,
    medium if either is medium (and neither is high), else None. Mirrors:
    ``CASE WHEN 'high' IN (grow_in_severity, fall_in_severity) THEN 'high'
    WHEN 'medium' IN (...) THEN 'medium' ELSE NULL END``.
    """
    if "high" in (grow_in, fall_in):
        return "high"
    if "medium" in (grow_in, fall_in):
        return "medium"
    return None


def aggregate_category(
    n_total: int,
    n_high: int,
    n_medhigh: int,
    frac_threshold: float,
    count_threshold: int,
    min_trees_for_fraction: int = MIN_TREES_FOR_FRACTION,
) -> str:
    """Segment/span category from per-tree counts: fraction OR absolute-count
    threshold, with a minimum-sample-size floor below which the fraction path
    is disabled (a segment under the floor with at least one flagged tree
    gets "low_confidence" instead of an overstated or misleadingly
    reassuring label). Mirrors rail_segment_risk / powerline_span_risk's
    CASE expression exactly (tunnel status, where applicable, is handled by
    the caller before this function is reached -- it isn't part of the
    aggregation rule itself).
    """
    if n_total == 0:
        return "none"
    if n_high >= count_threshold:
        return "high"
    if n_medhigh >= count_threshold:
        return "medium"
    if n_total < min_trees_for_fraction:
        return "low_confidence" if (n_high > 0 or n_medhigh > 0) else "none"
    if n_high / n_total >= frac_threshold:
        return "high"
    if n_medhigh / n_total >= frac_threshold:
        return "medium"
    return "none"
