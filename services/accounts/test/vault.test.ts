import { describe, expect, it } from "bun:test";
import { Database } from "bun:sqlite";
import { API_PREFIX, createApp } from "../src/app.ts";
import { MIGRATIONS, migrate, openDatabase } from "../src/db.ts";
import { newSessionToken, tokenHash } from "../src/security.ts";

const PASSWORD = "senha-forte-123";

function setup() {
  let clock = 1_700_000_000_000;
  const db = openDatabase(":memory:");
  return { db, ...harness(db, () => clock), advance: (ms: number) => (clock += ms) };
}

function harness(db: Database, now: () => number) {
  const app = createApp({ db, now });
  const call = async (
    method: string,
    route: string,
    body?: unknown,
    { token, ip = "10.0.0.1" }: { token?: string; ip?: string } = {},
  ) => {
    const init: RequestInit = {
      method,
      headers: {
        "X-Agzos-Client": "agzos-browser/test",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    };
    const response = await app.handle(
      new Request(`http://127.0.0.1${API_PREFIX}${route}`, init),
      ip,
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: response.status, body: (await response.json()) as Record<string, any> };
  };
  return { call };
}

type Call = ReturnType<typeof setup>["call"];
const signup = (call: Call, email = "ana@example.com") =>
  call("POST", "/signup", { name: "Ana", email, password: PASSWORD, device: "PC da Ana" });
const login = (call: Call, email = "ana@example.com", device = "Celular") =>
  call("POST", "/login", { email, password: PASSWORD, device });

describe("cofre", () => {
  it("404 sem cofre, cria com baseVersion 0, lê e atualiza", async () => {
    const { call } = setup();
    const token = (await signup(call)).body["token"];
    const none = await call("GET", "/vault", undefined, { token });
    expect(none.status).toBe(404);
    expect(none.body["error"].code).toBe("vault_not_found");
    const first = await call("PUT", "/vault", { baseVersion: 0, ciphertext: "abc" }, { token });
    expect(first.status).toBe(200);
    expect(first.body["version"]).toBe(1);
    expect(first.body["updatedAt"]).toEqual(expect.any(Number));
    const read = await call("GET", "/vault", undefined, { token });
    expect(read.status).toBe(200);
    expect(read.body).toEqual({
      version: 1,
      ciphertext: "abc",
      updatedAt: first.body["updatedAt"],
    });
    const second = await call("PUT", "/vault", { baseVersion: 1, ciphertext: "def" }, { token });
    expect(second.body["version"]).toBe(2);
  });

  it("conflito devolve 409 com os dados atuais", async () => {
    const { call } = setup();
    const token = (await signup(call)).body["token"];
    await call("PUT", "/vault", { baseVersion: 0, ciphertext: "um" }, { token });
    const put2 = await call("PUT", "/vault", { baseVersion: 1, ciphertext: "dois" }, { token });
    const stale = await call("PUT", "/vault", { baseVersion: 1, ciphertext: "tres" }, { token });
    expect(stale.status).toBe(409);
    expect(stale.body["error"].code).toBe("vault_conflict");
    expect(stale.body["version"]).toBe(2);
    expect(stale.body["ciphertext"]).toBe("dois");
    expect(stale.body["updatedAt"]).toBe(put2.body["updatedAt"]);
    const read = await call("GET", "/vault", undefined, { token });
    expect(read.body["ciphertext"]).toBe("dois");
  });

  it("baseVersion 0 num cofre existente é conflito", async () => {
    const { call } = setup();
    const token = (await signup(call)).body["token"];
    await call("PUT", "/vault", { baseVersion: 0, ciphertext: "um" }, { token });
    const again = await call("PUT", "/vault", { baseVersion: 0, ciphertext: "outro" }, { token });
    expect(again.status).toBe(409);
    expect(again.body["ciphertext"]).toBe("um");
    expect(again.body["version"]).toBe(1);
  });

  it("baseVersion acima de 0 sem cofre é 404 vault_not_found, sem criar", async () => {
    const { call } = setup();
    const token = (await signup(call)).body["token"];
    const r = await call("PUT", "/vault", { baseVersion: 5, ciphertext: "x" }, { token });
    expect(r.status).toBe(404);
    expect(r.body["error"].code).toBe("vault_not_found");
    expect((await call("GET", "/vault", undefined, { token })).status).toBe(404);
  });

  it("valida o corpo e o limite de 14000 caracteres", async () => {
    const { call } = setup();
    const token = (await signup(call)).body["token"];
    const ok = await call(
      "PUT",
      "/vault",
      { baseVersion: 0, ciphertext: "a".repeat(14000) },
      { token },
    );
    expect(ok.status).toBe(200);
    const big = await call(
      "PUT",
      "/vault",
      { baseVersion: 1, ciphertext: "a".repeat(14001) },
      { token },
    );
    expect(big.status).toBe(413);
    expect(big.body["error"].code).toBe("too_large");
    for (const body of [
      { baseVersion: 1, ciphertext: "" },
      { baseVersion: 1, ciphertext: 5 },
      { baseVersion: 1 },
      { baseVersion: -1, ciphertext: "x" },
      { baseVersion: 1.5, ciphertext: "x" },
      { baseVersion: "1", ciphertext: "x" },
      { ciphertext: "x" },
    ]) {
      const r = await call("PUT", "/vault", body, { token });
      expect(r.status).toBe(400);
      expect(r.body["error"].code).toBe("bad_request");
    }
    expect((await call("GET", "/vault", undefined, { token })).body["version"]).toBe(1);
  });

  it("exige sessão", async () => {
    const { call } = setup();
    expect((await call("GET", "/vault")).status).toBe(401);
    expect((await call("PUT", "/vault", { baseVersion: 0, ciphertext: "x" })).status).toBe(401);
    expect((await call("DELETE", "/vault", { password: PASSWORD })).status).toBe(401);
    expect((await call("GET", "/devices")).status).toBe(401);
    expect((await call("DELETE", "/devices/abc")).status).toBe(401);
  });

  it("outra conta não lê, escreve nem apaga", async () => {
    const { call } = setup();
    const ana = (await signup(call)).body["token"];
    const bia = (await signup(call, "bia@example.com")).body["token"];
    await call("PUT", "/vault", { baseVersion: 0, ciphertext: "segredo-da-ana" }, { token: ana });
    expect((await call("GET", "/vault", undefined, { token: bia })).status).toBe(404);
    const put = await call(
      "PUT",
      "/vault",
      { baseVersion: 1, ciphertext: "da-bia" },
      { token: bia },
    );
    expect(put.status).toBe(404);
    expect(JSON.stringify(put.body)).not.toContain("segredo-da-ana");
    const bia0 = await call(
      "PUT",
      "/vault",
      { baseVersion: 0, ciphertext: "da-bia" },
      { token: bia },
    );
    expect(bia0.status).toBe(200);
    expect(bia0.body["version"]).toBe(1);
    await call("DELETE", "/vault", { password: PASSWORD }, { token: bia });
    const read = await call("GET", "/vault", undefined, { token: ana });
    expect(read.body["ciphertext"]).toBe("segredo-da-ana");
    expect(read.body["version"]).toBe(1);
  });

  it("DELETE /vault: senha errada 403 invalid_password, certa apaga", async () => {
    const { call } = setup();
    const token = (await signup(call)).body["token"];
    await call("PUT", "/vault", { baseVersion: 0, ciphertext: "x" }, { token });
    const wrong = await call("DELETE", "/vault", { password: "senha-errada-999" }, { token });
    expect(wrong.status).toBe(403);
    expect(wrong.body["error"].code).toBe("invalid_password");
    const none = await call("DELETE", "/vault", {}, { token });
    expect(none.status).toBe(403);
    expect((await call("GET", "/vault", undefined, { token })).status).toBe(200);
    const ok = await call("DELETE", "/vault", { password: PASSWORD }, { token });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ ok: true });
    expect((await call("GET", "/vault", undefined, { token })).status).toBe(404);
    // Recomeçar: baseVersion 0 volta a valer.
    const fresh = await call("PUT", "/vault", { baseVersion: 0, ciphertext: "y" }, { token });
    expect(fresh.status).toBe(200);
  });

  it("excluir a conta remove o cofre", async () => {
    const { call, db } = setup();
    const token = (await signup(call)).body["token"];
    await call("PUT", "/vault", { baseVersion: 0, ciphertext: "x" }, { token });
    expect((db.query("SELECT COUNT(*) AS n FROM vaults").get() as { n: number }).n).toBe(1);
    const del = await call("DELETE", "/account", { password: PASSWORD }, { token });
    expect(del.status).toBe(200);
    expect((db.query("SELECT COUNT(*) AS n FROM vaults").get() as { n: number }).n).toBe(0);
  });

  it("recuperar a senha deixa o cofre intacto", async () => {
    const { call } = setup();
    const created = await signup(call);
    const token = created.body["token"];
    await call("PUT", "/vault", { baseVersion: 0, ciphertext: "intacto" }, { token });
    const recovered = await call("POST", "/password/recover", {
      email: "ana@example.com",
      recoveryCode: created.body["recoveryCodes"][0],
      newPassword: "outra-senha-forte-456",
    });
    expect(recovered.status).toBe(200);
    const again = await call("POST", "/login", {
      email: "ana@example.com",
      password: "outra-senha-forte-456",
    });
    const read = await call("GET", "/vault", undefined, { token: again.body["token"] });
    expect(read.body["ciphertext"]).toBe("intacto");
    expect(read.body["version"]).toBe(1);
  });

  it("limite de escrita: 120 PUT por hora por conta", async () => {
    const { call, advance } = setup();
    const token = (await signup(call)).body["token"];
    const other = (await signup(call, "bia@example.com")).body["token"];
    let version = 0;
    for (let i = 0; i < 120; i++) {
      const r = await call("PUT", "/vault", { baseVersion: version, ciphertext: "x" }, { token });
      expect(r.status).toBe(200);
      version = r.body["version"];
    }
    const blocked = await call(
      "PUT",
      "/vault",
      { baseVersion: version, ciphertext: "x" },
      { token },
    );
    expect(blocked.status).toBe(429);
    expect(blocked.body["error"].code).toBe("rate_limited");
    // Outra conta não é afetada; leitura continua livre.
    expect(
      (await call("PUT", "/vault", { baseVersion: 0, ciphertext: "x" }, { token: other })).status,
    ).toBe(200);
    expect((await call("GET", "/vault", undefined, { token })).status).toBe(200);
    advance(60 * 60 * 1000 + 1);
    const again = await call("PUT", "/vault", { baseVersion: version, ciphertext: "x" }, { token });
    expect(again.status).toBe(200);
  });

  it("tentativas conflitantes e inválidas também contam no limite", async () => {
    const { call } = setup();
    const token = (await signup(call)).body["token"];
    await call("PUT", "/vault", { baseVersion: 0, ciphertext: "x" }, { token });
    for (let i = 0; i < 119; i++) {
      await call("PUT", "/vault", { baseVersion: 9, ciphertext: "x" }, { token });
    }
    const r = await call("PUT", "/vault", { baseVersion: 0, ciphertext: "x" }, { token });
    expect(r.status).toBe(429);
  });

  it("não registra o ciphertext em log", async () => {
    const { call } = setup();
    const token = (await signup(call)).body["token"];
    const logged: string[] = [];
    const original = [console.log, console.error, console.warn];
    console.log =
      console.error =
      console.warn =
        (...args: unknown[]) => {
          logged.push(args.map(String).join(" "));
        };
    try {
      await call("PUT", "/vault", { baseVersion: 0, ciphertext: "CIFRA-SECRETA" }, { token });
      await call("PUT", "/vault", { baseVersion: 0, ciphertext: "CIFRA-SECRETA-2" }, { token });
    } finally {
      [console.log, console.error, console.warn] = original;
    }
    expect(logged.join("\n")).not.toContain("CIFRA-SECRETA");
  });
});

