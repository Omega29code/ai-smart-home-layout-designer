import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  Crosshair,
  Download,
  Eraser,
  FileDown,
  FolderOpen,
  GitCompare,
  Grid,
  Hand,
  Magnet,
  Maximize2,
  Moon,
  MousePointer2,
  PenTool,
  Redo2,
  Ruler,
  Save,
  Sparkles,
  Sun,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  listWorkspaceDxf,
  type WorkspaceDxfFile,
} from '../api/client';
import { useProjectStore } from '../store/useProjectStore';

interface TopToolbarProps {
  onUploadDxf: (file: File) => void;
  onLoadWorkspaceDxf: (filename: string) => void;
  onLoadSampleDxf: (sampleName: 'sample_2br' | 'sample_3br') => void;
  onQuickSave: () => void;
  onOpenProjectModal: () => void;
  onOpenCalibrateModal: () => void;
  onOpenAiModal: () => void;
  onOpenCompareModal: () => void;
  onOpenExportPdfModal: () => void;
  onExportDxf: () => void;
  onFitView: () => void;
  isBusy?: boolean;
}

export const TopToolbar: React.FC<TopToolbarProps> = ({
  onUploadDxf,
  onLoadWorkspaceDxf,
  onLoadSampleDxf,
  onQuickSave,
  onOpenProjectModal,
  onOpenCalibrateModal,
  onOpenAiModal,
  onOpenCompareModal,
  onOpenExportPdfModal,
  onExportDxf,
  onFitView,
  isBusy = false,
}) => {
  const {
    workspaceTheme,
    toggleWorkspaceTheme,
    project,
    toolMode,
    setToolMode,
    gridEnabled,
    setGridEnabled,
    snapEnabled,
    setSnapEnabled,
    cadSnapEnabled,
    toggleCadSnap,
    gridSizeMm,
    setGridSizeMm,
    showDimensions,
    setShowDimensions,
    showRoomOverlays,
    setShowRoomOverlays,
    showValidation,
    setShowValidation,
    historyPast,
    historyFuture,
    undo,
    redo,
    switchVersion,
  } = useProjectStore();

  const [dxfMenuOpen, setDxfMenuOpen] = useState(false);
  const [dxfMenuPos, setDxfMenuPos] = useState<{ top: number; left: number }>({
    top: 48,
    left: 12,
  });
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceDxfFile[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);

  const isDark = workspaceTheme === 'dark';

  useEffect(() => {
    if (!dxfMenuOpen) return;
    listWorkspaceDxf()
      .then((res) => setWorkspaceFiles(res.files || []))
      .catch(() => setWorkspaceFiles([]));
  }, [dxfMenuOpen]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setDxfMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const btnBase = `inline-flex items-center gap-1.5 rounded px-2 py-1.5 text-xs font-medium transition select-none`;
  const btnNormal = isDark
    ? 'text-slate-200 hover:bg-slate-800 disabled:opacity-40'
    : 'text-slate-700 hover:bg-slate-100 disabled:opacity-40';
  const btnActive = isDark
    ? 'bg-blue-600 text-white hover:bg-blue-500'
    : 'bg-blue-600 text-white hover:bg-blue-700';
  const btnToggleOn = isDark
    ? 'bg-slate-700 text-blue-300 border border-blue-500/40'
    : 'bg-blue-50 text-blue-700 border border-blue-300';
  const divider = `mx-1 h-5 w-px ${isDark ? 'bg-slate-700' : 'bg-slate-200'}`;

  return (
    <header
      className={`flex h-12 shrink-0 items-center justify-between border-b px-3 ${
        isDark
          ? 'border-slate-800 bg-slate-900 text-slate-100'
          : 'border-slate-200 bg-white text-slate-800'
      }`}
    >
      {/* Left: Brand + File + Undo/Redo + Tools */}
      <div className="flex items-center gap-1 overflow-x-auto">
        <div className="mr-2 flex items-center gap-2 pr-1">
          <div className="flex h-7 w-7 items-center justify-center rounded bg-blue-600 text-xs font-bold text-white">
            CAD
          </div>
          <span className="hidden text-sm font-bold tracking-tight xl:inline">
            AI 室內平面配置
          </span>
        </div>

        {/* Open DXF Dropdown */}
        <div className="relative" ref={menuRef}>
          <button
            ref={menuTriggerRef}
            type="button"
            disabled={isBusy}
            onClick={() => {
              setDxfMenuOpen((v) => {
                const next = !v;
                if (next && menuTriggerRef.current) {
                  const rect = menuTriggerRef.current.getBoundingClientRect();
                  setDxfMenuPos({ top: rect.bottom + 4, left: rect.left });
                }
                return next;
              });
            }}
            className={`${btnBase} border ${
              isDark
                ? 'border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <FolderOpen className="h-3.5 w-3.5 text-blue-500" />
            <span>開啟 DXF</span>
            <ChevronDown className="h-3 w-3 opacity-70" />
          </button>

          {dxfMenuOpen && (
            <div
              style={{ top: dxfMenuPos.top, left: dxfMenuPos.left }}
              className={`fixed z-[9999] w-64 rounded-md border py-1 shadow-xl ${
                isDark
                  ? 'border-slate-700 bg-slate-900 text-slate-100'
                  : 'border-slate-200 bg-white text-slate-800'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setDxfMenuOpen(false);
                  fileInputRef.current?.click();
                }}
                className={`flex w-full items-center gap-2 px-3 py-2 text-left text-xs ${
                  isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                }`}
              >
                <Upload className="h-3.5 w-3.5 text-blue-500" />
                <span>上傳本機 .dxf 檔案...</span>
              </button>

              <div
                className={`my-1 border-t px-3 pt-1.5 text-[10px] font-semibold uppercase tracking-wider opacity-60 ${
                  isDark ? 'border-slate-800' : 'border-slate-100'
                }`}
              >
                工作區圖檔
              </div>
              <button
                type="button"
                onClick={() => {
                  setDxfMenuOpen(false);
                  onLoadWorkspaceDxf('A6-6F.dxf');
                }}
                className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs ${
                  isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                }`}
              >
                <span className="font-medium">載入工作區 A6-6F.dxf</span>
                <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] text-blue-500">
                  實測圖
                </span>
              </button>
              {workspaceFiles
                .filter((f) => f.filename !== 'A6-6F.dxf')
                .map((f) => (
                  <button
                    key={f.filename}
                    type="button"
                    onClick={() => {
                      setDxfMenuOpen(false);
                      onLoadWorkspaceDxf(f.filename);
                    }}
                    className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs ${
                      isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                    }`}
                  >
                    <span className="truncate">{f.filename}</span>
                    <span className="text-[10px] opacity-60">
                      {(f.size_bytes / 1024).toFixed(0)} KB
                    </span>
                  </button>
                ))}

              <div
                className={`my-1 border-t px-3 pt-1.5 text-[10px] font-semibold uppercase tracking-wider opacity-60 ${
                  isDark ? 'border-slate-800' : 'border-slate-100'
                }`}
              >
                內建標準範例
              </div>
              <button
                type="button"
                onClick={() => {
                  setDxfMenuOpen(false);
                  onLoadSampleDxf('sample_2br');
                }}
                className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs ${
                  isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                }`}
              >
                <span>2房1廳標準宅</span>
                <span className="text-[10px] opacity-60">範例</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDxfMenuOpen(false);
                  onLoadSampleDxf('sample_3br');
                }}
                className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs ${
                  isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                }`}
              >
                <span>3房2廳標準宅</span>
                <span className="text-[10px] opacity-60">範例</span>
              </button>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept=".dxf"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                onUploadDxf(file);
                e.target.value = '';
              }
            }}
          />
        </div>

        {/* Project Management & Quick Save */}
        <button
          type="button"
          onClick={onOpenProjectModal}
          className={`${btnBase} ${btnNormal}`}
          title="開啟／管理專案"
        >
          <span>專案管理</span>
        </button>
        <button
          type="button"
          disabled={!project || isBusy}
          onClick={onQuickSave}
          className={`${btnBase} ${btnNormal}`}
          title="快速儲存專案至資料庫"
        >
          <Save className="h-3.5 w-3.5" />
          <span className="hidden md:inline">儲存</span>
        </button>

        <div className={divider} />

        {/* Undo / Redo */}
        <button
          type="button"
          disabled={!project || historyPast.length === 0}
          onClick={undo}
          className={`${btnBase} ${btnNormal}`}
          title="復原 (Ctrl+Z)"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!project || historyFuture.length === 0}
          onClick={redo}
          className={`${btnBase} ${btnNormal}`}
          title="重做 (Ctrl+Y)"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>

        <div className={divider} />

        {/* Tool Modes */}
        <button
          type="button"
          onClick={() => setToolMode('select')}
          className={`${btnBase} ${toolMode === 'select' ? btnActive : btnNormal}`}
          title="選取與移動 (V)"
        >
          <MousePointer2 className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">選取</span>
        </button>
        <button
          type="button"
          onClick={() => setToolMode('pan')}
          className={`${btnBase} ${toolMode === 'pan' ? btnActive : btnNormal}`}
          title="平移畫布 (H / 空白鍵)"
        >
          <Hand className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">平移</span>
        </button>
        <button
          type="button"
          disabled={!project}
          onClick={() => setToolMode('draw_room')}
          className={`${btnBase} ${toolMode === 'draw_room' ? btnActive : btnNormal}`}
          title="手動繪製房間多邊形"
        >
          <PenTool className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">繪製房間</span>
        </button>
        <button
          type="button"
          disabled={!project}
          onClick={() => {
            setToolMode('calibrate');
            onOpenCalibrateModal();
          }}
          className={`${btnBase} ${toolMode === 'calibrate' ? btnActive : btnNormal}`}
          title="比例校正／單位設定"
        >
          <Ruler className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">比例校正</span>
        </button>
        <button
          type="button"
          disabled={!project}
          onClick={() => setToolMode(toolMode === 'clean_cad' ? 'select' : 'clean_cad')}
          className={`${btnBase} ${toolMode === 'clean_cad' ? btnActive : btnNormal}`}
          title="清理匯入的 DXF 多餘文字、曲線或線段"
        >
          <Eraser className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">清理底圖</span>
        </button>

        <div className={divider} />

        {/* Grid, Snap, Dimensions, Validation Toggles */}
        <button
          type="button"
          onClick={() => setGridEnabled(!gridEnabled)}
          className={`${btnBase} ${gridEnabled ? btnToggleOn : btnNormal}`}
          title="顯示／隱藏格線"
        >
          <Grid className="h-3.5 w-3.5" />
        </button>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setSnapEnabled(!snapEnabled)}
            className={`${btnBase} ${snapEnabled ? btnToggleOn : btnNormal}`}
            title="格線吸附"
          >
            <Magnet className="h-3.5 w-3.5" />
          </button>
          <select
            value={gridSizeMm}
            onChange={(e) => setGridSizeMm(Number(e.target.value))}
            title="吸附格距 (mm)"
            className={`rounded border px-1 py-1 font-mono text-[11px] ${
              isDark
                ? 'border-slate-700 bg-slate-800 text-slate-200'
                : 'border-slate-300 bg-white text-slate-700'
            }`}
          >
            <option value={1}>1mm</option>
            <option value={5}>5mm</option>
            <option value={10}>10mm</option>
            <option value={20}>20mm</option>
            <option value={50}>50mm</option>
            <option value={100}>100mm</option>
            <option value={200}>200mm</option>
            <option value={500}>500mm</option>
          </select>
        </div>
        <button
          type="button"
          onClick={toggleCadSnap}
          className={`${btnBase} ${cadSnapEnabled ? btnToggleOn : btnNormal}`}
          title="開啟/關閉 CAD 牆面與邊角自動切齊（拖曳時按住 Alt 可暫時停用）"
        >
          <Crosshair className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">牆角吸附</span>
        </button>
        <button
          type="button"
          onClick={() => setShowDimensions(!showDimensions)}
          className={`${btnBase} ${showDimensions ? btnToggleOn : btnNormal}`}
          title="顯示尺寸標註"
        >
          <span className="text-[11px]">標註</span>
        </button>
        <button
          type="button"
          onClick={() => setShowRoomOverlays(!showRoomOverlays)}
          className={`${btnBase} ${showRoomOverlays ? btnToggleOn : btnNormal}`}
          title="顯示／隱藏畫布上的房間多邊形框線（空間坪數請見左側房間清單）"
        >
          <span className="text-[11px]">房間框線</span>
        </button>
        <button
          type="button"
          onClick={() => setShowValidation(!showValidation)}
          className={`${btnBase} ${showValidation ? btnToggleOn : btnNormal}`}
          title="顯示衝突檢查標記"
        >
          <AlertCircle className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">衝突檢查</span>
        </button>
      </div>

      {/* Right: AI Generate, Compare, Export, Version Switcher, Fit, Theme */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={!project || isBusy}
          onClick={onOpenAiModal}
          className={`${btnBase} bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40`}
          title="AI 智慧生成室內配置方案"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>AI 生成配置</span>
        </button>

        <button
          type="button"
          disabled={!project}
          onClick={onOpenCompareModal}
          className={`${btnBase} ${btnNormal}`}
          title="多方案並排比較"
        >
          <GitCompare className="h-3.5 w-3.5" />
          <span className="hidden md:inline">方案比較</span>
        </button>

        <div className={divider} />

        <button
          type="button"
          disabled={!project || isBusy}
          onClick={onExportDxf}
          className={`${btnBase} ${btnNormal}`}
          title="匯出 CAD DXF 檔案"
        >
          <Download className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">匯出 DXF</span>
        </button>
        <button
          type="button"
          disabled={!project}
          onClick={onOpenExportPdfModal}
          className={`${btnBase} ${btnNormal}`}
          title="匯出工程圖面 PDF"
        >
          <FileDown className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">匯出 PDF</span>
        </button>

        {/* Version Quick Switcher */}
        {project && project.versions.length > 0 && (
          <select
            value={project.active_version_id}
            onChange={(e) => switchVersion(e.target.value)}
            title="切換設計版本"
            className={`max-w-[140px] truncate rounded border px-2 py-1 text-xs font-medium ${
              isDark
                ? 'border-slate-700 bg-slate-800 text-slate-100'
                : 'border-slate-300 bg-slate-50 text-slate-800'
            }`}
          >
            {project.versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        )}

        <button
          type="button"
          disabled={!project}
          onClick={onFitView}
          className={`${btnBase} ${btnNormal}`}
          title="縮放至全圖適配"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={toggleWorkspaceTheme}
          className={`${btnBase} ${btnNormal}`}
          title={isDark ? '切換為淺色工作區' : '切換為深色工作區'}
        >
          {isDark ? (
            <Sun className="h-3.5 w-3.5 text-amber-400" />
          ) : (
            <Moon className="h-3.5 w-3.5 text-slate-600" />
          )}
        </button>
      </div>
    </header>
  );
};
