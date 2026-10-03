import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { getGameRecommendation } from '../services/geminiService';

export const recommendationsRouter = Router();

const chatRequestSchema = z.object({
  message: z.string().min(1, 'Message cannot be empty'),
  filter: z.string().optional(),
});

recommendationsRouter.post('/chat', async (req: Request, res: Response) => {
  const parseResult = chatRequestSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({ error: parseResult.error.flatten() });
    return;
  }

  const { message, filter } = parseResult.data;

  try {
    const geminiResult = await getGameRecommendation({ message, filter });

    // Fulfills the exact payload shape expected by frontend handleSendMessage
    res.json({
      reply: geminiResult.reply,
      recommendation: geminiResult.gameTitle
        ? {
            gameId: Math.floor(Math.random() * 10000), // Placeholder until Joseph's DB query integration
            title: geminiResult.gameTitle,
            rating: 4.5,
            sessionLength: geminiResult.sessionLength || filter || '30 mins',
            platforms: geminiResult.platforms || ['PC', 'Console'],
            matchRationale: geminiResult.matchRationale || 'Recommended based on your current preferences.',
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
