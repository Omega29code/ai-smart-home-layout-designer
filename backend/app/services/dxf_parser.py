"""DXF parsing, layer classification, geometry normalization, and scale calibration."""

from __future__ import annotations

import math
from pathlib import Path
import re
from typing import Any, Literal, Optional
import uuid

import ezdxf
from ezdxf import recover
from ezdxf.colors import aci2rgb

from app.models.cad import (
    ArchitecturalElement,
    BoundsMM,
    CadEntityGroup,
    CadLayer,
    CadText,
    DoorInfo,
    FloorPlanData,
    WindowInfo,
)

MAX_INSERT_DEPTH = 6
MAX_HATCH_LINES_PER_LAYER = 1500
MIN_WALL_SEG_MM = 10.0


def _aci_to_hex(aci: int) -> str:
    """Convert AutoCAD Color Index (ACI) to #rrggbb hex string."""
    try:
        idx = abs(int(aci))
        if idx == 0 or idx == 256:
            return "#cccccc"
        r, g, b = aci2rgb(idx)
        return f"#{r:02x}{g:02x}{b:02x}"
    except Exception:
        return "#ffffff"


def classify_layer(layer_name: str) -> ArchitecturalElement:
    """Classify a CAD layer name (English & Chinese) into an architectural element."""
    upper = layer_name.upper()

    if ("EXT" in upper and "WALL" in upper) or "外牆" in layer_name or "外墙" in layer_name:
        return "exterior_wall"
    if "WALL" in upper or "牆" in layer_name or "墙" in layer_name or "隔間" in layer_name:
        return "interior_wall"
    if "WIN" in upper or "窗" in layer_name or "GLAZ" in upper or "CURT" in upper:
        return "window"
    if "DOOR" in upper or "門" in layer_name or "门" in layer_name:
        return "door"
    if "COL" in upper or "柱" in layer_name:
        return "column"
    if "BEAM" in upper or "梁" in layer_name:
        return "beam"
    if "DIM" in upper or "標註" in layer_name or "标注" in layer_name or "尺度" in layer_name or "尺寸" in layer_name:
        return "dimension"
    if (
        "FURN" in upper
        or "家具" in layer_name
        or "傢俱" in layer_name
        or "FIXT" in upper
        or "EQUIP" in upper
        or "TOIL" in upper
        or "廚" in layer_name
        or "衛" in layer_name
    ):
        return "furniture_ref"
    if (
        "TEXT" in upper
        or "ANNO" in upper
        or "NOTE" in upper
        or "TXT" in upper
        or "字" in layer_name
        or "註" in layer_name
    ):
        return "annotation"
    if "OPEN" in upper:
        return "door"
    return "other"


def _r(val: float) -> float:
    return round(float(val), 2)


_MTEXT_CODE_RE = re.compile(r"\\[pPfFhHwWcCaAtTqQ][^;]*;")
_MTEXT_SWITCH_RE = re.compile(r"\\[LlOoKk~]")
_WHITESPACE_RE = re.compile(r"\s+")


def _clean_mtext(raw: str) -> str:
    """Strip AutoCAD MTEXT/TEXT/DIMENSION formatting codes and return plain text."""
    if not raw:
        return ""
    text = raw
    try:
        from ezdxf.tools.text import plain_mtext

        text = plain_mtext(text)
    except Exception:
        pass
    text = text.replace("\\P", " ").replace("\\~", " ")
    text = _MTEXT_CODE_RE.sub("", text)
    text = _MTEXT_SWITCH_RE.sub("", text)
    text = text.replace("{", "").replace("}", "")
    text = (
        text.replace("%%c", "Ø")
        .replace("%%C", "Ø")
        .replace("%%d", "°")
        .replace("%%D", "°")
        .replace("%%p", "±")
        .replace("%%P", "±")
        .replace("%%u", "")
        .replace("%%U", "")
    )
    text = _WHITESPACE_RE.sub(" ", text).strip()
    return text


