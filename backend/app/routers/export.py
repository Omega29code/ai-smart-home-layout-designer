"""DXF and scaled vector PDF export endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Response
from pydantic import BaseModel, Field

from app.models.layout import LayoutVersion
from app.models.project import DxfExportOptions, PdfExportOptions, ProjectData
from app.services.dxf_exporter import export_layout_to_dxf
from app.services.pdf_exporter import export_layout_to_pdf

router = APIRouter(prefix="/api/export", tags=["export"])


class ExportDxfRequest(BaseModel):
    """Request body for DXF export."""

    project: ProjectData
    version_id: str = ""
    options: DxfExportOptions = Field(default_factory=DxfExportOptions)


class ExportPdfRequest(BaseModel):
    """Request body for scaled PDF export."""

    project: ProjectData
    version_id: str = ""
    options: PdfExportOptions = Field(default_factory=PdfExportOptions)


def _pick_version(project: ProjectData, version_id: str) -> LayoutVersion:
    for v in project.versions:
        if v.id == version_id:
            return v
    if project.versions:
        return project.versions[0]
    return LayoutVersion(id="empty", name="Default")


@router.post("/dxf")
def export_dxf_endpoint(req: ExportDxfRequest) -> Response:
    """Export layout back to editable DXF preserving original CAD entities."""
    version = _pick_version(req.project, req.version_id)
    dxf_bytes = export_layout_to_dxf(req.project, version, req.options)
    return Response(
        content=dxf_bytes,
        media_type="application/dxf",
        headers={"Content-Disposition": 'attachment; filename="layout_export.dxf"'},
    )


@router.post("/pdf")
def export_pdf_endpoint(req: ExportPdfRequest) -> Response:
    """Export layout to scaled architectural vector PDF."""
    version = _pick_version(req.project, req.version_id)
    pdf_bytes = export_layout_to_pdf(req.project, version, req.options)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="layout_export.pdf"'},
    )
