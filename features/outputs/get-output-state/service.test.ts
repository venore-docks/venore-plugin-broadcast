import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getMediaAsset = vi.fn();
vi.mock("@venore/plugin-sdk/media", () => ({
  getMediaAsset: (...args: unknown[]) => getMediaAsset(...args),
}));

const getSetting = vi.fn();
vi.mock("@venore/plugin-sdk/settings", () => ({
  getSetting: (...args: unknown[]) => getSetting(...args),
}));

const getBrandConfig = vi.fn();
vi.mock("@venore/plugin-sdk/brand", () => ({
  getBrandConfig: (...args: unknown[]) => getBrandConfig(...args),
}));

const resolveRegionWeather = vi.fn();
// Cache de imagens (v1.13): o pré-aquecimento é fire-and-forget; aqui só confere quem entra na fila.
const warmImageVariants = vi.fn();
vi.mock("../../../runtime/image-cache", () => ({
  warmImageVariants: (...args: unknown[]) => warmImageVariants(...args),
}));

vi.mock("../../../runtime/region-weather", () => ({
  resolveRegionWeather: (...args: unknown[]) => resolveRegionWeather(...args),
}));

const resolveBroadcastNews = vi.fn();
vi.mock("../../../runtime/blog-news", () => ({
  resolveBroadcastNews: (...args: unknown[]) => resolveBroadcastNews(...args),
}));

const findOutputByToken = vi.fn();
const findSceneById = vi.fn();
const findLayersBySceneId = vi.fn();
const findVisiblePlaylistItemsByPlaylistId = vi.fn();
const findAllAgendas = vi.fn();
const findAllUpcomingAgendaEvents = vi.fn();
const findAllOutputAgendaLinks = vi.fn();
const findActiveAlert = vi.fn();
const findActiveTakeover = vi.fn();
const findAgendaEventById = vi.fn();
const findPlaylistScheduleForOutput = vi.fn();
const findAllEnabledScheduledAlerts = vi.fn();
const findLiveStreamById = vi.fn();
const findPlaylistSlideshowRow = vi.fn();
vi.mock("./store", () => ({
  findPlaylistSlideshowRow: (...args: unknown[]) => findPlaylistSlideshowRow(...args),
  findOutputByToken: (...args: unknown[]) => findOutputByToken(...args),
  findSceneById: (...args: unknown[]) => findSceneById(...args),
  findLayersBySceneId: (...args: unknown[]) => findLayersBySceneId(...args),
  findVisiblePlaylistItemsByPlaylistId: (...args: unknown[]) => findVisiblePlaylistItemsByPlaylistId(...args),
  findAllAgendas: (...args: unknown[]) => findAllAgendas(...args),
  findAllUpcomingAgendaEvents: (...args: unknown[]) => findAllUpcomingAgendaEvents(...args),
  findAllOutputAgendaLinks: (...args: unknown[]) => findAllOutputAgendaLinks(...args),
  findActiveAlert: (...args: unknown[]) => findActiveAlert(...args),
  findActiveTakeover: (...args: unknown[]) => findActiveTakeover(...args),
  findAgendaEventById: (...args: unknown[]) => findAgendaEventById(...args),
  findPlaylistScheduleForOutput: (...args: unknown[]) => findPlaylistScheduleForOutput(...args),
  findAllEnabledScheduledAlerts: (...args: unknown[]) => findAllEnabledScheduledAlerts(...args),
  findLiveStreamById: (...args: unknown[]) => findLiveStreamById(...args),
}));

