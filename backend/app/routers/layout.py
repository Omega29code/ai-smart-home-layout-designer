"""Furniture catalog, AI layout generation, and spatial validation endpoints."""

from __future__ import annotations

from typing import List

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.models.cad import FloorPlanData
from app.models.furniture import FurnitureCatalogItem, FurnitureInstance
from app.models.layout import (
    AiGenerateRequest,
    ClearanceRules,
    LayoutVersion,
    RoomPolygon,
    ValidationReport,
)
from app.services.ai_layout_engine import generate_ai_layouts
from app.services.furniture_catalog import get_catalog
from app.services.layout_validator import validate_layout

router = APIRouter(prefix="/api/layout", tags=["layout"])


class GenerateLayoutResponse(BaseModel):
    """Response wrapper containing generated layout proposals."""

    versions: List[LayoutVersion] = Field(default_factory=list)


class ValidateLayoutRequest(BaseModel):
    """Request payload for deterministic Shapely layout validation."""

    floor_plan: FloorPlanData
    rooms: List[RoomPolygon] = Field(default_factory=list)
    furniture: List[FurnitureInstance] = Field(default_factory=list)
    rules: ClearanceRules = Field(default_factory=ClearanceRules)
    overridden_issue_ids: List[str] = Field(default_factory=list)


@router.get("/catalog", response_model=List[FurnitureCatalogItem])
def list_furniture_catalog() -> List[FurnitureCatalogItem]:
    """Return all 36 standard furniture catalog items."""
    return get_catalog()


@router.post("/generate", response_model=GenerateLayoutResponse)
def generate_layouts_endpoint(req: AiGenerateRequest) -> GenerateLayoutResponse:
    """Generate 3-5 collision-free furniture layout proposals."""
    versions = generate_ai_layouts(req)
    return GenerateLayoutResponse(versions=versions)


@router.post("/validate", response_model=ValidationReport)
def validate_layout_endpoint(req: ValidateLayoutRequest) -> ValidationReport:
    """Run deterministic Shapely clearance and collision validation."""
    return validate_layout(
        floor_plan=req.floor_plan,
        rooms=req.rooms,
        furniture=req.furniture,
        rules=req.rules,
        overridden_issue_ids=req.overridden_issue_ids,
    )
