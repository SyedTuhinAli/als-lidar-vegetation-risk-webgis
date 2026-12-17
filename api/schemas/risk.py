"""Response contracts for the risk endpoints. These define exactly what the
frontend receives -- independent of how PostGIS stores it. If a table or
column name changes later, only risk_service.py needs updating; this file
(and the frontend) don't.
"""

from typing import Any, Optional

from pydantic import BaseModel, Field


class RailSegmentRisk(BaseModel):
    segment_id: str  # e.g. "seg_0", "seg_1" -- not numeric, matches rail_segment.segment_id
    is_tunnel: bool
    n_total: int
    n_high: int
    n_medhigh: int
    n_in_clearance_zone: int
    category: str
    geometry: dict[str, Any] = Field(
        description="GeoJSON LineString geometry of the segment centerline, in WGS84 (EPSG:4326)."
    )


class RailSegmentRiskPage(BaseModel):
    items: list[RailSegmentRisk]
    total: int = Field(description="Total matching rows, before pagination.")
    limit: int
    offset: int


class PowerSpanRisk(BaseModel):
    tier: str
    span_id_local: int
    n_total: int
    n_high: int
    n_medhigh: int
    category: str
    vertical_category: str
    geometry: dict[str, Any] = Field(
        description="GeoJSON LineString geometry of the span, in WGS84 (EPSG:4326)."
    )


class PowerSpanRiskPage(BaseModel):
    items: list[PowerSpanRisk]
    total: int = Field(description="Total matching rows, before pagination.")
    limit: int
    offset: int


class PipelineStatus(BaseModel):
    stage: str
    status: str
    detail: Optional[str] = None
