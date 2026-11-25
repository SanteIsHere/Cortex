import {vectorResult} from '../database/vectorValidation';
import {enrichVectorCards} from './vectorEnrichment';
import {selectVectorCandidates,recommendationCountNotice} from './recommendationCount';
import {DatabaseError} from '../database/errors';
/** Pure Vector stateless orchestration with injected SQL/providers; no production bootstrap. */
import type {Request,Response,RequestHandler} from 'express';
import {z} from 'zod';
import type {getGameRecommendation,RecommendedGameCandidate} from './geminiService';
import type {SavedChatReadOperations} from './savedChatReads';
import {checkVectorProcessingActive, currentVectorOptionalSignal} from './vectorExecution';
import {detectGenreFromMessage} from './genreService';
import {excludeLibraryGames} from './libraryExclusion';
import {hydrateRecommendations,type HydrationDependencies} from './recommendationHydration';
export interface StatelessVectorDependencies {
 identify(req:Request):Promise<number|null>;
 preferences:SavedChatReadOperations['preferences'];
 library:SavedChatReadOperations['library'];
 difficultyContext(genre:string|null|undefined,difficulty:'Easy'|'Normal'|'Hard'|'Any'):Promise<string>;
 generate:typeof getGameRecommendation;
 hydration:HydrationDependencies;
 reportFailure?:()=>void;
}
const chatRequestSchema = z.object({
  message: z.string().optional(),
  prompt: z.string().optional(),
  filter: z.string().nullable().optional(),
  ignoreUserPreferences: z.boolean().optional().default(false),
}).refine((data) => (data.message && data.message.trim().length > 0) || (data.prompt && data.prompt.trim().length > 0), {
  message: 'A non-empty message or prompt is required',
});

export function createStatelessVectorHandler(deps:StatelessVectorDependencies):RequestHandler {
return async (req: Request, res: Response) => {
  const parseResult = chatRequestSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({ error: parseResult.error.flatten() });
    return;
  }

  const userQuery = (parseResult.data.message || parseResult.data.prompt)!.trim();
  const filter = parseResult.data.filter || undefined;
  const ignoreUserPreferences = parseResult.data.ignoreUserPreferences;

  try {
    const userId = !ignoreUserPreferences ? await deps.identify(req) : null;
    const prefs = userId ? await deps.preferences(userId) : null;
    // US002: the user's library (userId is already null for guests and Incognito). Optional: failures fall back to none.
    const library = userId ? await deps.library(userId).catch(error => {
      if (currentVectorOptionalSignal()?.aborted) throw error;
      return undefined;
    }) : [];

    const preferredDifficulty = prefs?.preferredDifficulty ?? 'Any';
    const userPlatforms = prefs?.userPlatforms?.length ? prefs.userPlatforms : undefined;
    const favoriteGenres = prefs?.favoriteGenres?.length ? prefs.favoriteGenres : undefined;

    const effectiveFilter =
      filter || (prefs?.availableTimeMinutes ? `< ${prefs.availableTimeMinutes} Mins` : undefined);

    const detectedGenre = detectGenreFromMessage(userQuery) || favoriteGenres?.[0] || null;
    const difficultyContext = await deps.difficultyContext(detectedGenre, preferredDifficulty);

    checkVectorProcessingActive();
    const generated = await deps.generate({
      message: userQuery,
      filter: effectiveFilter,
      userPlatforms,
      favoriteGenres,
      preferredDifficulty,
      difficultyContext,
      library,
    });

    const geminiResult = vectorResult.parse(structuredClone(generated));
    // US002: never return games already completed, dropped or playing, even if Gemini suggests them.
    const rawRecommendations: RecommendedGameCandidate[] = selectVectorCandidates(excludeLibraryGames(geminiResult.recommendations || [], library),userQuery).map((card,index)=>({...card,rankPosition:index+1,gameGenre:card.gameGenre??undefined,matchRationale:card.matchRationale??undefined,sessionLength:card.sessionLength??undefined}));
    const cards = await enrichVectorCards(
      rawRecommendations,
      { userId, preferredDifficulty, effectiveFilter },
      deps.hydration
    );

    const hydratedRecommendations = cards.map((card, i) => ({
      recommendationId: card.recommendationId,
      rankPosition: card.rankPosition,
      gameId: card.internalGameId,
      external_api_id: card.rawgExternalId,
      ...(card.apiSource ? {api_source:card.apiSource} : {}),
      title: card.title,
      description: card.description,
      genre: card.genre,
      rating: card.rating,
      rawg_rating: card.rating,
      coverUrl: card.coverUrl,
      playtime: card.playtime,
      sessionLength: card.sessionLength,
      platforms: card.platforms,
      matchRationale: card.matchRationale,
      difficulty: card.difficulty,
    }));

    hydratedRecommendations.sort((a, b) => a.rankPosition - b.rankPosition);

    res.json({
      reply: recommendationCountNotice(geminiResult.reply,userQuery,hydratedRecommendations.length),
      recommendations: hydratedRecommendations,
    });
  } catch (error) {
    if(error instanceof DatabaseError && [401,403].includes(error.status)){res.status(error.status).json({error:error.message,code:error.code});return;}
    deps.reportFailure?.();
    res.status(500).json({
      reply: "Vector's encountering some issues, please try again later.",
      error: 'VECTOR_UNREACHABLE',
    });
  }
};
}
