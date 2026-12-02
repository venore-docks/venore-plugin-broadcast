import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  advanceShuffleCursor,
  perOutputDurationFactor,
  SHUFFLE_DURATION_JITTER,
  resetShuffleCursorsForTest,
  resolveShuffleCursor,
  shuffleCursorKey,
  shuffleIds,
  SHUFFLE_ADVANCE_DEBOUNCE_MS,
} from "./shuffle-cursor";

// Gerador determinístico (LCG) pra os sorteios serem reproduzíveis no teste.
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const ids = Array.from({ length: 20 }, (_, i) => `img-${i}`);

describe("shuffle-cursor", () => {
  beforeEach(() => {
    resetShuffleCursorsForTest();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02T12:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shuffleIds keeps every id exactly once", () => {
    const order = shuffleIds(ids, seeded(1));
    expect([...order].sort()).toEqual([...ids].sort());
    expect(order).not.toEqual(ids);
  });

  it("gives each screen its own order and cursor", () => {
    const a = resolveShuffleCursor(shuffleCursorKey("p1", "tv-a"), ids, seeded(1));
    const b = resolveShuffleCursor(shuffleCursorKey("p1", "tv-b"), ids, seeded(2));
    expect(a.order).not.toEqual(b.order);

    vi.advanceTimersByTime(SHUFFLE_ADVANCE_DEBOUNCE_MS + 1);
    expect(advanceShuffleCursor(shuffleCursorKey("p1", "tv-a"), a.itemId, ids)).toBe(true);
    // tv-b não se mexe quando tv-a avança.
    expect(resolveShuffleCursor(shuffleCursorKey("p1", "tv-b"), ids).itemIndex).toBe(0);
    expect(resolveShuffleCursor(shuffleCursorKey("p1", "tv-a"), ids).itemIndex).toBe(1);
  });

  it("ignores a stale report and a report inside the debounce window", () => {
    const key = shuffleCursorKey("p1", "tv-a");
    const view = resolveShuffleCursor(key, ids, seeded(3));
    expect(advanceShuffleCursor(key, view.itemId, ids)).toBe(false); // debounce
    vi.advanceTimersByTime(SHUFFLE_ADVANCE_DEBOUNCE_MS + 1);
    expect(advanceShuffleCursor(key, "not-current", ids)).toBe(false);
  });

  it("reshuffles at the end of a round without repeating the last item first", () => {
    const key = shuffleCursorKey("p1", "tv-a");
    const small = ["a", "b", "c"];
    let view = resolveShuffleCursor(key, small, seeded(4));
    const seen: string[] = [view.itemId];
    for (let i = 0; i < 2; i += 1) {
      vi.advanceTimersByTime(SHUFFLE_ADVANCE_DEBOUNCE_MS + 1);
      advanceShuffleCursor(key, view.itemId, small, seeded(10 + i));
      view = resolveShuffleCursor(key, small);
      seen.push(view.itemId);
    }
    expect([...seen].sort()).toEqual(small); // uma volta = cada item uma vez
    const last = view.itemId;
    vi.advanceTimersByTime(SHUFFLE_ADVANCE_DEBOUNCE_MS + 1);
    expect(advanceShuffleCursor(key, last, small, seeded(99))).toBe(true);
    const nextRound = resolveShuffleCursor(key, small);
    expect(nextRound.itemIndex).toBe(0);
    expect(nextRound.itemId).not.toBe(last);
  });

  it("keeps the current item when the playlist gains or loses other items", () => {
    const key = shuffleCursorKey("p1", "tv-a");
    const view = resolveShuffleCursor(key, ids, seeded(5));
    const withoutOther = ids.filter((id) => id !== view.order[5]).concat("img-new");
    const after = resolveShuffleCursor(key, withoutOther, seeded(6));
    expect(after.itemId).toBe(view.itemId);
    expect(after.startedAtMs).toBe(view.startedAtMs);
    expect(after.order).toContain("img-new");
    expect(after.order).not.toContain(view.order[5]);
  });

  it("moves on from the same position when the current item is removed", () => {
    const key = shuffleCursorKey("p1", "tv-a");
    const view = resolveShuffleCursor(key, ids, seeded(7));
    const after = resolveShuffleCursor(key, ids.filter((id) => id !== view.itemId));
    expect(after.itemIndex).toBe(0);
    expect(after.itemId).not.toBe(view.itemId);
  });

  // v1.12.1 — "Quero sem sincronia": fase inicial sorteada + tempo variando por tela.
  it("starts a new screen part-way through its first item when given an initial phase", () => {
    const view = resolveShuffleCursor(shuffleCursorKey("p1", "tv-a"), ids, seeded(8), () => 4000);
    expect(Date.now() - view.startedAtMs).toBe(4000);
    // A fase só vale na criação — pedir de novo não mexe no relógio.
    const again = resolveShuffleCursor(shuffleCursorKey("p1", "tv-a"), ids, seeded(8), () => 9000);
    expect(again.startedAtMs).toBe(view.startedAtMs);
  });

  it("varies the duration per screen within the jitter range, stable for the same screen and item", () => {
    const factors = Array.from({ length: 6 }, (_, i) => perOutputDurationFactor(`tv-${i}`, "img-1"));
    for (const factor of factors) {
      expect(factor).toBeGreaterThanOrEqual(1 - SHUFFLE_DURATION_JITTER);
      expect(factor).toBeLessThanOrEqual(1 + SHUFFLE_DURATION_JITTER);
    }
    expect(new Set(factors.map((f) => f.toFixed(4))).size).toBeGreaterThan(1);
    expect(perOutputDurationFactor("tv-0", "img-1")).toBe(factors[0]);
  });
});
