// backend/src/services/geminiService.ts
import 'dotenv/config';
import { GoogleGenAI } from "@google/genai";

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
}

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
You are Vector, an expert video game recommendation assistant for the game discovery platform "The Cortex".

STRICT OPERATING SCOPE:
1. You assist users SOLELY with video game discovery, recommendations, playtime estimation, and platform matching.
2. If a user asks about anything unrelated to video games (such as math, coding, general trivia, politics, personal advice, cooking, news, or off-topic conversational chitchat), or sends inappropriate, abusive, sexually explicit, or hateful prompts, you MUST politely refuse.
3. When refusing an inappropriate or off-topic prompt, do NOT suggest any game. Return a friendly refusal reminding them that you only assist with video game discovery. In this case, set "gameTitle": null.
4. When answering legitimate video game queries:
   - Analyze playtime, constraints, platform availability, and desired mood.
   - Return a helpful conversational response.
   - Suggest a single distinct, real game title.
   - Provide a concise rationale for why the title fits their time budget and taste.

RESPONSE FORMAT:
You MUST respond strictly with valid raw JSON matching this schema:
{
  "reply": "string (conversational response or polite off-topic refusal)",
  "gameTitle": "string or null",
  "matchRationale": "string or null",
  "sessionLength": "string or null (e.g. '20 - 40 mins')",
  "platforms": ["string"]
}
Do not wrap your output in markdown code fences like \`\`\`json. Output raw JSON only.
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
      model: 'gemini-3.5-flash',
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
