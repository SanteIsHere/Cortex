import { z } from 'zod';
import { DatabaseError } from './errors';

export function validate<S extends z.ZodTypeAny>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    console.warn('[Zod Validation Failure]', JSON.stringify(result.error.format()));
    throw new DatabaseError(400, 'INVALID_INPUT', 'Invalid request fields.');
  }
  return result.data;
}

export const firebaseUid = z.string().min(1).max(128);

const profileName = z.preprocess(
  (value) => (value == null || (typeof value === 'string' && !value.trim()) ? undefined : value),
  z.string().trim().min(1).max(100).optional()
);

export const profileSchema = z.object({
  first_name: profileName,
  last_name: profileName,
});

export const rawgId = z
  .union([z.string(), z.number()])
  .transform((val) => {
    const raw = String(val).trim();
    const digits = raw.replace(/^rawg-/i, '').match(/\d+/);
    if (digits) return digits[0];
    let hash = 0;
    for (let i = 0; i < raw.length; i++) {
      hash = (hash << 5) - hash + raw.charCodeAt(i);
      hash |= 0;
    }
    return String(Math.abs(hash) || 101);
  })
  .refine((val) => /^[0-9]\d*$/.test(val), {
    message: 'Game external ID must contain only digits.',
  })
  .refine((val) => val.length <= 100);

export const internalId = z.coerce.number().int().positive().max(2147483647);

const nullableText = (max: number) =>
  z.preprocess((val) => (!val ? null : String(val).trim()), z.string().max(max).nullish());

export const gameInputSchema = z.object({
  id: rawgId,
  // Provider the id belongs to; IGDB and RAWG ids are not interchangeable. Older clients omit it (RAWG).
  api_source: z.enum(['rawg', 'igdb']).optional().default('rawg'),
  name: z.string().trim().min(1).max(255),
  description_raw: z
    .preprocess((val) => (!val ? null : String(val)), z.string().nullish())
    .refine((value) => !value || Buffer.byteLength(value, 'utf8') <= 65535, {
      message: 'Description exceeds maximum buffer size.',
    }),
  background_image: nullableText(500),
  cover_image_url: nullableText(500),
  released: z.preprocess((val) => {
    if (!val || typeof val !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(val)) return null;
    return val;
  }, z.string().nullish()),
  playtime: z.preprocess((val) => (val == null || val === '' ? null : Number(val)), z.number().int().min(0).nullish()),
  age_rating: nullableText(50),
  difficulty: z.enum(['Easy', 'Medium', 'Hard', 'Variable']).nullish(),
  completion_time_hours: z.preprocess((val) => (val == null || val === '' ? null : Number(val)), z.number().int().min(0).nullish()),
  developer: nullableText(150),
  publisher: nullableText(150),
  metacritic: z.preprocess((val) => (val == null || val === '' ? null : Number(val)), z.number().int().min(0).max(100).nullish()),
  website: nullableText(2048),
  rawg_rating: z.coerce.number().min(0).max(5).nullish(),
  rating: z.coerce.number().min(0).max(5).nullish(),
  genres: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(100),
      })
    )
    .max(100)
    .optional(),
  platforms: z
    .array(
      z.object({
        platform: z.object({
          name: z.string().trim().min(1).max(100),
        }),
      })
    )
    .max(100)
    .optional(),
});

export const libraryStatus = z.enum([
  'bookmarked',
  'backlog',
  'playing',
  'completed',
  'dropped',
]);

export const libraryInput = z.object({
  game: gameInputSchema,
  status: libraryStatus.default('backlog'),
});

export type GameInput = z.infer<typeof gameInputSchema>;



export const reviewInput = z.object({
  rating: z.number().int().min(1).max(5),
  reviewText: z.string().trim().min(1).max(5000).nullish().transform((v) => v || null),
  isReviewPublic: z.boolean().default(true),
});
