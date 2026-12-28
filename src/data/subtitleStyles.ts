import type { SubtitleHighlightStyle } from '../types/studio';

export interface SubtitleHighlightPreset {
  id: SubtitleHighlightStyle;
  label: string;
  description: string;
}

export const SUBTITLE_HIGHLIGHT_PRESETS: SubtitleHighlightPreset[] = [
  {
    id: 'pill',
    label: 'Solid Pill',
    description: 'Clean rounded badge behind the active word.',
  },
  {
    id: 'neon',
    label: 'Glowing Neon',
    description: 'Luminous neon halo and glowing rim border.',
  },
  {
    id: 'underline',
    label: 'Underline Gradient',
    description: 'Sweeping two-tone gradient bar under the word.',
  },
  {
    id: 'bounce',
    label: 'Bounce Pop',
    description: 'Energetic spring pop with high-contrast badge.',
  },
  {
    id: 'gradient',
    label: 'Gradient Chip',
    description: 'Two-tone diagonal gradient highlight pill.',
  },
  {
    id: 'glow_text',
    label: 'Spotlight Text',
    description: 'Box-free radiant text pop for clean frames.',
  },
];

export const SUBTITLE_COLOR_SWATCHES: Array<{ hex: string; label: string }> = [
  { hex: '#E5484D', label: 'Signal Red' },
  { hex: '#FACC15', label: 'Shorts Yellow' },
  { hex: '#22D3EE', label: 'Neon Cyan' },
  { hex: '#A855F7', label: 'Electric Violet' },
  { hex: '#4ADE80', label: 'Punch Green' },
  { hex: '#FB923C', label: 'Sunset Orange' },
];

const COMPANION_COLOR_MAP: Record<string, string> = {
  '#E5484D': '#FB923C',
  '#FACC15': '#F97316',
  '#22D3EE': '#3B82F6',
  '#A855F7': '#EC4899',
  '#4ADE80': '#06B6D4',
  '#FB923C': '#F43F5E',
};

function parseHex(hex: string): [number, number, number] | null {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if ([r, g, b].some(Number.isNaN)) return null;
    return [r, g, b];
  }
  if (clean.length !== 6) return null;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return null;
  return [r, g, b];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${clamp(r).toString(16).padStart(2, '0')}${clamp(g).toString(16).padStart(2, '0')}${clamp(b).toString(16).padStart(2, '0')}`.toUpperCase();
}

/**
 * Returns a harmonious secondary color for gradient highlights and neon rims.
 */
export function getHighlightSecondaryColor(primaryHex: string): string {
  const upper = primaryHex.trim().toUpperCase();
  if (COMPANION_COLOR_MAP[upper]) return COMPANION_COLOR_MAP[upper];

  const rgb = parseHex(upper);
  if (!rgb) return '#FB923C';
  // Shift hue mildly by rotating channels toward warm/cool energy while preserving brightness
  const [r, g, b] = rgb;
  return rgbToHex(r * 0.72 + b * 0.45, g * 0.85 + 32, b * 0.65 + r * 0.35 + 24);
}

/**
 * Returns true when a highlight color is bright enough to require dark text for strong contrast.
 */
export function isLightHighlightColor(hex: string): boolean {
  const rgb = parseHex(hex);
  if (!rgb) return false;
  const [r, g, b] = rgb;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.66;
}
