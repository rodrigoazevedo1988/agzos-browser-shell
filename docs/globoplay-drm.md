# Globoplay: player não abria (5.3.0)

## Sintoma

No Agzos Browser (build de produção, Windows), ao abrir um vídeo no Globoplay
(`globoplay.globo.com`) o player não aparecia. Com o bloqueador de anúncios desligado,
o player abria normalmente.

## Causa

O bloqueador (`electron/adblock.cjs`) usa a EasyList Brasil, que tem a regra:

```
||glbimg.com^*/settings.min.js
```

A "Player API" da Globo (a mesma do Globoplay, g1, ge e gshow) baixa as configurações do
player em:

```
https://s3.glbimg.com/v1/AUTH_<conta>/web/settings/<canal>/settings.min.js
```

Com a regra, esse arquivo é cancelado e a Player API tenta de novo para sempre. No
console da página aparece, repetido:

```
[Player API] //s3.glbimg.com/v1/AUTH_.../web/settings/stable/settings.min.js load error. Retrying to load ...
```

O `player.min.js` nunca chega a ser carregado, então nenhum `<video>` é criado.

### Como foi reproduzido

Em xvfb, com o Electron castLabs `v44.5.1+wvcus` (Linux) e o motor do repo compilado com
as listas reais (`DEFAULT_LISTS`), abrindo `https://globoplay.globo.com/`, que toca a
prévia do destaque sem login:

| Situação                      | Resultado                                                             |
| ----------------------------- | --------------------------------------------------------------------- |
| Sem adblock                   | `settings.min.js embedded!`, `player.min.js embedded!`, vídeo tocando |
| Com adblock (antes)           | `settings.min.js load error. Retrying…` em loop, nenhum vídeo         |
| Com adblock + exceção (5.3.0) | `settings.min.js embedded!`, `player.min.js embedded!`, vídeo tocando |

O resto do que o filtro pega no Globoplay (Google Ads/IMA, DoubleClick, Criteo,
comScore, Youbora, Horizon, `tv4.min.js` do Horizon etc.) continua bloqueado. Os erros
que sobram no console (`[Horizon] Could not load SchemaValidator`, `Youbora … Fastdata
request has failed`) são de telemetria e não impediram a reprodução.

## O que mudou

- `electron/adblock.cjs`: lista `UNBREAK_REQUESTS` e função pura `isUnbreakRequest(url)`,
  conferida em `decide()` depois da exceção de login. Libera só o caminho exato da Player
  API (`*.glbimg.com`, `/v1/AUTH_<hex>/web/settings/<canal>/settings.min.js`). O bloqueio
  continua ligado no resto do site e em todos os outros sites.
- Testes em `src/features/browser/main-process.test.ts`: a regra pura e o motor real
  compilado com `||glbimg.com^*/settings.min.js` (a Player API passa; comScore e um
  `settings.min.js` fora do caminho da Player API continuam bloqueados).
- "Pausar neste site" já existia no painel de proteção (escudo da barra → "Pausar neste
  site"); é a saída para qualquer outro site que quebrar por causa do filtro.

## O que não era a causa (registrado para não investigar de novo)

- **Widevine/VMP**: não era a causa deste sintoma (o player abre com o adblock desligado).
  Mas a investigação achou um problema separado: o `AgzosBrowser.exe.sig` publicado no
  ZIP do Windows de 5.1.0 a 5.2.0 tem assinatura VMP **inválida**
  (`python3 -m castlabs_evs.vmp verify-pkg` → `InvalidSignature`; 5.0.6 era válida). O
  `.sig` é de 2026-10-03, mais antigo que o `.exe` (que muda a cada build por causa do
  `brand-win.mjs`). Ao tentar assinar de novo, o EVS responde
  `NonInteractiveError: 'Password' attribute has no default value`: a sessão da conta EVS
  expirou e o `vmp_sign` do `build-all.sh` só avisa e segue. O macOS sai válido porque o
  EVS reaproveita a assinatura em cache (o binário do framework não muda). Para corrigir:
  `python3 -m castlabs_evs.account reauth` no servidor antes do próximo build e conferir
  com `verify-pkg` na pasta `win`. Sem VMP válida, serviços que exigem VMP (Netflix e
  possivelmente o conteúdo com DRM do Globoplay) recusam a licença no Windows.
- Permissões (`electron/permissions.cjs`): o Globoplay só pede `geolocation` na página;
  `mediaKeySystem` não apareceu nos pedidos.
- Identidade de Chrome, scriptlets e CSS cosmético: nenhum scriptlet das listas vale para
  `globoplay.globo.com`; o CSS cosmético só esconde blocos de anúncio.

## O que conferir num Windows real

1. Abrir um vídeo do Globoplay logado, com o escudo ligado: o player deve abrir.
2. Se não abrir, DevTools da guia (F12) → Console: procurar `Player API` e `load error`,
   e erros de licença/DRM (`EME`, `widevine`, `license`).
3. Escudo da barra → "Pausar neste site" e recarregar: se só assim abrir, ainda há outro
   recurso preso no filtro; a aba Network mostra o pedido `(failed) net::ERR_BLOCKED_BY_CLIENT`
   a adicionar em `UNBREAK_REQUESTS`.
4. Se abrir sem adblock mas o vídeo com DRM falhar na licença, é a VMP (ver acima).
