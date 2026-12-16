// 4.8 (Fase 0): uma flag por bloco do PRD v4.8, para soltar o núcleo (DevTools e
// Print Engine) com o resto desligado. Ordem de quem manda, do mais fraco ao mais forte:
// padrão do código < build (`agzosFlags` no package.json do pacote) < escolha do usuário
// (meta `featureFlags`) < AGZOS_FLAGS, que só vale fora do pacote (testes e dev).

const FLAG_DEFAULTS = Object.freeze({
  // Navegador para dev: o DevTools do Chromium fica ligado (antes era bloqueado no pacote).
  devtools: true,
  print_shield: true,
  scroll_stitch: false,
  copilot: false,
  rewind: false,
  kiosk: false,
  // 4.8.3: no macOS cada PWA instalado vira um app próprio (ícone no Dock, Cmd+Tab).
  pwa_mac_apps: true,
  // 5.0: download de vídeos com o yt-dlp (barra, menu de contexto e Ferramentas).
  ytdlp: true,
  // 5.0.3: editor de texto e código (agzos://editor); desligado, os arquivos voltam ao agzos-file.
  editor: true,
  // 6.0: transmissão para Chromecast / Android TV pela ponte window.agzosCast.
  cast: true,
  // 5.3: "Navegador padrão" em Configurações → Geral (registro no Windows, macOS, Linux).
  default_browser: true,
  // 5.3.0: cadeias de comandos (macros) por atalho, gesto, barra e busca de comandos.
  command_chains: true,
  // 5.3: tiling de guias (até 9 panes em árvore). Desligado, volta a tela dividida de 2.
  tab_tiling: true,
  // 5.3: Sessões salvas (conjuntos de guias com nome) no menu ⋯ e na busca de comandos.
  named_sessions: true,
  // 5.3: Foco (Pomodoro, modo pausa e tarefas).
  focus_tools: true,
  // 5.3: pilhas de guias (empilhar, duas barras ou acordeão).
  tab_stacks: true,
  // 5.4.0: navegação espacial (Shift+setas entre links e controles da página).
  spatial_nav: true,
  // 5.4: barra de status, ocultar a interface e barras de ferramentas editáveis.
  status_bar: true,
  auto_hide_ui: true,
  toolbar_editor: true,
  // 5.4: temas compartilháveis (editor, exportar/importar .agzostheme e agendamento).
  theme_share: true,
  // 5.4: leitor de feeds RSS/Atom/YouTube (agzos://feeds) e calendário local (agzos://agenda).
  feeds: true,
  calendar: true,
  // 5.4: Painel (widgets) na página inicial, alternando com a discagem.
  dashboard: true,
  // 5.4.0: "Ocultar avisos de cookies" (lista anti-aviso no adblock). A opção do usuário
  // nasce desligada; a flag só mostra a opção e deixa o motor de cookies agir.
  cookie_notices: true,
  // 5.4.0: estatísticas visuais na página do histórico.
  history_stats: true,
  // 5.5: editor de cookies nativo da guia (como a extensão Cookie-Editor).
  cookie_editor: true,
  // 5.5 (bloco R): leitura limpa (extração para portais de notícia, leitura automática e
  // página limpa por site).
  reader_clean: true,
  // 5.6 (bloco Paywall): as regras do Burlesco dentro do Agzos (bloqueio do script do
  // paywall, cabeçalhos e código de página por site).
  paywall_bypass: true,
  // 5.5: volume por guia de 0 % a 600 % (painel na camada, mundo isolado 4141).
  volume_boost: true,
  // 5.5: grupos de abas no estilo do Comet (menus, moldura, salvos); as pilhas viram grupos.
  tab_groups_v2: true,
  // 5.5: "Renomear guia" (nome próprio na barra, guardado na sessão).
  tab_rename: true,
  // 5.5.6: monitor de páginas sem RSS
  page_watch: true,
  // 5.5.8: Serviços Agzos (catálogo do CMS, abrir/instalar produtos do grupo).
  agzos_services: true,
});

const FLAG_NAMES = Object.keys(FLAG_DEFAULTS);

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/** Só flags conhecidas com valor booleano; o resto some. */
function cleanFlags(value) {
  if (!isObject(value)) return {};
  const clean = {};
  for (const name of FLAG_NAMES) {
    if (typeof value[name] === "boolean") clean[name] = value[name];
  }
  return clean;
}

/** "devtools=0,kiosk=1" (ou "on"/"off"/"true"/"false") → { devtools: false, kiosk: true }. */
function parseFlagList(text) {
  if (typeof text !== "string") return {};
  const flags = {};
  for (const part of text.split(",")) {
    const [rawName, rawValue = ""] = part.split("=");
    const name = rawName?.trim().toLowerCase();
    const value = rawValue.trim().toLowerCase();
    if (!name || !FLAG_NAMES.includes(name)) continue;
    if (["1", "on", "true", "yes"].includes(value)) flags[name] = true;
    else if (["0", "off", "false", "no"].includes(value)) flags[name] = false;
  }
  return flags;
}

/** Valor do build: string no formato de parseFlagList ou objeto { flag: boolean }. */
function buildFlagsOf(value) {
  return typeof value === "string" ? parseFlagList(value) : cleanFlags(value);
}

/** Código < build < CMS (`remote`, 5.5.8) < escolha do usuário < AGZOS_FLAGS. */
function resolveFlags({ build = {}, remote = {}, user = {}, env = {} } = {}) {
  return {
    ...FLAG_DEFAULTS,
    ...cleanFlags(build),
    ...cleanFlags(remote),
    ...cleanFlags(user),
    ...cleanFlags(env),
  };
}

/** Grava a escolha do usuário para uma flag; null volta ao padrão do build. */
function withUserFlag(user, name, value) {
  const next = cleanFlags(user);
  if (!FLAG_NAMES.includes(name)) return next;
  if (typeof value === "boolean") next[name] = value;
  else delete next[name];
  return next;
}

module.exports = {
  FLAG_DEFAULTS,
  FLAG_NAMES,
  buildFlagsOf,
  cleanFlags,
  parseFlagList,
  resolveFlags,
  withUserFlag,
};
