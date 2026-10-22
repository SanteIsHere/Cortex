import pool from '../config/dbConn';
import { getGameDetails } from './rawgService';
import { cacheGame } from './gameCache';
export type { GameInput as RawgGameInput } from '../database/validation';
export async function cacheGameByDemand(input: unknown): Promise<number> {
  return cacheGame(pool, input, getGameDetails);
}
