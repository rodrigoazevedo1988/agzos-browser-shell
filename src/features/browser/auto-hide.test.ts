import { describe, expect, it } from "vitest";

import { EDGE_PX, LEAVE_SLACK_PX, NO_REVEAL, nextReveal, type RevealInput } from "./auto-hide";

const base: Omit<RevealInput, "point"> = {
  size: { width: 1200, height: 800 },
  extent: { top: 100, left: 60, bottom: 28 },
  available: { top: true, left: true, bottom: true },
  pinned: { top: false, left: false, bottom: false },
};
const at = (x: number, y: number): RevealInput => ({ ...base, point: { x, y } });

describe("5.4 ocultar a interface: bordas", () => {
  it("encostar na borda mostra a faixa daquele lado", () => {
    expect(nextReveal(NO_REVEAL, at(500, 0)).top).toBe(true);
    expect(nextReveal(NO_REVEAL, at(0, 400)).left).toBe(true);
    expect(nextReveal(NO_REVEAL, at(500, 799)).bottom).toBe(true);
    expect(nextReveal(NO_REVEAL, at(500, 400))).toEqual(NO_REVEAL);
    expect(nextReveal(NO_REVEAL, at(500, EDGE_PX + 1)).top).toBe(false);
  });

  it("a faixa fica enquanto o ponteiro está nela e some ao sair", () => {
    const open = { top: true, left: false, bottom: false };
    expect(nextReveal(open, at(500, 90)).top).toBe(true);
    expect(nextReveal(open, at(500, 100 + LEAVE_SLACK_PX)).top).toBe(true);
    expect(nextReveal(open, at(500, 100 + LEAVE_SLACK_PX + 1)).top).toBe(false);
    const bottom = { top: false, left: false, bottom: true };
    expect(nextReveal(bottom, at(500, 780)).bottom).toBe(true);
    expect(nextReveal(bottom, at(500, 700)).bottom).toBe(false);
    const left = { top: false, left: true, bottom: false };
    expect(nextReveal(left, at(50, 400)).left).toBe(true);
    expect(nextReveal(left, at(200, 400)).left).toBe(false);
  });

  it("ponteiro fora da janela esconde; faixa presa (omnibox com foco) fica", () => {
    const open = { top: true, left: true, bottom: true };
    expect(nextReveal(open, { ...base, point: null })).toEqual(NO_REVEAL);
    const pinned = { ...base, point: null, pinned: { top: true, left: false, bottom: false } };
    expect(nextReveal(NO_REVEAL, pinned)).toEqual({ top: true, left: false, bottom: false });
  });

  it("faixa que não existe na janela não abre", () => {
    const input = { ...at(0, 400), available: { top: true, left: false, bottom: false } };
    expect(nextReveal(NO_REVEAL, input).left).toBe(false);
    expect(
      nextReveal(NO_REVEAL, { ...at(500, 799), ...input, point: { x: 500, y: 799 } }).bottom,
    ).toBe(false);
  });
});
