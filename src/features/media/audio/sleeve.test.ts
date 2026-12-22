import { describe, expect, it } from "vitest";

import { initialsOf, sleeveOf } from "./sleeve";

describe("capa desenhada", () => {
  it("tira as iniciais do nome e ignora o número da faixa", () => {
    expect(initialsOf("03 - Águas de março")).toBe("ÁD");
    expect(initialsOf("1999")).toBe("1");
    expect(initialsOf("...")).toBe("♪");
  });

  it("o mesmo álbum tem sempre a mesma cor", () => {
    const a = sleeveOf("Faixa um", "Álbum");
    const b = sleeveOf("Outra", "Álbum");
    expect([a.ground, a.ink]).toEqual([b.ground, b.ink]);
  });
});
