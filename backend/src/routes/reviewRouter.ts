
import { Router, RequestHandler, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth';
import type { userService } from '../services/userService';
import type { reviewService } from '../services/reviewService';
import { databaseFailure } from '../database/http';

export function createReviewRouter(
  authenticate: RequestHandler,
  users: ReturnType<typeof userService>,
  reviews: ReturnType<typeof reviewService>
) {
  const router = Router();

  // Submit or update a review for a game in the user's library.
  router.put(
    '/:gameId',
    authenticate,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { user } = await users.ensure(
          req.user!.uid,
          req.user!.email
        );

        const result = await reviews.save(
          user.user_id,
          req.params.gameId,
          req.body
        );

        res.json(result);
      } catch (error) {
        databaseFailure(res, error);
      }
    }
  );


  // Retrieve public reviews for a game.
  router.get('/:gameId', async (req, res) => {
    try {
      const result = await reviews.list(req.params.gameId);
      res.json(result);
    } catch (error) {
      databaseFailure(res, error);
    }
  });


  // Delete the authenticated user's review without removing the game.
  router.delete(
    '/:gameId',
    authenticate,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { user } = await users.ensure(
          req.user!.uid,
          req.user!.email
        );

        const result = await reviews.remove(
          user.user_id,
          req.params.gameId
        );

        res.json(result);
      } catch (error) {
        databaseFailure(res, error);
      }
    }
  );


  return router;
}
