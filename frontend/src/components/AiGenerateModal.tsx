import React, { useState } from 'react';
import { Check, Loader2, Sparkles, X } from 'lucide-react';
import { generateAiLayouts, recognizeRooms } from '../api/client';
import { DESIGN_THEME_LIST } from '../data/designThemes';
import { getActiveVersion, useProjectStore } from '../store/useProjectStore';
import type { DesignThemeId } from '../types';

interface AiGenerateModalProps {
  open: boolean;
  onClose: () => void;
  onGenerated?: (count: number) => void;
}

const STRATEGIES: { id: string; label: string; desc: string }[] = [
  { id: 'space_optimization', label: '空間最佳化', desc: '最大化動線寬度與收納機能' },
  { id: 'modern_minimalist', label: '現代極簡', desc: '俐落留白、精簡家具數量與視線通透' },
  { id: 'premium_modern', label: '精品現代', desc: '強調對稱軸線、客餐廚視覺焦點' },
  { id: 'family_friendly', label: '親子友善', desc: '預留寬敞安全走道與活動空間' },
  { id: 'flexible_multifunctional', label: '彈性多功能', desc: '兼顧居家辦公、接待與彈性使用' },
];

export const AiGenerateModal: React.FC<AiGenerateModalProps> = ({
  open,
  onClose,
  onGenerated,
}) => {
  const { project, workspaceTheme, addVersion, switchVersion, setProject } = useProjectStore();
  const isDark = workspaceTheme === 'dark';

  const activeVersion = getActiveVersion(project);
  const [selectedStrategies, setSelectedStrategies] = useState<string[]>(
    STRATEGIES.map((s) => s.id)
  );
  const [themeId, setThemeId] = useState<DesignThemeId>(
    activeVersion?.theme_id ?? 'modern_minimalist'
  );
  const [llmProvider, setLlmProvider] = useState<string>('local');
  const [apiKey, setApiKey] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open || !project) return null;

  const toggleStrategy = (id: string) => {
    setSelectedStrategies((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleGenerate = async () => {
    if (selectedStrategies.length === 0) {
      setErrorMsg('請至少選擇一種配置生成策略。');
      return;
    }
    setErrorMsg(null);
    setIsGenerating(true);
    try {
      const res = await generateAiLayouts({
        floor_plan: project.base_plan,
        rooms: project.rooms,
        strategies: selectedStrategies,
        theme_id: themeId,
        preferred_style: DESIGN_THEME_LIST.find((t) => t.id === themeId)?.name,
        llm_provider: llmProvider === 'local' ? null : llmProvider,
        llm_api_key: llmProvider === 'local' || !apiKey.trim() ? null : apiKey.trim(),
      });
      if (project.rooms.length === 0) {
        try {
          const recRooms = await recognizeRooms(project.base_plan);
          if (Array.isArray(recRooms) && recRooms.length > 0) {
            setProject({ ...project, rooms: recRooms });
          }
        } catch {
          // Ignore if room sync fails
        }
      }
      const versions = res.versions ?? [];
      for (const ver of versions) {
        addVersion(ver);
      }
      if (versions.length > 0) {
        switchVersion(versions[0].id);
      }
      onGenerated?.(versions.length);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI 生成配置失敗');
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        className={`flex max-h-[90vh] w-full max-w-xl flex-col rounded-lg border shadow-xl ${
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
            <Sparkles className="h-4 w-4 text-indigo-500" />
            <h2 className="text-sm font-bold">AI 智慧生成室內配置方案</h2>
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
          {/* Strategies */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="font-semibold">選擇配置策略（可複選，每種策略生成一組方案）</span>
              <button
                type="button"
                onClick={() =>
                  setSelectedStrategies(
                    selectedStrategies.length === STRATEGIES.length
                      ? []
                      : STRATEGIES.map((s) => s.id)
                  )
                }
                className="text-[11px] text-blue-500 hover:underline"
              >
                {selectedStrategies.length === STRATEGIES.length ? '取消全選' : '全選'}
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {STRATEGIES.map((s) => {
                const checked = selectedStrategies.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => toggleStrategy(s.id)}
                    className={`flex items-start gap-2 rounded border p-2.5 text-left transition ${
                      checked
                        ? isDark
                          ? 'border-indigo-500 bg-indigo-950/40'
                          : 'border-indigo-500 bg-indigo-50/70'
                        : isDark
                          ? 'border-slate-700 bg-slate-800/50 hover:border-slate-600'
                          : 'border-slate-200 bg-slate-50 hover:border-slate-300'
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        checked
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : isDark
                            ? 'border-slate-600'
                            : 'border-slate-300'
                      }`}
                    >
                      {checked && <Check className="h-3 w-3" />}
                    </span>
                    <div>
                      <div className="font-semibold">{s.label}</div>
                      <div className="mt-0.5 text-[11px] opacity-70">{s.desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Theme */}
          <div>
            <label className="mb-1.5 block font-semibold">套用設計風格主題</label>
            <select
              value={themeId}
              onChange={(e) => setThemeId(e.target.value as DesignThemeId)}
              className={`w-full rounded border px-3 py-2 text-xs ${
                isDark
                  ? 'border-slate-700 bg-slate-800 text-slate-100'
                  : 'border-slate-300 bg-white text-slate-900'
              }`}
            >
              {DESIGN_THEME_LIST.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} — {t.description}
                </option>
              ))}
            </select>
          </div>

          {/* LLM Provider */}
          <div
            className={`rounded border p-3 ${
              isDark ? 'border-slate-800 bg-slate-800/40' : 'border-slate-200 bg-slate-50'
            }`}
          >
            <label className="mb-1.5 block font-semibold">
              演算引擎 / LLM 輔助（選填）
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select
                value={llmProvider}
                onChange={(e) => setLlmProvider(e.target.value)}
                className={`rounded border px-2.5 py-1.5 text-xs ${
                  isDark
                    ? 'border-slate-700 bg-slate-900 text-slate-100'
                    : 'border-slate-300 bg-white text-slate-900'
                }`}
              >
                <option value="local">內建本地幾何引擎（免金鑰）</option>
                <option value="openai">OpenAI GPT 輔助建議</option>
                <option value="gemini">Google Gemini 輔助建議</option>
              </select>
              {llmProvider !== 'local' && (
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="輸入 API Key（僅本次請求使用）"
                  className={`rounded border px-2.5 py-1.5 text-xs ${
                    isDark
                      ? 'border-slate-700 bg-slate-900 text-slate-100'
                      : 'border-slate-300 bg-white text-slate-900'
                  }`}
                />
              )}
            </div>
          </div>

          {errorMsg && (
            <div className="rounded border border-red-400 bg-red-500/10 px-3 py-2 text-red-600 dark:text-red-400">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className={`flex items-center justify-end gap-2 border-t px-5 py-3 ${
            isDark ? 'border-slate-800' : 'border-slate-200'
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            className={`rounded border px-4 py-1.5 text-xs font-medium ${
              isDark
                ? 'border-slate-700 hover:bg-slate-800'
                : 'border-slate-300 hover:bg-slate-100'
            }`}
          >
            取消
          </button>
          <button
            type="button"
            disabled={isGenerating || selectedStrategies.length === 0}
            onClick={handleGenerate}
            className="inline-flex items-center gap-1.5 rounded bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {isGenerating ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                正在生成配置...
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                開始生成 ({selectedStrategies.length} 方案)
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
