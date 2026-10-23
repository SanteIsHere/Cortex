import { Router, RequestHandler, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth';
import type { userService } from '../services/userService';
import type { libraryService } from '../services/libraryService';
import { libraryInput, internalId, validate } from '../database/validation';
import { databaseFailure } from '../database/http';
export function createLibraryRouter(authenticate: RequestHandler, users: ReturnType<typeof userService>, library: ReturnType<typeof libraryService>) {
  const router = Router();
  router.post('/', authenticate, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const input = validate(libraryInput, req.body);
      const { user } = await users.ensure(req.user!.uid, req.user!.email);
      res.json(await library.save(user.user_id, input));
    } catch (error) { databaseFailure(res, error); }
  });
  router.delete('/:gameId', authenticate, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = validate(internalId, req.params.gameId);
      const { user } = await users.ensure(req.user!.uid, req.user!.email);
      res.json(await library.remove(user.user_id, id));
    } catch (error) { databaseFailure(res, error); }
  });
  router.get('/', authenticate, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { user } = await users.ensure(req.user!.uid, req.user!.email);
      res.json({ library: await library.list(user.user_id) });
    } catch (error) { databaseFailure(res, error); }
  });
  return router;
}
