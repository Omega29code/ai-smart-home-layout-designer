"""FastAPI application entrypoint for 2D Floor Plan AI Layout System."""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.db import init_db
from app.routers import dxf, export, layout, projects, rooms
from app.services.layout_validator import DISCLAIMER

app = FastAPI(
    title="2D Floor Plan AI Layout System",
    version="1.0.0",
    description="CAD DXF parser, Shapely spatial validator, AI layout engine, and DXF/PDF exporter.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def on_startup() -> None:
    init_db()


@app.get("/api/health")
def health_check() -> dict[str, str]:
    """Health check endpoint."""
    return {"status": "ok", "disclaimer": DISCLAIMER}


app.include_router(dxf.router)
app.include_router(rooms.router)
app.include_router(layout.router)
app.include_router(export.router)
app.include_router(projects.router)
