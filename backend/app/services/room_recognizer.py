"""Room polygon extraction and classification using Shapely."""

from __future__ import annotations

import math
from typing import Iterable, Optional

from shapely.geometry import LineString, MultiPoint, Point, Polygon, box
from shapely.ops import polygonize, unary_union, voronoi_diagram

from app.models.cad import CadText, FloorPlanData
from app.models.layout import RoomPolygon

ROOM_KEYWORDS: list[tuple[str, tuple[str, ...]]] = [
    ("living", ("客廳", "起居", "LIVING", "LOUNGE", "SALON")),
    ("dining", ("餐廳", "飯廳", "DINING")),
    ("kitchen", ("廚房", "廚", "KITCHEN", "PANTRY")),
    ("master_bedroom", ("主臥", "主卧", "MASTER")),
    ("bedroom", ("臥室", "卧室", "次臥", "次卧", "客房", "小孩房", "BEDROOM", "BED")),
    ("bathroom", ("衛浴", "浴室", "廁所", "衛生間", "客浴", "主浴", "BATH", "WC", "TOILET", "RESTROOM")),
    ("study", ("書房", "书房", "工作間", "STUDY", "OFFICE")),
    ("balcony", ("陽台", "阳台", "露台", "BALCONY", "TERRACE")),
    ("entry", ("玄關", "玄关", "門廳", "FOYER", "ENTRY")),
    ("hallway", ("走廊", "走道", "廊道", "HALL", "CORRIDOR")),
    ("storage", ("儲藏", "储藏", "更衣", "衣帽", "STORAGE", "CLOSET", "UTILITY")),
]

ROOM_TYPE_LABELS: dict[str, str] = {
    "living": "客廳",
    "dining": "餐廳",
    "kitchen": "廚房",
    "master_bedroom": "主臥室",
    "bedroom": "臥室",
    "bathroom": "衛浴",
    "study": "書房",
    "balcony": "陽台",
    "entry": "玄關",
    "hallway": "走廊",
    "storage": "儲藏室",
    "room": "房間",
}


def _snap_point(x: float, y: float, tol: float) -> tuple[float, float]:
    if tol <= 0:
        return (round(x, 2), round(y, 2))
    return (round(round(x / tol) * tol, 2), round(round(y / tol) * tol, 2))


def _infer_room_type_from_texts(texts: list[CadText], poly: Polygon) -> tuple[str, Optional[str]]:
    """Match interior CAD text labels to a room type and display name."""
    for t in texts:
        pt = Point(t.x, t.y)
        if poly.contains(pt) or poly.buffer(150.0).contains(pt):
            upper = t.text.upper()
            for rtype, keywords in ROOM_KEYWORDS:
                if any(kw in upper or kw in t.text for kw in keywords):
                    return rtype, t.text.strip()
    return "", None


def _infer_room_type_from_geometry(area_sqm: float, aspect_ratio: float) -> str:
    """Fallback room type heuristic based on area and aspect ratio."""
    if area_sqm >= 20.0:
        return "living"
    if area_sqm >= 11.0:
        return "master_bedroom" if aspect_ratio <= 2.2 else "living"
    if area_sqm >= 7.0:
        return "bedroom"
    if area_sqm >= 4.5:
        return "kitchen" if aspect_ratio > 1.8 else "study"
    if area_sqm >= 2.2:
        return "bathroom"
    return "storage"


def _compute_usable_polygon(poly: Polygon, inset_mm: float = 300.0) -> list[list[float]]:
    """Compute inset usable polygon for furniture placement."""
    for dist in (inset_mm, inset_mm * 0.5, 50.0):
        eroded = poly.buffer(-dist, join_style=2)
        if eroded.is_empty:
            continue
        if eroded.geom_type == "MultiPolygon":
            eroded = max(eroded.geoms, key=lambda g: g.area)
        if eroded.geom_type == "Polygon" and not eroded.is_empty and eroded.area > 0:
            return [[round(x, 2), round(y, 2)] for x, y in eroded.exterior.coords]
    return [[round(x, 2), round(y, 2)] for x, y in poly.exterior.coords]