def _detect_units(doc: ezdxf.document.Drawing, raw_bounds: tuple[float, float, float, float]) -> tuple[Literal["mm", "cm", "m"], float, str]:
    """Determine drawing units from $INSUNITS or infer from raw bounding box."""
    insunits = int(doc.header.get("$INSUNITS", 0) or 0)
    if insunits == 4:
        return "mm", 1.0, "$INSUNITS=4 (mm)"
    if insunits == 5:
        return "cm", 10.0, "$INSUNITS=5 (cm)"
    if insunits == 6:
        return "m", 1000.0, "$INSUNITS=6 (m)"

    min_x, min_y, max_x, max_y = raw_bounds
    span = max(max_x - min_x, max_y - min_y)
    if span <= 0:
        return "mm", 1.0, "Empty bounds; defaulted to mm"
    if span < 200.0:
        return "m", 1000.0, f"Inferred meters from span={span:.2f} ($INSUNITS={insunits})"
    if span < 5000.0:
        return "cm", 10.0, f"Inferred centimeters from span={span:.2f} ($INSUNITS={insunits})"
    return "mm", 1.0, f"Inferred millimeters from span={span:.2f} ($INSUNITS={insunits})"


def _get_ocs_info(entity: Any) -> tuple[Any, bool]:
    """Return (ocs, needs_transform) for an entity, fast-pathing standard (0,0,1) extrusion."""
    ext = getattr(entity.dxf, "extrusion", None)
    if ext is None or (abs(ext[0]) < 1e-6 and abs(ext[1]) < 1e-6 and abs(ext[2] - 1.0) < 1e-6):
        return None, False
    try:
        return entity.ocs(), True
    except Exception:
        return None, False


def _to_wcs_xy(ocs: Any, x: float, y: float, z: float = 0.0) -> tuple[float, float]:
    if ocs is None:
        return float(x), float(y)
    pt = ocs.to_wcs((x, y, z))
    return float(pt.x), float(pt.y)


def _ocs_arc_to_wcs(
    ocs: Any,
    cx: float,
    cy: float,
    r: float,
    start_deg: float,
    end_deg: float,
) -> list[float]:
    if ocs is None:
        return [float(cx), float(cy), float(r), float(start_deg), float(end_deg)]
    wc = ocs.to_wcs((cx, cy, 0.0))
    s_rad = math.radians(start_deg)
    e_rad = math.radians(end_deg)
    wp1 = ocs.to_wcs((cx + r * math.cos(s_rad), cy + r * math.sin(s_rad), 0.0))
    wp2 = ocs.to_wcs((cx + r * math.cos(e_rad), cy + r * math.sin(e_rad), 0.0))
    a1 = math.degrees(math.atan2(wp1.y - wc.y, wp1.x - wc.x)) % 360.0
    a2 = math.degrees(math.atan2(wp2.y - wc.y, wp2.x - wc.x)) % 360.0
    if ocs.uz.z < 0:
        a1, a2 = a2, a1
    return [float(wc.x), float(wc.y), float(r), float(a1), float(a2)]


