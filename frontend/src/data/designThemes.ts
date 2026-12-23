import type { DesignThemeId, FillPattern } from '../types';

export interface DesignThemeConfig {
  id: DesignThemeId;
  name: string;
  description: string;
  wallColor: string;
  floorColor: string;
  furniturePalette: {
    primary: string;
    secondary: string;
    accent: string;
    stroke: string;
  };
  defaultMaterial: FillPattern;
  strokeWidth: number;
  opacity: number;
  swatches: string[];
}

export const DESIGN_THEMES: Record<DesignThemeId, DesignThemeConfig> = {
  modern_minimalist: {
    id: 'modern_minimalist',
    name: '現代極簡',
    description: '黑白灰俐落線條與低彩度空間層次',
    wallColor: '#1E293B',
    floorColor: '#F8FAFC',
    furniturePalette: {
      primary: '#E2E8F0',
      secondary: '#CBD5E1',
      accent: '#3B82F6',
      stroke: '#334155',
    },
    defaultMaterial: 'solid',
    strokeWidth: 1.5,
    opacity: 0.92,
    swatches: ['#F8FAFC', '#E2E8F0', '#94A3B8', '#334155', '#3B82F6'],
  },
  scandinavian: {
    id: 'scandinavian',
    name: '北歐簡約',
    description: '淺橡木搭配柔和白灰布藝，明亮舒爽',
    wallColor: '#334155',
    floorColor: '#FAF7F2',
    furniturePalette: {
      primary: '#E8D8C3',
      secondary: '#E2E8F0',
      accent: '#60A5FA',
      stroke: '#64748B',
    },
    defaultMaterial: 'wood',
    strokeWidth: 1.5,
    opacity: 0.9,
    swatches: ['#FAF7F2', '#E8D8C3', '#D6E4E5', '#9DB2BF', '#64748B'],
  },
  japanese_zen: {
    id: 'japanese_zen',
    name: '日式禪風',
    description: '溫潤原木、榻榻米與自然留白靜謐感',
    wallColor: '#44403C',
    floorColor: '#F5F2EB',
    furniturePalette: {
      primary: '#D6B892',
      secondary: '#E7E5E4',
      accent: '#65A30D',
      stroke: '#57534E',
    },
    defaultMaterial: 'wood',
    strokeWidth: 1.4,
    opacity: 0.92,
    swatches: ['#F5F2EB', '#D6B892', '#A8A29E', '#78716C', '#65A30D'],
  },
  contemporary_luxury: {
    id: 'contemporary_luxury',
    name: '當代奢華',
    description: '大理石紋理、深胡桃木與香檳金點綴',
    wallColor: '#0F172A',
    floorColor: '#F4F4F5',
    furniturePalette: {
      primary: '#E4E4E7',
      secondary: '#A1A1AA',
      accent: '#D97706',
      stroke: '#27272A',
    },
    defaultMaterial: 'marble',
    strokeWidth: 1.8,
    opacity: 0.95,
    swatches: ['#F4F4F5', '#E4E4E7', '#71717A', '#27272A', '#D97706'],
  },
  industrial: {
    id: 'industrial',
    name: '工業風',
    description: '鐵件深灰、仿舊原木與粗獷質感',
    wallColor: '#18181B',
    floorColor: '#E5E7EB',
    furniturePalette: {
      primary: '#9CA3AF',
      secondary: '#B48A64',
      accent: '#EA580C',
      stroke: '#1F2937',
    },
    defaultMaterial: 'solid',
    strokeWidth: 2.0,
    opacity: 0.92,
    swatches: ['#E5E7EB', '#9CA3AF', '#B48A64', '#374151', '#EA580C'],
  },
  nordic: {
    id: 'nordic',
    name: '北歐自然',
    description: '鼠尾草綠、暖白與天然實木柔和配色',
    wallColor: '#374151',
    floorColor: '#F9FAFB',
    furniturePalette: {
      primary: '#DDE5B6',
      secondary: '#E5E0D8',
      accent: '#4F772D',
      stroke: '#4B5563',
    },
    defaultMaterial: 'fabric',
    strokeWidth: 1.5,
    opacity: 0.9,
    swatches: ['#F9FAFB', '#DDE5B6', '#E5E0D8', '#84A98C', '#4F772D'],
  },
  warm_modern: {
    id: 'warm_modern',
    name: '溫潤現代',
    description: '奶茶色系、圓潤木質與大地色現代美學',
    wallColor: '#451A03',
    floorColor: '#FFFBEB',
    furniturePalette: {
      primary: '#E6CCB2',
      secondary: '#DDB892',
      accent: '#B08968',
      stroke: '#7F5539',
    },
    defaultMaterial: 'fabric',
    strokeWidth: 1.5,
    opacity: 0.92,
    swatches: ['#FFFBEB', '#EDE0D4', '#E6CCB2', '#B08968', '#7F5539'],
  },
  classic_european: {
    id: 'classic_european',
    name: '古典歐風',
    description: '象牙白線板、深色實木與典雅比例',
    wallColor: '#1E293B',
    floorColor: '#FEFCE8',
    furniturePalette: {
      primary: '#F3E8D2',
      secondary: '#C8B6A6',
      accent: '#991B1B',
      stroke: '#5C4033',
    },
    defaultMaterial: 'wood',
    strokeWidth: 1.8,
    opacity: 0.94,
    swatches: ['#FEFCE8', '#F3E8D2', '#C8B6A6', '#5C4033', '#991B1B'],
  },
};

export const DESIGN_THEME_LIST: DesignThemeConfig[] = Object.values(DESIGN_THEMES);
