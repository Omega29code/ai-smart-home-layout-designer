"""Deterministic Shapely-based spatial and geometric layout validator."""

from __future__ import annotations

import math
from typing import Dict, Iterable, List, Optional, Set, Tuple

from shapely.affinity import rotate, translate
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

from app.models.cad import DoorInfo, FloorPlanData, WindowInfo
from app.models.furniture import FurnitureInstance
from app.models.layout import (
    ClearanceRules,
    RoomPolygon,
    ValidationIssue,
    ValidationReport,
)
from app.services.furniture_catalog import TALL_FURNITURE_IDS, get_catalog_item

DISCLAIMER = "幾何與空間使用驗證（非建築法規合規認證）"


def furniture_polygon(item: FurnitureInstance) -> Polygon:
    """Return the Shapely Polygon for a FurnitureInstance in mm (center-based, CCW rotation)."""
    hw = max(item.width, 10.0) / 2.0
    hd = max(item.depth, 10.0) / 2.0
    rect = box(-hw, -hd, hw, hd)
    if abs(item.rotation) > 1e-6:
        rect = rotate(rect, item.rotation, origin=(0.0, 0.0), use_radians=False)
    return translate(rect, xoff=item.x, yoff=item.y)


def furniture_front_zone(item: FurnitureInstance, clearance_mm: float) -> Optional[Polygon]:
    """Return the front-access clearance zone in front of a furniture item (local -Y face)."""
    if clearance_mm <= 0:
        return None
    hw = max(item.width, 10.0) / 2.0
    hd = max(item.depth, 10.0) / 2.0
    # Slight inset along width to avoid false-positive grazing with adjacent items
    inset = min(40.0, hw * 0.15)
    zone = box(-hw + inset, -hd - clearance_mm, hw - inset, -hd - 2.0)
    if abs(item.rotation) > 1e-6:
        zone = rotate(zone, item.rotation, origin=(0.0, 0.0), use_radians=False)
    return translate(zone, xoff=item.x, yoff=item.y)


def door_swing_polygon(door: DoorInfo, extra_buffer_mm: float = 0.0) -> Polygon:
    """Build an approximate sector/polygon for a door's swing arc."""
    hx = door.hinge_x if (door.hinge_x or door.hinge_y) else door.x
    hy = door.hinge_y if (door.hinge_x or door.hinge_y) else door.y
    r = max(door.width_mm, 600.0) + max(0.0, extra_buffer_mm)

    start = door.start_angle_deg
    end = door.end_angle_deg
    # Normalize sweep
    sweep = (end - start) % 360.0
    if sweep < 1e-3:
        sweep = max(abs(door.swing_angle_deg), 90.0)

    pts: List[Tuple[float, float]] = [(hx, hy)]
    steps = 12
    for i in range(steps + 1):
        ang = math.radians(start + sweep * (i / steps))
        pts.append((hx + r * math.cos(ang), hy + r * math.sin(ang)))
    poly = Polygon(pts)
    if not poly.is_valid or poly.area < 10.0:
        return Point(door.x, door.y).buffer(r * 0.6)
    return poly


def column_polygon(col: object) -> Optional[Polygon]:
    """Convert either [min_x, min_y, max_x, max_y] or [[x, y], ...] into a Shapely Polygon."""
    if not isinstance(col, (list, tuple)) or not col:
        return None
    if isinstance(col[0], (int, float)) and len(col) >= 4:
        x1, y1, x2, y2 = float(col[0]), float(col[1]), float(col[2]), float(col[3])
        return box(min(x1, x2), min(y1, y2), max(x1, x2), max(y1, y2))
    if isinstance(col[0], (list, tuple)) and len(col) >= 3:
        pts = [(float(p[0]), float(p[1])) for p in col if len(p) >= 2]
        if len(pts) >= 3:
            poly = Polygon(pts)
            return poly if poly.is_valid else poly.buffer(0)
    return None


def wall_lines(floor_plan: FloorPlanData) -> List[LineString]:
    """Extract Shapely LineStrings for all wall segments."""
    lines: List[LineString] = []
    for seg in floor_plan.wall_segments:
        if len(seg) >= 4:
            p1 = (float(seg[0]), float(seg[1]))
            p2 = (float(seg[2]), float(seg[3]))
            if math.hypot(p2[0] - p1[0], p2[1] - p1[1]) > 1.0:
                lines.append(LineString([p1, p2]))
    return lines


def window_line(win: WindowInfo) -> LineString:
    """Return Shapely LineString for a window opening."""
    if abs(win.x2 - win.x1) > 1.0 or abs(win.y2 - win.y1) > 1.0:
        return LineString([(win.x1, win.y1), (win.x2, win.y2)])
    hw = max(win.width_mm, 600.0) / 2.0
    ang = math.radians(win.angle_deg)
    dx = hw * math.cos(ang)
    dy = hw * math.sin(ang)
    return LineString([(win.x - dx, win.y - dy), (win.x + dx, win.y + dy)])


