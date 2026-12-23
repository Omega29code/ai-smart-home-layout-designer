import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FileUp,
  FolderOpen,
  Home,
  Layers,
  Loader2,
} from 'lucide-react';
import {
  exportDxf,
  loadSampleDxf,
  loadWorkspaceDxf,
  recognizeRooms,
  saveProject,
  uploadDxf,
  validateLayout,
  type DxfLoadResponse,
} from './api/client';
import { AiGenerateModal } from './components/AiGenerateModal';
import { CadCanvas, type CadPoint } from './components/CadCanvas';
import { CalibrateModal } from './components/CalibrateModal';
import { CompareModal } from './components/CompareModal';
import { ExportPdfModal } from './components/ExportPdfModal';
import { LeftSidebar } from './components/LeftSidebar';
import { ProjectModal } from './components/ProjectModal';
import { RightSidebar } from './components/RightSidebar';
import { TopToolbar } from './components/TopToolbar';
import {
  DEFAULT_CLEARANCE_RULES,
  getActiveVersion,
  loadAutosavedProject,
  useProjectStore,
} from './store/useProjectStore';
import type { ProjectData } from './types';

function createProjectFromDxf(res: DxfLoadResponse, displayName?: string): ProjectData {
  const now = new Date().toISOString();
  const verId = `ver_${Date.now().toString(36)}`;
  const projId = `proj_${Date.now().toString(36)}`;
  const baseName =
    displayName || res.floor_plan.filename.replace(/\.dxf$/i, '') || '未命名專案';

  return {
    id: projId,
    name: baseName,
    base_plan: res.floor_plan,
    rooms: res.rooms,
    versions: [
      {
        id: verId,
        name: '方案一（預設）',
        strategy: '手動配置',
        theme_id: 'modern_minimalist',
        furniture: [],
        rooms_override: null,
        overridden_issue_ids: [],
        created_at: now,
        updated_at: now,
      },
    ],
    active_version_id: verId,
    clearance_rules: { ...DEFAULT_CLEARANCE_RULES },
    theme_settings: { active_theme_id: 'modern_minimalist' },
    created_at: now,
    updated_at: now,
  };
}

