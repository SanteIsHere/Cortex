/** Vector-only disconnect capability. No deadline, watchdog, authentication change or header parsing. */
import type {RequestHandler} from 'express';
import {withVectorExecution} from '../services/vectorExecution';
export const vectorRequestScope:RequestHandler=(req,res,next)=>{
 const optional=new AbortController();
 const cleanup=()=>{req.removeListener('aborted',aborted);res.removeListener('close',closed);res.removeListener('finish',cleanup);};
 const aborted=()=>{optional.abort();cleanup();};
 const closed=()=>{if(!res.writableEnded)optional.abort();cleanup();};
 req.once('aborted',aborted);res.once('close',closed);res.once('finish',cleanup);
 if(req.aborted)optional.abort();
 withVectorExecution({optionalSignal:optional.signal},next);
};
