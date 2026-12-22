#!/bin/bash
set -e

VERSION="5.6.2"
# Quantos browser-artifacts-v* manter. Cada um tem ~1,2 GB dos 6 instaladores;
# o release-browser.sh copia pra browser/vX.Y.Z (que o nginx serve) mas o
# diretório de build nunca era removido — 44 builds chegaram a ocupar 47 GB.
KEEP_ARTIFACTS="${KEEP_ARTIFACTS:-2}"
# Arquivos do processo principal que vão para resources/app/electron.
# adblocker.vendor.cjs e argon2.vendor.cjs são gerados pelo `bun run desktop:build`
# (bundles do @ghostery/adblocker e do @noble/hashes, sem node_modules).
ELECTRON_FILES=(image-menu.cjs main.cjs tab-menu-groups.cjs volume.cjs volume-rules.cjs volume-page.cjs theme-share.cjs preload.cjs page-preload.cjs db.cjs adblock.cjs adblock-worker.cjs argon2-worker.cjs adblocker.vendor.cjs argon2.vendor.cjs anthropic.vendor.cjs downloads.cjs zoom.cjs permissions.cjs suggest.cjs updater.cjs install-update.cjs windows.cjs hibernate.cjs hover-card.cjs switcher-layer.cjs chrome-overlay.cjs overlay-preload.cjs agzos-key.cjs form-intel.cjs autofill-store.cjs gx-control.cjs panel-session.cjs gpu-flags.cjs ai.cjs ai-providers.cjs ai-library.cjs agzos-sync.cjs agzos-sync-core.cjs terminal.cjs terminal-launch.cjs terminal-secrets.cjs ssh-keys.cjs cli-install.cjs files.cjs pwa.cjs pwa-mac.cjs win-install.cjs session-tabs.cjs ports.cjs ports-service.cjs tunnel.cjs inspector.cjs reader.cjs scratchpad.cjs crx.cjs extensions.cjs capture.cjs tooltip.cjs download-rules.cjs page-theme.cjs color-tools.cjs pdf-tools.cjs capabilities.cjs feature-flags.cjs devtools-dock.cjs pwa-chrome.cjs pwa-bar-preload.cjs display-picker.cjs http-auth.cjs video-window.cjs video-window-preload.cjs clipboard-image.cjs splash.cjs page-capture.cjs translate.cjs translate-service.cjs agzos-account.cjs google-profiles.cjs ytdlp.cjs ytdlp-tools.cjs ytdlp-queue.cjs media-library.cjs editor-files.cjs image-studio.cjs cast.cjs cast-proto.cjs flix.cjs passkey-guard.cjs key-biometrics.cjs default-browser.cjs closed-windows.cjs focus.cjs tab-moves.cjs spatial-nav.cjs spatial-geometry.cjs feeds.cjs reader-clean.cjs cookie-editor.cjs cookie-rules.cjs paywall.cjs paywall-rules.cjs page-watch-rules.cjs page-watch-page.cjs page-watch.cjs agzos-services.cjs agzos-services-rules.cjs)

command -v rcodesign >/dev/null || { echo "rcodesign ausente (github.com/indygreg/apple-platform-rs, apple-codesign)" >&2; exit 1; }

# Mac (4.8.4): assinatura com o certificado autoassinado "Rodrigo Dev Local", fixado pelo
# SHA-1. O .p12 e a senha ficam só neste servidor, fora do repositório (ver BUILD.md e
# SECURITY.md). Sem eles, ou com outro certificado, o build para aqui: nunca sai ad-hoc.
set +x
MAC_CERT_SHA1="D0582BBAA268109351724BA351903BC911344EC4"
SIGN_DIR="${AGZOS_SIGNING_DIR:-/root/.agzos-signing}"
MAC_P12="$SIGN_DIR/rodrigo-dev-local.p12"
MAC_P12_PASS="$SIGN_DIR/rodrigo-dev-local.pass"
for f in "$MAC_P12" "$MAC_P12_PASS"; do
  [ -f "$f" ] || { echo "Certificado do Mac ausente: $f (ver BUILD.md)" >&2; exit 1; }
  [ "$(stat -c '%a %U' "$f")" = "600 root" ] || { echo "$f precisa de chmod 600 e dono root" >&2; exit 1; }
