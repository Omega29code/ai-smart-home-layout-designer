"""Furniture catalog and placed instance models."""

from typing import Literal, Optional
from pydantic import BaseModel

FillPattern = Literal["solid", "wood", "marble", "tile", "fabric"]


class FurnitureCatalogItem(BaseModel):
    """Template item in the furniture catalog (dimensions in mm)."""

    id: str
    name: str
    name_en: str = ""
    category: str
    width: float
    depth: float
    height: float = 750.0
    default_color: str = "#8B7355"
    default_fill_color: str = "#D2B48C"
    default_fill_pattern: FillPattern = "wood"
    default_material: str = "oak"
    front_clearance_mm: float = 600.0
    requires_wall: bool = False
    description: str = ""


class FurnitureInstance(BaseModel):
    """Placed furniture item on the 2D floor plan (coordinates and sizes in mm)."""

    id: str
    catalog_id: str
    name: str
    category: str
    x: float
    y: float
    width: float
    depth: float
    rotation: float = 0.0
    color: str = "#8B7355"
    fill_color: str = "#D2B48C"
    fill_pattern: FillPattern = "wood"
    material: str = "oak"
    opacity: float = 0.9
    stroke_width: float = 1.5
    layer: str = "FURNITURE"
    lock_aspect: bool = False
    room_id: Optional[str] = None
