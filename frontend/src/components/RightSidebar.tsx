import React from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  Copy,
  Lock,
  Trash2,
  Unlock,
} from 'lucide-react';
import { DESIGN_THEMES } from '../data/designThemes';
import { getActiveVersion, useProjectStore } from '../store/useProjectStore';
import type { FillPattern, RoomType } from '../types';
import { ValidationPanel } from './ValidationPanel';

interface RightSidebarProps {
  onFocusIssue?: (x: number, y: number, furnitureIds: string[]) => void;
  onRevalidate?: () => void;
  isValidating?: boolean;
}

const FILL_PATTERNS: { value: FillPattern; label: string }[] = [
  { value: 'solid', label: '實心填滿' },
  { value: 'wood', label: '木紋' },
  { value: 'marble', label: '大理石紋' },
  { value: 'tile', label: '磁磚格線' },
  { value: 'fabric', label: '布藝織紋' },
];

const ROOM_TYPES: { value: RoomType; label: string }[] = [
  { value: 'living', label: '客廳' },
  { value: 'master_bedroom', label: '主臥' },
  { value: 'bedroom', label: '次臥' },
  { value: 'dining', label: '餐廳' },
  { value: 'kitchen', label: '廚房' },
  { value: 'bathroom', label: '衛浴' },
  { value: 'study', label: '書房' },
  { value: 'balcony', label: '陽台' },
  { value: 'hallway', label: '玄關' },
  { value: 'storage', label: '儲藏室' },
  { value: 'other', label: '其他' },
];