def _collect_entity(
    entity: Any,
    layer_groups: dict[str, dict[str, Any]],
    hatch_counts: dict[str, int],
    dimensions_out: list[dict[str, Any]],
    parent_layer: Optional[str] = None,
    depth: int = 0,
) -> None:
    """Recursively normalize DXF entities into per-layer geometry buckets."""
    dxftype = entity.dxftype()

    if dxftype == "INSERT":
        if depth >= MAX_INSERT_DEPTH:
            return
        insert_layer = getattr(entity.dxf, "layer", None) or parent_layer or "0"
        try:
            for sub in entity.virtual_entities():
                _collect_entity(
                    sub,
                    layer_groups,
                    hatch_counts,
                    dimensions_out,
                    parent_layer=insert_layer,
                    depth=depth + 1,
                )
        except Exception:
            return
        return

    layer_name = getattr(entity.dxf, "layer", None) or "0"
    if layer_name == "0" and parent_layer:
        layer_name = parent_layer

    bucket = layer_groups.setdefault(
        layer_name,
        {"lines": [], "polylines": [], "arcs": [], "circles": [], "texts": []},
    )

    try:
        ocs, has_ocs = _get_ocs_info(entity)
        ocs_ref = ocs if has_ocs else None

        if dxftype == "LINE":
            s = entity.dxf.start
            e = entity.dxf.end
            bucket["lines"].append([float(s.x), float(s.y), float(e.x), float(e.y)])

        elif dxftype == "LWPOLYLINE":
            elev = float(getattr(entity.dxf, "elevation", 0.0) or 0.0)
            pts = [list(_to_wcs_xy(ocs_ref, p[0], p[1], elev)) for p in entity.get_points("xy")]
            if len(pts) >= 2:
                if entity.closed and (pts[0][0] != pts[-1][0] or pts[0][1] != pts[-1][1]):
                    pts.append([pts[0][0], pts[0][1]])
                bucket["polylines"].append(pts)

        elif dxftype == "POLYLINE":
            is_3d = bool(getattr(entity, "is_3d_polyline", False))
            pts = [
                [float(v.x), float(v.y)] if is_3d else list(_to_wcs_xy(ocs_ref, v.x, v.y, getattr(v, "z", 0.0)))
                for v in entity.points()
            ]
            if len(pts) >= 2:
                if entity.is_closed and (pts[0][0] != pts[-1][0] or pts[0][1] != pts[-1][1]):
                    pts.append([pts[0][0], pts[0][1]])
                bucket["polylines"].append(pts)

        elif dxftype == "ARC":
            c = entity.dxf.center
            bucket["arcs"].append(
                _ocs_arc_to_wcs(
                    ocs_ref,
                    float(c.x),
                    float(c.y),
                    float(entity.dxf.radius),
                    float(entity.dxf.start_angle),
                    float(entity.dxf.end_angle),
                )
            )

        elif dxftype == "CIRCLE":
            c = entity.dxf.center
            wx, wy = _to_wcs_xy(ocs_ref, c.x, c.y, getattr(c, "z", 0.0))
            bucket["circles"].append([wx, wy, float(entity.dxf.radius)])

        elif dxftype == "TEXT":
            txt = _clean_mtext(entity.dxf.text or "")
            if txt:
                ins = entity.dxf.insert
                wx, wy = _to_wcs_xy(ocs_ref, ins.x, ins.y, getattr(ins, "z", 0.0))
                bucket["texts"].append(
                    {
                        "text": txt,
                        "x": wx,
                        "y": wy,
                        "height": float(getattr(entity.dxf, "height", 100.0) or 100.0),
                        "rotation": float(getattr(entity.dxf, "rotation", 0.0) or 0.0),
                        "layer": layer_name,
                    }
                )

        elif dxftype == "MTEXT":
            txt = _clean_mtext(entity.text)
            if txt:
                ins = entity.dxf.insert
                bucket["texts"].append(
                    {
                        "text": txt,
                        "x": float(ins.x),
                        "y": float(ins.y),
                        "height": float(getattr(entity.dxf, "char_height", 100.0) or 100.0),
                        "rotation": float(getattr(entity.dxf, "rotation", 0.0) or 0.0),
                        "layer": layer_name,
                    }
                )

        elif dxftype == "SOLID":
            pts_raw = []
            for attr in ("vtx0", "vtx1", "vtx2", "vtx3"):
                if hasattr(entity.dxf, attr):
                    v = getattr(entity.dxf, attr)
                    wx, wy = _to_wcs_xy(ocs_ref, v.x, v.y, getattr(v, "z", 0.0))
                    pts_raw.append([wx, wy])
            if len(pts_raw) >= 3:
                pts_raw.append(list(pts_raw[0]))
                bucket["polylines"].append(pts_raw)

        elif dxftype == "MLINE":
            try:
                for sub in entity.virtual_entities():
                    _collect_entity(
                        sub,
                        layer_groups,
                        hatch_counts,
                        dimensions_out,
                        parent_layer=layer_name,
                        depth=depth + 1,
                    )
            except Exception:
                pass

        elif dxftype == "DIMENSION":
            dim_text = _clean_mtext(getattr(entity.dxf, "text", "") or "")
            actual = getattr(entity.dxf, "actual_measurement", None)
            pos = getattr(entity.dxf, "text_midpoint", None) or getattr(entity.dxf, "defpoint", None)
            dimensions_out.append(
                {
                    "text": dim_text if dim_text and dim_text != "<>" else (f"{actual:.1f}" if actual is not None else ""),
                    "measurement": float(actual) if actual is not None else None,
                    "x": float(pos.x) if pos is not None else 0.0,
                    "y": float(pos.y) if pos is not None else 0.0,
                    "layer": layer_name,
                }
            )
            try:
                for sub in entity.virtual_entities():
                    if sub.dxftype() in ("LINE", "TEXT", "MTEXT", "ARC"):
                        _collect_entity(
                            sub,
                            layer_groups,
                            hatch_counts,
                            dimensions_out,
                            parent_layer=layer_name,
                            depth=depth + 1,
                        )
            except Exception:
                pass

        elif dxftype == "HATCH":
            used = hatch_counts.get(layer_name, 0)
            if used >= MAX_HATCH_LINES_PER_LAYER:
                return
            for path in entity.paths:
                if used >= MAX_HATCH_LINES_PER_LAYER:
                    break
                if hasattr(path, "vertices"):
                    pts = [list(_to_wcs_xy(ocs_ref, v[0], v[1])) for v in path.vertices]
                    if len(pts) >= 2:
                        if getattr(path, "is_closed", False):
                            pts.append(list(pts[0]))
                        bucket["polylines"].append(pts)
                        used += len(pts)
                elif hasattr(path, "edges"):
                    for edge in path.edges:
                        if used >= MAX_HATCH_LINES_PER_LAYER:
                            break
                        etype = type(edge).__name__
                        if etype == "LineEdge":
                            sx, sy = _to_wcs_xy(ocs_ref, edge.start.x, edge.start.y)
                            ex, ey = _to_wcs_xy(ocs_ref, edge.end.x, edge.end.y)
                            bucket["lines"].append([sx, sy, ex, ey])
                            used += 1
                        elif etype == "ArcEdge":
                            bucket["arcs"].append(
                                _ocs_arc_to_wcs(
                                    ocs_ref,
                                    float(edge.center.x),
                                    float(edge.center.y),
                                    float(edge.radius),
                                    float(edge.start_angle),
                                    float(edge.end_angle),
                                )
                            )
                            used += 1
            hatch_counts[layer_name] = used

    except Exception:
        return


