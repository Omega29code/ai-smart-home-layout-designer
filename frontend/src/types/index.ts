export type ArchitecturalElement =
  | 'exterior_wall'
  | 'interior_wall'
  | 'door'
  | 'window'
  | 'column'
  | 'beam'
  | 'dimension'
  | 'annotation'
  | 'furniture_ref'
  | 'other';

export interface CadLayer {
  name: string;
  color: string;
  visible: boolean;
  locked: boolean;
  element_type: ArchitecturalElement;
  entity_count: number;
}

export interface CadTextEntity {
  text: string;
  x: number;
  y: number;
  height: number;
  rotation: number;
  layer: string;
}

export interface CadEntityGroup {
  layer: string;
  element_type?: ArchitecturalElement;
  /** Compact line segments: [x1, y1, x2, y2] */
  lines: [number, number, number, number][];
  /** Polylines: list of point lists [[x, y], ...] */
  polylines: [number, number][][];
  /** Arcs: [cx, cy, r, start_deg, end_deg] */
  arcs: [number, number, number, number, number][];
  /** Circles: [cx, cy, r] */
  circles: [number, number, number][];
  texts: CadTextEntity[];
}

export interface DoorInfo {
  id: string;
  x: number;
  y: number;
  width_mm: number;
  swing_angle_deg: number;
  start_angle_deg: number;
  end_angle_deg: number;
  hinge_x: number;
  hinge_y: number;
  layer?: string;
}

export interface WindowInfo {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width_mm: number;
  thickness_mm?: number;
  layer?: string;
}

export interface BoundsMm {
  min_x: number;
  min_y: number;
  max_x: number;
  max_y: number;
  width: number;
  height: number;
}

export interface FloorPlanData {
  source_dxf_id: string;
  filename: string;
  units: 'mm' | 'cm' | 'm';
  unit_to_mm: number;
  bounds_mm: BoundsMm;
  layers: CadLayer[];
  entity_groups_by_layer: Record<string, CadEntityGroup>;
  wall_segments: [number, number, number, number][];
  doors: DoorInfo[];
  windows: WindowInfo[];
  columns: ([number, number, number, number] | [number, number][])[];
  beams: [number, number, number, number][];
  dimensions: CadTextEntity[];
  raw_scale_note?: string | null;
}

export type FurnitureCategory =
  | 'living'
  | 'bedroom'
  | 'dining'
  | 'kitchen'
  | 'bathroom'
  | 'other';

export type FillPattern = 'solid' | 'wood' | 'marble' | 'tile' | 'fabric';

export interface FurnitureCatalogItem {
  id: string;
  name: string;
  category: FurnitureCategory;
  width: number;
  depth: number;
  default_color: string;
  default_fill_color: string;
  default_fill_pattern: FillPattern;
  default_material: string;
  front_access_mm: number;
  symbol_type: string;
  description?: string;
}

export interface FurnitureInstance {
  id: string;
  catalog_id: string;
  name: string;
  category: FurnitureCategory;
  x: number;
  y: number;
  width: number;
  depth: number;
  rotation: number;
  color: string;
  fill_color: string;
  fill_pattern: FillPattern;
  material: string;
  opacity: number;
  stroke_width: number;
  layer: string;
  lock_aspect: boolean;
  room_id?: string | null;
}

export type RoomType =
  | 'living'
  | 'bedroom'
  | 'master_bedroom'
  | 'dining'
  | 'kitchen'
  | 'bathroom'
  | 'study'
  | 'balcony'
  | 'hallway'
  | 'storage'
  | 'other';

export interface RoomPolygon {
  id: string;
  name: string;
  room_type: RoomType | string;
  polygon: [number, number][];
  area_sqm: number;
  perimeter_m: number;
  wall_lengths: number[];
  usable_polygon?: [number, number][] | null;
  door_ids: string[];
  window_ids: string[];
  manual_override: boolean;
}

export interface ClearanceRules {
  main_circulation_mm: number;
  secondary_circulation_mm: number;
  door_clearance_mm: number;
  window_clearance_mm: number;
  furniture_wall_gap_mm: number;
  furniture_gap_mm: number;
  front_access_mm: number;
}

export interface ValidationIssue {
  id: string;
  severity: 'error' | 'warning';
  rule_code: string;
  message: string;
  furniture_ids: string[];
  room_id?: string | null;
  x?: number | null;
  y?: number | null;
  overridden: boolean;
}

export interface RoomUtilization {
  room_id: string;
  room_name: string;
  area_sqm: number;
  furniture_area_sqm: number;
  utilization_pct: number;
}

export interface ValidationReport {
  issues: ValidationIssue[];
  room_utilization: Record<string, number> | RoomUtilization[];
  disclaimer: string;
}

export type DesignThemeId =
  | 'modern_minimalist'
  | 'scandinavian'
  | 'japanese_zen'
  | 'contemporary_luxury'
  | 'industrial'
  | 'nordic'
  | 'warm_modern'
  | 'classic_european';

export interface LayoutVersion {
  id: string;
  name: string;
  strategy: string;
  theme_id: DesignThemeId;
  furniture: FurnitureInstance[];
  rooms_override?: RoomPolygon[] | null;
  overridden_issue_ids: string[];
  created_at: string;
  updated_at: string;
  notes?: string;
}

export interface AiGenerateRequest {
  floor_plan: FloorPlanData;
  rooms: RoomPolygon[];
  strategies?: string[];
  theme_id?: DesignThemeId;
  preferred_style?: string;
  llm_provider?: string | null;
  llm_api_key?: string | null;
}

export interface ProjectData {
  id: string;
  name: string;
  base_plan: FloorPlanData;
  rooms: RoomPolygon[];
  versions: LayoutVersion[];
  active_version_id: string;
  clearance_rules: ClearanceRules;
  theme_settings: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  filename: string;
  version_count: number;
  room_count: number;
  created_at: string;
  updated_at: string;
}

export interface PdfExportOptions {
  paper_size: 'A4' | 'A3' | 'custom';
  custom_width_mm?: number;
  custom_height_mm?: number;
  orientation: 'portrait' | 'landscape';
  scale: '1:50' | '1:100' | '1:150' | 'auto';
  color_mode: 'color' | 'bw';
  title: string;
  show_dimensions: boolean;
  show_room_labels: boolean;
  show_legend: boolean;
}

export interface DxfExportOptions {
  include_rooms: boolean;
  include_dimensions: boolean;
  furniture_layer: string;
}