def _bridge_door_gaps(
    segments: list[list[float]],
    floor_plan: FloorPlanData,
) -> list[LineString]:
    """Create bridging segments across door openings so rooms form closed loops."""
    bridges: list[LineString] = []
    if not floor_plan.doors or not segments:
        return bridges

    endpoints: list[tuple[float, float]] = []
    for x1, y1, x2, y2 in segments:
        endpoints.append((x1, y1))
        endpoints.append((x2, y2))

    for door in floor_plan.doors:
        cx, cy = door.x, door.y
        max_r = max(door.width_mm * 1.15, 1300.0)
        nearby = [
            pt for pt in endpoints if math.hypot(pt[0] - cx, pt[1] - cy) <= max_r
        ]
        if len(nearby) < 2:
            continue
        # Find two endpoints on opposite sides of the door center
        best_pair: Optional[tuple[tuple[float, float], tuple[float, float]]] = None
        best_dist = 0.0
        limit = min(len(nearby), 20)
        for i in range(limit):
            for j in range(i + 1, limit):
                p1, p2 = nearby[i], nearby[j]
                d = math.hypot(p2[0] - p1[0], p2[1] - p1[1])
                if 400.0 <= d <= 1600.0:
                    mx, my = (p1[0] + p2[0]) / 2.0, (p1[1] + p2[1]) / 2.0
                    if math.hypot(mx - cx, my - cy) <= door.width_mm * 0.85 and d > best_dist:
                        best_dist = d
                        best_pair = (p1, p2)
        if best_pair is not None:
            bridges.append(LineString([best_pair[0], best_pair[1]]))
    return bridges


def recognize_rooms(
    floor_plan: FloorPlanData,
    snap_tol_mm: float = 50.0,
    min_area_sqm: float = 1.2,
    usable_inset_mm: float = 300.0,
) -> list[RoomPolygon]:
    """Extract closed room polygons from wall segments and classify them."""
    segments = list(floor_plan.wall_segments)
    if not segments:
        # Fallback: gather lines from non-annotation layers if wall_segments is empty
        for lname, grp in floor_plan.entity_groups_by_layer.items():
            if any(k in lname.upper() for k in ("DIM", "TEXT", "ANNO", "FURN")):
                continue
            segments.extend(grp.lines)
            for poly in grp.polylines:
                for i in range(len(poly) - 1):
                    segments.append([poly[i][0], poly[i][1], poly[i + 1][0], poly[i + 1][1]])

    if not segments:
        return []

    lines: list[LineString] = []
    for x1, y1, x2, y2 in segments:
        p1 = _snap_point(x1, y1, snap_tol_mm)
        p2 = _snap_point(x2, y2, snap_tol_mm)
        if p1 != p2:
            lines.append(LineString([p1, p2]))

    lines.extend(_bridge_door_gaps(segments, floor_plan))

    if not lines:
        return []

    # Cap huge segment sets for safety
    if len(lines) > 15000:
        lines = lines[:15000]

    merged = unary_union(lines)
    raw_polys: Iterable[Polygon] = polygonize(merged)

    all_texts: list[CadText] = []
    for grp in floor_plan.entity_groups_by_layer.values():
        all_texts.extend(grp.texts)

    # Filter valid rooms (exclude wall thickness strips and tiny shafts)
    candidate_polys: list[Polygon] = []
    for poly in raw_polys:
        if not poly.is_valid or poly.is_empty:
            continue
        area_sqm = poly.area / 1_000_000.0
        if area_sqm < min_area_sqm:
            continue
        perim = poly.length
        if perim <= 0:
            continue
        # Thin wall-cavity filter: area / perimeter < 150mm means < 300mm average width
        if (poly.area / perim) < 150.0:
            continue
        candidate_polys.append(poly)

    # Sort largest first for deterministic naming
    candidate_polys.sort(key=lambda p: p.area, reverse=True)

    rooms: list[RoomPolygon] = []
    type_counts: dict[str, int] = {}

    for idx, poly in enumerate(candidate_polys, start=1):
        coords = [[round(x, 2), round(y, 2)] for x, y in poly.exterior.coords]
        wall_lengths = [
            round(
                math.hypot(
                    coords[i + 1][0] - coords[i][0],
                    coords[i + 1][1] - coords[i][1],
                ),
                2,
            )
            for i in range(len(coords) - 1)
        ]
        area_sqm = round(poly.area / 1_000_000.0, 2)
        perimeter_m = round(poly.length / 1000.0, 2)

        minx, miny, maxx, maxy = poly.bounds
        bw = max(maxx - minx, 1.0)
        bh = max(maxy - miny, 1.0)
        aspect = max(bw / bh, bh / bw)

        rtype, matched_label = _infer_room_type_from_texts(all_texts, poly)
        if not rtype:
            rtype = _infer_room_type_from_geometry(area_sqm, aspect)

        type_counts[rtype] = type_counts.get(rtype, 0) + 1
        base_label = ROOM_TYPE_LABELS.get(rtype, "房間")
        display_name = matched_label or (
            base_label if type_counts[rtype] == 1 else f"{base_label} {type_counts[rtype]}"
        )

        # Associate doors and windows within 500mm of room boundary
        boundary_zone = poly.buffer(500.0)
        door_ids = [
            d.id for d in floor_plan.doors if boundary_zone.contains(Point(d.x, d.y))
        ]
        window_ids = [
            w.id for w in floor_plan.windows if boundary_zone.contains(Point(w.x, w.y))
        ]

        rooms.append(
            RoomPolygon(
                id=f"room_{idx}",
                name=display_name,
                room_type=rtype,
                polygon=coords,
                area_sqm=area_sqm,
                perimeter_m=perimeter_m,
                wall_lengths=wall_lengths,
                usable_polygon=_compute_usable_polygon(poly, usable_inset_mm),
                door_ids=door_ids,
                window_ids=window_ids,
                manual_override=False,
            )
        )

    if len(rooms) >= 2:
        return rooms

    # Stage 2 Fallback: real architectural DXFs with double walls / open doorways
    # often fail strict polygonize(). Use wall envelope + room text labels (Voronoi).
    return _fallback_rooms_from_labels_and_walls(
        floor_plan=floor_plan,
        segments=segments,
        all_texts=all_texts,
        min_area_sqm=min_area_sqm,
        usable_inset_mm=usable_inset_mm,
        existing_rooms=rooms,
    )


