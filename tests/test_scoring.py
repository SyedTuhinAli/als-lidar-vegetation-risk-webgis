"""Unit tests for scoring.py -- the pure-Python, independently-tested spec of
the Pythagorean danger-tree model and segment/span aggregation rule that the
Stage 3a/3b notebooks implement as PostGIS SQL. See scoring.py's module
docstring: this does not exercise the real pipeline (no PostGIS needed), only
the documented formulas against the documented threshold values from
docs/PIPELINE_REFERENCE.md's config table.
"""

import math
import sys
from pathlib import Path

import pytest

# scoring.py is a root-level module (same convention as test_risk.py's
# sys.path insert for api/) -- add the repo root so plain `import scoring`
# works regardless of the directory pytest is invoked from.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from scoring import (  # noqa: E402
    FALL_IN_MARGIN_HIGH,
    FALL_IN_MARGIN_MED,
    POWER_GROW_IN_BUFFER_MED_M,
    RAIL_CLEARANCE_ZONE_WIDTH_M,
    RAIL_GROW_IN_HIGH_M,
    RAIL_GROW_IN_MED_M,
    aggregate_category,
    combined_severity,
    fall_in_severity,
    power_grow_in_severity,
    pythagorean_reach,
    rail_grow_in_severity,
)

# -- pythagorean_reach --------------------------------------------------------


def test_reach_normal_case():
    # 20m tall tree, structure at 12m local height -> sqrt(20^2 - 12^2) = 16
    assert pythagorean_reach(20.0, 12.0) == pytest.approx(16.0)


def test_reach_zero_when_tree_shorter_than_structure():
    # A tree that doesn't clear the structure's height can't reach it falling
    assert pythagorean_reach(5.0, 10.0) == 0.0


def test_reach_zero_at_exact_equality():
    assert pythagorean_reach(10.0, 10.0) == 0.0


def test_reach_handles_negative_wire_height_local():
    # wire_height_local can be negative (structure below the tree's own base)
    assert pythagorean_reach(10.0, -5.0) == pytest.approx(math.sqrt(100 - 25))


# -- fall_in_severity ---------------------------------------------------------


def test_fall_in_high_within_margin():
    reach = 16.0
    assert fall_in_severity(horiz_dist_m=reach * FALL_IN_MARGIN_HIGH, reach_m=reach) == "high"
    assert fall_in_severity(horiz_dist_m=15.9, reach_m=reach) == "high"


def test_fall_in_medium_within_wider_margin():
    reach = 16.0
    # FALL_IN_MARGIN_HIGH < dist/reach <= FALL_IN_MARGIN_MED
    midpoint = reach * (FALL_IN_MARGIN_HIGH + FALL_IN_MARGIN_MED) / 2
    assert fall_in_severity(horiz_dist_m=midpoint, reach_m=reach) == "medium"


def test_fall_in_none_beyond_medium_margin():
    reach = 16.0
    assert fall_in_severity(horiz_dist_m=16.0 * FALL_IN_MARGIN_MED + 0.01, reach_m=reach) is None


def test_fall_in_none_when_reach_is_zero():
    # Tree can't reach the structure at all -- not a fall-in candidate
    assert fall_in_severity(horiz_dist_m=0.5, reach_m=0.0) is None


# -- rail_grow_in_severity -----------------------------------------------------


def test_rail_grow_in_outside_footprint_is_not_evaluable():
    # crown does not touch the clearance-zone footprint -> None, not "none"
    in_zone, severity = rail_grow_in_severity(
        horiz_dist_m=20.0, crown_r_m=1.0, vertical_clearance_m=1.0
    )
    assert in_zone is False
    assert severity is None


def test_rail_grow_in_footprint_candidate_high():
    in_zone, severity = rail_grow_in_severity(
        horiz_dist_m=5.0, crown_r_m=1.0, vertical_clearance_m=RAIL_GROW_IN_HIGH_M - 0.1
    )
    assert in_zone is True
    assert severity == "high"


def test_rail_grow_in_footprint_candidate_medium():
    in_zone, severity = rail_grow_in_severity(
        horiz_dist_m=5.0, crown_r_m=1.0, vertical_clearance_m=RAIL_GROW_IN_MED_M - 0.1
    )
    assert in_zone is True
    assert severity == "medium"


