"""Deterministic AI layout engine and optional LLM adapter with Shapely collision repair."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import json
import math
from typing import Any, Dict, List, Optional, Tuple
import urllib.error
import urllib.request
import uuid

from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

from app.models.cad import FloorPlanData
from app.models.furniture import FillPattern, FurnitureCatalogItem, FurnitureInstance
from app.models.layout import (
    AiGenerateRequest,
    ClearanceRules,
    LayoutVersion,
    RoomPolygon,
)
from app.services.furniture_catalog import get_catalog_item
from app.services.room_recognizer import recognize_rooms
from app.services.layout_validator import (
    column_polygon,
    door_swing_polygon,
    furniture_polygon,
    room_to_polygon,
    validate_layout,
    wall_lines,
    window_line,
)

# Theme palettes mirroring frontend/src/data/designThemes.ts
THEME_PALETTES: Dict[str, Dict[str, Any]] = {
    "modern_minimalist": {
        "primary": "#E2E8F0",
        "secondary": "#CBD5E1",
        "accent": "#3B82F6",
        "stroke": "#334155",
        "material": "solid",
        "stroke_width": 1.5,
        "opacity": 0.92,
    },
    "scandinavian": {
        "primary": "#E8D8C3",
        "secondary": "#E2E8F0",
        "accent": "#60A5FA",
        "stroke": "#64748B",
        "material": "wood",
        "stroke_width": 1.5,
        "opacity": 0.90,
    },
    "japanese_zen": {
        "primary": "#D6B892",
        "secondary": "#E7E5E4",
        "accent": "#65A30D",
        "stroke": "#57534E",
        "material": "wood",
        "stroke_width": 1.4,
        "opacity": 0.92,
    },
    "contemporary_luxury": {
        "primary": "#E4E4E7",
        "secondary": "#A1A1AA",
        "accent": "#D97706",
        "stroke": "#27272A",
        "material": "marble",
        "stroke_width": 1.8,
        "opacity": 0.95,
    },
    "industrial": {
        "primary": "#9CA3AF",
        "secondary": "#B48A64",
        "accent": "#EA580C",
        "stroke": "#1F2937",
        "material": "solid",
        "stroke_width": 2.0,
        "opacity": 0.92,
    },
    "nordic": {
        "primary": "#DDE5B6",
        "secondary": "#E5E0D8",
        "accent": "#4F772D",
        "stroke": "#4B5563",
        "material": "fabric",
        "stroke_width": 1.5,
        "opacity": 0.90,
    },
    "warm_modern": {
        "primary": "#E6CCB2",
        "secondary": "#DDB892",
        "accent": "#B08968",
        "stroke": "#7F5539",
        "material": "fabric",
        "stroke_width": 1.5,
        "opacity": 0.92,
    },
    "classic_european": {
        "primary": "#F3E8D2",
        "secondary": "#C8B6A6",
        "accent": "#991B1B",
        "stroke": "#5C4033",
        "material": "wood",
        "stroke_width": 1.8,
        "opacity": 0.94,
    },
}

STRATEGY_METADATA: Dict[str, Tuple[str, str]] = {
    "space_optimization": ("空間最佳化方案", "最大化收納與坪效利用，兼顧完整機能配置"),
    "modern_minimalist": ("現代極簡方案", "精簡必要家具、保留開闊視野與俐落動線"),
    "premium_modern": ("精品現代方案", "放大尺度主家具與奢華配置，提升居住質感"),
    "family_friendly": ("親子友善方案", "寬敞安全動線與充裕多人互動空間"),
    "flexible_multifunctional": ("彈性多功能方案", "複合式家具配置，支援居家辦公與彈性使用"),
    # Aliases for default frontend/model strategy keys
    "balanced": ("空間最佳化方案", "均衡配置收納、機能與流暢動線"),
    "max_storage": ("高效收納方案", "強化衣櫃、書櫃與收納櫃體配置"),
    "open_circulation": ("寬敞動線方案", "極簡家具尺度，優先保留主次動線寬度"),
}

DEFAULT_STRATEGIES = [
    "space_optimization",
    "modern_minimalist",
    "premium_modern",
    "family_friendly",
    "flexible_multifunctional",
]


@dataclass
class WallEdge:
    """Inward-oriented room boundary edge."""

    p1: Tuple[float, float]
    p2: Tuple[float, float]
    length: float
    tx: float
    ty: float
    nx: float
    ny: float
    rot_deg: float
    has_door: bool
    has_window: bool
    score: float


def _normalize_strategy(strategy: str) -> str:
    alias = {
        "balanced": "space_optimization",
        "max_storage": "space_optimization",
        "open_circulation": "modern_minimalist",
    }
    return alias.get(strategy, strategy)


def _apply_theme(
    cat: FurnitureCatalogItem,
    theme_id: str,
    role: str = "primary",
) -> Tuple[str, str, FillPattern, float, float]:
    palette = THEME_PALETTES.get(theme_id)
    if not palette:
        return (
            cat.default_color,
            cat.default_fill_color,
            cat.default_fill_pattern,
            1.5,
            0.9,
        )
    fill_color = palette["primary"] if role == "primary" else palette["secondary"]
    stroke_color = palette["stroke"]
    fill_pattern: FillPattern = (
        palette["material"] if cat.default_fill_pattern != "tile" else "tile"
    )
    return (
        stroke_color,
        fill_color,
        fill_pattern,
        float(palette["stroke_width"]),
        float(palette["opacity"]),
    )


def _make_instance(
    catalog_id: str,
    x: float,
    y: float,
    rotation: float,
    room_id: str,
    theme_id: str,
    role: str = "primary",
) -> Optional[FurnitureInstance]:
    cat = get_catalog_item(catalog_id)
    if cat is None:
        return None
    color, fill_color, fill_pattern, stroke_w, opacity = _apply_theme(cat, theme_id, role)
    return FurnitureInstance(
        id=f"ai-{uuid.uuid4().hex[:8]}",
        catalog_id=cat.id,
        name=cat.name,
        category=cat.category,
        x=round(x, 1),
        y=round(y, 1),
        width=cat.width,
        depth=cat.depth,
        rotation=round(rotation % 360.0, 1),
        color=color,
        fill_color=fill_color,
        fill_pattern=fill_pattern,
        material=cat.default_material,
        opacity=opacity,
        stroke_width=stroke_w,
        layer="FURNITURE",
        lock_aspect=False,
        room_id=room_id,
    )


def _extract_wall_edges(
    rpoly: RoomPolygon_or_Poly,
    floor_plan: FloorPlanData,
) -> List[WallEdge]:
    coords = list(rpoly.exterior.coords)
    if len(coords) < 4:
        return []

    door_pts = [Point(d.x, d.y) for d in floor_plan.doors]
    win_lines = [window_line(w) for w in floor_plan.windows]

    edges: List[WallEdge] = []
    for i in range(len(coords) - 1):
        p1 = (float(coords[i][0]), float(coords[i][1]))
        p2 = (float(coords[i + 1][0]), float(coords[i + 1][1]))
        length = math.hypot(p2[0] - p1[0], p2[1] - p1[1])
        if length < 300.0:
            continue
        tx = (p2[0] - p1[0]) / length
        ty = (p2[1] - p1[1]) / length
        # Test both normals to pick inward normal
        n1 = (-ty, tx)
        n2 = (ty, -tx)
        mid = ((p1[0] + p2[0]) / 2.0, (p1[1] + p2[1]) / 2.0)
        if rpoly.contains(Point(mid[0] + n1[0] * 40.0, mid[1] + n1[1] * 40.0)):
            nx, ny = n1
        else:
            nx, ny = n2

        rot_deg = math.degrees(math.atan2(nx, -ny)) % 360.0
        seg = LineString([p1, p2])
        has_door = any(seg.distance(dp) < 350.0 for dp in door_pts)
        has_win = any(seg.distance(wl) < 350.0 for wl in win_lines)

        score = length - (1400.0 if has_door else 0.0) - (400.0 if has_win else 0.0)
        edges.append(
            WallEdge(
                p1=p1,
                p2=p2,
                length=length,
                tx=tx,
                ty=ty,
                nx=nx,
                ny=ny,
                rot_deg=rot_deg,
                has_door=has_door,
                has_window=has_win,
                score=score,
            )
        )
    edges.sort(key=lambda e: e.score, reverse=True)
    return edges


class _RoomPlacer:
    """Collision-free Shapely placement helper scoped to a single room."""

    def __init__(
        self,
        room: RoomPolygon,
        rpoly: Polygon,
        obstacles: Optional[Polygon],
        wall_union: Optional[Any],
        theme_id: str,
    ) -> None:
        self.room = room
        self.rpoly = rpoly
        self.obstacles = obstacles
        self.wall_union = wall_union
        self.theme_id = theme_id
        self.items: List[FurnitureInstance] = []
        self.polys: List[Polygon] = []

    def is_valid_poly(self, poly: Polygon, min_gap_mm: float = 20.0) -> bool:
        if not self.rpoly.buffer(-5.0).contains(poly):
            return False
        if self.obstacles is not None and not self.obstacles.is_empty:
            if poly.intersects(self.obstacles) and poly.intersection(self.obstacles).area > 50.0:
                return False
        if self.wall_union is not None:
            eroded = poly.buffer(-8.0)
            if not eroded.is_empty and eroded.intersects(self.wall_union):
                return False
        for existing in self.polys:
            if min_gap_mm > 0:
                if poly.distance(existing) < min_gap_mm:
                    return False
            else:
                if poly.intersects(existing) and poly.intersection(existing).area > 50.0:
                    return False
        return True

    def try_place_at(
        self,
        catalog_id: str,
        x: float,
        y: float,
        rotation: float,
        role: str = "primary",
        min_gap_mm: float = 20.0,
    ) -> Optional[FurnitureInstance]:
        inst = _make_instance(
            catalog_id, x, y, rotation, self.room.id, self.theme_id, role=role
        )
        if inst is None:
            return None
        poly = furniture_polygon(inst)
        if self.is_valid_poly(poly, min_gap_mm=min_gap_mm):
            self.items.append(inst)
            self.polys.append(poly)
            return inst
        return None

    def try_place_along_edge(
        self,
        edge: WallEdge,
        catalog_id: str,
        t_candidates: Optional[List[float]] = None,
        wall_gap_mm: float = 25.0,
        role: str = "primary",
        min_gap_mm: float = 20.0,
    ) -> Optional[FurnitureInstance]:
        cat = get_catalog_item(catalog_id)
        if cat is None or edge.length < cat.width * 0.85:
            return None

        t_list = t_candidates or [0.5, 0.35, 0.65, 0.25, 0.75, 0.18, 0.82]
        inward_offset = cat.depth / 2.0 + wall_gap_mm
        for t in t_list:
            px = edge.p1[0] + edge.tx * (edge.length * t) + edge.nx * inward_offset
            py = edge.p1[1] + edge.ty * (edge.length * t) + edge.ny * inward_offset
            placed = self.try_place_at(
                catalog_id,
                px,
                py,
                edge.rot_deg,
                role=role,
                min_gap_mm=min_gap_mm,
            )
            if placed is not None:
                return placed
        return None

    def try_place_on_any_edge(
        self,
        edges: List[WallEdge],
        catalog_id: str,
        wall_gap_mm: float = 25.0,
        role: str = "primary",
        min_gap_mm: float = 20.0,
        avoid_windows: bool = False,
    ) -> Optional[FurnitureInstance]:
        ordered = [e for e in edges if not (avoid_windows and e.has_window)] + (
            [e for e in edges if e.has_window] if avoid_windows else []
        )
        for edge in ordered:
            placed = self.try_place_along_edge(
                edge,
                catalog_id,
                wall_gap_mm=wall_gap_mm,
                role=role,
                min_gap_mm=min_gap_mm,
            )
            if placed is not None:
                return placed
        return None

    def try_place_near(
        self,
        catalog_id: str,
        cx: float,
        cy: float,
        rotation: float,
        role: str = "secondary",
        min_gap_mm: float = 20.0,
    ) -> Optional[FurnitureInstance]:
        offsets = [
            (0.0, 0.0),
            (200.0, 0.0),
            (-200.0, 0.0),
            (0.0, 200.0),
            (0.0, -200.0),
            (350.0, 350.0),
            (-350.0, -350.0),
            (350.0, -350.0),
            (-350.0, 350.0),
        ]
        for dx, dy in offsets:
            placed = self.try_place_at(
                catalog_id,
                cx + dx,
                cy + dy,
                rotation,
                role=role,
                min_gap_mm=min_gap_mm,
            )
            if placed is not None:
                return placed
        return None


def _inward_vector(rot_deg: float) -> Tuple[float, float]:
    """Return unit front-facing vector for a given furniture rotation."""
    rad = math.radians(rot_deg)
    return (math.sin(rad), -math.cos(rad))


def _right_vector(rot_deg: float) -> Tuple[float, float]:
    """Return unit right-side vector along furniture width."""
    rad = math.radians(rot_deg)
    return (math.cos(rad), math.sin(rad))


class DeterministicLayoutEngine:
    """Rule-based + Shapely collision-free multi-proposal layout generator."""

    def generate(self, req: AiGenerateRequest) -> List[LayoutVersion]:
        strategies = req.strategies or DEFAULT_STRATEGIES
        if not strategies:
            strategies = DEFAULT_STRATEGIES

        floor_plan = req.floor_plan
        rooms = list(req.rooms or [])
        if not rooms:
            rooms = recognize_rooms(floor_plan)
        if not rooms:
            b = floor_plan.bounds_mm
            pad_x = min(300.0, b.width * 0.05)
            pad_y = min(300.0, b.height * 0.05)
            x1, y1 = b.min_x + pad_x, b.min_y + pad_y
            x2, y2 = b.max_x - pad_x, b.max_y - pad_y
            if x2 - x1 >= 1500.0 and y2 - y1 >= 1500.0:
                poly = [[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]]
                rooms = [
                    RoomPolygon(
                        id="room_fallback_1",
                        name="主要空間",
                        room_type="living",
                        polygon=poly,
                        area_sqm=round((x2 - x1) * (y2 - y1) / 1_000_000.0, 2),
                        perimeter_m=round(2.0 * ((x2 - x1) + (y2 - y1)) / 1000.0, 2),
                        wall_lengths=[round(x2 - x1, 2), round(y2 - y1, 2), round(x2 - x1, 2), round(y2 - y1, 2)],
                        usable_polygon=poly,
                        door_ids=[],
                        window_ids=[],
                        manual_override=False,
                    )
                ]
        walls = wall_lines(floor_plan)
        wall_union = unary_union(walls) if walls else None

        obstacle_geoms: List[Polygon] = []
        for col in floor_plan.columns:
            cp = column_polygon(col)
            if cp is not None and not cp.is_empty:
                obstacle_geoms.append(cp)
        for door in floor_plan.doors:
            obstacle_geoms.append(door_swing_polygon(door, extra_buffer_mm=40.0))
        obstacles = unary_union(obstacle_geoms) if obstacle_geoms else None

        now = datetime.now(timezone.utc).isoformat()
        versions: List[LayoutVersion] = []

        for idx, raw_strategy in enumerate(strategies[:5]):
            norm_strat = _normalize_strategy(raw_strategy)
            title, notes = STRATEGY_METADATA.get(
                raw_strategy,
                STRATEGY_METADATA.get(norm_strat, (f"AI 配置方案 {idx + 1}", "")),
            )
            all_items: List[FurnitureInstance] = []

            for room in rooms:
                rpoly = room_to_polygon(room)
                if rpoly is None or rpoly.area < 1.0e6:  # < 1 sqm
                    continue
                edges = _extract_wall_edges(rpoly, floor_plan)
                if not edges:
                    continue

                placer = _RoomPlacer(
                    room=room,
                    rpoly=rpoly,
                    obstacles=obstacles,
                    wall_union=wall_union,
                    theme_id=req.theme_id,
                )
                self._populate_room(placer, room, rpoly, edges, norm_strat)
                all_items.extend(placer.items)

            # Post-validation repair
            repaired = self._repair_layout(
                floor_plan=floor_plan,
                rooms=rooms,
                items=all_items,
            )

            versions.append(
                LayoutVersion(
                    id=f"ver-{uuid.uuid4().hex[:8]}",
                    name=title,
                    strategy=raw_strategy,
                    theme_id=req.theme_id,
                    furniture=repaired,
                    overridden_issue_ids=[],
                    created_at=now,
                    updated_at=now,
                    notes=notes,
                )
            )

        return versions

    def _populate_room(
        self,
        placer: _RoomPlacer,
        room: RoomPolygon,
        rpoly: Polygon,
        edges: List[WallEdge],
        strategy: str,
    ) -> None:
        rtype = (room.room_type or "other").lower()
        area = room.area_sqm or (rpoly.area / 1e6)

        if rtype == "living":
            self._place_living(placer, rpoly, edges, area, strategy)
        elif rtype in {"bedroom", "master_bedroom"}:
            self._place_bedroom(placer, rpoly, edges, area, rtype == "master_bedroom", strategy)
        elif rtype == "dining":
            self._place_dining(placer, rpoly, edges, area, strategy)
        elif rtype == "kitchen":
            self._place_kitchen(placer, rpoly, edges, area, strategy)
        elif rtype == "bathroom":
            self._place_bathroom(placer, rpoly, edges, area, strategy)
        elif rtype in {"study", "other", "storage"}:
            self._place_study_or_other(placer, rpoly, edges, area, rtype, strategy)
        elif rtype == "hallway":
            if area >= 3.0 and strategy in {"space_optimization", "family_friendly"}:
                placer.try_place_on_any_edge(edges, "shoe_cabinet", role="secondary")
        # balcony left open by default

    def _place_living(
        self,
        placer: _RoomPlacer,
        rpoly: Polygon,
        edges: List[WallEdge],
        area: float,
        strategy: str,
    ) -> None:
        # Pick sofa size by strategy & room area
        if strategy == "premium_modern" and area >= 18.0:
            sofa_candidates = ["sofa_l", "sofa_3p", "sofa_2p"]
        elif strategy == "modern_minimalist" and area < 14.0:
            sofa_candidates = ["sofa_2p", "sofa_3p"]
        elif area >= 15.0:
            sofa_candidates = ["sofa_3p", "sofa_2p"]
        else:
            sofa_candidates = ["sofa_2p", "sofa_3p"]

        sofa: Optional[FurnitureInstance] = None
        sofa_edge: Optional[WallEdge] = None
        for sid in sofa_candidates:
            for edge in edges:
                sofa = placer.try_place_along_edge(edge, sid, role="primary")
                if sofa is not None:
                    sofa_edge = edge
                    break
            if sofa is not None:
                break

        if sofa is not None and sofa_edge is not None:
            fx, fy = _inward_vector(sofa.rotation)
            rx, ry = _right_vector(sofa.rotation)
            # Coffee table in front of sofa
            ct_dist = sofa.depth / 2.0 + 450.0 + 300.0
            placer.try_place_near(
                "coffee_table",
                sofa.x + fx * ct_dist,
                sofa.y + fy * ct_dist,
                sofa.rotation,
                role="secondary",
            )
            # TV console on opposite edge
            opp_edges = sorted(
                [e for e in edges if e is not sofa_edge],
                key=lambda e: -(e.nx * fx + e.ny * fy),  # facing back toward sofa
            )
            for oe in opp_edges:
                if placer.try_place_along_edge(oe, "tv_console", role="primary") is not None:
                    break

            # Extra items by strategy
            if strategy in {"space_optimization", "family_friendly", "premium_modern"}:
                st_offset = sofa.width / 2.0 + 280.0
                placer.try_place_at(
                    "side_table",
                    sofa.x + rx * st_offset,
                    sofa.y + ry * st_offset,
                    sofa.rotation,
                    role="secondary",
                )
            if strategy == "space_optimization":
                placer.try_place_on_any_edge(
                    edges, "bookcase", role="secondary", avoid_windows=True
                )
            elif strategy == "premium_modern":
                placer.try_place_on_any_edge(
                    edges, "display_cabinet", role="secondary", avoid_windows=True
                )
            elif strategy == "flexible_multifunctional":
                placer.try_place_on_any_edge(edges, "desk", role="secondary")
                # Chair in front of desk
                for item in reversed(placer.items):
                    if item.catalog_id == "desk":
                        dfx, dfy = _inward_vector(item.rotation)
                        placer.try_place_near(
                            "office_chair",
                            item.x + dfx * 600.0,
                            item.y + dfy * 600.0,
                            (item.rotation + 180.0) % 360.0,
                            role="secondary",
                            min_gap_mm=0.0,
                        )
                        break

    def _place_bedroom(
        self,
        placer: _RoomPlacer,
        rpoly: Polygon,
        edges: List[WallEdge],
        area: float,
        is_master: bool,
        strategy: str,
    ) -> None:
        if (is_master or strategy == "premium_modern") and area >= 14.0:
            bed_candidates = ["bed_king", "bed_queen", "bed_double", "bed_single"]
        elif area >= 10.5:
            bed_candidates = ["bed_queen", "bed_double", "bed_single"]
        elif area >= 7.5:
            bed_candidates = ["bed_double", "bed_single"]
        else:
            bed_candidates = ["bed_single"]

        bed: Optional[FurnitureInstance] = None
        for bid in bed_candidates:
            bed = placer.try_place_on_any_edge(edges, bid, role="primary", avoid_windows=True)
            if bed is not None:
                break

        if bed is not None:
            rx, ry = _right_vector(bed.rotation)
            fx, fy = _inward_vector(bed.rotation)
            # Nightstand(s) flanking bed headboard
            head_shift = -(bed.depth / 2.0 - 225.0)
            side_shift = bed.width / 2.0 + 270.0
            placer.try_place_at(
                "nightstand",
                bed.x + rx * side_shift + fx * head_shift,
                bed.y + ry * side_shift + fy * head_shift,
                bed.rotation,
                role="secondary",
                min_gap_mm=0.0,
            )
            if bed.catalog_id != "bed_single" and strategy != "modern_minimalist":
                placer.try_place_at(
                    "nightstand",
                    bed.x - rx * side_shift + fx * head_shift,
                    bed.y - ry * side_shift + fy * head_shift,
                    bed.rotation,
                    role="secondary",
                    min_gap_mm=0.0,
                )

        # Wardrobe
        placer.try_place_on_any_edge(
            edges, "wardrobe", role="primary", avoid_windows=True
        )

        # Strategy-specific secondary items
        if strategy in {"premium_modern", "space_optimization"}:
            placer.try_place_on_any_edge(edges, "vanity_table", role="secondary")
        elif strategy == "flexible_multifunctional":
            desk = placer.try_place_on_any_edge(edges, "desk", role="secondary")
            if desk is not None:
                dfx, dfy = _inward_vector(desk.rotation)
                placer.try_place_near(
                    "office_chair",
                    desk.x + dfx * 600.0,
                    desk.y + dfy * 600.0,
                    (desk.rotation + 180.0) % 360.0,
                    role="secondary",
                    min_gap_mm=0.0,
                )

    def _place_dining(
        self,
        placer: _RoomPlacer,
        rpoly: Polygon,
        edges: List[WallEdge],
        area: float,
        strategy: str,
    ) -> None:
        if strategy == "premium_modern" and area >= 14.0:
            table_candidates = ["dining_table_8p", "dining_table_6p", "dining_table_4p"]
        elif strategy == "family_friendly" and area >= 10.0:
            table_candidates = ["dining_table_6p", "dining_table_4p"]
        elif area >= 7.0:
            table_candidates = ["dining_table_4p", "dining_table_2p"]
        else:
            table_candidates = ["dining_table_2p"]

        c = rpoly.centroid
        bounds = rpoly.bounds
        rot = 0.0 if (bounds[2] - bounds[0]) >= (bounds[3] - bounds[1]) else 90.0

        table: Optional[FurnitureInstance] = None
        for tid in table_candidates:
            table = placer.try_place_near(tid, c.x, c.y, rot, role="primary")
            if table is not None:
                break

        if table is not None:
            rx, ry = _right_vector(table.rotation)
            fx, fy = _inward_vector(table.rotation)
            # Place chairs along the two long sides
            num_per_side = 1 if table.catalog_id == "dining_table_2p" else (
                2 if table.catalog_id == "dining_table_4p" else 3
            )
            spacing = table.width / max(1, num_per_side)
            chair_offset = table.depth / 2.0 + 260.0
            for k in range(num_per_side):
                sx = (k - (num_per_side - 1) / 2.0) * spacing
                # Front side
                placer.try_place_at(
                    "dining_chair",
                    table.x + rx * sx + fx * chair_offset,
                    table.y + ry * sx + fy * chair_offset,
                    (table.rotation + 180.0) % 360.0,
                    role="secondary",
                    min_gap_mm=0.0,
                )
                # Back side
                placer.try_place_at(
                    "dining_chair",
                    table.x + rx * sx - fx * chair_offset,
                    table.y + ry * sx - fy * chair_offset,
                    table.rotation,
                    role="secondary",
                    min_gap_mm=0.0,
                )

        if area >= 14.0 and strategy in {"premium_modern", "family_friendly"}:
            placer.try_place_on_any_edge(edges, "kitchen_island", role="secondary")

    def _place_kitchen(
        self,
        placer: _RoomPlacer,
        rpoly: Polygon,
        edges: List[WallEdge],
        area: float,
        strategy: str,
    ) -> None:
        # Place major appliances/counters along walls
        placer.try_place_on_any_edge(
            edges, "refrigerator", role="primary", avoid_windows=True, min_gap_mm=0.0
        )
        placer.try_place_on_any_edge(
            edges, "kitchen_sink", role="primary", min_gap_mm=0.0
        )
        placer.try_place_on_any_edge(
            edges, "gas_stove", role="primary", min_gap_mm=0.0
        )
        placer.try_place_on_any_edge(
            edges, "kitchen_cabinet", role="secondary", min_gap_mm=0.0
        )
        if area >= 6.0 and strategy in {"space_optimization", "premium_modern", "family_friendly"}:
            placer.try_place_on_any_edge(
                edges, "dishwasher", role="secondary", min_gap_mm=0.0
            )

    def _place_bathroom(
        self,
        placer: _RoomPlacer,
        rpoly: Polygon,
        edges: List[WallEdge],
        area: float,
        strategy: str,
    ) -> None:
        if area >= 5.0 and strategy in {"premium_modern", "family_friendly"}:
            placed_tub = placer.try_place_on_any_edge(
                edges, "bathtub", role="primary", min_gap_mm=10.0
            )
            if placed_tub is None:
                placer.try_place_on_any_edge(edges, "shower", role="primary", min_gap_mm=10.0)
        else:
            placer.try_place_on_any_edge(edges, "shower", role="primary", min_gap_mm=10.0)

        placer.try_place_on_any_edge(edges, "toilet", role="primary", min_gap_mm=10.0)
        placer.try_place_on_any_edge(edges, "basin", role="secondary", min_gap_mm=10.0)

    def _place_study_or_other(
        self,
        placer: _RoomPlacer,
        rpoly: Polygon,
        edges: List[WallEdge],
        area: float,
        rtype: str,
        strategy: str,
    ) -> None:
        if rtype == "storage":
            placer.try_place_on_any_edge(edges, "storage_cabinet", role="primary")
            placer.try_place_on_any_edge(edges, "storage_cabinet", role="secondary")
            return

        desk = placer.try_place_on_any_edge(edges, "desk", role="primary")
        if desk is not None:
            fx, fy = _inward_vector(desk.rotation)
            placer.try_place_near(
                "office_chair",
                desk.x + fx * 600.0,
                desk.y + fy * 600.0,
                (desk.rotation + 180.0) % 360.0,
                role="secondary",
                min_gap_mm=0.0,
            )
        placer.try_place_on_any_edge(
            edges, "bookcase", role="secondary", avoid_windows=True
        )
        if strategy == "space_optimization" and area >= 6.0:
            placer.try_place_on_any_edge(
                edges, "storage_cabinet", role="secondary", avoid_windows=True
            )

    def _repair_layout(
        self,
        floor_plan: FloorPlanData,
        rooms: List[RoomPolygon],
        items: List[FurnitureInstance],
    ) -> List[FurnitureInstance]:
        """Run LayoutValidator and remove any item that still causes a hard error."""
        rules = ClearanceRules()
        current = list(items)
        for _ in range(4):
            report = validate_layout(floor_plan, rooms, current, rules)
            error_ids = [
                fid
                for issue in report.issues
                if issue.severity == "error"
                for fid in issue.furniture_ids
            ]
            if not error_ids:
                break
            # Drop the last offending item first (typically secondary items placed later)
            drop_id = error_ids[-1]
            current = [it for it in current if it.id != drop_id]
        return current


class LLMLayoutAdapter:
    """Optional OpenAI / Gemini adapter that parses JSON placements and repairs via Shapely."""

    def __init__(self, provider: str, api_key: str) -> None:
        self.provider = provider.lower().strip()
        self.api_key = api_key.strip()

    def generate(self, req: AiGenerateRequest) -> List[LayoutVersion]:
        deterministic = DeterministicLayoutEngine()
        base_versions = deterministic.generate(req)
        if not self.api_key:
            return base_versions

        try:
            prompt = self._build_prompt(req)
            if self.provider == "openai":
                raw_json = self._call_openai(prompt)
            elif self.provider == "gemini":
                raw_json = self._call_gemini(prompt)
            else:
                return base_versions

            parsed = json.loads(raw_json)
            proposals = parsed.get("proposals", [])
            if not isinstance(proposals, list) or not proposals:
                return base_versions

            now = datetime.now(timezone.utc).isoformat()
            out: List[LayoutVersion] = []
            for idx, prop in enumerate(proposals[:5]):
                items: List[FurnitureInstance] = []
                for p in prop.get("furniture", []):
                    inst = _make_instance(
                        catalog_id=str(p.get("catalog_id", "")),
                        x=float(p.get("x", 0.0)),
                        y=float(p.get("y", 0.0)),
                        rotation=float(p.get("rotation", 0.0)),
                        room_id=str(p.get("room_id", "")),
                        theme_id=req.theme_id,
                    )
                    if inst is not None:
                        items.append(inst)
                repaired = deterministic._repair_layout(req.floor_plan, req.rooms, items)
                if not repaired and idx < len(base_versions):
                    repaired = base_versions[idx].furniture
                out.append(
                    LayoutVersion(
                        id=f"ver-{uuid.uuid4().hex[:8]}",
                        name=str(prop.get("name", f"LLM 方案 {idx + 1}")),
                        strategy=str(prop.get("strategy", "ai_llm")),
                        theme_id=req.theme_id,
                        furniture=repaired,
                        overridden_issue_ids=[],
                        created_at=now,
                        updated_at=now,
                        notes=str(prop.get("notes", "LLM 生成並經 Shapely 幾何防碰撞修正")),
                    )
                )
            return out or base_versions
        except Exception:
            return base_versions

    def _build_prompt(self, req: AiGenerateRequest) -> str:
        rooms_summary = [
            {
                "id": r.id,
                "name": r.name,
                "room_type": r.room_type,
                "area_sqm": r.area_sqm,
                "polygon": r.polygon[:8],
            }
            for r in req.rooms
        ]
        return (
            "Generate 3 interior furniture layout proposals in JSON: "
            '{"proposals":[{"name":"...","strategy":"...","notes":"...",'
            '"furniture":[{"catalog_id":"...","room_id":"...","x":0,"y":0,"rotation":0}]}]}. '
            f"Theme: {req.theme_id}. Rooms (mm): {json.dumps(rooms_summary, ensure_ascii=False)}"
        )

    def _call_openai(self, prompt: str) -> str:
        body = json.dumps(
            {
                "model": "gpt-4o-mini",
                "response_format": {"type": "json_object"},
                "messages": [{"role": "user", "content": prompt}],
                "temperature": 0.4,
            }
        ).encode("utf-8")
        request = urllib.request.Request(
            "https://api.openai.com/v1/chat/completions",
            data=body,
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {self.api_key}",
            },
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=20) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return data["choices"][0]["message"]["content"]

    def _call_gemini(self, prompt: str) -> str:
        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"gemini-2.5-flash:generateContent?key={self.api_key}"
        )
        body = json.dumps(
            {
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"responseMimeType": "application/json"},
            }
        ).encode("utf-8")
        request = urllib.request.Request(
            url,
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=20) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return data["candidates"][0]["content"]["parts"][0]["text"]


def generate_ai_layouts(req: AiGenerateRequest) -> List[LayoutVersion]:
    """Entry point for AI layout generation (deterministic or optional LLM + repair)."""
    if req.llm_provider and req.llm_api_key:
        return LLMLayoutAdapter(req.llm_provider, req.llm_api_key).generate(req)
    return DeterministicLayoutEngine().generate(req)
