// Regras do guarda de passkeys (5.1). O Chromium repassa navigator.credentials.get/create
// (WebAuthn) ao sistema; no Windows isso abre o Windows Hello / "chave de segurança" até
// sem clique (preenchimento condicional de passkey). O guarda roda no mundo da página
// (dentro do chromePageShim) e usa ESTA função para decidir; ela é injetada pelo
// toString(), por isso precisa ser autocontida (sem require nem variáveis de fora).

/**
 * @param {"block"|"click"|"allow"} mode preferência `passkeys`
 * @param {{ kind: "get"|"create"|"conditional-probe"|"uvpaa", conditional?: boolean, userActive?: boolean }} call
 * @returns {"pass"|"reject"|"false"} pass = segue para o Chromium; reject = NotAllowedError;
 *   false = a promessa resolve false (consultas de disponibilidade)
 */
function passkeyDecision(mode, call) {
  if (mode === "allow") return "pass";
  if (mode === "block") {
    return call.kind === "uvpaa" || call.kind === "conditional-probe" ? "false" : "reject";
  }
  // "click" (padrão): nada de pedido condicional nem sem gesto do usuário.
  if (call.kind === "conditional-probe") return "false";
  if (call.kind === "uvpaa") return "pass";
  if (call.conditional) return "reject";
  return call.userActive ? "pass" : "reject";
}

const PASSKEY_MODES = ["block", "click", "allow"];

function cleanPasskeyMode(value) {
  return PASSKEY_MODES.includes(value) ? value : "click";
}

module.exports = { passkeyDecision, cleanPasskeyMode };
