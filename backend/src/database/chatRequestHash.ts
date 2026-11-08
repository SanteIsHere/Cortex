import { createHash } from 'node:crypto';
export interface ChatRequestHashInput { message: string; filter: string | null; expectedLastTurnNo: number; ignoreUserPreferences?: boolean }
/** The personalization flag is hashed only when set, so turns stored before it existed keep their hashes. */
export function chatRequestHash(input: ChatRequestHashInput): string {
  return createHash('sha256').update(JSON.stringify({ message: input.message, filter: input.filter, expectedLastTurnNo: input.expectedLastTurnNo,
    ...(input.ignoreUserPreferences ? { ignoreUserPreferences: true } : {}) })).digest('hex');
}