done
# .p12 antigo (RC2-40) só abre com -legacy no openssl 3; o AES, sem.
P12_SHA1="$({ openssl pkcs12 -in "$MAC_P12" -passin "file:$MAC_P12_PASS" -nokeys -clcerts 2>/dev/null ||
  openssl pkcs12 -legacy -in "$MAC_P12" -passin "file:$MAC_P12_PASS" -nokeys -clcerts 2>/dev/null; } |
  openssl x509 -noout -fingerprint -sha1 2>/dev/null | sed 's/.*=//; s/://g')"
[ "$P12_SHA1" = "$MAC_CERT_SHA1" ] || {
  echo "O .p12 em $SIGN_DIR não é o certificado fixado ($MAC_CERT_SHA1) ou a senha não abre." >&2
  exit 1
}

cd /var/www/agzos-browser
# Toda release precisa da entrada no changelog (é dela que saem as notas do latest.json e
# o diálogo "Atualizado com sucesso"). Conferimos aqui, antes dos ~30 min de build: depois
# do empacotamento seria tarde demais.
bun run scripts/release-notes.ts "$VERSION" >/dev/null || {
  echo "Adicione a entrada de $VERSION no topo de src/features/browser/changelog.ts e tente de novo." >&2
  exit 1
}
sed -i -E "s/\"version\": \"[0-9.]+\"/\"version\": \"$VERSION\"/" package.json
bun run desktop:build
for f in "${ELECTRON_FILES[@]}"; do
  [ -f "electron/$f" ] || { echo "electron/$f ausente depois do desktop:build" >&2; exit 1; }
done

# Terminal (4.0): o node-pty é o único módulo nativo (N-API: o mesmo binário serve ao
# Electron). Vai só o lib/ e o binário da plataforma, em resources/app/node_modules.
PTY_SRC=/var/www/agzos-browser/node_modules/node-pty
[ -f "$PTY_SRC/lib/index.js" ] || { echo "node-pty ausente (bun install)" >&2; exit 1; }
copy_pty() { # destino (resources/app), plataforma-arquitetura (win32-x64, darwin-arm64, linux-x64)
  mkdir -p "$1/node_modules/node-pty"
  local dest
  dest="$(cd "$1/node_modules/node-pty" && pwd)"
  cp "$PTY_SRC/package.json" "$PTY_SRC/LICENSE" "$dest/"
  (cd "$PTY_SRC" && find lib -name '*.js' ! -name '*.test.js' -print0 | xargs -0 cp --parents -t "$dest")
  if [ "$2" = "linux-x64" ]; then
    # Sem prebuild de Linux: o binário compilado pelo bun install.
    mkdir -p "$dest/build/Release" && cp "$PTY_SRC/build/Release/pty.node" "$dest/build/Release/"
  else
    mkdir -p "$dest/prebuilds" && cp -r "$PTY_SRC/prebuilds/$2" "$dest/prebuilds/"
    # Símbolos de depuração do Windows (.pdb, ~27 MB) não vão no app.
    find "$dest/prebuilds" -name '*.pdb' -delete
  fi
  # O pacote do npm traz o spawn-helper do macOS sem permissão de execução.
  if [ -f "$dest/prebuilds/$2/spawn-helper" ]; then chmod +x "$dest/prebuilds/$2/spawn-helper"; fi
}

SCRATCH="/tmp/electron-build"
mkdir -p "$SCRATCH"
cd "$SCRATCH"

# 4.5: Electron da castLabs (ECS, "+wvcus"): o mesmo Electron 44 com o módulo `components`,
# que baixa e registra o CDM Widevine oficial do Google (Netflix, Spotify). O Electron
# oficial não traz Widevine.
ELECTRON_TAG="v44.5.1+wvcus"
ELECTRON_URL="https://github.com/castlabs/electron-releases/releases/download/${ELECTRON_TAG//+/%2B}"
for plat in win32-x64 linux-x64 darwin-arm64 darwin-x64; do
  f="electron-$ELECTRON_TAG-$plat.zip"
  if [ ! -f "$f" ]; then
    echo "Downloading $f..."
    curl -fL --retry 2 -sS -o "$f" "$ELECTRON_URL/${f//+/%2B}"
  fi
done