def room_to_polygon(room: RoomPolygon) -> Optional[Polygon]:
    """Convert RoomPolygon vertices to a valid Shapely Polygon."""
    if len(room.polygon) < 3:
        return None
    poly = Polygon([(float(p[0]), float(p[1])) for p in room.polygon])
    if not poly.is_valid:
        poly = poly.buffer(0)
    return poly if (not poly.is_empty and poly.area > 1.0) else None


def validate_layout(
    floor_plan: FloorPlanData,
    rooms: List[RoomPolygon],
    furniture: List[FurnitureInstance],
    rules: Optional[ClearanceRules] = None,
    overridden_issue_ids: Optional[Iterable[str]] = None,
) -> ValidationReport:
    """Run deterministic geometric & spatial clearance checks on a furniture layout."""
    rules = rules or ClearanceRules()
    overridden_set: Set[str] = set(overridden_issue_ids or [])
    issues: List[ValidationIssue] = []

    walls = wall_lines(floor_plan)
    wall_union = unary_union(walls) if walls else None

    columns: List[Polygon] = []
    for raw_col in floor_plan.columns:
        cp = column_polygon(raw_col)
        if cp is not None and not cp.is_empty:
            columns.append(cp)

    item_polys: List[Tuple[FurnitureInstance, Polygon]] = [
        (item, furniture_polygon(item)) for item in furniture
    ]

    # 1. Furniture vs Wall segments collision
    if wall_union is not None:
        for item, poly in item_polys:
            # Allow flush placement against wall (up to 5mm tolerance) unless furniture_wall_gap_mm > 0
            eroded = poly.buffer(-6.0)
            hit_wall = (not eroded.is_empty and eroded.intersects(wall_union))
            gap_violation = (
                rules.furniture_wall_gap_mm > 5.0
                and poly.distance(wall_union) < (rules.furniture_wall_gap_mm - 2.0)
            )
            if hit_wall or gap_violation:
                iid = f"wall:{item.id}"
                issues.append(
                    ValidationIssue(
                        id=iid,
                        severity="error",
                        rule_code="WALL_COLLISION",
                        message=f"「{item.name}」與牆面碰撞或未保留牆距 ({rules.furniture_wall_gap_mm:.0f}mm)",
                        furniture_ids=[item.id],
                        room_id=item.room_id,
                        x=round(item.x, 1),
                        y=round(item.y, 1),
                        overridden=iid in overridden_set,
                    )
                )

    # 2. Furniture vs Columns collision
    for item, poly in item_polys:
        for c_idx, col_poly in enumerate(columns):
            if poly.intersects(col_poly) and poly.intersection(col_poly).area > 100.0:
                iid = f"col:{item.id}:{c_idx}"
                issues.append(
                    ValidationIssue(
                        id=iid,
                        severity="error",
                        rule_code="COLUMN_COLLISION",
                        message=f"「{item.name}」與結構柱重疊",
                        furniture_ids=[item.id],
                        room_id=item.room_id,
                        x=round(item.x, 1),
                        y=round(item.y, 1),
                        overridden=iid in overridden_set,
                    )
                )
                break

    # 3. Furniture vs Furniture overlap
    n = len(item_polys)
    for i in range(n):
        item_a, poly_a = item_polys[i]
        for j in range(i + 1, n):
            item_b, poly_b = item_polys[j]
            if poly_a.intersects(poly_b):
                inter_area = poly_a.intersection(poly_b).area
                if inter_area > 100.0:
                    a_id, b_id = sorted([item_a.id, item_b.id])
                    iid = f"overlap:{a_id}:{b_id}"
                    issues.append(
                        ValidationIssue(
                            id=iid,
                            severity="error",
                            rule_code="FURNITURE_OVERLAP",
                            message=f"「{item_a.name}」與「{item_b.name}」發生重疊",
                            furniture_ids=[item_a.id, item_b.id],
                            room_id=item_a.room_id or item_b.room_id,
                            x=round((item_a.x + item_b.x) / 2.0, 1),
                            y=round((item_a.y + item_b.y) / 2.0, 1),
                            overridden=iid in overridden_set,
                        )
                    )

    # 4. Door swing clearance zone intrusion
    for door in floor_plan.doors:
        swing_zone = door_swing_polygon(door, extra_buffer_mm=0.0)
        buffer_zone = door_swing_polygon(
            door, extra_buffer_mm=max(0.0, rules.door_clearance_mm - door.width_mm)
        )
        for item, poly in item_polys:
            if poly.intersects(swing_zone) and poly.intersection(swing_zone).area > 150.0:
                iid = f"door:{door.id}:{item.id}"
                issues.append(
                    ValidationIssue(
                        id=iid,
                        severity="error",
                        rule_code="DOOR_SWING_INTRUSION",
                        message=f"「{item.name}」侵入門扇開啟迴轉半徑",
                        furniture_ids=[item.id],
                        room_id=item.room_id,
                        x=round(door.x, 1),
                        y=round(door.y, 1),
                        overridden=iid in overridden_set,
                    )
                )
            elif poly.intersects(buffer_zone) and poly.intersection(buffer_zone).area > 150.0:
                iid = f"door_buf:{door.id}:{item.id}"
                issues.append(
                    ValidationIssue(
                        id=iid,
                        severity="warning",
                        rule_code="DOOR_CLEARANCE_WARNING",
                        message=f"「{item.name}」位於門扇淨空緩衝區 ({rules.door_clearance_mm:.0f}mm) 內",
                        furniture_ids=[item.id],
                        room_id=item.room_id,
                        x=round(door.x, 1),
                        y=round(door.y, 1),
                        overridden=iid in overridden_set,
                    )
                )

    # 5. Window accessibility check (tall/blocking items within window_clearance_mm)
    win_geoms = [(win, window_line(win)) for win in floor_plan.windows]
    for win, wline in win_geoms:
        for item, poly in item_polys:
            if item.catalog_id not in TALL_FURNITURE_IDS:
                continue
            if poly.distance(wline) < rules.window_clearance_mm:
                iid = f"win:{win.id}:{item.id}"
                issues.append(
                    ValidationIssue(
                        id=iid,
                        severity="warning",
                        rule_code="WINDOW_BLOCKING",
                        message=f"高櫃/大型物件「{item.name}」距離窗戶小於 {rules.window_clearance_mm:.0f}mm，可能影響採光通風",
                        furniture_ids=[item.id],
                        room_id=item.room_id,
                        x=round(item.x, 1),
                        y=round(item.y, 1),
                        overridden=iid in overridden_set,
                    )
                )

    # 6. Furniture front access clearance
    for i, (item, poly) in enumerate(item_polys):
        cat = get_catalog_item(item.catalog_id)
        req_front = min(
            rules.front_access_mm,
            cat.front_clearance_mm if cat else rules.front_access_mm,
        )
        front_poly = furniture_front_zone(item, req_front)
        if front_poly is None or front_poly.is_empty:
            continue

        blocked = False
        if wall_union is not None and front_poly.intersects(wall_union):
            # Only flag if wall is close to the front face (within 350mm)
            near_front = furniture_front_zone(item, min(350.0, req_front))
            if near_front is not None and near_front.intersects(wall_union):
                blocked = True
        if not blocked:
            for j, (other, other_poly) in enumerate(item_polys):
                if i == j:
                    continue
                # Dining chairs naturally tuck into dining tables; coffee tables sit in front of sofas
                if {item.catalog_id, other.catalog_id} <= {"dining_chair", "dining_table_2p", "dining_table_4p", "dining_table_6p", "dining_table_8p"}:
                    continue
                if item.catalog_id in {"sofa_2p", "sofa_3p", "sofa_l"} and other.catalog_id == "coffee_table":
                    continue
                if item.catalog_id == "desk" and other.catalog_id == "office_chair":
                    continue
                if front_poly.intersects(other_poly) and front_poly.intersection(other_poly).area > 2500.0:
                    blocked = True
                    break

        if blocked:
            iid = f"front:{item.id}"
            issues.append(
                ValidationIssue(
                    id=iid,
                    severity="warning",
                    rule_code="FRONT_ACCESS_BLOCKED",
                    message=f"「{item.name}」前方操作/通行空間不足 ({req_front:.0f}mm)",
                    furniture_ids=[item.id],
                    room_id=item.room_id,
                    x=round(item.x, 1),
                    y=round(item.y, 1),
                    overridden=iid in overridden_set,
                )
            )

    # 7. Room circulation path check & space utilization
    room_utilization: Dict[str, float] = {}
    for room in rooms:
        rpoly = room_to_polygon(room)
        if rpoly is None:
            room_utilization[room.id] = 0.0
            continue

        inside_polys: List[Polygon] = []
        inside_ids: List[str] = []
        for item, poly in item_polys:
            if item.room_id == room.id or rpoly.contains(Point(item.x, item.y)):
                inter = rpoly.intersection(poly)
                if not inter.is_empty and inter.area > 100.0:
                    inside_polys.append(inter)
                    inside_ids.append(item.id)

        if not inside_polys:
            room_utilization[room.id] = 0.0
            continue

        furn_union = unary_union(inside_polys)
        util_pct = min(100.0, round((furn_union.area / rpoly.area) * 100.0, 1))
        room_utilization[room.id] = util_pct

        # Circulation check: erode remaining free space by half of required circulation width
        is_primary = room.room_type in {"living", "dining", "hallway"}
        min_circ = (
            rules.main_circulation_mm if is_primary else rules.secondary_circulation_mm
        )
        free_space = rpoly.difference(furn_union)
        if not free_space.is_empty:
            corridor_check = free_space.buffer(-min_circ * 0.45)
            if corridor_check.is_empty:
                iid = f"circ:{room.id}"
                issues.append(
                    ValidationIssue(
                        id=iid,
                        severity="warning",
                        rule_code="CIRCULATION_NARROW",
                        message=f"「{room.name}」剩餘動線寬度低於建議標準 ({min_circ:.0f}mm)",
                        furniture_ids=inside_ids,
                        room_id=room.id,
                        x=round(rpoly.centroid.x, 1),
                        y=round(rpoly.centroid.y, 1),
                        overridden=iid in overridden_set,
                    )
                )

    return ValidationReport(
        issues=issues,
        room_utilization=room_utilization,
        disclaimer=DISCLAIMER,
    )
