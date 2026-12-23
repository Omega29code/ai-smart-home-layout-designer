import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Edit3,
  FileDown,
  GitCompare,
  Trash2,
  X,
} from 'lucide-react';
import { validateLayout } from '../api/client';
import { DESIGN_THEMES } from '../data/designThemes';
import { useProjectStore } from '../store/useProjectStore';
import type { LayoutVersion, RoomUtilization, ValidationReport } from '../types';

interface CompareModalProps {
  open: boolean;
  onClose: () => void;
  onExportVersionDxf: (versionId: string) => void;
  onExportVersionPdf: (versionId: string) => void;
}

function VersionThumbnail({
  version,
  isDark,
}: {
  version: LayoutVersion;
  isDark: boolean;
}) {
  const project = useProjectStore((s) => s.project);
  if (!project) return null;

  const { bounds_mm, wall_segments } = project.base_plan;
  const pad = Math.max(bounds_mm.width, bounds_mm.height) * 0.06 || 500;
  const minX = bounds_mm.min_x - pad;
  const maxY = bounds_mm.max_y + pad;
  const width = Math.max(bounds_mm.width + pad * 2, 1000);
  const height = Math.max(bounds_mm.height + pad * 2, 1000);
  // Flip Y for SVG: svgY = -cadY
  const viewBox = `${minX} ${-maxY} ${width} ${height}`;
  const strokeW = Math.max(width, height) * 0.004;

  return (
    <svg
      viewBox={viewBox}
      className={`h-44 w-full rounded border ${
        isDark
          ? 'border-slate-700 bg-slate-950'
          : 'border-slate-200 bg-slate-50'
      }`}
      preserveAspectRatio="xMidYMid meet"
    >
      {/* Rooms */}
      {project.rooms.map((room) => (
        <polygon
          key={room.id}
          points={room.polygon.map(([x, y]) => `${x},${-y}`).join(' ')}
          fill={isDark ? 'rgba(59,130,246,0.08)' : 'rgba(59,130,246,0.06)'}
          stroke={isDark ? '#475569' : '#cbd5e1'}
          strokeWidth={strokeW * 0.6}
        />
      ))}

      {/* Wall Segments */}
      {wall_segments.slice(0, 1200).map(([x1, y1, x2, y2], idx) => (
        <line
          key={idx}
          x1={x1}
          y1={-y1}
          x2={x2}
          y2={-y2}
          stroke={isDark ? '#cbd5e1' : '#1e293b'}
          strokeWidth={strokeW}
          strokeLinecap="round"
        />
      ))}

      {/* Furniture */}
      {version.furniture.map((f) => (
        <g
          key={f.id}
          transform={`translate(${f.x + f.width / 2}, ${-(f.y + f.depth / 2)}) rotate(${-f.rotation})`}
        >
          <rect
            x={-f.width / 2}
            y={-f.depth / 2}
            width={f.width}
            height={f.depth}
            fill={f.fill_color || '#cbd5e1'}
            fillOpacity={f.opacity ?? 0.85}
            stroke={f.color || '#334155'}
            strokeWidth={strokeW * 0.7}
          />
        </g>
      ))}
    </svg>
  );
}

