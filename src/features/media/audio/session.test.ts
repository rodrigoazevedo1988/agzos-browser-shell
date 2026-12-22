import { beforeEach, describe, expect, it, vi } from "vitest";

import { claimMusicFile, onMusicClosed, releaseMusicFile, syncMusicTabs } from "./session";

describe("Música: guias abertas", () => {
  const stop = vi.fn();
  beforeEach(() => {
    syncMusicTabs([]);
    stop.mockClear();
    onMusicClosed(stop);
  });

  it("para só quando a última guia do Música fecha", () => {
    syncMusicTabs([3, 7]);
    syncMusicTabs([7]);
    expect(stop).not.toHaveBeenCalled();
    syncMusicTabs([]);
    syncMusicTabs([]);
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("voltar à guia não toca o arquivo de novo; outra guia, outro arquivo ou reabertura tocam", () => {
    syncMusicTabs([3]);
    expect(claimMusicFile(3, "/m/a.mp3")).toBe(true);
    expect(claimMusicFile(3, "/m/a.mp3")).toBe(false);
    expect(claimMusicFile(4, "/m/a.mp3")).toBe(true);
    expect(claimMusicFile(3, "/m/b.mp3")).toBe(true);
    releaseMusicFile("/m/b.mp3");
    expect(claimMusicFile(3, "/m/b.mp3")).toBe(true);
  });

  it("guia fechada esquece o arquivo", () => {
    syncMusicTabs([3]);
    claimMusicFile(3, "/m/a.mp3");
    syncMusicTabs([]);
    expect(claimMusicFile(3, "/m/a.mp3")).toBe(true);
  });
});