def _compute_raw_bounds(layer_groups: dict[str, dict[str, Any]]) -> tuple[float, float, float, float]:
    """Compute raw (min_x, min_y, max_x, max_y) across all collected geometry."""
    min_x = float("inf")
    min_y = float("inf")
    max_x = float("-inf")
    max_y = float("-inf")

    def _upd(x: float, y: float) -> None:
        nonlocal min_x, min_y, max_x, max_y
        if not (math.isfinite(x) and math.isfinite(y)):
            return
        if x < min_x:
            min_x = x
        if y < min_y:
            min_y = y
        if x > max_x:
            max_x = x
        if y > max_y:
            max_y = y

    for grp in layer_groups.values():
        for x1, y1, x2, y2 in grp["lines"]:
            _upd(x1, y1)
            _upd(x2, y2)
        for poly in grp["polylines"]:
            for px, py in poly:
                _upd(px, py)
        for cx, cy, r, _, _ in grp["arcs"]:
            _upd(cx - r, cy - r)
            _upd(cx + r, cy + r)
        for cx, cy, r in grp["circles"]:
            _upd(cx - r, cy - r)
            _upd(cx + r, cy + r)

    if min_x == float("inf"):
        return (0.0, 0.0, 0.0, 0.0)
    return (min_x, min_y, max_x, max_y)


def _scale_and_build_groups(
    raw_groups: dict[str, dict[str, Any]],
    scale: float,
) -> dict[str, CadEntityGroup]:
    """Scale raw geometry by unit_to_mm and construct CadEntityGroup dict."""
    result: dict[str, CadEntityGroup] = {}
    for layer_name, grp in raw_groups.items():
        lines = [
            [_r(x1 * scale), _r(y1 * scale), _r(x2 * scale), _r(y2 * scale)]
            for x1, y1, x2, y2 in grp["lines"]
        ]
        polylines = [
            [[_r(px * scale), _r(py * scale)] for px, py in poly]
            for poly in grp["polylines"]
        ]
        arcs = [
            [_r(cx * scale), _r(cy * scale), _r(r * scale), _r(sa), _r(ea)]
            for cx, cy, r, sa, ea in grp["arcs"]
        ]
        circles = [
            [_r(cx * scale), _r(cy * scale), _r(r * scale)]
            for cx, cy, r in grp["circles"]
        ]
        texts = [
            CadText(
                text=t["text"],
                x=_r(t["x"] * scale),
                y=_r(t["y"] * scale),
                height=_r(max(t["height"] * scale, 50.0)),
                rotation=_r(t["rotation"]),
                layer=t["layer"],
            )
            for t in grp["texts"]
        ]
        result[layer_name] = CadEntityGroup(
            lines=lines,
            polylines=polylines,
            arcs=arcs,
            circles=circles,
            texts=texts,
        )
    return result


