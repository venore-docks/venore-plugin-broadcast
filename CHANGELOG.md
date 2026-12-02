# Changelog

Todas as mudanças notáveis do Broadcast Studio (`@venore/plugin-broadcast`), por versão. Formato
livre — este arquivo é pra alguém entender rápido "o que mudou de X pra Y" sem entrar no `git log`;
as tags no GitHub continuam sendo a fonte exata de cada release.

## v1.13.2

- **Ordem aleatória por tela anda sozinha no navegador.** Com fotos de 2s, a TV avisava o servidor a cada troca
  (POST sync-advance → evento SSE → GET do estado inteiro, 700 itens) — em 6 telas isso não fechava a tempo e
  pesava no mini PC. Agora, com "Ordem aleatória em cada tela", o servidor só manda a ordem sorteada desta
  tela; a TV troca de foto pelo próprio relógio e sorteia a ordem de cada volta seguinte ela mesma. As telas
  continuam fora de sincronia (tempo variando ±10% por tela + primeiro item com fração sorteada do tempo).
  Playlists sincronizadas não mudam.
- **Pré-carrega as próximas 4 fotos** (antes só a próxima), atravessando o fim da volta, e mantém até 8 fotos
  decodificadas na memória do navegador.

## v1.13.1

- **Troca de foto sem piscar.** Antes, na troca, a foto nova entrava antes de carregar e decodificar, e a tela
  ficava preta por até ~1s (com transição "corte seco" a antiga já tinha saído). Agora a foto nova é montada
  escondida por baixo e a antiga continua na tela até a nova estar carregada e decodificada; só então a
  transição roda (ou o corte seco, já com a foto pintada). Se a nova não carregar em 6s (servidor ainda
  convertendo, rede lenta) ou der erro, troca mesmo assim, para a antiga não ficar presa na tela.

## v1.13.0

- **Cache de imagens para a TV.** A rota de stream passa a entregar, para fotos, uma cópia reduzida para a
  tela (até 1920px, WebP) em vez do original da câmera, e o fundo do letterbox vira uma miniatura de 96px já
  borrada e escurecida no servidor — a TV não aplica mais `filter: blur(24px)` em tela cheia. As cópias são
  geradas sob demanda com `sharp` (dependência opcional, o Next já instala) e guardadas em
  `.next/cache/broadcast-images` (ou `BROADCAST_IMAGE_CACHE_DIR`); trocar a foto por outra com o mesmo nome
  gera uma cópia nova sozinho. 6 TVs pedindo a mesma foto ao mesmo tempo geram uma conversão só. Sem `sharp`,
  ou se a conversão falhar, a TV recebe o original como antes. O original nunca é alterado.
- **Cabeçalhos de cache nas imagens** (`Cache-Control` de 1 dia + `ETag`, com 304): a TV não baixa de novo a
  mesma foto a cada volta do slideshow. Vídeo não muda.
- **Pré-carregamento da próxima foto.** Enquanto uma imagem está na tela, a próxima (na ordem desta tela) já
  é baixada e decodificada, então a troca não espera rede nem decodificação.
- **Pré-aquecimento e limite de conversões.** Quando uma TV pede a playlist, o servidor começa a converter em
  segundo plano, uma foto por vez, todas as imagens locais dela (a pasta real tinha 775 fotos, PNGs de
  6000x4000 com ~36MB — cerca de 0,7s cada para converter). No máximo 2 conversões rodam ao mesmo tempo, para
  6 TVs pedindo fotos diferentes não derrubarem o servidor.
- **Fotos em retrato aparecem inteiras.** Antes, com a tela em "preencher", a foto em retrato era cortada e o
  movimento dava zoom no meio dela (às vezes no rosto). Agora a foto em retrato aparece sempre inteira, com o
  fundo borrado nas laterais. Paisagem segue o modo da tela. O formato é descoberto no pré-carregamento.

## v1.12.1

