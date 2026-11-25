/** Vector-only Firebase gate. No live client/bootstrap imports, default budget or raw-error logging. */
import type {RequestHandler} from 'express';
import type {DecodedIdToken} from 'firebase-admin/auth';
import type {AuthenticatedRequest} from './auth';
import {currentVectorDeadline, currentVectorOptionalSignal, intersectVectorDeadlines} from '../services/vectorExecution';
import {createVectorStageDeadline,VectorDeadlineInterrupted, type VectorDeadline} from '../services/vectorDeadline';
export interface VectorAuthTimer {set(callback: () => void, milliseconds: number): unknown; clear(handle: unknown): void}
const timer: VectorAuthTimer = {set: (callback, ms) => setTimeout(callback, ms), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>)};
const invalidCodes = new Set(['auth/argument-error', 'auth/invalid-argument', 'auth/invalid-id-token', 'auth/id-token-expired', 'auth/id-token-revoked', 'auth/user-disabled']);
type Failure = 'invalid' | 'unavailable' | 'timeout' | 'cancelled';
class VerificationFailure extends Error {constructor(readonly kind: Failure){super('Vector authentication could not be confirmed.');}}
function classify(error: unknown): Failure {
  try {if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' && invalidCodes.has(error.code)) return 'invalid';} catch { /* Unknown errors stay sanitized. */ }
  return 'unavailable';
}
function active(deadline: VectorDeadline | undefined, signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new VerificationFailure('cancelled');
  try {deadline?.checkActive();} catch (error) {
    throw new VerificationFailure(error instanceof VectorDeadlineInterrupted ? error.reason : 'unavailable');
  }
}
/** Verification may keep running in Firebase; every late settlement remains observed and fenced. */
function boundedVerification(verify: () => Promise<DecodedIdToken>, deadline: VectorDeadline | undefined, signal: AbortSignal, clock: VectorAuthTimer): Promise<DecodedIdToken> {
  return new Promise((resolve, reject) => {
    let settled=false, handle: unknown;
    const cleanup=()=>{if(handle!==undefined)clock.clear(handle);signal.removeEventListener('abort',cancel);deadline?.signal?.removeEventListener('abort',cancel);};
    const fail=(error: VerificationFailure)=>{if(settled)return;settled=true;cleanup();reject(error);};
    const cancel=()=>{try{deadline?.checkActive();}catch(error){fail(new VerificationFailure(error instanceof VectorDeadlineInterrupted?error.reason:'unavailable'));return;}fail(new VerificationFailure('cancelled'));};
    const arm=()=>{
      try {active(deadline,signal);}catch(error){fail(error as VerificationFailure);return;}
      if(deadline)handle=clock.set(arm,Math.max(1,Math.min(2147483647,Math.ceil(deadline.remainingMs()))));
    };
    try {active(deadline,signal);}catch(error){fail(error as VerificationFailure);return;}
    signal.addEventListener('abort',cancel,{once:true});deadline?.signal?.addEventListener('abort',cancel,{once:true});arm();
    Promise.resolve().then(()=>{if(settled)throw new VerificationFailure('cancelled');active(deadline,signal);return verify();}).then(decoded=>{
      if(settled)return;
      try {active(deadline,signal);if(!decoded || typeof decoded.uid!=='string' || !decoded.uid)throw new VerificationFailure('unavailable');}
      catch(error){fail(error instanceof VerificationFailure?error:new VerificationFailure('unavailable'));return;}
      settled=true;cleanup();resolve(decoded);
    },error=>{
      if(settled)return;
      try {active(deadline,signal);}catch(interrupted){fail(interrupted as VerificationFailure);return;}
      fail(error instanceof VerificationFailure?error:new VerificationFailure(classify(error)));
    });
  });
}
export function createVectorAuthGate(verify: (token: string) => Promise<DecodedIdToken>, options: {optional?: boolean; timer?: VectorAuthTimer; timeoutMs?: number; now?:()=>number} = {}): RequestHandler {
  return async (request, res, next) => {
    const req=request as AuthenticatedRequest, deadline=intersectVectorDeadlines(currentVectorDeadline(),createVectorStageDeadline(options.timeoutMs??5000,options.now)), optional=currentVectorOptionalSignal();
    const disconnected=new AbortController();
    const closed=()=>disconnected.abort();
    req.once('aborted',closed);res.once('close',closed);
    const cleanup=()=>{req.removeListener('aborted',closed);res.removeListener('close',closed);};
    const signal=AbortSignal.any([disconnected.signal,...(optional?[optional]:[])]);
    const respond=(kind: Failure)=>{
      if(req.aborted || disconnected.signal.aborted || res.destroyed || res.writableEnded || res.headersSent)return;
      const messages={invalid:{code:'UNAUTHORIZED',error:'Unauthorized: Missing, invalid or expired token.'},unavailable:{code:'VECTOR_AUTH_UNAVAILABLE',error:'Authentication is temporarily unavailable.'},timeout:{code:'VECTOR_AUTH_TIMEOUT',error:'Authentication deadline exceeded.'},cancelled:{code:'VECTOR_AUTH_CANCELLED',error:'Authentication was cancelled.'}};
      res.status(kind==='invalid'?401:503).json(messages[kind]);
    };
    delete req.user; // Only this verifier may authorize this Vector request.
    let decoded: DecodedIdToken | undefined;
    try {
      if(req.aborted || res.destroyed || res.writableEnded || res.headersSent)throw new VerificationFailure('cancelled');
      active(deadline,signal);
      const header=req.headers.authorization;
      if(header===undefined && options.optional){ /* A true guest has supplied no credentials. */ }
      else {
        const match=typeof header==='string'?/^Bearer ([^\s]+)$/i.exec(header):null;
        const token=match && match[0]===header?match[1]:undefined;
        if(!token)throw new VerificationFailure('invalid');
        decoded=await boundedVerification(()=>verify(token),deadline,signal,options.timer??timer);
      }
      active(deadline,signal);
      if(req.aborted || res.destroyed || res.writableEnded || res.headersSent)throw new VerificationFailure('cancelled');
    }catch(error){cleanup();respond(error instanceof VerificationFailure?error.kind:'unavailable');return;}
    cleanup();
    // No await after this final fence: dispatch once, then never react to cancellation of authorized work.
    if(decoded)req.user=decoded;
    next();
  };
}
