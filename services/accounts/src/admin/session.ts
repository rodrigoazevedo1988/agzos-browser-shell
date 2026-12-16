// Sessões do CMS: token aleatório no cookie, só o sha256 no banco. Vale 2 h sem uso
// (renovada a cada chamada) e no máximo 12 h desde o login.
import type { Database } from "bun:sqlite";
import { randomBytes } from "node:crypto";
import { newSessionToken, tokenHash } from "../security.ts";

export const IDLE_MS = 2 * 60 * 60 * 1000;
export const MAX_MS = 12 * 60 * 60 * 1000;

export type AdminSession = {
  id: number;
  userId: number;
  email: string;
  name: string;
  csrf: string;
};

export function createSessions(db: Database, now: () => number) {
  const insert = db.query(
    "INSERT INTO admin_sessions (user_id, token_hash, csrf, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
  );
  const find = db.query(
    `SELECT s.id, s.user_id AS userId, s.csrf, s.created_at AS createdAt, s.expires_at AS expiresAt,
            u.email, u.name, u.is_admin AS isAdmin
     FROM admin_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
  );
  const touch = db.query("UPDATE admin_sessions SET expires_at = ? WHERE id = ?");
  const remove = db.query("DELETE FROM admin_sessions WHERE id = ?");
  const removeByHash = db.query("DELETE FROM admin_sessions WHERE token_hash = ?");
  const sweep = db.query("DELETE FROM admin_sessions WHERE expires_at <= ?");
  let lastSweep = 0;

  return {
    create(userId: number, idleMs = IDLE_MS): { token: string; csrf: string } {
      const token = newSessionToken();
      const csrf = randomBytes(24).toString("base64url");
      const at = now();
      insert.run(userId, tokenHash(token), csrf, at, at + idleMs);
      return { token, csrf };
    },
    /** Sessão válida (e renovada) ou null. Perder o is_admin derruba a sessão na hora. */
    read(token: string | null, idleMs = IDLE_MS, maxMs = MAX_MS): AdminSession | null {
      if (now() - lastSweep > 10 * 60 * 1000) {
        lastSweep = now();
        sweep.run(now());
      }
      if (!token) return null;
      const row = find.get(tokenHash(token)) as {
        id: number;
        userId: number;
        csrf: string;
        createdAt: number;
        expiresAt: number;
        email: string;
        name: string;
        isAdmin: number;
      } | null;
      if (!row) return null;
      const at = now();
      if (row.expiresAt <= at || row.createdAt + maxMs <= at || row.isAdmin !== 1) {
        remove.run(row.id);
        return null;
      }
      touch.run(Math.min(at + idleMs, row.createdAt + maxMs), row.id);
      return { id: row.id, userId: row.userId, email: row.email, name: row.name, csrf: row.csrf };
    },
    end(token: string | null): void {
      if (token) removeByHash.run(tokenHash(token));
    },
  };
}