- **Ordem aleatória por tela agora também fora de sincronia no tempo.** Na v1.12.0 cada tela tinha a própria
  ordem, mas as telas que pediam o estado juntas (ex.: depois de reiniciar o servidor) trocavam de foto no
  mesmo instante. Agora cada tela começa numa fase sorteada do primeiro item, e o tempo de cada imagem varia
  ±10% por tela (estável para a mesma tela e foto), então as trocas não se alinham com o tempo. A TV conta o
  tempo que falta pelo relógio do servidor, item a item. Vídeo e playlists sincronizadas não mudam.

## v1.12.0

- **Tempo de cada imagem na configuração do slideshow.** Novo campo "Tempo de cada imagem (segundos)" no
  card da playlist → "Slideshow das imagens". Preenchido, vale para todas as imagens da playlist, por cima do
  tempo de cada item. Vazio mantém o comportamento anterior (tempo de cada item, padrão 15s). Vídeo não muda.
- **Ordem aleatória em cada tela.** Nova opção no slideshow da playlist: cada tela que toca a playlist sorteia
  a própria ordem entre todos os itens e troca sozinha, sem sincronizar com as outras telas. Ao fim da volta
  a ordem é sorteada de novo (sem repetir a última foto no começo). Sorteio independente: com muitas fotos é
  raro, mas duas telas podem coincidir na mesma foto. Item novo entra no fim da volta atual sem reiniciar.
  Com a opção desligada, a reprodução sincronizada continua igual.
- **Lista de itens para playlists grandes.** Acima de 30 itens, a lista mostra o total por tipo, ganha busca
  por nome do arquivo/título e monta 50 linhas por vez ("Mostrar mais"). Sem busca, arrastar entre as linhas
  visíveis continua reordenando; com busca ou com ordem aleatória, as linhas ficam fixas. Com o tempo da
  playlist preenchido, a linha da imagem mostra esse tempo.
- Duplicar playlist e exportar/importar pacote levam os dois campos novos (pacote antigo importa sem eles).
- Migration `0022_playlist_slideshow_time_shuffle` (`slideshow_image_seconds`, nulo, 1–3600;
  `slideshow_shuffle`, padrão false).

## v1.11.0

- **"Imagens da pasta" com escolha de subpasta.** O fluxo ganhou o campo "Pasta", com `images/` e cada
  subpasta dela (ex.: `images/formatura`), mostrando quantas imagens cada uma tem. O scan olha só a pasta
  escolhida, **sem descer nas subpastas**: 300 imagens em `images/formatura` não aparecem mais no scan das
  outras playlists, que continuam usando a raiz `images/`. Cada subpasta (inclusive aninhada) é escolhida à parte.
- Mudança de comportamento: escanear a raiz `images/` agora lista só as imagens soltas nela. Itens que já
  estão em playlists e vieram de subpastas continuam tocando normalmente e não aparecem como "sumiu da pasta".
- Pasta oculta (começa com ".") e symlink ficam fora da lista; subpasta com "..", ou fora de `images/`, é recusada.
- Sem migration. O campo "Pasta" só aparece quando `images/` tem pelo menos uma subpasta.

## v1.10.0

- **Playlist só de imagens agora toca (slideshow).** Antes, uma playlist sem nenhum vídeo caía na tela
  "Nenhum conteúdo programado" e a transmissão ficava off. Agora vídeo **ou** imagem bastam pra a tela
  tocar; só página web/notícia/evento em destaque, sozinhos, continuam caindo na espera (ou no
  fallback da tela). Cada imagem fica pelo tempo definido no item (padrão 15s).
- **Estilo do slideshow por playlist** (card da playlist → "Slideshow das imagens"): movimento da imagem
  (zoom in, zoom out, pan esquerda/direita/cima/baixo ou variado), intensidade (suave/médio/forte) e
  transição entre imagens (dissolver, deslizar, zoom + fade, cortina ou variada) com duração de 200 a
  3000 ms (padrão 700). "Variado" escolhe pela imagem, então todas as telas sincronizadas mostram o
  mesmo efeito. Playlists existentes ficam como estavam (sem movimento, corte seco) até alguém ligar.
- Aparência, não conteúdo: salvar o estilo vale na hora, sem passar pela fila de aprovação. As telas
  pegam o estilo novo no próximo refresh de estado (até ~15s). "Congelar" também pausa o movimento.
