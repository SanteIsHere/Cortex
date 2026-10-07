import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { getGameRecommendation } from '../services/geminiService';
import { searchGames } from '../services/rawgService';

export const recommendationsRouter = Router();

const chatRequestSchema = z.object({
  message: z.string().optional(),
  prompt: z.string().optional(),
  filter: z.string().nullable().optional(),
}).refine((data) => (data.message && data.message.trim().length > 0) || (data.prompt && data.prompt.trim().length > 0), {
  message: 'A non-empty message or prompt is required',
});

recommendationsRouter.post('/chat', async (req: Request, res: Response) => {
  const parseResult = chatRequestSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({ error: parseResult.error.flatten() });
    return;
  }

  const userQuery = (parseResult.data.message || parseResult.data.prompt)!.trim();
  const filter = parseResult.data.filter || undefined;

  try {
    // 1. Get recommendation title and match rationale from Gemini
    const geminiResult = await getGameRecommendation({ message: userQuery, filter });

    let gameData: any = null;

    // 2. Fetch live metadata and ratings from RAWG if a title was suggested
    if (geminiResult.gameTitle) {
      try {
        const rawgResults = await searchGames(geminiResult.gameTitle);
        if (rawgResults && rawgResults.length > 0) {
          gameData = rawgResults[0]; // Best RAWG match
        }
      } catch (rawgErr) {
        console.warn('RAWG lookup failed; falling back to Gemini default metadata:', rawgErr);
      }
    }

    // 3. Assemble response using RAWG's actual rating and image when available
    res.json({
      reply: geminiResult.reply,
      recommendation: geminiResult.gameTitle
        ? {
            gameId: gameData?.external_api_id ? parseInt(gameData.external_api_id, 10) : Math.floor(Math.random() * 10000),
            title: gameData?.title || geminiResult.gameTitle,
            rating: gameData?.rating ?? 4.5, // Live RAWG rating out of 5
            coverUrl: gameData?.cover_image_url || undefined,
            sessionLength: geminiResult.sessionLength || filter || '30 mins',
            platforms: gameData?.platforms
              ? gameData.platforms.split(', ')
              : (geminiResult.platforms || ['PC', 'Console']),
            matchRationale: geminiResult.matchRationale || 'Recommended based on your preferences.',
          }
        : undefined,
    });
  } catch (error) {
    console.error('Recommendations route error:', error);
    res.status(500).json({
      reply: "I'm having trouble connecting to the recommendation service right now. Please try again shortly.",
    });
  }
});
