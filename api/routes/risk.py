"""Risk routes. Stay thin on purpose: validate the request, call one service
function, return the schema -- no SQL, no business logic here.
"""

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from db import get_db
from schemas.risk import PowerSpanRiskPage, RailSegmentRiskPage
from services import risk_service

router = APIRouter()


def _parse_bbox(bbox: Optional[str]) -> Optional[tuple]:
    if bbox is None:
        return None
    parts = bbox.split(",")
    if len(parts) != 4:
        raise HTTPException(400, "bbox must be 'minx,miny,maxx,maxy'")
    try:
        return tuple(float(p) for p in parts)
    except ValueError:
        raise HTTPException(400, "bbox values must be numbers")


@router.get("/rail/segments", response_model=RailSegmentRiskPage)
def list_rail_segment_risk(
    bbox: Optional[str] = Query(
        None,
        description="minx,miny,maxx,maxy in WGS84 (EPSG:4326), e.g. '9.1,50.0,9.3,50.1'.",
    ),
    category: Optional[str] = Query(None, description="Filter to one risk category."),
    limit: int = Query(500, ge=1, le=2000),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    parsed_bbox = _parse_bbox(bbox)

    try:
        items, total = risk_service.get_rail_segment_risk(
            db, bbox=parsed_bbox, category=category, limit=limit, offset=offset
        )
    except ValueError as e:
        raise HTTPException(400, str(e))

    return RailSegmentRiskPage(items=items, total=total, limit=limit, offset=offset)


@router.get("/power/spans", response_model=PowerSpanRiskPage)
def list_power_span_risk(
    bbox: Optional[str] = Query(
        None,
        description="minx,miny,maxx,maxy in WGS84 (EPSG:4326), e.g. '9.1,50.0,9.3,50.1'.",
    ),
    category: Optional[str] = Query(None, description="Filter to one risk category."),
    tier: Optional[str] = Query(
        None, description="Filter to one voltage tier: big_380kV, medium_110kV, small_20kV."
    ),
    limit: int = Query(500, ge=1, le=2000),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    parsed_bbox = _parse_bbox(bbox)

    try:
        items, total = risk_service.get_power_span_risk(
            db, bbox=parsed_bbox, category=category, tier=tier, limit=limit, offset=offset
        )
    except ValueError as e:
        raise HTTPException(400, str(e))

    return PowerSpanRiskPage(items=items, total=total, limit=limit, offset=offset)
