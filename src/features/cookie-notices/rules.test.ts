import { describe, expect, it } from "vitest";

import { cookieNoticeHostOf, cookieNoticesHidden, withCookieNoticeHost } from "./rules";

describe("avisos de cookies (regras da casca)", () => {
  it("usa o host sem www e só em http(s)", () => {
    expect(cookieNoticeHostOf("https://www.uol.com.br/x")).toBe("uol.com.br");
    expect(cookieNoticeHostOf("http://site.test:8080/")).toBe("site.test");
    expect(cookieNoticeHostOf("agzos://inicio")).toBeNull();
    expect(cookieNoticeHostOf("lixo")).toBeNull();
  });

  it("oculta só com a opção ligada e fora das exceções", () => {
    const off = { cookieNotices: false, cookieNoticeHosts: [] };
    expect(cookieNoticesHidden(off, "https://site.test/")).toBe(false);
    const on = { cookieNotices: true, cookieNoticeHosts: ["outro.test"] };
    expect(cookieNoticesHidden(on, "https://www.site.test/a")).toBe(true);
    expect(cookieNoticesHidden(on, "https://outro.test/")).toBe(false);
    expect(cookieNoticesHidden(on, "agzos://historico")).toBe(false);
  });

  it("liga e desliga por site sem repetir", () => {
    expect(withCookieNoticeHost([], "a.test", false)).toEqual(["a.test"]);
    expect(withCookieNoticeHost(["a.test"], "a.test", false)).toEqual(["a.test"]);
    expect(withCookieNoticeHost(["a.test", "b.test"], "a.test", true)).toEqual(["b.test"]);
  });
});
