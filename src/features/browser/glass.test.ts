import { describe, expect, it } from "vitest";
import { clampGlassOpacity, glassOpacityClass, glassOpacityOfClasses } from "./glass";
import { parsePrefs } from "./persistence/snapshot";

describe("5.5.5: opacidade dos menus translúcidos", () => {
  it("limita entre 40 e 100 e volta ao padrão com lixo", () => {
    expect(clampGlassOpacity(85)).toBe(85);
    expect(clampGlassOpacity(10)).toBe(40);
    expect(clampGlassOpacity(140)).toBe(100);
    expect(clampGlassOpacity(72.6)).toBe(73);
    expect(clampGlassOpacity("90")).toBe(70);
    expect(clampGlassOpacity(Number.NaN)).toBe(70);
  });

  it("vai à camada como classe e volta como número", () => {
    expect(glassOpacityClass(90)).toBe("glass-op-90");
    expect(glassOpacityOfClasses(["dark", "ui-glass", "glass-op-90"])).toBe(90);
    expect(glassOpacityOfClasses(["dark", "glass-op-5"])).toBeNull();
    expect(glassOpacityOfClasses(["glass-op-999"])).toBe(100);
    expect(glassOpacityOfClasses(["dark"])).toBeNull();
  });

  it("as preferências salvas guardam o valor validado", () => {
    expect(parsePrefs({ glassOpacity: 95 }).glassOpacity).toBe(95);
    expect(parsePrefs({ glassOpacity: 5 }).glassOpacity).toBe(40);
    expect(parsePrefs({}).glassOpacity).toBe(70);
  });
});
