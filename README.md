<a id="topo"></a>

<p align="center">
  <img src="docs/readme/hero.svg" alt="Agzos Browser — Navegue com clareza. Decida com controle." width="100%">
</p>

<p align="center">
  <a href="#recursos"><b>Recursos</b></a> ·
  <a href="#prints"><b>Prints</b></a> ·
  <a href="#instalacao"><b>Instalação</b></a> ·
  <a href="#atalhos"><b>Atalhos</b></a> ·
  <a href="#desenvolvimento"><b>Desenvolvimento</b></a> ·
  <a href="#arquitetura"><b>Arquitetura</b></a> ·
  <a href="#testes"><b>Testes</b></a> ·
  <a href="#publicacao"><b>Publicação</b></a> ·
  <a href="#documentacao"><b>Documentação</b></a>
</p>

<p align="center">
  <img alt="Versão" src="https://img.shields.io/badge/vers%C3%A3o-5.1.2-D10A11?style=for-the-badge">
  <img alt="Electron" src="https://img.shields.io/badge/Electron-44-0E0E0E?style=for-the-badge&logo=electron&logoColor=white">
  <img alt="React" src="https://img.shields.io/badge/React-19-0E0E0E?style=for-the-badge&logo=react&logoColor=61DAFB">
  <img alt="Plataformas" src="https://img.shields.io/badge/Windows%20%C2%B7%20macOS%20%C2%B7%20Linux-0E0E0E?style=for-the-badge">
</p>

<p align="center">
  <img src="docs/readme/stats.svg" alt="4 pacotes, 400+ testes unitários, 100+ e2e, atualização automática" width="100%">
</p>

O **Agzos Browser** é um navegador desktop em Electron com a identidade da Agzos (preto
`#0E0E0E`, vermelho `#D10A11`, branco `#FFFDFD`). Reúne navegação Chromium, bloqueio real de
anúncios e rastreadores, extensões, ferramentas locais, terminal, mídia e integrações como
Agzos AI, Agzos Key, Chromecast e Flix. A interface oferece temas claro e escuro. A prévia
web serve para desenvolvimento e usa dados simulados em recursos de navegação; integrações
que exigem acesso ao sistema ficam no app desktop.

<img src="docs/readme/divider.svg" width="100%" alt="">

<a id="recursos"></a>

