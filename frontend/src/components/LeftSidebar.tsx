import React, { useMemo, useState } from 'react';
import {
  Armchair,
  Check,
  Eraser,
  Eye,
  EyeOff,
  Home,
  Layers,
  Lock,
  Palette,
  PenTool,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { DESIGN_THEME_LIST } from '../data/designThemes';
import {
  FURNITURE_CATALOG,
  FURNITURE_CATEGORY_LABELS,
} from '../data/furnitureCatalog';
import { getActiveVersion, useProjectStore } from '../store/useProjectStore';
import type { FillPattern, FurnitureCategory } from '../types';

type LeftTab = 'furniture' | 'rooms' | 'layers' | 'themes';

interface LeftSidebarProps {
  onReRecognizeRooms: () => void;
  onFocusRoom?: (x: number, y: number) => void;
  isBusy?: boolean;
}

const ROOM_TYPE_LABELS: Record<string, string> = {
  living: '客廳',
  bedroom: '次臥',
  master_bedroom: '主臥',
  dining: '餐廳',
  kitchen: '廚房',
  bathroom: '衛浴',
  study: '書房',
  balcony: '陽台',
  hallway: '玄關',
  storage: '儲藏室',
  other: '其他',
};

const SQM_TO_PING = 0.3025;

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  onReRecognizeRooms,
  onFocusRoom,
  isBusy = false,
}) => {
  const {
    workspaceTheme,
    project,
    selectedRoomId,
    setSelectedRoomId,
    setSelectedIds,
    setToolMode,
    addFurniture,
    toggleLayer,
    applyDesignTheme,
    cadCleanHistory,
    deleteCadEntitiesByType,
    undoCadClean,
    customCatalog,
    addCustomFurniture,
    deleteCustomFurniture,
    deleteRoom,
  } = useProjectStore();

  const [activeTab, setActiveTab] = useState<LeftTab>('furniture');
  const [categoryFilter, setCategoryFilter] = useState<FurnitureCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Custom furniture creation form state
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customCategory, setCustomCategory] = useState<FurnitureCategory>('other');
  const [customWidth, setCustomWidth] = useState(1200);
  const [customDepth, setCustomDepth] = useState(600);
  const [customColor, setCustomColor] = useState('#334155');
  const [customFillColor, setCustomFillColor] = useState('#E2E8F0');
  const [customPattern, setCustomPattern] = useState<FillPattern>('solid');

  const isDark = workspaceTheme === 'dark';
  const activeVersion = getActiveVersion(project);

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const combined = [...customCatalog, ...FURNITURE_CATALOG];
    return combined.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.description ?? '').toLowerCase().includes(q) ||
        item.default_material.toLowerCase().includes(q)
      );
    });
  }, [categoryFilter, searchQuery, customCatalog]);

  const handleSaveCustomItem = (alsoAddToCanvas: boolean) => {
    const trimmed = customName.trim();
    if (!trimmed) return;
    const w = Math.max(50, Math.round(Number(customWidth) || 500));
    const d = Math.max(50, Math.round(Number(customDepth) || 500));
    const patternMaterial: Record<FillPattern, string> = {
      solid: '烤漆',
      wood: '實木',
      marble: '石材',
      tile: '磁磚',
      fabric: '布藝',
    };
    const created = addCustomFurniture({
      name: trimmed,
      category: customCategory,
      width: w,
      depth: d,
      default_color: customColor,
      default_fill_color: customFillColor,
      default_fill_pattern: customPattern,
      default_material: patternMaterial[customPattern] ?? '自訂材質',
      front_access_mm: 500,
      symbol_type: 'cabinet',
      description: '使用者自訂家具物件',
    });
    if (alsoAddToCanvas && project) {
      addFurniture(created);
    }
    setCustomName('');
    setShowCustomForm(false);
  };

  const handleToggleAllLayers = (visible: boolean) => {
    if (!project) return;
    for (const layer of project.base_plan.layers) {
      if (layer.visible !== visible) {
        toggleLayer(layer.name, 'visible');
      }
    }
  };

  const tabItems: { id: LeftTab; label: string; icon: React.ReactNode }[] = [
    { id: 'furniture', label: '家具圖庫', icon: <Armchair className="h-3.5 w-3.5" /> },
    { id: 'rooms', label: '房間清單', icon: <Home className="h-3.5 w-3.5" /> },
    { id: 'layers', label: 'CAD 圖層', icon: <Layers className="h-3.5 w-3.5" /> },
    { id: 'themes', label: '風格主題', icon: <Palette className="h-3.5 w-3.5" /> },
  ];

  return (
    <aside
      className={`flex h-full w-72 shrink-0 flex-col border-r ${
        isDark
          ? 'border-slate-800 bg-slate-900 text-slate-100'
          : 'border-slate-200 bg-white text-slate-800'
      }`}
    >
      {/* Tab Headers */}
      <div
        className={`grid grid-cols-4 border-b text-[11px] font-medium ${
          isDark ? 'border-slate-800 bg-slate-950/40' : 'border-slate-200 bg-slate-50'
        }`}
      >
        {tabItems.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-col items-center justify-center gap-1 border-b-2 py-2.5 transition ${
                active
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent opacity-70 hover:opacity-100'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-y-auto p-3">
        {/* 1. 家具圖庫 */}
        {activeTab === 'furniture' && (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 opacity-50" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜尋家具名稱或材質..."
                  className={`w-full rounded border py-1.5 pl-8 pr-2 text-xs outline-none focus:border-blue-500 ${
                    isDark
                      ? 'border-slate-700 bg-slate-800 text-slate-100 placeholder:text-slate-500'
                      : 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400'
                  }`}
                />
              </div>
              <button
                type="button"
                onClick={() => setShowCustomForm((v) => !v)}
                className={`inline-flex shrink-0 items-center gap-1 rounded px-2 py-1.5 text-[11px] font-medium transition ${
                  showCustomForm
                    ? 'bg-slate-600 text-white'
                    : 'bg-blue-600 text-white hover:bg-blue-700'
                }`}
                title="新增自訂尺寸家具至圖庫"
              >
                {showCustomForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                <span>自訂</span>
              </button>
            </div>

            {showCustomForm && (
              <div
                className={`flex flex-col gap-2 rounded border p-2.5 text-[11px] ${
                  isDark
                    ? 'border-blue-800/60 bg-slate-800/80'
                    : 'border-blue-200 bg-blue-50/60'
                }`}
              >
                <div className="font-semibold text-blue-600 dark:text-blue-400">
                  新增自訂家具物件
                </div>
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="物件名稱（例：訂製玄關櫃）"
                  className={`w-full rounded border px-2 py-1 text-xs outline-none focus:border-blue-500 ${
                    isDark
                      ? 'border-slate-700 bg-slate-900 text-slate-100'
                      : 'border-slate-300 bg-white text-slate-900'
                  }`}
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label className="mb-0.5 block text-[10px] opacity-70">分類</label>
                    <select
                      value={customCategory}
                      onChange={(e) => setCustomCategory(e.target.value as FurnitureCategory)}
                      className={`w-full rounded border px-1.5 py-1 text-[11px] ${
                        isDark
                          ? 'border-slate-700 bg-slate-900 text-slate-100'
                          : 'border-slate-300 bg-white text-slate-900'
                      }`}
                    >
                      {(Object.keys(FURNITURE_CATEGORY_LABELS) as FurnitureCategory[]).map(
                        (cat) => (
                          <option key={cat} value={cat}>
                            {FURNITURE_CATEGORY_LABELS[cat]}
                          </option>
                        )
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] opacity-70">材質樣式</label>
                    <select
                      value={customPattern}
                      onChange={(e) => setCustomPattern(e.target.value as FillPattern)}
                      className={`w-full rounded border px-1.5 py-1 text-[11px] ${
                        isDark
                          ? 'border-slate-700 bg-slate-900 text-slate-100'
                          : 'border-slate-300 bg-white text-slate-900'
                      }`}
                    >
                      <option value="solid">實心烤漆</option>
                      <option value="wood">木紋實木</option>
                      <option value="marble">大理石</option>
                      <option value="tile">磁磚格紋</option>
                      <option value="fabric">布藝織紋</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label className="mb-0.5 block text-[10px] opacity-70">寬度 (mm)</label>
                    <input
                      type="number"
                      min={50}
                      step={10}
                      value={customWidth}
                      onChange={(e) => setCustomWidth(Number(e.target.value) || 50)}
                      className={`w-full rounded border px-2 py-1 font-mono text-[11px] ${
                        isDark
                          ? 'border-slate-700 bg-slate-900 text-slate-100'
                          : 'border-slate-300 bg-white text-slate-900'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] opacity-70">深度 (mm)</label>
                    <input
                      type="number"
                      min={50}
                      step={10}
                      value={customDepth}
                      onChange={(e) => setCustomDepth(Number(e.target.value) || 50)}
                      className={`w-full rounded border px-2 py-1 font-mono text-[11px] ${
                        isDark
                          ? 'border-slate-700 bg-slate-900 text-slate-100'
                          : 'border-slate-300 bg-white text-slate-900'
                      }`}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <label className="flex items-center gap-1.5 text-[10px]">
                    <span className="opacity-70">線條</span>
                    <input
                      type="color"
                      value={customColor}
                      onChange={(e) => setCustomColor(e.target.value)}
                      className="h-5 w-7 cursor-pointer rounded border border-slate-300 bg-transparent p-0"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 text-[10px]">
                    <span className="opacity-70">填色</span>
                    <input
                      type="color"
                      value={customFillColor}
                      onChange={(e) => setCustomFillColor(e.target.value)}
                      className="h-5 w-7 cursor-pointer rounded border border-slate-300 bg-transparent p-0"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                  <button
                    type="button"
                    disabled={!customName.trim()}
                    onClick={() => handleSaveCustomItem(false)}
                    className={`rounded border px-2 py-1 text-[11px] font-medium ${
                      isDark
                        ? 'border-slate-600 bg-slate-700 text-slate-100 hover:bg-slate-600'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                    } disabled:opacity-40`}
                  >
                    儲存至圖庫
                  </button>
                  <button
                    type="button"
                    disabled={!customName.trim() || !project}
                    onClick={() => handleSaveCustomItem(true)}
                    className="rounded bg-blue-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-blue-700 disabled:opacity-40"
                  >
                    儲存並加入
                  </button>
                </div>
              </div>
            )}

            {/* Category Pills */}
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className={`rounded px-2 py-1 text-[11px] font-medium transition ${
                  categoryFilter === 'all'
                    ? 'bg-blue-600 text-white'
                    : isDark
                      ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                全部
              </button>
              {(Object.keys(FURNITURE_CATEGORY_LABELS) as FurnitureCategory[]).map(
                (cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`rounded px-2 py-1 text-[11px] font-medium transition ${
                      categoryFilter === cat
                        ? 'bg-blue-600 text-white'
                        : isDark
                          ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {FURNITURE_CATEGORY_LABELS[cat]}
                  </button>
                )
              )}
            </div>

            <div className="text-[11px] opacity-60">
              拖曳家具至畫布，或點擊「加入」放置於圖面中央
            </div>

            <div className="flex flex-col gap-1.5">
              {filteredCatalog.map((item) => (
                <div
                  key={item.id}
                  draggable={!!project}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(
                      'application/json',
                      JSON.stringify({ catalogId: item.id })
                    );
                    e.dataTransfer.setData('text/plain', item.id);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  className={`group flex items-center justify-between rounded border p-2 transition ${
                    project ? 'cursor-grab active:cursor-grabbing' : 'opacity-60'
                  } ${
                    isDark
                      ? 'border-slate-800 bg-slate-800/60 hover:border-slate-600'
                      : 'border-slate-200 bg-slate-50/70 hover:border-blue-300 hover:bg-blue-50/40'
                  }`}
                >
                  <div className="min-w-0 flex-1 pr-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm border"
                        style={{
                          backgroundColor: item.default_fill_color,
                          borderColor: item.default_color,
                        }}
                      />
                      <span className="truncate text-xs font-semibold">
                        {item.name}
                      </span>
                      {item.id.startsWith('custom_') && (
                        <span className="shrink-0 rounded bg-amber-500/15 px-1 py-0.2 text-[9px] font-medium text-amber-600 dark:text-amber-400">
                          自訂
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] opacity-70">
                      {item.width} × {item.depth} mm • {item.default_material}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {item.id.startsWith('custom_') && (
                      <button
                        type="button"
                        onClick={() => deleteCustomFurniture(item.id)}
                        className="rounded p-1 text-rose-500 opacity-70 hover:bg-rose-500/10 hover:opacity-100"
                        title="刪除此自訂家具"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!project}
                      onClick={() => addFurniture(item)}
                      className={`inline-flex shrink-0 items-center gap-0.5 rounded border px-2 py-1 text-[11px] font-medium transition ${
                        isDark
                          ? 'border-slate-600 bg-slate-700 text-slate-100 hover:bg-blue-600'
                          : 'border-slate-300 bg-white text-slate-700 hover:border-blue-500 hover:bg-blue-600 hover:text-white'
                      } disabled:opacity-40`}
                    >
                      <Plus className="h-3 w-3" />
                      加入
                    </button>
                  </div>
                </div>
              ))}
              {filteredCatalog.length === 0 && (
                <div className="py-8 text-center text-xs opacity-60">
                  找不到符合條件的家具項目
                </div>
              )}
            </div>
          </div>
        )}

        {/* 2. 房間清單 */}
        {activeTab === 'rooms' && (
          <div className="flex flex-col gap-2.5">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={!project || isBusy}
                onClick={onReRecognizeRooms}
                className={`inline-flex items-center justify-center gap-1 rounded border px-2 py-1.5 text-xs font-medium ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                    : 'border-slate-300 bg-white hover:bg-slate-50'
                } disabled:opacity-40`}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                重新自動辨識
              </button>
              <button
                type="button"
                disabled={!project}
                onClick={() => setToolMode('draw_room')}
                className="inline-flex items-center justify-center gap-1 rounded bg-blue-600 px-2 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
              >
                <PenTool className="h-3.5 w-3.5" />
                手動繪製房間
              </button>
            </div>

            {!project ? (
              <div className="py-8 text-center text-xs opacity-60">
                請先載入 DXF 平面圖
              </div>
            ) : project.rooms.length === 0 ? (
              <div className="py-8 text-center text-xs opacity-60">
                尚未辨識出封閉房間，請嘗試「重新自動辨識」或「手動繪製房間」。
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {/* Total Room Area Summary */}
                {(() => {
                  const totalSqm = project.rooms.reduce((s, r) => s + r.area_sqm, 0);
                  const totalPing = (totalSqm * SQM_TO_PING).toFixed(2);
                  return (
                    <div
                      className={`flex items-center justify-between rounded border px-2.5 py-1.5 text-[11px] font-medium ${
                        isDark
                          ? 'border-blue-800/50 bg-blue-950/30 text-blue-200'
                          : 'border-blue-200 bg-blue-50 text-blue-900'
                      }`}
                    >
                      <span>共 {project.rooms.length} 間空間</span>
                      <span className="font-mono font-semibold">
                        {totalSqm.toFixed(2)} m²（{totalPing} 坪）
                      </span>
                    </div>
                  );
                })()}

                {/* Structured Table List */}
                <div
                  className={`overflow-hidden rounded border ${
                    isDark ? 'border-slate-800' : 'border-slate-200'
                  }`}
                >
                  <table className="w-full border-collapse text-left text-[11px]">
                    <thead>
                      <tr
                        className={`border-b text-[10px] font-semibold opacity-75 ${
                          isDark
                            ? 'border-slate-800 bg-slate-800/70'
                            : 'border-slate-200 bg-slate-50'
                        }`}
                      >
                        <th className="px-2 py-1.5">空間名稱</th>
                        <th className="px-1.5 py-1.5 text-right">m²</th>
                        <th className="px-1.5 py-1.5 text-right">坪數</th>
                        <th className="w-7 px-1 py-1.5 text-center" />
                      </tr>
                    </thead>
                    <tbody>
                      {project.rooms.map((room) => {
                        const isSelected = selectedRoomId === room.id;
                        const ping = (room.area_sqm * SQM_TO_PING).toFixed(2);
                        return (
                          <tr
                            key={room.id}
                            onClick={() => {
                              setSelectedIds([]);
                              setSelectedRoomId(room.id);
                              if (onFocusRoom && room.polygon.length > 0) {
                                const cx =
                                  room.polygon.reduce((s, p) => s + p[0], 0) /
                                  room.polygon.length;
                                const cy =
                                  room.polygon.reduce((s, p) => s + p[1], 0) /
                                  room.polygon.length;
                                onFocusRoom(cx, cy);
                              }
                            }}
                            className={`cursor-pointer border-b last:border-b-0 transition ${
                              isSelected
                                ? isDark
                                  ? 'border-slate-800 bg-blue-950/50 text-blue-200'
                                  : 'border-slate-200 bg-blue-50 text-blue-900'
                                : isDark
                                  ? 'border-slate-800/80 hover:bg-slate-800/50'
                                  : 'border-slate-100 hover:bg-slate-50'
                            }`}
                          >
                            <td className="px-2 py-1.5">
                              <div className="truncate font-semibold">{room.name}</div>
                              <div className="text-[10px] opacity-60">
                                {ROOM_TYPE_LABELS[room.room_type] ?? room.room_type}
                              </div>
                            </td>
                            <td className="px-1.5 py-1.5 text-right font-mono">
                              {room.area_sqm.toFixed(1)}
                            </td>
                            <td className="px-1.5 py-1.5 text-right font-mono font-semibold">
                              {ping}
                            </td>
                            <td className="px-1 py-1.5 text-center">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteRoom(room.id);
                                }}
                                title="刪除此空間"
                                className="rounded p-1 text-rose-500 opacity-65 hover:bg-rose-500/10 hover:opacity-100"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 3. CAD 圖層 */}
        {activeTab === 'layers' && (
          <div className="flex flex-col gap-2.5">
            <div
              className={`flex items-start gap-2 rounded border p-2 text-[11px] ${
                isDark
                  ? 'border-blue-800/60 bg-blue-950/30 text-blue-200'
                  : 'border-blue-200 bg-blue-50 text-blue-800'
              }`}
            >
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                建築原始底圖已鎖定為唯讀參考圖層，確保配置過程不破壞原圖幾何資料。
              </span>
            </div>

            {!project ? (
              <div className="py-8 text-center text-xs opacity-60">
                尚未載入 CAD 圖層
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold opacity-75">
                    共 {project.base_plan.layers.length} 個圖層
                  </span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => handleToggleAllLayers(true)}
                      className={`rounded border px-2 py-0.5 text-[11px] ${
                        isDark
                          ? 'border-slate-700 hover:bg-slate-800'
                          : 'border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      全開
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleAllLayers(false)}
                      className={`rounded border px-2 py-0.5 text-[11px] ${
                        isDark
                          ? 'border-slate-700 hover:bg-slate-800'
                          : 'border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      全關
                    </button>
                  </div>
                </div>

                {/* 清理多餘底圖圖元 */}
                <div
                  className={`rounded border p-2 ${
                    isDark
                      ? 'border-slate-800 bg-slate-800/40'
                      : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-[11px] font-semibold">清理多餘底圖圖元</span>
                    <button
                      type="button"
                      disabled={cadCleanHistory.length === 0}
                      onClick={undoCadClean}
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] ${
                        isDark
                          ? 'border-slate-700 hover:bg-slate-700'
                          : 'border-slate-300 bg-white hover:bg-slate-100'
                      } disabled:opacity-40`}
                      title="復原上一次底圖清理"
                    >
                      <Undo2 className="h-3 w-3" />
                      復原 ({cadCleanHistory.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    <button
                      type="button"
                      onClick={() => setToolMode('clean_cad')}
                      className="inline-flex items-center justify-center gap-1 rounded bg-rose-600 px-1.5 py-1 text-[10px] font-medium text-white hover:bg-rose-700"
                      title="在畫布點選或框選刪除圖元"
                    >
                      <Eraser className="h-3 w-3" />
                      框選清理
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteCadEntitiesByType('text')}
                      className={`rounded border px-1.5 py-1 text-[10px] font-medium ${
                        isDark
                          ? 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                          : 'border-slate-300 bg-white hover:bg-slate-100'
                      }`}
                      title="清空目前可見圖層的所有文字"
                    >
                      清空文字
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteCadEntitiesByType('curve')}
                      className={`rounded border px-1.5 py-1 text-[10px] font-medium ${
                        isDark
                          ? 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                          : 'border-slate-300 bg-white hover:bg-slate-100'
                      }`}
                      title="清空目前可見圖層的所有圓弧與圓"
                    >
                      清空曲線
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  {project.base_plan.layers.map((layer) => (
                    <div
                      key={layer.name}
                      className={`flex items-center justify-between rounded border px-2 py-1.5 text-xs ${
                        isDark
                          ? 'border-slate-800 bg-slate-800/40'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleLayer(layer.name, 'visible')}
                          className="shrink-0 rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
                          title={layer.visible ? '隱藏圖層' : '顯示圖層'}
                        >
                          {layer.visible ? (
                            <Eye className="h-3.5 w-3.5 text-blue-500" />
                          ) : (
                            <EyeOff className="h-3.5 w-3.5 opacity-40" />
                          )}
                        </button>
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/20"
                          style={{ backgroundColor: layer.color || '#64748b' }}
                        />
                        <span
                          className={`truncate font-mono text-[11px] ${
                            layer.visible ? '' : 'opacity-45 line-through'
                          }`}
                        >
                          {layer.name}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="font-mono text-[10px] opacity-60">
                          {layer.entity_count}
                        </span>
                        <Lock className="h-3 w-3 opacity-35" />
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* 4. 風格主題 */}
        {activeTab === 'themes' && (
          <div className="flex flex-col gap-2.5">
            <div className="text-[11px] opacity-70">
              一鍵套用室內設計風格色彩與材質（不改變建築尺寸與家具位置）
            </div>
            <div className="flex flex-col gap-2">
              {DESIGN_THEME_LIST.map((theme) => {
                const isActive = activeVersion?.theme_id === theme.id;
                return (
                  <div
                    key={theme.id}
                    className={`rounded border p-2.5 transition ${
                      isActive
                        ? isDark
                          ? 'border-blue-500 bg-blue-950/30'
                          : 'border-blue-500 bg-blue-50/70'
                        : isDark
                          ? 'border-slate-800 bg-slate-800/50'
                          : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold">{theme.name}</span>
                      {isActive && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-blue-600 px-1.5 py-0.5 text-[10px] text-white">
                          <Check className="h-2.5 w-2.5" />
                          使用中
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] opacity-75">{theme.description}</p>
                    <div className="mt-2 flex items-center justify-between">
                      <div className="flex items-center gap-1">
                        {theme.swatches.map((hex) => (
                          <span
                            key={hex}
                            title={hex}
                            className="h-4 w-4 rounded-sm border border-black/15"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        disabled={!project}
                        onClick={() => applyDesignTheme(theme.id, true)}
                        className={`rounded px-2 py-1 text-[11px] font-medium transition ${
                          isActive
                            ? 'bg-blue-600 text-white'
                            : isDark
                              ? 'bg-slate-700 text-slate-100 hover:bg-blue-600'
                              : 'bg-slate-100 text-slate-800 hover:bg-blue-600 hover:text-white'
                        } disabled:opacity-40`}
                      >
                        套用主題
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