# Assinatura VMP (castLabs EVS): sem ela o Widevine roda, mas a Netflix recusa no Windows e
# no macOS. Precisa de conta EVS (python3 -m castlabs_evs.account signup/reauth); sem
# conta o build segue e avisa.
vmp_sign() { # pasta do app
  if python3 -c "import castlabs_evs" 2>/dev/null; then
    python3 -m castlabs_evs.vmp sign-pkg "$1" || echo "Aviso: assinatura VMP falhou em $1" >&2
  else
    echo "Aviso: castlabs-evs ausente; $1 sai sem assinatura VMP (Netflix recusa no Windows/macOS)." >&2
  fi
}

# 4.8: AGZOS_BUILD_FLAGS="kiosk=0,rewind=0" desliga blocos neste build (electron/feature-flags.cjs).
APPJSON="{ \"name\": \"agzos-browser\", \"productName\": \"Agzos Browser\", \"version\": \"$VERSION\", \"main\": \"electron/main.cjs\", \"private\": true, \"agzosFlags\": \"${AGZOS_BUILD_FLAGS:-}\" }"
ARTIFACTS="/var/www/agzosagency/browser-artifacts-v${VERSION//./}"
mkdir -p "$ARTIFACTS"
# zip/xorriso reaproveitam arquivos existentes; recomeça do zero a cada build.
rm -f "$ARTIFACTS"/Agzos-Browser-*

rm -rf v$VERSION && mkdir v$VERSION && cd v$VERSION

# Win
echo "Building Win..."
rm -rf win && mkdir win && unzip -q "../electron-$ELECTRON_TAG-win32-x64.zip" -d win
mkdir -p win/resources/app/electron
for f in "${ELECTRON_FILES[@]}"; do cp "/var/www/agzos-browser/electron/$f" win/resources/app/electron/; done
mkdir -p win/resources/app/electron/icons && cp /var/www/agzos-browser/electron/icons/icon.png win/resources/app/electron/icons/
cp -r /var/www/agzos-browser/dist win/resources/app/dist
copy_pty win/resources/app win32-x64
printf '%s\n' "$APPJSON" > win/resources/app/package.json
rm -f win/resources/default_app.asar
mv win/electron.exe win/AgzosBrowser.exe
# Nome "Agzos Browser" e ícone no .exe (o Gerenciador de Tarefas mostra a descrição do .exe).
node /var/www/agzos-browser/scripts/brand-win.mjs win/AgzosBrowser.exe /var/www/agzos-browser/electron/icons/icon.ico "$VERSION"
(cd win/locales && ls | grep -v -E '^(en-US|pt-BR)\.pak$' | xargs rm -f)
# Windows: a VMP vai depois de mexer no .exe (marca e ícone).
vmp_sign win
(cd win && zip -qr9 "$ARTIFACTS/Agzos-Browser-win32-x64.zip" .)
# Instalador (4.8.4): por usuário, atalhos e "Programas e Recursos"; o OTA segue pelo ZIP.
# O lzma do makensis leva alguns minutos: roda em paralelo com o Linux e o Mac.
command -v makensis >/dev/null || { echo "makensis ausente (apt install nsis)" >&2; exit 1; }
makensis -V2 -DVERSION="$VERSION" -DSRC="$PWD/win" \
  -DICON=/var/www/agzos-browser/electron/icons/icon.ico \
  -DOUT="$ARTIFACTS/Agzos-Browser-win32-x64-setup.exe" \
  /var/www/agzos-browser/scripts/windows-installer.nsi > "$PWD/nsis.log" 2>&1 &
NSIS_LOG="$PWD/nsis.log"
NSIS_PID=$!
echo "Win OK"

# Linux
echo "Building Linux..."
rm -rf linux && mkdir linux && unzip -q "../electron-$ELECTRON_TAG-linux-x64.zip" -d linux
mkdir -p linux/resources/app/electron
for f in "${ELECTRON_FILES[@]}"; do cp "/var/www/agzos-browser/electron/$f" linux/resources/app/electron/; done
mkdir -p linux/resources/app/electron/icons && cp /var/www/agzos-browser/electron/icons/icon.png linux/resources/app/electron/icons/
cp -r /var/www/agzos-browser/dist linux/resources/app/dist
copy_pty linux/resources/app linux-x64
printf '%s\n' "$APPJSON" > linux/resources/app/package.json
rm -f linux/resources/default_app.asar
mv linux/electron linux/agzos-browser
chmod +x linux/agzos-browser
(cd linux/locales && ls | grep -v -E '^(en-US|pt-BR)\.pak$' | xargs rm -f)
tar -czf "$ARTIFACTS/Agzos-Browser-linux-x64.tar.gz" -C linux .
echo "Linux OK"