## ✦ Recursos

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🧭 Navegação</h3>
      <ul>
        <li>Guias com grupos, workspaces, tela dividida e guias verticais</li>
        <li>Hibernação de guias, seletor do Ctrl+Tab com miniaturas e prévia com RAM/CPU</li>
        <li>Várias janelas com sessão restaurada depois de travar</li>
        <li><b>Session Tabs</b>: logins separados do mesmo site lado a lado</li>
        <li>Painéis laterais (WhatsApp, Telegram, Claude, Spotify…) que expandem para a tela toda</li>
        <li>Barra lateral redimensionável: só ícones, ícone e nome, ou larga</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>🛡️ Privacidade</h3>
      <ul>
        <li>Adblock real com as listas do uBlock Origin, incluindo scriptlets e regras cosméticas</li>
        <li>Permissões por site, guia anônima e zoom por site</li>
        <li><b>Agzos Key</b>: cofre de senhas e códigos MFA (TOTP) com preenchimento automático</li>
        <li>Passkeys configuráveis e desbloqueio biométrico opcional do cofre (Touch ID ou Windows Hello)</li>
        <li>Identidade de Chrome para o login do Google funcionar nas guias</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🤖 Agzos AI</h3>
      <ul>
        <li>Chat no estilo do Claude, com Groq, conversas em guias, projetos e personalização</li>
        <li>Respostas em markdown que chegam aos pedaços, com artifacts (HTML, SVG e código) abertos ao lado</li>
        <li>Chave guardada só no cofre do sistema (<code>safeStorage</code>)</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>🛠️ Para quem desenvolve</h3>
      <ul>
        <li><b>Portas em uso</b>: processo, PID e projeto, com matar processo e túnel HTTPS (cloudflared)</li>
        <li><b>API Scratchpad</b>: captura e reenvia requisições da guia</li>
        <li><b>Mira de elemento</b> (Ctrl+Shift+C): cores HEX, fonte e classes Tailwind</li>
        <li>Terminal integrado (embaixo, à direita ou flutuante), com SSH, voz e CLIs de IA</li>
        <li>Editor de código, portas em uso, túneis HTTPS e captura de requisições</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🧩 Extensões</h3>
      <ul>
        <li>Manifest V3 e V2, descompactadas ou instaladas pelo link da Chrome Web Store, com aviso de atualização</li>
        <li>Pop-up no estilo Chrome/Edge: fixar na barra, pop-up da extensão ancorado no ícone e acesso por site</li>
        <li>Widevine (Electron da castLabs) para conteúdo protegido, só reprodução</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>📖 Leitura e captura</h3>
      <ul>
        <li>Modo leitura com um ícone de caderno na barra de URL, que só aparece quando a página tem artigo</li>
        <li>Notas por página em markdown, captura de tela (guia, região ou janela) e salvar imagem já carregada</li>
        <li>Instalar sites como app (PWA), com ícone próprio no Dock do Mac, e abrir qualquer arquivo numa guia</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>📥 Downloads e tema por site</h3>
      <ul>
        <li><b>Gerenciador de downloads</b> (Ctrl+J): filtros, busca, etiquetas, retomar com Range, mudar destino e exportar JSON/CSV</li>
        <li>Downloads de vídeo com yt-dlp, fila, playlists, retomada e teste de compatibilidade</li>
        <li>Pastas por tipo e regras por tipo, site ou nome</li>
        <li><b>Dark por site</b>: a lua na barra de URL escurece só aquele domínio, sem recarregar e sem inverter fotos e vídeos</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>🎨 ColorTools e 📄 PDF Tools</h3>
      <ul>
        <li><b>ColorTools</b>: conta-gotas com lupa, cores da página, gradiente, paletas e histórico</li>
        <li><b>PDF Tools</b> local: editar, assinar, organizar, juntar, dividir, comprimir, senha AES-256, formulários e OCR</li>
        <li>Nada sai do computador; IA e nuvem só com consentimento</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>📺 Mídia e transmissão</h3>
      <ul>
        <li>Bibliotecas locais de vídeos e músicas, com favoritos, playlists e players próprios</li>
        <li>Picture-in-Picture em janela flutuante para vídeos</li>
        <li>Transmissão para Chromecast e Android TV por sites autorizados</li>
        <li>Envio de links e vídeos ao Flix para baixar na biblioteca do serviço</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>👤 Contas e perfis</h3>
      <ul>
        <li>Conta Agzos com autenticação, recuperação por códigos e sincronização opcional do cofre cifrado</li>
        <li>Perfis Google separados, cada um em sua própria janela e sessão</li>
        <li>Credenciais e tokens ficam no processo principal e protegidos pelo cofre do sistema</li>
      </ul>
    </td>
  </tr>
</table>

<p align="right"><a href="#topo">↑ topo</a></p>

<img src="docs/readme/divider.svg" width="100%" alt="">

<a id="prints"></a>

## ✦ Prints

|                                         Gerenciador de downloads                                          |                                             PDF Tools                                              |
| :-------------------------------------------------------------------------------------------------------: | :------------------------------------------------------------------------------------------------: |
| <img src="docs/prints/4.7.0/01-gerenciador-de-downloads.png" alt="Gerenciador de downloads" width="100%"> |   <img src="docs/prints/4.7.0/13-pdf-tools-edicoes-aplicadas.png" alt="PDF Tools" width="100%">    |
|                                          **Dark só neste site**                                           |                                           **ColorTools**                                           |
|       <img src="docs/prints/4.7.0/04-wikipedia-dark-por-site.png" alt="Dark por site" width="100%">       |      <img src="docs/prints/4.7.0/05-conta-gotas-com-lupa.png" alt="Conta-gotas" width="100%">      |
|                                     **Ferramentas na barra lateral**                                      |                                      **Pop-up de extensões**                                       |
|     <img src="docs/prints/4.6.0/03-menu-ferramentas-escuro.png" alt="Menu Ferramentas" width="100%">      |    <img src="docs/prints/4.6.0/06-popup-extensoes.png" alt="Pop-up de extensões" width="100%">     |
|                                      **Pop-up da extensão ancorado**                                      |                                        **Menu da extensão**                                        |
|      <img src="docs/prints/4.6.1/02-volume-master-pop-up.png" alt="Pop-up da extensão" width="100%">      | <img src="docs/prints/4.6.0/10-menu-permissoes-e-remover.png" alt="Menu da extensão" width="100%"> |
|                                         **Portas e túnel HTTPS**                                          |                                        **Mira de elemento**                                        |
|           <img src="docs/prints/4.5.1/06-portas-e-tunel.png" alt="Portas e túnel" width="100%">           |     <img src="docs/prints/4.5.1/05-mira-de-elemento.png" alt="Mira de elemento" width="100%">      |
|                                            **API Scratchpad**                                             |                                          **Modo leitura**                                          |
|           <img src="docs/prints/4.5.1/12-api-scratchpad.png" alt="API Scratchpad" width="100%">           |      <img src="docs/prints/4.6.0/05-modo-leitura-ligado.png" alt="Modo leitura" width="100%">      |
|                                          **Barra lateral larga**                                          |                                           **Tema claro**                                           |
|      <img src="docs/prints/4.6.0/11-barra-lateral-larga.png" alt="Barra lateral larga" width="100%">      |     <img src="docs/prints/4.6.0/13-menu-ferramentas-claro.png" alt="Tema claro" width="100%">      |

