"""Generate realistic sample residential DXF floor plans (2BR and 3BR)."""

from __future__ import annotations

import math
from pathlib import Path

import ezdxf

from app.config import DXF_STORAGE_DIR, ensure_data_dirs

SAMPLE_NAMES = ("sample_2br", "sample_3br")


def _setup_doc() -> ezdxf.document.Drawing:
    doc = ezdxf.new("R2010")
    doc.header["$INSUNITS"] = 4  # mm
    layers = [
        ("WALL_EXT", 7),
        ("WALL_INT", 3),
        ("DOOR", 1),
        ("WINDOW", 4),
        ("COL", 6),
        ("DIM", 2),
        ("TEXT", 7),
    ]
    for name, color in layers:
        if name not in doc.layers:
            doc.layers.add(name, color=color)
    return doc


def _add_wall_rect(msp, x1: float, y1: float, x2: float, y2: float, layer: str) -> None:
    msp.add_lwpolyline(
        [(x1, y1), (x2, y1), (x2, y2), (x1, y2)],
        close=True,
        dxfattribs={"layer": layer},
    )


def _add_door(
    msp,
    hinge_x: float,
    hinge_y: float,
    width: float,
    start_deg: float,
    end_deg: float,
) -> None:
    """Add door leaf line and swing arc on DOOR layer."""
    rad = math.radians(end_deg)
    lx = hinge_x + width * math.cos(rad)
    ly = hinge_y + width * math.sin(rad)
    msp.add_line((hinge_x, hinge_y), (lx, ly), dxfattribs={"layer": "DOOR"})
    msp.add_arc(
        center=(hinge_x, hinge_y),
        radius=width,
        start_angle=start_deg,
        end_angle=end_deg,
        dxfattribs={"layer": "DOOR"},
    )


def _add_window(msp, x1: float, y1: float, x2: float, y2: float, thickness: float = 120.0) -> None:
    """Add double-line window symbol on WINDOW layer."""
    dx = x2 - x1
    dy = y2 - y1
    length = math.hypot(dx, dy)
    if length <= 0:
        return
    nx = -dy / length * (thickness / 2.0)
    ny = dx / length * (thickness / 2.0)
    msp.add_line((x1 + nx, y1 + ny), (x2 + nx, y2 + ny), dxfattribs={"layer": "WINDOW"})
    msp.add_line((x1 - nx, y1 - ny), (x2 - nx, y2 - ny), dxfattribs={"layer": "WINDOW"})
    msp.add_line((x1, y1), (x2, y2), dxfattribs={"layer": "WINDOW"})


def _add_column(msp, cx: float, cy: float, w: float = 400.0, h: float = 400.0) -> None:
    hw, hh = w / 2.0, h / 2.0
    msp.add_lwpolyline(
        [(cx - hw, cy - hh), (cx + hw, cy - hh), (cx + hw, cy + hh), (cx - hw, cy + hh)],
        close=True,
        dxfattribs={"layer": "COL"},
    )


def _add_label(msp, text: str, x: float, y: float, height: float = 220.0) -> None:
    msp.add_text(
        text,
        height=height,
        dxfattribs={"layer": "TEXT", "insert": (x, y)},
    )


def _build_sample_2br(path: Path) -> Path:
    """Build 2房1廳 (9000 x 7500 mm) residential floor plan."""
    doc = _setup_doc()
    msp = doc.modelspace()

    # Exterior boundary (9000 x 7500 mm)
    _add_wall_rect(msp, 0, 0, 9000, 7500, "WALL_EXT")

    # Interior partitions forming 5 distinct rooms:
    # Left half (x=0..4800): Living/Dining (y=0..5000), Kitchen (x=0..2600, y=5000..7500), Bath (x=2600..4800, y=5000..7500)
    # Right half (x=4800..9000): Master Bedroom (y=3600..7500), Bedroom 2 (y=0..3600)
    msp.add_line((4800, 0), (4800, 7500), dxfattribs={"layer": "WALL_INT"})
    msp.add_line((0, 5000), (4800, 5000), dxfattribs={"layer": "WALL_INT"})
    msp.add_line((2600, 5000), (2600, 7500), dxfattribs={"layer": "WALL_INT"})
    msp.add_line((4800, 3600), (9000, 3600), dxfattribs={"layer": "WALL_INT"})

    # Doors
    _add_door(msp, 1000, 0, 900, 0, 90)          # Main entry
    _add_door(msp, 1200, 5000, 800, 0, 90)       # Kitchen
    _add_door(msp, 3400, 5000, 750, 0, 90)       # Bathroom
    _add_door(msp, 4800, 4200, 850, 0, 90)       # Master bedroom
    _add_door(msp, 4800, 2400, 850, 270, 360)    # Bedroom 2

    # Windows
    _add_window(msp, 2200, 0, 4200, 0)           # Living south window
    _add_window(msp, 600, 7500, 1800, 7500)      # Kitchen north window
    _add_window(msp, 6000, 7500, 8000, 7500)     # Master north window
    _add_window(msp, 6000, 0, 8000, 0)           # Bedroom 2 south window

    # Columns at structural corners
    for cx, cy in [(0, 0), (4800, 0), (9000, 0), (0, 7500), (4800, 7500), (9000, 7500)]:
        _add_column(msp, cx, cy, 400, 400)

    # Room labels
    _add_label(msp, "客廳", 2000, 2500)
    _add_label(msp, "廚房", 1000, 6200)
    _add_label(msp, "衛浴", 3400, 6200)
    _add_label(msp, "主臥室", 6500, 5500)
    _add_label(msp, "次臥室", 6500, 1800)

    # Dimensions
    dim = msp.add_linear_dim(base=(0, -600), p1=(0, 0), p2=(9000, 0), dxfattribs={"layer": "DIM"})
    dim.render()
    dim2 = msp.add_linear_dim(base=(-600, 0), p1=(0, 0), p2=(0, 7500), angle=90, dxfattribs={"layer": "DIM"})
    dim2.render()

    doc.saveas(str(path))
    return path


