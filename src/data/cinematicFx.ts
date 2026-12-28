import type { CinematicFxConfig, ColorGradeId, TransitionStyle } from '../types/studio';

export const DEFAULT_CINEMATIC_FX: CinematicFxConfig = {
  colorGrade: 'teal_orange',
  letterbox: true,
  vignette: true,
  filmGrain: true,
  lensFlare: true,
  particles: true,
  transition: 'seamless_glide',
};

export interface ColorGradePreset {
  id: ColorGradeId;
  label: string;
  swatch: string;
  cssFilter: string;
  tintOverlay: string;
  keyTint: string;
  rimTint: string;
}

export const COLOR_GRADE_PRESETS: ColorGradePreset[] = [
  {
    id: 'studio',
    label: 'Clean Studio',
    swatch: 'linear-gradient(135deg, #334155 0%, #94a3b8 100%)',
    cssFilter: 'contrast(1.04) saturate(1.04)',
    tintOverlay: 'transparent',
    keyTint: '#FFF4E8',
    rimTint: '#93C5FD',
  },
  {
    id: 'teal_orange',
    label: 'Teal & Orange',
    swatch: 'linear-gradient(135deg, #0f766e 0%, #ea580c 100%)',
    cssFilter: 'contrast(1.12) saturate(1.14) sepia(0.08)',
    tintOverlay: 'linear-gradient(160deg, rgba(14,116,144,0.16) 0%, rgba(234,88,12,0.14) 100%)',
    keyTint: '#FFD2A8',
    rimTint: '#22D3EE',
  },
  {
    id: 'bollywood_warm',
    label: 'Bollywood Warm',
    swatch: 'linear-gradient(135deg, #9f1239 0%, #f59e0b 100%)',
    cssFilter: 'contrast(1.1) saturate(1.22) brightness(1.02) sepia(0.14)',
    tintOverlay: 'linear-gradient(180deg, rgba(245,158,11,0.13) 0%, rgba(159,18,57,0.16) 100%)',
    keyTint: '#FFCB8C',
    rimTint: '#FB7185',
  },
  {
    id: 'cyber_neon',
    label: 'Cyber Neon',
    swatch: 'linear-gradient(135deg, #7c3aed 0%, #06b6d4 100%)',
    cssFilter: 'contrast(1.18) saturate(1.28) hue-rotate(-8deg)',
    tintOverlay: 'linear-gradient(135deg, rgba(124,58,237,0.18) 0%, rgba(6,182,212,0.16) 100%)',
    keyTint: '#E9D5FF',
    rimTint: '#22D3EE',
  },
  {
    id: 'golden_hour',
    label: 'Golden Hour',
    swatch: 'linear-gradient(135deg, #b45309 0%, #fde68a 100%)',
    cssFilter: 'contrast(1.08) saturate(1.18) sepia(0.24) brightness(1.04)',
    tintOverlay: 'radial-gradient(circle at 80% 18%, rgba(251,191,36,0.22), transparent 62%)',
    keyTint: '#FFBE73',
    rimTint: '#FDE68A',
  },
  {
    id: 'noir',
    label: 'Noir B&W',
    swatch: 'linear-gradient(135deg, #09090b 0%, #a1a1aa 100%)',
    cssFilter: 'grayscale(1) contrast(1.28) brightness(0.98)',
    tintOverlay: 'radial-gradient(circle at 50% 42%, rgba(255,255,255,0.06), rgba(0,0,0,0.34))',
    keyTint: '#F1F5F9',
    rimTint: '#94A3B8',
  },
];

export const TRANSITION_OPTIONS: Array<{ id: TransitionStyle; label: string }> = [
  { id: 'seamless_glide', label: 'Seamless Glide' },
  { id: 'whip_pan', label: 'Whip Pan' },
  { id: 'crossfade', label: 'Cross Dissolve' },
  { id: 'light_wipe', label: 'Light Wipe' },
  { id: 'zoom_through', label: 'Zoom Through' },
  { id: 'dip_black', label: 'Dip Black' },
  { id: 'flash', label: 'Cinema Flash' },
  { id: 'cut', label: 'Hard Cut' },
];
