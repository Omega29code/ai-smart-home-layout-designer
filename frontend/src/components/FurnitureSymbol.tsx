import React, { forwardRef, useMemo } from 'react';
import { Arc, Circle, Group, Line, Rect, Text } from 'react-konva';
import type Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import type { FillPattern, FurnitureInstance } from '../types';

export interface FurnitureSymbolProps {
  furniture: FurnitureInstance;
  isSelected: boolean;
  isDark?: boolean;
  showDimensions?: boolean;
  draggable?: boolean;
  onSelect?: (e: KonvaEventObject<MouseEvent | TouchEvent>) => void;
  onDragStart?: (e: KonvaEventObject<DragEvent>) => void;
  onDragMove?: (e: KonvaEventObject<DragEvent>) => void;
  onDragEnd?: (e: KonvaEventObject<DragEvent>) => void;
  onTransformEnd?: (e: KonvaEventObject<Event>) => void;
}

/**
 * Renders subtle CAD hatch/grain lines for fill_pattern inside [0, w] x [0, d].
 */
const FillPatternOverlay: React.FC<{
  width: number;
  depth: number;
  pattern: FillPattern;
  strokeColor: string;
}> = React.memo(({ width: w, depth: d, pattern, strokeColor }) => {
  const lines = useMemo(() => {
    const result: number[][] = [];
    if (pattern === 'solid') return result;

    if (pattern === 'wood') {
      const alongX = w >= d;
      const span = alongX ? d : w;
      const count = Math.min(8, Math.max(3, Math.floor(span / 110)));
      for (let i = 1; i <= count; i++) {
        const t = i / (count + 1);
        if (alongX) {
          const y = d * t;
          const wave = Math.sin(i * 1.7) * Math.min(18, d * 0.04);
          result.push([w * 0.06, y + wave, w * 0.5, y - wave * 0.5, w * 0.94, y + wave * 0.6]);
        } else {
          const x = w * t;
          const wave = Math.sin(i * 1.7) * Math.min(18, w * 0.04);
          result.push([x + wave, d * 0.06, x - wave * 0.5, d * 0.5, x + wave * 0.6, d * 0.94]);
        }
      }
    } else if (pattern === 'marble') {
      result.push([w * 0.1, d * 0.25, w * 0.42, d * 0.48, w * 0.85, d * 0.18]);
      result.push([w * 0.18, d * 0.78, w * 0.58, d * 0.55, w * 0.92, d * 0.72]);
      result.push([w * 0.35, d * 0.12, w * 0.5, d * 0.38, w * 0.7, d * 0.88]);
    } else if (pattern === 'tile') {
      const step = Math.max(150, Math.min(w, d) / 4);
      const cols = Math.min(8, Math.floor(w / step));
      const rows = Math.min(8, Math.floor(d / step));
      for (let c = 1; c < cols; c++) {
        const x = (w / cols) * c;
        result.push([x, 0, x, d]);
      }
      for (let r = 1; r < rows; r++) {
        const y = (d / rows) * r;
        result.push([0, y, w, y]);
      }
    } else if (pattern === 'fabric') {
      const step = Math.max(120, Math.min(w, d) / 5);
      const diagCount = Math.min(10, Math.floor((w + d) / step));
      for (let i = 1; i < diagCount; i++) {
        const offset = (i / diagCount) * (w + d);
        const x1 = Math.max(0, offset - d);
        const y1 = Math.min(d, offset);
        const x2 = Math.min(w, offset);
        const y2 = Math.max(0, offset - w);
        result.push([x1, y1, x2, y2]);
      }
    }
    return result;
  }, [w, d, pattern]);

  if (lines.length === 0) return null;

  return (
    <Group listening={false}>
      {lines.map((pts, idx) => (
        <Line
          key={idx}
          points={pts}
          stroke={strokeColor}
          strokeWidth={0.75}
          strokeScaleEnabled={false}
          opacity={pattern === 'tile' ? 0.24 : 0.18}
          tension={pattern === 'wood' || pattern === 'marble' ? 0.35 : 0}
        />
      ))}
    </Group>
  );
});

FillPatternOverlay.displayName = 'FillPatternOverlay';

function toCssColor(val: unknown, fallback: string): string {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }
  return fallback;
}

