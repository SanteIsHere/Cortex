/**
 * Shared layout constants.
 */

// The floating Vector chat button (App.tsx `chatFab`) is 56px tall and sits 24px above
// the bottom edge. Scrollable screens add this much bottom padding so their last items
// (pagination, card buttons) can scroll out from under it. 56 + 24 + 24px gap = 104.
export const FAB_CLEARANCE = 104;

// Same rule as the Vector chat: phones in portrait are under 600px wide, phones in
// landscape are under 500px tall.
export const isPhoneSize = (width: number, height: number) => width < 600 || height < 500;

// Minimum size for anything tappable (WCAG 2.5.5 / Apple & Android guidance: 44px).
export const TOUCH_TARGET = 44;
