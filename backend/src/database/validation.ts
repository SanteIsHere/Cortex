import { z } from 'zod';
import { DatabaseError } from './errors';

export function validate<S extends z.ZodTypeAny>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) throw new DatabaseError(400, 'INVALID_INPUT', 'Invalid request fields.');
  return result.data;
}
export const firebaseUid = z.string().min(1).max(128);
const profileName = z.preprocess(value => value == null || (typeof value === 'string' && !value.trim()) ? undefined : value, z.string().trim().min(1).max(100).optional());
export const profileSchema = z.object({ first_name: profileName, last_name: profileName });
export const rawgId = z.union([z.string().regex(/^[1-9]\d*$/), z.number().int().positive().safe()])
  .transform(String).refine(value => value.length <= 100);
export const internalId = z.coerce.number().int().positive().max(2147483647);
const nullableText = (max: number) => z.string().max(max).nullish();
export const gameInputSchema = z.object({
  id: rawgId,
  name: z.string().trim().min(1).max(255),
  description_raw: z.string().refine(value => Buffer.byteLength(value, 'utf8') <= 65535).nullish(),
  background_image: nullableText(500),
  cover_image_url: nullableText(500),
  released: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
    const date = new Date(value);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }).nullish(),
  playtime: z.number().int().min(0).max(2147483647).nullish(),
  age_rating: nullableText(50),
  difficulty: z.enum(['Easy', 'Medium', 'Hard', 'Variable']).nullish(),
  completion_time_hours: z.number().int().min(0).max(2147483647).nullish(),
  developer: nullableText(150),
  publisher: nullableText(150),
  metacritic: z.number().int().min(0).max(100).nullish(),
  website: z.union([z.literal(''), z.string().url().max(2048)]).nullish(),
  genres: z.array(z.object({ name: z.string().trim().min(1).max(100) })).max(100).optional(),
  platforms: z.array(z.object({ platform: z.object({ name: z.string().trim().min(1).max(100) }) })).max(100).optional(),
});
export const libraryStatus = z.enum(['bookmarked', 'backlog', 'playing', 'completed', 'dropped']);
export const libraryInput = z.object({ game: gameInputSchema, status: libraryStatus.default('backlog') });
export type GameInput = z.infer<typeof gameInputSchema>;



export const reviewInput = z.object({
  rating: z.number().int().min(1).max(5),
  reviewText: z.string().trim().min(1).max(5000),
  isReviewPublic: z.boolean().default(true),
});
