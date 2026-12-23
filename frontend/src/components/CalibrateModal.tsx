import React, { useState } from 'react';
import { Crosshair, Loader2, Ruler, X } from 'lucide-react';
import { calibrateDxf } from '../api/client';
import { useProjectStore } from '../store/useProjectStore';

interface CalibrateModalProps {
  open: boolean;
  measuredPoints: { p1: [number, number]; p2: [number, number] } | null;
  onStartCanvasPick: () => void;
  onClose: () => void;
  onCalibrated?: () => void;
}

const UNIT_FACTOR_TO_MM: Record<'mm' | 'cm' | 'm', number> = {
  mm: 1,
  cm: 10,
  m: 1000,
};

export const CalibrateModal: React.FC<CalibrateModalProps> = ({
  open,
  measuredPoints,
  onStartCanvasPick,
  onClose,
  onCalibrated,
}) => {
  const { project, workspaceTheme, setProject, setToolMode } = useProjectStore();
  const isDark = workspaceTheme === 'dark';

  const [realDistanceMm, setRealDistanceMm] = useState<string>('3000');
  const [selectedUnit, setSelectedUnit] = useState<'mm' | 'cm' | 'm'>(
    project?.base_plan.units ?? 'mm'
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open || !project) return null;

  const currentDist = measuredPoints
    ? Math.hypot(
        measuredPoints.p2[0] - measuredPoints.p1[0],
        measuredPoints.p2[1] - measuredPoints.p1[1]
      )
    : null;

  const handleCalibrateByPoints = async () => {
    if (!measuredPoints) {
      setErrorMsg('請先在畫布上點選兩點以量測目前距離。');
      return;
    }
    const targetMm = Number(realDistanceMm);
    if (!targetMm || targetMm <= 0) {
      setErrorMsg('請輸入大於 0 的實際距離 (mm)。');
      return;
    }
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      const res = await calibrateDxf(
        project.base_plan,
        measuredPoints.p1,
        measuredPoints.p2,
        targetMm
      );
      setProject({
        ...project,
        base_plan: res.floor_plan,
        rooms: res.rooms,
        updated_at: new Date().toISOString(),
      });
      setToolMode('select');
      onCalibrated?.();
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '比例校正失敗');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSwitchUnit = async () => {
    const oldUnit = project.base_plan.units;
    if (selectedUnit === oldUnit) {
      onClose();
      return;
    }
    const ratio = UNIT_FACTOR_TO_MM[selectedUnit] / UNIT_FACTOR_TO_MM[oldUnit];
    const p1: [number, number] = [0, 0];
    const p2: [number, number] = [1000, 0];
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      const res = await calibrateDxf(project.base_plan, p1, p2, 1000 * ratio);
      res.floor_plan.units = selectedUnit;
      res.floor_plan.unit_to_mm = UNIT_FACTOR_TO_MM[selectedUnit];
      setProject({
        ...project,
        base_plan: res.floor_plan,
        rooms: res.rooms,
        updated_at: new Date().toISOString(),
      });
      setToolMode('select');
      onCalibrated?.();
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '單位切換失敗');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        className={`flex w-full max-w-md flex-col rounded-lg border shadow-xl ${
          isDark
            ? 'border-slate-700 bg-slate-900 text-slate-100'
            : 'border-slate-200 bg-white text-slate-900'
        }`}
      >
        <div
          className={`flex items-center justify-between border-b px-5 py-3.5 ${
            isDark ? 'border-slate-800' : 'border-slate-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <Ruler className="h-4 w-4 text-blue-500" />
            <h2 className="text-sm font-bold">CAD 圖面比例校正與單位設定</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setToolMode('select');
              onClose();
            }}
            className="rounded p-1 opacity-70 hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col gap-4 p-5 text-xs">
          {/* Current Info */}
          <div
            className={`rounded border p-3 ${
              isDark ? 'border-slate-800 bg-slate-800/40' : 'border-slate-200 bg-slate-50'
            }`}
          >
            <div className="flex justify-between">
              <span className="opacity-75">目前偵測圖面單位</span>
              <span className="font-mono font-bold uppercase">
                {project.base_plan.units}
              </span>
            </div>
            <div className="mt-1 flex justify-between">
              <span className="opacity-75">圖面總範圍 (mm)</span>
              <span className="font-mono">
                {Math.round(project.base_plan.bounds_mm.width)} ×{' '}
                {Math.round(project.base_plan.bounds_mm.height)}
              </span>
            </div>
          </div>

          {/* Method 1: Unit Switch */}
          <div className="flex flex-col gap-2">
            <div className="font-semibold">方式一：直接切換原始圖面單位</div>
            <div className="flex items-center gap-2">
              <select
                value={selectedUnit}
                onChange={(e) =>
                  setSelectedUnit(e.target.value as 'mm' | 'cm' | 'm')
                }
                className={`flex-1 rounded border px-2.5 py-1.5 text-xs ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 text-slate-100'
                    : 'border-slate-300 bg-white text-slate-900'
                }`}
              >
                <option value="mm">公釐 (mm)</option>
                <option value="cm">公分 (cm)</option>
                <option value="m">公尺 (m)</option>
              </select>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleSwitchUnit}
                className={`rounded border px-3 py-1.5 font-medium ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                    : 'border-slate-300 bg-slate-100 hover:bg-slate-200'
                }`}
              >
                套用單位
              </button>
            </div>
          </div>

          <div
            className={`border-t ${isDark ? 'border-slate-800' : 'border-slate-200'}`}
          />

          {/* Method 2: Two-Point Calibration */}
          <div className="flex flex-col gap-2.5">
            <div className="font-semibold">方式二：畫布兩點已知距離校正</div>
            <button
              type="button"
              onClick={onStartCanvasPick}
              className="inline-flex items-center justify-center gap-1.5 rounded border border-blue-500 bg-blue-500/10 py-2 font-medium text-blue-600 hover:bg-blue-500/20 dark:text-blue-400"
            >
              <Crosshair className="h-3.5 w-3.5" />
              {measuredPoints ? '重新在畫布上點選兩點' : '前往畫布點選兩點'}
            </button>

            {measuredPoints && currentDist !== null && (
              <div
                className={`rounded border px-3 py-2 font-mono text-[11px] ${
                  isDark
                    ? 'border-slate-700 bg-slate-800'
                    : 'border-slate-200 bg-slate-50'
                }`}
              >
                <div>
                  P1: ({Math.round(measuredPoints.p1[0])},{' '}
                  {Math.round(measuredPoints.p1[1])}) → P2: (
                  {Math.round(measuredPoints.p2[0])},{' '}
                  {Math.round(measuredPoints.p2[1])})
                </div>
                <div className="mt-0.5 font-semibold text-blue-500">
                  目前圖面量測距離：{Math.round(currentDist)} mm
                </div>
              </div>
            )}

            <div>
              <label className="mb-1 block opacity-75">輸入實際物理距離 (mm)</label>
              <input
                type="number"
                min={1}
                value={realDistanceMm}
                onChange={(e) => setRealDistanceMm(e.target.value)}
                placeholder="例如：3000"
                className={`w-full rounded border px-2.5 py-1.5 font-mono text-xs ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 text-slate-100'
                    : 'border-slate-300 bg-white text-slate-900'
                }`}
              />
            </div>

            <button
              type="button"
              disabled={isSubmitting || !measuredPoints}
              onClick={handleCalibrateByPoints}
              className="inline-flex items-center justify-center gap-1.5 rounded bg-blue-600 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-40"
            >
              {isSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              執行兩點比例校正
            </button>
          </div>

          {errorMsg && (
            <div className="rounded border border-red-400 bg-red-500/10 px-3 py-2 text-red-600 dark:text-red-400">
              {errorMsg}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
