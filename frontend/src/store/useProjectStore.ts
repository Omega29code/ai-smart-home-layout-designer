import { create } from 'zustand';
import { DESIGN_THEMES } from '../data/designThemes';
import type {
  CadEntityGroup,
  ClearanceRules,
  DesignThemeId,
  FurnitureCatalogItem,
  FurnitureInstance,
  LayoutVersion,
  ProjectData,
  RoomPolygon,
  ValidationReport,
} from '../types';

export type WorkspaceTheme = 'light' | 'dark';
export type ToolMode = 'select' | 'pan' | 'draw_room' | 'calibrate' | 'clean_cad';
export type CadCleanFilter = 'all' | 'text' | 'curve' | 'line';
export type AlignMode = 'left' | 'right' | 'top' | 'bottom' | 'center_x' | 'center_y';

const MAX_CAD_CLEAN_HISTORY = 20;

function cloneEntityGroups(
  groups: Record<string, CadEntityGroup>
): Record<string, CadEntityGroup> {
  return JSON.parse(JSON.stringify(groups)) as Record<string, CadEntityGroup>;
}

function countGroupEntities(g: CadEntityGroup | undefined): number {
  if (!g) return 0;
  return (
    (g.lines?.length ?? 0) +
    (g.polylines?.length ?? 0) +
    (g.arcs?.length ?? 0) +
    (g.circles?.length ?? 0) +
    (g.texts?.length ?? 0)
  );
}

function distPointToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / lenSq));
  return Math.hypot(px - (x1 + t * vx), py - (y1 + t * vy));
}

function segmentIntersectsBox(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): boolean {
  const segMinX = Math.min(x1, x2);
  const segMaxX = Math.max(x1, x2);
  const segMinY = Math.min(y1, y2);
  const segMaxY = Math.max(y1, y2);
  if (segMaxX < minX || segMinX > maxX || segMaxY < minY || segMinY > maxY) {
    return false;
  }
  if (
    (x1 >= minX && x1 <= maxX && y1 >= minY && y1 <= maxY) ||
    (x2 >= minX && x2 <= maxX && y2 >= minY && y2 <= maxY)
  ) {
    return true;
  }
  // Sample midpoints for crossing segments
  for (let s = 0.25; s <= 0.75; s += 0.25) {
    const sx = x1 + (x2 - x1) * s;
    const sy = y1 + (y2 - y1) * s;
    if (sx >= minX && sx <= maxX && sy >= minY && sy <= maxY) return true;
  }
  return false;
}

function angleInArc(deg: number, startDeg: number, endDeg: number): boolean {
  const norm = (a: number) => ((a % 360) + 360) % 360;
  const d = norm(deg);
  const s = norm(startDeg);
  const e = norm(endDeg);
  if (s <= e) return d >= s && d <= e;
  return d >= s || d <= e;
}

export const AUTOSAVE_STORAGE_KEY = 'ai_floorplan_autosave';
export const CUSTOM_CATALOG_STORAGE_KEY = 'ai_floorplan_custom_catalog';
const MAX_HISTORY = 50;

function loadCustomCatalog(): FurnitureCatalogItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_CATALOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FurnitureCatalogItem[]) : [];
  } catch {
    return [];
  }
}

function saveCustomCatalog(items: FurnitureCatalogItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CUSTOM_CATALOG_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage errors
  }
}

export const DEFAULT_CLEARANCE_RULES: ClearanceRules = {
  main_circulation_mm: 900,
  secondary_circulation_mm: 600,
  door_clearance_mm: 900,
  window_clearance_mm: 300,
  furniture_wall_gap_mm: 0,
  furniture_gap_mm: 50,
  front_access_mm: 600,
};

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function cloneVersion(version: LayoutVersion): LayoutVersion {
  return JSON.parse(JSON.stringify(version)) as LayoutVersion;
}

function saveToLocalStorage(project: ProjectData | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!project) {
      window.localStorage.removeItem(AUTOSAVE_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(project));
  } catch {
    // Ignore storage quota errors for very large CAD projects
  }
}

export function loadAutosavedProject(): ProjectData | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(AUTOSAVE_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as ProjectData;
  } catch {
    return null;
  }
}

