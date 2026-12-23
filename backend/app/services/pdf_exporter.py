"""ReportLab vector PDF exporter with exact engineering scale and Traditional Chinese support."""

from __future__ import annotations

import io
import math
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from reportlab.lib import colors
from reportlab.lib.pagesizes import A3, A4, landscape, portrait
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

from app.models.furniture import FurnitureInstance
from app.models.layout import LayoutVersion
from app.models.project import PdfExportOptions, ProjectData
from app.services.layout_validator import DISCLAIMER, column_polygon

MM_TO_PT = 72.0 / 25.4
_REGISTERED_FONT: Optional[str] = None


def _get_cjk_font() -> str:
    """Register a Windows Traditional Chinese font via TTFont, with safe fallback."""
    global _REGISTERED_FONT
    if _REGISTERED_FONT is not None:
        return _REGISTERED_FONT

    candidates = [
        ("MSJhengHei", r"C:\Windows\Fonts\msjh.ttc", 0),
        ("MSYaHei", r"C:\Windows\Fonts\msyh.ttc", 0),
        ("MingLiU", r"C:\Windows\Fonts\mingliu.ttc", 0),
        ("SimSun", r"C:\Windows\Fonts\simsun.ttc", 0),
    ]
    for font_name, font_path, sub_idx in candidates:
        if Path(font_path).exists():
            try:
                pdfmetrics.registerFont(
                    TTFont(font_name, font_path, subfontIndex=sub_idx)
                )
                _REGISTERED_FONT = font_name
                return font_name
            except Exception:
                continue

    _REGISTERED_FONT = "Helvetica"
    return "Helvetica"


def _resolve_pagesize(options: PdfExportOptions) -> Tuple[float, float]:
    if options.paper_size == "A4":
        base = A4
    elif options.paper_size == "A3":
        base = A3
    else:
        w_mm = options.custom_width_mm or 420.0
        h_mm = options.custom_height_mm or 297.0
        base = (w_mm * MM_TO_PT, h_mm * MM_TO_PT)

    return landscape(base) if options.orientation == "landscape" else portrait(base)


def _hex_to_rl(hex_str: str, bw: bool, fallback: colors.Color) -> colors.Color:
    if bw:
        return colors.Color(0.25, 0.25, 0.25)
    try:
        return colors.HexColor(hex_str)
    except Exception:
        return fallback


def _choose_scale(
    bounds_w_mm: float,
    bounds_h_mm: float,
    viewport_w_pt: float,
    viewport_h_pt: float,
    requested_scale: str,
) -> float:
    """Return scale denominator S (for 1:S)."""
    if requested_scale != "auto" and ":" in requested_scale:
        try:
            return float(requested_scale.split(":")[1])
        except ValueError:
            pass

    if bounds_w_mm <= 0 or bounds_h_mm <= 0:
        return 100.0

    vp_w_mm = viewport_w_pt / MM_TO_PT
    vp_h_mm = viewport_h_pt / MM_TO_PT
    min_s = max(bounds_w_mm / max(vp_w_mm, 1.0), bounds_h_mm / max(vp_h_mm, 1.0)) * 1.08

    for standard in (50.0, 75.0, 100.0, 125.0, 150.0, 200.0, 250.0, 300.0, 500.0):
        if standard >= min_s:
            return standard
    return math.ceil(min_s / 50.0) * 50.0


