"""Project persistence and export option models."""

from typing import Any, Literal, Optional
from pydantic import BaseModel, Field

from app.models.cad import FloorPlanData
from app.models.layout import ClearanceRules, LayoutVersion, RoomPolygon


class ProjectData(BaseModel):
    """Top-level persisted project document."""

    id: str
    name: str
    base_plan: FloorPlanData
    rooms: list[RoomPolygon] = Field(default_factory=list)
    versions: list[LayoutVersion] = Field(default_factory=list)
    active_version_id: Optional[str] = None
    clearance_rules: ClearanceRules = Field(default_factory=ClearanceRules)
    theme_settings: dict[str, Any] = Field(default_factory=dict)
    created_at: str = ""
    updated_at: str = ""


class PdfExportOptions(BaseModel):
    """Options for generating scaled architectural PDF output."""

    paper_size: Literal["A4", "A3", "custom"] = "A3"
    custom_width_mm: Optional[float] = None
    custom_height_mm: Optional[float] = None
    orientation: Literal["portrait", "landscape"] = "landscape"
    scale: Literal["1:50", "1:100", "1:150", "auto"] = "auto"
    color_mode: Literal["color", "bw"] = "color"
    title: str = "Floor Plan Layout"
    show_dimensions: bool = True
    show_room_labels: bool = True
    show_legend: bool = True


class DxfExportOptions(BaseModel):
    """Options for exporting furniture layout back to DXF."""

    include_rooms: bool = True
    include_dimensions: bool = True
    furniture_layer: str = "FURNITURE_LAYOUT"
