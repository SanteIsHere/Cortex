import { createHash } from 'node:crypto';
export function chatRequestHash(input: { message: string; filter: string | null; expectedLastTurnNo: number }): string {
  return createHash('sha256').update(JSON.stringify({ message: input.message, filter: input.filter, expectedLastTurnNo: input.expectedLastTurnNo })).digest('hex');
}
