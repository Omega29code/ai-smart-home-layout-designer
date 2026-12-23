import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Circle,
  Group,
  Layer,
  Line,
  Rect,
  Shape,
  Stage,
  Text,
  Transformer,
} from 'react-konva';
import type Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { FURNITURE_CATALOG } from '../data/furnitureCatalog';
import { DESIGN_THEMES } from '../data/designThemes';
import { getActiveVersion, useProjectStore } from '../store/useProjectStore';
import type { FurnitureInstance, RoomPolygon } from '../types';
import { FurnitureSymbol } from './FurnitureSymbol';

export interface CadPoint {
  x: number;
  y: number;
}

export interface CadCanvasProps {
  onCursorMove?: (coords: CadPoint | null) => void;
  onZoomChange?: (zoomPct: number) => void;
  onCalibrateComplete?: (p1: CadPoint, p2: CadPoint, distanceMm: number) => void;
  focusTarget?: { x: number; y: number; ts?: number } | null;
  fitTrigger?: number;
}

function computePolygonMetrics(polygon: [number, number][]): {
  area_sqm: number;
  perimeter_m: number;
  wall_lengths: number[];
} {
  if (polygon.length < 3) {
    return { area_sqm: 0, perimeter_m: 0, wall_lengths: [] };
  }
  let area2 = 0;
  let perimMm = 0;
  const wallLengths: number[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const [x1, y1] = polygon[i];
    const [x2, y2] = polygon[(i + 1) % polygon.length];
    area2 += x1 * y2 - x2 * y1;
    const lenMm = Math.hypot(x2 - x1, y2 - y1);
    perimMm += lenMm;
    wallLengths.push(Math.round(lenMm));
  }
  return {
    area_sqm: Math.round((Math.abs(area2) / 2 / 1_000_000) * 100) / 100,
    perimeter_m: Math.round((perimMm / 1000) * 100) / 100,
    wall_lengths: wallLengths,
  };
}

const ACI_COLOR_MAP: Record<number, string> = {
  1: '#EF4444',
  2: '#EAB308',
  3: '#22C55E',
  4: '#06B6D4',
  5: '#3B82F6',
  6: '#D946EF',
  7: '#1E293B',
  8: '#64748B',
  9: '#94A3B8',
};

function toCssColor(val: unknown, fallback: string): string {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return ACI_COLOR_MAP[Math.abs(Math.round(val))] ?? fallback;
  }
  return fallback;
}

function resolveCadStrokeColor(rawColor: unknown, isDark: boolean): string {
  const fallback = isDark ? '#CBD5E1' : '#1E293B';
  const normalized = toCssColor(rawColor, fallback);
  const c = normalized.toLowerCase();
  if (!isDark && (c === '#ffffff' || c === '#fff' || c === 'white' || c === '#f8fafc')) {
    return '#1E293B';
  }
  if (isDark && (c === '#000000' || c === '#000' || c === 'black' || c === '#0f172a')) {
    return '#E2E8F0';
  }
  return normalized;
}

const ROTATION_SNAPS_15 = Array.from({ length: 24 }, (_, i) => i * 15);

function cleanCadText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\\P/g, ' ')
    .replace(/\\~/g, ' ')
    .replace(/\\[pPfFhHwWcCaAtTqQ][^;]*;/g, '')
    .replace(/\\[LlOoKk~]/g, '')
    .replace(/[{}]/g, '')
    .replace(/%%[cC]/g, 'Ø')
    .replace(/%%[dD]/g, '°')
    .replace(/%%[pP]/g, '±')
    .replace(/%%[uU]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

interface SnapGuide {
  type: 'line' | 'corner';
  x1: number;
  y1: number;
  x2?: number;
  y2?: number;
}

interface SnapGeometryIndex {
  verticalWalls: { x: number; minY: number; maxY: number }[];
  horizontalWalls: { y: number; minX: number; maxX: number }[];
  angledWalls: [number, number, number, number][];
  corners: [number, number][];
}

function getRotatedBoxInfo(
  cx: number,
  cy: number,
  width: number,
  depth: number,
  rotationDeg: number
): {
  corners: [number, number][];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = width / 2;
  const hd = depth / 2;
  const locals: [number, number][] = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const corners: [number, number][] = locals.map(([lx, ly]) => {
    const wx = cx + lx * cos - ly * sin;
    const wy = cy + lx * sin + ly * cos;
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wy < minY) minY = wy;
    if (wy > maxY) maxY = wy;
    return [wx, wy];
  });
  return { corners, minX, maxX, minY, maxY };
}

