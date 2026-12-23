"""CAD geometry, layer, and parsed floor plan models."""

from typing import Any, Literal
from pydantic import BaseModel, Field

ArchitecturalElement = Literal[
    "exterior_wall",
    "interior_wall",
    "door",
    "window",
    "column",
    "beam",
    "dimension",
    "annotation",
    "furniture_ref",
    "other",
]


class CadLayer(BaseModel):
    """Metadata and classification for a single DXF layer."""

    name: str
    color: int = 7
    hex_color: str = "#ffffff"
    linetype: str = "CONTINUOUS"
    visible: bool = True
    frozen: bool = False
    element_type: ArchitecturalElement = "other"
    entity_count: int = 0


class CadText(BaseModel):
    """Normalized text / mtext entity."""

    text: str
    x: float
    y: float
    height: float = 100.0
    rotation: float = 0.0
    layer: str = "0"


class CadEntityGroup(BaseModel):
    """Compact geometry representation grouped per layer (all coordinates in mm)."""

    lines: list[list[float]] = Field(
        default_factory=list, description="List of [x1, y1, x2, y2] segments"
    )
    polylines: list[list[list[float]]] = Field(
        default_factory=list, description="List of polylines, each a list of [x, y] points"
    )
    arcs: list[list[float]] = Field(
        default_factory=list, description="List of [cx, cy, r, start_deg, end_deg]"
    )
    circles: list[list[float]] = Field(
        default_factory=list, description="List of [cx, cy, r]"
    )
    texts: list[CadText] = Field(default_factory=list)


class DoorInfo(BaseModel):
    """Detected door opening and swing arc."""

    id: str
    x: float
    y: float
    width_mm: float
    swing_angle_deg: float = 90.0
    start_angle_deg: float = 0.0
    end_angle_deg: float = 90.0
    hinge_x: float = 0.0
    hinge_y: float = 0.0
    layer: str = "DOOR"


class WindowInfo(BaseModel):
    """Detected window opening."""

    id: str
    x: float
    y: float
    width_mm: float
    x1: float = 0.0
    y1: float = 0.0
    x2: float = 0.0
    y2: float = 0.0
    angle_deg: float = 0.0
    layer: str = "WINDOW"


class BoundsMM(BaseModel):
    """Bounding box of the floor plan in millimeters."""

    min_x: float = 0.0
    min_y: float = 0.0
    max_x: float = 0.0
    max_y: float = 0.0
    width: float = 0.0
    height: float = 0.0


class FloorPlanData(BaseModel):
    """Complete parsed CAD floor plan normalized to millimeters."""

    source_dxf_id: str
    filename: str
    units: Literal["mm", "cm", "m"] = "mm"
    unit_to_mm: float = 1.0
    bounds_mm: BoundsMM
    layers: list[CadLayer] = Field(default_factory=list)
    entity_groups_by_layer: dict[str, CadEntityGroup] = Field(default_factory=dict)
    wall_segments: list[list[float]] = Field(
        default_factory=list, description="Wall center/edge segments [x1, y1, x2, y2] in mm"
    )
    doors: list[DoorInfo] = Field(default_factory=list)
    windows: list[WindowInfo] = Field(default_factory=list)
    columns: list[list[float]] = Field(
        default_factory=list, description="Column bounding boxes [min_x, min_y, max_x, max_y] in mm"
    )
    beams: list[list[float]] = Field(
        default_factory=list, description="Beam segments [x1, y1, x2, y2] in mm"
    )
    dimensions: list[dict[str, Any]] = Field(default_factory=list)
    raw_scale_note: str = ""
