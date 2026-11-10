# Contas Agzos (API)

API própria das contas do Agzos Browser. Roda neste servidor (Bun + `bun:sqlite`) e é
servida pelo domínio do OTA em `https://agzosagency.com.br/browser-api/v1`. Os caminhos
`/api/` e `/api/v1/` pertencem a outros serviços e não são tocados.

Quem chama é só o processo principal do navegador (`electron/agzos-account.cjs`). O token
de sessão nunca chega à casca nem às páginas.

## Endpoints (`/browser-api/v1`)

Todas as chamadas (menos `GET /health`) precisam do header `X-Agzos-Client`. Requisições
com `Origin` de navegador fora de `ALLOWED_ORIGINS` recebem 403. Corpo sempre JSON
(`Content-Type: application/json`, até 16 KB). Erros: `{ "error": { "code", "message" } }`.

| Método e rota                     | Autenticação | Corpo                                      | Resposta                                                                        |
| --------------------------------- | ------------ | ------------------------------------------ | ------------------------------------------------------------------------------- |
| `GET /health`                     | —            | —                                          | `{ ok }`                                                                        |
| `POST /signup`                    | —            | `{ name, email, password, device? }`       | 201 `{ token, expiresAt, user, recoveryCodes }` (os 8 códigos aparecem só aqui) |
| `POST /login`                     | —            | `{ email, password, device? }`             | `{ token, expiresAt, user, recoveryCodesLeft }`                                 |
| `POST /logout`                    | Bearer       | —                                          | `{ ok }`                                                                        |
| `GET /me`                         | Bearer       | —                                          | `{ user, recoveryCodesLeft }`                                                   |
| `POST /refresh`                   | Bearer       | —                                          | `{ token, expiresAt, user }` (o token antigo deixa de valer)                    |
| `POST /password/change`           | Bearer       | `{ currentPassword, newPassword }`         | `{ ok }` (outras sessões caem)                                                  |
| `POST /password/recover`          | —            | `{ email, recoveryCode, newPassword }`     | `{ ok, recoveryCodesLeft }` (consome o código, derruba todas as sessões)        |
| `POST /recovery-codes/regenerate` | Bearer       | `{ password }`                             | `{ recoveryCodes }` (os antigos deixam de valer)                                |
| `DELETE /account`                 | Bearer       | `{ password }`                             | `{ ok }`                                                                        |
| `GET /services`                   | Bearer       | —                                          | `{ plan, services: [{ id, name, description, plan, status, locked }] }`         |
| `GET /avatar`                     | Bearer       | —                                          | a imagem (`Content-Type` do arquivo) ou 404                                     |
| `PUT /avatar`                     | Bearer       | bytes crus (PNG, JPEG ou WebP, até 512 KB) | `{ avatarVersion }`                                                             |
| `DELETE /avatar`                  | Bearer       | —                                          | `{ ok, avatarVersion: null }`                                                   |
| `GET /vault`                      | Bearer       | —                                          | `{ version, ciphertext, updatedAt }` ou 404 `vault_not_found`                   |
| `PUT /vault`                      | Bearer       | `{ baseVersion, ciphertext }`              | `{ version, updatedAt }`; 409 `vault_conflict` com `version`, `ciphertext` e `updatedAt` atuais; 404 `vault_not_found` se `baseVersion` > 0 e não há cofre |
| `DELETE /vault`                   | Bearer       | `{ password }`                             | `{ ok }` (senha errada: 403 `invalid_password`, como `DELETE /account`)         |
| `GET /devices`                    | Bearer       | —                                          | `{ devices: [{ id, label, createdAt, expiresAt, current }] }`                   |
| `DELETE /devices/:id`             | Bearer       | —                                          | `{ ok }`; 404 para id inexistente ou de outra conta; 400 `current_device` para a sessão atual |

`user` = `{ name, email, plan: "free" | "premium", createdAt }`. `avatarVersion` (em `/me`,
`/login` e `/signup`) é `null` sem foto; com foto, muda a cada troca e nunca volta a um
número usado: o app compara com o que tem em cache e só baixa `GET /avatar` quando muda.

