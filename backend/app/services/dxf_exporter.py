"""DXF exporter preserving original CAD entities and adding editable AI furniture layers."""

from __future__ import annotations

import io
import math
from pathlib import Path
from typing import List, Optional, Tuple

import ezdxf
from ezdxf import recover

from app.config import DXF_STORAGE_DIR
from app.models.furniture import FurnitureInstance
from app.models.layout import LayoutVersion
from app.models.project import DxfExportOptions, ProjectData


def _resolve_source_dxf(source_dxf_id: str) -> Optional[Path]:
    """Locate original DXF file by ID or path if present."""
    if not source_dxf_id:
        return None
    candidate = DXF_STORAGE_DIR / f"{source_dxf_id}.dxf"
    if candidate.exists() and candidate.is_file():
        return candidate
    direct = Path(source_dxf_id)
    if direct.exists() and direct.is_file():
        return direct
    return None


def _ensure_layer(doc: ezdxf.document.Drawing, name: str, color: int) -> None:
    if name not in doc.layers:
        doc.layers.add(name, color=color)


def _local_to_world(
    item: FurnitureInstance, lx: float, ly: float, inv_scale: float
) -> Tuple[float, float]:
    """Transform furniture-local mm coordinates (center-origin) to DXF units."""
    rad = math.radians(item.rotation)
    c, s = math.cos(rad), math.sin(rad)
    wx = item.x + lx * c - ly * s
    wy = item.y + lx * s + ly * c
    return (wx * inv_scale, wy * inv_scale)


def _draw_furniture_dxf(
    msp,
    item: FurnitureInstance,
    inv_scale: float,
    furn_layer: str,
    text_layer: str,
) -> None:
    hw = item.width / 2.0
    hd = item.depth / 2.0

    corners = [
        _local_to_world(item, -hw, -hd, inv_scale),
        _local_to_world(item, hw, -hd, inv_scale),
        _local_to_world(item, hw, hd, inv_scale),
        _local_to_world(item, -hw, hd, inv_scale),
    ]
    msp.add_lwpolyline(
        corners, close=True, dxfattribs={"layer": furn_layer}
    )

    cid = item.catalog_id
    # Add recognizable CAD detail geometry per furniture type
    if cid.startswith("sofa"):
        back_y = hd * 0.65
        msp.add_line(
            _local_to_world(item, -hw, back_y, inv_scale),
            _local_to_world(item, hw, back_y, inv_scale),
            dxfattribs={"layer": furn_layer},
        )
    elif cid.startswith("bed"):
        head_y = hd * 0.75
        msp.add_line(
            _local_to_world(item, -hw, head_y, inv_scale),
            _local_to_world(item, hw, head_y, inv_scale),
            dxfattribs={"layer": furn_layer},
        )
        # Pillow outlines
        pw = min(hw * 0.65, 320.0)
        py1, py2 = hd * 0.38, hd * 0.70
        if item.width >= 1400:
            for sign in (-1.0, 1.0):
                cx = sign * hw * 0.45
                p_pts = [
                    _local_to_world(item, cx - pw * 0.5, py1, inv_scale),
                    _local_to_world(item, cx + pw * 0.5, py1, inv_scale),
                    _local_to_world(item, cx + pw * 0.5, py2, inv_scale),
                    _local_to_world(item, cx - pw * 0.5, py2, inv_scale),
                ]
                msp.add_lwpolyline(p_pts, close=True, dxfattribs={"layer": furn_layer})
    elif cid == "toilet":
        cx, cy = _local_to_world(item, 0.0, -hd * 0.15, inv_scale)
        msp.add_circle(
            (cx, cy),
            radius=min(hw, hd) * 0.65 * inv_scale,
            dxfattribs={"layer": furn_layer},
        )
    elif cid == "basin":
        cx, cy = _local_to_world(item, 0.0, 0.0, inv_scale)
        msp.add_circle(
            (cx, cy),
            radius=min(hw, hd) * 0.55 * inv_scale,
            dxfattribs={"layer": furn_layer},
        )
    elif cid == "gas_stove":
        for sign in (-1.0, 1.0):
            cx, cy = _local_to_world(item, sign * hw * 0.42, 0.0, inv_scale)
            msp.add_circle(
                (cx, cy),
                radius=min(hw * 0.25, hd * 0.35) * inv_scale,
                dxfattribs={"layer": furn_layer},
            )
    elif cid == "shower":
        msp.add_line(corners[0], corners[2], dxfattribs={"layer": furn_layer})
        msp.add_line(corners[1], corners[3], dxfattribs={"layer": furn_layer})
    elif cid in {"wardrobe", "bookcase", "display_cabinet", "storage_cabinet", "shoe_cabinet"}:
        msp.add_line(corners[0], corners[2], dxfattribs={"layer": furn_layer})

    # Text label
    tx, ty = _local_to_world(item, 0.0, 0.0, inv_scale)
    text_h = max(60.0, min(140.0, min(item.width, item.depth) * 0.18)) * inv_scale
    txt = msp.add_text(
        item.name,
        dxfattribs={
            "layer": text_layer,
            "height": text_h,
            "rotation": item.rotation,
        },
    )
    txt.set_placement((tx, ty), align=ezdxf.enums.TextEntityAlignment.MIDDLE_CENTER)


