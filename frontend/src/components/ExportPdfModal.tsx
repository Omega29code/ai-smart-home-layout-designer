import React, { useEffect, useState } from 'react';
import { Download, FileDown, Loader2, RefreshCw, X } from 'lucide-react';
import { exportPdf } from '../api/client';
import { useProjectStore } from '../store/useProjectStore';
import type { PdfExportOptions } from '../types';

interface ExportPdfModalProps {
  open: boolean;
  versionId?: string | null;
  onClose: () => void;
}

export const ExportPdfModal: React.FC<ExportPdfModalProps> = ({
  open,
  versionId,
  onClose,
}) => {
  const { project, workspaceTheme } = useProjectStore();
  const isDark = workspaceTheme === 'dark';

  const targetVersionId = versionId || project?.active_version_id || '';
  const targetVersion =
    project?.versions.find((v) => v.id === targetVersionId) ??
    project?.versions[0];

  const [options, setOptions] = useState<PdfExportOptions>({
    paper_size: 'A3',
    custom_width_mm: 420,
    custom_height_mm: 297,
    orientation: 'landscape',
    scale: 'auto',
    color_mode: 'color',
    title: project?.name ? `${project.name} — 室內平面配置圖` : '室內平面配置圖',
    show_dimensions: true,
    show_room_labels: true,
    show_legend: true,
  });

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open && project) {
      setOptions((prev) => ({
        ...prev,
        title: `${project.name}${targetVersion ? ` (${targetVersion.name})` : ''}`,
      }));
    }
  }, [open, project, targetVersion]);

  const generatePreview = async () => {
    if (!project || !targetVersionId) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const blob = await exportPdf(project, targetVersionId, options);
      setPdfBlob(blob);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(blob);
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF 預覽產生失敗');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    generatePreview();
    return () => {
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, targetVersionId]);

  if (!open || !project) return null;

  const handleDownload = () => {
    if (!pdfBlob) return;
    const url = URL.createObjectURL(pdfBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name || 'floorplan'}_${targetVersion?.name || 'layout'}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const inputCls = `w-full rounded border px-2.5 py-1.5 text-xs ${
    isDark
      ? 'border-slate-700 bg-slate-800 text-slate-100'
      : 'border-slate-300 bg-white text-slate-900'
  }`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        className={`flex h-[88vh] w-full max-w-5xl flex-col rounded-lg border shadow-xl ${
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
            <FileDown className="h-4 w-4 text-blue-500" />
            <h2 className="text-sm font-bold">
              匯出工程圖面 PDF {targetVersion ? `— ${targetVersion.name}` : ''}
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

        {/* Content: Settings left + Live PDF Iframe right */}
        <div className="flex flex-1 overflow-hidden">
          {/* Left Options */}
          <div
            className={`flex w-72 shrink-0 flex-col gap-3 overflow-y-auto border-r p-4 text-xs ${
              isDark ? 'border-slate-800' : 'border-slate-200'
            }`}
          >
            <div>
              <label className="mb-1 block font-semibold">圖紙標題</label>
              <input
                type="text"
                value={options.title}
                onChange={(e) =>
                  setOptions((o) => ({ ...o, title: e.target.value }))
                }
                className={inputCls}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block font-semibold">紙張尺寸</label>
                <select
                  value={options.paper_size}
                  onChange={(e) =>
                    setOptions((o) => ({
                      ...o,
                      paper_size: e.target.value as PdfExportOptions['paper_size'],
                    }))
                  }
                  className={inputCls}
                >
                  <option value="A4">A4 (210×297)</option>
                  <option value="A3">A3 (297×420)</option>
                  <option value="custom">自訂尺寸</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold">頁面方向</label>
                <select
                  value={options.orientation}
                  onChange={(e) =>
                    setOptions((o) => ({
                      ...o,
                      orientation: e.target.value as PdfExportOptions['orientation'],
                    }))
                  }
                  className={inputCls}
                >
                  <option value="landscape">橫向</option>
                  <option value="portrait">直向</option>
                </select>
              </div>
            </div>

            {options.paper_size === 'custom' && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block font-semibold">寬度 (mm)</label>
                  <input
                    type="number"
                    min={100}
                    max={1500}
                    value={options.custom_width_mm ?? 420}
                    onChange={(e) =>
                      setOptions((o) => ({
                        ...o,
                        custom_width_mm: Number(e.target.value) || 420,
                      }))
                    }
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">高度 (mm)</label>
                  <input
                    type="number"
                    min={100}
                    max={1500}
                    value={options.custom_height_mm ?? 297}
                    onChange={(e) =>
                      setOptions((o) => ({
                        ...o,
                        custom_height_mm: Number(e.target.value) || 297,
                      }))
                    }
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block font-semibold">出圖比例尺</label>
                <select
                  value={options.scale}
                  onChange={(e) =>
                    setOptions((o) => ({
                      ...o,
                      scale: e.target.value as PdfExportOptions['scale'],
                    }))
                  }
                  className={inputCls}
                >
                  <option value="auto">自動適配</option>
                  <option value="1:50">1:50</option>
                  <option value="1:100">1:100</option>
                  <option value="1:150">1:150</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold">色彩模式</label>
                <select
                  value={options.color_mode}
                  onChange={(e) =>
                    setOptions((o) => ({
                      ...o,
                      color_mode: e.target.value as PdfExportOptions['color_mode'],
                    }))
                  }
                  className={inputCls}
                >
                  <option value="color">彩色線條</option>
                  <option value="bw">黑白工程圖</option>
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-1">
              <div className="font-semibold">圖面顯示選項</div>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={options.show_dimensions}
                  onChange={(e) =>
                    setOptions((o) => ({
                      ...o,
                      show_dimensions: e.target.checked,
                    }))
                  }
                  className="accent-blue-600"
                />
                <span>顯示尺寸標註</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={options.show_room_labels}
                  onChange={(e) =>
                    setOptions((o) => ({
                      ...o,
                      show_room_labels: e.target.checked,
                    }))
                  }
                  className="accent-blue-600"
                />
                <span>顯示房間名稱與坪數標籤</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={options.show_legend}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, show_legend: e.target.checked }))
                  }
                  className="accent-blue-600"
                />
                <span>顯示家具圖例清單</span>
              </label>
            </div>

            <button
              type="button"
              disabled={isLoading}
              onClick={generatePreview}
              className={`mt-2 inline-flex items-center justify-center gap-1.5 rounded border py-2 font-medium ${
                isDark
                  ? 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                  : 'border-slate-300 bg-slate-50 hover:bg-slate-100'
              } disabled:opacity-50`}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`}
              />
              更新即時預覽
            </button>

            <button
              type="button"
              disabled={!pdfBlob || isLoading}
              onClick={handleDownload}
              className="mt-auto inline-flex items-center justify-center gap-1.5 rounded bg-blue-600 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              下載 PDF 檔案
            </button>
          </div>

          {/* Right Live Preview */}
          <div
            className={`relative flex flex-1 items-center justify-center ${
              isDark ? 'bg-slate-950' : 'bg-slate-100'
            }`}
          >
            {isLoading && (
              <div className="flex flex-col items-center gap-2 text-xs opacity-75">
                <Loader2 className="h-6 w-6 animate-spin text-blue-500" />
                <span>正在產生即時 PDF 預覽...</span>
              </div>
            )}
            {!isLoading && errorMsg && (
              <div className="max-w-md rounded border border-red-400 bg-red-500/10 p-4 text-xs text-red-600 dark:text-red-400">
                {errorMsg}
              </div>
            )}
            {!isLoading && !errorMsg && previewUrl && (
              <iframe
                title="PDF 即時預覽"
                src={previewUrl}
                className="h-full w-full border-0"
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
