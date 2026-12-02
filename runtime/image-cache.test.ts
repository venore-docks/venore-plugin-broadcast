import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  drainWarmQueueForTest,
  etagMatches,
  imageCacheKey,
  imageEtag,
  isResizableImage,
  parseImageVariant,
  resetWarmQueueForTest,
  resolveCachedImageVariant,
  setSharpForTest,
  warmImageVariants,
} from "./image-cache";

// sharp falso: registra a cadeia de chamadas e grava um arquivo no toFile. O sharp de verdade não
// resolve a partir do clone do plugin nos testes (mora no node_modules do core).
function fakeSharp(calls: string[], options: { fail?: boolean; delayMs?: number } = {}) {
  const factory = ((source: string) => {
    calls.push(`open:${path.basename(source)}`);
    const chain = {
      rotate: () => chain,
      resize: (opts: { width?: number }) => {
        calls.push(`resize:${opts.width}`);
        return chain;
      },
      blur: () => {
        calls.push("blur");
        return chain;
      },
      modulate: () => chain,
      webp: () => chain,
      toFile: async (target: string) => {
        if (options.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs));
        if (options.fail) throw new Error("corrupt");
        await writeFile(target, "webp-bytes");
        return {};
      },
    };
    return chain;
  }) as unknown as Parameters<typeof setSharpForTest>[0];
  return factory;
}

describe("image-cache", () => {
  let cacheDir: string;
  let sourcePath: string;

  beforeEach(async () => {
    cacheDir = await mkdtemp(path.join(os.tmpdir(), "bc-image-cache-"));
    sourcePath = path.join(cacheDir, "foto.jpg");
    await writeFile(sourcePath, "original");
    vi.stubEnv("BROADCAST_IMAGE_CACHE_DIR", path.join(cacheDir, "cache"));
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(cacheDir, { recursive: true, force: true });
  });

  it("parses only the known variants and resizes only still-image types", () => {
    expect(parseImageVariant("display")).toBe("display");
    expect(parseImageVariant("blur")).toBe("blur");
    expect(parseImageVariant("huge")).toBeNull();
    expect(parseImageVariant(null)).toBeNull();
    expect(isResizableImage("image/jpeg")).toBe(true);
    expect(isResizableImage("image/gif")).toBe(false);
    expect(isResizableImage("video/mp4")).toBe(false);
  });

  it("derives a new cache key when the file changes (size or mtime) or the variant differs", () => {
    const base = imageCacheKey("/a/foto.jpg", 100, 1000, "display");
    expect(imageCacheKey("/a/foto.jpg", 100, 1000, "display")).toBe(base);
    expect(imageCacheKey("/a/foto.jpg", 101, 1000, "display")).not.toBe(base);
    expect(imageCacheKey("/a/foto.jpg", 100, 2000, "display")).not.toBe(base);
    expect(imageCacheKey("/a/foto.jpg", 100, 1000, "blur")).not.toBe(base);
  });

  it("generates the variant once and reuses it from disk afterwards", async () => {
    const calls: string[] = [];
    setSharpForTest(fakeSharp(calls));
    const input = { absolutePath: sourcePath, contentType: "image/jpeg", size: 8, mtimeMs: 1000, variant: "display" as const };

    const first = await resolveCachedImageVariant(input);
    expect(first).not.toBeNull();
    expect(first!.startsWith(path.join(cacheDir, "cache"))).toBe(true);
    expect(await readFile(first!, "utf8")).toBe("webp-bytes");
    expect(calls).toEqual(["open:foto.jpg", "resize:1920"]);

    const second = await resolveCachedImageVariant(input);
    expect(second).toBe(first);
    expect(calls).toHaveLength(2); // não converteu de novo
  });

  it("collapses concurrent requests for the same photo into one conversion", async () => {
    const calls: string[] = [];
    setSharpForTest(fakeSharp(calls, { delayMs: 20 }));
    const input = { absolutePath: sourcePath, contentType: "image/jpeg", size: 8, mtimeMs: 1000, variant: "blur" as const };

    const results = await Promise.all(Array.from({ length: 6 }, () => resolveCachedImageVariant(input)));
    expect(new Set(results).size).toBe(1);
    expect(calls.filter((call) => call.startsWith("open:"))).toHaveLength(1);
    expect(calls).toContain("blur");
  });

  it("returns null (serve the original) without sharp, on conversion failure, or for a GIF", async () => {
    const input = { absolutePath: sourcePath, contentType: "image/jpeg", size: 8, mtimeMs: 1000, variant: "display" as const };

    setSharpForTest(null);
    expect(await resolveCachedImageVariant(input)).toBeNull();

    setSharpForTest(fakeSharp([], { fail: true }));
    expect(await resolveCachedImageVariant({ ...input, mtimeMs: 2000 })).toBeNull();

    setSharpForTest(fakeSharp([]));
    expect(await resolveCachedImageVariant({ ...input, contentType: "image/gif" })).toBeNull();
  });

  it("builds an ETag that changes with the file and matches If-None-Match (weak or strong)", () => {
    const etag = imageEtag(1234, 5000, "display");
    expect(imageEtag(1234, 5000, "display")).toBe(etag);
    expect(imageEtag(1234, 6000, "display")).not.toBe(etag);
    expect(etagMatches(etag, etag)).toBe(true);
    expect(etagMatches(`"other", ${etag}`, etag)).toBe(true);
    expect(etagMatches(etag.replace(/^W\//, ""), etag)).toBe(true);
    expect(etagMatches(null, etag)).toBe(false);
    expect(etagMatches('"other"', etag)).toBe(false);
  });

  it("warms each photo once in the background (display + blur), skipping missing files and non-images", async () => {
    resetWarmQueueForTest();
    const calls: string[] = [];
    setSharpForTest(fakeSharp(calls));
    const other = path.join(cacheDir, "outra.png");
    await writeFile(other, "png");

    warmImageVariants([
      { absolutePath: sourcePath, contentType: "image/jpeg" },
      { absolutePath: other, contentType: "image/png" },
      { absolutePath: path.join(cacheDir, "sumiu.jpg"), contentType: "image/jpeg" },
      { absolutePath: path.join(cacheDir, "clip.mp4"), contentType: "video/mp4" },
    ]);
    // Pedir de novo a mesma playlist não enfileira de novo.
    warmImageVariants([{ absolutePath: sourcePath, contentType: "image/jpeg" }]);
    await drainWarmQueueForTest();

    expect(calls.filter((call) => call.startsWith("open:")).sort()).toEqual([
      "open:foto.jpg",
      "open:foto.jpg",
      "open:outra.png",
      "open:outra.png",
    ]);
    expect(calls.filter((call) => call === "blur")).toHaveLength(2);
  });
});
