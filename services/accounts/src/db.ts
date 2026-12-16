// Banco das Contas Agzos (bun:sqlite, WAL). Mudança de esquema entra como uma nova
// entrada de MIGRATIONS; nunca edite uma migração já aplicada.
import { Database } from "bun:sqlite";
import fs from "node:fs";
import path from "node:path";

export const MIGRATIONS: { version: number; sql: string }[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        plan TEXT NOT NULL DEFAULT 'free',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        failed_logins INTEGER NOT NULL DEFAULT 0,
        login_locked_until INTEGER NOT NULL DEFAULT 0,
        failed_recoveries INTEGER NOT NULL DEFAULT 0,
        recovery_locked_until INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        device TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE INDEX sessions_user ON sessions(user_id);
      CREATE TABLE recovery_codes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        code_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        used_at INTEGER
      );
      CREATE INDEX recovery_codes_user ON recovery_codes(user_id);
    `,
  },
  {
    // Foto de perfil em tabela própria: a linha de users sai em toda autenticação, e
    // um BLOB ali carregaria a imagem a cada requisição. version só cresce (é o relógio
    // em ms, ou a versão anterior + 1), então uma foto trocada ou apagada nunca reaparece
    // com o número de uma antiga num outro aparelho.
    version: 2,
    sql: `
      CREATE TABLE avatars (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        mime TEXT NOT NULL,
        data BLOB NOT NULL,
        version INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `,
  },
  {
    // Cofre do Agzos Sync: um blob cifrado por conta (o servidor nunca o interpreta).
    // version começa em 1 e sobe 1 a cada escrita aceita; apagar o cofre apaga a linha.
    // sessions.public_id é o id opaco do aparelho (nunca o token nem o sha256 dele):
    // sessões que já existem ganham um id aleatório aqui, sem perder a validade.
    version: 3,
    sql: `
      CREATE TABLE vaults (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        ciphertext TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      ALTER TABLE sessions ADD COLUMN public_id TEXT;
      UPDATE sessions SET public_id = lower(hex(randomblob(16))) WHERE public_id IS NULL;
      CREATE UNIQUE INDEX sessions_public_id ON sessions(public_id);
    `,
  },
  {
    // 5.5.8: Serviços Agzos. users.is_admin só muda pelo script make-admin (nunca por rota).
    version: 4,
    sql: `
      ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    // 5.5.8: catálogo de serviços, flags remotas, avisos e o CMS (sessões e auditoria).
    // Datas em milissegundos; catalog_items.emails é um JSON de e-mails normalizados.
    version: 5,
    sql: `
      CREATE TABLE catalog_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        url TEXT NOT NULL,
        scope TEXT,
        icon BLOB,
        icon_mime TEXT,
        icon_etag TEXT,
        open_mode TEXT NOT NULL DEFAULT 'pwa',
        allow_panel INTEGER NOT NULL DEFAULT 1,
        position INTEGER NOT NULL DEFAULT 0,
        enabled INTEGER NOT NULL DEFAULT 1,
        access TEXT NOT NULL DEFAULT 'free',
        emails TEXT,
        extension_store_id TEXT,
        extension_crx_url TEXT,
        updated_at INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE catalog_flags (
        name TEXT PRIMARY KEY,
        value INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE catalog_notices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        text TEXT NOT NULL,
        link TEXT,
        starts_at INTEGER,
        ends_at INTEGER,
        placement TEXT NOT NULL DEFAULT 'conta',
        access TEXT NOT NULL DEFAULT 'free',
        emails TEXT,
        updated_at INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE admin_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        csrf TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE TABLE admin_audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at INTEGER NOT NULL,
        user_id INTEGER,
        email TEXT NOT NULL,
        action TEXT NOT NULL,
        target TEXT NOT NULL,
        summary TEXT NOT NULL DEFAULT ''
      );
      INSERT INTO catalog_items (slug, name, description, url, position) VALUES
        ('agency', 'Agzos Agency', 'Site da agência e porta de entrada do Agzos Group.', 'https://agzosagency.com.br/', 1),
        ('flix', 'Flix', 'Filmes e séries para assistir online.', 'https://flix.rsolutionsbr.com/', 2),
        ('wiki', 'Agzos Wiki', 'Base de conhecimento do Agzos Group.', 'https://agzosagency.com.br/wiki/auth', 3),
        ('key', 'Agzos Key', 'Cofre de senhas e códigos de verificação.', 'https://key.rsolutionsbr.com/app', 4),
        ('office', 'Agzos Office', 'Documentos, planilhas e apresentações.', 'https://office.rsolutionsbr.com/', 5),
        ('project', 'ProjectFlow', 'Gestão de projetos e tarefas.', 'https://project.rsolutionsbr.com/', 6),
        ('talkie', 'Agzos Talkie', 'Conversas e chamadas.', 'https://agzosagency.com.br/talkie/', 7),
        ('hub', 'Agzos Hub', 'Pacote de ferramentas do Agzos Group.', 'https://agzosagency.com.br/bundle/', 8),
        ('hacklife', 'Hack Life', 'Dicas, truques e ferramentas do dia a dia.', 'https://hacklife.rsolutionsbr.com/', 9),
        ('raspador', 'Agzos Site Raspador', 'Coleta dados de sites.', 'https://raspador.rsolutionsbr.com/', 10),
        ('raspamidias', 'Raspador de Mídias', 'Baixa mídias de páginas e redes.', 'https://raspamidias.rsolutionsbr.com/login?next=/', 11),
        ('sdd', 'SDD Guide', 'Guia de desenvolvimento orientado a especificação.', 'https://sdd.rsolutionsbr.com/pt', 12);
    `,
  },
];

export function openDatabase(file: string): Database {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new Database(file, { create: true, strict: true });
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");
  migrate(db);
  if (file !== ":memory:") {
    try {
      fs.chmodSync(file, 0o600);
    } catch {
      // Sistema de arquivos sem permissões POSIX.
    }
  }
  return db;
}

export function migrate(db: Database): void {
  db.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);",
  );
  const applied = new Set(
    db
      .query("SELECT version FROM schema_migrations")
      .all()
      .map((row) => (row as { version: number }).version),
  );
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    db.transaction(() => {
      db.exec(migration.sql);
      db.query("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)").run(
        migration.version,
        Date.now(),
      );
    })();
  }
}