# Mac
for arch in arm64 x64; do
  echo "Building Mac $arch..."
  rm -rf mac-$arch && mkdir mac-$arch && unzip -q "../electron-$ELECTRON_TAG-darwin-$arch.zip" -d mac-$arch
  mv "mac-$arch/Electron.app" "mac-$arch/Agzos Browser.app"
  APP="mac-$arch/Agzos Browser.app"
  
  python3 - "$APP/Contents/Info.plist" <<PY
import plistlib, sys
path = sys.argv[1]
with open(path, "rb") as f:
    data = plistlib.load(f)
data["CFBundleName"] = "Agzos Browser"
data["CFBundleDisplayName"] = "Agzos Browser"
data["CFBundleIdentifier"] = "br.agzos.browser"
# Modo voz do terminal (4.1) e páginas que usam o microfone.
data["NSMicrophoneUsageDescription"] = "O Agzos usa o microfone no modo voz do terminal e nos sites que você permitir."
# 4.8.5: sem esta chave o macOS nega a câmera a qualquer site (Meet, Teams, Zoom) e aos PWAs,
# que herdam este Info.plist. O áudio do sistema entra no compartilhamento de tela.
data["NSCameraUsageDescription"] = "O Agzos usa a câmera nos sites e apps que você permitir, como chamadas de vídeo."
data["NSAudioCaptureUsageDescription"] = "O Agzos captura o áudio do sistema quando você compartilha a tela com som."
# 4.1.1 fix: aparece no "Abrir com" do Finder para qualquer arquivo (evento open-file).
data["CFBundleDocumentTypes"] = [{
    "CFBundleTypeName": "Arquivo",
    "CFBundleTypeRole": "Viewer",
    "LSHandlerRank": "Alternate",
    "LSItemContentTypes": ["public.data", "public.content"],
}, {
    # 5.0.1: "Abrir com" para páginas, PDF, SVG e imagens (o Agzos é alternativo, não o padrão).
    "CFBundleTypeName": "Página web",
    "CFBundleTypeRole": "Viewer",
    "LSHandlerRank": "Alternate",
    "LSItemContentTypes": ["public.html", "public.xhtml"],
}, {
    "CFBundleTypeName": "PDF",
    "CFBundleTypeRole": "Viewer",
    "LSHandlerRank": "Alternate",
    "LSItemContentTypes": ["com.adobe.pdf"],
}, {
    "CFBundleTypeName": "Imagem",
    "CFBundleTypeRole": "Viewer",
    "LSHandlerRank": "Alternate",
    "LSItemContentTypes": ["public.svg-image", "public.image"],
}]
# 5.0.1: links http(s) abrem no Agzos (evento open-url); alternativo, como os tipos acima.
data["CFBundleURLTypes"] = [{
    "CFBundleURLName": "Links web",
    "CFBundleURLSchemes": ["http", "https"],
    "CFBundleTypeRole": "Viewer",
    "LSHandlerRank": "Alternate",
}]
with open(path, "wb") as f:
    plistlib.dump(data, f)
