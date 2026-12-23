"""Room polygon, clearance rules, validation, and AI layout models."""

from typing import Literal, Optional
from pydantic import BaseModel, Field

from app.models.cad import FloorPlanData
from app.models.furniture import FurnitureInstance

DesignThemeId = str


class RoomPolygon(BaseModel):
    """Recognized or manually edited room boundary."""

    id: str
    name: str
    room_type: str
    polygon: list[list[float]] = Field(
        default_factory=list, description="Ordered [x, y] vertices in mm"
    )
    area_sqm: float = 0.0
    perimeter_m: float = 0.0
    wall_lengths: list[float] = Field(
        default_factory=list, description="Length of each polygon edge in mm"
    )
    usable_polygon: list[list[float]] = Field(
        default_factory=list, description="Inset usable area [x, y] vertices in mm"
    )
    door_ids: list[str] = Field(default_factory=list)
    window_ids: list[str] = Field(default_factory=list)
    manual_override: bool = False


class ClearanceRules(BaseModel):
    """Configurable spatial clearance thresholds in millimeters."""

    main_circulation_mm: float = 900.0
    secondary_circulation_mm: float = 600.0
    door_clearance_mm: float = 900.0
    window_clearance_mm: float = 300.0
    furniture_wall_gap_mm: float = 0.0
    furniture_gap_mm: float = 50.0
    front_access_mm: float = 600.0


class ValidationIssue(BaseModel):
    """Single spatial or geometric validation finding."""

    id: str
    severity: Literal["error", "warning"]
    rule_code: str
    message: str
    furniture_ids: list[str] = Field(default_factory=list)
    room_id: Optional[str] = None
    x: Optional[float] = None
    y: Optional[float] = None
    overridden: bool = False


class ValidationReport(BaseModel):
    """Validation summary for a layout version."""

    issues: list[ValidationIssue] = Field(default_factory=list)
    room_utilization: dict[str, float] = Field(default_factory=dict)
    disclaimer: str = "幾何與空間使用驗證（非建築法規合規認證）"


class LayoutVersion(BaseModel):
    """Saved furniture layout variant."""

    id: str
    name: str
    strategy: str = "balanced"
    theme_id: DesignThemeId = "nordic_minimal"
    furniture: list[FurnitureInstance] = Field(default_factory=list)
    rooms_override: Optional[list[RoomPolygon]] = None
    overridden_issue_ids: list[str] = Field(default_factory=list)
    created_at: str = ""
    updated_at: str = ""
    notes: str = ""


class AiGenerateRequest(BaseModel):
    """Request payload for multi-scheme AI layout generation."""

    floor_plan: FloorPlanData
    rooms: list[RoomPolygon]
    strategies: list[str] = Field(
        default_factory=lambda: ["balanced", "max_storage", "open_circulation"]
    )
    theme_id: DesignThemeId = "nordic_minimal"
    preferred_style: str = ""
    llm_provider: Optional[str] = None
    llm_api_key: Optional[str] = None
