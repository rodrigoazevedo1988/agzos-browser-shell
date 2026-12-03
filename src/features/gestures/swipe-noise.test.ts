import { describe, expect, it } from "vitest";
import { SWIPE_DISTANCE, SWIPE_RATIO, SWIPE_VERTICAL, createSwipeTracker } from "./gestures";

// 5.5.0 (bloco P): sequências como as de um trackpad de verdade. O Chromium entrega à
// página eventos de roda sem delta (início e inércia) e diagonais pequenos; até a 5.4 cada
// um deles zerava a soma e o deslizar quase nunca chegava ao limite (Mac e Windows).
function run(steps: Array<[number, number]>) {
  let now = 0;
  const tracker = createSwipeTracker(() => now);
  const fired: string[] = [];
  for (const [dx, dy] of steps) {
    now += 10;
    const result = tracker.push(dx, dy);
    if (result) fired.push(result);
  }
  return fired;
}

const TRACKPAD: Array<[number, number]> = [
  [0, 0],
  [-2, 1],
  [-3, 2],
  [-6, 1],
  [-11, 2],
  [-17, 3],
  [0, 0],
  [-22, 2],
  [-30, 1],
  [-8, 6],
  [-24, 2],
  [-18, 1],
  [-13, 1],
  [-9, 1],
  [-6, 0],
  [0, 0],
  [-14, 1],
  [-11, 0],
  [-9, 1],
];

describe("deslizar com ruído de trackpad", () => {
  it("constantes iguais às do page-preload", () => {
    expect(SWIPE_DISTANCE).toBe(160);
    expect(SWIPE_RATIO).toBe(1.5);
    expect(SWIPE_VERTICAL).toBe(4);
  });

  it("eventos sem delta e diagonais pequenos não zeram o movimento", () => {
    expect(run(TRACKPAD)).toEqual(["swipe-right"]);
    expect(run(TRACKPAD.map(([dx, dy]) => [-dx, dy] as [number, number]))).toEqual(["swipe-left"]);
  });

  it("rolagem vertical de verdade no meio zera (não vira deslizar)", () => {
    const steps: Array<[number, number]> = [
      [-40, 0],
      [-40, 0],
      [-30, 0],
      [2, 30], // rolou para baixo
      [-30, 0],
      [-30, 0],
    ];
    expect(run(steps)).toEqual([]);
  });

  it("rolagem vertical com tremida lateral nunca dispara", () => {
    const steps = Array.from({ length: 40 }, (_, i) => [i % 2 ? 3 : -3, 25] as [number, number]);
    expect(run(steps)).toEqual([]);
  });
});