describe("getOutputState", () => {
  beforeEach(() => {
    getMediaAsset.mockReset();
    warmImageVariants.mockReset();
    getSetting.mockReset();
    getBrandConfig.mockReset();
    resolveRegionWeather.mockReset();
    resolveBroadcastNews.mockReset();
    findOutputByToken.mockReset();
    findSceneById.mockReset();
    findLayersBySceneId.mockReset();
    findVisiblePlaylistItemsByPlaylistId.mockReset();
    findAllAgendas.mockReset();
    findAllUpcomingAgendaEvents.mockReset();
    findAllOutputAgendaLinks.mockReset();
    findActiveAlert.mockReset();
    findActiveTakeover.mockReset();
    findAgendaEventById.mockReset();
    findPlaylistScheduleForOutput.mockReset();
    findAllEnabledScheduledAlerts.mockReset();
    findLiveStreamById.mockReset();
    findPlaylistSlideshowRow.mockReset();
    // Sem linha = estilo padrão (imagem parada, corte seco) — os testes de slideshow sobrescrevem.
    findPlaylistSlideshowRow.mockResolvedValue(null);
    // Sem aviso agendado por padrão — os testes de avisos agendados sobrescrevem.
    findAllEnabledScheduledAlerts.mockResolvedValue([]);
    // Defaults sensatos pra testes que disparam a resolução (agora a camada "video" também
    // dispara clima/logo/cor de marca) mas não se importam com o valor exato.
    getSetting.mockResolvedValue({ success: false });
    getBrandConfig.mockResolvedValue({ logoUrl: null });
    resolveRegionWeather.mockResolvedValue(null);
    // Sem vínculo nenhum = agenda não aparece em nenhuma saída (modelo opt-in, ver schema) — os
    // testes que precisam de agenda na rotação sobrescrevem com o vínculo explícito pro outputId
    // usado no teste.
    findAllOutputAgendaLinks.mockResolvedValue([]);
    // Sem programação de playlist por horário e sem takeover ativo por padrão — os testes de
    // dayparting/takeover sobrescrevem.
    findPlaylistScheduleForOutput.mockResolvedValue([]);
    findActiveTakeover.mockResolvedValue(null);
    findAgendaEventById.mockResolvedValue(null);
  });

  it("fails when the token does not match any output", async () => {
    findOutputByToken.mockResolvedValue(null);

    const { getOutputState } = await import("./service");
    const result = await getOutputState({ token: "missing" });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.code).toBe("broadcast.get-output-state.not_found");
  });

  it("returns an empty scene/layers when the output has no current scene", async () => {
    findOutputByToken.mockResolvedValue({
      id: "o1",
      drawerOpen: false,
      footerOpen: false,
      offline: false,
      tickerEnabled: false,
      agendaOpenSeconds: null,
      agendaPauseSeconds: null,
      currentSceneId: null,
    });

    const { getOutputState } = await import("./service");
    const result = await getOutputState({ token: "tok-1" });

    expect(result).toEqual({
      success: true,
      data: {
        outputId: "o1",
        drawerOpen: false,
        footerOpen: false,
        offline: false,
        tickerEnabled: false,
        hasPlayableContent: false,
        fallbackUrl: null,
        takeoverMessage: null,
        takeoverMediaUrl: null,
        takeoverExpiresAt: null,
        liveStream: null,
        scene: null,
        layers: [],
        playlistItemsByPlaylistId: {},
        playlistSlideshowByPlaylistId: {},
        resolvedAssetUrlByLayerId: {},
        regionWeather: null,
        regionNews: [],
        agendaRotation: [],
        activeAlertMessage: null,
        activeAlertExpiresAt: null,
        brandLogoUrl: null,
        brandColor: "#111",
        agendaAnimationStyle: "fade",
        agendaViewSize: "grande",
        timeZone: "America/Sao_Paulo",
        agendaOpenSeconds: null,
        agendaPauseSeconds: null,
        sync: null,
      },
    });
    expect(findSceneById).not.toHaveBeenCalled();
    expect(resolveRegionWeather).not.toHaveBeenCalled();
    expect(resolveBroadcastNews).not.toHaveBeenCalled();
    expect(findAllAgendas).not.toHaveBeenCalled();
    expect(findActiveAlert).not.toHaveBeenCalled();
    expect(getBrandConfig).not.toHaveBeenCalled();
    expect(findLiveStreamById).not.toHaveBeenCalled();
  });

  it("exposes the live stream the output points to, with the screen's caption option", async () => {
    findOutputByToken.mockResolvedValue({ id: "o1", currentSceneId: null, liveStreamId: "ls-1", liveStreamCaptions: true });
    findLiveStreamById.mockResolvedValue({ videoId: "dQw4w9WgXcQ", title: "Culto ao vivo" });

    const { getOutputState } = await import("./service");
    const result = await getOutputState({ token: "tok-1" });

    expect(findLiveStreamById).toHaveBeenCalledWith("ls-1");
    expect(result.success && result.data.liveStream).toEqual({ videoId: "dQw4w9WgXcQ", title: "Culto ao vivo", captions: true });
  });

  it("classifies local playlist items as video or image by extension, and resolves asset URLs for image layers", async () => {
    findOutputByToken.mockResolvedValue({ id: "o1", drawerOpen: true, currentSceneId: "s1" });
    findSceneById.mockResolvedValue({ id: "s1", name: "Abertura" });
    findLayersBySceneId.mockResolvedValue([
      { id: "l1", type: "video", config: { playlistId: "p1" } },
      { id: "l2", type: "image", config: { mediaAssetId: "asset-1" } },
      { id: "l3", type: "text", config: { text: "Bem-vindo" } },
    ]);
    findVisiblePlaylistItemsByPlaylistId.mockResolvedValue([
      { id: "item-1", order: 0, sourceType: "local", relativePath: "clips/intro.mp4", mediaAssetId: null, url: null, durationSeconds: null, withAudio: true },
      { id: "item-2", order: 1, sourceType: "local", relativePath: "clips/slide.jpg", mediaAssetId: null, url: null, durationSeconds: null, withAudio: false },
    ]);
    getMediaAsset.mockResolvedValue({ success: true, data: { id: "asset-1", url: "https://blob.example/logo.png" } });

    const { getOutputState } = await import("./service");
    const result = await getOutputState({ token: "tok-1" });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.playlistItemsByPlaylistId).toEqual({
      p1: [
        { id: "item-1", order: 0, kind: "video", label: "intro.mp4", durationSeconds: null, url: null, withAudio: true, event: null },
        { id: "item-2", order: 1, kind: "image", label: "slide.jpg", durationSeconds: 15, url: null, withAudio: false, event: null },
      ],
    });
    expect(result.data.resolvedAssetUrlByLayerId).toEqual({ l2: "https://blob.example/logo.png" });
  });

  it("treats an images-only playlist as playable content (slideshow), but webpage/news-only still is not", async () => {
    findOutputByToken.mockResolvedValue({ id: "o1", drawerOpen: false, currentSceneId: "s1" });
    findSceneById.mockResolvedValue({ id: "s1", name: "Principal" });
    findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "video", config: { playlistId: "p1" } }]);
    findVisiblePlaylistItemsByPlaylistId.mockResolvedValue([
      { id: "item-1", order: 0, sourceType: "local", relativePath: "a.jpg", mediaAssetId: null, url: null, durationSeconds: 8, withAudio: false },
      { id: "item-2", order: 1, sourceType: "local", relativePath: "b.png", mediaAssetId: null, url: null, durationSeconds: null, withAudio: false },
    ]);

    const { getOutputState } = await import("./service");
    const images = await getOutputState({ token: "tok-1" });
    expect(images.success && images.data.hasPlayableContent).toBe(true);

    findVisiblePlaylistItemsByPlaylistId.mockResolvedValue([
      { id: "item-3", order: 0, sourceType: "webpage", relativePath: null, mediaAssetId: null, url: "/cursos", durationSeconds: null, withAudio: false },
    ]);
    const webpageOnly = await getOutputState({ token: "tok-1" });
    expect(webpageOnly.success && webpageOnly.data.hasPlayableContent).toBe(false);
  });

  it("returns the normalized slideshow style per playlist (padrão quando a linha some ou tem lixo)", async () => {
    findOutputByToken.mockResolvedValue({ id: "o1", drawerOpen: false, currentSceneId: "s1" });
    findSceneById.mockResolvedValue({ id: "s1", name: "Principal" });
    findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "video", config: { playlistId: "p1" } }]);
    findVisiblePlaylistItemsByPlaylistId.mockResolvedValue([]);
    findPlaylistSlideshowRow.mockResolvedValue({
      slideshowMotion: "pan-left",
      slideshowMotionStrength: "soft",
      slideshowTransition: "wipe",
      slideshowTransitionMs: 900,
    });

    const { getOutputState } = await import("./service");
    const styled = await getOutputState({ token: "tok-1" });
    expect(styled.success && styled.data.playlistSlideshowByPlaylistId).toEqual({
      p1: { motion: "pan-left", motionStrength: "soft", transition: "wipe", transitionMs: 900, imageSeconds: null, shuffle: false },
    });

    findPlaylistSlideshowRow.mockResolvedValue({
      slideshowMotion: "spin",
      slideshowMotionStrength: "soft",
      slideshowTransition: "none",
      slideshowTransitionMs: 99999,
    });
    const garbage = await getOutputState({ token: "tok-1" });
    expect(garbage.success && garbage.data.playlistSlideshowByPlaylistId.p1).toEqual({
      motion: "none",
      motionStrength: "soft",
      transition: "none",
      transitionMs: 3000,
      imageSeconds: null,
      shuffle: false,
    });
  });

  // v1.12 — tempo de cada imagem definido na playlist vale por cima do tempo do item; vídeo não muda.
  it("applies the playlist image time to every image item, over the item's own time", async () => {
    findOutputByToken.mockResolvedValue({ id: "o1", drawerOpen: false, currentSceneId: "s1" });
    findSceneById.mockResolvedValue({ id: "s1", name: "Principal" });
    findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "video", config: { playlistId: "p1" } }]);
    findVisiblePlaylistItemsByPlaylistId.mockResolvedValue([
      { id: "img-1", order: 0, sourceType: "local", relativePath: "images/a.jpg", mediaAssetId: null, url: null, durationSeconds: 30, withAudio: false },
      { id: "img-2", order: 1, sourceType: "local", relativePath: "images/b.png", mediaAssetId: null, url: null, durationSeconds: null, withAudio: false },
      { id: "vid-1", order: 2, sourceType: "local", relativePath: "videos/c.mp4", mediaAssetId: null, url: null, durationSeconds: null, withAudio: false },
    ]);
    findPlaylistSlideshowRow.mockResolvedValue({
      slideshowMotion: "none",
      slideshowMotionStrength: "medium",
      slideshowTransition: "fade",
      slideshowTransitionMs: 700,
      slideshowImageSeconds: 8,
      slideshowShuffle: false,
    });

    const { getOutputState } = await import("./service");
    const result = await getOutputState({ token: "tok-1" });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.playlistItemsByPlaylistId.p1.map((item) => [item.id, item.durationSeconds])).toEqual([
      ["img-1", 8],
      ["img-2", 8],
      ["vid-1", null],
    ]);
    // Só as imagens locais vão pro pré-aquecimento do cache (vídeo não).
    const warmed = warmImageVariants.mock.calls.flatMap(([entries]) => entries as Array<{ absolutePath: string; contentType: string }>);
    expect(warmed.map((entry) => path.basename(entry.absolutePath)).sort()).toEqual(["a.jpg", "b.png"]);
    expect(warmed.every((entry) => entry.contentType.startsWith("image/"))).toBe(true);
  });

  it("defaults webpage items to 60s and news items to 30s when no duration is set", async () => {
    findOutputByToken.mockResolvedValue({ id: "o1", drawerOpen: false, currentSceneId: "s1" });
    findSceneById.mockResolvedValue({ id: "s1", name: "Principal" });
    findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "video", config: { playlistId: "p1" } }]);
    findVisiblePlaylistItemsByPlaylistId.mockResolvedValue([
      { id: "item-1", order: 0, sourceType: "webpage", relativePath: null, mediaAssetId: null, url: "/cursos", durationSeconds: null, withAudio: true },
      { id: "item-2", order: 1, sourceType: "news", relativePath: null, mediaAssetId: null, url: null, durationSeconds: null, withAudio: false },
    ]);
    resolveBroadcastNews.mockResolvedValue([]);

    const { getOutputState } = await import("./service");
    const result = await getOutputState({ token: "tok-1" });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.playlistItemsByPlaylistId.p1).toEqual([
      { id: "item-1", order: 0, kind: "webpage", label: "/cursos", durationSeconds: 60, url: "/cursos", withAudio: true, event: null },
      { id: "item-2", order: 1, kind: "news", label: "Notícias", durationSeconds: 30, url: null, withAudio: false, event: null },
    ]);
  });

  it("resolves news when a playlist item classifies as news, even without a dedicated news layer", async () => {
    findOutputByToken.mockResolvedValue({ id: "o1", drawerOpen: false, currentSceneId: "s1" });
    findSceneById.mockResolvedValue({ id: "s1", name: "Principal" });
    findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "video", config: { playlistId: "p1" } }]);
    findVisiblePlaylistItemsByPlaylistId.mockResolvedValue([
      { id: "item-1", order: 0, sourceType: "news", relativePath: null, mediaAssetId: null, url: null, durationSeconds: null },
    ]);
    resolveBroadcastNews.mockResolvedValue([{ title: "Notícia", description: null, link: "https://example.com", imageUrl: null, sourceName: null }]);

    const { getOutputState } = await import("./service");
    const result = await getOutputState({ token: "tok-1" });

    expect(resolveBroadcastNews).toHaveBeenCalledTimes(1);
    expect(result.success && result.data.regionNews).toHaveLength(1);
  });

  it("groups upcoming events by agenda, drops agendas with no upcoming events, and resolves the brand logo (fallback for agendas without their own)", async () => {
    findOutputByToken.mockResolvedValue({ id: "o1", drawerOpen: true, currentSceneId: "s1" });
    findSceneById.mockResolvedValue({ id: "s1", name: "Painel" });
    findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "agenda", config: {} }]);
    findAllAgendas.mockResolvedValue([
      { id: "a1", name: "Semanal", displaySeconds: 20, order: 0, backgroundColor: null, logoMediaAssetId: null },
      { id: "a2", name: "Mensal", displaySeconds: 30, order: 1, backgroundColor: "#1a1a2e", logoMediaAssetId: null },
    ]);
    findAllUpcomingAgendaEvents.mockResolvedValue([
      { id: "e1", agendaId: "a1", title: "Reunião", startAt: new Date(), coverMediaAssetId: null, extraDates: [] },
    ]);
    findAllOutputAgendaLinks.mockResolvedValue([{ outputId: "o1", agendaId: "a1" }]);
    getBrandConfig.mockResolvedValue({ logoUrl: "https://example.com/logo.png" });

    const { getOutputState } = await import("./service");
    const result = await getOutputState({ token: "tok-1" });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.agendaRotation).toEqual([
      {
        agenda: { id: "a1", name: "Semanal", displaySeconds: 20, order: 0, backgroundColor: null, logoMediaAssetId: null },
        events: [
          {
            id: "e1",
            agendaId: "a1",
            title: "Reunião",
            startAt: expect.any(Date),
            endAt: null,
            coverMediaAssetId: null,
            extraDates: [],
            coverUrl: null,
          },
        ],
        logoUrl: null,
      },
    ]);
    expect(result.data.brandLogoUrl).toBe("https://example.com/logo.png");
    expect(getBrandConfig).toHaveBeenCalledWith("png");
    // Relógio/clima saíram da coluna de agenda pra barra inferior da camada "video" — uma cena só
    // com "agenda" não deve mais disparar clima nenhum.
    expect(resolveRegionWeather).not.toHaveBeenCalled();
  });

  it("keeps a weekly recurring event even when its startAt anchor is in the past, and sends the client its next occurrence instead of the raw anchor", async () => {
    findOutputByToken.mockResolvedValue({ id: "o1", drawerOpen: true, currentSceneId: "s1" });
    findSceneById.mockResolvedValue({ id: "s1", name: "Painel" });
    findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "agenda", config: {} }]);
    findAllAgendas.mockResolvedValue([
      { id: "a1", name: "Semanal", displaySeconds: 20, order: 0, backgroundColor: null, logoMediaAssetId: null },
    ]);
    // Âncora de meses atrás — findAllUpcomingAgendaEvents já filtra "startAt >= agora OU
    // recurring", então o mock aqui simula exatamente isso: a query devolveu o evento mesmo com
    // startAt no passado, por ser recurring=true.
    const oldAnchor = new Date(Date.now() - 1000 * 60 * 60 * 24 * 90);
    findAllUpcomingAgendaEvents.mockResolvedValue([
      { id: "e1", agendaId: "a1", title: "Reunião semanal", startAt: oldAnchor, recurring: true, coverMediaAssetId: null },
    ]);
    findAllOutputAgendaLinks.mockResolvedValue([{ outputId: "o1", agendaId: "a1" }]);

    const { getOutputState } = await import("./service");
    const result = await getOutputState({ token: "tok-1" });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.agendaRotation).toHaveLength(1);
    const [event] = result.data.agendaRotation[0].events;
    expect(event.id).toBe("e1");
    // A data mandada pro client não é a âncora crua — é a próxima ocorrência, sempre >= agora.
    expect(event.startAt.getTime()).toBeGreaterThan(Date.now());
    expect(event.startAt.getDay()).toBe(oldAnchor.getDay());
  });

  it("passes a one-off event's extra dates through to the client untouched", async () => {
    findOutputByToken.mockResolvedValue({ id: "o1", drawerOpen: true, currentSceneId: "s1" });
    findSceneById.mockResolvedValue({ id: "s1", name: "Painel" });
    findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "agenda", config: {} }]);
    findAllAgendas.mockResolvedValue([
      { id: "a1", name: "Semanal", displaySeconds: 20, order: 0, backgroundColor: null, logoMediaAssetId: null },
    ]);
    const primary = new Date("2026-09-10T14:00:00Z");
    const extra = { id: "d1", startAt: new Date("2026-09-15T14:00:00Z"), endAt: new Date("2026-09-15T16:00:00Z") };
    findAllUpcomingAgendaEvents.mockResolvedValue([
      { id: "e1", agendaId: "a1", title: "Evento em dois dias", startAt: primary, endAt: null, recurring: false, coverMediaAssetId: null, extraDates: [extra] },
    ]);
    findAllOutputAgendaLinks.mockResolvedValue([{ outputId: "o1", agendaId: "a1" }]);

    const { getOutputState } = await import("./service");
    const result = await getOutputState({ token: "tok-1" });

    expect(result.success).toBe(true);
    if (!result.success) return;
    const [event] = result.data.agendaRotation[0].events;
    expect(event.extraDates).toEqual([extra]);
  });

  it("only shows an agenda on an output it's explicitly linked to — excludes agendas linked elsewhere and agendas with no link at all (opt-in model)", async () => {
    findOutputByToken.mockResolvedValue({ id: "o-externa", drawerOpen: true, currentSceneId: "s1" });
    findSceneById.mockResolvedValue({ id: "s1", name: "Painel" });
    findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "agenda", config: {} }]);
    findAllAgendas.mockResolvedValue([
      { id: "a-admin", name: "Administrativo", displaySeconds: 20, order: 0, backgroundColor: null, logoMediaAssetId: null },
      { id: "a-geral", name: "Geral", displaySeconds: 20, order: 1, backgroundColor: null, logoMediaAssetId: null },
      { id: "a-sem-vinculo", name: "Sem vínculo", displaySeconds: 20, order: 2, backgroundColor: null, logoMediaAssetId: null },
    ]);
    findAllUpcomingAgendaEvents.mockResolvedValue([
      { id: "e1", agendaId: "a-admin", title: "Reunião interna", startAt: new Date(), coverMediaAssetId: null },
      { id: "e2", agendaId: "a-geral", title: "Evento aberto", startAt: new Date(), coverMediaAssetId: null },
      { id: "e3", agendaId: "a-sem-vinculo", title: "Nunca vinculado", startAt: new Date(), coverMediaAssetId: null },
    ]);
    // "Administrativo" só está vinculada à saída "o-interna" — não aparece em "o-externa".
    // "Geral" está vinculada a "o-externa" — aparece.
    // "Sem vínculo" nunca foi vinculada a saída nenhuma — não aparece em lugar nenhum (achado
    // real reportado pelo usuário quando o modelo ainda era opt-out: desmarcar a única saída
    // vinculada não escondia a agenda, reativava "aparece em todas").
    findAllOutputAgendaLinks.mockResolvedValue([
      { outputId: "o-interna", agendaId: "a-admin" },
      { outputId: "o-externa", agendaId: "a-geral" },
    ]);

    const { getOutputState } = await import("./service");
    const result = await getOutputState({ token: "tok-1" });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.agendaRotation.map((entry) => entry.agenda.id)).toEqual(["a-geral"]);
  });

  it("resolves per-agenda logo and per-event cover images via media assets", async () => {
    findOutputByToken.mockResolvedValue({ id: "o1", drawerOpen: true, currentSceneId: "s1" });
    findSceneById.mockResolvedValue({ id: "s1", name: "Painel" });
    findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "agenda", config: {} }]);
    findAllAgendas.mockResolvedValue([
      { id: "a1", name: "Semanal", displaySeconds: 20, order: 0, backgroundColor: null, logoMediaAssetId: "logo-1" },
    ]);
    findAllUpcomingAgendaEvents.mockResolvedValue([
      { id: "e1", agendaId: "a1", title: "Reunião", startAt: new Date(), coverMediaAssetId: "cover-1" },
    ]);
    findAllOutputAgendaLinks.mockResolvedValue([{ outputId: "o1", agendaId: "a1" }]);
    getMediaAsset.mockImplementation(async ({ id }: { id: string }) => {
      if (id === "logo-1") return { success: true, data: { id, url: "https://example.com/agenda-logo.png" } };
      if (id === "cover-1") return { success: true, data: { id, url: "https://example.com/event-cover.jpg" } };
      return { success: true, data: null };
    });

    const { getOutputState } = await import("./service");
    const result = await getOutputState({ token: "tok-1" });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.agendaRotation[0].logoUrl).toBe("https://example.com/agenda-logo.png");
    expect(result.data.agendaRotation[0].events[0].coverUrl).toBe("https://example.com/event-cover.jpg");
  });

  it("resolves weather, brand logo, and brand color when the output's footer is open (BrandFooterBar needs all three)", async () => {
    findOutputByToken.mockResolvedValue({ id: "o1", drawerOpen: false, footerOpen: true, currentSceneId: "s1" });
    findSceneById.mockResolvedValue({ id: "s1", name: "Principal" });
    findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "video", config: { playlistId: "p1" } }]);
    findVisiblePlaylistItemsByPlaylistId.mockResolvedValue([]);
    resolveRegionWeather.mockResolvedValue({ temperatureC: 18, weatherCode: 2, conditionLabel: "Nublado", emoji: "⛅" });
    getBrandConfig.mockResolvedValue({ logoUrl: "https://example.com/logo.png" });
    getSetting.mockResolvedValue({ success: true, data: { value: "#221100" } });

    const { getOutputState } = await import("./service");
    const result = await getOutputState({ token: "tok-1" });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.regionWeather).toEqual({ temperatureC: 18, weatherCode: 2, conditionLabel: "Nublado", emoji: "⛅" });
    expect(result.data.brandLogoUrl).toBe("https://example.com/logo.png");
    expect(result.data.brandColor).toBe("#221100");
  });

  it("skips weather and brand logo resolution when the output's footer is closed, even with a video layer present", async () => {
    findOutputByToken.mockResolvedValue({ id: "o1", drawerOpen: false, footerOpen: false, currentSceneId: "s1" });
    findSceneById.mockResolvedValue({ id: "s1", name: "Principal" });
    findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "video", config: { playlistId: "p1" } }]);
    findVisiblePlaylistItemsByPlaylistId.mockResolvedValue([]);

    const { getOutputState } = await import("./service");
    const result = await getOutputState({ token: "tok-1" });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.regionWeather).toBeNull();
    expect(result.data.brandLogoUrl).toBeNull();
    expect(resolveRegionWeather).not.toHaveBeenCalled();
    expect(getBrandConfig).not.toHaveBeenCalled();
  });

  it("falls back to the default brand color when the setting is not configured", async () => {
    findOutputByToken.mockResolvedValue({ id: "o1", drawerOpen: false, footerOpen: true, currentSceneId: "s1" });
    findSceneById.mockResolvedValue({ id: "s1", name: "Principal" });
    findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "video", config: { playlistId: "p1" } }]);
    findVisiblePlaylistItemsByPlaylistId.mockResolvedValue([]);

    const { getOutputState } = await import("./service");
    const result = await getOutputState({ token: "tok-1" });

    expect(result.success && result.data.brandColor).toBe("#111");
  });

  it("carries the offline flag through and resolves brand logo + color for the standby screen even with the footer closed", async () => {
    findOutputByToken.mockResolvedValue({ id: "o1", drawerOpen: false, footerOpen: false, offline: true, currentSceneId: "s1" });
    findSceneById.mockResolvedValue({ id: "s1", name: "Principal" });
    findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "video", config: { playlistId: "p1" } }]);
    findVisiblePlaylistItemsByPlaylistId.mockResolvedValue([]);
    getBrandConfig.mockResolvedValue({ logoUrl: "https://example.com/logo.png" });
    getSetting.mockResolvedValue({ success: true, data: { value: "#221100" } });

    const { getOutputState } = await import("./service");
    const result = await getOutputState({ token: "tok-1" });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.offline).toBe(true);
    expect(result.data.brandLogoUrl).toBe("https://example.com/logo.png");
    expect(result.data.brandColor).toBe("#221100");
  });

  it("defaults offline to false and does not resolve brand logo for the standby screen when the output is online with the footer closed", async () => {
    findOutputByToken.mockResolvedValue({ id: "o1", drawerOpen: false, footerOpen: false, offline: false, currentSceneId: "s1" });
    findSceneById.mockResolvedValue({ id: "s1", name: "Principal" });
    findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "video", config: { playlistId: "p1" } }]);
    findVisiblePlaylistItemsByPlaylistId.mockResolvedValue([]);

    const { getOutputState } = await import("./service");
    const result = await getOutputState({ token: "tok-1" });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.offline).toBe(false);
    expect(getBrandConfig).not.toHaveBeenCalled();
  });

  it("skips agenda resolution when the agenda sidebar is closed (drawerOpen=false), even with an agenda layer present", async () => {
    findOutputByToken.mockResolvedValue({ id: "o1", drawerOpen: false, currentSceneId: "s1" });
    findSceneById.mockResolvedValue({ id: "s1", name: "Painel" });
    findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "agenda", config: {} }]);

    const { getOutputState } = await import("./service");
    const result = await getOutputState({ token: "tok-1" });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.agendaRotation).toEqual([]);
    expect(findAllAgendas).not.toHaveBeenCalled();
  });

  it("resolves the active alert message and expiry only when the scene has an alert layer", async () => {
    findOutputByToken.mockResolvedValue({ id: "o1", drawerOpen: false, currentSceneId: "s1" });
    findSceneById.mockResolvedValue({ id: "s1", name: "Painel" });
    findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "alert", config: {} }]);
    const expiresAt = new Date("2026-01-01T12:00:10.000Z");
    findActiveAlert.mockResolvedValue({ message: "Reunião às 15h no auditório", expiresAt });

    const { getOutputState } = await import("./service");
    const result = await getOutputState({ token: "tok-1" });

    expect(result.success && result.data.activeAlertMessage).toBe("Reunião às 15h no auditório");
    expect(result.success && result.data.activeAlertExpiresAt).toBe(expiresAt.toISOString());
  });

  // Backlog item 6: "alertas agendados/recorrentes". Timezone default (sem setting configurado,
  // ver beforeEach) é America/Sao_Paulo (UTC-3, sem horário de verão) — 2026-01-05T12:00:00Z é
  // segunda-feira 09:00 local.
  describe("scheduled alerts (avisos agendados/recorrentes)", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-01-05T12:00:00.000Z"));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("usa o aviso agendado quando não há aviso manual ativo e a janela bate com agora", async () => {
      findOutputByToken.mockResolvedValue({ id: "o1", groupName: null, drawerOpen: false, currentSceneId: "s1" });
      findSceneById.mockResolvedValue({ id: "s1", name: "Painel" });
      findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "alert", config: {} }]);
      findActiveAlert.mockResolvedValue(null);
      findAllEnabledScheduledAlerts.mockResolvedValue([
        {
          id: "sched-1",
          message: "Reunião semanal às 9h",
          target: null,
          activeDays: 1 << 1, // segunda
          activeStartMinute: 8 * 60,
          activeEndMinute: 10 * 60,
          enabled: true,
        },
      ]);

      const { getOutputState } = await import("./service");
      const result = await getOutputState({ token: "tok-1" });

      expect(result.success && result.data.activeAlertMessage).toBe("Reunião semanal às 9h");
    });

    it("um aviso MANUAL ativo vence sobre o agendado", async () => {
      findOutputByToken.mockResolvedValue({ id: "o1", groupName: null, drawerOpen: false, currentSceneId: "s1" });
      findSceneById.mockResolvedValue({ id: "s1", name: "Painel" });
      findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "alert", config: {} }]);
      findActiveAlert.mockResolvedValue({ message: "Aviso manual", expiresAt: new Date("2026-01-05T12:05:00.000Z") });
      findAllEnabledScheduledAlerts.mockResolvedValue([
        { id: "sched-1", message: "Agendado", target: null, activeDays: 1 << 1, activeStartMinute: 8 * 60, activeEndMinute: 10 * 60, enabled: true },
      ]);

      const { getOutputState } = await import("./service");
      const result = await getOutputState({ token: "tok-1" });

      expect(result.success && result.data.activeAlertMessage).toBe("Aviso manual");
    });

    it("ignora um aviso agendado fora da janela de dia/horário", async () => {
      findOutputByToken.mockResolvedValue({ id: "o1", groupName: null, drawerOpen: false, currentSceneId: "s1" });
      findSceneById.mockResolvedValue({ id: "s1", name: "Painel" });
      findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "alert", config: {} }]);
      findActiveAlert.mockResolvedValue(null);
      findAllEnabledScheduledAlerts.mockResolvedValue([
        // Terça-feira, não segunda — "agora" (segunda 09h) não bate.
        { id: "sched-1", message: "Terça", target: null, activeDays: 1 << 2, activeStartMinute: 8 * 60, activeEndMinute: 10 * 60, enabled: true },
      ]);

      const { getOutputState } = await import("./service");
      const result = await getOutputState({ token: "tok-1" });

      expect(result.success && result.data.activeAlertMessage).toBeNull();
    });

    it("ignora um aviso agendado cujo target não bate com esta saída/grupo", async () => {
      findOutputByToken.mockResolvedValue({ id: "o1", groupName: null, drawerOpen: false, currentSceneId: "s1" });
      findSceneById.mockResolvedValue({ id: "s1", name: "Painel" });
      findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "alert", config: {} }]);
      findActiveAlert.mockResolvedValue(null);
      findAllEnabledScheduledAlerts.mockResolvedValue([
        {
          id: "sched-1",
          message: "Só pra outra tela",
          target: "output:o2",
          activeDays: 1 << 1,
          activeStartMinute: 8 * 60,
          activeEndMinute: 10 * 60,
          enabled: true,
        },
      ]);

      const { getOutputState } = await import("./service");
      const result = await getOutputState({ token: "tok-1" });

      expect(result.success && result.data.activeAlertMessage).toBeNull();
    });
  });

  it("skips a media asset that no longer resolves instead of failing the whole state", async () => {
    findOutputByToken.mockResolvedValue({ id: "o1", drawerOpen: false, currentSceneId: "s1" });
    findSceneById.mockResolvedValue({ id: "s1", name: "Abertura" });
    findLayersBySceneId.mockResolvedValue([{ id: "l2", type: "image", config: { mediaAssetId: "gone" } }]);
    getMediaAsset.mockResolvedValue({ success: true, data: null });

    const { getOutputState } = await import("./service");
    const result = await getOutputState({ token: "tok-1" });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.resolvedAssetUrlByLayerId).toEqual({});
  });

  it("does not call the weather/news/agenda/alert resolvers when the scene has none of those layer types", async () => {
    findOutputByToken.mockResolvedValue({ id: "o1", drawerOpen: false, currentSceneId: "s1" });
    findSceneById.mockResolvedValue({ id: "s1", name: "Vídeo" });
    findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "text", config: { text: "Olá" } }]);

    const { getOutputState } = await import("./service");
    await getOutputState({ token: "tok-1" });

    expect(resolveRegionWeather).not.toHaveBeenCalled();
    expect(resolveBroadcastNews).not.toHaveBeenCalled();
    expect(findAllAgendas).not.toHaveBeenCalled();
    expect(findActiveAlert).not.toHaveBeenCalled();
  });

  // Roadmap item 12: cobre 2 saídas DE FATO sincronizando (não só sync:null). O cursor
  // (runtime/sync-cursor.ts) é real aqui, não mockado — é exatamente o estado compartilhado entre
  // saídas que este teste precisa exercitar de verdade.
  describe("sync (reprodução sincronizada entre saídas que tocam a mesma playlist)", () => {
    afterEach(() => {
      delete (globalThis as { __broadcastSyncCursors?: unknown }).__broadcastSyncCursors;
      vi.useRealTimers();
    });

    function mockSharedPlaylistSetup() {
      findOutputByToken.mockImplementation(async (token: string) =>
        token === "tok-a" ? { id: "o-a", drawerOpen: false, currentSceneId: "s1" } : { id: "o-b", drawerOpen: false, currentSceneId: "s1" },
      );
      findSceneById.mockResolvedValue({ id: "s1", name: "Principal" });
      findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "video", config: { playlistId: "shared-playlist" } }]);
      findVisiblePlaylistItemsByPlaylistId.mockResolvedValue([
        {
          id: "item-1",
          order: 0,
          sourceType: "local",
          relativePath: "clips/a.mp4",
          mediaAssetId: null,
          url: null,
          durationSeconds: null,
          withAudio: false,
        },
        {
          id: "item-2",
          order: 1,
          sourceType: "local",
          relativePath: "clips/b.mp4",
          mediaAssetId: null,
          url: null,
          durationSeconds: null,
          withAudio: false,
        },
      ]);
    }

    it("duas saídas tocando a mesma playlist recebem o MESMO cursor de sync (playlistId/itemIndex/itemId/elapsedMs)", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
      mockSharedPlaylistSetup();

      const { getOutputState } = await import("./service");
      const resultA = await getOutputState({ token: "tok-a" });
      vi.advanceTimersByTime(2500); // a saída B pede o estado um pouco depois — mesmo cursor, elapsedMs maior
      const resultB = await getOutputState({ token: "tok-b" });

      expect(resultA.success && resultB.success).toBe(true);
      if (!resultA.success || !resultB.success) return;

      expect(resultA.data.sync).toEqual({ playlistId: "shared-playlist", itemIndex: 0, itemId: "item-1", elapsedMs: 0, perOutput: false });
      // Mesmo item/índice da saída A — o cursor é da PLAYLIST, compartilhado entre as duas saídas
      // que a tocam, não um estado por saída. elapsedMs maior porque B pediu 2,5s depois de A, mas
      // o item começou no mesmo instante pras duas (mesmo startedAtMs no cursor compartilhado).
      expect(resultB.data.sync).toEqual({ playlistId: "shared-playlist", itemIndex: 0, itemId: "item-1", elapsedMs: 2500, perOutput: false });
    });

    it("uma saída sem playlist compartilhada não é afetada pelo cursor de outra playlist", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
      findOutputByToken.mockImplementation(async (token: string) =>
        token === "tok-a"
          ? { id: "o-a", drawerOpen: false, currentSceneId: "s1" }
          : { id: "o-c", drawerOpen: false, currentSceneId: "s2" },
      );
      findSceneById.mockImplementation(async (id: string) => ({ id, name: id }));
      findLayersBySceneId.mockImplementation(async (sceneId: string) => [
        { id: "l1", type: "video", config: { playlistId: sceneId === "s1" ? "shared-playlist" : "solo-playlist" } },
      ]);
      findVisiblePlaylistItemsByPlaylistId.mockImplementation(async (playlistId: string) => [
        {
          id: playlistId === "shared-playlist" ? "item-1" : "item-x",
          order: 0,
          sourceType: "local",
          relativePath: "clips/x.mp4",
          mediaAssetId: null,
          url: null,
          durationSeconds: null,
          withAudio: false,
        },
      ]);

      const { getOutputState } = await import("./service");
      const resultA = await getOutputState({ token: "tok-a" });
      const resultC = await getOutputState({ token: "tok-c" });

      expect(resultA.success && resultC.success).toBe(true);
      if (!resultA.success || !resultC.success) return;
      expect(resultA.data.sync?.playlistId).toBe("shared-playlist");
      expect(resultC.data.sync?.playlistId).toBe("solo-playlist");
      expect(resultA.data.sync?.itemId).not.toBe(resultC.data.sync?.itemId);
    });
  });

  // v1.12 — ordem aleatória por tela: cada tela recebe a própria ordem e o próprio cursor.
  describe("shuffle (ordem aleatória por tela)", () => {
    afterEach(() => {
      delete (globalThis as { __broadcastShuffleCursors?: unknown }).__broadcastShuffleCursors;
      delete (globalThis as { __broadcastSyncCursors?: unknown }).__broadcastSyncCursors;
    });

    it("sends each screen its own shuffled order with a per-output cursor, keeping every item", async () => {
      findOutputByToken.mockImplementation(async (token: string) => ({ id: `o-${token}`, drawerOpen: false, currentSceneId: "s1" }));
      findSceneById.mockResolvedValue({ id: "s1", name: "Principal" });
      findLayersBySceneId.mockResolvedValue([{ id: "l1", type: "video", config: { playlistId: "p-fotos" } }]);
      findVisiblePlaylistItemsByPlaylistId.mockResolvedValue(
        Array.from({ length: 30 }, (_, i) => ({
          id: `img-${i}`,
          order: i,
          sourceType: "local",
          relativePath: `images/formatura/${i}.jpg`,
          mediaAssetId: null,
          url: null,
          durationSeconds: null,
          withAudio: false,
        })),
      );
      findPlaylistSlideshowRow.mockResolvedValue({
        slideshowMotion: "none",
        slideshowMotionStrength: "medium",
        slideshowTransition: "fade",
        slideshowTransitionMs: 700,
        slideshowImageSeconds: 10,
        slideshowShuffle: true,
      });

      const { getOutputState } = await import("./service");
      const a = await getOutputState({ token: "tok-a" });
      const b = await getOutputState({ token: "tok-b" });
      expect(a.success && b.success).toBe(true);
      if (!a.success || !b.success) return;

      const orderA = a.data.playlistItemsByPlaylistId["p-fotos"].map((item) => item.id);
      const orderB = b.data.playlistItemsByPlaylistId["p-fotos"].map((item) => item.id);
      expect([...orderA].sort()).toEqual(Array.from({ length: 30 }, (_, i) => `img-${i}`).sort());
      expect(orderA).not.toEqual(orderB);
      expect(a.data.sync).toMatchObject({ playlistId: "p-fotos", itemIndex: 0, itemId: orderA[0], perOutput: true });
      expect(b.data.sync).toMatchObject({ playlistId: "p-fotos", itemIndex: 0, itemId: orderB[0], perOutput: true });

      // A mesma tela pedindo de novo mantém a ordem dela (não resorteia a cada refresh).
      const again = await getOutputState({ token: "tok-a" });
      expect(again.success && again.data.playlistItemsByPlaylistId["p-fotos"].map((item) => item.id)).toEqual(orderA);
    });
  });
});