- Duplicar playlist e exportar/importar pacote levam o estilo junto (pacote antigo sem o campo importa
  com o padrão).
- Migration `0021_playlist_slideshow` (4 colunas `slideshow_*` em `playlists`, com CHECK de valores).


- Agenda ligada ao plugin **Calendários** (dependência opcional): no admin da agenda, o campo "Eventos vindos
  do Calendários" liga a agenda a um setor (ex.: Faculdade Fidelis, Colégio Erasto Gaertner). Os Eventos
  públicos do setor (título, tema, local e horário, cadastrados no Calendários) aparecem no rodízio e no
  ticker das TVs vinculadas, sem digitar duas vezes; os eventos cadastrados direto na agenda deixam de
  entrar no rodízio enquanto ela estiver ligada. Evento de dia inteiro (sem horário) não mostra "00:00".
  Sem o Calendários instalado, o campo some e nada muda.
- Migration `0020_agenda_calendarios` (`agendas.calendarios_sector_slug`, nulo por padrão).

## v1.9.15

- Transmissão ao vivo: autoplay voltou a falhar no Brave depois da v1.9.12 (comandos de legenda
  mandados ao player logo após o load, antes do vídeo começar). Agora a TV faz o handshake da
  IFrame API, só mexe na legenda quando o player avisa que está tocando, e manda `playVideo` se ele
  não tiver começado em 4/8/15s.

## v1.9.14

- Texto do painel "Transmissão ao vivo" corrigido: a opção de legenda fica em Telas → aba
  Disponibilidade (seção Exibição), não numa aba "Exibição".

## v1.9.13

- Legenda da transmissão ao vivo escolhida por tela: novo interruptor "Legenda na transmissão ao
  vivo" no detalhe da tela (aba Disponibilidade, seção Exibição), desligado por padrão. Ligado, a TV força a legenda do
  YouTube (preferência português); desligado, continua desligando à força (v1.9.12). Trocar a opção
  vale na hora, sem recarregar a transmissão. Só aparece legenda se o vídeo/transmissão tiver uma.
- Migration `0019_live_stream_captions` (`outputs.live_stream_captions`, default false).

## v1.9.12

- Transmissão ao vivo: legenda desligada na TV. O embed passa a habilitar a JS API do YouTube e a
  view da TV manda `unloadModule("captions")` ao player (logo após carregar e a cada 30s, porque o
  player religa sozinho). `cc_load_policy=0` sozinho não resolvia — o YouTube só honra o valor 1.

## v1.9.11

- Transmissão ao vivo do YouTube (Dashboard → "Transmissão ao vivo"): cola o link da transmissão
  (`youtube.com/watch?v=…`, `youtube.com/live/…`, `youtu.be/…`), marca as telas (atalhos "Todas" e
  por grupo) e ela entra no lugar da playlist, em tela cheia e com som, até alguém tirar — por tela
  (× no chip) ou em todas ("Encerrar em todas"). Cada TV consome o YouTube direto pelo embed; o
  servidor só valida o link e entrega o id do vídeo. Vence o modo espera e o horário de
  funcionamento; só o comunicado de urgência passa por cima (e a transmissão volta sozinha quando ele
  expira). Link de canal (`@canal/live`) é recusado com explicação, e vídeo privado/removido ou com
  incorporação desativada é barrado antes de ir pras telas (consulta oEmbed, best-effort).
- Som exige o navegador da TV com `--autoplay-policy=no-user-gesture-required`, igual aos vídeos
  "Tocar áudio na TV".
- Migration `0018_live_streams` (tabela `broadcast.live_streams` + `outputs.live_stream_id`).

## v1.9.10

- Aba "Playlists" reaberta para quem tem `broadcast.manage` (acesso pleno) — desde a v1.7 ela só
  existia pra um responsável escopado (`broadcast.playlists.manage` sem `broadcast.manage`), e a
  playlist própria de cada tela passou a ser editada dentro do detalhe dela (aba Conteúdo). Isso
  deixava sem edição possível qualquer playlist compartilhada (tocada por mais de uma tela) ou
  recém-criada: criar/duplicar/apagar playlist só existiam dentro dessa aba, que o admin pleno
  nunca via. Agora ela volta a aparecer pra ele também, como biblioteca completa de playlists.