export function clearAutosavedProject(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(AUTOSAVE_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function getActiveVersion(project: ProjectData | null): LayoutVersion | null {
  if (!project || project.versions.length === 0) return null;
  return (
    project.versions.find((v) => v.id === project.active_version_id) ?? project.versions[0]
  );
}

interface ProjectState {
  workspaceTheme: WorkspaceTheme;
  project: ProjectData | null;
  selectedIds: string[];
  selectedRoomId: string | null;
  toolMode: ToolMode;

  gridEnabled: boolean;
  snapEnabled: boolean;
  cadSnapEnabled: boolean;
  gridSizeMm: number;
  showDimensions: boolean;
  showRoomOverlays: boolean;
  showValidation: boolean;

  cadCleanFilter: CadCleanFilter;
  cadCleanHistory: Record<string, CadEntityGroup>[];
  lastCleanCount: number | null;
  customCatalog: FurnitureCatalogItem[];

  validationReport: ValidationReport | null;

  historyPast: LayoutVersion[];
  historyFuture: LayoutVersion[];

  // UI & workspace settings
  setWorkspaceTheme: (theme: WorkspaceTheme) => void;
  toggleWorkspaceTheme: () => void;
  setSelectedIds: (ids: string[]) => void;
  setSelectedRoomId: (roomId: string | null) => void;
  setToolMode: (mode: ToolMode) => void;
  setGridEnabled: (enabled: boolean) => void;
  setSnapEnabled: (enabled: boolean) => void;
  setCadSnapEnabled: (enabled: boolean) => void;
  toggleCadSnap: () => void;
  setGridSizeMm: (sizeMm: number) => void;
  setShowDimensions: (show: boolean) => void;
  setShowRoomOverlays: (show: boolean) => void;
  setShowValidation: (show: boolean) => void;
  setValidationReport: (report: ValidationReport | null) => void;

  // CAD cleanup actions
  setCadCleanFilter: (filter: CadCleanFilter) => void;
  deleteCadEntityAtPoint: (
    cadX: number,
    cadY: number,
    hitRadiusMm: number,
    filter?: CadCleanFilter
  ) => number;
  deleteCadEntitiesInBox: (
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    filter?: CadCleanFilter
  ) => number;
  deleteCadEntitiesByType: (filter: CadCleanFilter, layerName?: string) => number;
  undoCadClean: () => void;

  // Project & Clearance
  setProject: (project: ProjectData | null) => void;
  updateClearanceRules: (rules: Partial<ClearanceRules>) => void;

  // Custom furniture catalog actions
  addCustomFurniture: (item: Omit<FurnitureCatalogItem, 'id'>) => FurnitureCatalogItem;
  deleteCustomFurniture: (id: string) => void;

  // Furniture actions
  addFurniture: (item: FurnitureCatalogItem, x?: number, y?: number) => void;
  updateFurniture: (
    id: string,
    patch: Partial<FurnitureInstance>,
    pushHistory?: boolean
  ) => void;
  deleteSelected: () => void;
  duplicateSelected: () => void;
  alignSelected: (mode: AlignMode) => void;

  // Layer actions
  toggleLayer: (layerName: string, field?: 'visible' | 'locked') => void;

  // Room actions
  updateRoom: (roomId: string, patch: Partial<RoomPolygon>) => void;
  addRoom: (room: RoomPolygon) => void;
  deleteRoom: (roomId: string) => void;

  // Theme actions
  applyDesignTheme: (themeId: DesignThemeId, applyToExistingFurniture?: boolean) => void;

  // Version actions
  addVersion: (version: LayoutVersion) => void;
  duplicateVersion: (versionId: string) => void;
  renameVersion: (versionId: string, name: string) => void;
  switchVersion: (versionId: string) => void;
  deleteVersion: (versionId: string) => void;
  restoreVersion: (versionId: string) => void;

  // Validation & History
  overrideValidationIssue: (issueId: string) => void;
  undo: () => void;
  redo: () => void;
}

function updateActiveVersionInProject(
  project: ProjectData,
  updater: (version: LayoutVersion) => LayoutVersion
): ProjectData {
  const now = new Date().toISOString();
  const active = getActiveVersion(project);
  if (!active) return project;
  const nextVersions = project.versions.map((v) =>
    v.id === active.id ? { ...updater(v), updated_at: now } : v
  );
  return {
    ...project,
    versions: nextVersions,
    updated_at: now,
  };
}

export const useProjectStore = create<ProjectState>((set) => ({
  workspaceTheme: 'light',
  project: null,
  selectedIds: [],
  selectedRoomId: null,
  toolMode: 'select',

  gridEnabled: true,
  snapEnabled: true,
  cadSnapEnabled: true,
  gridSizeMm: 100,
  showDimensions: true,
  showRoomOverlays: false,
  showValidation: true,

  cadCleanFilter: 'all',
  cadCleanHistory: [],
  lastCleanCount: null,
  customCatalog: loadCustomCatalog(),

  validationReport: null,

  historyPast: [],
  historyFuture: [],

  setWorkspaceTheme: (theme) => set({ workspaceTheme: theme }),
  toggleWorkspaceTheme: () =>
    set((state) => ({
      workspaceTheme: state.workspaceTheme === 'light' ? 'dark' : 'light',
    })),

  setSelectedIds: (ids) => set({ selectedIds: ids }),
  setSelectedRoomId: (roomId) => set({ selectedRoomId: roomId }),
  setToolMode: (mode) => set({ toolMode: mode }),
  setGridEnabled: (enabled) => set({ gridEnabled: enabled }),
  setSnapEnabled: (enabled) => set({ snapEnabled: enabled }),
  setCadSnapEnabled: (enabled) => set({ cadSnapEnabled: enabled }),
  toggleCadSnap: () => set((state) => ({ cadSnapEnabled: !state.cadSnapEnabled })),
  setGridSizeMm: (sizeMm) => set({ gridSizeMm: Math.max(1, sizeMm) }),
  setShowDimensions: (show) => set({ showDimensions: show }),
  setShowRoomOverlays: (show) => set({ showRoomOverlays: show }),
  setShowValidation: (show) => set({ showValidation: show }),
  setValidationReport: (report) => set({ validationReport: report }),

  setProject: (project) => {
    saveToLocalStorage(project);
    set({
      project,
      selectedIds: [],
      selectedRoomId: null,
      validationReport: null,
      historyPast: [],
      historyFuture: [],
      cadCleanHistory: [],
      lastCleanCount: null,
    });
  },

  updateClearanceRules: (rules) =>
    set((state) => {
      if (!state.project) return state;
      const updated: ProjectData = {
        ...state.project,
        clearance_rules: { ...state.project.clearance_rules, ...rules },
        updated_at: new Date().toISOString(),
      };
      saveToLocalStorage(updated);
      return { project: updated };
    }),

  addCustomFurniture: (item) => {
    const newItem: FurnitureCatalogItem = {
      ...item,
      id: generateId('custom'),
    };
    set((state) => {
      const next = [newItem, ...state.customCatalog];
      saveCustomCatalog(next);
      return { customCatalog: next };
    });
    return newItem;
  },

  deleteCustomFurniture: (id) =>
    set((state) => {
      const next = state.customCatalog.filter((c) => c.id !== id);
      saveCustomCatalog(next);
      return { customCatalog: next };
    }),

  addFurniture: (item, x, y) =>
    set((state) => {
      if (!state.project) return state;
      const active = getActiveVersion(state.project);
      if (!active) return state;

      const bounds = state.project.base_plan.bounds_mm;
      const centerX = bounds.min_x + bounds.width / 2;
      const centerY = bounds.min_y + bounds.height / 2;

      const theme = DESIGN_THEMES[active.theme_id] ?? DESIGN_THEMES.modern_minimalist;
      const newInstance: FurnitureInstance = {
        id: generateId('furn'),
        catalog_id: item.id,
        name: item.name,
        category: item.category,
        x: x ?? Math.round(centerX - item.width / 2),
        y: y ?? Math.round(centerY - item.depth / 2),
        width: item.width,
        depth: item.depth,
        rotation: 0,
        color: item.default_color || theme.furniturePalette.stroke,
        fill_color: item.default_fill_color || theme.furniturePalette.primary,
        fill_pattern: item.default_fill_pattern || theme.defaultMaterial,
        material: item.default_material,
        opacity: theme.opacity,
        stroke_width: theme.strokeWidth,
        layer: 'FURNITURE',
        lock_aspect: true,
        room_id: null,
      };

      const past = [...state.historyPast, cloneVersion(active)].slice(-MAX_HISTORY);
      const updated = updateActiveVersionInProject(state.project, (v) => ({
        ...v,
        furniture: [...v.furniture, newInstance],
      }));
      saveToLocalStorage(updated);

      return {
        project: updated,
        selectedIds: [newInstance.id],
        historyPast: past,
        historyFuture: [],
      };
    }),

  updateFurniture: (id, patch, pushHistory = true) =>
    set((state) => {
      if (!state.project) return state;
      const active = getActiveVersion(state.project);
      if (!active) return state;

      const past = pushHistory
        ? [...state.historyPast, cloneVersion(active)].slice(-MAX_HISTORY)
        : state.historyPast;

      const updated = updateActiveVersionInProject(state.project, (v) => ({
        ...v,
        furniture: v.furniture.map((f) => (f.id === id ? { ...f, ...patch } : f)),
      }));
      saveToLocalStorage(updated);

      return {
        project: updated,
        historyPast: past,
        historyFuture: pushHistory ? [] : state.historyFuture,
      };
    }),

  deleteSelected: () =>
    set((state) => {
      if (!state.project || state.selectedIds.length === 0) return state;
      const active = getActiveVersion(state.project);
      if (!active) return state;

      const selectedSet = new Set(state.selectedIds);
      const past = [...state.historyPast, cloneVersion(active)].slice(-MAX_HISTORY);
      const updated = updateActiveVersionInProject(state.project, (v) => ({
        ...v,
        furniture: v.furniture.filter((f) => !selectedSet.has(f.id)),
      }));
      saveToLocalStorage(updated);

      return {
        project: updated,
        selectedIds: [],
        historyPast: past,
        historyFuture: [],
      };
    }),

  duplicateSelected: () =>
    set((state) => {
      if (!state.project || state.selectedIds.length === 0) return state;
      const active = getActiveVersion(state.project);
      if (!active) return state;

      const selectedSet = new Set(state.selectedIds);
      const duplicates: FurnitureInstance[] = active.furniture
        .filter((f) => selectedSet.has(f.id))
        .map((f) => ({
          ...f,
          id: generateId('furn'),
          x: f.x + 150,
          y: f.y + 150,
        }));

      if (duplicates.length === 0) return state;

      const past = [...state.historyPast, cloneVersion(active)].slice(-MAX_HISTORY);
      const updated = updateActiveVersionInProject(state.project, (v) => ({
        ...v,
        furniture: [...v.furniture, ...duplicates],
      }));
      saveToLocalStorage(updated);

      return {
        project: updated,
        selectedIds: duplicates.map((d) => d.id),
        historyPast: past,
        historyFuture: [],
      };
    }),

  alignSelected: (mode) =>
    set((state) => {
      if (!state.project || state.selectedIds.length < 2) return state;
      const active = getActiveVersion(state.project);
      if (!active) return state;

      const selectedSet = new Set(state.selectedIds);
      const items = active.furniture.filter((f) => selectedSet.has(f.id));
      if (items.length < 2) return state;

      const minX = Math.min(...items.map((f) => f.x));
      const maxX = Math.max(...items.map((f) => f.x + f.width));
      const minY = Math.min(...items.map((f) => f.y));
      const maxY = Math.max(...items.map((f) => f.y + f.depth));
      const centerX = (minX + maxX) / 2;
      const centerY = (minY + maxY) / 2;

      const past = [...state.historyPast, cloneVersion(active)].slice(-MAX_HISTORY);
      const updated = updateActiveVersionInProject(state.project, (v) => ({
        ...v,
        furniture: v.furniture.map((f) => {
          if (!selectedSet.has(f.id)) return f;
          switch (mode) {
            case 'left':
              return { ...f, x: minX };
            case 'right':
              return { ...f, x: maxX - f.width };
            case 'top':
              return { ...f, y: minY };
            case 'bottom':
              return { ...f, y: maxY - f.depth };
            case 'center_x':
              return { ...f, x: Math.round(centerX - f.width / 2) };
            case 'center_y':
              return { ...f, y: Math.round(centerY - f.depth / 2) };
            default:
              return f;
          }
        }),
      }));
      saveToLocalStorage(updated);

      return {
        project: updated,
        historyPast: past,
        historyFuture: [],
      };
    }),

  toggleLayer: (layerName, field = 'visible') =>
    set((state) => {
      if (!state.project) return state;
      const updated: ProjectData = {
        ...state.project,
        base_plan: {
          ...state.project.base_plan,
          layers: state.project.base_plan.layers.map((layer) =>
            layer.name === layerName
              ? { ...layer, [field]: !layer[field] }
              : layer
          ),
        },
        updated_at: new Date().toISOString(),
      };
      saveToLocalStorage(updated);
      return { project: updated };
    }),

  updateRoom: (roomId, patch) =>
    set((state) => {
      if (!state.project) return state;
      const updated: ProjectData = {
        ...state.project,
        rooms: state.project.rooms.map((r) =>
          r.id === roomId ? { ...r, ...patch, manual_override: true } : r
        ),
        updated_at: new Date().toISOString(),
      };
      saveToLocalStorage(updated);
      return { project: updated };
    }),

  addRoom: (room) =>
    set((state) => {
      if (!state.project) return state;
      const updated: ProjectData = {
        ...state.project,
        rooms: [...state.project.rooms, room],
        updated_at: new Date().toISOString(),
      };
      saveToLocalStorage(updated);
      return {
        project: updated,
        selectedRoomId: room.id,
      };
    }),

  deleteRoom: (roomId) =>
    set((state) => {
      if (!state.project) return state;
      const updated: ProjectData = {
        ...state.project,
        rooms: state.project.rooms.filter((r) => r.id !== roomId),
        updated_at: new Date().toISOString(),
      };
      saveToLocalStorage(updated);
      return {
        project: updated,
        selectedRoomId: state.selectedRoomId === roomId ? null : state.selectedRoomId,
      };
    }),

  applyDesignTheme: (themeId, applyToExistingFurniture = true) =>
    set((state) => {
      if (!state.project) return state;
      const active = getActiveVersion(state.project);
      if (!active) return state;

      const theme = DESIGN_THEMES[themeId];
      if (!theme) return state;

      const past = [...state.historyPast, cloneVersion(active)].slice(-MAX_HISTORY);
      const updatedVersioned = updateActiveVersionInProject(state.project, (v) => ({
        ...v,
        theme_id: themeId,
        furniture: applyToExistingFurniture
          ? v.furniture.map((f, idx) => ({
              ...f,
              color: theme.furniturePalette.stroke,
              fill_color:
                idx % 2 === 0
                  ? theme.furniturePalette.primary
                  : theme.furniturePalette.secondary,
              fill_pattern: theme.defaultMaterial,
              stroke_width: theme.strokeWidth,
              opacity: theme.opacity,
            }))
          : v.furniture,
      }));

      const updated: ProjectData = {
        ...updatedVersioned,
        theme_settings: {
          ...updatedVersioned.theme_settings,
          active_theme_id: themeId,
          wallColor: theme.wallColor,
          floorColor: theme.floorColor,
        },
      };
      saveToLocalStorage(updated);

      return {
        project: updated,
        historyPast: past,
        historyFuture: [],
      };
    }),

  addVersion: (version) =>
    set((state) => {
      if (!state.project) return state;
      const updated: ProjectData = {
        ...state.project,
        versions: [...state.project.versions, version],
        active_version_id: version.id,
        updated_at: new Date().toISOString(),
      };
      saveToLocalStorage(updated);
      return {
        project: updated,
        selectedIds: [],
        historyPast: [],
        historyFuture: [],
      };
    }),

  duplicateVersion: (versionId) =>
    set((state) => {
      if (!state.project) return state;
      const target = state.project.versions.find((v) => v.id === versionId);
      if (!target) return state;

      const now = new Date().toISOString();
      const copy: LayoutVersion = {
        ...cloneVersion(target),
        id: generateId('ver'),
        name: `${target.name} (複製)`,
        created_at: now,
        updated_at: now,
      };
      const updated: ProjectData = {
        ...state.project,
        versions: [...state.project.versions, copy],
        active_version_id: copy.id,
        updated_at: now,
      };
      saveToLocalStorage(updated);
      return {
        project: updated,
        selectedIds: [],
        historyPast: [],
        historyFuture: [],
      };
    }),

  renameVersion: (versionId, name) =>
    set((state) => {
      if (!state.project) return state;
      const now = new Date().toISOString();
      const updated: ProjectData = {
        ...state.project,
        versions: state.project.versions.map((v) =>
          v.id === versionId ? { ...v, name, updated_at: now } : v
        ),
        updated_at: now,
      };
      saveToLocalStorage(updated);
      return { project: updated };
    }),

  switchVersion: (versionId) =>
    set((state) => {
      if (!state.project) return state;
      if (!state.project.versions.some((v) => v.id === versionId)) return state;
      const updated: ProjectData = {
        ...state.project,
        active_version_id: versionId,
        updated_at: new Date().toISOString(),
      };
      saveToLocalStorage(updated);
      return {
        project: updated,
        selectedIds: [],
        historyPast: [],
        historyFuture: [],
      };
    }),

  deleteVersion: (versionId) =>
    set((state) => {
      if (!state.project || state.project.versions.length <= 1) return state;
      const remaining = state.project.versions.filter((v) => v.id !== versionId);
      const nextActiveId =
        state.project.active_version_id === versionId
          ? remaining[0].id
          : state.project.active_version_id;
      const updated: ProjectData = {
        ...state.project,
        versions: remaining,
        active_version_id: nextActiveId,
        updated_at: new Date().toISOString(),
      };
      saveToLocalStorage(updated);
      return {
        project: updated,
        selectedIds: [],
        historyPast: [],
        historyFuture: [],
      };
    }),

  restoreVersion: (versionId) =>
    set((state) => {
      if (!state.project) return state;
      const source = state.project.versions.find((v) => v.id === versionId);
      const active = getActiveVersion(state.project);
      if (!source || !active) return state;

      const past = [...state.historyPast, cloneVersion(active)].slice(-MAX_HISTORY);
      const restored = cloneVersion(source);
      const updated = updateActiveVersionInProject(state.project, (v) => ({
        ...v,
        furniture: restored.furniture,
        theme_id: restored.theme_id,
        rooms_override: restored.rooms_override,
        overridden_issue_ids: restored.overridden_issue_ids,
      }));
      saveToLocalStorage(updated);

      return {
        project: updated,
        selectedIds: [],
        historyPast: past,
        historyFuture: [],
      };
    }),

  overrideValidationIssue: (issueId) =>
    set((state) => {
      if (!state.project) return state;
      const active = getActiveVersion(state.project);
      if (!active) return state;

      const alreadyOverridden = active.overridden_issue_ids.includes(issueId);
      const updated = updateActiveVersionInProject(state.project, (v) => ({
        ...v,
        overridden_issue_ids: alreadyOverridden
          ? v.overridden_issue_ids
          : [...v.overridden_issue_ids, issueId],
      }));
      saveToLocalStorage(updated);

      const nextReport = state.validationReport
        ? {
            ...state.validationReport,
            issues: state.validationReport.issues.map((issue) =>
              issue.id === issueId ? { ...issue, overridden: true } : issue
            ),
          }
        : null;

      return {
        project: updated,
        validationReport: nextReport,
      };
    }),

  setCadCleanFilter: (filter) => set({ cadCleanFilter: filter }),

  deleteCadEntityAtPoint: (cadX, cadY, hitRadiusMm, filterArg) => {
    let deleted = 0;
    set((state) => {
      if (!state.project) return state;
      const filter = filterArg ?? state.cadCleanFilter;
      const bp = state.project.base_plan;
      const groups = bp.entity_groups_by_layer || {};
      const visibleSet = new Set(bp.layers.filter((l) => l.visible).map((l) => l.name));

      let bestDist = hitRadiusMm;
      let bestHit: {
        layer: string;
        kind: 'texts' | 'arcs' | 'circles' | 'lines' | 'polylines';
        index: number;
      } | null = null;

      for (const layerName of visibleSet) {
        const g = groups[layerName];
        if (!g) continue;

        if (filter === 'all' || filter === 'text') {
          for (let i = 0; i < (g.texts?.length ?? 0); i++) {
            const t = g.texts[i];
            const textRadius = Math.max(hitRadiusMm, (t.height || 150) * 1.4);
            const d = Math.hypot(t.x - cadX, t.y - cadY);
            if (d <= textRadius && d < bestDist) {
              bestDist = d;
              bestHit = { layer: layerName, kind: 'texts', index: i };
            }
          }
        }

        if (filter === 'all' || filter === 'curve') {
          for (let i = 0; i < (g.arcs?.length ?? 0); i++) {
            const [cx, cy, r, sDeg, eDeg] = g.arcs[i];
            const angDeg = (Math.atan2(cadY - cy, cadX - cx) * 180) / Math.PI;
            const dRad = Math.abs(Math.hypot(cadX - cx, cadY - cy) - r);
            if (angleInArc(angDeg, sDeg, eDeg) && dRad < bestDist) {
              bestDist = dRad;
              bestHit = { layer: layerName, kind: 'arcs', index: i };
            }
          }
          for (let i = 0; i < (g.circles?.length ?? 0); i++) {
            const [cx, cy, r] = g.circles[i];
            const dRad = Math.abs(Math.hypot(cadX - cx, cadY - cy) - r);
            if (dRad < bestDist) {
              bestDist = dRad;
              bestHit = { layer: layerName, kind: 'circles', index: i };
            }
          }
        }

        if (filter === 'all' || filter === 'line') {
          for (let i = 0; i < (g.lines?.length ?? 0); i++) {
            const [x1, y1, x2, y2] = g.lines[i];
            const d = distPointToSegment(cadX, cadY, x1, y1, x2, y2);
            if (d < bestDist) {
              bestDist = d;
              bestHit = { layer: layerName, kind: 'lines', index: i };
            }
          }
          for (let i = 0; i < (g.polylines?.length ?? 0); i++) {
            const poly = g.polylines[i];
            for (let j = 0; j < poly.length - 1; j++) {
              const d = distPointToSegment(
                cadX,
                cadY,
                poly[j][0],
                poly[j][1],
                poly[j + 1][0],
                poly[j + 1][1]
              );
              if (d < bestDist) {
                bestDist = d;
                bestHit = { layer: layerName, kind: 'polylines', index: i };
              }
            }
          }
        }
      }

      if (!bestHit) {
        return { lastCleanCount: 0 };
      }

      deleted = 1;
      const snapshot = cloneEntityGroups(groups);
      const nextGroups = cloneEntityGroups(groups);
      const targetGroup = nextGroups[bestHit.layer];
      if (targetGroup) {
        targetGroup[bestHit.kind].splice(bestHit.index, 1);
      }

      const nextLayers = bp.layers.map((l) =>
        l.name === bestHit!.layer
          ? { ...l, entity_count: countGroupEntities(nextGroups[l.name]) }
          : l
      );

      const updated: ProjectData = {
        ...state.project,
        base_plan: {
          ...bp,
          layers: nextLayers,
          entity_groups_by_layer: nextGroups,
        },
        updated_at: new Date().toISOString(),
      };
      saveToLocalStorage(updated);
      return {
        project: updated,
        cadCleanHistory: [...state.cadCleanHistory, snapshot].slice(-MAX_CAD_CLEAN_HISTORY),
        lastCleanCount: 1,
      };
    });
    return deleted;
  },

  deleteCadEntitiesInBox: (minX, minY, maxX, maxY, filterArg) => {
    let deleted = 0;
    set((state) => {
      if (!state.project) return state;
      const filter = filterArg ?? state.cadCleanFilter;
      const bp = state.project.base_plan;
      const groups = bp.entity_groups_by_layer || {};
      const visibleSet = new Set(bp.layers.filter((l) => l.visible).map((l) => l.name));

      const nextGroups = cloneEntityGroups(groups);
      for (const layerName of visibleSet) {
        const g = nextGroups[layerName];
        if (!g) continue;

        if (filter === 'all' || filter === 'text') {
          const before = g.texts.length;
          g.texts = g.texts.filter(
            (t) => !(t.x >= minX && t.x <= maxX && t.y >= minY && t.y <= maxY)
          );
          deleted += before - g.texts.length;
        }

        if (filter === 'all' || filter === 'curve') {
          const beforeA = g.arcs.length;
          g.arcs = g.arcs.filter(([cx, cy, r]) => {
            const overlaps =
              cx + r >= minX && cx - r <= maxX && cy + r >= minY && cy - r <= maxY;
            const centerInside = cx >= minX && cx <= maxX && cy >= minY && cy <= maxY;
            return !(centerInside || (overlaps && r <= Math.max(maxX - minX, maxY - minY)));
          });
          deleted += beforeA - g.arcs.length;

          const beforeC = g.circles.length;
          g.circles = g.circles.filter(([cx, cy, r]) => {
            const centerInside = cx >= minX && cx <= maxX && cy >= minY && cy <= maxY;
            const overlaps =
              cx + r >= minX && cx - r <= maxX && cy + r >= minY && cy - r <= maxY;
            return !(centerInside || (overlaps && r <= Math.max(maxX - minX, maxY - minY)));
          });
          deleted += beforeC - g.circles.length;
        }

        if (filter === 'all' || filter === 'line') {
          const beforeL = g.lines.length;
          g.lines = g.lines.filter(
            ([x1, y1, x2, y2]) => !segmentIntersectsBox(x1, y1, x2, y2, minX, minY, maxX, maxY)
          );
          deleted += beforeL - g.lines.length;

          const beforeP = g.polylines.length;
          g.polylines = g.polylines.filter((poly) => {
            for (let i = 0; i < poly.length - 1; i++) {
              if (
                segmentIntersectsBox(
                  poly[i][0],
                  poly[i][1],
                  poly[i + 1][0],
                  poly[i + 1][1],
                  minX,
                  minY,
                  maxX,
                  maxY
                )
              ) {
                return false;
              }
            }
            return true;
          });
          deleted += beforeP - g.polylines.length;
        }
      }

      if (deleted === 0) {
        return { lastCleanCount: 0 };
      }

      const snapshot = cloneEntityGroups(groups);
      const nextLayers = bp.layers.map((l) => ({
        ...l,
        entity_count: countGroupEntities(nextGroups[l.name]),
      }));

      const updated: ProjectData = {
        ...state.project,
        base_plan: {
          ...bp,
          layers: nextLayers,
          entity_groups_by_layer: nextGroups,
        },
        updated_at: new Date().toISOString(),
      };
      saveToLocalStorage(updated);
      return {
        project: updated,
        cadCleanHistory: [...state.cadCleanHistory, snapshot].slice(-MAX_CAD_CLEAN_HISTORY),
        lastCleanCount: deleted,
      };
    });
    return deleted;
  },

  deleteCadEntitiesByType: (filter, layerName) => {
    let deleted = 0;
    set((state) => {
      if (!state.project) return state;
      const bp = state.project.base_plan;
      const groups = bp.entity_groups_by_layer || {};
      const targetLayers = layerName
        ? [layerName]
        : bp.layers.filter((l) => l.visible).map((l) => l.name);

      const nextGroups = cloneEntityGroups(groups);
      for (const ln of targetLayers) {
        const g = nextGroups[ln];
        if (!g) continue;
        if (filter === 'all' || filter === 'text') {
          deleted += g.texts.length;
          g.texts = [];
        }
        if (filter === 'all' || filter === 'curve') {
          deleted += g.arcs.length + g.circles.length;
          g.arcs = [];
          g.circles = [];
        }
        if (filter === 'all' || filter === 'line') {
          deleted += g.lines.length + g.polylines.length;
          g.lines = [];
          g.polylines = [];
        }
      }

      if (deleted === 0) return { lastCleanCount: 0 };

      const snapshot = cloneEntityGroups(groups);
      const nextLayers = bp.layers.map((l) => ({
        ...l,
        entity_count: countGroupEntities(nextGroups[l.name]),
      }));
      const updated: ProjectData = {
        ...state.project,
        base_plan: {
          ...bp,
          layers: nextLayers,
          entity_groups_by_layer: nextGroups,
        },
        updated_at: new Date().toISOString(),
      };
      saveToLocalStorage(updated);
      return {
        project: updated,
        cadCleanHistory: [...state.cadCleanHistory, snapshot].slice(-MAX_CAD_CLEAN_HISTORY),
        lastCleanCount: deleted,
      };
    });
    return deleted;
  },

  undoCadClean: () =>
    set((state) => {
      if (!state.project || state.cadCleanHistory.length === 0) return state;
      const prevGroups = state.cadCleanHistory[state.cadCleanHistory.length - 1];
      const nextHistory = state.cadCleanHistory.slice(0, -1);
      const bp = state.project.base_plan;
      const nextLayers = bp.layers.map((l) => ({
        ...l,
        entity_count: countGroupEntities(prevGroups[l.name]),
      }));
      const updated: ProjectData = {
        ...state.project,
        base_plan: {
          ...bp,
          layers: nextLayers,
          entity_groups_by_layer: prevGroups,
        },
        updated_at: new Date().toISOString(),
      };
      saveToLocalStorage(updated);
      return {
        project: updated,
        cadCleanHistory: nextHistory,
        lastCleanCount: null,
      };
    }),

  undo: () =>
    set((state) => {
      if (!state.project || state.historyPast.length === 0) return state;
      const active = getActiveVersion(state.project);
      if (!active) return state;

      const previous = state.historyPast[state.historyPast.length - 1];
      const nextPast = state.historyPast.slice(0, -1);
      const nextFuture = [cloneVersion(active), ...state.historyFuture].slice(0, MAX_HISTORY);

      const updated: ProjectData = {
        ...state.project,
        versions: state.project.versions.map((v) =>
          v.id === active.id ? cloneVersion(previous) : v
        ),
        updated_at: new Date().toISOString(),
      };
      saveToLocalStorage(updated);

      return {
        project: updated,
        selectedIds: [],
        historyPast: nextPast,
        historyFuture: nextFuture,
      };
    }),

  redo: () =>
    set((state) => {
      if (!state.project || state.historyFuture.length === 0) return state;
      const active = getActiveVersion(state.project);
      if (!active) return state;

      const next = state.historyFuture[0];
      const nextFuture = state.historyFuture.slice(1);
      const nextPast = [...state.historyPast, cloneVersion(active)].slice(-MAX_HISTORY);

      const updated: ProjectData = {
        ...state.project,
        versions: state.project.versions.map((v) =>
          v.id === active.id ? cloneVersion(next) : v
        ),
        updated_at: new Date().toISOString(),
      };
      saveToLocalStorage(updated);

      return {
        project: updated,
        selectedIds: [],
        historyPast: nextPast,
        historyFuture: nextFuture,
      };
    }),
}));
