// Marca (ou desmarca, com --off) uma conta como administradora do CMS.
// Uso: ACCOUNTS_DB=/caminho/accounts.db bun scripts/make-admin.ts <email> [--off]
// É o único caminho que muda users.is_admin: nenhuma rota faz isso.
import type { Database } from "bun:sqlite";
import fs from "node:fs";
import { openDatabase } from "../src/db.ts";
import { normalizeEmail } from "../src/security.ts";

/** true quando a conta existe e foi atualizada. */
export function setAdmin(db: Database, rawEmail: string, on: boolean): boolean {
  const email = normalizeEmail(rawEmail);
  if (!email) return false;
  const result = db.query("UPDATE users SET is_admin = ? WHERE email = ?").run(on ? 1 : 0, email);
  if (result.changes === 0) return false;
  if (!on) {
    // Desligar o acesso também derruba as sessões abertas do CMS.
    db.query(
      "DELETE FROM admin_sessions WHERE user_id = (SELECT id FROM users WHERE email = ?)",
    ).run(email);
  }
  return true;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const off = args.includes("--off");
  const email = args.find((arg) => !arg.startsWith("--"));
  if (!email) {
    console.error("Uso: bun scripts/make-admin.ts <email> [--off]");
    process.exit(2);
  }
  const file = process.env["ACCOUNTS_DB"] ?? "./data/accounts.db";
  if (file !== ":memory:" && !fs.existsSync(file)) {
    console.error(`Banco não encontrado: ${file}`);
    process.exit(1);
  }
  const db = openDatabase(file);
  if (!setAdmin(db, email, !off)) {
    console.error("Conta não encontrada ou e-mail inválido.");
    process.exit(1);
  }
  console.log(`${email}: ${off ? "não é mais administradora" : "agora é administradora"} do CMS.`);
  db.close();
}