def _match_room_keyword(text: str) -> tuple[str, str]:
    upper = text.upper()
    for rtype, keywords in ROOM_KEYWORDS:
        if any(kw in upper or kw in text for kw in keywords):
            return rtype, text.strip()
    return "", ""


def _build_room_polygon_obj(
    idx: int,
    poly: Polygon,
    rtype: str,
    display_name: str,
    floor_plan: FloorPlanData,
    usable_inset_mm: float,
) -> RoomPolygon:
    coords = [[round(x, 2), round(y, 2)] for x, y in poly.exterior.coords]
    wall_lengths = [
        round(
            math.hypot(
                coords[i + 1][0] - coords[i][0],
                coords[i + 1][1] - coords[i][1],
            ),
            2,
        )
        for i in range(len(coords) - 1)
    ]
    area_sqm = round(poly.area / 1_000_000.0, 2)
    perimeter_m = round(poly.length / 1000.0, 2)
    boundary_zone = poly.buffer(500.0)
    door_ids = [d.id for d in floor_plan.doors if boundary_zone.contains(Point(d.x, d.y))]
    window_ids = [w.id for w in floor_plan.windows if boundary_zone.contains(Point(w.x, w.y))]
    return RoomPolygon(
        id=f"room_{idx}",
        name=display_name,
        room_type=rtype,
        polygon=coords,
        area_sqm=area_sqm,
        perimeter_m=perimeter_m,
        wall_lengths=wall_lengths,
        usable_polygon=_compute_usable_polygon(poly, usable_inset_mm),
        door_ids=door_ids,
        window_ids=window_ids,
        manual_override=False,
    )