def _build_sample_3br(path: Path) -> Path:
    """Build 3房2廳 (11500 x 8500 mm) residential floor plan."""
    doc = _setup_doc()
    msp = doc.modelspace()

    # Exterior boundary (11500 x 8500 mm)
    _add_wall_rect(msp, 0, 0, 11500, 8500, "WALL_EXT")

    # Left wing (x=0..4200): Bedroom 2 (y=0..4200), Master Bedroom (y=4200..8500)
    # Center (x=4200..8000): Living (y=0..4800), Dining (y=4800..8500)
    # Right wing (x=8000..11500): Bedroom 3 (y=0..3800), Bath (y=3800..5800), Kitchen (y=5800..8500)
    msp.add_line((4200, 0), (4200, 8500), dxfattribs={"layer": "WALL_INT"})
    msp.add_line((8000, 0), (8000, 8500), dxfattribs={"layer": "WALL_INT"})
    msp.add_line((0, 4200), (4200, 4200), dxfattribs={"layer": "WALL_INT"})
    msp.add_line((4200, 4800), (8000, 4800), dxfattribs={"layer": "WALL_INT"})
    msp.add_line((8000, 3800), (11500, 3800), dxfattribs={"layer": "WALL_INT"})
    msp.add_line((8000, 5800), (11500, 5800), dxfattribs={"layer": "WALL_INT"})

    # Doors
    _add_door(msp, 5500, 0, 950, 0, 90)          # Main entry
    _add_door(msp, 4200, 5200, 850, 90, 180)     # Master bedroom
    _add_door(msp, 4200, 2800, 850, 90, 180)     # Bedroom 2
    _add_door(msp, 8000, 2400, 850, 270, 360)    # Bedroom 3
    _add_door(msp, 8000, 4500, 750, 270, 360)    # Bath
    _add_door(msp, 8000, 6500, 800, 270, 360)    # Kitchen

    # Windows
    _add_window(msp, 1200, 0, 3000, 0)
    _add_window(msp, 1200, 8500, 3000, 8500)
    _add_window(msp, 5000, 8500, 7200, 8500)
    _add_window(msp, 9000, 0, 10600, 0)
    _add_window(msp, 9000, 8500, 10500, 8500)

    # Columns
    for cx, cy in [
        (0, 0), (4200, 0), (8000, 0), (11500, 0),
        (0, 8500), (4200, 8500), (8000, 8500), (11500, 8500),
    ]:
        _add_column(msp, cx, cy, 400, 400)

    # Labels
    _add_label(msp, "客廳", 5700, 2300)
    _add_label(msp, "餐廳", 5700, 6600)
    _add_label(msp, "主臥室", 1600, 6200)
    _add_label(msp, "次臥室", 1600, 2000)
    _add_label(msp, "書房", 9300, 1800)
    _add_label(msp, "衛浴", 9300, 4700)
    _add_label(msp, "廚房", 9300, 7100)

    dim = msp.add_linear_dim(base=(0, -600), p1=(0, 0), p2=(11500, 0), dxfattribs={"layer": "DIM"})
    dim.render()
    dim2 = msp.add_linear_dim(base=(-600, 0), p1=(0, 0), p2=(0, 8500), angle=90, dxfattribs={"layer": "DIM"})
    dim2.render()

    doc.saveas(str(path))
    return path


def get_or_create_sample_dxf(name: str) -> Path:
    """Return path to generated sample DXF file (`sample_2br` or `sample_3br`)."""
    ensure_data_dirs()
    clean = name.replace(".dxf", "").strip()
    if clean not in SAMPLE_NAMES:
        raise ValueError(f"Unknown sample '{name}'. Available: {SAMPLE_NAMES}")
    out_path = DXF_STORAGE_DIR / f"{clean}.dxf"
    if clean == "sample_2br":
        return _build_sample_2br(out_path)
    return _build_sample_3br(out_path)
