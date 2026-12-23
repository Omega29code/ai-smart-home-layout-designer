"""DXF upload, workspace loading, sample loading, and scale calibration endpoints."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import shutil
import uuid

from fastapi import APIRouter, File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from app.config import DXF_STORAGE_DIR, WORKSPACE_ROOT, ensure_data_dirs
from app.models.cad import FloorPlanData
from app.models.layout import RoomPolygon
from app.services.dxf_parser import calibrate_scale, parse_dxf_file
from app.services.room_recognizer import recognize_rooms
from app.services.sample_dxf import SAMPLE_NAMES, get_or_create_sample_dxf

router = APIRouter(prefix="/api/dxf", tags=["dxf"])


class DxfLoadResponse(BaseModel):
    """Combined parsed floor plan and auto-recognized rooms."""

    floor_plan: FloorPlanData
    rooms: list[RoomPolygon] = Field(default_factory=list)


class LoadWorkspaceRequest(BaseModel):
    """Request body for loading a DXF file from the workspace root."""

    filename: str


class CalibrateRequest(BaseModel):
    """Request body for two-point scale calibration."""

    floor_plan: FloorPlanData
    p1: list[float] = Field(..., min_length=2, max_length=2)
    p2: list[float] = Field(..., min_length=2, max_length=2)
    real_distance_mm: float = Field(..., gt=0)


class WorkspaceFileInfo(BaseModel):
    """Metadata for a DXF file in the workspace root."""

    filename: str
    size_bytes: int
    modified_at: str = ""


class WorkspaceFilesResponse(BaseModel):
    """Response wrapper for workspace DXF listing."""

    files: list[WorkspaceFileInfo] = Field(default_factory=list)


@router.post("/upload", response_model=DxfLoadResponse)
async def upload_dxf(file: UploadFile = File(...)) -> DxfLoadResponse:
    """Upload a .dxf file, store a copy, parse geometry, and recognize rooms."""
    if not file.filename or not file.filename.lower().endswith(".dxf"):
        raise HTTPException(status_code=400, detail="Only .dxf files are supported")

    ensure_data_dirs()
    source_dxf_id = str(uuid.uuid4())
    dest_path = DXF_STORAGE_DIR / f"{source_dxf_id}.dxf"

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded DXF file is empty")
    dest_path.write_bytes(content)

    try:
        floor_plan = parse_dxf_file(
            dest_path,
            source_dxf_id=source_dxf_id,
            filename=Path(file.filename).name,
        )
        rooms = recognize_rooms(floor_plan)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Failed to parse DXF: {exc}") from exc

    return DxfLoadResponse(floor_plan=floor_plan, rooms=rooms)


@router.get("/workspace-files", response_model=WorkspaceFilesResponse)
def list_workspace_dxf_files() -> WorkspaceFilesResponse:
    """List .dxf files available in the workspace root directory."""
    if not WORKSPACE_ROOT.exists():
        return WorkspaceFilesResponse(files=[])
    files = sorted(
        (p for p in WORKSPACE_ROOT.iterdir() if p.is_file() and p.suffix.lower() == ".dxf"),
        key=lambda p: p.name.lower(),
    )
    items = [
        WorkspaceFileInfo(
            filename=p.name,
            size_bytes=p.stat().st_size,
            modified_at=datetime.fromtimestamp(p.stat().st_mtime, tz=timezone.utc).isoformat(),
        )
        for p in files
    ]
    return WorkspaceFilesResponse(files=items)


@router.post("/load-workspace", response_model=DxfLoadResponse)
def load_workspace_dxf(req: LoadWorkspaceRequest) -> DxfLoadResponse:
    """Load a DXF file from the workspace root (read-only) and parse it."""
    safe_name = Path(req.filename).name
    src_path = WORKSPACE_ROOT / safe_name
    if not src_path.exists() or not src_path.is_file() or src_path.suffix.lower() != ".dxf":
        raise HTTPException(status_code=404, detail=f"Workspace DXF not found: {safe_name}")

    ensure_data_dirs()
    source_dxf_id = str(uuid.uuid4())
    copy_path = DXF_STORAGE_DIR / f"{source_dxf_id}.dxf"
    shutil.copy2(src_path, copy_path)

    try:
        floor_plan = parse_dxf_file(
            copy_path,
            source_dxf_id=source_dxf_id,
            filename=safe_name,
        )
        rooms = recognize_rooms(floor_plan)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Failed to parse workspace DXF: {exc}") from exc

    return DxfLoadResponse(floor_plan=floor_plan, rooms=rooms)


@router.post("/load-sample/{name}", response_model=DxfLoadResponse)
def load_sample_dxf(name: str) -> DxfLoadResponse:
    """Generate/load a built-in sample residential DXF (`sample_2br` or `sample_3br`)."""
    clean = name.replace(".dxf", "").strip()
    if clean not in SAMPLE_NAMES:
        raise HTTPException(
            status_code=404,
            detail=f"Unknown sample '{name}'. Available: {list(SAMPLE_NAMES)}",
        )

    sample_path = get_or_create_sample_dxf(clean)
    source_dxf_id = str(uuid.uuid4())
    copy_path = DXF_STORAGE_DIR / f"{source_dxf_id}.dxf"
    shutil.copy2(sample_path, copy_path)

    floor_plan = parse_dxf_file(
        copy_path,
        source_dxf_id=source_dxf_id,
        filename=f"{clean}.dxf",
    )
    rooms = recognize_rooms(floor_plan)
    return DxfLoadResponse(floor_plan=floor_plan, rooms=rooms)


@router.post("/calibrate", response_model=DxfLoadResponse)
def calibrate_dxf_scale(req: CalibrateRequest) -> DxfLoadResponse:
    """Rescale floor plan geometry using two reference points and a real-world distance in mm."""
    try:
        updated_plan = calibrate_scale(
            req.floor_plan,
            p1=(req.p1[0], req.p1[1]),
            p2=(req.p2[0], req.p2[1]),
            real_distance_mm=req.real_distance_mm,
        )
        rooms = recognize_rooms(updated_plan)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return DxfLoadResponse(floor_plan=updated_plan, rooms=rooms)
