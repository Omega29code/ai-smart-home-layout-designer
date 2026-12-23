import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crosshair,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import { useProjectStore, getActiveVersion } from '../store/useProjectStore';
import type { ClearanceRules, RoomUtilization, ValidationIssue } from '../types';

interface ValidationPanelProps {
  onFocusIssue?: (x: number, y: number, furnitureIds: string[]) => void;
  onRevalidate?: () => void;
  isValidating?: boolean;
}

const RULE_FIELDS: { key: keyof ClearanceRules; label: string; min: number; max: number; step: number }[] = [
  { key: 'main_circulation_mm', label: '主走道淨寬 (mm)', min: 600, max: 1800, step: 50 },
  { key: 'secondary_circulation_mm', label: '次走道淨寬 (mm)', min: 400, max: 1200, step: 50 },
  { key: 'door_clearance_mm', label: '門扇迴轉淨空 (mm)', min: 600, max: 1500, step: 50 },
  { key: 'window_clearance_mm', label: '窗戶採光淨距 (mm)', min: 0, max: 1000, step: 50 },
  { key: 'furniture_gap_mm', label: '家具最小間距 (mm)', min: 0, max: 600, step: 10 },
  { key: 'front_access_mm', label: '前方操作淨空 (mm)', min: 300, max: 1200, step: 50 },
];

