import { Platform } from 'react-native';
import { colors } from '../themes/colors';

/**
 * Page-level CSS for the web build (Expo's default page has a white background).
 *
 * On phones the browser's address bar hides while scrolling, which makes the visible
 * area taller than it was at load. Without this, the white page background showed in
 * that gap below the app. The dark background hides any gap, and 100dvh (dynamic
 * viewport height) keeps the app sized to what is actually visible.
 */
export function installWebPageStyles(): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  if (document.getElementById('cortex-page-styles')) return;

  const style = document.createElement('style');
  style.id = 'cortex-page-styles';
  style.textContent = `
    html, body { background-color: ${colors.background}; }
    html, body, #root { min-height: 100%; }
    @supports (height: 100dvh) {
      html, body, #root { min-height: 100dvh; }
    }
    body { overscroll-behavior-y: none; }
  `;
  document.head.appendChild(style);
}
