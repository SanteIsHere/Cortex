
/*
Define the color scheme for the application
*/

/**
 * Unified application design tokens and color constants.
 */
export const colors = {
  // Backgrounds & Surfaces
  background: '#090D16',
  sidebarBackground: '#0B0F19',
  surfaceModal: '#0F172A',
  surface: '#1E293B',
  surfaceHover: '#243247',

  // Borders & Dividers
  border: '#334155',
  borderLight: '#475569',

  // Brand Indigo Palette
  primary: '#4F46E5',
  primaryHover: '#4338CA',
  primaryLight: '#6366F1',
  primarySubtle: '#312E81',
  primarySubtleHover: '#3730A3',
  linkText: '#818CF8',
  badgeText: '#C7D2FE',

  // Typography
  white: '#FFFFFF',
  textPrimary: '#F8FAFC',
  textBody: '#CBD5E1',
  textMuted: '#94A3B8',
  textSubtle: '#8492A6', // 4.6:1 on surface; was #64748B (3.1:1, below WCAG AA)

  // Status & Feedback - Green
  success: '#10B981',
  successHover: '#059669',
  successBackground: '#064E3B',

  // Status & Feedback - Red / Danger
  danger: '#EF4444',
  dangerBg: '#7F1D1D',
  dangerBgHover: '#991B1B',
  dangerBorderHover: '#F87171',
  dangerText: '#FCA5A5',

  // Status & Feedback - Amber / Yellow
  warning: '#F59E0B',
  ratingYellow: '#FBBF24',

  // Status & Feedback - Sky Blue
  accentSky: '#38BDF8',

  // Overlays / Alpha Masks
  overlayModal: 'rgba(5, 8, 15, 0.75)',
  overlayGate: 'rgba(9, 13, 22, 0.78)',
  overlayDim: 'rgba(0, 0, 0, 0.5)',
} as const;

export type AppColors = typeof colors;