Foto: o tipo é conferido pela assinatura do arquivo (não pelo nome), não pode passar de
512 KB e tem 30 trocas (envio ou remoção) por hora por conta. Fica na tabela `avatars`
(migração 2), fora da linha de `users`, para não carregar a imagem em toda autenticação.

Cofre (Agzos Sync): um blob cifrado por conta, tabela `vaults` (migração 3). O servidor
nunca interpreta nem registra o `ciphertext` (string não vazia, até 14000 caracteres; acima
disso 413 `too_large`). `baseVersion` é 0 quando não há cofre; a versão começa em 1 e sobe 1
a cada escrita aceita, e a comparação com a escrita acontecem na mesma transação. Limite:
120 `PUT /vault` por hora por conta (toda tentativa conta). `DELETE /vault` sem cofre responde
`{ ok }`. `DELETE /account` apaga o cofre; recuperar a senha não o altera.

Aparelhos: cada sessão tem um `id` público aleatório (`sessions.public_id`, 32 hex), nunca o
token nem o sha256 dele. `POST /refresh` troca o token e também o `id` do aparelho. Revogar
um aparelho apaga a sessão, e o token dele deixa de valer na hora.

## Segurança

- Senhas e códigos de recuperação com Argon2id (`Bun.password`, 19 MiB, t=2).
- Tokens de sessão: 32 bytes aleatórios; o banco guarda só o sha256, com validade
  (30 dias) e o rótulo do aparelho.
- Recuperação de senha sem e-mail nesta versão: 8 códigos de uso único gerados no
  cadastro (ou em "gerar novos códigos").
- Limites: por IP (login 30/10 min, recuperação 10/10 min, cadastro 10/h) e por e-mail
  (5 falhas de login → 15 min; 5 falhas de recuperação → 60 min), em memória e com
  contadores de bloqueio no banco. E-mail inexistente recebe a mesma resposta e o mesmo
  bloqueio de um e-mail cadastrado.
- Mensagens genéricas (sem enumerar contas no login e na recuperação). O cadastro de um
  e-mail já usado responde 409 com texto genérico: sem verificação por e-mail não há
  como esconder isso por completo; o limite por IP segura a varredura.
- E-mails normalizados (trim, minúsculas, NFC); senha com no mínimo 10 caracteres.

## Rodar localmente

```sh
cd services/accounts
bun test
PORT=3920 ACCOUNTS_DB=./data/accounts.db bun src/server.ts
curl -s http://127.0.0.1:3920/browser-api/v1/health
```

Variáveis: `PORT` (3920), `HOST` (127.0.0.1), `ACCOUNTS_DB` (`./data/accounts.db`, WAL),
`TRUST_PROXY` (1: IP vem de `X-Real-IP` do nginx), `ALLOWED_ORIGINS` (lista separada por
vírgula; vazia por padrão).

## Deploy (neste servidor)

1. Confira que a porta está livre: `ss -ltn | grep 3920` (sem saída = livre).
2. Pasta do banco: `mkdir -p /var/www/agzos-browser/services/accounts/data && chmod 700 /var/www/agzos-browser/services/accounts/data`.
3. pm2:
   ```sh
   pm2 start /var/www/agzos-browser/services/accounts/deploy/ecosystem.config.cjs
   pm2 save
   curl -s http://127.0.0.1:3920/browser-api/v1/health   # {"ok":true}
   ```
   Se o bun não estiver em `/root/.bun/bin/bun`, defina `BUN_PATH` antes do `pm2 start`.
4. nginx: cole `deploy/nginx-browser-api.conf` (inclui `client_max_body_size 600k`, sem o
   qual o envio de foto volta 413) nos dois `server { }` de
   `agzosagency.com.br` (443 e 80, que recebe o Cloudflare Tunnel), antes do location do OTA, depois
   `nginx -t && systemctl reload nginx`.
5. Teste de fora: `curl -s https://agzosagency.com.br/browser-api/v1/health`.
6. Backup: copie `data/accounts.db` com `sqlite3 data/accounts.db ".backup /caminho/backup.db"`
   (o WAL não deixa uma cópia simples do arquivo consistente).

Atualizar: `git pull` e `pm2 restart agzos-accounts`. Migrações novas entram em
`MIGRATIONS` (`src/db.ts`) e rodam sozinhas no início; nunca edite uma já aplicada.
