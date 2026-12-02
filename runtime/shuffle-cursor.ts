// Ordem aleatória por tela (v1.12). Mesma pegada de runtime/sync-cursor.ts: estado em memória,
// por processo, sem handler/service/store (infra de runtime).
//
// Quando a playlist tem "Ordem aleatória por tela" ligada, cada TV (token) ganha a SUA ordem
// sorteada e o SEU cursor — chave `${playlistId}|${token}` — em vez do cursor único compartilhado
// pelo grupo. Pedido explícito: uma playlist com 700 fotos em 6 telas, "cada tela toque imagens de
// forma aleatória, não toquem as mesmas fotos". O usuário escolheu sorteio INDEPENDENTE (cada tela
// sorteia entre todas as fotos), aceitando que às vezes duas telas coincidam na mesma foto.
//
// O protocolo com a TV não muda: get-output-state manda os itens já na ordem sorteada desta tela +
// itemIndex/elapsedMs; a TV avisa o fim do item em /sync-advance, que avança só o cursor dela.
// Ao terminar a volta inteira, a ordem é sorteada de novo (sem repetir o último item no início).

type ShuffleCursorEntry = {
  order: string[];
  itemIndex: number;
  itemId: string;
  startedAtMs: number;
};

// Mesmo racional de ADVANCE_DEBOUNCE_MS em sync-cursor.ts: deduplica reports repetidos da MESMA
// TV (ex: onEnded + timer). Aqui só uma TV reporta por cursor, então basta curto.
export const SHUFFLE_ADVANCE_DEBOUNCE_MS = 600;

type ShuffleCursorGlobal = typeof globalThis & {
  __broadcastShuffleCursors?: Map<string, ShuffleCursorEntry>;
};

function getMap(): Map<string, ShuffleCursorEntry> {
  const g = globalThis as ShuffleCursorGlobal;
  if (!g.__broadcastShuffleCursors) g.__broadcastShuffleCursors = new Map();
  return g.__broadcastShuffleCursors;
}

export function shuffleCursorKey(playlistId: string, token: string): string {
  return `${playlistId}|${token}`;
}

// Fisher–Yates. `random` injetável só para teste.
export function shuffleIds(ids: string[], random: () => number = Math.random): string[] {
  const result = [...ids];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// Nova volta: sorteia de novo, mas evita que o item que acabou de tocar seja o primeiro da volta
// seguinte (a TV mostraria a mesma foto duas vezes seguidas).
function reshuffleAvoiding(ids: string[], lastItemId: string, random: () => number): string[] {
  const order = shuffleIds(ids, random);
  if (order.length > 1 && order[0] === lastItemId) {
    [order[0], order[order.length - 1]] = [order[order.length - 1], order[0]];
  }
  return order;
}

// Mantém a ordem sorteada em dia com a playlist atual: some quem saiu, quem entrou vai pro fim da
// volta atual (já embaralhado), sem resortear tudo — senão adicionar uma foto reiniciaria a volta.
function reconcileOrder(order: string[], currentIds: string[], random: () => number): string[] {
  const current = new Set(currentIds);
  const kept = order.filter((id) => current.has(id));
  const keptSet = new Set(kept);
  const added = currentIds.filter((id) => !keptSet.has(id));
  return added.length > 0 ? [...kept, ...shuffleIds(added, random)] : kept;
}

// Fora de sincronia de verdade (v1.12.1) — pedido explícito: "Quero sem sincronia". Ter ordens
// diferentes não basta: as 6 TVs pedem o estado juntas (depois de um restart, por exemplo) e, com o
// mesmo tempo por imagem, trocariam de foto no mesmo instante. Duas defesas:
// 1. fase inicial sorteada: o primeiro item de cada tela já começa "andado" um pedaço aleatório;
// 2. variação por tela: o tempo de cada imagem muda ±SHUFFLE_DURATION_JITTER (estável por
//    tela+item), então mesmo duas telas que comecem perto uma da outra se afastam com o tempo.
export const SHUFFLE_DURATION_JITTER = 0.1;

function stableHash(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

// Fator entre 1-JITTER e 1+JITTER, sempre o mesmo para a mesma tela + item.
export function perOutputDurationFactor(token: string, itemId: string): number {
  const unit = (stableHash(`${token}|${itemId}`) % 10_001) / 10_000; // 0..1
  return 1 - SHUFFLE_DURATION_JITTER + unit * 2 * SHUFFLE_DURATION_JITTER;
}

export type ShuffleCursorView = { order: string[]; itemIndex: number; itemId: string; startedAtMs: number };

// Devolve a ordem sorteada desta tela e onde ela está. Cria na primeira chamada (item 0, agora).
// Se o item atual saiu da playlist, segue da mesma posição (clampada) com relógio novo — mesmo
// racional de resolveSyncCursor.
// initialPhaseMs: só na criação — quanto do primeiro item já conta como "passado" (fase sorteada,
// ver SHUFFLE_DURATION_JITTER acima). Recebe o id do primeiro item sorteado.
export function resolveShuffleCursor(
  key: string,
  itemIds: string[],
  random: () => number = Math.random,
  initialPhaseMs: (firstItemId: string) => number = () => 0,
): ShuffleCursorView {
  const map = getMap();
  const existing = map.get(key);

  if (!existing) {
    const order = shuffleIds(itemIds, random);
    const phaseMs = Math.max(0, initialPhaseMs(order[0]));
    const created: ShuffleCursorEntry = { order, itemIndex: 0, itemId: order[0], startedAtMs: Date.now() - phaseMs };
    map.set(key, created);
    return created;
  }

  const order = reconcileOrder(existing.order, itemIds, random);
  const currentPos = order.indexOf(existing.itemId);
  const next: ShuffleCursorEntry =
    currentPos !== -1
      ? { ...existing, order, itemIndex: currentPos }
      : (() => {
          const recoveredIndex = Math.min(existing.itemIndex, order.length - 1);
          return { order, itemIndex: recoveredIndex, itemId: order[recoveredIndex], startedAtMs: Date.now() };
        })();
  map.set(key, next);
  return next;
}

// Avança se `reportedItemId` é o item atual desta tela e passou do debounce. No fim da volta,
// sorteia uma ordem nova. true = avançou.
export function advanceShuffleCursor(
  key: string,
  reportedItemId: string,
  itemIds: string[],
  random: () => number = Math.random,
): boolean {
  const map = getMap();
  const current = map.get(key);
  if (!current || itemIds.length === 0) return false;
  if (current.itemId !== reportedItemId) return false;
  if (Date.now() - current.startedAtMs < SHUFFLE_ADVANCE_DEBOUNCE_MS) return false;

  let order = reconcileOrder(current.order, itemIds, random);
  const currentPos = order.indexOf(current.itemId);
  let nextPos = currentPos === -1 ? Math.min(current.itemIndex, order.length - 1) : currentPos + 1;
  if (nextPos >= order.length) {
    order = reshuffleAvoiding(itemIds, current.itemId, random);
    nextPos = 0;
  }
  map.set(key, { order, itemIndex: nextPos, itemId: order[nextPos], startedAtMs: Date.now() });
  return true;
}

// Só para teste.
export function resetShuffleCursorsForTest(): void {
  getMap().clear();
}
