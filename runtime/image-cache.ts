import { createHash } from "node:crypto";
import { mkdir, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";

// Cache de imagens para a TV (v1.13). Infra de runtime (mesma pegada de runtime/video-stream.ts):
// sem handler/service/store, só arquivo entrando e arquivo saindo.
//
// Por que existe (pedido explícito: "Algumas fotos demoraram para carregar, vamos precisar criar
// um sistema de cache"; e o Mini PC das telas do meio travando): a TV recebia a foto ORIGINAL da
// câmera (4000px+, vários MB) e a desenhava duas vezes — nítida e, no fundo do letterbox, com
// blur(24px) em tela cheia — com o movimento (Ken Burns) por cima. Decodificar e borrar isso numa
// iGPU de mini PC trava a página. Agora a rota de stream entrega:
//   - "display": a foto reduzida para caber em DISPLAY_MAX_PX (tela Full HD), WebP 82;
//   - "blur": uma miniatura de BLUR_WIDTH_PX já borrada e escurecida — a TV só estica, sem filtro CSS.
// O original nunca é tocado. A cópia vai para um diretório de cache em disco (fora de public/),
// com o nome derivado de caminho + tamanho + mtime + variante: trocar o arquivo por outro com o
// mesmo nome gera uma cópia nova sozinho, sem precisar invalidar nada.
//
// sharp é OPCIONAL (peerDependency opcional, o Next já instala): sem ele, ou se a conversão falhar
// (arquivo corrompido, formato que o sharp não lê), quem chama recebe null e serve o original —
// cache é otimização, nunca pode tirar a foto da tela.

export type ImageVariant = "display" | "blur";

export const DISPLAY_MAX_PX = 1920;
export const BLUR_WIDTH_PX = 96;
const DISPLAY_QUALITY = 82;
const BLUR_QUALITY = 60;
export const IMAGE_VARIANT_CONTENT_TYPE = "image/webp";

// Formatos que valem a pena reduzir. GIF fica de fora (animado — reencodar perderia a animação);
// SVG é vetor.
const RESIZABLE_CONTENT_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/avif", "image/tiff"]);

export function isResizableImage(contentType: string): boolean {
  return RESIZABLE_CONTENT_TYPES.has(contentType);
}

export function parseImageVariant(value: string | null): ImageVariant | null {
  return value === "display" || value === "blur" ? value : null;
}

// BROADCAST_IMAGE_CACHE_DIR sobrescreve; padrão `.next/cache/broadcast-images` na pasta do app (o
// WorkingDirectory do serviço): já ignorado pelo git do core, e o `next build` preserva
// `.next/cache` entre builds — atualizar o app não joga o cache fora. Fora de public/ de propósito:
// não é servido estático, e o scan de pasta das playlists nunca vê as cópias. Apagar a pasta é
// seguro a qualquer momento (as cópias são refeitas sob demanda).
export function imageCacheDir(): string {
  const configured = process.env.BROADCAST_IMAGE_CACHE_DIR?.trim();
  return configured ? path.resolve(configured) : path.join(process.cwd(), ".next", "cache", "broadcast-images");
}

export function imageCacheKey(absolutePath: string, size: number, mtimeMs: number, variant: ImageVariant): string {
  return createHash("sha1").update(`${absolutePath}|${size}|${Math.round(mtimeMs)}|${variant}|v1`).digest("hex");
}

type SharpFactory = typeof import("sharp").default;
let sharpPromise: Promise<SharpFactory | null> | null = null;

function loadSharp(): Promise<SharpFactory | null> {
  if (!sharpPromise) {
    sharpPromise = import("sharp").then((mod) => mod.default).catch(() => null);
  }
  return sharpPromise;
}

// Só para teste: força "sharp indisponível" ou injeta um falso.
export function setSharpForTest(factory: SharpFactory | null): void {
  sharpPromise = Promise.resolve(factory);
}

// 6 TVs pedindo a mesma foto ao mesmo tempo geram UMA conversão: as outras esperam a mesma promise.
const inFlight = new Map<string, Promise<string | null>>();

async function fileExists(filePath: string): Promise<boolean> {
  try {
    return (await stat(filePath)).isFile();
  } catch {
    return false;
  }
}

async function generate(sharp: SharpFactory, sourcePath: string, targetPath: string, variant: ImageVariant): Promise<void> {
  await mkdir(path.dirname(targetPath), { recursive: true });
  // Escreve num temporário e renomeia: uma TV nunca lê um arquivo pela metade, e uma conversão
  // interrompida (restart do serviço) não deixa lixo com o nome final.
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  try {
    // rotate() sem argumento aplica a orientação EXIF (foto de celular deitada vira em pé) antes
    // de reduzir — a cópia sai sem EXIF, então a TV não precisa saber girar.
    const pipeline = sharp(sourcePath, { failOn: "none" }).rotate();
    if (variant === "display") {
      await pipeline
        .resize({ width: DISPLAY_MAX_PX, height: DISPLAY_MAX_PX, fit: "inside", withoutEnlargement: true })
        .webp({ quality: DISPLAY_QUALITY })
        .toFile(tmpPath);
    } else {
      // Borrado e escurecido no servidor (o mesmo visual do antigo blur(24px) brightness(0.6) em
      // CSS): a TV só estica a miniatura, sem filtro em tela cheia.
      await pipeline
        .resize({ width: BLUR_WIDTH_PX, withoutEnlargement: true })
        .blur(3)
        .modulate({ brightness: 0.6 })
        .webp({ quality: BLUR_QUALITY })
        .toFile(tmpPath);
    }
    await rename(tmpPath, targetPath);
  } catch (error) {
    await unlink(tmpPath).catch(() => {});
    throw error;
  }
}

// Caminho da cópia em cache (gerando se ainda não existe), ou null quando não dá — quem chama
// serve o original. Nunca lança.
export async function resolveCachedImageVariant(input: {
  absolutePath: string;
  contentType: string;
  size: number;
  mtimeMs: number;
  variant: ImageVariant;
}): Promise<string | null> {
  if (!isResizableImage(input.contentType)) return null;
  const sharp = await loadSharp();
  if (!sharp) return null;

  const key = imageCacheKey(input.absolutePath, input.size, input.mtimeMs, input.variant);
  // Subpasta pelos 2 primeiros caracteres: 700+ fotos × 2 variantes não ficam numa pasta só.
  const targetPath = path.join(imageCacheDir(), key.slice(0, 2), `${key}.webp`);
  if (await fileExists(targetPath)) return targetPath;

  const pending = inFlight.get(key);
  if (pending) return pending;

  const job = generate(sharp, input.absolutePath, targetPath, input.variant)
    .then(() => targetPath)
    .catch(() => null)
    .finally(() => inFlight.delete(key));
  inFlight.set(key, job);
  return job;
}

// ETag fraco a partir de tamanho + mtime (+ variante): muda sozinho quando o arquivo é trocado.
export function imageEtag(size: number, mtimeMs: number, variant: ImageVariant | null): string {
  return `W/"${size.toString(36)}-${Math.round(mtimeMs).toString(36)}${variant ? `-${variant}` : ""}"`;
}

// A TV pode guardar 1 dia sem perguntar e, depois, revalidar com If-None-Match (304, sem corpo).
// Foto trocada no mesmo nome aparece em até 1 dia — ou na hora, recarregando a TV.
export const IMAGE_CACHE_CONTROL = "public, max-age=86400, stale-while-revalidate=604800";

export function etagMatches(ifNoneMatch: string | null, etag: string): boolean {
  if (!ifNoneMatch) return false;
  return ifNoneMatch
    .split(",")
    .map((value) => value.trim())
    .some((value) => value === "*" || value === etag || value.replace(/^W\//, "") === etag.replace(/^W\//, ""));
}
