import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const { shouldAsk, dialogPayload, createHttpAuth } = require("../../../electron/http-auth.cjs");

const authInfo = {
  isProxy: false,
  scheme: "basic",
  host: "localhost",
  port: 47990,
  realm: "Painel",
};
const main = { url: "https://localhost:47990/", isMainFrame: true, firstAuthAttempt: true };
const image = { ...main, url: "https://localhost:47990/a.png", isMainFrame: false };

function fakeContents(url = main.url) {
  return Object.assign(new EventEmitter(), { isDestroyed: () => false, getURL: () => url });
}

describe("login HTTP", () => {
  it("pergunta pela página, pelo proxy e pelo próprio host, nunca por recurso de outro host", () => {
    expect(shouldAsk({ details: main, authInfo, pageUrl: "" })).toBe(true);
    expect(shouldAsk({ details: image, authInfo, pageUrl: main.url })).toBe(true);
    expect(shouldAsk({ details: image, authInfo, pageUrl: "https://forum.com/" })).toBe(false);
    expect(shouldAsk({ details: image, authInfo, pageUrl: "file:///index.html" })).toBe(false);
    const proxy = { ...authInfo, isProxy: true };
    expect(shouldAsk({ details: image, authInfo: proxy, pageUrl: "https://forum.com/" })).toBe(
      true,
    );
  });

  it("mostra o endereço e avisa sobre senha errada e conexão sem TLS", () => {
    expect(dialogPayload({ details: main, authInfo })).toEqual({
      where: "https://localhost:47990",
      realm: "Painel",
      retry: false,
      insecure: false,
    });
    const details = { url: "http://nas/", isMainFrame: true, firstAuthAttempt: false };
    const payload = dialogPayload({ details, authInfo: { ...authInfo, host: "nas", port: 80 } });
    expect(payload).toMatchObject({ where: "http://nas", retry: true, insecure: true });
  });

  it("pedidos iguais dividem um diálogo e cancelar não repete até navegar", async () => {
    const ask = vi.fn(async (): Promise<unknown> => ({ username: "u", password: "p" }));
    const onLogin = createHttpAuth({ ask });
    const contents = fakeContents();
    const event = { preventDefault: vi.fn() };
    const first = vi.fn();
    const second = vi.fn();
    onLogin(event, contents, main, authInfo, first);
    onLogin(event, contents, image, authInfo, second);
    await vi.waitFor(() => expect(second).toHaveBeenCalledWith("u", "p"));
    expect(first).toHaveBeenCalledWith("u", "p");
    expect(ask).toHaveBeenCalledTimes(1);

    ask.mockResolvedValue(null);
    const cancelled = vi.fn();
    onLogin(event, contents, image, authInfo, cancelled);
    await vi.waitFor(() => expect(cancelled).toHaveBeenCalledWith());
    onLogin(event, contents, image, authInfo, vi.fn());
    expect(ask).toHaveBeenCalledTimes(2);
    contents.emit("did-navigate");
    onLogin(event, contents, image, authInfo, vi.fn());
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(3));
  });
});