export const CompareModal: React.FC<CompareModalProps> = ({
  open,
  onClose,
  onExportVersionDxf,
  onExportVersionPdf,
}) => {
  const {
    project,
    workspaceTheme,
    switchVersion,
    duplicateVersion,
    renameVersion,
    deleteVersion,
  } = useProjectStore();

  const isDark = workspaceTheme === 'dark';
  const [reports, setReports] = useState<Record<string, ValidationReport>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  useEffect(() => {
    if (!open || !project) return;
    let cancelled = false;
    Promise.all(
      project.versions.map(async (v) => {
        try {
          const rep = await validateLayout(
            project.base_plan,
            project.rooms,
            v.furniture,
            project.clearance_rules,
            v.overridden_issue_ids
          );
          return [v.id, rep] as const;
        } catch {
          return null;
        }
      })
    ).then((results) => {
      if (cancelled) return;
      const map: Record<string, ValidationReport> = {};
      for (const r of results) {
        if (r) map[r[0]] = r[1];
      }
      setReports(map);
    });
    return () => {
      cancelled = true;
    };
  }, [open, project]);

  if (!open || !project) return null;

  const getAvgUtil = (rep?: ValidationReport): string => {
    if (!rep?.room_utilization) return '—';
    if (Array.isArray(rep.room_utilization)) {
      if (rep.room_utilization.length === 0) return '—';
      const sum = (rep.room_utilization as RoomUtilization[]).reduce(
        (s, r) => s + r.utilization_pct,
        0
      );
      return `${Math.round(sum / rep.room_utilization.length)}%`;
    }
    const vals = Object.values(rep.room_utilization);
    if (vals.length === 0) return '—';
    return `${Math.round(vals.reduce((s, v) => s + Number(v), 0) / vals.length)}%`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        className={`flex max-h-[92vh] w-full max-w-6xl flex-col rounded-lg border shadow-xl ${
          isDark
            ? 'border-slate-700 bg-slate-900 text-slate-100'
            : 'border-slate-200 bg-white text-slate-900'
        }`}
      >
        {/* Header */}
        <div
          className={`flex items-center justify-between border-b px-5 py-3.5 ${
            isDark ? 'border-slate-800' : 'border-slate-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <GitCompare className="h-4 w-4 text-blue-500" />
            <h2 className="text-sm font-bold">
              設計方案並排比較（共 {project.versions.length} 個版本）
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 opacity-70 hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Grid of Versions */}
        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-5 md:grid-cols-2 lg:grid-cols-3">
          {project.versions.map((ver) => {
            const isActive = ver.id === project.active_version_id;
            const rep = reports[ver.id];
            const conflictCount = rep
              ? rep.issues.filter((i) => !i.overridden).length
              : null;
            const themeName =
              DESIGN_THEMES[ver.theme_id]?.name ?? ver.theme_id;

            return (
              <div
                key={ver.id}
                className={`flex flex-col gap-2.5 rounded-lg border p-3 transition ${
                  isActive
                    ? isDark
                      ? 'border-blue-500 bg-blue-950/20'
                      : 'border-blue-500 bg-blue-50/40'
                    : isDark
                      ? 'border-slate-700 bg-slate-800/40'
                      : 'border-slate-200 bg-white'
                }`}
              >
                {/* Title / Rename */}
                <div className="flex items-center justify-between gap-2">
                  {editingId === ver.id ? (
                    <div className="flex flex-1 items-center gap-1">
                      <input
                        type="text"
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && editingName.trim()) {
                            renameVersion(ver.id, editingName.trim());
                            setEditingId(null);
                          }
                        }}
                        autoFocus
                        className={`flex-1 rounded border px-2 py-0.5 text-xs ${
                          isDark
                            ? 'border-slate-600 bg-slate-900'
                            : 'border-slate-300 bg-white'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (editingName.trim()) {
                            renameVersion(ver.id, editingName.trim());
                          }
                          setEditingId(null);
                        }}
                        className="rounded bg-blue-600 px-2 py-0.5 text-[11px] text-white"
                      >
                        確定
                      </button>
                    </div>
                  ) : (
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate text-xs font-bold">{ver.name}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(ver.id);
                          setEditingName(ver.name);
                        }}
                        className="opacity-50 hover:opacity-100"
                        title="重新命名"
                      >
                        <Edit3 className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                  {isActive && (
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-blue-600 px-1.5 py-0.5 text-[10px] text-white">
                      <Check className="h-2.5 w-2.5" />
                      目前版本
                    </span>
                  )}
                </div>

                {/* SVG Thumbnail */}
                <VersionThumbnail version={ver} isDark={isDark} />

                {/* Metrics */}
                <div className="grid grid-cols-3 gap-1.5 text-center text-[11px]">
                  <div
                    className={`rounded border py-1.5 ${
                      isDark ? 'border-slate-700 bg-slate-900/50' : 'border-slate-200 bg-slate-50'
                    }`}
                  >
                    <div className="opacity-65">家具數量</div>
                    <div className="font-mono font-bold">{ver.furniture.length}</div>
                  </div>
                  <div
                    className={`rounded border py-1.5 ${
                      isDark ? 'border-slate-700 bg-slate-900/50' : 'border-slate-200 bg-slate-50'
                    }`}
                  >
                    <div className="opacity-65">空間衝突</div>
                    <div
                      className={`font-mono font-bold ${
                        conflictCount && conflictCount > 0
                          ? 'text-amber-500'
                          : 'text-emerald-500'
                      }`}
                    >
                      {conflictCount === null ? '計算中' : conflictCount}
                    </div>
                  </div>
                  <div
                    className={`rounded border py-1.5 ${
                      isDark ? 'border-slate-700 bg-slate-900/50' : 'border-slate-200 bg-slate-50'
                    }`}
                  >
                    <div className="opacity-65">平均利用率</div>
                    <div className="font-mono font-bold">{getAvgUtil(rep)}</div>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] opacity-75">
                  <span>風格：{themeName}</span>
                  <span>策略：{ver.strategy || '手動'}</span>
                </div>

                {/* Actions */}
                <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
                  {!isActive && (
                    <button
                      type="button"
                      onClick={() => {
                        switchVersion(ver.id);
                        onClose();
                      }}
                      className="rounded bg-blue-600 px-2.5 py-1 font-medium text-white hover:bg-blue-700"
                    >
                      設為目前版本
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => duplicateVersion(ver.id)}
                    className={`inline-flex items-center gap-1 rounded border px-2 py-1 ${
                      isDark
                        ? 'border-slate-700 hover:bg-slate-700'
                        : 'border-slate-300 hover:bg-slate-100'
                    }`}
                    title="複製版本"
                  >
                    <Copy className="h-3 w-3" />
                    複製
                  </button>
                  <button
                    type="button"
                    onClick={() => onExportVersionDxf(ver.id)}
                    className={`inline-flex items-center gap-1 rounded border px-2 py-1 ${
                      isDark
                        ? 'border-slate-700 hover:bg-slate-700'
                        : 'border-slate-300 hover:bg-slate-100'
                    }`}
                    title="匯出此版本 DXF"
                  >
                    <Download className="h-3 w-3" />
                    DXF
                  </button>
                  <button
                    type="button"
                    onClick={() => onExportVersionPdf(ver.id)}
                    className={`inline-flex items-center gap-1 rounded border px-2 py-1 ${
                      isDark
                        ? 'border-slate-700 hover:bg-slate-700'
                        : 'border-slate-300 hover:bg-slate-100'
                    }`}
                    title="匯出此版本 PDF"
                  >
                    <FileDown className="h-3 w-3" />
                    PDF
                  </button>
                  {project.versions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => deleteVersion(ver.id)}
                      className="ml-auto inline-flex items-center gap-1 rounded border border-red-500/40 px-2 py-1 text-red-500 hover:bg-red-500/10"
                      title="刪除版本"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