export const RightSidebar: React.FC<RightSidebarProps> = ({
  onFocusIssue,
  onRevalidate,
  isValidating = false,
}) => {
  const {
    workspaceTheme,
    project,
    selectedIds,
    selectedRoomId,
    gridSizeMm,
    updateFurniture,
    deleteSelected,
    duplicateSelected,
    alignSelected,
    updateRoom,
    deleteRoom,
  } = useProjectStore();

  const isDark = workspaceTheme === 'dark';
  const activeVersion = getActiveVersion(project);

  const selectedFurniture =
    activeVersion?.furniture.filter((f) => selectedIds.includes(f.id)) ?? [];
  const singleItem = selectedFurniture.length === 1 ? selectedFurniture[0] : null;
  const selectedRoom =
    project?.rooms.find((r) => r.id === selectedRoomId) ?? null;

  const inputCls = `w-full rounded border px-2 py-1 text-xs outline-none focus:border-blue-500 ${
    isDark
      ? 'border-slate-700 bg-slate-800 text-slate-100'
      : 'border-slate-300 bg-white text-slate-900'
  }`;
  const labelCls = 'mb-1 block text-[11px] font-medium opacity-75';

  const handleDistribute = (axis: 'x' | 'y') => {
    if (selectedFurniture.length < 3) return;
    const sorted = [...selectedFurniture].sort((a, b) =>
      axis === 'x' ? a.x - b.x : a.y - b.y
    );
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const span =
      axis === 'x' ? last.x - first.x : last.y - first.y;
    const step = span / (sorted.length - 1);

    sorted.forEach((item, idx) => {
      if (idx === 0 || idx === sorted.length - 1) return;
      const newVal = Math.round((axis === 'x' ? first.x : first.y) + step * idx);
      updateFurniture(
        item.id,
        axis === 'x' ? { x: newVal } : { y: newVal },
        idx === 1
      );
    });
  };

  return (
    <aside
      className={`flex h-full w-80 shrink-0 flex-col border-l ${
        isDark
          ? 'border-slate-800 bg-slate-900 text-slate-100'
          : 'border-slate-200 bg-white text-slate-800'
      }`}
    >
      <div
        className={`flex h-10 shrink-0 items-center justify-between border-b px-3 text-xs font-bold ${
          isDark ? 'border-slate-800 bg-slate-950/40' : 'border-slate-200 bg-slate-50'
        }`}
      >
        <span>
          {singleItem
            ? '家具屬性編輯'
            : selectedFurniture.length > 1
              ? `已選取 ${selectedFurniture.length} 項家具`
              : selectedRoom
                ? '房間屬性編輯'
                : '版本資訊與空間驗證'}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {!project ? (
          <div className="py-10 text-center text-xs opacity-60">
            請先開啟或載入平面圖以檢視屬性與空間驗證
          </div>
        ) : singleItem ? (
          /* Single Furniture Inspector */
          <div className="flex flex-col gap-3 text-xs">
            <div>
              <label className={labelCls}>家具名稱</label>
              <input
                type="text"
                value={singleItem.name}
                onChange={(e) =>
                  updateFurniture(singleItem.id, { name: e.target.value })
                }
                className={inputCls}
              />
            </div>

            {/* Dimensions + Aspect Lock */}
            <div
              className={`rounded border p-2.5 ${
                isDark ? 'border-slate-800 bg-slate-800/40' : 'border-slate-200 bg-slate-50'
              }`}
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="font-semibold">尺寸與比例 (mm)</span>
                <button
                  type="button"
                  onClick={() =>
                    updateFurniture(singleItem.id, {
                      lock_aspect: !singleItem.lock_aspect,
                    })
                  }
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] ${
                    singleItem.lock_aspect
                      ? 'bg-blue-600 text-white'
                      : isDark
                        ? 'bg-slate-700 text-slate-300'
                        : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {singleItem.lock_aspect ? (
                    <Lock className="h-3 w-3" />
                  ) : (
                    <Unlock className="h-3 w-3" />
                  )}
                  鎖定比例
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={labelCls}>寬度 (mm)</label>
                  <input
                    type="number"
                    min={100}
                    step={10}
                    value={Math.round(singleItem.width)}
                    onChange={(e) => {
                      const nextW = Math.max(100, Number(e.target.value) || 100);
                      if (singleItem.lock_aspect && singleItem.width > 0) {
                        const ratio = singleItem.depth / singleItem.width;
                        updateFurniture(singleItem.id, {
                          width: nextW,
                          depth: Math.max(100, Math.round(nextW * ratio)),
                        });
                      } else {
                        updateFurniture(singleItem.id, { width: nextW });
                      }
                    }}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelCls}>深度 (mm)</label>
                  <input
                    type="number"
                    min={100}
                    step={10}
                    value={Math.round(singleItem.depth)}
                    onChange={(e) => {
                      const nextD = Math.max(100, Number(e.target.value) || 100);
                      if (singleItem.lock_aspect && singleItem.depth > 0) {
                        const ratio = singleItem.width / singleItem.depth;
                        updateFurniture(singleItem.id, {
                          depth: nextD,
                          width: Math.max(100, Math.round(nextD * ratio)),
                        });
                      } else {
                        updateFurniture(singleItem.id, { depth: nextD });
                      }
                    }}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>
            </div>

            {/* Position & Rotation */}
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className={labelCls}>X 座標 (mm)</label>
                <input
                  type="number"
                  step={gridSizeMm}
                  value={Math.round(singleItem.x)}
                  onChange={(e) =>
                    updateFurniture(singleItem.id, {
                      x: Number(e.target.value) || 0,
                    })
                  }
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>Y 座標 (mm)</label>
                <input
                  type="number"
                  step={gridSizeMm}
                  value={Math.round(singleItem.y)}
                  onChange={(e) =>
                    updateFurniture(singleItem.id, {
                      y: Number(e.target.value) || 0,
                    })
                  }
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>旋轉角度 (°)</label>
                <input
                  type="number"
                  step={1}
                  value={Math.round(singleItem.rotation)}
                  onChange={(e) =>
                    updateFurniture(singleItem.id, {
                      rotation: Number(e.target.value) || 0,
                    })
                  }
                  className={`${inputCls} font-mono`}
                />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="shrink-0 text-[10px] opacity-65">角度微調 (1°)</span>
              <input
                type="range"
                min={0}
                max={359}
                step={1}
                value={((Math.round(singleItem.rotation) % 360) + 360) % 360}
                onChange={(e) =>
                  updateFurniture(singleItem.id, {
                    rotation: Number(e.target.value) || 0,
                  })
                }
                className="h-1.5 w-full cursor-pointer accent-blue-600"
              />
            </div>

            {/* Colors & Fill Style */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>線條顏色</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={singleItem.color}
                    onChange={(e) =>
                      updateFurniture(singleItem.id, { color: e.target.value })
                    }
                    className="h-7 w-9 cursor-pointer rounded border border-slate-300 bg-transparent p-0.5"
                  />
                  <span className="font-mono text-[11px] uppercase opacity-75">
                    {singleItem.color}
                  </span>
                </div>
              </div>
              <div>
                <label className={labelCls}>填滿顏色</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={singleItem.fill_color}
                    onChange={(e) =>
                      updateFurniture(singleItem.id, { fill_color: e.target.value })
                    }
                    className="h-7 w-9 cursor-pointer rounded border border-slate-300 bg-transparent p-0.5"
                  />
                  <span className="font-mono text-[11px] uppercase opacity-75">
                    {singleItem.fill_color}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>填滿樣式</label>
                <select
                  value={singleItem.fill_pattern}
                  onChange={(e) =>
                    updateFurniture(singleItem.id, {
                      fill_pattern: e.target.value as FillPattern,
                    })
                  }
                  className={inputCls}
                >
                  {FILL_PATTERNS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>材質名稱</label>
                <input
                  type="text"
                  value={singleItem.material}
                  onChange={(e) =>
                    updateFurniture(singleItem.id, { material: e.target.value })
                  }
                  className={inputCls}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>
                  透明度 ({Math.round(singleItem.opacity * 100)}%)
                </label>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={singleItem.opacity}
                  onChange={(e) =>
                    updateFurniture(singleItem.id, {
                      opacity: Number(e.target.value),
                    })
                  }
                  className="w-full accent-blue-600"
                />
              </div>
              <div>
                <label className={labelCls}>線寬 (px)</label>
                <input
                  type="number"
                  min={0.5}
                  max={6}
                  step={0.5}
                  value={singleItem.stroke_width}
                  onChange={(e) =>
                    updateFurniture(singleItem.id, {
                      stroke_width: Math.max(0.5, Number(e.target.value) || 1),
                    })
                  }
                  className={`${inputCls} font-mono`}
                />
              </div>
            </div>

            <div>
              <label className={labelCls}>所屬圖層</label>
              <input
                type="text"
                value={singleItem.layer}
                onChange={(e) =>
                  updateFurniture(singleItem.id, { layer: e.target.value })
                }
                className={`${inputCls} font-mono`}
              />
            </div>

            <div className="mt-1 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={duplicateSelected}
                className={`inline-flex items-center justify-center gap-1.5 rounded border py-1.5 font-medium ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                    : 'border-slate-300 bg-white hover:bg-slate-50'
                }`}
              >
                <Copy className="h-3.5 w-3.5" />
                複製家具
              </button>
              <button
                type="button"
                onClick={deleteSelected}
                className="inline-flex items-center justify-center gap-1.5 rounded border border-red-500/40 bg-red-500/10 py-1.5 font-medium text-red-600 hover:bg-red-500/20 dark:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                刪除家具
              </button>
            </div>
          </div>
        ) : selectedFurniture.length > 1 ? (
          /* Multi-selection Alignment Tools */
          <div className="flex flex-col gap-3 text-xs">
            <div className="font-semibold">對齊與均分工具</div>
            <div className="grid grid-cols-4 gap-1.5">
              <button
                type="button"
                onClick={() => alignSelected('left')}
                title="靠左對齊"
                className={`flex flex-col items-center gap-1 rounded border p-2 ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                    : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                }`}
              >
                <AlignStartVertical className="h-4 w-4" />
                <span className="text-[10px]">靠左</span>
              </button>
              <button
                type="button"
                onClick={() => alignSelected('center_x')}
                title="水平置中"
                className={`flex flex-col items-center gap-1 rounded border p-2 ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                    : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                }`}
              >
                <AlignCenterVertical className="h-4 w-4" />
                <span className="text-[10px]">水平置中</span>
              </button>
              <button
                type="button"
                onClick={() => alignSelected('right')}
                title="靠右對齊"
                className={`flex flex-col items-center gap-1 rounded border p-2 ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                    : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                }`}
              >
                <AlignEndVertical className="h-4 w-4" />
                <span className="text-[10px]">靠右</span>
              </button>
              <button
                type="button"
                disabled={selectedFurniture.length < 3}
                onClick={() => handleDistribute('x')}
                title="水平均分（需選取 3 項以上）"
                className={`flex flex-col items-center gap-1 rounded border p-2 disabled:opacity-40 ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                    : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                }`}
              >
                <AlignHorizontalSpaceAround className="h-4 w-4" />
                <span className="text-[10px]">水平均分</span>
              </button>

              <button
                type="button"
                onClick={() => alignSelected('top')}
                title="靠上對齊"
                className={`flex flex-col items-center gap-1 rounded border p-2 ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                    : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                }`}
              >
                <AlignStartHorizontal className="h-4 w-4" />
                <span className="text-[10px]">靠上</span>
              </button>
              <button
                type="button"
                onClick={() => alignSelected('center_y')}
                title="垂直置中"
                className={`flex flex-col items-center gap-1 rounded border p-2 ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                    : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                }`}
              >
                <AlignCenterHorizontal className="h-4 w-4" />
                <span className="text-[10px]">垂直置中</span>
              </button>
              <button
                type="button"
                onClick={() => alignSelected('bottom')}
                title="靠下對齊"
                className={`flex flex-col items-center gap-1 rounded border p-2 ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                    : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                }`}
              >
                <AlignEndHorizontal className="h-4 w-4" />
                <span className="text-[10px]">靠下</span>
              </button>
              <button
                type="button"
                disabled={selectedFurniture.length < 3}
                onClick={() => handleDistribute('y')}
                title="垂直均分（需選取 3 項以上）"
                className={`flex flex-col items-center gap-1 rounded border p-2 disabled:opacity-40 ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                    : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                }`}
              >
                <AlignVerticalSpaceAround className="h-4 w-4" />
                <span className="text-[10px]">垂直均分</span>
              </button>
            </div>

            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={duplicateSelected}
                className={`inline-flex items-center justify-center gap-1.5 rounded border py-1.5 font-medium ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                    : 'border-slate-300 bg-white hover:bg-slate-50'
                }`}
              >
                <Copy className="h-3.5 w-3.5" />
                批次複製
              </button>
              <button
                type="button"
                onClick={deleteSelected}
                className="inline-flex items-center justify-center gap-1.5 rounded border border-red-500/40 bg-red-500/10 py-1.5 font-medium text-red-600 hover:bg-red-500/20 dark:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                批次刪除
              </button>
            </div>
          </div>
        ) : selectedRoom ? (
          /* Room Inspector */
          <div className="flex flex-col gap-3 text-xs">
            <div>
              <label className={labelCls}>房間名稱</label>
              <input
                type="text"
                value={selectedRoom.name}
                onChange={(e) =>
                  updateRoom(selectedRoom.id, { name: e.target.value })
                }
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>房間類型</label>
              <select
                value={selectedRoom.room_type}
                onChange={(e) =>
                  updateRoom(selectedRoom.id, { room_type: e.target.value })
                }
                className={inputCls}
              >
                {ROOM_TYPES.map((rt) => (
                  <option key={rt.value} value={rt.value}>
                    {rt.label}
                  </option>
                ))}
              </select>
            </div>

            <div
              className={`rounded border p-2.5 ${
                isDark ? 'border-slate-800 bg-slate-800/40' : 'border-slate-200 bg-slate-50'
              }`}
            >
              <div className="flex justify-between py-0.5">
                <span className="opacity-75">面積（平方公尺）</span>
                <span className="font-mono font-semibold">
                  {selectedRoom.area_sqm.toFixed(2)} m²
                </span>
              </div>
              <div className="flex justify-between py-0.5">
                <span className="opacity-75">面積（坪）</span>
                <span className="font-mono font-semibold">
                  {(selectedRoom.area_sqm * 0.3025).toFixed(2)} 坪
                </span>
              </div>
              <div className="flex justify-between py-0.5">
                <span className="opacity-75">周長</span>
                <span className="font-mono">
                  {selectedRoom.perimeter_m.toFixed(2)} m
                </span>
              </div>
              <div className="mt-1.5 border-t pt-1.5 dark:border-slate-700">
                <div className="mb-1 opacity-75">可用牆長 (mm)</div>
                <div className="flex flex-wrap gap-1">
                  {selectedRoom.wall_lengths.map((len, i) => (
                    <span
                      key={i}
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                        isDark ? 'bg-slate-700' : 'bg-slate-200'
                      }`}
                    >
                      {Math.round(len)}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => deleteRoom(selectedRoom.id)}
              className="inline-flex items-center justify-center gap-1.5 rounded border border-red-500/40 bg-red-500/10 py-1.5 font-medium text-red-600 hover:bg-red-500/20 dark:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              刪除此房間
            </button>
          </div>
        ) : (
          /* Default: Active Version Info + ValidationPanel */
          <div className="flex flex-col gap-3">
            {activeVersion && (
              <div
                className={`rounded border p-2.5 text-xs ${
                  isDark
                    ? 'border-slate-800 bg-slate-800/50'
                    : 'border-slate-200 bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold">{activeVersion.name}</span>
                  <span className="rounded bg-blue-600/15 px-1.5 py-0.5 text-[10px] font-medium text-blue-600 dark:text-blue-400">
                    {DESIGN_THEMES[activeVersion.theme_id]?.name ??
                      activeVersion.theme_id}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[11px] opacity-75">
                  <span>配置策略：{activeVersion.strategy || '手動配置'}</span>
                  <span>家具：{activeVersion.furniture.length} 件</span>
                </div>
              </div>
            )}

            <ValidationPanel
              onFocusIssue={onFocusIssue}
              onRevalidate={onRevalidate}
              isValidating={isValidating}
            />
          </div>
        )}
      </div>
    </aside>
  );
};
