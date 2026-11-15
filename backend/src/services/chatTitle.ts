// Saved chats are titled from the user's first message so the History list is easy to scan.
// Keep in sync with chatTitleFromMessage in frontend/src/services/chatPresentation.ts.
export const DEFAULT_CHAT_TITLE = 'New conversation';
export const CHAT_TITLE_MAX_CHARACTERS = 60;

export function chatTitleFromMessage(message: string): string {
  const text = message.replace(/\s+/g, ' ').trim();
  if (!text) return DEFAULT_CHAT_TITLE;
  const characters = Array.from(text); // code points, so emoji are never split in half
  let title = text;
  if (characters.length > CHAT_TITLE_MAX_CHARACTERS) {
    const cut = characters.slice(0, CHAT_TITLE_MAX_CHARACTERS - 1).join('');
    const lastSpace = cut.lastIndexOf(' ');
    // Prefer ending on a whole word unless that would throw away most of the title.
    title = (lastSpace >= 30 ? cut.slice(0, lastSpace) : cut).replace(/[\s.,;:!?-]+$/, '') + '…';
  }
  return title.charAt(0).toUpperCase() + title.slice(1);
}