def _fallback_rooms_from_labels_and_walls(
    floor_plan: FloorPlanData,
    segments: list[list[float]],
    all_texts: list[CadText],
    min_area_sqm: float,
    usable_inset_mm: float,
    existing_rooms: list[RoomPolygon],
) -> list[RoomPolygon]:
    xs = [s[0] for s in segments] + [s[2] for s in segments]
    ys = [s[1] for s in segments] + [s[3] for s in segments]
    if not xs or not ys:
        return existing_rooms

    w_minx, w_maxx = min(xs), max(xs)
    w_miny, w_maxy = min(ys), max(ys)
    if (w_maxx - w_minx) < 1000.0 or (w_maxy - w_miny) < 1000.0:
        return existing_rooms

    env_poly = box(w_minx + 100.0, w_miny + 100.0, w_maxx - 100.0, w_maxy - 100.0)
    if env_poly.is_empty or env_poly.area / 1_000_000.0 < min_area_sqm:
        env_poly = box(w_minx, w_miny, w_maxx, w_maxy)

    # Find room labels inside or near the wall envelope
    seeds: list[tuple[float, float, str, str]] = []
    for t in all_texts:
        if not (w_minx - 600.0 <= t.x <= w_maxx + 600.0 and w_miny - 600.0 <= t.y <= w_maxy + 600.0):
            continue
        rtype, label = _match_room_keyword(t.text)
        if not rtype:
            continue
        # Clamp seed inside envelope slightly so Voronoi cell is well-formed
        sx = max(w_minx + 150.0, min(w_maxx - 150.0, t.x))
        sy = max(w_miny + 150.0, min(w_maxy - 150.0, t.y))
        if any(math.hypot(sx - ex, sy - ey) < 500.0 for ex, ey, _, _ in seeds):
            continue
        seeds.append((sx, sy, rtype, label))

    if len(seeds) >= 2:
        try:
            mp = MultiPoint([(s[0], s[1]) for s in seeds])
            v_regions = voronoi_diagram(mp, envelope=env_poly)
            cells = list(v_regions.geoms) if hasattr(v_regions, "geoms") else [v_regions]
            rooms_out: list[RoomPolygon] = []
            used_seeds: set[int] = set()
            for cell in cells:
                clipped = cell.intersection(env_poly)
                if clipped.is_empty:
                    continue
                if clipped.geom_type == "MultiPolygon":
                    clipped = max(clipped.geoms, key=lambda g: g.area)
                if clipped.geom_type != "Polygon" or clipped.area / 1_000_000.0 < min_area_sqm:
                    continue
                # Find matching seed inside cell (or closest seed)
                best_idx = -1
                best_d = float("inf")
                rep = clipped.representative_point()
                for si, (sx, sy, _, _) in enumerate(seeds):
                    if si in used_seeds:
                        continue
                    if clipped.contains(Point(sx, sy)):
                        best_idx = si
                        break
                    d = math.hypot(sx - rep.x, sy - rep.y)
                    if d < best_d:
                        best_d = d
                        best_idx = si
                if best_idx < 0:
                    continue
                used_seeds.add(best_idx)
                _, _, rtype, label = seeds[best_idx]
                rooms_out.append(
                    _build_room_polygon_obj(
                        idx=len(rooms_out) + 1,
                        poly=clipped,
                        rtype=rtype,
                        display_name=label,
                        floor_plan=floor_plan,
                        usable_inset_mm=usable_inset_mm,
                    )
                )
            if len(rooms_out) >= 2:
                rooms_out.sort(key=lambda r: r.area_sqm, reverse=True)
                for idx, r in enumerate(rooms_out, start=1):
                    r.id = f"room_{idx}"
                return rooms_out
        except Exception:
            pass

    if existing_rooms:
        return existing_rooms

    # Single-zone fallback if no room labels or Voronoi failed
    rtype = seeds[0][2] if seeds else "living"
    label = seeds[0][3] if seeds else "主要空間"
    return [
        _build_room_polygon_obj(
            idx=1,
            poly=env_poly,
            rtype=rtype,
            display_name=label,
            floor_plan=floor_plan,
            usable_inset_mm=usable_inset_mm,
        )
    ]
