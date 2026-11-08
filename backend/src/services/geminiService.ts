// backend/src/services/geminiService.ts
import 'dotenv/config';
import { GoogleGenAI } from "@google/genai";
import { ChatProviderError } from './chatProviderError';
import { VECTOR_MODEL, VectorGenerationRequest } from './vectorPrompt';

const apiKey = process.env.GEMINI_API_KEY;

if (!apiKey) {
  console.warn("WARNING: 'GEMINI_API_KEY' variable is not defined in backend/.env");
}

const agent = new GoogleGenAI({ apiKey });

export interface RecommendationPromptInput {
  message: string;
  filter?: string;
  userPlatforms?: string[];
  favoriteGenres?: string[];
  preferredDifficulty?: 'Easy' | 'Normal' | 'Hard' | 'Any';
  difficultyContext?: string;
}

export interface RecommendedGameCandidate {
  rankPosition: number;
  gameTitle: string;
  gameGenre?: string | null;
  matchRationale?: string;
  sessionLength?: string;
  platforms?: string[];
}

export interface GeminiRecommendationResult {
  reply: string;
  recommendations?: RecommendedGameCandidate[];
}

export async function getGameRecommendation(
  input: RecommendationPromptInput
): Promise<GeminiRecommendationResult> {
  const systemInstruction = `
You are Vector, an expert video game recommendation assistant for the game discovery platform "The Cortex".

STRICT OPERATING SCOPE:
1. You assist users SOLELY with video game discovery, recommendations, playtime estimation, and platform matching.
2. If a user asks about anything unrelated to video games (such as math, coding, general trivia, politics, personal advice, cooking, news, or off-topic conversational chitchat), or sends inappropriate, abusive, sexually explicit, or hateful prompts, you MUST politely refuse.
3. When refusing an inappropriate or off-topic prompt, do NOT suggest any game. Return a friendly refusal reminding them that you only assist with video game discovery. Set "recommendations": [].
4. When answering legitimate video game queries:
   - Provide up to 3 distinct, ranked game recommendations (minimum 1, maximum 3) ordered from best fit to lowest fit.
   - For each recommended title, provide:
     * rankPosition (1 for the best overall match, followed by 2 and 3)
     * gameTitle (exact official title)
     * gameGenre (standard genre e.g. RPG, Action, Adventure, Strategy, Puzzle, Shooter, Roguelike)
     * matchRationale (a concise explanation of why this specific title fits their preferences, difficulty, and platform)
     * sessionLength (estimated playtime/session length e.g. '20 - 40 mins')
     * platforms (array of supported platforms)
   - Rank the titles by evaluating user preferences:
     * Difficulty matching (prioritize matching Easy, Normal, or Hard according to user preferences and reference data)
     * Genre alignment (give priority to genres matching the user's prompt or preferred genres)
     * Platform availability (prioritize platforms owned by the user)

RESPONSE FORMAT:
You MUST respond strictly with valid raw JSON matching this schema:
{
  "reply": "string (conversational response or polite off-topic refusal)",
  "recommendations": [
    {
      "rankPosition": 1,
      "gameTitle": "string",
      "gameGenre": "string or null",
      "matchRationale": "string",
      "sessionLength": "string",
      "platforms": ["string"]
    }
  ]
}
Do not wrap your output in markdown code fences like \`\`\`json. Output raw JSON only.
`;

  const userContext = [
    `User message: "${input.message}"`,
    input.filter ? `Active constraint/filter: ${input.filter}` : null,
    input.userPlatforms?.length ? `Owned platforms: ${input.userPlatforms.join(', ')}` : null,
    input.favoriteGenres?.length ? `Preferred genres: ${input.favoriteGenres.join(', ')}` : null,
    input.preferredDifficulty && input.preferredDifficulty !== 'Any'
      ? `Preferred game difficulty: ${input.preferredDifficulty}`
      : null,
    input.difficultyContext
      ? `Game difficulty reference data:\n${input.difficultyContext}`
      : null,
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const response = await agent.models.generateContent({
      model: VECTOR_MODEL,
      contents: userContext,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
      },
    });

    const text = response.text?.trim() || '{}';
    return JSON.parse(text) as GeminiRecommendationResult;
  } catch (error) {
    console.error('Error invoking Gemini API:', error);
    throw new Error('Failed to generate recommendation from Gemini API');
  }
}

/** Persistent chat transport shares the existing agent/key/model, with no raw-error logging. */
export async function generateVectorContent(request: VectorGenerationRequest): Promise<{ text?: string }> {
  try {
    const response = await agent.models.generateContent({ ...request, model: VECTOR_MODEL });
    return { text: response.text };
  } catch (error) {
    if (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name)) throw new ChatProviderError('PROVIDER_TIMEOUT');
    throw new ChatProviderError('PROVIDER_FAILED');
  }
}
