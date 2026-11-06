// backend/src/services/geminiService.ts
import 'dotenv/config';
import { GoogleGenAI } from "@google/genai";
import { ChatProviderError } from './chatProviderError';
import { VECTOR_MODEL, VECTOR_SYSTEM_INSTRUCTION, VectorGenerationRequest } from './vectorPrompt';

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


export interface GeminiRecommendationResult {
  reply: string;
  gameTitle?: string;
  gameGenre?: string | null;
  matchRationale?: string;
  sessionLength?: string;
  platforms?: string[];
}


export async function getGameRecommendation(
  input: RecommendationPromptInput
): Promise<GeminiRecommendationResult> {
  const systemInstruction = VECTOR_SYSTEM_INSTRUCTION;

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
    const parsed = JSON.parse(text) as GeminiRecommendationResult;
    return parsed;
  } catch (error) {
    console.error('Error invoking Gemini API:', error);
    throw new Error('Failed to generate recommendation from Gemini API');
  }
}

export async function identifyGameGenre(
  message: string
): Promise<string | null> {
  try {
    const response = await agent.models.generateContent({
      model: VECTOR_MODEL,
      contents: `Identify the primary video game genre requested or clearly implied by this user message:

"${message}"

Return only one of these exact values:
RPG, Action, Adventure, Strategy, Puzzle, Racing,
Shooter, Simulation, Sports, Platformer, Fighting,
Arcade, Casual, Indie, Family, Educational,
or None.

If the message is unrelated to video games, does not request
a game recommendation, or does not clearly imply a genre,
return None.

Do not recommend a game. Do not include explanations.`,
      config: {
        temperature: 0,
      },
    });

    const genre = response.text?.trim() || 'None';

    const allowedGenres = [
      'RPG', 'Action', 'Adventure', 'Strategy',
      'Puzzle', 'Racing', 'Shooter', 'Simulation',
      'Sports', 'Platformer', 'Fighting', 'Arcade',
      'Casual', 'Indie', 'Family', 'Educational',
    ];

    return allowedGenres.includes(genre) ? genre : null;
  } catch (error) {
    console.warn('Genre identification failed:', error);
    return null;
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
