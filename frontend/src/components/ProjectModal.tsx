import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  FolderOpen,
  Loader2,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  deleteProject,
  exportProjectJson,
  getProject,
  importProjectJson,
  listProjects,
  saveProject,
} from '../api/client';
import { useProjectStore } from '../store/useProjectStore';
import type { ProjectData, ProjectSummary } from '../types';

interface ProjectModalProps {
  open: boolean;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

export const ProjectModal: React.FC<ProjectModalProps> = ({
  open,
  onClose,
  onNotify,
}) => {
  const { project, workspaceTheme, setProject } = useProjectStore();
  const isDark = workspaceTheme === 'dark';

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectName, setProjectName] = useState(project?.name ?? '');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  const refreshList = async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const list = await listProjects();
      setProjects(list);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '無法讀取專案列表');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setProjectName(project?.name ?? '');
    refreshList();
  }, [open, project?.name]);

  if (!open) return null;

  const handleSaveCurrent = async () => {
    if (!project) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const updated: ProjectData = {
        ...project,
        name: projectName.trim() || project.name,
        updated_at: new Date().toISOString(),
      };
      const saved = await saveProject(updated);
      setProject(saved);
      await refreshList();
      onNotify?.(`專案「${saved.name}」已儲存`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '儲存專案失敗');
    } finally {
      setIsLoading(false);
    }
  };

  const handleOpenProject = async (id: string) => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const loaded = await getProject(id);
      setProject(loaded);
      onNotify?.(`已開啟專案「${loaded.name}」`);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '開啟專案失敗');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteProject = async (id: string) => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      await deleteProject(id);
      await refreshList();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '刪除專案失敗');
    } finally {
      setIsLoading(false);
    }
  };

  const handleExportJson = () => {
    if (!project) return;
    const blob = exportProjectJson(project);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name || 'project'}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = async (file: File) => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const imported = await importProjectJson(parsed);
      setProject(imported);
      await refreshList();
      onNotify?.(`已匯入專案「${imported.name}」`);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '匯入 JSON 專案檔失敗');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        className={`flex max-h-[88vh] w-full max-w-2xl flex-col rounded-lg border shadow-xl ${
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
            <FolderOpen className="h-4 w-4 text-blue-500" />
            <h2 className="text-sm font-bold">專案管理與 JSON 備份還原</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 opacity-70 hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5 text-xs">
          {/* Save Current Project */}
          {project && (
            <div
              className={`rounded border p-3 ${
                isDark ? 'border-slate-800 bg-slate-800/40' : 'border-slate-200 bg-slate-50'
              }`}
            >
              <div className="mb-2 font-semibold">儲存目前專案至資料庫</div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="輸入專案名稱"
                  className={`flex-1 rounded border px-2.5 py-1.5 text-xs ${
                    isDark
                      ? 'border-slate-700 bg-slate-900 text-slate-100'
                      : 'border-slate-300 bg-white text-slate-900'
                  }`}
                />
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={handleSaveCurrent}
                  className="inline-flex items-center gap-1 rounded bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  儲存專案
                </button>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className={`inline-flex items-center gap-1 rounded border px-3 py-1.5 font-medium ${
                    isDark
                      ? 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                      : 'border-slate-300 bg-white hover:bg-slate-100'
                  }`}
                >
                  <Download className="h-3.5 w-3.5" />
                  匯出 .json
                </button>
              </div>
            </div>
          )}

          {/* Import JSON */}
          <div className="flex items-center justify-between">
            <span className="font-semibold">
              已儲存專案列表 ({projects.length})
            </span>
            <div>
              <button
                type="button"
                onClick={() => jsonInputRef.current?.click()}
                className={`inline-flex items-center gap-1 rounded border px-3 py-1.5 font-medium ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                    : 'border-slate-300 bg-white hover:bg-slate-100'
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                匯入 .json 專案檔
              </button>
              <input
                ref={jsonInputRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    handleImportJson(file);
                    e.target.value = '';
                  }
                }}
              />
            </div>
          </div>

          {errorMsg && (
            <div className="rounded border border-red-400 bg-red-500/10 px-3 py-2 text-red-600 dark:text-red-400">
              {errorMsg}
            </div>
          )}

          {/* List */}
          {isLoading && projects.length === 0 ? (
            <div className="flex items-center justify-center py-8 opacity-70">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              讀取中...
            </div>
          ) : projects.length === 0 ? (
            <div className="py-8 text-center opacity-60">
              資料庫尚無已儲存的專案
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {projects.map((p) => (
                <div
                  key={p.id}
                  className={`flex items-center justify-between rounded border p-3 ${
                    isDark
                      ? 'border-slate-800 bg-slate-800/40'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="min-w-0 flex-1 pr-3">
                    <div className="truncate font-bold">{p.name}</div>
                    <div className="mt-0.5 text-[11px] opacity-70">
                      底圖：{p.filename} • {p.room_count} 間房 • {p.version_count} 個方案 •{' '}
                      {new Date(p.updated_at).toLocaleString('zh-TW')}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleOpenProject(p.id)}
                      className="rounded bg-blue-600 px-3 py-1 font-medium text-white hover:bg-blue-700"
                    >
                      開啟
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteProject(p.id)}
                      className="rounded border border-red-500/40 p-1.5 text-red-500 hover:bg-red-500/10"
                      title="刪除專案"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
