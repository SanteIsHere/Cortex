import { z } from 'zod';
import { chatUuid, chatMessageText } from './chatValidation';
import { VECTOR_MODEL, VECTOR_PROMPT_VERSION } from '../services/vectorPrompt';
const names = z.array(z.string().trim().min(1).max(100)).max(30);
export const vectorPreferences = z.object({
  preferredDifficulty: z.enum(['Easy', 'Normal', 'Hard', 'Any']),
  availableTimeMinutes: z.number().int().min(0).max(2147483647).nullable(),
  userPlatforms: names, favoriteGenres: names,
}).strict();
export const generationContext = z.object({
  model: z.literal(VECTOR_MODEL), promptVersion: z.literal(VECTOR_PROMPT_VERSION),
  preferences: vectorPreferences, effectiveFilter: z.string().max(100).nullable(),
  difficultyContext: z.string().max(6000),
}).strict().refine(value => Buffer.byteLength(JSON.stringify(value), 'utf8') <= 14000);
export type GenerationContext = z.output<typeof generationContext>;
export const chatRequestContext = z.object({
  filter: z.string().min(1).max(100).nullable(), expectedLastTurnNo: z.number().int().min(0).max(4294967294),
  generationContext: generationContext.optional(),
}).strict().refine(value => Buffer.byteLength(JSON.stringify(value), 'utf8') <= 16384);
export const vectorProviderInput = z.object({
  ownerUserId: z.number().int().positive().max(2147483647), conversationId: chatUuid,
  requestId: chatUuid, turnNo: z.number().int().min(1).max(4294967295), attemptId: chatUuid,
  message: chatMessageText, filter: z.string().min(1).max(100).nullable(),
}).strict();
const optionalText = (max: number) => z.string().trim().min(1).max(max).nullish();
export const vectorResult = z.object({
  reply: z.string().min(1).max(12000).refine(value => Buffer.byteLength(value, 'utf8') <= 48000),
  gameTitle: optionalText(255), gameGenre: optionalText(100), matchRationale: optionalText(4000),
  sessionLength: optionalText(100), platforms: names.optional(),
}).strict();
export type VectorResult = z.output<typeof vectorResult>;