export const FurnitureSymbol = forwardRef<Konva.Group, FurnitureSymbolProps>(
  (
    {
      furniture,
      isSelected,
      isDark = false,
      showDimensions = false,
      draggable = true,
      onSelect,
      onDragStart,
      onDragMove,
      onDragEnd,
      onTransformEnd,
    },
    ref
  ) => {
    const w = Math.max(50, furniture.width);
    const d = Math.max(50, furniture.depth);
    const stroke = toCssColor(furniture.color, isDark ? '#CBD5E1' : '#334155');
    const fill = toCssColor(furniture.fill_color, isDark ? '#334155' : '#E2E8F0');
    const sw = Math.max(0.8, furniture.stroke_width || 1.5);
    const opacity = furniture.opacity ?? 0.92;
    const cid = furniture.catalog_id;

    const renderGeometry = () => {
      // 1. L-Shaped Sofa (sofa_l)
      if (cid === 'sofa_l') {
        const armW = Math.min(w * 0.08, 180);
        const backD = Math.min(d * 0.16, 220);
        const mainD = d * 0.54;
        const chaiseW = w * 0.38;
        return (
          <Group listening={false}>
            {/* Main body + Chaise L-shape */}
            <Line
              points={[0, 0, w, 0, w, d, w - chaiseW, d, w - chaiseW, mainD, 0, mainD]}
              closed
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
              strokeScaleEnabled={false}
            />
            <FillPatternOverlay width={w} depth={mainD} pattern={furniture.fill_pattern} strokeColor={stroke} />
            {/* Backrest */}
            <Rect
              x={0}
              y={0}
              width={w}
              height={backD}
              stroke={stroke}
              strokeWidth={sw * 0.85}
              strokeScaleEnabled={false}
            />
            {/* Left & Right Armrests */}
            <Rect
              x={0}
              y={backD}
              width={armW}
              height={mainD - backD}
              stroke={stroke}
              strokeWidth={sw * 0.85}
              strokeScaleEnabled={false}
            />
            <Rect
              x={w - armW}
              y={backD}
              width={armW}
              height={d - backD}
              stroke={stroke}
              strokeWidth={sw * 0.85}
              strokeScaleEnabled={false}
            />
            {/* Cushion dividers */}
            <Line
              points={[(w - chaiseW) * 0.5, backD, (w - chaiseW) * 0.5, mainD]}
              stroke={stroke}
              strokeWidth={sw * 0.7}
              strokeScaleEnabled={false}
            />
            <Line
              points={[w - chaiseW, backD, w - chaiseW, mainD]}
              stroke={stroke}
              strokeWidth={sw * 0.7}
              strokeScaleEnabled={false}
            />
          </Group>
        );
      }

      // 2. 2-Seat & 3-Seat Sofas (sofa_2p, sofa_3p)
      if (cid === 'sofa_2p' || cid === 'sofa_3p') {
        const seats = cid === 'sofa_3p' || w >= 2000 ? 3 : 2;
        const armW = Math.min(w * 0.09, 170);
        const backD = Math.min(d * 0.22, 200);
        const innerW = w - armW * 2;
        return (
          <Group listening={false}>
            <Rect
              x={0}
              y={0}
              width={w}
              height={d}
              cornerRadius={40}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
              strokeScaleEnabled={false}
            />
            <FillPatternOverlay width={w} depth={d} pattern={furniture.fill_pattern} strokeColor={stroke} />
            {/* Backrest */}
            <Rect
              x={armW}
              y={0}
              width={innerW}
              height={backD}
              stroke={stroke}
              strokeWidth={sw * 0.85}
              strokeScaleEnabled={false}
            />
            {/* Armrests */}
            <Rect x={0} y={0} width={armW} height={d} cornerRadius={30} stroke={stroke} strokeWidth={sw * 0.85} strokeScaleEnabled={false} />
            <Rect x={w - armW} y={0} width={armW} height={d} cornerRadius={30} stroke={stroke} strokeWidth={sw * 0.85} strokeScaleEnabled={false} />
            {/* Seat cushion dividers */}
            {Array.from({ length: seats - 1 }).map((_, idx) => {
              const cx = armW + (innerW / seats) * (idx + 1);
              return (
                <Line
                  key={idx}
                  points={[cx, backD, cx, d]}
                  stroke={stroke}
                  strokeWidth={sw * 0.7}
                  strokeScaleEnabled={false}
                />
              );
            })}
            {/* Subtle throw pillow accents */}
            <Line
              points={[armW + 25, backD + 20, armW + 140, backD + 135]}
              stroke={stroke}
              strokeWidth={sw * 0.65}
              strokeScaleEnabled={false}
              opacity={0.65}
            />
            <Line
              points={[w - armW - 25, backD + 20, w - armW - 140, backD + 135]}
              stroke={stroke}
              strokeWidth={sw * 0.65}
              strokeScaleEnabled={false}
              opacity={0.65}
            />
          </Group>
        );
      }

      // 3. Beds (bed_single, bed_double, bed_queen, bed_king)
      if (cid.startsWith('bed_')) {
        const isSingle = cid === 'bed_single' || w < 1250;
        const headD = Math.min(d * 0.06, 110);
        const pillowY = headD + Math.min(d * 0.04, 70);
        const pillowD = Math.min(d * 0.18, 360);
        const blanketY = d * 0.42;
        const pillowCount = isSingle ? 1 : 2;
        const padX = w * 0.08;
        const gapX = w * 0.06;
        const pillowW =
          pillowCount === 1 ? w - padX * 2 : (w - padX * 2 - gapX) / 2;

        return (
          <Group listening={false}>
            {/* Mattress */}
            <Rect
              x={0}
              y={0}
              width={w}
              height={d}
              cornerRadius={20}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
              strokeScaleEnabled={false}
            />
            <FillPatternOverlay width={w} depth={d} pattern={furniture.fill_pattern} strokeColor={stroke} />
            {/* Headboard */}
            <Rect
              x={0}
              y={0}
              width={w}
              height={headD}
              fill={stroke}
              opacity={0.22}
              stroke={stroke}
              strokeWidth={sw}
              strokeScaleEnabled={false}
            />
            {/* Pillows */}
            {Array.from({ length: pillowCount }).map((_, idx) => (
              <Rect
                key={idx}
                x={padX + idx * (pillowW + gapX)}
                y={pillowY}
                width={pillowW}
                height={pillowD}
                cornerRadius={45}
                stroke={stroke}
                strokeWidth={sw * 0.8}
                strokeScaleEnabled={false}
              />
            ))}
            {/* Blanket fold line */}
            <Line
              points={[0, blanketY, w, blanketY]}
              stroke={stroke}
              strokeWidth={sw * 0.85}
              strokeScaleEnabled={false}
            />
            <Line
              points={[0, blanketY + Math.min(d * 0.06, 110), w, blanketY + Math.min(d * 0.06, 110)]}
              stroke={stroke}
              strokeWidth={sw * 0.6}
              strokeScaleEnabled={false}
              dash={[6, 4]}
            />
          </Group>
        );
      }

      // 4. Wardrobe (wardrobe)
      if (cid === 'wardrobe') {
        const doorCount = w >= 1500 ? 3 : 2;
        return (
          <Group listening={false}>
            <Rect
              x={0}
              y={0}
              width={w}
              height={d}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
              strokeScaleEnabled={false}
            />
            <FillPatternOverlay width={w} depth={d} pattern={furniture.fill_pattern} strokeColor={stroke} />
            {/* Hanger rod line */}
            <Line
              points={[w * 0.05, d * 0.5, w * 0.95, d * 0.5]}
              stroke={stroke}
              strokeWidth={sw * 0.75}
              strokeScaleEnabled={false}
              dash={[8, 6]}
            />
            {/* Door panels & sliding/hinged ticks */}
            {Array.from({ length: doorCount - 1 }).map((_, idx) => {
              const x = (w / doorCount) * (idx + 1);
              return (
                <Line
                  key={idx}
                  points={[x, d * 0.82, x, d]}
                  stroke={stroke}
                  strokeWidth={sw * 0.9}
                  strokeScaleEnabled={false}
                />
              );
            })}
            {/* Sliding door overlap lines */}
            <Line
              points={[w * 0.04, d * 0.88, w * 0.54, d * 0.88]}
              stroke={stroke}
              strokeWidth={sw * 0.7}
              strokeScaleEnabled={false}
            />
            <Line
              points={[w * 0.46, d * 0.94, w * 0.96, d * 0.94]}
              stroke={stroke}
              strokeWidth={sw * 0.7}
              strokeScaleEnabled={false}
            />
          </Group>
        );
      }

      // 5. Dining Tables with Chairs (dining_table_2p, 4p, 6p, 8p)
      if (cid.startsWith('dining_table_')) {
        const chairCount =
          cid === 'dining_table_2p'
            ? 2
            : cid === 'dining_table_4p'
            ? 4
            : cid === 'dining_table_6p'
            ? 6
            : 8;
        const sideChairs = Math.floor(chairCount / 2);
        const chairW = Math.min(380, w / (sideChairs + 0.8));
        const chairD = 120;
        return (
          <Group listening={false}>
            {/* Table top */}
            <Rect
              x={0}
              y={0}
              width={w}
              height={d}
              cornerRadius={25}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
              strokeScaleEnabled={false}
            />
            <FillPatternOverlay width={w} depth={d} pattern={furniture.fill_pattern} strokeColor={stroke} />
            {/* Inner bevel */}
            <Rect
              x={w * 0.05}
              y={d * 0.08}
              width={w * 0.9}
              height={d * 0.84}
              cornerRadius={12}
              stroke={stroke}
              strokeWidth={sw * 0.55}
              strokeScaleEnabled={false}
              opacity={0.5}
            />
            {/* Top & Bottom chairs */}
            {Array.from({ length: sideChairs }).map((_, idx) => {
              const cx = (w / (sideChairs + 1)) * (idx + 1) - chairW / 2;
              return (
                <React.Fragment key={idx}>
                  <Rect
                    x={cx}
                    y={-chairD - 30}
                    width={chairW}
                    height={chairD}
                    cornerRadius={20}
                    stroke={stroke}
                    strokeWidth={sw * 0.75}
                    strokeScaleEnabled={false}
                  />
                  <Rect
                    x={cx}
                    y={d + 30}
                    width={chairW}
                    height={chairD}
                    cornerRadius={20}
                    stroke={stroke}
                    strokeWidth={sw * 0.75}
                    strokeScaleEnabled={false}
                  />
                </React.Fragment>
              );
            })}
          </Group>
        );
      }

      // 6. Dining Chair & Office Chair
      if (cid === 'dining_chair' || cid === 'office_chair') {
        const isOffice = cid === 'office_chair';
        return (
          <Group listening={false}>
            {isOffice && (
              <>
                {/* 5-star caster base */}
                <Line points={[w * 0.5, d * 0.5, w * 0.1, d * 0.15]} stroke={stroke} strokeWidth={sw * 0.7} strokeScaleEnabled={false} />
                <Line points={[w * 0.5, d * 0.5, w * 0.9, d * 0.15]} stroke={stroke} strokeWidth={sw * 0.7} strokeScaleEnabled={false} />
                <Line points={[w * 0.5, d * 0.5, w * 0.15, d * 0.9]} stroke={stroke} strokeWidth={sw * 0.7} strokeScaleEnabled={false} />
                <Line points={[w * 0.5, d * 0.5, w * 0.85, d * 0.9]} stroke={stroke} strokeWidth={sw * 0.7} strokeScaleEnabled={false} />
              </>
            )}
            <Rect
              x={w * 0.1}
              y={d * 0.15}
              width={w * 0.8}
              height={d * 0.75}
              cornerRadius={isOffice ? 80 : 30}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
              strokeScaleEnabled={false}
            />
            <FillPatternOverlay width={w * 0.8} depth={d * 0.75} pattern={furniture.fill_pattern} strokeColor={stroke} />
            {/* Backrest */}
            <Rect
              x={w * 0.08}
              y={d * 0.04}
              width={w * 0.84}
              height={d * 0.16}
              cornerRadius={30}
              fill={stroke}
              opacity={0.35}
              stroke={stroke}
              strokeWidth={sw}
              strokeScaleEnabled={false}
            />
          </Group>
        );
      }

      // 7. Desk & Vanity Table (desk, vanity_table)
      if (cid === 'desk' || cid === 'vanity_table') {
        const isVanity = cid === 'vanity_table';
        return (
          <Group listening={false}>
            <Rect
              x={0}
              y={0}
              width={w}
              height={d}
              cornerRadius={15}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
              strokeScaleEnabled={false}
            />
            <FillPatternOverlay width={w} depth={d} pattern={furniture.fill_pattern} strokeColor={stroke} />
            {isVanity ? (
              <>
                {/* Mirror line */}
                <Line points={[w * 0.2, d * 0.12, w * 0.8, d * 0.12]} stroke={stroke} strokeWidth={sw * 1.1} strokeScaleEnabled={false} />
                {/* Vanity stool */}
                <Circle x={w * 0.5} y={d * 1.18} radius={Math.min(w, d) * 0.25} stroke={stroke} strokeWidth={sw * 0.8} strokeScaleEnabled={false} />
              </>
            ) : (
              <>
                {/* Monitor */}
                <Rect
                  x={w * 0.32}
                  y={d * 0.12}
                  width={w * 0.36}
                  height={d * 0.08}
                  stroke={stroke}
                  strokeWidth={sw * 0.85}
                  strokeScaleEnabled={false}
                />
                {/* Keyboard */}
                <Rect
                  x={w * 0.36}
                  y={d * 0.42}
                  width={w * 0.24}
                  height={d * 0.18}
                  cornerRadius={8}
                  stroke={stroke}
                  strokeWidth={sw * 0.7}
                  strokeScaleEnabled={false}
                />
                {/* Mouse */}
                <Rect
                  x={w * 0.64}
                  y={d * 0.44}
                  width={w * 0.06}
                  height={d * 0.14}
                  cornerRadius={12}
                  stroke={stroke}
                  strokeWidth={sw * 0.7}
                  strokeScaleEnabled={false}
                />
              </>
            )}
          </Group>
        );
      }

      // 8. Gas Stove (gas_stove)
      if (cid === 'gas_stove') {
        const r = Math.min(w * 0.16, d * 0.26);
        const burners = [
          { cx: w * 0.28, cy: d * 0.45 },
          { cx: w * 0.72, cy: d * 0.45 },
        ];
        return (
          <Group listening={false}>
            <Rect
              x={0}
              y={0}
              width={w}
              height={d}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
              strokeScaleEnabled={false}
            />
            <Rect
              x={w * 0.06}
              y={d * 0.08}
              width={w * 0.88}
              height={d * 0.76}
              cornerRadius={16}
              stroke={stroke}
              strokeWidth={sw * 0.75}
              strokeScaleEnabled={false}
            />
            {burners.map((b, idx) => (
              <React.Fragment key={idx}>
                <Circle x={b.cx} y={b.cy} radius={r} stroke={stroke} strokeWidth={sw * 0.85} strokeScaleEnabled={false} />
                <Circle x={b.cx} y={b.cy} radius={r * 0.45} stroke={stroke} strokeWidth={sw * 0.7} strokeScaleEnabled={false} />
                <Line points={[b.cx - r * 1.1, b.cy, b.cx + r * 1.1, b.cy]} stroke={stroke} strokeWidth={sw * 0.7} strokeScaleEnabled={false} />
                <Line points={[b.cx, b.cy - r * 1.1, b.cx, b.cy + r * 1.1]} stroke={stroke} strokeWidth={sw * 0.7} strokeScaleEnabled={false} />
              </React.Fragment>
            ))}
            {/* Control knobs */}
            <Circle x={w * 0.35} y={d * 0.91} radius={18} stroke={stroke} strokeWidth={sw * 0.7} strokeScaleEnabled={false} />
            <Circle x={w * 0.65} y={d * 0.91} radius={18} stroke={stroke} strokeWidth={sw * 0.7} strokeScaleEnabled={false} />
          </Group>
        );
      }

      // 9. Kitchen Sink & Bathroom Basin (kitchen_sink, basin)
      if (cid === 'kitchen_sink' || cid === 'basin') {
        const isKitchen = cid === 'kitchen_sink';
        return (
          <Group listening={false}>
            <Rect
              x={0}
              y={0}
              width={w}
              height={d}
              cornerRadius={isKitchen ? 8 : 30}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
              strokeScaleEnabled={false}
            />
            <FillPatternOverlay width={w} depth={d} pattern={furniture.fill_pattern} strokeColor={stroke} />
            {/* Basin bowl */}
            <Rect
              x={w * 0.1}
              y={d * 0.16}
              width={w * 0.8}
              height={d * 0.7}
              cornerRadius={isKitchen ? 35 : 90}
              stroke={stroke}
              strokeWidth={sw * 0.85}
              strokeScaleEnabled={false}
            />
            {/* Drain */}
            <Circle x={w * 0.5} y={d * 0.52} radius={Math.min(w, d) * 0.06} stroke={stroke} strokeWidth={sw * 0.8} strokeScaleEnabled={false} />
            {/* Faucet */}
            <Line
              points={[w * 0.5, d * 0.06, w * 0.5, d * 0.28]}
              stroke={stroke}
              strokeWidth={sw * 1.4}
              strokeScaleEnabled={false}
            />
            <Circle x={w * 0.5} y={d * 0.1} radius={16} fill={stroke} />
          </Group>
        );
      }

      // 10. Toilet (toilet)
      if (cid === 'toilet') {
        const tankD = d * 0.28;
        return (
          <Group listening={false}>
            {/* Tank */}
            <Rect
              x={w * 0.05}
              y={0}
              width={w * 0.9}
              height={tankD}
              cornerRadius={20}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
              strokeScaleEnabled={false}
            />
            {/* Flush button */}
            <Circle x={w * 0.5} y={tankD * 0.5} radius={18} stroke={stroke} strokeWidth={sw * 0.7} strokeScaleEnabled={false} />
            {/* Bowl */}
            <Rect
              x={w * 0.1}
              y={tankD}
              width={w * 0.8}
              height={d - tankD}
              cornerRadius={[10, 10, w * 0.4, w * 0.4]}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
              strokeScaleEnabled={false}
            />
            {/* Inner seat */}
            <Rect
              x={w * 0.22}
              y={tankD + (d - tankD) * 0.14}
              width={w * 0.56}
              height={(d - tankD) * 0.7}
              cornerRadius={[10, 10, w * 0.28, w * 0.28]}
              stroke={stroke}
              strokeWidth={sw * 0.75}
              strokeScaleEnabled={false}
            />
          </Group>
        );
      }

      // 11. Shower Enclosure (shower)
      if (cid === 'shower') {
        const doorR = w * 0.55;
        return (
          <Group listening={false}>
            <Rect
              x={0}
              y={0}
              width={w}
              height={d}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
              strokeScaleEnabled={false}
            />
            <FillPatternOverlay width={w} depth={d} pattern={furniture.fill_pattern} strokeColor={stroke} />
            {/* Diagonal floor slope lines */}
            <Line points={[0, 0, w, d]} stroke={stroke} strokeWidth={sw * 0.6} strokeScaleEnabled={false} opacity={0.55} />
            <Line points={[w, 0, 0, d]} stroke={stroke} strokeWidth={sw * 0.6} strokeScaleEnabled={false} opacity={0.55} />
            {/* Center drain */}
            <Circle x={w * 0.5} y={d * 0.5} radius={Math.min(w, d) * 0.06} stroke={stroke} strokeWidth={sw * 0.85} strokeScaleEnabled={false} />
            {/* Glass door swing arc at bottom-left */}
            <Arc
              x={0}
              y={d}
              innerRadius={doorR}
              outerRadius={doorR}
              angle={90}
              rotation={-90}
              stroke={stroke}
              strokeWidth={sw * 0.75}
              strokeScaleEnabled={false}
              dash={[6, 4]}
            />
            <Line points={[0, d, 0, d - doorR]} stroke={stroke} strokeWidth={sw} strokeScaleEnabled={false} />
          </Group>
        );
      }

      // 12. Bathtub (bathtub)
      if (cid === 'bathtub') {
        const pad = Math.min(w, d) * 0.1;
        return (
          <Group listening={false}>
            <Rect
              x={0}
              y={0}
              width={w}
              height={d}
              cornerRadius={20}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
              strokeScaleEnabled={false}
            />
            <FillPatternOverlay width={w} depth={d} pattern={furniture.fill_pattern} strokeColor={stroke} />
            {/* Inner tub rim */}
            <Rect
              x={pad}
              y={pad}
              width={w - pad * 2}
              height={d - pad * 2}
              cornerRadius={Math.min(w, d) * 0.28}
              stroke={stroke}
              strokeWidth={sw * 0.85}
              strokeScaleEnabled={false}
            />
            {/* Drain & Faucet */}
            <Circle x={w * 0.18} y={d * 0.5} radius={24} stroke={stroke} strokeWidth={sw * 0.8} strokeScaleEnabled={false} />
            <Line points={[0, d * 0.5, pad * 1.4, d * 0.5]} stroke={stroke} strokeWidth={sw * 1.3} strokeScaleEnabled={false} />
          </Group>
        );
      }

      // 13. Washer & Dryer (washer, dryer)
      if (cid === 'washer' || cid === 'dryer') {
        const drumR = Math.min(w, d) * 0.32;
        return (
          <Group listening={false}>
            <Rect
              x={0}
              y={0}
              width={w}
              height={d}
              cornerRadius={20}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
              strokeScaleEnabled={false}
            />
            {/* Control panel */}
            <Line points={[0, d * 0.18, w, d * 0.18]} stroke={stroke} strokeWidth={sw * 0.75} strokeScaleEnabled={false} />
            <Circle x={w * 0.5} y={d * 0.09} radius={18} stroke={stroke} strokeWidth={sw * 0.7} strokeScaleEnabled={false} />
            {/* Drum */}
            <Circle x={w * 0.5} y={d * 0.58} radius={drumR} stroke={stroke} strokeWidth={sw * 0.9} strokeScaleEnabled={false} />
            <Circle
              x={w * 0.5}
              y={d * 0.58}
              radius={drumR * 0.65}
              stroke={stroke}
              strokeWidth={sw * 0.65}
              strokeScaleEnabled={false}
              dash={cid === 'dryer' ? [6, 4] : undefined}
            />
          </Group>
        );
      }

      // 14. Refrigerator (refrigerator)
      if (cid === 'refrigerator') {
        return (
          <Group listening={false}>
            <Rect
              x={0}
              y={0}
              width={w}
              height={d}
              cornerRadius={15}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
              strokeScaleEnabled={false}
            />
            {/* Front door split */}
            <Line points={[w * 0.5, d * 0.88, w * 0.5, d]} stroke={stroke} strokeWidth={sw * 0.85} strokeScaleEnabled={false} />
            <Line points={[0, d * 0.88, w, d * 0.88]} stroke={stroke} strokeWidth={sw * 0.7} strokeScaleEnabled={false} />
            {/* Snowflake / cooling cross */}
            <Line points={[w * 0.42, d * 0.45, w * 0.58, d * 0.45]} stroke={stroke} strokeWidth={sw * 0.7} strokeScaleEnabled={false} opacity={0.5} />
            <Line points={[w * 0.5, d * 0.37, w * 0.5, d * 0.53]} stroke={stroke} strokeWidth={sw * 0.7} strokeScaleEnabled={false} opacity={0.5} />
          </Group>
        );
      }

      // 15. Dishwasher (dishwasher)
      if (cid === 'dishwasher') {
        return (
          <Group listening={false}>
            <Rect
              x={0}
              y={0}
              width={w}
              height={d}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
              strokeScaleEnabled={false}
            />
            <Line points={[0, d * 0.85, w, d * 0.85]} stroke={stroke} strokeWidth={sw * 0.8} strokeScaleEnabled={false} />
            <Line points={[w * 0.25, d * 0.93, w * 0.75, d * 0.93]} stroke={stroke} strokeWidth={sw * 1.1} strokeScaleEnabled={false} />
            <Circle x={w * 0.5} y={d * 0.45} radius={Math.min(w, d) * 0.22} stroke={stroke} strokeWidth={sw * 0.65} strokeScaleEnabled={false} dash={[5, 5]} />
          </Group>
        );
      }

      // 16. Kitchen Island (kitchen_island)
      if (cid === 'kitchen_island') {
        return (
          <Group listening={false}>
            <Rect
              x={0}
              y={0}
              width={w}
              height={d}
              cornerRadius={15}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
              strokeScaleEnabled={false}
            />
            <FillPatternOverlay width={w} depth={d} pattern={furniture.fill_pattern} strokeColor={stroke} />
            {/* Counter overhang line */}
            <Line points={[0, d * 0.75, w, d * 0.75]} stroke={stroke} strokeWidth={sw * 0.7} strokeScaleEnabled={false} dash={[8, 5]} />
            {/* Barstools */}
            {[0.22, 0.5, 0.78].map((t, idx) => (
              <Circle
                key={idx}
                x={w * t}
                y={d + 130}
                radius={110}
                stroke={stroke}
                strokeWidth={sw * 0.75}
                strokeScaleEnabled={false}
              />
            ))}
          </Group>
        );
      }

      // 17. Side Table & Nightstand (side_table, nightstand)
      if (cid === 'side_table') {
        const r = Math.min(w, d) / 2;
        return (
          <Group listening={false}>
            <Circle x={w / 2} y={d / 2} radius={r} fill={fill} stroke={stroke} strokeWidth={sw} strokeScaleEnabled={false} />
            <Circle x={w / 2} y={d / 2} radius={r * 0.78} stroke={stroke} strokeWidth={sw * 0.65} strokeScaleEnabled={false} opacity={0.6} />
          </Group>
        );
      }

      if (cid === 'nightstand') {
        return (
          <Group listening={false}>
            <Rect x={0} y={0} width={w} height={d} cornerRadius={15} fill={fill} stroke={stroke} strokeWidth={sw} strokeScaleEnabled={false} />
            <FillPatternOverlay width={w} depth={d} pattern={furniture.fill_pattern} strokeColor={stroke} />
            <Circle x={w * 0.5} y={d * 0.45} radius={Math.min(w, d) * 0.22} stroke={stroke} strokeWidth={sw * 0.75} strokeScaleEnabled={false} />
            <Line points={[w * 0.35, d * 0.92, w * 0.65, d * 0.92]} stroke={stroke} strokeWidth={sw} strokeScaleEnabled={false} />
          </Group>
        );
      }

      // 18. Coffee Table (coffee_table)
      if (cid === 'coffee_table') {
        return (
          <Group listening={false}>
            <Rect x={0} y={0} width={w} height={d} cornerRadius={35} fill={fill} stroke={stroke} strokeWidth={sw} strokeScaleEnabled={false} />
            <FillPatternOverlay width={w} depth={d} pattern={furniture.fill_pattern} strokeColor={stroke} />
            <Rect x={w * 0.08} y={d * 0.12} width={w * 0.84} height={d * 0.76} cornerRadius={20} stroke={stroke} strokeWidth={sw * 0.6} strokeScaleEnabled={false} opacity={0.55} />
          </Group>
        );
      }

      // 19. TV Console, Bookcase, Display Cabinet, Kitchen Cabinet, Storage Cabinet, Shoe Cabinet
      if (
        cid === 'tv_console' ||
        cid === 'bookcase' ||
        cid === 'display_cabinet' ||
        cid === 'kitchen_cabinet' ||
        cid === 'storage_cabinet' ||
        cid === 'shoe_cabinet'
      ) {
        return (
          <Group listening={false}>
            <Rect x={0} y={0} width={w} height={d} fill={fill} stroke={stroke} strokeWidth={sw} strokeScaleEnabled={false} />
            <FillPatternOverlay width={w} depth={d} pattern={furniture.fill_pattern} strokeColor={stroke} />
            {cid === 'tv_console' && (
              <>
                <Rect x={w * 0.15} y={d * 0.25} width={w * 0.7} height={d * 0.12} fill={stroke} opacity={0.65} />
                <Line points={[w * 0.33, d * 0.78, w * 0.33, d]} stroke={stroke} strokeWidth={sw * 0.75} strokeScaleEnabled={false} />
                <Line points={[w * 0.67, d * 0.78, w * 0.67, d]} stroke={stroke} strokeWidth={sw * 0.75} strokeScaleEnabled={false} />
              </>
            )}
            {cid === 'display_cabinet' && (
              <>
                <Line points={[0, 0, w, d]} stroke={stroke} strokeWidth={sw * 0.6} strokeScaleEnabled={false} opacity={0.45} />
                <Line points={[w, 0, 0, d]} stroke={stroke} strokeWidth={sw * 0.6} strokeScaleEnabled={false} opacity={0.45} />
              </>
            )}
            {cid === 'bookcase' && (
              <>
                <Line points={[w * 0.25, 0, w * 0.25, d]} stroke={stroke} strokeWidth={sw * 0.7} strokeScaleEnabled={false} />
                <Line points={[w * 0.5, 0, w * 0.5, d]} stroke={stroke} strokeWidth={sw * 0.7} strokeScaleEnabled={false} />
                <Line points={[w * 0.75, 0, w * 0.75, d]} stroke={stroke} strokeWidth={sw * 0.7} strokeScaleEnabled={false} />
              </>
            )}
            {(cid === 'kitchen_cabinet' || cid === 'storage_cabinet' || cid === 'shoe_cabinet') && (
              <>
                <Line points={[0, d * 0.82, w, d * 0.82]} stroke={stroke} strokeWidth={sw * 0.7} strokeScaleEnabled={false} />
                <Line points={[w * 0.5, d * 0.82, w * 0.5, d]} stroke={stroke} strokeWidth={sw * 0.8} strokeScaleEnabled={false} />
              </>
            )}
          </Group>
        );
      }

      // Fallback for any custom furniture item
      return (
        <Group listening={false}>
          <Rect
            x={0}
            y={0}
            width={w}
            height={d}
            cornerRadius={15}
            fill={fill}
            stroke={stroke}
            strokeWidth={sw}
            strokeScaleEnabled={false}
          />
          <FillPatternOverlay width={w} depth={d} pattern={furniture.fill_pattern} strokeColor={stroke} />
        </Group>
      );
    };

    const labelFontSize = Math.max(65, Math.min(130, Math.min(w, d) * 0.16));
    const dimText = `${Math.round(w)} × ${Math.round(d)} mm`;

    return (
      <Group
        ref={ref}
        id={furniture.id}
        name={`furniture-${furniture.id}`}
        x={furniture.x}
        y={-furniture.y}
        width={w}
        height={d}
        offsetX={w / 2}
        offsetY={d / 2}
        rotation={-furniture.rotation}
        opacity={opacity}
        draggable={draggable}
        onClick={onSelect}
        onTap={onSelect}
        onDragStart={onDragStart}
        onDragMove={onDragMove}
        onDragEnd={onDragEnd}
        onTransformEnd={onTransformEnd}
      >
        {/* Hitbox */}
        <Rect x={0} y={0} width={w} height={d} fill="transparent" />

        {/* Detailed CAD Vector Symbol */}
        {renderGeometry()}

        {/* Selection Highlight Border */}
        {isSelected && (
          <Rect
            x={-20}
            y={-20}
            width={w + 40}
            height={d + 40}
            stroke="#2563EB"
            strokeWidth={2}
            strokeScaleEnabled={false}
            dash={[6, 4]}
            listening={false}
          />
        )}

        {/* Furniture Name Label */}
        <Text
          x={0}
          y={d / 2 - labelFontSize * 0.6}
          width={w}
          text={furniture.name}
          fontSize={labelFontSize}
          fontFamily="sans-serif"
          fill={isDark ? '#F1F5F9' : '#0F172A'}
          align="center"
          listening={false}
          ellipsis
          wrap="none"
        />

        {/* Selected Dimension Callout */}
        {showDimensions && isSelected && (
          <Text
            x={0}
            y={d + 35}
            width={w}
            text={dimText}
            fontSize={Math.max(70, labelFontSize * 0.85)}
            fontFamily="monospace"
            fill="#2563EB"
            align="center"
            listening={false}
          />
        )}
      </Group>
    );
  }
);

FurnitureSymbol.displayName = 'FurnitureSymbol';
export default FurnitureSymbol;