def export_layout_to_pdf(
    project: ProjectData,
    version: LayoutVersion,
    options: Optional[PdfExportOptions] = None,
) -> bytes:
    """Render an architectural vector PDF at exact engineering scale."""
    options = options or PdfExportOptions()
    bw = options.color_mode == "bw"
    font_name = _get_cjk_font()

    page_w, page_h = _resolve_pagesize(options)
    margin = 14.0 * MM_TO_PT
    sidebar_w = 66.0 * MM_TO_PT if (options.show_legend or True) else 0.0
    title_h = 22.0 * MM_TO_PT

    vp_x = margin
    vp_y = margin + title_h + 4.0 * MM_TO_PT
    vp_w = max(page_w - 2 * margin - sidebar_w - 4.0 * MM_TO_PT, 60.0 * MM_TO_PT)
    vp_h = max(page_h - 2 * margin - title_h - 8.0 * MM_TO_PT, 60.0 * MM_TO_PT)

    bounds = project.base_plan.bounds_mm
    plan_w = max(bounds.width, 1000.0)
    plan_h = max(bounds.height, 1000.0)

    scale_denom = _choose_scale(plan_w, plan_h, vp_w, vp_h, options.scale)
    mm_to_paper_pt = (1.0 / scale_denom) * MM_TO_PT

    # Center plan inside viewport
    drawn_w = plan_w * mm_to_paper_pt
    drawn_h = plan_h * mm_to_paper_pt
    origin_x = vp_x + (vp_w - drawn_w) / 2.0 - bounds.min_x * mm_to_paper_pt
    origin_y = vp_y + (vp_h - drawn_h) / 2.0 - bounds.min_y * mm_to_paper_pt

    def to_pt(x_mm: float, y_mm: float) -> Tuple[float, float]:
        return (origin_x + x_mm * mm_to_paper_pt, origin_y + y_mm * mm_to_paper_pt)

    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(page_w, page_h))
    c.setTitle(options.title or project.name)

    # Outer border & viewport frame
    c.setStrokeColor(colors.black if bw else colors.HexColor("#334155"))
    c.setLineWidth(1.0)
    c.rect(margin, margin, page_w - 2 * margin, page_h - 2 * margin)

    # Clip to drawing viewport
    c.saveState()
    clip_path = c.beginPath()
    clip_path.rect(vp_x, vp_y, vp_w, vp_h)
    c.clipPath(clip_path, stroke=1, fill=0)

    # 1. Rooms
    rooms = version.rooms_override or project.rooms
    for room in rooms:
        if len(room.polygon) < 3:
            continue
        p = c.beginPath()
        x0, y0 = to_pt(room.polygon[0][0], room.polygon[0][1])
        p.moveTo(x0, y0)
        for pt in room.polygon[1:]:
            px, py = to_pt(pt[0], pt[1])
            p.lineTo(px, py)
        p.close()
        c.setFillColor(
            colors.Color(0.97, 0.97, 0.97) if bw else colors.HexColor("#F8FAFC")
        )
        c.setStrokeColor(colors.Color(0.8, 0.8, 0.8) if bw else colors.HexColor("#CBD5E1"))
        c.setLineWidth(0.4)
        c.drawPath(p, stroke=1, fill=1)

        if options.show_room_labels:
            cx = sum(pt[0] for pt in room.polygon) / len(room.polygon)
            cy = sum(pt[1] for pt in room.polygon) / len(room.polygon)
            px, py = to_pt(cx, cy)
            c.setFont(font_name, 7)
            c.setFillColor(colors.Color(0.3, 0.3, 0.3) if bw else colors.HexColor("#475569"))
            c.drawCentredString(px, py, f"{room.name} ({room.area_sqm:.1f}m²)")

    # 2. Walls
    c.setStrokeColor(colors.black if bw else colors.HexColor("#0F172A"))
    c.setLineWidth(1.6)
    for seg in project.base_plan.wall_segments:
        if len(seg) >= 4:
            x1, y1 = to_pt(seg[0], seg[1])
            x2, y2 = to_pt(seg[2], seg[3])
            c.line(x1, y1, x2, y2)

    # 3. Columns
    c.setFillColor(colors.Color(0.3, 0.3, 0.3) if bw else colors.HexColor("#334155"))
    c.setStrokeColor(colors.black)
    c.setLineWidth(0.6)
    for raw_col in project.base_plan.columns:
        cp = column_polygon(raw_col)
        if cp is None:
            continue
        coords = list(cp.exterior.coords)
        p = c.beginPath()
        x0, y0 = to_pt(coords[0][0], coords[0][1])
        p.moveTo(x0, y0)
        for pt in coords[1:]:
            px, py = to_pt(pt[0], pt[1])
            p.lineTo(px, py)
        p.close()
        c.drawPath(p, stroke=1, fill=1)

    # 4. Windows
    c.setStrokeColor(colors.Color(0.4, 0.4, 0.4) if bw else colors.HexColor("#0284C7"))
    c.setLineWidth(1.2)
    for win in project.base_plan.windows:
        x1, y1 = to_pt(win.x1, win.y1)
        x2, y2 = to_pt(win.x2, win.y2)
        c.line(x1, y1, x2, y2)

    # 5. Doors (swing arc + leaf)
    c.setStrokeColor(colors.Color(0.3, 0.3, 0.3) if bw else colors.HexColor("#B45309"))
    c.setLineWidth(0.7)
    for door in project.base_plan.doors:
        hx = door.hinge_x if (door.hinge_x or door.hinge_y) else door.x
        hy = door.hinge_y if (door.hinge_x or door.hinge_y) else door.y
        px, py = to_pt(hx, hy)
        r_pt = max(door.width_mm, 600.0) * mm_to_paper_pt
        sweep = (door.end_angle_deg - door.start_angle_deg) % 360.0
        if sweep < 1.0:
            sweep = door.swing_angle_deg or 90.0
        c.arc(px - r_pt, py - r_pt, px + r_pt, py + r_pt, door.start_angle_deg, sweep)
        ang = math.radians(door.end_angle_deg)
        c.line(px, py, px + r_pt * math.cos(ang), py + r_pt * math.sin(ang))

    # 6. Furniture CAD symbols at exact engineering scale
    for item in version.furniture:
        _draw_furniture_pdf(c, item, to_pt, mm_to_paper_pt, bw, font_name, options.show_dimensions)

    c.restoreState()

    # Sidebar: Room Area Table & Furniture Legend
    sb_x = vp_x + vp_w + 4.0 * MM_TO_PT
    sb_y_top = vp_y + vp_h
    c.setStrokeColor(colors.black if bw else colors.HexColor("#CBD5E1"))
    c.setLineWidth(0.6)
    c.rect(sb_x, vp_y, sidebar_w, vp_h)

    cur_y = sb_y_top - 5.0 * MM_TO_PT
    c.setFont(font_name, 8)
    c.setFillColor(colors.black)
    c.drawString(sb_x + 3.0 * MM_TO_PT, cur_y, "空間面積表 (Room Areas)")
    cur_y -= 4.5 * MM_TO_PT
    c.setFont(font_name, 6.5)
    for room in rooms[:10]:
        if cur_y < vp_y + 30.0 * MM_TO_PT:
            break
        c.drawString(sb_x + 3.0 * MM_TO_PT, cur_y, f"• {room.name}: {room.area_sqm:.1f} m²")
        cur_y -= 3.8 * MM_TO_PT

    if options.show_legend and cur_y > vp_y + 18.0 * MM_TO_PT:
        cur_y -= 3.0 * MM_TO_PT
        c.setFont(font_name, 8)
        c.drawString(sb_x + 3.0 * MM_TO_PT, cur_y, "家具圖例 (Legend)")
        cur_y -= 4.5 * MM_TO_PT

        counts: Dict[str, Tuple[str, FurnitureInstance]] = {}
        for item in version.furniture:
            key = f"{item.name} ({int(item.width)}x{int(item.depth)})"
            if key not in counts:
                counts[key] = (key, item)
        freq: Dict[str, int] = {}
        for item in version.furniture:
            key = f"{item.name} ({int(item.width)}x{int(item.depth)})"
            freq[key] = freq.get(key, 0) + 1

        c.setFont(font_name, 6.2)
        for key, (_, sample) in list(counts.items())[:18]:
            if cur_y < vp_y + 5.0 * MM_TO_PT:
                break
            c.setFillColor(_hex_to_rl(sample.fill_color, bw, colors.lightgrey))
            c.setStrokeColor(_hex_to_rl(sample.color, bw, colors.black))
            c.rect(sb_x + 3.0 * MM_TO_PT, cur_y - 0.5, 3.0 * MM_TO_PT, 2.5 * MM_TO_PT, stroke=1, fill=1)
            c.setFillColor(colors.black)
            c.drawString(sb_x + 7.5 * MM_TO_PT, cur_y, f"{key} ×{freq[key]}")
            cur_y -= 3.8 * MM_TO_PT

    # Title block & Graphic Scale Bar
    tb_y = margin
    tb_w = page_w - 2 * margin
    c.setStrokeColor(colors.black if bw else colors.HexColor("#334155"))
    c.setLineWidth(0.8)
    c.rect(margin, tb_y, tb_w, title_h)

    c.setFont(font_name, 10)
    c.setFillColor(colors.black)
    c.drawString(margin + 4.0 * MM_TO_PT, tb_y + title_h - 6.5 * MM_TO_PT, f"{options.title or project.name} — {version.name}")

    c.setFont(font_name, 7)
    c.setFillColor(colors.Color(0.3, 0.3, 0.3) if bw else colors.HexColor("#475569"))
    c.drawString(
        margin + 4.0 * MM_TO_PT,
        tb_y + title_h - 12.0 * MM_TO_PT,
        f"比例尺 Scale: 1:{int(scale_denom)}   |   檔案: {project.base_plan.filename}   |   {DISCLAIMER}",
    )

    # Graphic scale bar (0 - 1m - 2m)
    bar_x = margin + 4.0 * MM_TO_PT
    bar_y = tb_y + 3.5 * MM_TO_PT
    one_m_pt = 1000.0 * mm_to_paper_pt
    if one_m_pt * 2.0 < tb_w * 0.45:
        c.setFillColor(colors.black)
        c.rect(bar_x, bar_y, one_m_pt, 2.0 * MM_TO_PT, stroke=1, fill=1)
        c.setFillColor(colors.white)
        c.rect(bar_x + one_m_pt, bar_y, one_m_pt, 2.0 * MM_TO_PT, stroke=1, fill=1)
        c.setFillColor(colors.black)
        c.setFont(font_name, 6)
        c.drawString(bar_x, bar_y + 2.8 * MM_TO_PT, "0m")
        c.drawString(bar_x + one_m_pt - 2.0, bar_y + 2.8 * MM_TO_PT, "1m")
        c.drawString(bar_x + 2.0 * one_m_pt - 2.0, bar_y + 2.8 * MM_TO_PT, "2m")

    c.showPage()
    c.save()
    return buf.getvalue()