describe("aparelhos", () => {
  it("lista as sessões da conta, marca a atual e nunca expõe token nem sha256", async () => {
    const { call, db } = setup();
    const a = await signup(call);
    const b = await login(call);
    await signup(call, "bia@example.com");
    const list = await call("GET", "/devices", undefined, { token: a.body["token"] });
    expect(list.status).toBe(200);
    const devices = list.body["devices"] as {
      id: string;
      label: string;
      createdAt: number;
      expiresAt: number;
      current: boolean;
    }[];
    expect(devices).toHaveLength(2);
    expect(devices.filter((d) => d.current)).toHaveLength(1);
    expect(devices.find((d) => d.current)?.label).toBe("PC da Ana");
    expect(devices.find((d) => !d.current)?.label).toBe("Celular");
    for (const d of devices) {
      expect(Object.keys(d).sort()).toEqual(["createdAt", "current", "expiresAt", "id", "label"]);
      expect(typeof d.createdAt).toBe("number");
      expect(typeof d.expiresAt).toBe("number");
    }
    const hashes = (
      db.query("SELECT token_hash FROM sessions").all() as { token_hash: string }[]
    ).map((r) => r.token_hash);
    const tokens = [a.body["token"], b.body["token"]];
    for (const d of devices) {
      expect(tokens).not.toContain(d.id);
      expect(hashes).not.toContain(d.id);
      expect(tokens.map((t) => tokenHash(t))).not.toContain(d.id);
    }
    expect(new Set(devices.map((d) => d.id)).size).toBe(2);
    expect(JSON.stringify(list.body)).not.toContain(a.body["token"]);
    for (const h of hashes) expect(JSON.stringify(list.body)).not.toContain(h);
  });

  it("revogar outro aparelho invalida o token dele", async () => {
    const { call } = setup();
    const a = await signup(call);
    const b = await login(call);
    const list = await call("GET", "/devices", undefined, { token: a.body["token"] });
    const other = list.body["devices"].find((d: { current: boolean }) => !d.current);
    expect((await call("GET", "/me", undefined, { token: b.body["token"] })).status).toBe(200);
    const del = await call("DELETE", `/devices/${other.id}`, undefined, { token: a.body["token"] });
    expect(del.status).toBe(200);
    expect(del.body).toEqual({ ok: true });
    expect((await call("GET", "/me", undefined, { token: b.body["token"] })).status).toBe(401);
    expect((await call("GET", "/me", undefined, { token: a.body["token"] })).status).toBe(200);
    const again = await call("DELETE", `/devices/${other.id}`, undefined, {
      token: a.body["token"],
    });
    expect(again.status).toBe(404);
  });

  it("revogar a sessão atual é 400 current_device e não derruba nada", async () => {
    const { call } = setup();
    const a = await signup(call);
    const list = await call("GET", "/devices", undefined, { token: a.body["token"] });
    const mine = list.body["devices"].find((d: { current: boolean }) => d.current);
    const del = await call("DELETE", `/devices/${mine.id}`, undefined, { token: a.body["token"] });
    expect(del.status).toBe(400);
    expect(del.body["error"].code).toBe("current_device");
    expect((await call("GET", "/me", undefined, { token: a.body["token"] })).status).toBe(200);
  });

  it("aparelho de outra conta é 404 e continua valendo", async () => {
    const { call } = setup();
    const ana = await signup(call);
    const bia = await signup(call, "bia@example.com");
    const list = await call("GET", "/devices", undefined, { token: ana.body["token"] });
    const anaId = list.body["devices"][0].id;
    const del = await call("DELETE", `/devices/${anaId}`, undefined, { token: bia.body["token"] });
    expect(del.status).toBe(404);
    expect(del.body["error"].code).toBe("not_found");
    expect((await call("GET", "/me", undefined, { token: ana.body["token"] })).status).toBe(200);
    // Inexistente e mal formado também são 404.
    for (const id of ["0".repeat(32), "xyz", "1", encodeURIComponent("' OR 1=1 --")]) {
      const r = await call("DELETE", `/devices/${id}`, undefined, { token: bia.body["token"] });
      expect(r.status).toBe(404);
    }
  });

  it("sessão expirada não aparece na lista", async () => {
    const { call, advance } = setup();
    const a = await signup(call);
    advance(10 * 24 * 60 * 60 * 1000);
    const b = await login(call);
    advance(21 * 24 * 60 * 60 * 1000);
    const list = await call("GET", "/devices", undefined, { token: b.body["token"] });
    expect(list.body["devices"]).toHaveLength(1);
    expect(list.body["devices"][0].current).toBe(true);
    expect((await call("GET", "/me", undefined, { token: a.body["token"] })).status).toBe(401);
  });

  it("refresh mantém um aparelho só, com id próprio", async () => {
    const { call } = setup();
    const a = await signup(call);
    const r = await call("POST", "/refresh", undefined, { token: a.body["token"] });
    const list = await call("GET", "/devices", undefined, { token: r.body["token"] });
    expect(list.body["devices"]).toHaveLength(1);
    expect(list.body["devices"][0].label).toBe("PC da Ana");
  });
});