def _extract_segments(group: CadEntityGroup) -> list[list[float]]:
    """Extract all line segments [x1, y1, x2, y2] from lines and polylines."""
    segs: list[list[float]] = []
    for x1, y1, x2, y2 in group.lines:
        if math.hypot(x2 - x1, y2 - y1) >= MIN_WALL_SEG_MM:
            segs.append([x1, y1, x2, y2])
    for poly in group.polylines:
        for i in range(len(poly) - 1):
            x1, y1 = poly[i]
            x2, y2 = poly[i + 1]
            if math.hypot(x2 - x1, y2 - y1) >= MIN_WALL_SEG_MM:
                segs.append([x1, y1, x2, y2])
    return segs


def _extract_doors(
    entity_groups: dict[str, CadEntityGroup],
    layer_types: dict[str, ArchitecturalElement],
) -> list[DoorInfo]:
    """Detect doors from ARC entities on door/open layers or door-sized arcs."""
    doors: list[DoorInfo] = []
    idx = 1
    for layer_name, grp in entity_groups.items():
        etype = layer_types.get(layer_name, "other")
        is_door_layer = etype == "door"
        for cx, cy, r, sa, ea in grp.arcs:
            if not (450.0 <= r <= 1500.0):
                continue
            sweep = (ea - sa) % 360.0
            if not (35.0 <= sweep <= 185.0):
                continue
            if not is_door_layer and not (600.0 <= r <= 1200.0 and 75.0 <= sweep <= 105.0):
                continue
            mid_rad = math.radians(sa + sweep / 2.0)
            mid_x = _r(cx + r * 0.5 * math.cos(mid_rad))
            mid_y = _r(cy + r * 0.5 * math.sin(mid_rad))
            doors.append(
                DoorInfo(
                    id=f"door_{idx}",
                    x=mid_x,
                    y=mid_y,
                    width_mm=_r(r),
                    swing_angle_deg=_r(sweep),
                    start_angle_deg=_r(sa),
                    end_angle_deg=_r(ea),
                    hinge_x=_r(cx),
                    hinge_y=_r(cy),
                    layer=layer_name,
                )
            )
            idx += 1
    return doors


def _extract_windows(
    entity_groups: dict[str, CadEntityGroup],
    layer_types: dict[str, ArchitecturalElement],
) -> list[WindowInfo]:
    """Detect windows from line/polyline segments on window layers."""
    windows: list[WindowInfo] = []
    seen_centers: list[tuple[float, float]] = []
    idx = 1
    for layer_name, grp in entity_groups.items():
        if layer_types.get(layer_name) != "window":
            continue
        for x1, y1, x2, y2 in _extract_segments(grp):
            length = math.hypot(x2 - x1, y2 - y1)
            if not (300.0 <= length <= 6000.0):
                continue
            mx = (x1 + x2) / 2.0
            my = (y1 + y2) / 2.0
            # Deduplicate parallel window pane lines within 250mm
            if any(math.hypot(mx - sx, my - sy) < 250.0 for sx, sy in seen_centers):
                continue
            seen_centers.append((mx, my))
            angle = math.degrees(math.atan2(y2 - y1, x2 - x1))
            windows.append(
                WindowInfo(
                    id=f"win_{idx}",
                    x=_r(mx),
                    y=_r(my),
                    width_mm=_r(length),
                    x1=_r(x1),
                    y1=_r(y1),
                    x2=_r(x2),
                    y2=_r(y2),
                    angle_deg=_r(angle),
                    layer=layer_name,
                )
            )
            idx += 1
    return windows


