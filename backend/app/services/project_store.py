"""SQLite project persistence and JSON import/export."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from typing import Any, Dict, List, Optional
import uuid

from pydantic import BaseModel

from app.db import get_db, init_db
from app.models.project import ProjectData


class ProjectSummary(BaseModel):
    """Lightweight project metadata for listing."""

    id: str
    name: str
    filename: str
    version_count: int
    room_count: int
    created_at: str
    updated_at: str


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def list_projects() -> List[ProjectSummary]:
    """List all saved projects ordered by most recently updated."""
    init_db()
    with get_db() as conn:
        rows = conn.execute(
            "SELECT id, name, data_json, created_at, updated_at FROM projects ORDER BY updated_at DESC"
        ).fetchall()

    summaries: List[ProjectSummary] = []
    for row in rows:
        try:
            payload = json.loads(row["data_json"])
            filename = payload.get("base_plan", {}).get("filename", "")
            version_count = len(payload.get("versions", []))
            room_count = len(payload.get("rooms", []))
        except Exception:
            filename = ""
            version_count = 0
            room_count = 0
        summaries.append(
            ProjectSummary(
                id=row["id"],
                name=row["name"],
                filename=filename,
                version_count=version_count,
                room_count=room_count,
                created_at=row["created_at"],
                updated_at=row["updated_at"],
            )
        )
    return summaries


def get_project(project_id: str) -> Optional[ProjectData]:
    """Fetch a single project by ID, or None if not found."""
    init_db()
    with get_db() as conn:
        row = conn.execute(
            "SELECT data_json FROM projects WHERE id = ?", (project_id,)
        ).fetchone()
    if row is None:
        return None
    return ProjectData.model_validate_json(row["data_json"])


def save_project(project: ProjectData) -> ProjectData:
    """Create or update a project in SQLite."""
    init_db()
    now = _now_iso()
    if not project.id:
        project.id = str(uuid.uuid4())
    if not project.created_at:
        existing = get_project(project.id)
        project.created_at = existing.created_at if existing and existing.created_at else now
    project.updated_at = now

    data_json = project.model_dump_json()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO projects (id, name, data_json, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                data_json = excluded.data_json,
                updated_at = excluded.updated_at
            """,
            (project.id, project.name, data_json, project.created_at, project.updated_at),
        )
    return project


def delete_project(project_id: str) -> bool:
    """Delete a project by ID. Returns True if a row was deleted."""
    init_db()
    with get_db() as conn:
        cur = conn.execute("DELETE FROM projects WHERE id = ?", (project_id,))
    return cur.rowcount > 0


def import_project_json(payload: Dict[str, Any]) -> ProjectData:
    """Validate and save an imported project JSON payload."""
    project = ProjectData.model_validate(payload)
    if not project.id:
        project.id = str(uuid.uuid4())
    return save_project(project)
