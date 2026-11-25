import { z } from 'zod';
import { DatabaseError } from './errors';
export const CHAT_MESSAGE_MAX_CHARACTERS = 4000;
export const chatUuid = z.string().uuid().transform(value => value.toLowerCase());
export const createConversationInput = z.object({ creationKey: chatUuid }).strict();
export const chatMessageText = z.string().trim().min(1).max(CHAT_MESSAGE_MAX_CHARACTERS)
  .refine(value => Buffer.byteLength(value, 'utf8') <= 16000);
const positiveInteger = z.string().regex(/^[1-9]\d*$/).transform(Number)
  .refine(value => Number.isSafeInteger(value) && value <= 4294967295);
export const chatTimestamp = z.string().datetime({ precision: 3 }).refine(value => {
  const year = Number(value.slice(0, 4));
  return year >= 1000 && year <= 9999 && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
});
const timestamp = chatTimestamp;
const cursorData = z.object({ updatedAt: timestamp, conversationId: chatUuid }).strict();
export type ConversationCursor = z.infer<typeof cursorData>;
export function encodeConversationCursor(cursor: ConversationCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}
export function decodeConversationCursor(value: string): ConversationCursor {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length > 512) throw new Error();
    const parsed = cursorData.safeParse(JSON.parse(Buffer.from(value, 'base64url').toString('utf8')));
    if (!parsed.success || !Number.isFinite(Date.parse(parsed.data.updatedAt))) throw new Error();
    return parsed.data;
  } catch { throw new DatabaseError(400, 'INVALID_INPUT', 'Invalid pagination cursor.'); }
}
export const conversationPageInput = z.object({
  limit: positiveInteger.refine(value => value <= 100).optional().default('20'),
  cursor: z.string().min(1).max(512).optional(),
}).strict();
// Page by whole turns so a user/assistant pair is never split across pages.
export const messagePageInput = z.object({
  limit: positiveInteger.refine(value => value <= 50).optional().default('20'),
  beforeTurn: positiveInteger.optional(),
}).strict();

const textBytes = (maxCharacters: number, maxBytes: number) => z.string().min(1).max(maxCharacters)
  .refine(value => Buffer.byteLength(value, 'utf8') <= maxBytes);
export const retryRequestInput = z.object({}).strict().default({});
export const sendMessageInput = z.object({
  requestId: chatUuid,
  expectedLastTurnNo: z.number().int().min(0).max(4294967294),
  message: chatMessageText,
  filter: z.string().trim().min(1).max(100).nullable().optional().transform(value => value ?? null),
  // Same meaning as on POST /api/recommendations/chat: true = incognito (no profile preferences, no history).
  ignoreUserPreferences: z.boolean().optional().default(false),
}).strict();
export const CHAT_MAX_RECOMMENDATIONS = 10;
/** Per-card maximum; lists retain the existing aggregate byte limit. */
export const CHAT_RECOMMENDATION_MAX_BYTES = 10240;
export const CHAT_RECOMMENDATIONS_MAX_BYTES = 32768;
export const recommendationSnapshot = z.object({
  recommendationId: z.number().int().positive().max(2147483647).nullish(),
  rankPosition: z.number().int().min(1).max(CHAT_MAX_RECOMMENDATIONS).optional(),
  playtime: z.number().int().min(0).max(100000).nullish(),
  gameId: z.number().int().positive().max(2147483647).nullable(),
  external_api_id: z.string().regex(/^[1-9]\d*$/).max(100).nullish(),
  // Absent on cards saved before IGDB became primary; those ids are RAWG ids.
  api_source: z.enum(['igdb', 'rawg']).optional(),
  title: textBytes(255, 1020), rating: z.number().finite().min(0).max(5).nullable(),
  sessionLength: textBytes(100, 400).nullable(), platforms: z.array(textBytes(100, 400)).max(30),
  matchRationale: textBytes(4000, 16000).nullable(), description: z.string().max(12000).optional(),
  genre: z.string().max(500).optional(), coverUrl: z.string().url().max(2048).optional(),
  difficulty: z.enum(['Easy', 'Medium', 'Hard', 'Variable']).nullish(),
}).strict().refine(value => Buffer.byteLength(JSON.stringify(value), 'utf8') <= CHAT_RECOMMENDATION_MAX_BYTES);
export const recommendationList = z.array(recommendationSnapshot).max(CHAT_MAX_RECOMMENDATIONS)
  .refine(value => Buffer.byteLength(JSON.stringify(value), 'utf8') <= CHAT_RECOMMENDATIONS_MAX_BYTES);
export const providerReply = z.object({
  reply: textBytes(12000, 48000),
  recommendations: recommendationList.optional().default([]),
}).strict();
/** recommendation_snapshot holds an array of cards; turns saved before ranked lists hold one object. */
export function storedRecommendations(value: unknown): unknown {
  if (value === null || value === undefined) return [];
  const parsed = storedJson(value);
  if (parsed === null) return [];
  return Array.isArray(parsed) ? parsed : [parsed];
}
const uint = z.number().int().min(0).max(4294967295);
export const storedConversation = z.object({
  conversationId: chatUuid, title: z.string().max(120), status: z.enum(['active', 'archived']),
  lastTurnNo: uint, processing: z.boolean(), createdAt: chatTimestamp, updatedAt: chatTimestamp,
}).strict();
export const storedMessage = z.object({
  messageId: chatUuid, conversationId: chatUuid, turnNo: uint.refine(value => value > 0),
  role: z.enum(['user', 'assistant']), requestId: chatUuid,
  status: z.enum(['pending', 'completed', 'failed']), content: z.string().max(12000).nullable(),
  recommendations: recommendationList, errorCode: z.string().regex(/^[A-Z_]+$/).max(64).nullable(),
  createdAt: chatTimestamp, completedAt: chatTimestamp.nullable(),
}).strict().superRefine((value, context) => {
  const invalid = value.role === 'user'
    ? value.status !== 'completed' || !chatMessageText.safeParse(value.content).success || value.recommendations.length > 0 || value.errorCode !== null || value.completedAt === null
    : value.status === 'completed'
      ? !providerReply.safeParse({ reply: value.content, recommendations: value.recommendations }).success || value.completedAt === null || value.errorCode !== null
      : value.content !== null || value.recommendations.length > 0 || (value.status === 'pending' ? value.errorCode !== null || value.completedAt !== null : value.errorCode === null || value.completedAt === null);
  if (invalid) context.addIssue({ code: 'custom', message: 'Invalid message state' });
});
export function stored<T extends z.ZodTypeAny>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new DatabaseError(500, 'CHAT_DATA_INVALID', 'Stored chat data is invalid.');
  return result.data;
}
export function storedJson(value: unknown, maximumBytes = 32768): unknown {
  try {
    const encoded = typeof value === 'string' ? value : JSON.stringify(value);
    if (typeof encoded !== 'string' || Buffer.byteLength(encoded, 'utf8') > maximumBytes) throw new Error();
    return JSON.parse(encoded);
  } catch { throw new DatabaseError(500, 'CHAT_DATA_INVALID', 'Stored chat data is invalid.'); }
}
export function storedTimestamp(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}(?:000)?Z$/.test(value)) {
    throw new DatabaseError(500, 'CHAT_DATA_INVALID', 'Stored chat timestamp is invalid.');
  }
  return stored(chatTimestamp, value.replace(/(\.\d{3})000Z$/, '$1Z'));
}