def _extract_columns(
    entity_groups: dict[str, CadEntityGroup],
    layer_types: dict[str, ArchitecturalElement],
) -> list[list[float]]:
    """Extract column bounding boxes [min_x, min_y, max_x, max_y] from column layers."""
    columns: list[list[float]] = []
    for layer_name, grp in entity_groups.items():
        if layer_types.get(layer_name) != "column":
            continue
        for poly in grp.polylines:
            if len(poly) >= 3:
                xs = [p[0] for p in poly]
                ys = [p[1] for p in poly]
                w = max(xs) - min(xs)
                h = max(ys) - min(ys)
                if 100.0 <= w <= 3000.0 and 100.0 <= h <= 3000.0:
                    columns.append([_r(min(xs)), _r(min(ys)), _r(max(xs)), _r(max(ys))])
        for cx, cy, r in grp.circles:
            if 100.0 <= r <= 1500.0:
                columns.append([_r(cx - r), _r(cy - r), _r(cx + r), _r(cy + r)])
    return columns


def parse_dxf_file(
    file_path: str | Path,
    source_dxf_id: Optional[str] = None,
    filename: Optional[str] = None,
) -> FloorPlanData:
    """Parse a DXF file into normalized millimeter FloorPlanData."""
    path = Path(file_path)
    if not path.exists():
        raise FileNotFoundError(f"DXF file not found: {path}")

    try:
        doc = ezdxf.readfile(str(path))
    except Exception:
        doc, _ = recover.readfile(str(path))

    msp = doc.modelspace()
    raw_groups: dict[str, dict[str, Any]] = {}
    hatch_counts: dict[str, int] = {}
    dimensions_raw: list[dict[str, Any]] = []

    for entity in msp:
        _collect_entity(entity, raw_groups, hatch_counts, dimensions_raw)

    raw_bounds = _compute_raw_bounds(raw_groups)
    units, unit_to_mm, scale_note = _detect_units(doc, raw_bounds)

    entity_groups = _scale_and_build_groups(raw_groups, unit_to_mm)

    # Build layer metadata
    layers: list[CadLayer] = []
    layer_types: dict[str, ArchitecturalElement] = {}
    doc_layers = {layer.dxf.name: layer for layer in doc.layers}

    all_layer_names = sorted(set(raw_groups.keys()) | set(doc_layers.keys()))
    for lname in all_layer_names:
        etype = classify_layer(lname)
        layer_types[lname] = etype
        dxf_layer = doc_layers.get(lname)
        color_idx = int(getattr(dxf_layer.dxf, "color", 7)) if dxf_layer else 7
        linetype = str(getattr(dxf_layer.dxf, "linetype", "CONTINUOUS")) if dxf_layer else "CONTINUOUS"
        visible = dxf_layer.is_on() if dxf_layer else True
        frozen = dxf_layer.is_frozen() if dxf_layer else False
        grp = entity_groups.get(lname)
        count = (
            len(grp.lines) + len(grp.polylines) + len(grp.arcs) + len(grp.circles) + len(grp.texts)
            if grp
            else 0
        )
        if count == 0 and lname not in raw_groups:
            continue
        layers.append(
            CadLayer(
                name=lname,
                color=color_idx,
                hex_color=_aci_to_hex(color_idx),
                linetype=linetype,
                visible=visible,
                frozen=frozen,
                element_type=etype,
                entity_count=count,
            )
        )

    wall_segments: list[list[float]] = []
    beams: list[list[float]] = []
    for lname, grp in entity_groups.items():
        etype = layer_types.get(lname, "other")
        if etype in ("exterior_wall", "interior_wall"):
            wall_segments.extend(_extract_segments(grp))
        elif etype == "beam":
            beams.extend(_extract_segments(grp))

    doors = _extract_doors(entity_groups, layer_types)
    windows = _extract_windows(entity_groups, layer_types)
    columns = _extract_columns(entity_groups, layer_types)

    scaled_dims = [
        {
            "text": d["text"],
            "measurement": _r(d["measurement"] * unit_to_mm) if d["measurement"] is not None else None,
            "x": _r(d["x"] * unit_to_mm),
            "y": _r(d["y"] * unit_to_mm),
            "layer": d["layer"],
        }
        for d in dimensions_raw
    ]

    min_x, min_y, max_x, max_y = raw_bounds
    b_min_x = _r(min_x * unit_to_mm)
    b_min_y = _r(min_y * unit_to_mm)
    b_max_x = _r(max_x * unit_to_mm)
    b_max_y = _r(max_y * unit_to_mm)

    return FloorPlanData(
        source_dxf_id=source_dxf_id or str(uuid.uuid4()),
        filename=filename or path.name,
        units=units,
        unit_to_mm=unit_to_mm,
        bounds_mm=BoundsMM(
            min_x=b_min_x,
            min_y=b_min_y,
            max_x=b_max_x,
            max_y=b_max_y,
            width=_r(b_max_x - b_min_x),
            height=_r(b_max_y - b_min_y),
        ),
        layers=layers,
        entity_groups_by_layer=entity_groups,
        wall_segments=wall_segments,
        doors=doors,
        windows=windows,
        columns=columns,
        beams=beams,
        dimensions=scaled_dims,
        raw_scale_note=scale_note,
    )