describe("migração a partir de um banco existente", () => {
  it("sessões antigas continuam valendo e ganham id opaco", async () => {
    const db = new Database(":memory:", { strict: true });
    db.exec("PRAGMA foreign_keys = ON;");
    // Estado de produção antes desta mudança: só as migrações 1 e 2.
    const before = MIGRATIONS.filter((m) => m.version <= 2);
    db.exec(
      "CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);",
    );
    for (const m of before) {
      db.exec(m.sql);
      db.query("INSERT INTO schema_migrations (version, applied_at) VALUES (?, 1)").run(m.version);
    }
    const now = 1_700_000_000_000;
    db.query(
      "INSERT INTO users (id, email, name, password_hash, plan, created_at, updated_at) VALUES (1, 'old@example.com', 'Old', 'x', 'free', ?, ?)",
    ).run(now, now);
    const t1 = newSessionToken();
    const t2 = newSessionToken();
    for (const [t, label] of [
      [t1, "Antigo 1"],
      [t2, "Antigo 2"],
    ] as const) {
      db.query(
        "INSERT INTO sessions (user_id, token_hash, device, created_at, last_seen_at, expires_at) VALUES (1, ?, ?, ?, ?, ?)",
      ).run(tokenHash(t), label, now, now, now + 86_400_000);
    }
    migrate(db);
    migrate(db); // idempotente
    const { call } = harness(db, () => now + 1000);
    expect((await call("GET", "/me", undefined, { token: t1 })).status).toBe(200);
    expect((await call("GET", "/me", undefined, { token: t2 })).status).toBe(200);
    const list = await call("GET", "/devices", undefined, { token: t1 });
    expect(list.status).toBe(200);
    const devices = list.body["devices"] as { id: string; label: string; current: boolean }[];
    expect(devices).toHaveLength(2);
    expect(new Set(devices.map((d) => d.id)).size).toBe(2);
    const hashes = [tokenHash(t1), tokenHash(t2)];
    for (const d of devices) {
      expect(d.id).toMatch(/^[0-9a-f]{32}$/);
      expect([t1, t2]).not.toContain(d.id);
      expect(hashes).not.toContain(d.id);
    }
    // Revogar uma sessão antiga funciona e invalida o token dela.
    const other = devices.find((d) => !d.current)!;
    expect((await call("DELETE", `/devices/${other.id}`, undefined, { token: t1 })).status).toBe(
      200,
    );
    expect((await call("GET", "/me", undefined, { token: t2 })).status).toBe(401);
    // E o cofre existe para a conta antiga.
    const put = await call("PUT", "/vault", { baseVersion: 0, ciphertext: "x" }, { token: t1 });
    expect(put.status).toBe(200);
  });
});
