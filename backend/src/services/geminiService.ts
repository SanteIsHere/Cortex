import 'dotenv/config';

// import the Google generative AI node package
import { GoogleGenAI } from "@google/genai";

// Retrieve Gemini API key from the user's environment
const apiKey = process.env.GEMINI_API_KEY;

// Handle unset env key gracefully
if (!apiKey) {
  console.warn(
    "WARNING: 'GEMINI_API_KEY' variable is not defined in backend/.env");
}

// Initialize the AI agent - using the api key
const agent = new GoogleGenAI({ apiKey });

/*
=====================
|     INTERFACES    |
=====================
*/

// Type signature for user prompts
export interface RecommendationPromptInput {
  message: string;
  filter?: string;
  userPlatforms?: string[];
  favoriteGenres?: string[];
}

// Type signature for AI recommendations
export interface GeminiRecommendationResult {
  reply: string;
  gameTitle?: string;
  matchRationale?: string;
  sessionLength?: string;
  platforms?: string[];
}

export async function getGameRecommendation(
  input: RecommendationPromptInput
): Promise<GeminiRecommendationResult> {
  const systemInstruction = `
You are an expert video game recommendation assistant for a gaming app.
Your task is to provide personalized, time-budget-aware video game recommendations.

Rules:
1. Always analyze the user's available playtime, platform constraints, and mood.
2. Return a friendly conversational reply.
3. Suggest a single distinct game title that best fits the request.
4. Provide a concise match rationale explaining why this title fits their playtime or mood.
5. Return the result strictly as a valid JSON object matching this schema:
{
  "reply": "string",
  "gameTitle": "string",
  "matchRationale": "string",
  "sessionLength": "string (e.g. '20 - 40 mins')",
  "platforms": ["string"]
}
Do not wrap your response in markdown code blocks like \`\`\`json. Output raw JSON only.
`;

  const userContext = [
    `User message: "${input.message}"`,
    input.filter ? `Active constraint/filter: ${input.filter}` : null,
    input.userPlatforms?.length ? `Owned platforms: ${input.userPlatforms.join(', ')}` : null,
    input.favoriteGenres?.length ? `Preferred genres: ${input.favoriteGenres.join(', ')}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const response = await agent.models.generateContent({
      model: 'gemini-3.5-flash-lite',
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
