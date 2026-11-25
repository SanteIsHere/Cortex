import { z } from 'zod';
import { chatUuid, chatMessageText } from './chatValidation';
import { VECTOR_RECORDED_MODELS, VECTOR_PROMPT_VERSIONS } from '../services/vectorPrompt';

const names = z.array(z.string().trim().min(1).max(100)).max(30);

// US002: one compact library entry sent to Vector (ordered by priority: highest rated, then most recently updated).
export const MAX_LIBRARY_ENTRIES = 40;
export const vectorLibraryEntry = z.object({
  title: z.string().trim().min(1).max(255),
  status: z.enum(['backlog', 'playing', 'completed', 'dropped']),
  rating: z.number().int().min(1).max(5).nullable(),
  review: z.string().trim().max(200).nullable().optional(),
}).strict();
export type VectorLibraryEntry = z.output<typeof vectorLibraryEntry>;

export const vectorPreferences = z.object({
  preferredDifficulty: z.enum(['Easy', 'Normal', 'Hard', 'Any']),
  availableTimeMinutes: z.number().int().min(0).max(2147483647).nullable(),
  userPlatforms: names, favoriteGenres: names,
}).strict();

export const generationContext = z.object({
  model: z.enum(VECTOR_RECORDED_MODELS), promptVersion: z.enum(VECTOR_PROMPT_VERSIONS),
  preferences: vectorPreferences, effectiveFilter: z.string().max(100).nullable(),
  difficultyContext: z.string().max(6000),
  // Optional so frozen v1-v3 contexts from older saved chats still parse.
  library: z.array(vectorLibraryEntry).max(MAX_LIBRARY_ENTRIES).optional(),
  // Explicit optional-data availability; absent on legacy frozen contexts and Incognito turns.
  libraryUnavailable: z.literal(true).optional(),
}).strict().refine(value => !(value.libraryUnavailable && value.library !== undefined))
  .refine(value => Buffer.byteLength(JSON.stringify(value), 'utf8') <= 14000);

export type GenerationContext = z.output<typeof generationContext>;

export const chatRequestContext = z.object({
  filter: z.string().min(1).max(100).nullable(), expectedLastTurnNo: z.number().int().min(0).max(4294967294),
  // Stored only when true; absent on turns saved before the personalization toggle.
  ignoreUserPreferences: z.literal(true).optional(),
  generationContext: generationContext.optional(),
}).strict().refine(value => Buffer.byteLength(JSON.stringify(value), 'utf8') <= 16384);

export const vectorProviderInput = z.object({
  ownerUserId: z.number().int().positive().max(2147483647), conversationId: chatUuid,
  requestId: chatUuid, turnNo: z.number().int().min(1).max(4294967295), attemptId: chatUuid,
  message: chatMessageText, filter: z.string().min(1).max(100).nullable(),
  ignoreUserPreferences: z.boolean(),
}).strict();

const optionalText = (max: number) => z.string().trim().min(1).max(max).nullish();
// One ranked candidate, matching the RESPONSE FORMAT of the shared ranked prompt.

export const vectorCandidate = z.object({
  rankPosition: z.number().int().min(1).max(10).optional(),
  gameTitle: z.string().trim().min(1).max(255),
  gameGenre: optionalText(100), matchRationale: optionalText(4000),
  sessionLength: optionalText(100), platforms: names.optional(),
}); // Unknown candidate keys are dropped (as main's route tolerates them) rather than failing the turn.

export const vectorResult = z.object({
  reply: z.string().min(1).max(12000).refine(value => Buffer.byteLength(value, 'utf8') <= 48000),
  recommendations: z.array(vectorCandidate).max(10).optional().default([]),
}).strict();

export type VectorResult = z.output<typeof vectorResult>;