def export_layout_to_dxf(
    project: ProjectData,
    version: LayoutVersion,
    options: Optional[DxfExportOptions] = None,
) -> bytes:
    """Export layout back to DXF, preserving original entities & $INSUNITS."""
    options = options or DxfExportOptions()
    src_path = _resolve_source_dxf(project.base_plan.source_dxf_id)
    unit_to_mm = project.base_plan.unit_to_mm or 1.0
    inv_scale = 1.0 / unit_to_mm

    if src_path is not None:
        try:
            doc = ezdxf.readfile(str(src_path))
        except Exception:
            doc, _ = recover.readfile(str(src_path))
    else:
        doc = ezdxf.new("R2010")
        doc.header["$INSUNITS"] = 4  # mm
        inv_scale = 1.0
        msp = doc.modelspace()
        _ensure_layer(doc, "WALL", 7)
        for seg in project.base_plan.wall_segments:
            if len(seg) >= 4:
                msp.add_line(
                    (seg[0], seg[1]),
                    (seg[2], seg[3]),
                    dxfattribs={"layer": "WALL"},
                )

    msp = doc.modelspace()

    furn_layer = (
        "AI_FURNITURE"
        if options.furniture_layer in {"", "FURNITURE_LAYOUT", "AI_FURNITURE"}
        else options.furniture_layer
    )
    _ensure_layer(doc, "AI_FURNITURE", 3)
    if furn_layer != "AI_FURNITURE":
        _ensure_layer(doc, furn_layer, 3)
    _ensure_layer(doc, "AI_FURNITURE_TEXT", 2)
    _ensure_layer(doc, "AI_ROOMS", 5)
    _ensure_layer(doc, "AI_DIMENSIONS", 1)

    for item in version.furniture:
        _draw_furniture_dxf(msp, item, inv_scale, furn_layer, "AI_FURNITURE_TEXT")

    rooms = version.rooms_override or project.rooms
    if options.include_rooms:
        for room in rooms:
            if len(room.polygon) < 3:
                continue
            pts = [(p[0] * inv_scale, p[1] * inv_scale) for p in room.polygon]
            msp.add_lwpolyline(pts, close=True, dxfattribs={"layer": "AI_ROOMS"})
            cx = sum(p[0] for p in pts) / len(pts)
            cy = sum(p[1] for p in pts) / len(pts)
            label = f"{room.name} ({room.area_sqm:.1f}m²)"
            t = msp.add_text(
                label,
                dxfattribs={"layer": "AI_ROOMS", "height": 150.0 * inv_scale},
            )
            t.set_placement((cx, cy), align=ezdxf.enums.TextEntityAlignment.MIDDLE_CENTER)

    if options.include_dimensions:
        for item in version.furniture:
            hw = item.width / 2.0
            hd = item.depth / 2.0
            p1 = _local_to_world(item, -hw, -hd - 120.0, inv_scale)
            p2 = _local_to_world(item, hw, -hd - 120.0, inv_scale)
            msp.add_line(p1, p2, dxfattribs={"layer": "AI_DIMENSIONS"})
            mid = ((p1[0] + p2[0]) / 2.0, (p1[1] + p2[1]) / 2.0)
            dt = msp.add_text(
                f"{int(round(item.width))}x{int(round(item.depth))}",
                dxfattribs={
                    "layer": "AI_DIMENSIONS",
                    "height": 70.0 * inv_scale,
                    "rotation": item.rotation,
                },
            )
            dt.set_placement(mid, align=ezdxf.enums.TextEntityAlignment.MIDDLE_CENTER)

    buf = io.StringIO()
    doc.write(buf)
    return buf.getvalue().encode("utf-8", errors="replace")
