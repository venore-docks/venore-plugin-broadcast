"use client";

import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
// Importa direto de shared/, nunca do barrel (@/plugins/broadcast) — "use client", mesmo racional de
// layer-renderer.tsx.
import {
  buildSlideMotion,
  resolveConcreteTransition,
  slideMotionDurationMs,
  type BroadcastPlaylistSlideshow,
  type SlideshowConcreteTransition,
} from "../../shared/slideshow";
import { FreezeContext } from "./now-playing-context";

// Slideshow de imagens de uma playlist (v1.10) — movimento (estilo Ken Burns) + transição entre
// imagens. Os @keyframes usados aqui (broadcast-slide-*) moram no <style> único do canvas, em
// output-canvas.tsx. Usado por PlaylistLayer (layer-renderer.tsx) quando o slide atual é imagem.

// Fim da animação do slide que sai: margem além de transitionMs pra a animação CSS terminar de
// pintar antes de o nó ser removido (sem isso o último frame podia "piscar").
const SLIDE_LEAVE_CLEANUP_MARGIN_MS = 80;

export type ImageSlideInfo = { key: string; itemId: string; durationSeconds: number };

// Cópias do cache de imagens (v1.13, runtime/image-cache.ts): "display" = foto reduzida pra tela,
// "blur" = miniatura já borrada e escurecida pro fundo do letterbox. Sem sharp no servidor, a rota
// devolve o original nas duas — a TV não precisa saber.
export function imageStreamUrl(itemId: string, variant: "display" | "blur"): string {
  return `/api/broadcast/stream/${itemId}?v=${variant}`;
}

// Tamanho natural das fotos já carregadas nesta TV (itemId → largura/altura). Serve pra saber, ANTES
// de mostrar, se a foto é retrato (v1.13): o pré-carregamento da próxima foto preenche isto, então
// na troca ela já entra com o enquadramento certo.
const knownImageSizes = new Map<string, { width: number; height: number }>();

function rememberImageSize(itemId: string, image: HTMLImageElement): boolean | null {
  if (!image.naturalWidth || !image.naturalHeight) return null;
  knownImageSizes.set(itemId, { width: image.naturalWidth, height: image.naturalHeight });
  return image.naturalHeight > image.naturalWidth;
}

function isKnownPortrait(itemId: string): boolean {
  const size = knownImageSizes.get(itemId);
  return size ? size.height > size.width : false;
}

// Pré-carrega e decodifica a PRÓXIMA foto enquanto a atual está na tela (v1.13) — antes ela só
// começava a baixar no instante da troca, e algumas "demoravam pra carregar". img.decode() deixa o
// bitmap pronto, então a troca não decodifica nada na hora (era o pico que travava o mini PC).
// O fundo borrado ("blur") vai sempre junto: é minúsculo e a foto em retrato usa ele mesmo com a
// tela no modo "preencher".
function usePreloadImage(itemId: string | null | undefined) {
  useEffect(() => {
    if (!itemId || typeof Image === "undefined") return;
    const images: HTMLImageElement[] = [];
    for (const variant of ["display", "blur"] as const) {
      const image = new Image();
      image.decoding = "async";
      image.src = imageStreamUrl(itemId, variant);
      const decoded = image.decode ? image.decode() : Promise.resolve();
      decoded
        .then(() => {
          if (variant === "display") rememberImageSize(itemId, image);
        })
        .catch(() => {
          // falha de rede/decode no pré-carregamento não importa: o <img> de verdade tenta de novo
        });
      images.push(image);
    }
    return () => {
      // Solta a referência; o arquivo continua no cache HTTP do navegador.
      for (const image of images) image.src = "";
    };
  }, [itemId]);
}