- Aba Conteúdo de uma tela: quando ela toca uma playlist que não é a sua própria (compartilhada ou
  de outra tela), o card ganhou um link "Editar os itens em Playlists" direto pro card certo (rola
  e destaca na grade) — antes, uma playlist genuinamente compartilhada não tinha link nenhum pra
  editar os itens dali.

## v1.9.9

- Item de playlist "Página Web": restrição a rota interna do domínio desbloqueada temporariamente
  — URL http(s) absoluta volta a ser aceita, pra permitir transmitir a tela de outra instância
  Venore Docks. Reversível (ver comentário em `shared/webpage-url.ts`).

## v1.9.5

- Rate limit nos endpoints públicos por token (sync-advance, output-state, beacon, diagnósticos).
- Indicador de idade do link da TV no admin ("Link gerado há N dias", aviso a partir de 180 dias)
  — sem rotação automática (risco de derrubar uma TV kiosk sem aviso).

## v1.9.4

- Preview de alerta/comunicado de urgência antes de publicar (mini-réplica visual do que vai pra
  TV, com confirmação).
- Busca por grupo na lista de telas (a mesma caixa de busca já existente passa a casar pelo nome
  do grupo também).

## v1.9.3

- Cursor de reprodução sincronizada não salta mais pro item 0 quando o item atual some da playlist
  em edição — reancora na mesma posição ordinal.
- Teste de integração cobrindo duas saídas de fato sincronizando (cursor compartilhado real, não
  mockado).

## v1.9.2

- Integridade de arquivo local: tamanho + hash sha256 gravados no momento em que um vídeo/imagem
  local é publicado, verificação sob demanda contra substituição de arquivo, e "aceitar arquivo
  atual" pra falsos positivos legítimos.
- Fecha um gap do fluxo de aprovação (v1.9.0): upload direto de vídeo também passa a ser gateado.

## v1.9.1

- Fonte da layer "news" trocada de uma API externa genérica pro feed sincronizado de outras
  plataformas Venore Docks (`@venore/plugin-sdk/content-feed`) — nenhuma chamada à internet sai
  mais do plugin. Camada de clima mantida como está.
- Notificação in-app (toast + faixa persistente) quando uma tela fica desconectada por mais de 5
  minutos.

## v1.9.0

- Fila de aprovação + log de auditoria de conteúdo: mudanças de playlist/alerta/takeover feitas
  por um responsável escopado (sem `broadcast.manage`) ficam pendentes até um administrador
  aprovar; toda mudança — inclusive as aplicadas na hora — fica registrada.

## v1.8.4

- Reprodução sincronizada entre telas passa a ser sempre automática quando tocam a mesma playlist,
  independente de grupo (antes exigia marcar o grupo como "sincronizado").

## v1.8.0 – v1.8.3

- Reprodução sincronizada por grupo (abordagem inicial, depois generalizada em v1.8.4).
- Aviso rápido e comunicado de urgência por grupo/tela específica (antes só "todas as telas").
- Cor livre por card de tela, grupos de telas com ações em lote.
- Diversos ajustes de layout do admin e correções de sincronização/reversão de formulário.

## v1.7.0

- Redesenho do admin: Telas, Playlists e Agendas viram master-detail (lista + detalhe com abas) no
  lugar do grid de cards antigo. Fim da aba "Playlists" própria — a playlist de cada tela é editada
  dentro do detalhe da tela.

## v1.6.0 – v1.6.1

- Expansão grande: dayparting (horário de funcionamento), upload de vídeo, delegação de
  responsáveis, telemetria, templates de tela, fallback de conteúdo, congelar tela, comunicado de
  urgência (takeover), grupos de telas, import CSV de agenda, onboarding, proof-of-play.
- Correção: playlist de item único não dava loop no vídeo.

## v1.0.0 – v1.5.0

- Primeiras fases do plugin: migração pra `@venore/plugin-sdk`, diagnóstico de telas (browser +
  agent PowerShell), import/export de pacote único, dashboard com aviso rápido, ajustes de
  playlist (página web / notícias / imagens da pasta).
