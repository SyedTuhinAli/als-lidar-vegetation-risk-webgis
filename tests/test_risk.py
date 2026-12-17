"""API tests against a mocked service layer -- no live PostGIS needed, so
these run anywhere (including CI) in under a second.
"""

import sys
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "api"))

from fastapi.testclient import TestClient  # noqa: E402

from main import app  # noqa: E402

client = TestClient(app)

FAKE_SEGMENT = {
    "segment_id": "seg_1",
    "is_tunnel": False,
    "n_total": 12,
    "n_high": 2,
    "n_medhigh": 3,
    "n_in_clearance_zone": 1,
    "category": "medium",
    "geometry": {"type": "LineString", "coordinates": [[9.1, 50.0], [9.11, 50.01]]},
}

FAKE_SPAN = {
    "tier": "big_380kV",
    "span_id_local": 3,
    "n_total": 20,
    "n_high": 5,
    "n_medhigh": 8,
    "category": "high",
    "vertical_category": "medium",
    "geometry": {"type": "LineString", "coordinates": [[9.2, 50.0], [9.21, 50.01]]},
}


def test_root():
    r = client.get("/")
    assert r.status_code == 200
    assert r.json()["service"] == "spessartbahn-webgis-api"


@patch("services.risk_service.get_rail_segment_risk")
def test_list_rail_segments_default(mock_get):
    mock_get.return_value = ([FAKE_SEGMENT], 1)
    r = client.get("/risk/rail/segments")
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 1
    assert body["items"][0]["segment_id"] == "seg_1"


@patch("services.risk_service.get_rail_segment_risk")
def test_list_rail_segments_with_bbox(mock_get):
    mock_get.return_value = ([], 0)
    r = client.get("/risk/rail/segments", params={"bbox": "9.1,50.0,9.3,50.1"})
    assert r.status_code == 200
    called_kwargs = mock_get.call_args.kwargs
    assert called_kwargs["bbox"] == (9.1, 50.0, 9.3, 50.1)


def test_bad_bbox_rejected():
    r = client.get("/risk/rail/segments", params={"bbox": "not,a,bbox"})
    assert r.status_code == 400


def test_bad_bbox_wrong_count():
    r = client.get("/risk/rail/segments", params={"bbox": "9.1,50.0"})
    assert r.status_code == 400


@patch("services.risk_service.get_rail_segment_risk")
def test_invalid_category_rejected(mock_get):
    mock_get.side_effect = ValueError("category must be one of [...]")
    r = client.get("/risk/rail/segments", params={"category": "not_a_real_category"})
    assert r.status_code == 400


@patch("services.risk_service.get_power_span_risk")
def test_list_power_spans_default(mock_get):
    mock_get.return_value = ([FAKE_SPAN], 1)
    r = client.get("/risk/power/spans")
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 1
    assert body["items"][0]["tier"] == "big_380kV"
    assert body["items"][0]["span_id_local"] == 3


@patch("services.risk_service.get_power_span_risk")
def test_list_power_spans_with_tier(mock_get):
    mock_get.return_value = ([FAKE_SPAN], 1)
    r = client.get("/risk/power/spans", params={"tier": "big_380kV"})
    assert r.status_code == 200
    called_kwargs = mock_get.call_args.kwargs
    assert called_kwargs["tier"] == "big_380kV"


@patch("services.risk_service.get_power_span_risk")
def test_list_power_spans_with_bbox(mock_get):
    mock_get.return_value = ([], 0)
    r = client.get("/risk/power/spans", params={"bbox": "9.1,50.0,9.3,50.1"})
    assert r.status_code == 200
    called_kwargs = mock_get.call_args.kwargs
    assert called_kwargs["bbox"] == (9.1, 50.0, 9.3, 50.1)


def test_bad_bbox_rejected_power():
    r = client.get("/risk/power/spans", params={"bbox": "not,a,bbox"})
    assert r.status_code == 400


@patch("services.risk_service.get_power_span_risk")
def test_invalid_tier_rejected(mock_get):
    mock_get.side_effect = ValueError("tier must be one of [...]")
    r = client.get("/risk/power/spans", params={"tier": "not_a_real_tier"})
    assert r.status_code == 400
