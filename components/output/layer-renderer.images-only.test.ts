import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BroadcastLayerRecord, PlaylistItemSummary } from "../../contracts/types";
import type { BroadcastPlaylistSlideshow } from "../../shared/slideshow";

// Regressão: "quando há apenas imagens na playlist, a transmissão fica off". Antes da v1.10 o
// PlaylistLayer exigia ao menos um vídeo e caía na StandbyScreen "Nenhum conteúdo programado".
// DOM manual — mesmo racional de image-slideshow.test.ts.
const globals = globalThis as unknown as Record<string, unknown>;
let createRoot: typeof import("react-dom/client").createRoot;
let LayerRenderer: typeof import("./layer-renderer").LayerRenderer;
let SyncContext: typeof import("./now-playing-context").SyncContext;
let dom: JSDOM;
let container: HTMLDivElement;
let root: Root;

const videoLayer = { id: "l1", type: "video", visible: true, zIndex: 1, config: { playlistId: "p1" } } as unknown as BroadcastLayerRecord;

const item = (id: string, kind: PlaylistItemSummary["kind"], durationSeconds: number | null = 8): PlaylistItemSummary => ({
  id,
  order: 0,
  kind,
  label: id,
  durationSeconds,
  url: null,
  withAudio: false,
  event: null,
});

function renderLayer(
  items: PlaylistItemSummary[],
  slideshow?: BroadcastPlaylistSlideshow,
  sync: import("./now-playing-context").SyncInfo | null = null,
) {
  act(() => {
    root.render(
      createElement(SyncContext.Provider, { value: sync }, createElement(LayerRenderer, {
        layer: videoLayer,
        drawerOpen: false,
        playlistItemsByPlaylistId: { p1: items },
        playlistSlideshowByPlaylistId: slideshow ? { p1: slideshow } : {},
        resolvedAssetUrlByLayerId: {},
        regionWeather: null,
        regionNews: [],
        agendaRotation: [],
        brandLogoUrl: null,
        brandColor: "#006b82",
        agendaAnimationStyle: "fade",
        agendaViewSize: "padrao",
        footerOpen: false,
        tickerEnabled: false,
        timeZone: "America/Sao_Paulo",
      } as never)),
    );
  });
}

async function loadShownImages() {
  for (const image of Array.from(container.querySelectorAll("img"))) {
    Object.defineProperty(image, "naturalWidth", { value: 1920, configurable: true });
    Object.defineProperty(image, "naturalHeight", { value: 1080, configurable: true });
  }
  await act(async () => {
    for (const image of Array.from(container.querySelectorAll("img"))) image.dispatchEvent(new dom.window.Event("load"));
  });
}

beforeAll(async () => {
  dom = new JSDOM("<!doctype html><html><body></body></html>");
  globals.window = dom.window;
  globals.document = dom.window.document;
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  ({ createRoot } = await import("react-dom/client"));
  ({ LayerRenderer } = await import("./layer-renderer"));
  ({ SyncContext } = await import("./now-playing-context"));
});

afterAll(() => {
  dom.window.close();
  for (const key of ["window", "document", "navigator", "IS_REACT_ACT_ENVIRONMENT"]) delete globals[key];
});

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe("PlaylistLayer with an images-only playlist", () => {
  it("plays the images instead of falling back to the standby screen", () => {
    renderLayer([item("img-1", "image"), item("img-2", "image")]);

    expect(container.textContent).not.toContain("Nenhum conteúdo programado");
    expect(container.querySelector('img[src="/api/broadcast/stream/img-1?v=display"]')).not.toBeNull();
  });

  it("advances to the next image after its duration and runs the configured transition", async () => {
    renderLayer([item("img-1", "image", 5), item("img-2", "image", 5)], {
      motion: "zoom-in",
      motionStrength: "medium",
      transition: "fade",
      transitionMs: 600,
    });

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    // v1.13.1 — a próxima foto só entra depois de carregar (no JSDOM, load disparado na mão).
    const incoming = container.querySelector('img[src="/api/broadcast/stream/img-2?v=display"]') as HTMLImageElement;
    Object.defineProperty(incoming, "naturalWidth", { value: 1920, configurable: true });
    Object.defineProperty(incoming, "naturalHeight", { value: 1080, configurable: true });
    await act(async () => {
      incoming.dispatchEvent(new dom.window.Event("load"));
    });

    const sources = Array.from(container.querySelectorAll("img")).map((image) => image.getAttribute("src"));
    expect(sources).toContain("/api/broadcast/stream/img-2?v=display");
    // durante a transição a anterior ainda está por baixo
    expect(sources).toContain("/api/broadcast/stream/img-1?v=display");

    act(() => {
      vi.advanceTimersByTime(600 + 200);
    });
    const after = Array.from(container.querySelectorAll("img")).map((image) => image.getAttribute("src"));
    expect(after).toEqual(["/api/broadcast/stream/img-2?v=display"]);
  });

  it("still shows the standby screen for a playlist with neither video nor image", () => {
    renderLayer([item("page-1", "webpage", 60)]);

    expect(container.textContent).toContain("Nenhum conteúdo programado");
  });

  // v1.13.2 — ordem aleatória por tela anda sozinha no navegador: nada de POST sync-advance por foto
  // (com 2s por foto e 6 telas, a ida e volta ao servidor não fechava a tempo).
  it("advances on its own clock in per-screen random order, without calling the server", async () => {
    const fetchSpy = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal("fetch", fetchSpy);
    const items = Array.from({ length: 5 }, (_, i) => item(`img-${i}`, "image", 2));
    renderLayer(items, undefined, { token: "tok", playlistId: "p1", itemIndex: 3, itemId: "img-3", elapsedMs: 0, perOutput: true });

    const shownSources = () =>
      Array.from(container.querySelectorAll("img"))
        .filter((image) => (image.parentElement as HTMLElement).style.opacity !== "0")
        .map((image) => image.getAttribute("src"));
    // Começa do primeiro item da ordem que o servidor mandou (não do itemIndex do cursor antigo).
    expect(shownSources()).toContain("/api/broadcast/stream/img-0?v=display");

    const seen = new Set<string>();
    for (let step = 0; step < 12; step += 1) {
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      await loadShownImages();
      for (const src of shownSources()) if (src) seen.add(src);
    }
    expect(seen.size).toBeGreaterThan(3); // andou por várias fotos, inclusive virando a volta
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