// Uma imagem do slideshow: wrapper (animação de ENTRADA/SAÍDA da transição) > [fundo borrado] +
// <img> (animação de MOVIMENTO, estilo Ken Burns). Dois elementos separados porque os dois
// `transform` não podem coexistir no mesmo nó. Os @keyframes vivem em output-canvas.tsx (<style>
// único do canvas); o movimento lê --kb-from/--kb-to por custom property — engine antiga sem var()
// em @keyframes degrada pra imagem parada, nunca pra tela quebrada.
//
// A imagem que SAI continua montada (mesmo key, mesmo nó DOM) por transitionMs com a animação de
// movimento rodando — por isso slideMotionDurationMs soma a transição à duração de exibição.
// "incoming" (v1.13.1): a foto que vai entrar, montada escondida (opacidade 0, por baixo, movimento
// parado) só pra carregar e decodificar. Quando fica pronta (onReady) a pilha promove ela a
// "current" — mesmo key, mesmo nó DOM, então não baixa nem decodifica de novo.
type SlideLayerRole = "current" | "leaving" | "incoming";

function ImageSlideLayer({
  info,
  role,
  effect,
  transitionMs,
  settings,
  objectFitClassName,
  showBlurFill,
  single,
  paused,
  onReady,
}: {
  info: ImageSlideInfo;
  role: SlideLayerRole;
  effect: SlideshowConcreteTransition | "none";
  transitionMs: number;
  settings: BroadcastPlaylistSlideshow;
  objectFitClassName: string;
  showBlurFill: boolean;
  // Playlist de uma imagem só: o avanço cai de volta nela mesma, então o movimento vai e volta em
  // loop (senão pararia no fim e a imagem ficaria congelada por tempo indeterminado).
  single: boolean;
  paused: boolean;
  // Chamado uma vez, quando a foto já carregou e foi decodificada (ou falhou — aí também, pra
  // não segurar a troca pra sempre).
  onReady?: (info: ImageSlideInfo) => void;
}) {
  // Foto em retrato (v1.13) — pedido explícito: "existem fotos em retrato, hoje o slideshow só dá
  // zoom nelas e corta a foto (...) corte e zoom no nariz da pessoa". Retrato aparece SEMPRE
  // inteira (object-contain) com o fundo borrado nas laterais, mesmo com a tela em "preencher"
  // (object-cover). Paisagem segue o modo da tela. O tamanho vem do pré-carregamento; a primeira
  // foto (não pré-carregada) descobre no onLoad.
  const [portrait, setPortrait] = useState(() => isKnownPortrait(info.itemId));
  const fitClassName = portrait ? "object-contain" : objectFitClassName;
  const blurFill = showBlurFill || portrait;
  const motion = buildSlideMotion(settings.motion, settings.motionStrength, info.itemId);
  const hidden = role === "incoming";
  const playState = paused || hidden ? "paused" : "running";
  const src = imageStreamUrl(info.itemId, "display");

  const imageRef = useRef<HTMLImageElement>(null);
  const readyReportedRef = useRef(false);
  const onReadyRef = useRef(onReady);
  useEffect(() => {
    onReadyRef.current = onReady;
  });

  const reportReady = useCallback(() => {
    if (readyReportedRef.current) return;
    readyReportedRef.current = true;
    onReadyRef.current?.(info);
  }, [info]);

  const handleLoaded = useCallback(
    (image: HTMLImageElement) => {
      const isPortrait = rememberImageSize(info.itemId, image);
      if (isPortrait != null) setPortrait(isPortrait);
      // decode() garante que o bitmap está pronto pra pintar — sem isso o primeiro quadro depois da
      // troca ainda podia sair vazio na iGPU do mini PC.
      const decoded = image.decode ? image.decode() : Promise.resolve();
      decoded.then(reportReady, reportReady);
    },
    [info.itemId, reportReady],
  );

  // Foto que já estava no cache do navegador pode terminar de carregar antes do onLoad existir.
  useEffect(() => {
    const image = imageRef.current;
    if (image?.complete && image.naturalWidth > 0) handleLoaded(image);
  }, [handleLoaded]);

  // Crossfade/zoom/cortina: o slide que sai só fica ABAIXO até ser coberto (sem animação própria).
  // Só o "deslizar" empurra o que sai pra fora.
  const wrapperAnimationName =
    effect === "none" || hidden
      ? undefined
      : role === "current"
        ? `broadcast-slide-enter-${effect}`
        : effect === "slide"
          ? "broadcast-slide-leave-slide"
          : undefined;

  // Propriedades individuais (animationName/Duration/…), NUNCA o atalho `animation`: o atalho
  // reseta animation-play-state, e misturar os dois num re-render (entrada → saída) deixava o
  // "congelar" inconsistente (o React avisa: "don't mix shorthand and non-shorthand").
  const wrapperStyle: React.CSSProperties = {
    zIndex: role === "current" ? 2 : role === "leaving" ? 1 : 0,
    ...(hidden ? { opacity: 0 } : {}),
    ...(wrapperAnimationName
      ? {
          animationName: wrapperAnimationName,
          animationDuration: `${transitionMs}ms`,
          animationTimingFunction: "cubic-bezier(0.4, 0, 0.2, 1)",
          animationFillMode: "both",
          animationPlayState: playState,
        }
      : {}),
  };

  return (
    <div
      className="absolute inset-0 overflow-hidden"
      style={wrapperStyle}
      aria-hidden={hidden || undefined}
    >
      {blurFill && (
        // eslint-disable-next-line @next/next/no-img-element
        // Miniatura já borrada/escurecida no servidor (v1.13): antes era a foto inteira com
        // filter: blur(24px) em tela cheia — o filtro mais caro que dá pra pedir a uma iGPU.
        <img
          src={imageStreamUrl(info.itemId, "blur")}
          alt=""
          aria-hidden
          decoding="async"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
          style={{ transform: "scale(1.1)" }}
        />
      )}
      {/* fonte é a rota de stream do plugin (arquivo local ou Blob), não um asset estático do bundle. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imageRef}
        src={src}
        alt=""
        decoding="async"
        onLoad={(event) => handleLoaded(event.currentTarget)}
        onError={reportReady}
        className={`relative h-full w-full ${fitClassName}`}
        style={
          motion
            ? ({
                "--kb-from": motion.fromTransform,
                "--kb-to": motion.toTransform,
                animationName: "broadcast-slide-motion",
                animationDuration: `${slideMotionDurationMs(info.durationSeconds, transitionMs)}ms`,
                animationTimingFunction: "linear",
                animationFillMode: "both",
                animationIterationCount: single ? "infinite" : 1,
                animationDirection: single ? "alternate" : "normal",
                animationPlayState: playState,
                willChange: "transform",
              } as React.CSSProperties)
            : undefined
        }
      />
    </div>
  );
}

// Teto de espera pela foto nova (v1.13.1): passou disso sem carregar (servidor convertendo, rede
// lenta), troca mesmo assim — melhor uma foto entrando atrasada do que a antiga presa na tela.
export const INCOMING_MAX_WAIT_MS = 6000;

// Pilha do slideshow: a imagem atual por cima + (durante a transição) a anterior por baixo + (até
// carregar) a próxima, escondida. Só existe enquanto o slide atual é uma imagem — vídeo/página/
// notícia não passam por aqui, então a árvore deles (e as invariantes de remount do <video>, ver
// VideoZoneLayer) ficam intactas.
//
// Sem piscar (v1.13.1) — pedido explícito: "essa piscada na tela eu quero evitar". Antes a foto nova
// entrava no instante da troca e, enquanto não carregava/decodificava, a tela ficava preta (com
// transição "none" a antiga já tinha saído; com crossfade, entrava um quadro vazio por cima). Agora
// a nova é montada escondida ("incoming") e a antiga continua na tela até a nova estar pronta; só
// então a transição roda. Com transição "none", vira um corte seco direto pra foto já pintada.
//
// "Ajustar estado durante o render" (setState condicional no corpo, padrão oficial do React pra
// derivar estado de prop) em vez de useEffect: o render que recebe a foto nova já a monta, sem
// esperar um efeito.
export function ImageSlideStack({
  slide,
  settings,
  objectFitClassName,
  showBlurFill,
  single,
  nextImageItemId = null,
}: {
  slide: ImageSlideInfo;
  settings: BroadcastPlaylistSlideshow;
  objectFitClassName: string;
  showBlurFill: boolean;
  single: boolean;
  // Próximo item SE for imagem — pré-carregado enquanto este está na tela.
  nextImageItemId?: string | null;
}) {
  const frozen = useContext(FreezeContext);
  usePreloadImage(nextImageItemId === slide.itemId ? null : nextImageItemId);
  const [shown, setShown] = useState<ImageSlideInfo>(slide);
  const [incoming, setIncoming] = useState<ImageSlideInfo | null>(null);
  const [leaving, setLeaving] = useState<{ info: ImageSlideInfo; effect: SlideshowConcreteTransition | "none" } | null>(null);

  const targetKey = incoming?.key ?? shown.key;
  if (slide.key !== targetKey) {
    // Voltou pra foto que já está na tela (ex: playlist mudou no meio) — descarta a que carregava.
    setIncoming(slide.key === shown.key ? null : slide);
  }

  // Valores atuais pra quem roda fora do render (promote é chamado pela promise de decode).
  const settingsRef = useRef(settings);
  const shownRef = useRef(shown);
  const incomingRef = useRef(incoming);
  // Layout effect: atualiza logo depois do commit, antes de qualquer onLoad/decode da foto nova.
  useLayoutEffect(() => {
    settingsRef.current = settings;
    shownRef.current = shown;
    incomingRef.current = incoming;
  });

  const promote = useCallback((info: ImageSlideInfo) => {
    if (incomingRef.current?.key !== info.key) return;
    const previous = shownRef.current;
    const effect = resolveConcreteTransition(settingsRef.current.transition, info.itemId);
    incomingRef.current = null;
    shownRef.current = info;
    setLeaving(effect === "none" ? null : { info: previous, effect });
    setShown(info);
    setIncoming(null);
  }, []);

  useEffect(() => {
    if (!incoming) return;
    const timeoutId = setTimeout(() => promote(incoming), INCOMING_MAX_WAIT_MS);
    return () => clearTimeout(timeoutId);
  }, [incoming, promote]);

  useEffect(() => {
    if (!leaving) return;
    const timeoutId = setTimeout(() => setLeaving(null), settings.transitionMs + SLIDE_LEAVE_CLEANUP_MARGIN_MS);
    return () => clearTimeout(timeoutId);
  }, [leaving, settings.transitionMs]);

  const shownEffect = resolveConcreteTransition(settings.transition, shown.itemId);

  return (
    <div className="absolute inset-0 overflow-hidden">
      {leaving && leaving.info.key !== shown.key && (
        <ImageSlideLayer
          key={leaving.info.key}
          info={leaving.info}
          role="leaving"
          effect={leaving.effect}
          transitionMs={settings.transitionMs}
          settings={settings}
          objectFitClassName={objectFitClassName}
          showBlurFill={showBlurFill}
          single={false}
          paused={frozen}
        />
      )}
      <ImageSlideLayer
        key={shown.key}
        info={shown}
        role="current"
        effect={shownEffect}
        transitionMs={settings.transitionMs}
        settings={settings}
        objectFitClassName={objectFitClassName}
        showBlurFill={showBlurFill}
        single={single && !incoming}
        paused={frozen}
      />
      {incoming && (
        <ImageSlideLayer
          key={incoming.key}
          info={incoming}
          role="incoming"
          effect="none"
          transitionMs={settings.transitionMs}
          settings={settings}
          objectFitClassName={objectFitClassName}
          showBlurFill={showBlurFill}
          single={false}
          paused={frozen}
          onReady={promote}
        />
      )}
    </div>
  );
}
