"""Business logic for risk data. This is the ONLY module in the API layer
allowed to query PostGIS directly -- routes call these functions and never
touch SQL themselves (see api/README.md for the full layering rule).
"""

import json
from typing import Optional

from sqlalchemy import text
from sqlalchemy.orm import Session

from config import settings

# Rail categories: high, medium, low_confidence, none, tunnel (rail_segment_risk
# -- tunnel segments get their own category, never scored against trees).
# Power categories: high, medium, low_confidence, none (powerline_span_risk has no
# tunnel equivalent). Union of both -- harmless if a filter value is valid for one
# endpoint but not the other (it just matches zero rows there instead of erroring).
VALID_CATEGORIES = {"high", "medium", "low_confidence", "none", "tunnel"}

# Stage 3a writes centerline geometry in ETRS89/UTM32N (EPSG:25832); the
# frontend and any bbox filter use WGS84 (EPSG:4326), the universal web-map
# CRS -- both transforms happen inside the query, never in Python.
#
# NOTE: settings.schema_name is f-string-interpolated directly into the SQL
# below (and in the power-span query, and in the two COUNT queries further
# down) -- that's safe because it only ever comes from server-side env
# config (config.py), never from a request. Every value that *is*
# request-controlled (category, tier, bbox) stays a bound :param.
_BASE_QUERY = f"""
    SELECT
        rsr.segment_id,
        rsr.is_tunnel,
        rsr.n_total,
        rsr.n_high,
        rsr.n_medhigh,
        rsr.n_in_clearance_zone,
        rsr.category,
        ST_AsGeoJSON(ST_Transform(rs.centerline, 4326)) AS geometry_json
    FROM {settings.schema_name}.rail_segment_risk rsr
    JOIN {settings.schema_name}.rail_segment rs ON rs.segment_id = rsr.segment_id
    WHERE 1 = 1
"""


def get_rail_segment_risk(
    db: Session,
    bbox: Optional[tuple[float, float, float, float]] = None,
    category: Optional[str] = None,
    limit: int = 500,
    offset: int = 0,
) -> tuple[list[dict], int]:
    """Return (rows, total_count) for rail_segment_risk, filtered and paginated.

    bbox: (minx, miny, maxx, maxy) in WGS84 (EPSG:4326). Without it, a
    reviewer's first request would pull every segment in the corridor
    unfiltered -- exactly the "forgot to filter a spatial API" mistake this
    guards against.
    """
    where = ""
    params: dict = {"limit": min(limit, 2000), "offset": offset}

    if bbox is not None:
        where += (
            " AND ST_Intersects(rs.centerline, "
            "ST_Transform(ST_MakeEnvelope(:minx, :miny, :maxx, :maxy, 4326), 25832))"
        )
        params.update(minx=bbox[0], miny=bbox[1], maxx=bbox[2], maxy=bbox[3])

    if category is not None:
        if category not in VALID_CATEGORIES:
            raise ValueError(f"category must be one of {sorted(VALID_CATEGORIES)}")
        where += " AND rsr.category = :category"
        params["category"] = category

    count_sql = text(
        f"SELECT COUNT(*) FROM {settings.schema_name}.rail_segment_risk rsr "
        f"JOIN {settings.schema_name}.rail_segment rs ON rs.segment_id = rsr.segment_id "
        f"WHERE 1 = 1 {where}"
    )
    total = db.execute(count_sql, params).scalar_one()

    page_sql = text(_BASE_QUERY + where + " ORDER BY rsr.segment_id LIMIT :limit OFFSET :offset")
    rows = db.execute(page_sql, params).mappings().all()

    items = []
    for row in rows:
        item = dict(row)
        item["geometry"] = json.loads(item.pop("geometry_json"))
        items.append(item)

    return items, total


VALID_TIERS = {"big_380kV", "medium_110kV", "small_20kV"}

# powerline_span.geometry is a 3D LineStringZ (real wire sag height) -- forced
# to 2D before transform, same reasoning as rail: Leaflet only wants lon/lat,
# and ST_Transform on a Z-carrying geometry leaves Z numerically unchanged
# (not reprojected), which GeoJSON consumers shouldn't need to special-case.
_POWER_BASE_QUERY = f"""
    SELECT
        psr.tier,
        psr.span_id_local,
        psr.n_total,
        psr.n_high,
        psr.n_medhigh,
        psr.category,
        psr.vertical_category,
        ST_AsGeoJSON(ST_Transform(ST_Force2D(sp.geometry), 4326)) AS geometry_json
    FROM {settings.schema_name}.powerline_span_risk psr
    JOIN {settings.schema_name}.powerline_span sp
      ON sp.tier = psr.tier AND sp.span_id_local = psr.span_id_local
    WHERE 1 = 1
"""


def get_power_span_risk(
    db: Session,
    bbox: Optional[tuple[float, float, float, float]] = None,
    category: Optional[str] = None,
    tier: Optional[str] = None,
    limit: int = 500,
    offset: int = 0,
) -> tuple[list[dict], int]:
    """Return (rows, total_count) for powerline_span_risk, filtered and paginated.

    Mirrors get_rail_segment_risk above, with the same bbox-required-for-an-
    unfiltered-pull reasoning. Power spans have no single surrogate id (Stage 2b
    restarts span_id_local at 0 per tier), so (tier, span_id_local) is the key
    throughout -- same convention as stage5b_power_octrees.ipynb's span_uid.
    """
    where = ""
    params: dict = {"limit": min(limit, 2000), "offset": offset}

    if bbox is not None:
        where += (
            " AND ST_Intersects(ST_Force2D(sp.geometry), "
            "ST_Transform(ST_MakeEnvelope(:minx, :miny, :maxx, :maxy, 4326), 25832))"
        )
        params.update(minx=bbox[0], miny=bbox[1], maxx=bbox[2], maxy=bbox[3])

    if category is not None:
        if category not in VALID_CATEGORIES:
            raise ValueError(f"category must be one of {sorted(VALID_CATEGORIES)}")
        where += " AND psr.category = :category"
        params["category"] = category

    if tier is not None:
        if tier not in VALID_TIERS:
            raise ValueError(f"tier must be one of {sorted(VALID_TIERS)}")
        where += " AND psr.tier = :tier"
        params["tier"] = tier

    count_sql = text(
        f"SELECT COUNT(*) FROM {settings.schema_name}.powerline_span_risk psr "
        f"JOIN {settings.schema_name}.powerline_span sp "
        f"  ON sp.tier = psr.tier AND sp.span_id_local = psr.span_id_local "
        f"WHERE 1 = 1 {where}"
    )
    total = db.execute(count_sql, params).scalar_one()

    page_sql = text(
        _POWER_BASE_QUERY
        + where
        + " ORDER BY psr.tier, psr.span_id_local LIMIT :limit OFFSET :offset"
    )
    rows = db.execute(page_sql, params).mappings().all()

    items = []
    for row in rows:
        item = dict(row)
        item["geometry"] = json.loads(item.pop("geometry_json"))
        items.append(item)

    return items, total