export function App() {
  const {
    workspaceTheme,
    project,
    setProject,
    setToolMode,
    setValidationReport,
    validationReport,
    undo,
    redo,
    deleteSelected,
  } = useProjectStore();

  const isDark = workspaceTheme === 'dark';

  const [cursorCoords, setCursorCoords] = useState<CadPoint | null>(null);
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [focusTarget, setFocusTarget] = useState<{
    x: number;
    y: number;
    ts: number;
  } | null>(null);
  const [fitTrigger, setFitTrigger] = useState<number>(0);

  const [isBusy, setIsBusy] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [exportPdfModalOpen, setExportPdfModalOpen] = useState(false);
  const [exportPdfVersionId, setExportPdfVersionId] = useState<string | null>(null);
  const [calibrateModalOpen, setCalibrateModalOpen] = useState(false);
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [measuredPoints, setMeasuredPoints] = useState<{
    p1: [number, number];
    p2: [number, number];
  } | null>(null);

  const welcomeFileInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 3500);
    return () => clearTimeout(t);
  }, [toastMsg]);

  // Sync dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  // Auto-load localStorage draft on startup
  useEffect(() => {
    const draft = loadAutosavedProject();
    if (draft && draft.base_plan) {
      setProject(draft);
      setFitTrigger((n) => n + 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isEditingText =
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target?.isContentEditable;
      if (isEditingText) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          redo();
        } else {
          undo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSelected();
      } else if (e.key === 'Escape') {
        setToolMode('select');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undo, redo, deleteSelected, setToolMode]);

  const activeVersion = getActiveVersion(project);

  // Run validation
  const runValidation = useCallback(async () => {
    if (!project || !activeVersion) return;
    setIsValidating(true);
    try {
      const report = await validateLayout(
        project.base_plan,
        project.rooms,
        activeVersion.furniture,
        project.clearance_rules,
        activeVersion.overridden_issue_ids
      );
      setValidationReport(report);
    } catch {
      // Silent fail if backend temporarily unavailable during editing
    } finally {
      setIsValidating(false);
    }
  }, [project, activeVersion, setValidationReport]);

  // Debounced auto-validation when furniture, rooms, or clearance rules change
  useEffect(() => {
    if (!project || !activeVersion) return;
    const timer = setTimeout(() => {
      runValidation();
    }, 450);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    project?.active_version_id,
    activeVersion?.furniture,
    activeVersion?.overridden_issue_ids,
    project?.rooms,
    project?.clearance_rules,
  ]);

  // DXF Load Handlers
  const handleUploadDxf = async (file: File) => {
    setIsBusy(true);
    try {
      const res = await uploadDxf(file);
      const nextProj = createProjectFromDxf(res);
      setProject(nextProj);
      setFitTrigger((n) => n + 1);
      showToast(`已載入圖檔「${file.name}」，辨識出 ${res.rooms.length} 間房`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '上傳 DXF 失敗');
    } finally {
      setIsBusy(false);
    }
  };

  const handleLoadWorkspaceDxf = async (filename: string) => {
    setIsBusy(true);
    try {
      const res = await loadWorkspaceDxf(filename);
      const nextProj = createProjectFromDxf(res);
      setProject(nextProj);
      setFitTrigger((n) => n + 1);
      showToast(`已載入工作區圖檔「${filename}」`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : `載入 ${filename} 失敗`);
    } finally {
      setIsBusy(false);
    }
  };

  const handleLoadSampleDxf = async (sampleName: 'sample_2br' | 'sample_3br') => {
    setIsBusy(true);
    try {
      const res = await loadSampleDxf(sampleName);
      const label = sampleName === 'sample_2br' ? '2房1廳標準宅' : '3房2廳標準宅';
      const nextProj = createProjectFromDxf(res, label);
      setProject(nextProj);
      setFitTrigger((n) => n + 1);
      showToast(`已載入範例「${label}」`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '載入範例失敗');
    } finally {
      setIsBusy(false);
    }
  };

  const handleQuickSave = async () => {
    if (!project) return;
    setIsBusy(true);
    try {
      const saved = await saveProject(project);
      setProject(saved);
      showToast(`專案「${saved.name}」已儲存至資料庫`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '儲存失敗');
    } finally {
      setIsBusy(false);
    }
  };

  const handleReRecognizeRooms = async () => {
    if (!project) return;
    setIsBusy(true);
    try {
      const rooms = await recognizeRooms(project.base_plan);
      setProject({
        ...project,
        rooms,
        updated_at: new Date().toISOString(),
      });
      showToast(`重新辨識完成，共找到 ${rooms.length} 個房間`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '自動辨識房間失敗');
    } finally {
      setIsBusy(false);
    }
  };

  const handleExportDxf = async (versionId?: string) => {
    if (!project) return;
    const vid = versionId || project.active_version_id;
    const ver = project.versions.find((v) => v.id === vid);
    setIsBusy(true);
    try {
      const blob = await exportDxf(project, vid, {
        include_rooms: true,
        include_dimensions: true,
        furniture_layer: 'FURNITURE',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.name || 'floorplan'}_${ver?.name || 'layout'}.dxf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('已匯出 DXF 檔案');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '匯出 DXF 失敗');
    } finally {
      setIsBusy(false);
    }
  };

  const handleCalibrateComplete = (p1: CadPoint, p2: CadPoint) => {
    setMeasuredPoints({
      p1: [p1.x, p1.y],
      p2: [p2.x, p2.y],
    });
    setCalibrateModalOpen(true);
  };

  const activeConflictsCount =
    validationReport?.issues.filter(
      (i) => !i.overridden && !(activeVersion?.overridden_issue_ids ?? []).includes(i.id)
    ).length ?? 0;

  return (
    <div
      className={`flex h-screen w-screen flex-col overflow-hidden ${
        isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-100 text-slate-900'
      }`}
    >
      {/* Top Toolbar */}
      <TopToolbar
        onUploadDxf={handleUploadDxf}
        onLoadWorkspaceDxf={handleLoadWorkspaceDxf}
        onLoadSampleDxf={handleLoadSampleDxf}
        onQuickSave={handleQuickSave}
        onOpenProjectModal={() => setProjectModalOpen(true)}
        onOpenCalibrateModal={() => setCalibrateModalOpen(true)}
        onOpenAiModal={() => setAiModalOpen(true)}
        onOpenCompareModal={() => setCompareModalOpen(true)}
        onOpenExportPdfModal={() => {
          setExportPdfVersionId(null);
          setExportPdfModalOpen(true);
        }}
        onExportDxf={() => handleExportDxf()}
        onFitView={() => setFitTrigger((n) => n + 1)}
        isBusy={isBusy}
      />

      {/* Main 3-Column Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <LeftSidebar
          onReRecognizeRooms={handleReRecognizeRooms}
          onFocusRoom={(x, y) => setFocusTarget({ x, y, ts: Date.now() })}
          isBusy={isBusy}
        />

        {/* Center Canvas Area */}
        <main className="relative flex-1 overflow-hidden">
          {project ? (
            <CadCanvas
              onCursorMove={setCursorCoords}
              onZoomChange={setZoomPct}
              onCalibrateComplete={handleCalibrateComplete}
              focusTarget={focusTarget}
              fitTrigger={fitTrigger}
            />
          ) : (
            /* Welcome Empty State */
            <div className="flex h-full w-full items-center justify-center p-6">
              <div
                className={`w-full max-w-lg rounded-xl border p-6 shadow-sm ${
                  isDark
                    ? 'border-slate-800 bg-slate-900 text-slate-100'
                    : 'border-slate-200 bg-white text-slate-800'
                }`}
              >
                <div className="mb-4 flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-600 text-sm font-bold text-white">
                    CAD
                  </div>
                  <div>
                    <h1 className="text-base font-bold">AI 2D 室內平面配置系統</h1>
                    <p className="text-xs opacity-70">
                      匯入建築 DXF 底圖、自動辨識房間、智慧生成與驗證空間配置
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => welcomeFileInputRef.current?.click()}
                    className="flex items-center gap-2.5 rounded-lg border border-blue-500/40 bg-blue-600 px-4 py-3 text-left text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <FileUp className="h-4 w-4 shrink-0" />
                    <div>
                      <div className="font-bold">上傳 .dxf 圖檔</div>
                      <div className="text-[11px] opacity-85">支援 AutoCAD DXF</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleLoadWorkspaceDxf('A6-6F.dxf')}
                    className={`flex items-center gap-2.5 rounded-lg border px-4 py-3 text-left text-xs font-medium ${
                      isDark
                        ? 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                        : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                    }`}
                  >
                    <Layers className="h-4 w-4 shrink-0 text-blue-500" />
                    <div>
                      <div className="font-bold">載入 A6-6F.dxf</div>
                      <div className="text-[11px] opacity-70">工作區實測平面圖</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleLoadSampleDxf('sample_2br')}
                    className={`flex items-center gap-2.5 rounded-lg border px-4 py-3 text-left text-xs font-medium ${
                      isDark
                        ? 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                        : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                    }`}
                  >
                    <Home className="h-4 w-4 shrink-0 text-emerald-500" />
                    <div>
                      <div className="font-bold">2房1廳標準宅</div>
                      <div className="text-[11px] opacity-70">內建標準住宅範例</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleLoadSampleDxf('sample_3br')}
                    className={`flex items-center gap-2.5 rounded-lg border px-4 py-3 text-left text-xs font-medium ${
                      isDark
                        ? 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                        : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                    }`}
                  >
                    <Home className="h-4 w-4 shrink-0 text-indigo-500" />
                    <div>
                      <div className="font-bold">3房2廳標準宅</div>
                      <div className="text-[11px] opacity-70">內建三房住宅範例</div>
                    </div>
                  </button>
                </div>

                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setProjectModalOpen(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-500 hover:underline"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    開啟已儲存的專案...
                  </button>
                </div>

                <input
                  ref={welcomeFileInputRef}
                  type="file"
                  accept=".dxf"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      handleUploadDxf(file);
                      e.target.value = '';
                    }
                  }}
                />
              </div>
            </div>
          )}

          {/* Loading Overlay */}
          {isBusy && (
            <div className="pointer-events-none absolute right-3 top-3 z-30 flex items-center gap-2 rounded-md border border-blue-500/30 bg-blue-600 px-3 py-1.5 text-xs font-medium text-white shadow">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>處理中...</span>
            </div>
          )}

          {/* Toast Notification */}
          {toastMsg && (
            <div
              className={`absolute bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-md border px-4 py-2 text-xs font-medium shadow-lg ${
                isDark
                  ? 'border-slate-700 bg-slate-800 text-slate-100'
                  : 'border-slate-200 bg-white text-slate-800'
              }`}
            >
              {toastMsg}
            </div>
          )}
        </main>

        <RightSidebar
          onFocusIssue={(x, y) => setFocusTarget({ x, y, ts: Date.now() })}
          onRevalidate={runValidation}
          isValidating={isValidating}
        />
      </div>

      {/* Bottom Status Bar */}
      <footer
        className={`flex h-7 shrink-0 items-center justify-between border-t px-3 font-mono text-[11px] ${
          isDark
            ? 'border-slate-800 bg-slate-900 text-slate-400'
            : 'border-slate-200 bg-white text-slate-600'
        }`}
      >
        <div className="flex items-center gap-4">
          <span>
            座標：
            {cursorCoords
              ? `${Math.round(cursorCoords.x)}, ${Math.round(cursorCoords.y)} mm`
              : '—'}
          </span>
          <span>縮放：{Math.round(zoomPct)}%</span>
          <span>單位：{project?.base_plan.units ?? 'mm'}</span>
        </div>
        <div className="flex items-center gap-4">
          <span>版本：{activeVersion?.name ?? '尚未載入'}</span>
          <span
            className={
              activeConflictsCount > 0 ? 'font-semibold text-amber-500' : ''
            }
          >
            衝突數：{activeConflictsCount}
          </span>
        </div>
      </footer>

      {/* Modals */}
      <AiGenerateModal
        open={aiModalOpen}
        onClose={() => setAiModalOpen(false)}
        onGenerated={(count) => showToast(`已生成 ${count} 組 AI 配置方案`)}
      />

      <CompareModal
        open={compareModalOpen}
        onClose={() => setCompareModalOpen(false)}
        onExportVersionDxf={(vid) => handleExportDxf(vid)}
        onExportVersionPdf={(vid) => {
          setExportPdfVersionId(vid);
          setExportPdfModalOpen(true);
        }}
      />

      <ExportPdfModal
        open={exportPdfModalOpen}
        versionId={exportPdfVersionId}
        onClose={() => setExportPdfModalOpen(false)}
      />

      <CalibrateModal
        open={calibrateModalOpen}
        measuredPoints={measuredPoints}
        onStartCanvasPick={() => {
          setCalibrateModalOpen(false);
          setToolMode('calibrate');
          showToast('請在畫布上依序點選兩點以量測已知距離');
        }}
        onClose={() => setCalibrateModalOpen(false)}
        onCalibrated={() => {
          setMeasuredPoints(null);
          setFitTrigger((n) => n + 1);
          showToast('比例校正完成');
        }}
      />

      <ProjectModal
        open={projectModalOpen}
        onClose={() => setProjectModalOpen(false)}
        onNotify={showToast}
      />
    </div>
  );
}

export default App;
