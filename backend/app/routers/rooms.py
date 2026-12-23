"""Room recognition endpoints."""

from __future__ import annotations

from pydantic import BaseModel, Field
from fastapi import APIRouter

from app.models.cad import FloorPlanData
from app.models.layout import RoomPolygon
from app.services.room_recognizer import recognize_rooms

router = APIRouter(prefix="/api/rooms", tags=["rooms"])


class RecognizeRoomsRequest(BaseModel):
    """Request payload for room polygon recognition."""

    floor_plan: FloorPlanData
    snap_tol_mm: float = Field(default=50.0, ge=0.0, le=500.0)
    min_area_sqm: float = Field(default=1.2, ge=0.1, le=50.0)
    usable_inset_mm: float = Field(default=300.0, ge=0.0, le=2000.0)


class RecognizeRoomsResponse(BaseModel):
    """Recognized room polygons."""

    rooms: list[RoomPolygon] = Field(default_factory=list)


@router.post("/recognize", response_model=RecognizeRoomsResponse)
def recognize_rooms_endpoint(req: RecognizeRoomsRequest) -> RecognizeRoomsResponse:
    """Extract closed room polygons from parsed floor plan wall segments."""
    rooms = recognize_rooms(
        req.floor_plan,
        snap_tol_mm=req.snap_tol_mm,
        min_area_sqm=req.min_area_sqm,
        usable_inset_mm=req.usable_inset_mm,
    )
    return RecognizeRoomsResponse(rooms=rooms)
