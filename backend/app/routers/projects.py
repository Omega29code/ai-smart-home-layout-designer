"""Project persistence CRUD and JSON import endpoints."""

from __future__ import annotations

from typing import Any, Dict, List

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.models.project import ProjectData
from app.services.project_store import (
    ProjectSummary,
    delete_project,
    get_project,
    import_project_json,
    list_projects,
    save_project,
)

router = APIRouter(prefix="/api/projects", tags=["projects"])


class DeleteProjectResponse(BaseModel):
    """Response for deleting a saved project."""

    deleted: bool
    id: str


@router.get("", response_model=List[ProjectSummary])
def list_projects_endpoint() -> List[ProjectSummary]:
    """List all saved projects."""
    return list_projects()


@router.post("", response_model=ProjectData)
def save_project_endpoint(project: ProjectData) -> ProjectData:
    """Create or update a project."""
    return save_project(project)


@router.post("/import", response_model=ProjectData)
def import_project_endpoint(payload: Dict[str, Any]) -> ProjectData:
    """Import and persist a project JSON document."""
    try:
        return import_project_json(payload)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid project JSON: {exc}") from exc


@router.get("/{project_id}", response_model=ProjectData)
def get_project_endpoint(project_id: str) -> ProjectData:
    """Load a project by ID."""
    project = get_project(project_id)
    if project is None:
        raise HTTPException(status_code=404, detail=f"Project '{project_id}' not found")
    return project


@router.delete("/{project_id}", response_model=DeleteProjectResponse)
def delete_project_endpoint(project_id: str) -> DeleteProjectResponse:
    """Delete a project by ID."""
    deleted = delete_project(project_id)
    return DeleteProjectResponse(deleted=deleted, id=project_id)