Galerias completas: [4.7.0](docs/prints/4.7.0/README.md) · [4.6.1](docs/prints/4.6.1/README.md) · [4.6.0](docs/prints/4.6.0/README.md) · [4.5.1](docs/prints/4.5.1/README.md)

<p align="right"><a href="#topo">↑ topo</a></p>

<img src="docs/readme/divider.svg" width="100%" alt="">

<a id="instalacao"></a>

## ✦ Instalação

Baixe a versão mais recente em **[agzosagency.com.br/browser](https://agzosagency.com.br/browser/)**:

| Sistema                       | Pacote                                                                 |
| ----------------------------- | ---------------------------------------------------------------------- |
| Windows 10/11 (x64)           | Instalador por usuário `.exe` ou `Agzos-Browser-win32-x64.zip`         |
| macOS (Apple Silicon / Intel) | `.dmg` ou `.app.zip` (`mac-arm64` / `mac-x64`)                         |
| Linux (x64)                   | `Agzos-Browser-linux-x64.tar.gz`: descompacte e rode `./agzos-browser` |

O app procura atualizações sozinho (`latest.json` com SHA-256 de cada pacote). Depois de
atualizar, ele mostra o aviso **"Atualizado com sucesso"** com as novidades da versão.
O instalador do Windows não exige administrador; o ZIP continua disponível como opção portátil.

<p align="right"><a href="#topo">↑ topo</a></p>

<img src="docs/readme/divider.svg" width="100%" alt="">

<a id="atalhos"></a>

## ✦ Atalhos

| Ação                              | Windows / Linux                          | macOS                |
| --------------------------------- | ---------------------------------------- | -------------------- |
| Nova guia / anônima / Session Tab | `Ctrl+T` / `Ctrl+Shift+N` / `Ctrl+Alt+N` | `⌘T` / `⇧⌘N` / `⌥⌘N` |
| Busca de comandos                 | `Ctrl+K`                                 | `⌘K`                 |
| Agzos AI                          | `Ctrl+Shift+A`                           | `⇧⌘A`                |
| Terminal                          | `Ctrl+Alt+T`                             | `⌥⌘T`                |
| Mira de elemento                  | `Ctrl+Shift+C`                           | `⇧⌘C`                |
| Capturar tela                     | `Ctrl+Shift+S`                           | `⇧⌘S`                |
| Modo leitura                      | `Ctrl+Alt+R`                             | `⌥⌘R`                |
| Notas da página                   | `Ctrl+Shift+M`                           | `⇧⌘M`                |
| Dividir tela                      | `Ctrl+Alt+Shift+S`                       | `⌥⇧⌘S`               |

A lista completa fica em **Configurações → Atalhos de teclado**.

<p align="right"><a href="#topo">↑ topo</a></p>

<img src="docs/readme/divider.svg" width="100%" alt="">

<a id="desenvolvimento"></a>

## ✦ Desenvolvimento

Requisitos: [Bun](https://bun.sh) e Node 22.

```sh
bun install
bun run dev            # prévia web da casca
bun run desktop:build  # prepara dist/ e os módulos do processo principal
bun run desktop:start  # abre o app Electron
```

`bun run desktop:dev` abre o Electron apontando para o servidor de desenvolvimento
(`--dev-url=http://localhost:8080`).

<p align="right"><a href="#topo">↑ topo</a></p>

<img src="docs/readme/divider.svg" width="100%" alt="">

<a id="arquitetura"></a>

## ✦ Arquitetura

```text
electron/            processo principal (main.cjs) e módulos puros testáveis
  main.cjs           janelas, guias (WebContentsView), IPC, sessões e pipeline de rede
  adblock.cjs        motor de filtros (uBlock Origin) e scriptlets
  ai.cjs             Agzos AI (Groq), só no main; chave no safeStorage
  extensions.cjs     extensões MV3, cópia de execução e acesso por site
  ports*.cjs         painel de portas;  tunnel.cjs  túnel cloudflared
  …                  SQLite, downloads, PWA, terminal, leitor, captura…
src/
  features/browser/  casca: chrome.tsx, comandos, reducer, persistência (BrowserStore)
  features/*         AI, Key, terminal, extensões, leitura, notas, ferramentas…
  styles.css         tokens do tema (escuro/claro, acento, vidro)
e2e/                 Playwright (web e Electron)
scripts/             build-all.sh (4 plataformas) e release-browser.sh
services/accounts/   API separada de Contas Agzos (Bun + SQLite)
docs/                PRDs por versão, prints e notas técnicas
```

- O estado do navegador passa só pelo `BrowserStore`: SQLite no app e `localStorage` na web.
- Os painéis da barra (⋯, downloads, extensões, ferramentas) rodam numa camada acima da página, e a página continua viva por baixo.
- Toda ação vem do registro de comandos (`commands.ts`). Os atalhos, o menu de contexto e o menu do Mac usam os mesmos IDs.
- O processo principal é a única parte do app que conversa com serviços externos privilegiados ou acessa segredos; as pontes com a interface passam por IPC.
- A API de Contas Agzos é um serviço separado, servido em `/browser-api/v1`; não faz parte do bundle Electron.
- Regras do projeto e decisões por versão: [`AGENTS.md`](AGENTS.md).

<p align="right"><a href="#topo">↑ topo</a></p>

<img src="docs/readme/divider.svg" width="100%" alt="">

<a id="testes"></a>

## ✦ Testes

```sh
bun run lint && bun run typecheck && bun run test   # lint, tipos e unitários (Vitest)
bun run test:e2e:web                                 # Playwright na versão web
xvfb-run -a bun run test:e2e:desktop                 # Playwright no Electron (sem tela: xvfb-run)
```

Antes de publicar, rode os testes unitários, lint, typecheck e as duas suítes e2e. Em Linux sem
display, use `xvfb-run -a` para a suíte desktop.

<p align="right"><a href="#topo">↑ topo</a></p>

<img src="docs/readme/divider.svg" width="100%" alt="">

<a id="publicacao"></a>

## ✦ Publicação

```sh
bash scripts/build-all.sh
```

O script gera os pacotes de Windows, Linux e macOS (arm64 e x64) com o Electron da castLabs
(Widevine) e publica com `scripts/release-browser.sh`. A assinatura do app para macOS segue
o certificado configurado no processo de release. A publicação atualiza o `latest.json` que
o app consulta. Cada versão precisa de uma entrada em `src/features/browser/changelog.ts`.

<p align="right"><a href="#topo">↑ topo</a></p>

<img src="docs/readme/divider.svg" width="100%" alt="">

<a id="documentacao"></a>

## ✦ Documentação

- [Login do Google no app desktop](docs/login-google-desktop.md): a identidade de Chrome e como testar
- [PWA como app próprio no macOS](docs/pwa-macos.md): arquitetura, roteiro de teste e limitações
- [Roadmap Opera/Vivaldi](docs/roadmap-opera-vivaldi.md): diagnóstico e evolução por fases
- [Ponte Chromecast](docs/cast-bridge.md): contrato da API `window.agzosCast` para sites autorizados
- [Contas Agzos](services/accounts/README.md): API, autenticação e sincronização cifrada do cofre
- PRDs por versão em [`docs/prd/`](docs/prd/), por exemplo:
  - [5.1.0: passkeys, biometria, fila de downloads, terminal e desempenho](docs/prd/v5.1.0-downloads-terminal-key-perf.md)
  - [4.9: janela de vídeo e Picture-in-Picture](docs/prd/v4.9-janela-de-video.md)
  - [4.6: extensões em pop-up, leitura na barra de URL e ferramentas sem repetição](docs/prd/v4.6-extensoes-popup-leitura-barra.md)
  - [4.6.1: Chrome Web Store, pop-up que não encolhe e clique pelo manifest](docs/prd/v4.6.1-web-store-popup-manifest.md)
  - [4.7.0: gerenciador de downloads, tema por site, ColorTools e PDF Tools](docs/prd/v4.7.0-downloads-tema-cores-pdf.md)
  - [4.5: Session Tabs, portas e túnel, Scratchpad, extensões, Widevine e leitura](docs/prd/v4.5-dev-sessoes-extensoes-leitura.md)
  - [4.1.3: PWA instalável e Agzos AI no estilo do Claude](docs/prd/v4.1.3-pwa-e-agzos-ai-estilo-claude.md)
  - [4.0: IA, gestos, terminal e GPU](docs/prd/v4.0-ia-gestos-terminal-gpu.md)

<p align="center">
  <img src="docs/readme/divider.svg" width="100%" alt=""><br>
  <sub>Agzos Browser · feito pela Agzos</sub><br>
  <a href="#topo">↑ voltar ao topo</a>
</p>