def test_rail_grow_in_footprint_candidate_none_severity():
    # inside the footprint, but not vertically close enough for either tier
    in_zone, severity = rail_grow_in_severity(
        horiz_dist_m=5.0, crown_r_m=1.0, vertical_clearance_m=RAIL_GROW_IN_MED_M + 0.5
    )
    assert in_zone is True
    assert severity == "none"


def test_rail_grow_in_footprint_boundary_is_inclusive():
    # (horiz_dist_m - crown_r_m) == clearance_zone_width_m -> still in zone (<=)
    in_zone, _ = rail_grow_in_severity(
        horiz_dist_m=1.0 + RAIL_CLEARANCE_ZONE_WIDTH_M,
        crown_r_m=1.0,
        vertical_clearance_m=100.0,
    )
    assert in_zone is True


# -- power_grow_in_severity -----------------------------------------------------


def test_power_grow_in_high_at_and_below_zero():
    assert power_grow_in_severity(0.0) == "high"
    assert power_grow_in_severity(-1.0) == "high"


def test_power_grow_in_medium_within_buffer():
    assert power_grow_in_severity(POWER_GROW_IN_BUFFER_MED_M) == "medium"
    assert power_grow_in_severity(1.5) == "medium"


def test_power_grow_in_none_beyond_buffer():
    assert power_grow_in_severity(POWER_GROW_IN_BUFFER_MED_M + 0.01) is None


# -- combined_severity ----------------------------------------------------------


def test_combined_severity_high_wins():
    assert combined_severity("high", "medium") == "high"
    assert combined_severity("medium", "high") == "high"


def test_combined_severity_medium_when_no_high():
    assert combined_severity("medium", None) == "medium"
    assert combined_severity(None, "medium") == "medium"


def test_combined_severity_none_when_both_none():
    assert combined_severity(None, None) is None


def test_combined_severity_none_outcome_string_is_not_high_or_medium():
    # rail's grow_in can be the literal string "none" (evaluated, not severe)
    # -- make sure that never gets mistaken for a severity level
    assert combined_severity("none", None) is None


# -- aggregate_category ---------------------------------------------------------

RAIL_FRAC, RAIL_COUNT = 0.30, 15
POWER_FRAC, POWER_COUNT = 0.20, 10


def test_aggregate_no_trees_is_none():
    assert aggregate_category(0, 0, 0, RAIL_FRAC, RAIL_COUNT) == "none"


def test_aggregate_count_threshold_fires_before_fraction():
    # 15/1000 is far below the 30% fraction bar, but hits the absolute count floor
    assert aggregate_category(1000, 15, 15, RAIL_FRAC, RAIL_COUNT) == "high"


def test_aggregate_low_confidence_below_sample_floor():
    # 1 tree, that tree high -- below MIN_TREES_FOR_FRACTION, below count floor too
    assert aggregate_category(1, 1, 1, RAIL_FRAC, RAIL_COUNT) == "low_confidence"


def test_aggregate_none_below_sample_floor_with_no_flagged_trees():
    assert aggregate_category(2, 0, 0, RAIL_FRAC, RAIL_COUNT) == "none"


def test_aggregate_fraction_boundary_is_inclusive():
    # exactly at the 30% bar with enough trees to use the fraction path
    assert aggregate_category(10, 3, 3, RAIL_FRAC, RAIL_COUNT) == "high"


def test_aggregate_fraction_below_boundary_is_none():
    assert aggregate_category(10, 2, 2, RAIL_FRAC, RAIL_COUNT) == "none"


def test_aggregate_medium_fraction_path():
    assert aggregate_category(10, 0, 3, RAIL_FRAC, RAIL_COUNT) == "medium"


def test_aggregate_power_thresholds_differ_from_rail():
    # 2/10 = 20% clears power's bar but not rail's
    assert aggregate_category(10, 2, 2, POWER_FRAC, POWER_COUNT) == "high"
    assert aggregate_category(10, 2, 2, RAIL_FRAC, RAIL_COUNT) == "none"
