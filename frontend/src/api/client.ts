import type {
  AiGenerateRequest,
  ClearanceRules,
  DxfExportOptions,
  FloorPlanData,
  FurnitureCatalogItem,
  FurnitureInstance,
  LayoutVersion,
  PdfExportOptions,
  ProjectData,
  ProjectSummary,
  RoomPolygon,
  ValidationReport,
} from '../types';

const API_BASE = '/api';

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      detail = data.detail || data.message || JSON.stringify(data);
    } catch {
      const text = await res.text().catch(() => '');
      if (text) detail = text;
    }
    throw new ApiError(res.status, detail);
  }
  return res.json() as Promise<T>;
}

async function handleBlobResponse(res: Response): Promise<Blob> {
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      detail = data.detail || data.message || JSON.stringify(data);
    } catch {
      const text = await res.text().catch(() => '');
      if (text) detail = text;
    }
    throw new ApiError(res.status, detail);
  }
  return res.blob();
}

export interface DxfLoadResponse {
  floor_plan: FloorPlanData;
  rooms: RoomPolygon[];
}

export interface WorkspaceDxfFile {
  filename: string;
  size_bytes: number;
  modified_at?: string;
}

export async function uploadDxf(file: File): Promise<DxfLoadResponse> {
  const formData = new FormData();
  formData.append('file', file);
  const res = await fetch(`${API_BASE}/dxf/upload`, {
    method: 'POST',
    body: formData,
  });
  return handleResponse<DxfLoadResponse>(res);
}

export async function listWorkspaceDxf(): Promise<{ files: WorkspaceDxfFile[] }> {
  const res = await fetch(`${API_BASE}/dxf/workspace-files`);
  return handleResponse<{ files: WorkspaceDxfFile[] }>(res);
}

export async function loadWorkspaceDxf(filename: string): Promise<DxfLoadResponse> {
  const res = await fetch(`${API_BASE}/dxf/load-workspace`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename }),
  });
  return handleResponse<DxfLoadResponse>(res);
}

export async function loadSampleDxf(
  name: 'sample_2br' | 'sample_3br' | string
): Promise<DxfLoadResponse> {
  const res = await fetch(`${API_BASE}/dxf/load-sample/${encodeURIComponent(name)}`, {
    method: 'POST',
  });
  return handleResponse<DxfLoadResponse>(res);
}

export async function calibrateDxf(
  floorPlan: FloorPlanData,
  p1: [number, number],
  p2: [number, number],
  realDistanceMm: number
): Promise<DxfLoadResponse> {
  const res = await fetch(`${API_BASE}/dxf/calibrate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      floor_plan: floorPlan,
      p1,
      p2,
      real_distance_mm: realDistanceMm,
    }),
  });
  return handleResponse<DxfLoadResponse>(res);
}

export async function recognizeRooms(floorPlan: FloorPlanData): Promise<RoomPolygon[]> {
  const res = await fetch(`${API_BASE}/rooms/recognize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ floor_plan: floorPlan }),
  });
  const data = await handleResponse<RoomPolygon[] | { rooms: RoomPolygon[] }>(res);
  return Array.isArray(data) ? data : data.rooms;
}

export async function getFurnitureCatalog(): Promise<FurnitureCatalogItem[]> {
  const res = await fetch(`${API_BASE}/layout/catalog`);
  const data = await handleResponse<FurnitureCatalogItem[] | { items: FurnitureCatalogItem[] }>(res);
  return Array.isArray(data) ? data : data.items;
}

export async function generateAiLayouts(
  req: AiGenerateRequest
): Promise<{ versions: LayoutVersion[] }> {
  const res = await fetch(`${API_BASE}/layout/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  return handleResponse<{ versions: LayoutVersion[] }>(res);
}

export async function validateLayout(
  floorPlan: FloorPlanData,
  rooms: RoomPolygon[],
  furniture: FurnitureInstance[],
  rules: ClearanceRules,
  overriddenIds: string[] = []
): Promise<ValidationReport> {
  const res = await fetch(`${API_BASE}/layout/validate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      floor_plan: floorPlan,
      rooms,
      furniture,
      rules,
      overridden_issue_ids: overriddenIds,
    }),
  });
  return handleResponse<ValidationReport>(res);
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const res = await fetch(`${API_BASE}/projects`);
  const data = await handleResponse<ProjectSummary[] | { projects: ProjectSummary[] }>(res);
  return Array.isArray(data) ? data : data.projects;
}

export async function getProject(id: string): Promise<ProjectData> {
  const res = await fetch(`${API_BASE}/projects/${encodeURIComponent(id)}`);
  return handleResponse<ProjectData>(res);
}

export async function saveProject(project: ProjectData): Promise<ProjectData> {
  const res = await fetch(`${API_BASE}/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(project),
  });
  return handleResponse<ProjectData>(res);
}

export async function deleteProject(id: string): Promise<{ deleted: boolean; id: string }> {
  const res = await fetch(`${API_BASE}/projects/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  return handleResponse<{ deleted: boolean; id: string }>(res);
}

export function exportProjectJson(project: ProjectData): Blob {
  const json = JSON.stringify(project, null, 2);
  return new Blob([json], { type: 'application/json;charset=utf-8' });
}

export async function importProjectJson(data: unknown): Promise<ProjectData> {
  const res = await fetch(`${API_BASE}/projects/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<ProjectData>(res);
}

export async function exportDxf(
  project: ProjectData,
  versionId: string,
  options: DxfExportOptions
): Promise<Blob> {
  const res = await fetch(`${API_BASE}/export/dxf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      project,
      version_id: versionId,
      options,
    }),
  });
  return handleBlobResponse(res);
}

export async function exportPdf(
  project: ProjectData,
  versionId: string,
  options: PdfExportOptions
): Promise<Blob> {
  const res = await fetch(`${API_BASE}/export/pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      project,
      version_id: versionId,
      options,
    }),
  });
  return handleBlobResponse(res);
}