export const ValidationPanel: React.FC<ValidationPanelProps> = ({
  onFocusIssue,
  onRevalidate,
  isValidating = false,
}) => {
  const {
    project,
    validationReport,
    workspaceTheme,
    overrideValidationIssue,
    updateClearanceRules,
    setSelectedIds,
  } = useProjectStore();

  const [rulesExpanded, setRulesExpanded] = useState(false);
  const isDark = workspaceTheme === 'dark';

  if (!project) return null;

  const activeVersion = getActiveVersion(project);
  const overriddenSet = new Set(activeVersion?.overridden_issue_ids ?? []);

  const issues: ValidationIssue[] = validationReport?.issues ?? [];
  const activeIssues = issues.filter((i) => !i.overridden && !overriddenSet.has(i.id));
  const overriddenIssues = issues.filter((i) => i.overridden || overriddenSet.has(i.id));
  const errorCount = activeIssues.filter((i) => i.severity === 'error').length;
  const warningCount = activeIssues.filter((i) => i.severity === 'warning').length;

  // Normalize room_utilization whether Record<string, number> or RoomUtilization[]
  const utilizationList: { id: string; name: string; pct: number }[] = [];
  if (validationReport?.room_utilization) {
    if (Array.isArray(validationReport.room_utilization)) {
      for (const item of validationReport.room_utilization as RoomUtilization[]) {
        utilizationList.push({
          id: item.room_id,
          name: item.room_name,
          pct: Math.round(item.utilization_pct),
        });
      }
    } else {
      for (const [roomId, pct] of Object.entries(validationReport.room_utilization)) {
        const room = project.rooms.find((r) => r.id === roomId);
        utilizationList.push({
          id: roomId,
          name: room?.name ?? roomId,
          pct: Math.round(Number(pct)),
        });
      }
    }
  }

  const handleIssueClick = (issue: ValidationIssue) => {
    if (issue.furniture_ids.length > 0) {
      setSelectedIds(issue.furniture_ids);
    }
    if (
      onFocusIssue &&
      typeof issue.x === 'number' &&
      typeof issue.y === 'number'
    ) {
      onFocusIssue(issue.x, issue.y, issue.furniture_ids);
    }
  };

  return (
    <div className="flex flex-col gap-3 text-xs">
      {/* Disclaimer Banner */}
      <div
        className={`rounded border px-2.5 py-2 leading-relaxed ${
          isDark
            ? 'border-amber-700/60 bg-amber-950/40 text-amber-200'
            : 'border-amber-300 bg-amber-50 text-amber-900'
        }`}
      >
        <div className="flex items-start gap-1.5 font-medium">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
          <span>幾何與空間使用驗證（非建築法規合規認證）</span>
        </div>
      </div>

      {/* Summary Header + Revalidate */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium ${
              errorCount > 0
                ? isDark
                  ? 'bg-red-950/70 text-red-300'
                  : 'bg-red-50 text-red-700'
                : isDark
                  ? 'bg-slate-800 text-slate-300'
                  : 'bg-slate-100 text-slate-600'
            }`}
          >
            <XCircle className="h-3 w-3 text-red-500" />
            錯誤 {errorCount}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium ${
              warningCount > 0
                ? isDark
                  ? 'bg-amber-950/70 text-amber-300'
                  : 'bg-amber-50 text-amber-700'
                : isDark
                  ? 'bg-slate-800 text-slate-300'
                  : 'bg-slate-100 text-slate-600'
            }`}
          >
            <AlertTriangle className="h-3 w-3 text-amber-500" />
            警告 {warningCount}
          </span>
        </div>
        {onRevalidate && (
          <button
            type="button"
            onClick={onRevalidate}
            disabled={isValidating}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition ${
              isDark
                ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            } disabled:opacity-50`}
          >
            <RefreshCw className={`h-3 w-3 ${isValidating ? 'animate-spin' : ''}`} />
            重新驗證
          </button>
        )}
      </div>

      {/* Room Utilization */}
      {utilizationList.length > 0 && (
        <div
          className={`rounded border p-2.5 ${
            isDark ? 'border-slate-700 bg-slate-800/50' : 'border-slate-200 bg-slate-50/80'
          }`}
        >
          <div className="mb-2 font-semibold">房間空間利用率</div>
          <div className="flex flex-col gap-2">
            {utilizationList.map((u) => {
              const barColor =
                u.pct > 75
                  ? 'bg-red-500'
                  : u.pct > 55
                    ? 'bg-amber-500'
                    : 'bg-blue-500';
              return (
                <div key={u.id} className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="truncate font-medium">{u.name}</span>
                    <span className="font-mono">{u.pct}%</span>
                  </div>
                  <div
                    className={`h-1.5 w-full overflow-hidden rounded-full ${
                      isDark ? 'bg-slate-700' : 'bg-slate-200'
                    }`}
                  >
                    <div
                      className={`h-full rounded-full ${barColor}`}
                      style={{ width: `${Math.min(100, Math.max(0, u.pct))}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Expandable Clearance Rules */}
      <div
        className={`rounded border ${
          isDark ? 'border-slate-700 bg-slate-800/40' : 'border-slate-200 bg-white'
        }`}
      >
        <button
          type="button"
          onClick={() => setRulesExpanded((v) => !v)}
          className="flex w-full items-center justify-between px-2.5 py-2 text-left font-semibold"
        >
          <span className="flex items-center gap-1.5">
            <SlidersHorizontal className="h-3.5 w-3.5 text-blue-500" />
            空間淨距參數設定
          </span>
          {rulesExpanded ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>

        {rulesExpanded && (
          <div
            className={`border-t px-2.5 py-2.5 ${
              isDark ? 'border-slate-700' : 'border-slate-200'
            }`}
          >
            <div className="grid grid-cols-1 gap-2">
              {RULE_FIELDS.map((field) => (
                <div key={field.key} className="flex items-center justify-between gap-2">
                  <label className="text-[11px] opacity-85">{field.label}</label>
                  <input
                    type="number"
                    min={field.min}
                    max={field.max}
                    step={field.step}
                    value={project.clearance_rules[field.key]}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (!Number.isNaN(val)) {
                        updateClearanceRules({ [field.key]: Math.max(0, val) });
                      }
                    }}
                    className={`w-20 rounded border px-1.5 py-0.5 text-right font-mono text-[11px] ${
                      isDark
                        ? 'border-slate-600 bg-slate-900 text-slate-100'
                        : 'border-slate-300 bg-white text-slate-900'
                    }`}
                  />
                </div>
              ))}
            </div>
            {onRevalidate && (
              <button
                type="button"
                onClick={onRevalidate}
                className="mt-2.5 w-full rounded bg-blue-600 py-1.5 text-[11px] font-medium text-white hover:bg-blue-700"
              >
                套用參數並重新驗證
              </button>
            )}
          </div>
        )}
      </div>

      {/* Issue List */}
      <div className="flex flex-col gap-1.5">
        <div className="font-semibold">空間衝突與檢查清單</div>
        {activeIssues.length === 0 && overriddenIssues.length === 0 ? (
          <div
            className={`flex items-center gap-2 rounded border px-3 py-3 ${
              isDark
                ? 'border-emerald-800/60 bg-emerald-950/30 text-emerald-300'
                : 'border-emerald-200 bg-emerald-50 text-emerald-700'
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>目前配置未偵測到空間衝突或淨距異常。</span>
          </div>
        ) : (
          <>
            {activeIssues.map((issue) => (
              <div
                key={issue.id}
                className={`rounded border p-2 transition ${
                  issue.severity === 'error'
                    ? isDark
                      ? 'border-red-800/70 bg-red-950/30'
                      : 'border-red-200 bg-red-50/70'
                    : isDark
                      ? 'border-amber-800/70 bg-amber-950/30'
                      : 'border-amber-200 bg-amber-50/70'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => handleIssueClick(issue)}
                    className="flex flex-1 items-start gap-1.5 text-left"
                    title="點擊定位至畫布位置"
                  >
                    {issue.severity === 'error' ? (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-500" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                    )}
                    <div className="flex flex-col gap-0.5">
                      <span className="font-medium leading-snug">{issue.message}</span>
                      <span className="font-mono text-[10px] opacity-65">
                        {issue.rule_code}
                        {typeof issue.x === 'number' && typeof issue.y === 'number'
                          ? ` • (${Math.round(issue.x)}, ${Math.round(issue.y)})`
                          : ''}
                      </span>
                    </div>
                  </button>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {typeof issue.x === 'number' && typeof issue.y === 'number' && (
                      <button
                        type="button"
                        onClick={() => handleIssueClick(issue)}
                        className={`rounded p-1 hover:bg-black/10 dark:hover:bg-white/10`}
                        title="定位"
                      >
                        <Crosshair className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => overrideValidationIssue(issue.id)}
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                        isDark
                          ? 'border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      手動覆寫
                    </button>
                  </div>
                </div>
              </div>
            ))}

            {overriddenIssues.length > 0 && (
              <div className="mt-1 flex flex-col gap-1">
                <div className="text-[11px] opacity-60">
                  已覆寫忽略 ({overriddenIssues.length})
                </div>
                {overriddenIssues.map((issue) => (
                  <div
                    key={issue.id}
                    className={`rounded border px-2 py-1.5 opacity-60 ${
                      isDark
                        ? 'border-slate-700 bg-slate-800/40'
                        : 'border-slate-200 bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="line-through">{issue.message}</span>
                      <span className="shrink-0 text-[10px]">已覆寫</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