def calibrate_scale(
    floor_plan: FloorPlanData,
    p1: tuple[float, float],
    p2: tuple[float, float],
    real_distance_mm: float,
) -> FloorPlanData:
    """Rescale all floor plan coordinates so distance(p1, p2) == real_distance_mm."""
    current_dist = math.hypot(p2[0] - p1[0], p2[1] - p1[1])
    if current_dist <= 1e-6:
        raise ValueError("Calibration points p1 and p2 must be distinct")
    if real_distance_mm <= 0:
        raise ValueError("real_distance_mm must be positive")

    factor = real_distance_mm / current_dist

    new_groups: dict[str, CadEntityGroup] = {}
    for lname, grp in floor_plan.entity_groups_by_layer.items():
        new_groups[lname] = CadEntityGroup(
            lines=[[_r(v * factor) for v in seg] for seg in grp.lines],
            polylines=[[[_r(p[0] * factor), _r(p[1] * factor)] for p in poly] for poly in grp.polylines],
            arcs=[
                [_r(a[0] * factor), _r(a[1] * factor), _r(a[2] * factor), a[3], a[4]]
                for a in grp.arcs
            ],
            circles=[
                [_r(c[0] * factor), _r(c[1] * factor), _r(c[2] * factor)]
                for c in grp.circles
            ],
            texts=[
                CadText(
                    text=t.text,
                    x=_r(t.x * factor),
                    y=_r(t.y * factor),
                    height=_r(t.height * factor),
                    rotation=t.rotation,
                    layer=t.layer,
                )
                for t in grp.texts
            ],
        )

    b = floor_plan.bounds_mm
    new_bounds = BoundsMM(
        min_x=_r(b.min_x * factor),
        min_y=_r(b.min_y * factor),
        max_x=_r(b.max_x * factor),
        max_y=_r(b.max_y * factor),
        width=_r(b.width * factor),
        height=_r(b.height * factor),
    )

    new_doors = [
        d.model_copy(
            update={
                "x": _r(d.x * factor),
                "y": _r(d.y * factor),
                "width_mm": _r(d.width_mm * factor),
                "hinge_x": _r(d.hinge_x * factor),
                "hinge_y": _r(d.hinge_y * factor),
            }
        )
        for d in floor_plan.doors
    ]

    new_windows = [
        w.model_copy(
            update={
                "x": _r(w.x * factor),
                "y": _r(w.y * factor),
                "width_mm": _r(w.width_mm * factor),
                "x1": _r(w.x1 * factor),
                "y1": _r(w.y1 * factor),
                "x2": _r(w.x2 * factor),
                "y2": _r(w.y2 * factor),
            }
        )
        for w in floor_plan.windows
    ]

    return floor_plan.model_copy(
        update={
            "unit_to_mm": _r(floor_plan.unit_to_mm * factor),
            "bounds_mm": new_bounds,
            "entity_groups_by_layer": new_groups,
            "wall_segments": [[_r(v * factor) for v in seg] for seg in floor_plan.wall_segments],
            "doors": new_doors,
            "windows": new_windows,
            "columns": [[_r(v * factor) for v in col] for col in floor_plan.columns],
            "beams": [[_r(v * factor) for v in beam] for beam in floor_plan.beams],
            "raw_scale_note": f"Calibrated by factor {factor:.4f} (real_distance={real_distance_mm}mm)",
        }
    )
