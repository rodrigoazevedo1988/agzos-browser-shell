# Gestos de touchpad no PWA instalado (5.5.0, bloco P)

A 5.4.0 pôs o `page-preload.cjs` na página do PWA (`--agzos-surface=pwa`), registrou os canais
dos gestos também no modo app do macOS e aplicou o gesto na própria página
(`pwaChrome.pageGesture`). Os testes passaram, mas no Mac e no Windows o deslizar e a pinça
continuaram sem fazer nada. Este documento registra o que foi verificado e a causa.

## O que foi conferido (e não era a causa)

- O pacote publicado da 5.4.0 (`/var/www/agzosagency/browser/v5.4.0`, ZIP do Windows e
  `.app.zip` do Mac) tem o `main.cjs` e o `page-preload.cjs` idênticos ao merge da 5.4: o
  código chegou ao usuário.
- O caminho IPC → `pwaPageGestures` → `navigationHistory.goBack()` funciona nos dois modos
  (janela aberta pelo navegador e modo app do macOS). Com eventos reais do X11 (`xdotool`,
  botões 6/7 = roda horizontal) a página do PWA volta. Não há `if (isPwa) return`, flag
  desligada nem ação indo para a barra (`win.webContents`) em vez da página
  (`pwaPageOf(win)`).
- O atalho do PWA abre o código certo: no Windows é o processo do navegador
  (`--agzos-pwa=<id>` → `openPwaWindow` → `openPwaWindowHere`); no Mac é o clone em modo app,
  refeito pelo navegador quando a versão muda (`refreshMacPwaApps`, 4 s depois de abrir).

## Causa

### 1. O detector zerava a soma com os eventos que um trackpad de verdade manda (Mac e Windows)

O deslizar soma o `deltaX` dos eventos `wheel` até 160 px. A regra da 4.0 zerava a soma em
todo evento que não fosse claramente horizontal: `|deltaX| <= |deltaY| × 1,5`. O Chromium
entrega à página, no meio de um deslizar de trackpad:

- eventos **sem delta** (`deltaX = deltaY = 0`): o início do gesto (`phase` began/may-begin) e
  a passagem para a inércia (`momentumPhase` began) — `0 <= 0` zerava tudo;
- eventos **diagonais pequenos** (ex.: `deltaX 3, deltaY 2`) no começo e no fim do movimento.

Resultado: a soma voltava a zero várias vezes por gesto e quase nunca chegava a 160. O e2e da
5.4 mandava 12 eventos iguais de 30 px, sem zeros nem ruído, e por isso passava. Conferido: o
e2e novo (`e2e/pwa-gestures.desktop.spec.ts`), com uma sequência como a de um trackpad, falha
com o `page-preload.cjs` da 5.4 já no primeiro deslizar e passa com o da 5.5. A mesma regra
vale nas guias (o detector é o mesmo), que também ganham a correção.

Correção: evento diagonal ou sem delta é **ignorado**; só rolagem vertical de verdade
(`|deltaY| >= 4` e maior que o horizontal) zera a soma. Mesma regra em
`createSwipeTracker` (`src/features/gestures/gestures.ts`, `SWIPE_RATIO`, `SWIPE_VERTICAL`).

### 2. Só o quadro de cima ouvia a roda (apps cuja tela é um iframe)

`installGestures` rodava só no quadro de cima e a página do PWA não tinha
`nodeIntegrationInSubFrames`. Evento de roda não atravessa documentos: num app cuja tela é um
iframe (HTML do Google Apps Script — `userHtmlFrame` about:blank escrito com `document.write`
—, apps "embrulhados" num iframe de outro site) o deslizar e a pinça (Ctrl+roda sintética)
iam para o documento do iframe e o detector nunca via nada.

Correção: a página do PWA tem `nodeIntegrationInSubFrames: true`; roda, pinça e botões laterais
são detectados em todo quadro (`installGestures(TOP)`; gestos desenhados, rocker e roda com o
botão direito continuam só no de cima). Iframes about:blank sem preload são armados pelo quadro
que os contém, a cada segundo (o `document.open()` apaga os listeners); cada documento tem um
dono pela marca `__agzosGestureWatch` no mundo isolado, como o Agzos Key, para não detectar o
mesmo evento duas vezes.

### 3. Caminhos do sistema que a janela do app não ouvia

- Windows: a janela do PWA não tinha `app-command`. Botões laterais e drivers de touchpad que
  mapeiam o deslizar para "voltar/avançar" mandam `WM_APPCOMMAND` (`browser-backward` /
  `browser-forward`), e gestos de três/quatro dedos configurados como "Navegar para trás" mandam
  as teclas `BrowserBack`/`BrowserForward`. Agora as duas coisas navegam a página do app.
- macOS: `swipe` (três dedos, ou dois com "Deslizar com dois ou três dedos") já existia; agora
  passa pela mesma trava.

Como o mesmo gesto pode chegar por dois caminhos (o botão lateral vem da página **e** do
sistema), `pwaChrome.createGestureGate` descarta o mesmo voltar/avançar vindo de **outro**
caminho em até 600 ms. Dois cliques seguidos no mesmo botão continuam voltando duas vezes;
zoom sempre passa.

### Pinça

Pinça do trackpad chega à página como Ctrl+roda com `deltaY` fracionário (o Chromium gera a
partir do `GesturePinch`); no Mac o Chromium não dispara `zoom-changed` para Ctrl+roda, e o
Electron deixa o zoom visual travado (`setVisualZoomLevelLimits(1, 1)`), então o único caminho
é o detector da página — que agora roda também nos iframes. Ctrl+roda do mouse (passos
inteiros) segue pelo `zoom-changed`. Não ligamos o zoom visual: ele somaria um segundo zoom ao
da página.

## Diagnóstico no aparelho

No PWA, F12 (DevTools da página) → Console:

```js
localStorage.agzosGestureDebug = "1";
location.reload();
```

Ao deslizar aparecem linhas `[agzos gestos]` com cada `deltaX`/`deltaY`, a soma e o motivo
quando não dispara ("a página tratou a roda", "rolagem horizontal ou digitando"). Para desligar:
`localStorage.removeItem("agzosGestureDebug")`. Num iframe de outro site o valor tem de ser
gravado no contexto do iframe (seletor de contexto do Console).

## Testes

- Unitários: `src/features/gestures/swipe-noise.test.ts` (ruído de trackpad),
  `src/features/browser/pwa-gestures.test.ts` (trava, `systemGesture`, iframes, app-command).
- e2e: `e2e/pwa-gestures.desktop.spec.ts`, nos dois modos (janela pelo navegador e modo app do
  macOS por `AGZOS_TEST_PWA_HOST`): deslizar com zeros e ruído, voltar/avançar, swipe +
  roda juntos (uma navegação), `app-command`, pinça, iframe about:blank e iframe de outro site.
  O `sendInputEvent` do Electron não repassa `phase`/`momentumPhase`; a sequência imita os
  deltas (os zeros chegam à página como `wheel` 0,0, conferido).