PY

  # Marca no Mac (como o electron-packager): executável "Agzos Browser", helpers
  # "Agzos Browser Helper (…)" (o Monitor de Atividade mostra esses nomes) e ícone.
  # O Electron acha os helpers pelo CFBundleName do app ("<nome> Helper").
  # Os helpers vêm sem CFBundleExecutable: o codesign da Apple deduz, o rcodesign não
  # (sem a chave ele assina o binário como Mach-O avulso e o Gatekeeper acusa "danificado").
  cp /var/www/agzos-browser/electron/icons/icon.icns "$APP/Contents/Resources/agzos.icns"
  python3 /var/www/agzos-browser/scripts/brand-mac.py "$APP"
  [ -x "$APP/Contents/MacOS/Agzos Browser" ] || { echo "Executável do Mac não renomeado" >&2; exit 1; }

  mkdir -p "$APP/Contents/Resources/app/electron"
  for f in "${ELECTRON_FILES[@]}"; do cp "/var/www/agzos-browser/electron/$f" "$APP/Contents/Resources/app/electron/"; done
  cp -r /var/www/agzos-browser/dist "$APP/Contents/Resources/app/dist"
  copy_pty "$APP/Contents/Resources/app" darwin-$arch
  printf '%s\n' "$APPJSON" > "$APP/Contents/Resources/app/package.json"
  rm -f "$APP/Contents/Resources/default_app.asar"
  (cd "$APP/Contents/Resources" && ls -d *.lproj | grep -v -E '^(en|pt-BR)\.lproj$' | xargs rm -rf)

  # macOS: a VMP vai antes da assinatura do bundle (o selo cobre o .sig).
  vmp_sign "mac-$arch"

  # Assinatura com o certificado fixado, de dentro para fora, runtime endurecido e
  # entitlements (scripts/sign-mac.sh). Falha se sair ad-hoc ou com outro certificado.
  bash /var/www/agzos-browser/scripts/sign-mac.sh "$APP" "$MAC_P12" "$MAC_P12_PASS" "$MAC_CERT_SHA1"

  (cd mac-$arch && zip -qry9 "$ARTIFACTS/Agzos-Browser-mac-$arch.app.zip" "Agzos Browser.app")
  # O que vai para o OTA é o ZIP: confere o artefato em si, não só a pasta.
  bash /var/www/agzos-browser/scripts/verify-mac-signature.sh \
    "$ARTIFACTS/Agzos-Browser-mac-$arch.app.zip" "$MAC_CERT_SHA1"
  
  rm -rf dmgstage-$arch && mkdir dmgstage-$arch
  cp -a "$APP" "dmgstage-$arch/"
  ln -s /Applications "dmgstage-$arch/Applications"
  xorriso -as mkisofs -quiet -R -J -V "Agzos Browser" -o "$ARTIFACTS/Agzos-Browser-mac-$arch.dmg" "dmgstage-$arch"
  echo "Mac $arch OK"
done

wait "$NSIS_PID" || { cat "$NSIS_LOG" >&2; echo "Instalador do Windows falhou" >&2; exit 1; }
[ -s "$ARTIFACTS/Agzos-Browser-win32-x64-setup.exe" ] || { echo "Instalador do Windows ausente" >&2; exit 1; }

cd /var/www/agzos-browser
# As notas do manifesto saem do changelog.ts, que é a fonte única das novidades (é o que
# o diálogo "Atualizado com sucesso" mostra). Escrever o resumo à mão em dois lugares já
# fez o latest.json divergir do changelog uma vez; agora o script falha se a versão
# publicada não tiver entrada no CHANGELOG, em vez de publicar notas de outra release.
if [[ "${AGZOS_SKIP_RELEASE:-0}" == "1" ]]; then
  echo "Build local concluído em $ARTIFACTS; publicação e atualização do OTA foram ignoradas."
else
  NOTES="$(bun run scripts/release-notes.ts "$VERSION")"
  bash scripts/release-browser.sh --version "$VERSION" --artifacts "$ARTIFACTS" --yes --notes "$NOTES"

  # Só limpa depois do release: se o build falhar antes daqui, os artefatos ficam
  # para depurar em vez de sumirem junto com a causa.
  prune_artifacts() {
  local parent="$1"
  local keep="$2"
  local old
  old="$(ls -dt "$parent"/browser-artifacts-v* 2>/dev/null | tail -n +$((keep + 1)))"
  [[ -z "$old" ]] && { echo "Nada a limpar (mantendo $keep)."; return 0; }
  local count=0
  while IFS= read -r dir; do
    # não confia no nome: confirma que é mesmo um diretório de artefatos
    [[ -d "$dir" && "$dir" == */browser-artifacts-v[0-9]* ]] || continue
    rm -rf "$dir" && count=$((count + 1))
  done <<< "$old"
  echo "Limpeza: $count browser-artifacts antigo(s) removido(s) (mantendo $keep)."
  }

  prune_artifacts "$(dirname "$ARTIFACTS")" "$KEEP_ARTIFACTS"
fi