def _draw_furniture_pdf(
    c: canvas.Canvas,
    item: FurnitureInstance,
    to_pt,
    mm_to_paper_pt: float,
    bw: bool,
    font_name: str,
    show_dimensions: bool,
) -> None:
    px, py = to_pt(item.x, item.y)
    w_pt = item.width * mm_to_paper_pt
    d_pt = item.depth * mm_to_paper_pt

    c.saveState()
    c.translate(px, py)
    c.rotate(item.rotation)

    fill_col = (
        colors.Color(0.92, 0.92, 0.92)
        if bw
        else _hex_to_rl(item.fill_color, False, colors.lightgrey)
    )
    stroke_col = (
        colors.black if bw else _hex_to_rl(item.color, False, colors.darkgrey)
    )
    c.setFillColor(fill_col)
    c.setStrokeColor(stroke_col)
    c.setLineWidth(0.6)
    c.rect(-w_pt / 2.0, -d_pt / 2.0, w_pt, d_pt, stroke=1, fill=1)

    # Subtle CAD symbol details
    cid = item.catalog_id
    if cid.startswith("sofa"):
        c.line(-w_pt / 2.0, d_pt * 0.25, w_pt / 2.0, d_pt * 0.25)
    elif cid.startswith("bed"):
        c.line(-w_pt / 2.0, d_pt * 0.28, w_pt / 2.0, d_pt * 0.28)
    elif cid in {"toilet", "basin"}:
        c.circle(0, 0, min(w_pt, d_pt) * 0.28, stroke=1, fill=0)

    # Label
    font_sz = max(4.0, min(7.0, min(w_pt, d_pt) * 0.28))
    c.setFont(font_name, font_sz)
    c.setFillColor(colors.black)
    label = item.name if not show_dimensions else f"{item.name}"
    c.drawCentredString(0, -font_sz * 0.35, label)

    c.restoreState()
