import Database from 'better-sqlite3';
import type { AdapterPayload } from 'oidc-provider';

interface StoredRow { payload: string; expires: number | null; consumed: number | null }

export function openStore(path: string) {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  db.exec(`CREATE TABLE IF NOT EXISTS oauth_models (
    model TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL,
    expires INTEGER, consumed INTEGER, grant_id TEXT, uid TEXT, user_code TEXT,
    PRIMARY KEY(model, id)
  );
  CREATE INDEX IF NOT EXISTS oauth_grant ON oauth_models(grant_id);
  CREATE INDEX IF NOT EXISTS oauth_uid ON oauth_models(model, uid);
  CREATE INDEX IF NOT EXISTS oauth_user_code ON oauth_models(model, user_code);`);
  const now = () => Math.floor(Date.now() / 1000);
  const decode = (row?: StoredRow): AdapterPayload | undefined => {
    if (!row || (row.expires !== null && row.expires <= now())) return undefined;
    const payload = JSON.parse(row.payload) as AdapterPayload;
    if (row.consumed !== null) payload.consumed = row.consumed;
    return payload;
  };
  class SqliteAdapter {
    constructor(private readonly model: string) {}
    async upsert(id: string, payload: AdapterPayload, expiresIn: number) {
      const expires = expiresIn ? now() + expiresIn : null;
      const values = [this.model, id, JSON.stringify(payload), expires, payload.consumed ?? null, payload.grantId ?? null, payload.uid ?? null, payload.userCode ?? null];
      if (this.model === 'ReplayDetection') {
        db.transaction(() => {
          db.prepare('DELETE FROM oauth_models WHERE model = ? AND id = ? AND expires <= ?').run(this.model, id, now());
          db.prepare('INSERT INTO oauth_models(model,id,payload,expires,consumed,grant_id,uid,user_code) VALUES (?,?,?,?,?,?,?,?)').run(...values);
        })();
      } else {
        db.prepare(`INSERT INTO oauth_models(model,id,payload,expires,consumed,grant_id,uid,user_code) VALUES (?,?,?,?,?,?,?,?)
          ON CONFLICT(model,id) DO UPDATE SET payload=excluded.payload, expires=excluded.expires,
          consumed=COALESCE(oauth_models.consumed, excluded.consumed), grant_id=excluded.grant_id, uid=excluded.uid, user_code=excluded.user_code`).run(...values);
      }
    }
    async find(id: string) { return decode(db.prepare('SELECT * FROM oauth_models WHERE model = ? AND id = ?').get(this.model, id) as StoredRow | undefined); }
    async findByUid(uid: string) { return decode(db.prepare('SELECT * FROM oauth_models WHERE model = ? AND uid = ?').get(this.model, uid) as StoredRow | undefined); }
    async findByUserCode(code: string) { return decode(db.prepare('SELECT * FROM oauth_models WHERE model = ? AND user_code = ?').get(this.model, code) as StoredRow | undefined); }
    async destroy(id: string) { db.prepare('DELETE FROM oauth_models WHERE model = ? AND id = ?').run(this.model, id); }
    async consume(id: string) {
      const updated = db.prepare('UPDATE oauth_models SET consumed = ? WHERE model = ? AND id = ? AND consumed IS NULL AND (expires IS NULL OR expires > ?)').run(now(), this.model, id, now());
      if (updated.changes !== 1) throw new Error('OAuth artifact was already consumed or expired');
    }
    async revokeByGrantId(grantId: string) { db.prepare('DELETE FROM oauth_models WHERE grant_id = ? OR (model = ? AND id = ?)').run(grantId, 'Grant', grantId); }
  }
  return {
    db,
    Adapter: SqliteAdapter,
    purgeExpired: () => db.prepare('DELETE FROM oauth_models WHERE expires IS NOT NULL AND expires <= ?').run(now()),
    revokeClient: (clientId: string) => db.transaction(() => {
      const rows = db.prepare("SELECT id FROM oauth_models WHERE model = 'Grant' AND json_extract(payload, '$.clientId') = ?").all(clientId) as { id: string }[];
      for (const row of rows) db.prepare('DELETE FROM oauth_models WHERE grant_id = ? OR (model = ? AND id = ?)').run(row.id, 'Grant', row.id);
      db.prepare("DELETE FROM oauth_models WHERE json_extract(payload, '$.clientId') = ?").run(clientId);
      return rows.length;
    })(),
    close: () => db.close(),
  };
}