export const CadCanvas: React.FC<CadCanvasProps> = ({
  onCursorMove,
  onZoomChange,
  onCalibrateComplete,
  focusTarget,
  fitTrigger,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const transformerRef = useRef<Konva.Transformer | null>(null);
  const furnitureNodeMap = useRef<Map<string, Konva.Group>>(new Map());

  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 800,
    height: 600,
  });

  // Stage view transform: screen = world * scale + pos
  const [view, setView] = useState<{ x: number; y: number; scale: number }>({
    x: 400,
    y: 300,
    scale: 0.05,
  });
  const fitScaleRef = useRef<number>(0.05);

  // Interaction states
  const [spacePressed, setSpacePressed] = useState(false);
  const [shiftPressed, setShiftPressed] = useState(false);
  const [altPressed, setAltPressed] = useState(false);
  const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([]);
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ clientX: number; clientY: number; stageX: number; stageY: number } | null>(null);

  const [marquee, setMarquee] = useState<{
    startX: number;
    startY: number;
    endX: number;
    endY: number;
  } | null>(null);
  const [cleanMarquee, setCleanMarquee] = useState<{
    startX: number;
    startY: number;
    endX: number;
    endY: number;
  } | null>(null);

  const [drawVertices, setDrawVertices] = useState<[number, number][]>([]);
  const [cursorCad, setCursorCad] = useState<CadPoint | null>(null);
  const [calibrateP1, setCalibrateP1] = useState<CadPoint | null>(null);

  // Store state
  const workspaceTheme = useProjectStore((s) => s.workspaceTheme);
  const project = useProjectStore((s) => s.project);
  const selectedIds = useProjectStore((s) => s.selectedIds);
  const selectedRoomId = useProjectStore((s) => s.selectedRoomId);
  const toolMode = useProjectStore((s) => s.toolMode);
  const gridEnabled = useProjectStore((s) => s.gridEnabled);
  const snapEnabled = useProjectStore((s) => s.snapEnabled);
  const cadSnapEnabled = useProjectStore((s) => s.cadSnapEnabled);
  const gridSizeMm = useProjectStore((s) => s.gridSizeMm);
  const showDimensions = useProjectStore((s) => s.showDimensions);
  const showRoomOverlays = useProjectStore((s) => s.showRoomOverlays);
  const showValidation = useProjectStore((s) => s.showValidation);
  const validationReport = useProjectStore((s) => s.validationReport);
  const cadCleanFilter = useProjectStore((s) => s.cadCleanFilter);
  const cadCleanHistory = useProjectStore((s) => s.cadCleanHistory);
  const lastCleanCount = useProjectStore((s) => s.lastCleanCount);
  const customCatalog = useProjectStore((s) => s.customCatalog);

  const setSelectedIds = useProjectStore((s) => s.setSelectedIds);
  const setSelectedRoomId = useProjectStore((s) => s.setSelectedRoomId);
  const setToolMode = useProjectStore((s) => s.setToolMode);
  const setCadCleanFilter = useProjectStore((s) => s.setCadCleanFilter);
  const deleteCadEntityAtPoint = useProjectStore((s) => s.deleteCadEntityAtPoint);
  const deleteCadEntitiesInBox = useProjectStore((s) => s.deleteCadEntitiesInBox);
  const undoCadClean = useProjectStore((s) => s.undoCadClean);
  const addFurniture = useProjectStore((s) => s.addFurniture);
  const updateFurniture = useProjectStore((s) => s.updateFurniture);
  const deleteSelected = useProjectStore((s) => s.deleteSelected);
  const addRoom = useProjectStore((s) => s.addRoom);
  const updateRoom = useProjectStore((s) => s.updateRoom);

  const isDark = workspaceTheme === 'dark';
  const activeVersion = useMemo(() => getActiveVersion(project), [project]);
  const furnitureList: FurnitureInstance[] = activeVersion?.furniture ?? [];
  const activeTheme = activeVersion ? DESIGN_THEMES[activeVersion.theme_id] : undefined;

  const snapValue = useCallback(
    (val: number) => {
      if (!snapEnabled) return Math.round(val);
      return Math.round(val / gridSizeMm) * gridSizeMm;
    },
    [snapEnabled, gridSizeMm]
  );

  // Build spatial index of CAD walls, columns, room edges, and corners for flush snapping
  const snapGeometry = useMemo<SnapGeometryIndex>(() => {
    const verticalWalls: { x: number; minY: number; maxY: number }[] = [];
    const horizontalWalls: { y: number; minX: number; maxX: number }[] = [];
    const angledWalls: [number, number, number, number][] = [];
    const cornerMap = new Map<string, [number, number]>();

    const addCorner = (x: number, y: number) => {
      const key = `${Math.round(x / 2)}_${Math.round(y / 2)}`;
      if (!cornerMap.has(key)) {
        cornerMap.set(key, [x, y]);
      }
    };

    const addSegment = (x1: number, y1: number, x2: number, y2: number) => {
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (len < 5) return;
      addCorner(x1, y1);
      addCorner(x2, y2);
      if (Math.abs(x1 - x2) < 2) {
        verticalWalls.push({
          x: (x1 + x2) / 2,
          minY: Math.min(y1, y2),
          maxY: Math.max(y1, y2),
        });
      } else if (Math.abs(y1 - y2) < 2) {
        horizontalWalls.push({
          y: (y1 + y2) / 2,
          minX: Math.min(x1, x2),
          maxX: Math.max(x1, x2),
        });
      } else {
        angledWalls.push([x1, y1, x2, y2]);
      }
    };

    const bp = project?.base_plan;
    let segCount = 0;
    const MAX_SEGMENTS = 3500;

    if (bp) {
      for (const seg of bp.wall_segments || []) {
        if (!Array.isArray(seg) || seg.length < 4) continue;
        if (segCount++ >= MAX_SEGMENTS) break;
        addSegment(seg[0], seg[1], seg[2], seg[3]);
      }

      for (const col of bp.columns || []) {
        if (!Array.isArray(col) || col.length === 0) continue;
        if (col.length === 4 && typeof col[0] === 'number') {
          const [cx1, cy1, cx2, cy2] = col as [number, number, number, number];
          if (segCount + 4 > MAX_SEGMENTS) break;
          segCount += 4;
          addSegment(cx1, cy1, cx2, cy1);
          addSegment(cx2, cy1, cx2, cy2);
          addSegment(cx2, cy2, cx1, cy2);
          addSegment(cx1, cy2, cx1, cy1);
        } else if (Array.isArray(col[0])) {
          const pts = col as [number, number][];
          for (let i = 0; i < pts.length; i++) {
            if (segCount++ >= MAX_SEGMENTS) break;
            const p1 = pts[i];
            const p2 = pts[(i + 1) % pts.length];
            if (Array.isArray(p1) && Array.isArray(p2)) {
              addSegment(p1[0], p1[1], p2[0], p2[1]);
            }
          }
        }
      }

      const snapTypes = new Set([
        'exterior_wall',
        'interior_wall',
        'column',
        'window',
        'door',
        'other',
      ]);
      const groups = bp.entity_groups_by_layer || {};
      for (const layer of bp.layers || []) {
        if (!layer.visible || !snapTypes.has(layer.element_type)) continue;
        const g = groups[layer.name];
        if (!g) continue;
        for (const [x1, y1, x2, y2] of g.lines || []) {
          if (segCount++ >= MAX_SEGMENTS) break;
          addSegment(x1, y1, x2, y2);
        }
        for (const poly of g.polylines || []) {
          for (let i = 0; i < poly.length - 1; i++) {
            if (segCount++ >= MAX_SEGMENTS) break;
            addSegment(poly[i][0], poly[i][1], poly[i + 1][0], poly[i + 1][1]);
          }
        }
      }
    }

    for (const room of project?.rooms || []) {
      const pts = room.polygon;
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[(i + 1) % pts.length];
        addSegment(x1, y1, x2, y2);
      }
    }

    return {
      verticalWalls,
      horizontalWalls,
      angledWalls,
      corners: Array.from(cornerMap.values()),
    };
  }, [project?.base_plan, project?.rooms]);

  const snapPointToCad = useCallback(
    (rawX: number, rawY: number, bypassAlt = false): { x: number; y: number; guides: SnapGuide[] } => {
      if (bypassAlt || altPressed) {
        return { x: Math.round(rawX), y: Math.round(rawY), guides: [] };
      }
      const thresholdMm = Math.max(40, Math.min(220, 14 / view.scale));
      if (cadSnapEnabled) {
        let bestDist = thresholdMm;
        let bestCorner: [number, number] | null = null;
        for (let i = 0; i < snapGeometry.corners.length; i++) {
          const [cx, cy] = snapGeometry.corners[i];
          const d = Math.hypot(cx - rawX, cy - rawY);
          if (d < bestDist) {
            bestDist = d;
            bestCorner = [cx, cy];
          }
        }
        if (bestCorner) {
          return {
            x: Math.round(bestCorner[0]),
            y: Math.round(bestCorner[1]),
            guides: [{ type: 'corner', x1: bestCorner[0], y1: bestCorner[1] }],
          };
        }

        let snappedX: number | null = null;
        let bestDx = thresholdMm;
        let vGuide: SnapGuide | null = null;
        for (const w of snapGeometry.verticalWalls) {
          if (rawY < w.minY - 300 || rawY > w.maxY + 300) continue;
          const dx = Math.abs(w.x - rawX);
          if (dx < bestDx) {
            bestDx = dx;
            snappedX = w.x;
            vGuide = { type: 'line', x1: w.x, y1: Math.min(w.minY, rawY), x2: w.x, y2: Math.max(w.maxY, rawY) };
          }
        }

        let snappedY: number | null = null;
        let bestDy = thresholdMm;
        let hGuide: SnapGuide | null = null;
        for (const w of snapGeometry.horizontalWalls) {
          if (rawX < w.minX - 300 || rawX > w.maxX + 300) continue;
          const dy = Math.abs(w.y - rawY);
          if (dy < bestDy) {
            bestDy = dy;
            snappedY = w.y;
            hGuide = { type: 'line', x1: Math.min(w.minX, rawX), y1: w.y, x2: Math.max(w.maxX, rawX), y2: w.y };
          }
        }

        if (snappedX !== null || snappedY !== null) {
          const guides: SnapGuide[] = [];
          if (vGuide) guides.push(vGuide);
          if (hGuide) guides.push(hGuide);
          return {
            x: Math.round(snappedX ?? snapValue(rawX)),
            y: Math.round(snappedY ?? snapValue(rawY)),
            guides,
          };
        }
      }
      return { x: snapValue(rawX), y: snapValue(rawY), guides: [] };
    },
    [altPressed, cadSnapEnabled, snapGeometry, snapValue, view.scale]
  );

  const snapFurnitureToCad = useCallback(
    (
      cx: number,
      cy: number,
      width: number,
      depth: number,
      rotationDeg: number,
      excludeId?: string,
      bypassAlt = false
    ): { x: number; y: number; guides: SnapGuide[] } => {
      if (bypassAlt || altPressed) {
        return { x: Math.round(cx), y: Math.round(cy), guides: [] };
      }

      const thresholdMm = Math.max(40, Math.min(220, 14 / view.scale));
      const box = getRotatedBoxInfo(cx, cy, width, depth, rotationDeg);

      if (cadSnapEnabled) {
        // 1. Corner-to-corner snap (CAD corners + other furniture corners)
        let bestCornerDist = thresholdMm;
        let bestShift: [number, number] | null = null;
        let bestCornerPt: [number, number] | null = null;

        for (let ci = 0; ci < box.corners.length; ci++) {
          const [fx, fy] = box.corners[ci];
          for (let i = 0; i < snapGeometry.corners.length; i++) {
            const [tx, ty] = snapGeometry.corners[i];
            const d = Math.hypot(tx - fx, ty - fy);
            if (d < bestCornerDist) {
              bestCornerDist = d;
              bestShift = [tx - fx, ty - fy];
              bestCornerPt = [tx, ty];
            }
          }
        }

        if (bestShift && bestCornerPt) {
          return {
            x: Math.round(cx + bestShift[0]),
            y: Math.round(cy + bestShift[1]),
            guides: [{ type: 'corner', x1: bestCornerPt[0], y1: bestCornerPt[1] }],
          };
        }

        // 2. Independent X & Y flush edge-to-wall / edge-to-furniture snap
        let bestDx = thresholdMm;
        let shiftX: number | null = null;
        let vGuide: SnapGuide | null = null;

        const checkXEdge = (targetX: number, minY: number, maxY: number) => {
          if (box.maxY < minY - 300 || box.minY > maxY + 300) return;
          const dMin = Math.abs(targetX - box.minX);
          if (dMin < bestDx) {
            bestDx = dMin;
            shiftX = targetX - box.minX;
            vGuide = {
              type: 'line',
              x1: targetX,
              y1: Math.min(minY, box.minY),
              x2: targetX,
              y2: Math.max(maxY, box.maxY),
            };
          }
          const dMax = Math.abs(targetX - box.maxX);
          if (dMax < bestDx) {
            bestDx = dMax;
            shiftX = targetX - box.maxX;
            vGuide = {
              type: 'line',
              x1: targetX,
              y1: Math.min(minY, box.minY),
              x2: targetX,
              y2: Math.max(maxY, box.maxY),
            };
          }
        };

        for (const w of snapGeometry.verticalWalls) {
          checkXEdge(w.x, w.minY, w.maxY);
        }

        let bestDy = thresholdMm;
        let shiftY: number | null = null;
        let hGuide: SnapGuide | null = null;

        const checkYEdge = (targetY: number, minX: number, maxX: number) => {
          if (box.maxX < minX - 300 || box.minX > maxX + 300) return;
          const dMin = Math.abs(targetY - box.minY);
          if (dMin < bestDy) {
            bestDy = dMin;
            shiftY = targetY - box.minY;
            hGuide = {
              type: 'line',
              x1: Math.min(minX, box.minX),
              y1: targetY,
              x2: Math.max(maxX, box.maxX),
              y2: targetY,
            };
          }
          const dMax = Math.abs(targetY - box.maxY);
          if (dMax < bestDy) {
            bestDy = dMax;
            shiftY = targetY - box.maxY;
            hGuide = {
              type: 'line',
              x1: Math.min(minX, box.minX),
              y1: targetY,
              x2: Math.max(maxX, box.maxX),
              y2: targetY,
            };
          }
        };

        for (const w of snapGeometry.horizontalWalls) {
          checkYEdge(w.y, w.minX, w.maxX);
        }

        // Also snap flush against other furniture bounding edges
        for (const other of furnitureList) {
          if (other.id === excludeId) continue;
          const ob = getRotatedBoxInfo(other.x, other.y, other.width, other.depth, other.rotation);
          checkXEdge(ob.minX, ob.minY, ob.maxY);
          checkXEdge(ob.maxX, ob.minY, ob.maxY);
          checkYEdge(ob.minY, ob.minX, ob.maxX);
          checkYEdge(ob.maxY, ob.minX, ob.maxX);
        }

        if (shiftX !== null || shiftY !== null) {
          const guides: SnapGuide[] = [];
          if (vGuide) guides.push(vGuide);
          if (hGuide) guides.push(hGuide);
          return {
            x: Math.round(shiftX !== null ? cx + shiftX : snapValue(cx)),
            y: Math.round(shiftY !== null ? cy + shiftY : snapValue(cy)),
            guides,
          };
        }

        // 3. Angled wall perpendicular corner snap
        let bestAngDist = thresholdMm;
        let bestAngShift: [number, number] | null = null;
        let bestAngGuide: SnapGuide | null = null;

        for (const [x1, y1, x2, y2] of snapGeometry.angledWalls) {
          const vx = x2 - x1;
          const vy = y2 - y1;
          const lenSq = vx * vx + vy * vy;
          if (lenSq < 1) continue;
          for (const [fx, fy] of box.corners) {
            const t = ((fx - x1) * vx + (fy - y1) * vy) / lenSq;
            if (t < -0.05 || t > 1.05) continue;
            const tc = Math.max(0, Math.min(1, t));
            const px = x1 + tc * vx;
            const py = y1 + tc * vy;
            const d = Math.hypot(px - fx, py - fy);
            if (d < bestAngDist) {
              bestAngDist = d;
              bestAngShift = [px - fx, py - fy];
              bestAngGuide = { type: 'line', x1, y1, x2, y2 };
            }
          }
        }

        if (bestAngShift && bestAngGuide) {
          return {
            x: Math.round(cx + bestAngShift[0]),
            y: Math.round(cy + bestAngShift[1]),
            guides: [bestAngGuide],
          };
        }
      }

      return { x: snapValue(cx), y: snapValue(cy), guides: [] };
    },
    [altPressed, cadSnapEnabled, furnitureList, snapGeometry, snapValue, view.scale]
  );

  // ResizeObserver for full-bleed Konva stage
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const emitZoom = useCallback(
    (scale: number) => {
      const base = fitScaleRef.current || 0.05;
      const zoomPct = Math.max(1, Math.round((scale / base) * 100));
      onZoomChange?.(zoomPct);
      window.dispatchEvent(new CustomEvent('cad:zoom', { detail: { scale, zoomPct } }));
    },
    [onZoomChange]
  );

  // Fit-to-View helper
  const fitToView = useCallback(() => {
    const bounds = project?.base_plan?.bounds_mm;
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) {
      const defaultScale = 0.05;
      fitScaleRef.current = defaultScale;
      setView({ x: size.width / 2, y: size.height / 2, scale: defaultScale });
      emitZoom(defaultScale);
      return;
    }
    const worldMinX = bounds.min_x;
    const worldMaxX = bounds.max_x;
    const worldMinY = -bounds.max_y;
    const worldMaxY = -bounds.min_y;
    const worldW = Math.max(100, worldMaxX - worldMinX);
    const worldH = Math.max(100, worldMaxY - worldMinY);

    const scaleX = (size.width * 0.86) / worldW;
    const scaleY = (size.height * 0.86) / worldH;
    const nextScale = Math.max(0.002, Math.min(2.0, Math.min(scaleX, scaleY)));
    fitScaleRef.current = nextScale;

    const worldCenterX = (worldMinX + worldMaxX) / 2;
    const worldCenterY = (worldMinY + worldMaxY) / 2;
    const nextX = size.width / 2 - worldCenterX * nextScale;
    const nextY = size.height / 2 - worldCenterY * nextScale;

    setView({ x: nextX, y: nextY, scale: nextScale });
    emitZoom(nextScale);
  }, [project?.base_plan?.bounds_mm, size.width, size.height, emitZoom]);

  // Fit when base_plan changes or fitTrigger increments
  const lastDxfKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const bp = project?.base_plan;
    if (!bp) return;
    const key = `${bp.source_dxf_id}_${bp.bounds_mm.min_x}_${bp.bounds_mm.min_y}_${bp.bounds_mm.width}_${bp.bounds_mm.height}`;
    if (lastDxfKeyRef.current !== key) {
      lastDxfKeyRef.current = key;
      fitToView();
    }
  }, [project?.base_plan, fitToView]);

  useEffect(() => {
    if (fitTrigger !== undefined && fitTrigger > 0) {
      fitToView();
    }
  }, [fitTrigger, fitToView]);

  // Focus point helper
  const panToCadPoint = useCallback(
    (cadX: number, cadY: number) => {
      setView((prev) => {
        const targetScale = Math.max(prev.scale, (fitScaleRef.current || 0.05) * 1.5);
        const worldX = cadX;
        const worldY = -cadY;
        const nextX = size.width / 2 - worldX * targetScale;
        const nextY = size.height / 2 - worldY * targetScale;
        emitZoom(targetScale);
        return { x: nextX, y: nextY, scale: targetScale };
      });
    },
    [size.width, size.height, emitZoom]
  );

  useEffect(() => {
    if (focusTarget) {
      panToCadPoint(focusTarget.x, focusTarget.y);
    }
  }, [focusTarget, panToCadPoint]);

  // Window custom event listeners for fit-to-view & focus-point
  useEffect(() => {
    const onFit = () => fitToView();
    const onFocus = (e: Event) => {
      const detail = (e as CustomEvent<{ x: number; y: number }>).detail;
      if (detail && typeof detail.x === 'number' && typeof detail.y === 'number') {
        panToCadPoint(detail.x, detail.y);
      }
    };
    window.addEventListener('cad:fit-to-view', onFit);
    window.addEventListener('cad:focus-point', onFocus);
    return () => {
      window.removeEventListener('cad:fit-to-view', onFit);
      window.removeEventListener('cad:focus-point', onFocus);
    };
  }, [fitToView, panToCadPoint]);

  // Reset tool-specific transient state when switching tools
  useEffect(() => {
    if (toolMode !== 'draw_room') setDrawVertices([]);
    if (toolMode !== 'calibrate') setCalibrateP1(null);
  }, [toolMode]);

  // Finish drawing room helper
  const finishDrawRoom = useCallback(
    (verts: [number, number][]) => {
      if (verts.length < 3) return;
      const metrics = computePolygonMetrics(verts);
      const roomCount = project?.rooms?.length ?? 0;
      const newRoom: RoomPolygon = {
        id: `room_${Date.now().toString(36)}`,
        name: `自訂房間 ${roomCount + 1}`,
        room_type: 'other',
        polygon: verts,
        area_sqm: metrics.area_sqm,
        perimeter_m: metrics.perimeter_m,
        wall_lengths: metrics.wall_lengths,
        usable_polygon: null,
        door_ids: [],
        window_ids: [],
        manual_override: true,
      };
      addRoom(newRoom);
      setDrawVertices([]);
      setToolMode('select');
    },
    [project?.rooms?.length, addRoom, setToolMode]
  );

  // Keyboard shortcuts (Space pan, Shift snap, Enter finish room, Esc cancel, Delete furniture)
  useEffect(() => {
    const isInputTarget = (target: EventTarget | null) => {
      const tag = (target as HTMLElement | null)?.tagName?.toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select';
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isInputTarget(e.target)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setSpacePressed(true);
      } else if (e.key === 'Shift') {
        setShiftPressed(true);
      } else if (e.key === 'Alt') {
        setAltPressed(true);
      } else if (e.key === 'Enter' && toolMode === 'draw_room' && drawVertices.length >= 3) {
        e.preventDefault();
        finishDrawRoom(drawVertices);
      } else if (e.key === 'Escape') {
        if (toolMode === 'draw_room') setDrawVertices([]);
        if (toolMode === 'calibrate') setCalibrateP1(null);
        setSelectedIds([]);
        setSelectedRoomId(null);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedIds.length > 0) {
          e.preventDefault();
          deleteSelected();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
      if (e.key === 'Shift') setShiftPressed(false);
      if (e.key === 'Alt') {
        setAltPressed(false);
        setSnapGuides([]);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [toolMode, drawVertices, finishDrawRoom, selectedIds.length, deleteSelected, setSelectedIds, setSelectedRoomId]);

  // Attach Transformer to selected furniture nodes
  useEffect(() => {
    const tr = transformerRef.current;
    if (!tr) return;
    if (toolMode !== 'select' || selectedIds.length === 0) {
      tr.nodes([]);
      tr.getLayer()?.batchDraw();
      return;
    }
    const nodes: Konva.Node[] = [];
    for (const id of selectedIds) {
      const node = furnitureNodeMap.current.get(id);
      if (node) nodes.push(node);
    }
    tr.nodes(nodes);
    tr.getLayer()?.batchDraw();
  }, [selectedIds, furnitureList, toolMode]);

  const screenToCad = useCallback(
    (screenX: number, screenY: number): CadPoint => {
      const worldX = (screenX - view.x) / view.scale;
      const worldY = (screenY - view.y) / view.scale;
      return { x: worldX, y: -worldY };
    },
    [view]
  );

  // Wheel zoom centered at cursor
  const handleWheel = useCallback(
    (e: KonvaEventObject<WheelEvent>) => {
      e.evt.preventDefault();
      const stage = stageRef.current;
      if (!stage) return;
      const pointer = stage.getPointerPosition();
      if (!pointer) return;

      const scaleBy = 1.12;
      const oldScale = view.scale;
      const direction = e.evt.deltaY > 0 ? -1 : 1;
      const newScale = Math.max(
        0.002,
        Math.min(4.0, direction > 0 ? oldScale * scaleBy : oldScale / scaleBy)
      );

      const mousePointTo = {
        x: (pointer.x - view.x) / oldScale,
        y: (pointer.y - view.y) / oldScale,
      };
      const newPos = {
        x: pointer.x - mousePointTo.x * newScale,
        y: pointer.y - mousePointTo.y * newScale,
      };

      setView({ x: newPos.x, y: newPos.y, scale: newScale });
      emitZoom(newScale);
    },
    [view, emitZoom]
  );

  // Mouse Down on Stage
  const handleStageMouseDown = useCallback(
    (e: KonvaEventObject<MouseEvent>) => {
      const stage = stageRef.current;
      if (!stage) return;
      const pointer = stage.getPointerPosition();
      if (!pointer) return;

      // Pan with middle mouse, Space+drag, or pan tool
      if (e.evt.button === 1 || spacePressed || toolMode === 'pan') {
        setIsPanning(true);
        panStartRef.current = {
          clientX: e.evt.clientX,
          clientY: e.evt.clientY,
          stageX: view.x,
          stageY: view.y,
        };
        return;
      }

      if (e.evt.button !== 0) return;

      const rawCad = screenToCad(pointer.x, pointer.y);
      const ptSnap = snapPointToCad(rawCad.x, rawCad.y, e.evt.altKey);

      if (toolMode === 'draw_room') {
        setDrawVertices((prev) => [...prev, [ptSnap.x, ptSnap.y]]);
        return;
      }

      if (toolMode === 'clean_cad') {
        const worldPt = { x: rawCad.x, y: -rawCad.y };
        setCleanMarquee({
          startX: worldPt.x,
          startY: worldPt.y,
          endX: worldPt.x,
          endY: worldPt.y,
        });
        return;
      }

      if (toolMode === 'calibrate') {
        const calPt = cadSnapEnabled && !e.evt.altKey ? { x: ptSnap.x, y: ptSnap.y } : rawCad;
        if (!calibrateP1) {
          setCalibrateP1(calPt);
        } else {
          const p1 = calibrateP1;
          const p2 = calPt;
          const distanceMm = Math.round(Math.hypot(p2.x - p1.x, p2.y - p1.y));
          setCalibrateP1(null);
          onCalibrateComplete?.(p1, p2, distanceMm);
          window.dispatchEvent(
            new CustomEvent('cad:calibrate', { detail: { p1, p2, distanceMm } })
          );
        }
        return;
      }

      // Click on empty background in select mode -> start marquee box
      if (e.target === stage) {
        if (!e.evt.shiftKey) {
          setSelectedIds([]);
          setSelectedRoomId(null);
        }
        const worldPt = { x: rawCad.x, y: -rawCad.y };
        setMarquee({
          startX: worldPt.x,
          startY: worldPt.y,
          endX: worldPt.x,
          endY: worldPt.y,
        });
      }
    },
    [
      spacePressed,
      toolMode,
      view.x,
      view.y,
      screenToCad,
      snapPointToCad,
      cadSnapEnabled,
      calibrateP1,
      onCalibrateComplete,
      setSelectedIds,
      setSelectedRoomId,
    ]
  );

  // Mouse Move on Stage
  const handleStageMouseMove = useCallback(
    (e: KonvaEventObject<MouseEvent>) => {
      const stage = stageRef.current;
      if (!stage) return;

      if (isPanning && panStartRef.current) {
        const dx = e.evt.clientX - panStartRef.current.clientX;
        const dy = e.evt.clientY - panStartRef.current.clientY;
        setView((prev) => ({
          ...prev,
          x: panStartRef.current!.stageX + dx,
          y: panStartRef.current!.stageY + dy,
        }));
        return;
      }

      const pointer = stage.getPointerPosition();
      if (!pointer) return;
      const cad = screenToCad(pointer.x, pointer.y);
      const rounded = { x: Math.round(cad.x), y: Math.round(cad.y) };
      setCursorCad(rounded);
      onCursorMove?.(rounded);
      window.dispatchEvent(new CustomEvent('cad:cursor', { detail: rounded }));

      if (marquee) {
        setMarquee((prev) =>
          prev ? { ...prev, endX: cad.x, endY: -cad.y } : null
        );
      }
      if (cleanMarquee) {
        setCleanMarquee((prev) =>
          prev ? { ...prev, endX: cad.x, endY: -cad.y } : null
        );
      }
    },
    [isPanning, screenToCad, onCursorMove, marquee, cleanMarquee]
  );

  // Mouse Up on Stage
  const handleStageMouseUp = useCallback(() => {
    if (isPanning) {
      setIsPanning(false);
      panStartRef.current = null;
    }

    if (marquee) {
      const minX = Math.min(marquee.startX, marquee.endX);
      const maxX = Math.max(marquee.startX, marquee.endX);
      const minY = Math.min(marquee.startY, marquee.endY);
      const maxY = Math.max(marquee.startY, marquee.endY);

      if (maxX - minX > 20 || maxY - minY > 20) {
        const hits = furnitureList
          .filter((f) => {
            const fx = f.x;
            const fy = -f.y;
            return fx >= minX && fx <= maxX && fy >= minY && fy <= maxY;
          })
          .map((f) => f.id);
        if (hits.length > 0) {
          setSelectedIds(hits);
        }
      }
      setMarquee(null);
    }

    if (cleanMarquee) {
      const minWorldX = Math.min(cleanMarquee.startX, cleanMarquee.endX);
      const maxWorldX = Math.max(cleanMarquee.startX, cleanMarquee.endX);
      const minWorldY = Math.min(cleanMarquee.startY, cleanMarquee.endY);
      const maxWorldY = Math.max(cleanMarquee.startY, cleanMarquee.endY);
      const dragThreshold = 10 / view.scale;

      if (maxWorldX - minWorldX < dragThreshold && maxWorldY - minWorldY < dragThreshold) {
        const hitRadius = Math.max(80, 14 / view.scale);
        deleteCadEntityAtPoint(cleanMarquee.startX, -cleanMarquee.startY, hitRadius);
      } else {
        deleteCadEntitiesInBox(minWorldX, -maxWorldY, maxWorldX, -minWorldY);
      }
      setCleanMarquee(null);
    }
  }, [
    isPanning,
    marquee,
    cleanMarquee,
    view.scale,
    furnitureList,
    setSelectedIds,
    deleteCadEntityAtPoint,
    deleteCadEntitiesInBox,
  ]);

  const handleStageDblClick = useCallback(() => {
    if (toolMode === 'draw_room' && drawVertices.length >= 3) {
      // Remove duplicate last point if double-click added two clicks at same spot
      const trimmed =
        drawVertices.length >= 4 &&
        Math.hypot(
          drawVertices[drawVertices.length - 1][0] - drawVertices[drawVertices.length - 2][0],
          drawVertices[drawVertices.length - 1][1] - drawVertices[drawVertices.length - 2][1]
        ) < 5
          ? drawVertices.slice(0, -1)
          : drawVertices;
      if (trimmed.length >= 3) {
        finishDrawRoom(trimmed);
      }
    }
  }, [toolMode, drawVertices, finishDrawRoom]);

  // HTML5 Drag & Drop from LeftSidebar furniture catalog
  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      if (!project) return;

      let catalogId = '';
      try {
        const jsonRaw = e.dataTransfer.getData('application/json');
        if (jsonRaw) {
          const parsed = JSON.parse(jsonRaw) as { catalogId?: string };
          if (parsed.catalogId) catalogId = parsed.catalogId;
        }
      } catch {
        // Fallback to text/plain
      }
      if (!catalogId) {
        catalogId = e.dataTransfer.getData('text/plain').trim();
      }
      if (!catalogId) return;

      const item =
        customCatalog.find((c) => c.id === catalogId) ||
        FURNITURE_CATALOG.find((c) => c.id === catalogId);
      if (!item) return;

      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const cad = screenToCad(sx, sy);
      const snapped = snapFurnitureToCad(cad.x, cad.y, item.width, item.depth, 0, undefined, e.altKey);
      addFurniture(item, snapped.x, snapped.y);
      setSnapGuides([]);
    },
    [project, customCatalog, screenToCad, snapFurnitureToCad, addFurniture]
  );

  // Check if any selected furniture locks aspect ratio
  const lockAspect = useMemo(() => {
    if (selectedIds.length === 0) return false;
    const set = new Set(selectedIds);
    return furnitureList.some((f) => set.has(f.id) && f.lock_aspect);
  }, [selectedIds, furnitureList]);

  // Cursor style
  const cursorStyle = useMemo(() => {
    if (isPanning) return 'grabbing';
    if (spacePressed || toolMode === 'pan') return 'grab';
    if (toolMode === 'draw_room' || toolMode === 'calibrate' || toolMode === 'clean_cad') return 'crosshair';
    return 'default';
  }, [isPanning, spacePressed, toolMode]);

  const bgClass = isDark ? 'bg-slate-950' : 'bg-slate-50';

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full overflow-hidden select-none ${bgClass}`}
      style={{ cursor: cursorStyle }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={handleDrop}
      onMouseLeave={() => {
        setCursorCad(null);
        onCursorMove?.(null);
      }}
    >
      <Stage
        ref={stageRef}
        width={size.width}
        height={size.height}
        x={view.x}
        y={view.y}
        scaleX={view.scale}
        scaleY={view.scale}
        onWheel={handleWheel}
        onMouseDown={handleStageMouseDown}
        onMouseMove={handleStageMouseMove}
        onMouseUp={handleStageMouseUp}
        onDblClick={handleStageDblClick}
      >
        {/* 1. Metric Grid Layer */}
        {gridEnabled && (
          <Layer listening={false}>
            <Shape
              listening={false}
              perfectDrawEnabled={false}
              sceneFunc={(ctx) => {
                const rawCtx = ctx._context;
                const minWorldX = -view.x / view.scale;
                const maxWorldX = (size.width - view.x) / view.scale;
                const minWorldY = -view.y / view.scale;
                const maxWorldY = (size.height - view.y) / view.scale;

                let step = Math.max(1, gridSizeMm);
                while (step * view.scale < 12) {
                  step *= 5;
                }

                const startX = Math.floor(minWorldX / step) * step;
                const startY = Math.floor(minWorldY / step) * step;
                const lw = 1 / view.scale;

                rawCtx.save();
                rawCtx.lineWidth = lw;
                rawCtx.strokeStyle = isDark ? 'rgba(148,163,184,0.12)' : 'rgba(100,116,139,0.15)';
                rawCtx.beginPath();
                for (let x = startX; x <= maxWorldX; x += step) {
                  rawCtx.moveTo(x, minWorldY);
                  rawCtx.lineTo(x, maxWorldY);
                }
                for (let y = startY; y <= maxWorldY; y += step) {
                  rawCtx.moveTo(minWorldX, y);
                  rawCtx.lineTo(maxWorldX, y);
                }
                rawCtx.stroke();

                // Major grid every 5 steps
                const majorStep = step * 5;
                const mStartX = Math.floor(minWorldX / majorStep) * majorStep;
                const mStartY = Math.floor(minWorldY / majorStep) * majorStep;
                rawCtx.strokeStyle = isDark ? 'rgba(148,163,184,0.22)' : 'rgba(100,116,139,0.28)';
                rawCtx.beginPath();
                for (let x = mStartX; x <= maxWorldX; x += majorStep) {
                  rawCtx.moveTo(x, minWorldY);
                  rawCtx.lineTo(x, maxWorldY);
                }
                for (let y = mStartY; y <= maxWorldY; y += majorStep) {
                  rawCtx.moveTo(minWorldX, y);
                  rawCtx.lineTo(maxWorldX, y);
                }
                rawCtx.stroke();

                // Origin axis
                rawCtx.strokeStyle = isDark ? 'rgba(59,130,246,0.35)' : 'rgba(37,99,235,0.35)';
                rawCtx.lineWidth = 1.5 / view.scale;
                rawCtx.beginPath();
                rawCtx.moveTo(0, minWorldY);
                rawCtx.lineTo(0, maxWorldY);
                rawCtx.moveTo(minWorldX, 0);
                rawCtx.lineTo(maxWorldX, 0);
                rawCtx.stroke();
                rawCtx.restore();
              }}
            />
          </Layer>
        )}

        {/* 2. Locked Architectural DXF Base Plan Layer (Single Shape for 20MB DXF 60fps) */}
        {project?.base_plan && (
          <Layer listening={false}>
            <Shape
              listening={false}
              perfectDrawEnabled={false}
              sceneFunc={(ctx) => {
                const rawCtx = ctx._context;
                const bp = project.base_plan;
                const groups = bp.entity_groups_by_layer || {};
                const baseLw = Math.max(0.8, 1.2) / view.scale;

                rawCtx.save();
                rawCtx.lineCap = 'round';
                rawCtx.lineJoin = 'round';

                for (const layer of bp.layers) {
                  if (!layer.visible) continue;
                  const group = groups[layer.name];
                  if (!group) continue;

                  const isWall =
                    layer.element_type === 'exterior_wall' ||
                    layer.element_type === 'interior_wall';
                  const strokeColor =
                    isWall && activeTheme && !isDark
                      ? toCssColor(activeTheme.wallColor, '#1E293B')
                      : resolveCadStrokeColor(layer.color, isDark);

                  rawCtx.strokeStyle = strokeColor;
                  rawCtx.fillStyle = strokeColor;
                  rawCtx.lineWidth = isWall ? baseLw * 1.4 : baseLw;

                  // Lines
                  if (group.lines && group.lines.length > 0) {
                    rawCtx.beginPath();
                    for (let i = 0; i < group.lines.length; i++) {
                      const [x1, y1, x2, y2] = group.lines[i];
                      rawCtx.moveTo(x1, -y1);
                      rawCtx.lineTo(x2, -y2);
                    }
                    rawCtx.stroke();
                  }

                  // Polylines
                  if (group.polylines && group.polylines.length > 0) {
                    rawCtx.beginPath();
                    for (let i = 0; i < group.polylines.length; i++) {
                      const poly = group.polylines[i];
                      if (poly.length < 2) continue;
                      rawCtx.moveTo(poly[0][0], -poly[0][1]);
                      for (let j = 1; j < poly.length; j++) {
                        rawCtx.lineTo(poly[j][0], -poly[j][1]);
                      }
                    }
                    rawCtx.stroke();
                  }

                  // Circles
                  if (group.circles && group.circles.length > 0) {
                    rawCtx.beginPath();
                    for (let i = 0; i < group.circles.length; i++) {
                      const [cx, cy, r] = group.circles[i];
                      rawCtx.moveTo(cx + r, -cy);
                      rawCtx.arc(cx, -cy, r, 0, Math.PI * 2);
                    }
                    rawCtx.stroke();
                  }

                  // Arcs (CAD CCW angles flipped across Y -> anticlockwise = true)
                  if (group.arcs && group.arcs.length > 0) {
                    rawCtx.beginPath();
                    for (let i = 0; i < group.arcs.length; i++) {
                      const [cx, cy, r, startDeg, endDeg] = group.arcs[i];
                      const sRad = (-startDeg * Math.PI) / 180;
                      const eRad = (-endDeg * Math.PI) / 180;
                      rawCtx.moveTo(cx + r * Math.cos(sRad), -cy + r * Math.sin(sRad));
                      rawCtx.arc(cx, -cy, r, sRad, eRad, true);
                    }
                    rawCtx.stroke();
                  }

                  // Texts
                  if (group.texts && group.texts.length > 0) {
                    for (let i = 0; i < group.texts.length; i++) {
                      const t = group.texts[i];
                      const cleanTxt = t.text ? cleanCadText(t.text) : '';
                      if (!cleanTxt) continue;
                      const fontSize = Math.max(60, t.height || 150);
                      if (fontSize * view.scale < 4) continue;
                      rawCtx.save();
                      rawCtx.translate(t.x, -t.y);
                      rawCtx.rotate((-t.rotation * Math.PI) / 180);
                      rawCtx.font = `${fontSize}px sans-serif`;
                      rawCtx.fillText(cleanTxt, 0, 0);
                      rawCtx.restore();
                    }
                  }
                }
                rawCtx.restore();
              }}
            />
          </Layer>
        )}

        {/* 3. Rooms & Dimension Annotations Layer */}
        <Layer>
          {(project?.rooms ?? []).map((room) => {
            if (room.polygon.length < 3) return null;
            const isRoomSelected = room.id === selectedRoomId;
            if (!showRoomOverlays && !isRoomSelected) return null;
            const flatPts = room.polygon.flatMap(([x, y]) => [x, -y]);

            return (
              <Group key={room.id}>
                <Line
                  points={flatPts}
                  closed
                  fill={
                    isRoomSelected
                      ? 'rgba(37, 99, 235, 0.16)'
                      : isDark
                      ? 'rgba(56, 189, 248, 0.07)'
                      : 'rgba(59, 130, 246, 0.06)'
                  }
                  stroke={isRoomSelected ? '#2563EB' : isDark ? '#38BDF8' : '#60A5FA'}
                  strokeWidth={isRoomSelected ? 2 : 1}
                  strokeScaleEnabled={false}
                  onClick={(e) => {
                    if (toolMode !== 'select') return;
                    e.cancelBubble = true;
                    setSelectedRoomId(room.id);
                    setSelectedIds([]);
                  }}
                />

                {/* Wall Length Dimensions */}
                {showDimensions &&
                  (showRoomOverlays || isRoomSelected) &&
                  room.polygon.map(([x1, y1], idx) => {
                    const [x2, y2] = room.polygon[(idx + 1) % room.polygon.length];
                    const lenMm = Math.hypot(x2 - x1, y2 - y1);
                    if (lenMm < 300) return null;
                    const mx = (x1 + x2) / 2;
                    const my = -(y1 + y2) / 2;
                    const dimFontSize = Math.max(85, 11 / view.scale);
                    return (
                      <Text
                        key={idx}
                        x={mx - 350}
                        y={my - dimFontSize * 0.5}
                        width={700}
                        text={`${Math.round(lenMm)} mm`}
                        fontSize={dimFontSize}
                        fontFamily="monospace"
                        fill={isDark ? '#94A3B8' : '#475569'}
                        align="center"
                        listening={false}
                      />
                    );
                  })}

                {/* Draggable Vertex Handles when room is selected */}
                {isRoomSelected &&
                  toolMode === 'select' &&
                  room.polygon.map(([vx, vy], idx) => (
                    <Circle
                      key={idx}
                      x={vx}
                      y={-vy}
                      radius={7 / view.scale}
                      fill="#FFFFFF"
                      stroke="#2563EB"
                      strokeWidth={2}
                      strokeScaleEnabled={false}
                      draggable
                      onDragMove={(e) => {
                        const pt = snapPointToCad(e.target.x(), -e.target.y(), e.evt.altKey);
                        e.target.x(pt.x);
                        e.target.y(-pt.y);
                        setSnapGuides(pt.guides);
                        const nextPoly = room.polygon.map((p, i) =>
                          i === idx ? ([pt.x, pt.y] as [number, number]) : p
                        );
                        const metrics = computePolygonMetrics(nextPoly);
                        updateRoom(room.id, {
                          polygon: nextPoly,
                          ...metrics,
                        });
                      }}
                      onDragEnd={() => setSnapGuides([])}
                    />
                  ))}
              </Group>
            );
          })}

          {/* Draw Room Preview */}
          {toolMode === 'draw_room' && drawVertices.length > 0 && (
            <Group listening={false}>
              <Line
                points={[
                  ...drawVertices.flatMap(([x, y]) => [x, -y]),
                  ...(cursorCad ? [snapValue(cursorCad.x), -snapValue(cursorCad.y)] : []),
                ]}
                stroke="#10B981"
                strokeWidth={2}
                strokeScaleEnabled={false}
                dash={[6, 4]}
                closed={drawVertices.length >= 3}
                fill="rgba(16, 185, 129, 0.12)"
              />
              {drawVertices.map(([vx, vy], idx) => (
                <Circle
                  key={idx}
                  x={vx}
                  y={-vy}
                  radius={6 / view.scale}
                  fill="#10B981"
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                  strokeScaleEnabled={false}
                />
              ))}
            </Group>
          )}
        </Layer>

        {/* 4. Furniture Layer + Transformer + Marquee */}
        <Layer>
          {furnitureList.map((item) => {
            const isSelected = selectedIds.includes(item.id);
            return (
              <FurnitureSymbol
                key={item.id}
                ref={(node) => {
                  if (node) {
                    furnitureNodeMap.current.set(item.id, node);
                  } else {
                    furnitureNodeMap.current.delete(item.id);
                  }
                }}
                furniture={item}
                isSelected={isSelected}
                isDark={isDark}
                showDimensions={showDimensions}
                draggable={toolMode === 'select'}
                onSelect={(e) => {
                  if (toolMode !== 'select') return;
                  e.cancelBubble = true;
                  setSelectedRoomId(null);
                  if (e.evt.shiftKey) {
                    if (isSelected) {
                      setSelectedIds(selectedIds.filter((id) => id !== item.id));
                    } else {
                      setSelectedIds([...selectedIds, item.id]);
                    }
                  } else if (!isSelected) {
                    setSelectedIds([item.id]);
                  }
                }}
                onDragMove={(e) => {
                  const snapped = snapFurnitureToCad(
                    e.target.x(),
                    -e.target.y(),
                    item.width,
                    item.depth,
                    item.rotation,
                    item.id,
                    e.evt.altKey
                  );
                  e.target.x(snapped.x);
                  e.target.y(-snapped.y);
                  setSnapGuides(snapped.guides);
                }}
                onDragEnd={(e) => {
                  const snapped = snapFurnitureToCad(
                    e.target.x(),
                    -e.target.y(),
                    item.width,
                    item.depth,
                    item.rotation,
                    item.id,
                    e.evt.altKey
                  );
                  setSnapGuides([]);
                  updateFurniture(item.id, { x: snapped.x, y: snapped.y }, true);
                }}
                onTransformEnd={(e) => {
                  const node = e.target as Konva.Group;
                  const scaleX = node.scaleX();
                  const scaleY = node.scaleY();
                  node.scaleX(1);
                  node.scaleY(1);
                  const nextW = Math.max(100, Math.round(item.width * scaleX));
                  const nextD = Math.max(100, Math.round(item.depth * scaleY));
                  const nextRot = Math.round(-node.rotation() * 10) / 10;
                  updateFurniture(
                    item.id,
                    {
                      x: Math.round(node.x()),
                      y: Math.round(-node.y()),
                      width: nextW,
                      depth: nextD,
                      rotation: nextRot,
                    },
                    true
                  );
                }}
              />
            );
          })}

          {toolMode === 'select' && (
            <Transformer
              ref={transformerRef}
              rotateEnabled
              keepRatio={lockAspect}
              rotationSnaps={shiftPressed ? ROTATION_SNAPS_15 : []}
              borderStroke="#2563EB"
              anchorStroke="#2563EB"
              anchorFill="#FFFFFF"
              anchorSize={8}
              boundBoxFunc={(oldBox, newBox) => {
                if (newBox.width < 10 || newBox.height < 10) return oldBox;
                return newBox;
              }}
            />
          )}

          {/* Marquee Selection Box */}
          {marquee && (
            <Rect
              x={Math.min(marquee.startX, marquee.endX)}
              y={Math.min(marquee.startY, marquee.endY)}
              width={Math.abs(marquee.endX - marquee.startX)}
              height={Math.abs(marquee.endY - marquee.startY)}
              fill="rgba(37, 99, 235, 0.12)"
              stroke="#2563EB"
              strokeWidth={1.5}
              strokeScaleEnabled={false}
              dash={[5, 3]}
              listening={false}
            />
          )}
        </Layer>

        {/* 5. Validation Conflicts & 2-Point Calibration Overlay Layer */}
        <Layer listening={false}>
          {showValidation &&
            validationReport?.issues.map((issue) => {
              if (issue.x == null || issue.y == null) return null;
              const isErr = issue.severity === 'error';
              const color = isErr ? '#EF4444' : '#F59E0B';
              const r = 14 / view.scale;
              return (
                <Group
                  key={issue.id}
                  x={issue.x}
                  y={-issue.y}
                  opacity={issue.overridden ? 0.22 : 0.92}
                >
                  <Circle
                    radius={r}
                    fill={isErr ? 'rgba(239,68,68,0.18)' : 'rgba(245,158,11,0.18)'}
                    stroke={color}
                    strokeWidth={2}
                    strokeScaleEnabled={false}
                  />
                  <Text
                    x={-r}
                    y={-r * 0.55}
                    width={r * 2}
                    text="!"
                    fontSize={r * 1.15}
                    fontStyle="bold"
                    fill={color}
                    align="center"
                  />
                </Group>
              );
            })}

          {/* CAD Wall & Corner Snap Guides */}
          {snapGuides.map((g, idx) =>
            g.type === 'line' && g.x2 !== undefined && g.y2 !== undefined ? (
              <Line
                key={`sg_${idx}`}
                points={[g.x1, -g.y1, g.x2, -g.y2]}
                stroke="#06B6D4"
                strokeWidth={2}
                strokeScaleEnabled={false}
                dash={[6, 4]}
              />
            ) : (
              <Rect
                key={`sg_${idx}`}
                x={g.x1 - 7 / view.scale}
                y={-g.y1 - 7 / view.scale}
                width={14 / view.scale}
                height={14 / view.scale}
                stroke="#10B981"
                fill="rgba(16, 185, 129, 0.25)"
                strokeWidth={2}
                strokeScaleEnabled={false}
              />
            )
          )}

          {/* CAD Cleanup Marquee Box */}
          {cleanMarquee && (
            <Rect
              x={Math.min(cleanMarquee.startX, cleanMarquee.endX)}
              y={Math.min(cleanMarquee.startY, cleanMarquee.endY)}
              width={Math.abs(cleanMarquee.endX - cleanMarquee.startX)}
              height={Math.abs(cleanMarquee.endY - cleanMarquee.startY)}
              fill="rgba(239, 68, 68, 0.14)"
              stroke="#EF4444"
              strokeWidth={1.5}
              strokeScaleEnabled={false}
              dash={[5, 3]}
            />
          )}

          {/* 2-Point Calibration Measurement Line */}
          {toolMode === 'calibrate' && calibrateP1 && (
            <Group>
              <Circle
                x={calibrateP1.x}
                y={-calibrateP1.y}
                radius={6 / view.scale}
                fill="#EF4444"
                stroke="#FFFFFF"
                strokeWidth={1.5}
                strokeScaleEnabled={false}
              />
              {cursorCad && (
                <>
                  <Line
                    points={[calibrateP1.x, -calibrateP1.y, cursorCad.x, -cursorCad.y]}
                    stroke="#EF4444"
                    strokeWidth={2}
                    strokeScaleEnabled={false}
                    dash={[6, 4]}
                  />
                  <Text
                    x={(calibrateP1.x + cursorCad.x) / 2 - 400}
                    y={-(calibrateP1.y + cursorCad.y) / 2 - 14 / view.scale}
                    width={800}
                    text={`${Math.round(
                      Math.hypot(cursorCad.x - calibrateP1.x, cursorCad.y - calibrateP1.y)
                    )} mm`}
                    fontSize={12 / view.scale}
                    fontFamily="monospace"
                    fill="#EF4444"
                    align="center"
                  />
                </>
              )}
            </Group>
          )}
        </Layer>
      </Stage>

      {/* Mode Helper Banner in Traditional Chinese */}
      {toolMode === 'draw_room' && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-md bg-emerald-600/90 px-3 py-1.5 text-xs font-medium text-white shadow">
          點擊畫布新增房間頂點（已選 {drawVertices.length} 點），雙擊或按 Enter 完成，按 Esc 取消
        </div>
      )}
      {toolMode === 'calibrate' && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-md bg-rose-600/90 px-3 py-1.5 text-xs font-medium text-white shadow">
          {calibrateP1
            ? '請點擊第二點以完成兩點距離量測'
            : '比例校正模式：請點擊圖面上的第一點'}
        </div>
      )}
      {toolMode === 'clean_cad' && (
        <div
          className={`absolute top-3 left-1/2 -translate-x-1/2 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-1.5 text-xs shadow-lg ${
            isDark
              ? 'border-slate-700 bg-slate-900/95 text-slate-100'
              : 'border-slate-200 bg-white/95 text-slate-800'
          }`}
        >
          <span className="font-semibold text-rose-600">清理底圖模式</span>
          <div className="flex items-center gap-1">
            {(
              [
                ['all', '全部'],
                ['text', '僅文字'],
                ['curve', '僅曲線'],
                ['line', '僅線段'],
              ] as const
            ).map(([fid, label]) => (
              <button
                key={fid}
                type="button"
                onClick={() => setCadCleanFilter(fid)}
                className={`rounded px-2 py-0.5 text-[11px] font-medium transition ${
                  cadCleanFilter === fid
                    ? 'bg-rose-600 text-white'
                    : isDark
                    ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="text-[11px] opacity-70">
            點擊單一圖元或拖曳紅框刪除
            {lastCleanCount !== null ? `（上次刪除 ${lastCleanCount} 個）` : ''}
          </span>
          <button
            type="button"
            disabled={cadCleanHistory.length === 0}
            onClick={undoCadClean}
            className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
              isDark
                ? 'border-slate-700 hover:bg-slate-800'
                : 'border-slate-300 hover:bg-slate-100'
            } disabled:opacity-40`}
          >
            復原 ({cadCleanHistory.length})
          </button>
          <button
            type="button"
            onClick={() => setToolMode('select')}
            className="rounded bg-blue-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-blue-700"
          >
            完成
          </button>
        </div>
      )}
    </div>
  );
};

export default CadCanvas;
