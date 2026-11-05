import type { Pool, RowDataPacket } from 'mysql2/promise';
import { DatabaseError, duplicateKey } from '../database/errors';
import { firebaseUid, profileSchema, validate } from '../database/validation';
import { z } from 'zod';

export interface UserRecord extends RowDataPacket {
  user_id: number;
  email: string;
  firebase_id: string;
  first_name: string;
  last_name: string;
  role: 'user' | 'admin';
  is_active: number | boolean;
}
export function userService(pool: Pool) {
  async function find(uid: string): Promise<UserRecord | null> {
    const [rows] = await pool.query<UserRecord[]>(
      'SELECT user_id, email, firebase_id, first_name, last_name, role, is_active FROM users WHERE firebase_id = ? AND BINARY firebase_id = BINARY ?', [uid, uid]);
    return rows[0] || null;
  }
  function active(user: UserRecord): UserRecord {
    if (!user.is_active) throw new DatabaseError(403, 'ACCOUNT_INACTIVE', 'Account is inactive.');
    return user;
  }
  async function ensure(uid: string, email?: string | null, profile: unknown = {}) {
    validate(firebaseUid, uid);
    const names = validate(profileSchema, profile);
    let user = await find(uid);
    if (user) return { user: active(user), created: false };
    const resolvedEmail = email || `${uid}@auth.local`;
    validate(z.string().email().max(255), resolvedEmail);
    let created = false;
    try {
      await pool.execute(
        "INSERT INTO users (firebase_id, email, first_name, last_name, role) VALUES (?, ?, ?, ?, 'user')",
        [uid, resolvedEmail, names.first_name || 'Gamer', names.last_name || 'User']);
      created = true;
    } catch (error) {
      if (!duplicateKey(error)) throw error;
      // A competing insert for this UID is safe. Email belonging to another UID is not.
      user = await find(uid);
      if (!user) throw new DatabaseError(409, 'EMAIL_IDENTITY_CONFLICT', 'Email is already linked to another identity.');
    }
    user = await find(uid);
    if (!user) throw new DatabaseError(500, 'USER_PERSISTENCE_FAILED', 'Could not retrieve persisted user.');
    return { user: active(user), created };
  }
  async function sync(uid: string, email: string, input: unknown) {
    const profile = validate(profileSchema, input);
    const result = await ensure(uid, email, profile);

    // Update first_name, last_name, AND email in MySQL
    await pool.execute(
      'UPDATE users SET first_name = COALESCE(?, first_name), last_name = COALESCE(?, last_name), email = COALESCE(?, email), last_login = CURRENT_TIMESTAMP WHERE firebase_id = ? AND BINARY firebase_id = BINARY ? AND is_active = TRUE',
      [profile.first_name || null, profile.last_name || null, email, uid, uid]
    );
    const user = await find(uid);
    if (!user) throw new DatabaseError(500, 'USER_PERSISTENCE_FAILED', 'Could not retrieve persisted user.');
    return { user: active(user), created: result.created };
  }
  async function checkActive(uid: string) {
    const user = await find(validate(firebaseUid, uid));
    if (user) active(user);
  }
  return { find, ensure, sync, checkActive };
}
