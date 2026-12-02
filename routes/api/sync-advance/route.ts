import { NextResponse } from "next/server";
import { isPluginActive } from "@venore/plugin-sdk";
import { publishOutputEvent } from "../../../runtime/output-bus";
import { checkRateLimit } from "../../../runtime/rate-limit";
import { advanceSyncCursor } from "../../../runtime/sync-cursor";
import { advanceShuffleCursor, shuffleCursorKey } from "../../../runtime/shuffle-cursor";
import { findAllOutputTokens } from "../../../shared/output-tokens";
import { getOutputState } from "../../../index";

// 60 por 10s: bem acima da cadência normal (cada report cai no ADVANCE_DEBOUNCE_MS de 600ms de
// sync-cursor.ts de qualquer forma — este teto é pra quando o token vaza e alguém floda a rota
// direto, sem nem esperar o item acabar de verdade).
const RATE_LIMIT = 60;
const RATE_LIMIT_WINDOW_MS = 10_000;

// A TV avisa que chegou ao fim do item atual numa reprodução sincronizada de grupo (v1.8). A
// primeira que reportar avança o cursor da playlist (runtime/sync-cursor.ts); as outras caem no
// debounce e são ignoradas. Sem sessão/RBAC — acesso por token, mesmo racional de beacon/state.
//
// Reusa getOutputState pra saber a playlist sincronizada e a ordem dos itens (o estado já resolve
// tudo isso, inclusive se este grupo é sincronizado — `sync` só vem preenchido nesse caso).
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  if (!(await isPluginActive("broadcast"))) {
    return NextResponse.json({ error: "O plugin Broadcast Studio está desabilitado." }, { status: 404 });
  }

  const { token } = await params;

  if (!checkRateLimit(`sync-advance:${token}`, RATE_LIMIT, RATE_LIMIT_WINDOW_MS)) {
    return new NextResponse(null, { status: 429 });
  }

  let body: { itemId?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Corpo inválido." }, { status: 400 });
  }
  const reportedItemId = typeof body.itemId === "string" ? body.itemId : "";
  if (!reportedItemId) return new NextResponse(null, { status: 204 });

  const state = await getOutputState({ token });
  if (!state.success || !state.data.sync) return new NextResponse(null, { status: 204 });

  const { playlistId, perOutput } = state.data.sync;
  const orderedIds = (state.data.playlistItemsByPlaylistId[playlistId] ?? []).map((item) => item.id);

  // Ordem aleatória por tela (v1.12): avança só o cursor DESTA tela e só ela é avisada.
  if (perOutput) {
    if (advanceShuffleCursor(shuffleCursorKey(playlistId, token), reportedItemId, orderedIds)) {
      publishOutputEvent(token, { type: "sync-changed" });
    }
    return new NextResponse(null, { status: 204 });
  }

  const advanced = advanceSyncCursor(playlistId, reportedItemId, orderedIds);

  if (advanced) {
    // Empurra pra todas as telas rebuscarem o estado — as sincronizadas pulam pro item novo, as
    // demais ignoram (o `sync` delas é null). Mesmo padrão de alert-changed.
    for (const outputToken of await findAllOutputTokens()) {
      publishOutputEvent(outputToken, { type: "sync-changed" });
    }
  }

  return new NextResponse(null, { status: 204 });
}
