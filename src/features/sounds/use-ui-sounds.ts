import { useEffect, useRef } from "react";

import type { DesktopBridge } from "@/features/browser/desktop";

import { playSound } from "./player";
import { createThrottle, isTextTarget, isTypingKey, soundGain, type SoundPrefs } from "./sounds";

/**
 * Liga os sons da casca: hover em `[data-sound="hover"]` (uma vez ao entrar no elemento) e
 * teclas em qualquer campo de texto. Um ouvinte só, no documento. No app, as páginas,
 * painéis e menus só avisam que uma tecla de digitação desceu (nunca qual) e o som sai daqui.
 */
export function useUiSounds(prefs: SoundPrefs, desktop: DesktopBridge | null) {
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  const keySound = soundGain(prefs, "key") > 0;
  useEffect(() => {
    void desktop?.keySoundConfig(keySound);
  }, [desktop, keySound]);

  useEffect(() => {
    const allow = createThrottle();
    const onOver = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const target = event.target instanceof Element ? event.target : null;
      const item = target?.closest('[data-sound="hover"]');
      if (!item) return;
      // Só ao entrar: mover dentro do mesmo card não repete o som.
      if (event.relatedTarget instanceof Node && item.contains(event.relatedTarget)) return;
      const gain = soundGain(prefsRef.current, "hover");
      if (gain > 0 && allow("hover", performance.now())) playSound("nav", gain);
    };
    const tick = () => {
      const gain = soundGain(prefsRef.current, "key");
      if (gain > 0 && allow("key", performance.now())) {
        playSound(prefsRef.current.soundTick, gain, 0.94 + Math.random() * 0.12);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (isTextTarget(event.composedPath()[0]) && isTypingKey(event)) tick();
    };
    const offTick = desktop?.onKeyTick(tick);
    document.addEventListener("pointerover", onOver, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      offTick?.();
      document.removeEventListener("pointerover", onOver, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [desktop]);
}
