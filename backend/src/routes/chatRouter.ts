import { Router, RequestHandler, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth';
import type { chatService } from '../services/chatService';
import { databaseFailure } from '../database/http';
import { DatabaseError } from '../database/errors';
import { validate } from '../database/validation';
import { retryRequestInput } from '../database/chatValidation';
import type { ChatIdentity } from '../types/chat';
export function createChatRouter(authenticate: RequestHandler, service: ReturnType<typeof chatService>, scope?: RequestHandler) {
  const router = Router();
  if (scope) router.use(scope);
  router.use(authenticate);
  const handle = (operation: (req: AuthenticatedRequest, res: Response, identity: ChatIdentity) => Promise<void>): RequestHandler =>
    async (req: AuthenticatedRequest, res) => {
      try {
        if (!req.user?.uid) throw new DatabaseError(401, 'UNAUTHORIZED', 'Authentication required.');
        await operation(req, res, { uid: req.user.uid, email: req.user.email });
      } catch (error) { databaseFailure(res, error); }
    };
  router.post('/conversations', handle(async (req, res, identity) => {
    const result = await service.create(identity, req.body);
    res.status(result.created ? 201 : 200).json({ conversation: result.conversation });
  }));
  router.get('/conversations', handle(async (req, res, identity) => { res.json(await service.list(identity, req.query)); }));
  router.get('/conversations/:id', handle(async (req, res, identity) => { res.json({ conversation: await service.get(identity, req.params.id) }); }));
  router.post('/conversations/:id/messages', handle(async (req, res, identity) => {
    const turn = await service.send(identity, req.params.id, req.body);
    res.status(turn.status === 'pending' ? 202 : 200).json(turn);
  }));
  router.post('/conversations/:id/requests/:requestId/retry', handle(async (req, res, identity) => {
    validate(retryRequestInput, req.body);
    const turn = await service.retryRequest(identity, req.params.id, req.params.requestId);
    res.status(turn.status === 'pending' ? 202 : 200).json(turn);
  }));
  router.get('/conversations/:id/requests/:requestId', handle(async (req, res, identity) => {
    res.json(await service.retrieveTurn(identity, req.params.id, req.params.requestId));
  }));
  router.get('/conversations/:id/messages', handle(async (req, res, identity) => { res.json(await service.messages(identity, req.params.id, req.query)); }));
  // Clear history: deletes all of the signed-in user's saved chats.
  router.delete('/conversations', handle(async (_req, res, identity) => {
    res.json({ deleted: await service.removeAll(identity) });
  }));
  router.delete('/conversations/:id', handle(async (req, res, identity) => {
    await service.remove(identity, req.params.id);
    res.status(204).end();
  }));
  return router;
}
