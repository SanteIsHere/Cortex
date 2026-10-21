/*
Define the colorscheme for the application
*/

/**
 * This object is a constant that
 * establishes the color scheme for
 * the application
 */
export const colors = {
  // Surfaces & Layout
    background: '#090D16',
    surface: '#1E293B',
    surfaceHighlight: '#334155',
    border: '#334155',

    // Brand / Actions
    primary: '#4F46E5',
    primaryHover: '#6366F1',

    // Typography
    textPrimary: '#F8FAFC',
    textMuted: '#94A3B8',
    textSecondary: '#64748B',

    // Feedback & Statuses
    success: '#10B981',
    successBackground: '#064E3B',
    danger: '#EF4444',
    accentBlue: '#38BDF8',
  } as const;

export type AppColors = typeof colors;
