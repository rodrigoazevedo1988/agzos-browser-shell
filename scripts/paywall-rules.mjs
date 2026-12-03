// Gera electron/paywall-rules.cjs a partir das Rules do Burlesco (MIT).
// Baixa rules/** de github.com/burlesco/burlesco, importa como ESM e serializa o
// resultado em dados puros (o código de página vai como TEXTO, via toString()).
//
// O Agzos é um Chromium com webRequest completo, então ele faz o que o Burlesco faz na
// extensão do Firefox E o que ele faz no userscript: bloqueio por rede + código de página.
// Por isso as duas seções são fundidas (o código de página do userscript tem prioridade;
// ele só existe lá em alguns Sites).
//
// Uso: node scripts/paywall-rules.mjs [pasta-de-download]
// A pasta de download é temporária e apagada no fim; sem argumento ela vai para o os.tmpdir().
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = process.argv[2]
  ? path.resolve(process.argv[2])
  : fs.mkdtempSync(path.join(os.tmpdir(), "agzos-burlesco-"));
const RULES = path.join(ROOT, "rules");
const BASE = "https://raw.githubusercontent.com/burlesco/burlesco/master/";
// Sites do Burlesco master (rules/*.js). `oestadodespaulo` é o Estadão e `folhadespaulo`
// é a Folha de S.Paulo: os ids vêm do Burlesco e não são os domínios.
const FILES = [
  "rules/bloomberg.js",
  "rules/br18.js",
  "rules/brpolitico.js",
  "rules/casaejardim.js",
  "rules/correio24horas.js",
  "rules/correiodopovo.js",
  "rules/correiopopular.js",
  "rules/crusoe.js",
  "rules/diarinho.js",
  "rules/diarioabcpaulista.js",
  "rules/diariodaregiao.js",
  "rules/diariodecanoas.js",
  "rules/diariopopular.js",
  "rules/economist.js",
  "rules/elpais.js",
  "rules/eltiempo.js",
  "rules/em.js",
  "rules/epoca.js",
  "rules/exame.js",
  "rules/folhadelondrina.js",
  "rules/folhadespaulo.js",
  "rules/forbes.js",
  "rules/forbespl.js",
  "rules/foreignpolicy.js",
  "rules/ft.js",
  "rules/galileu.js",
  "rules/gauchazh.js",
  "rules/gazetadopovo.js",
  "rules/gazetaonline.js",
  "rules/gramophone.js",
  "rules/haaretz.js",
  "rules/jornalnh.js",
  "rules/jornalvs.js",
  "rules/jota.js",
  "rules/nexo.js",
  "rules/nsctotal.js",
  "rules/nytimes.js",
  "rules/observador.js",
  "rules/oestadodespaulo.js",
  "rules/oglobo.js",
  "rules/pioneiro.js",
  "rules/quatrorodas.js",
  "rules/revistaoeste.js",
  "rules/seudinheiro.js",
  "rules/superinteressante.js",
  "rules/technologyreview.js",
  "rules/uol.js",
  "rules/valoreconomico.js",
  "rules/veja.js",
  "rules/washingtonpost.js",
  "rules/wired.js",
  "rules/wsj.js",
];

fs.mkdirSync(RULES, { recursive: true });

(async () => {
  for (const file of FILES) {
    const target = path.join(ROOT, file);
    if (fs.existsSync(target)) continue;
    const response = await fetch(BASE + file);
    if (!response.ok) throw new Error(`${file}: ${response.status}`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, await response.text());
  }

  const names = fs
    .readdirSync(RULES)
    .filter((name) => name.endsWith(".js"))
    .sort();

  const clean = (value) => JSON.parse(JSON.stringify(value ?? null));
  const list = (value) => (Array.isArray(value) ? value : value ? [value] : []);
  const unique = (items) =>
    [...new Set(items.map((item) => JSON.stringify(item)))].map((item) => JSON.parse(item));

  function dedent(src) {
    const [first, ...rest] = src.split("\n");
    const widths = rest.filter((line) => line.trim()).map((line) => line.match(/^ */)[0].length);
    const cut = widths.length ? Math.min(...widths) : 0;
    return [first, ...rest.map((line) => line.slice(cut))].join("\n");
  }

  // Código de página: só o que roda sem API de userscript (GM_* não existe aqui).
  const source = (fn) => {
    if (typeof fn !== "function") return null;
    const text = dedent(fn.toString());
    return /\bGM_\w+/.test(text) ? null : text;
  };

  const rules = [];
  for (const name of names) {
    const module = await import(pathToFileURL(path.join(RULES, name)).href);
    const rule = module.default;
    const id = name.replace(/\.js$/, "");
    const userscript = rule.userscript ?? {};
    const firefox = rule.firefox ?? {};
    const pick = (key) => source(userscript[key]) ?? source(firefox[key]) ?? source(rule[key]);
    const merged = {
      id,
      name: String(rule.name || id),
      matches: clean(rule.matches),
      blockRequests: unique(
        list(rule.blockRequests).concat(
          list(userscript.blockRequests),
          list(firefox.blockRequests),
        ),
      ),
      setRequestHeader: unique(
        list(rule.setRequestHeader).concat(
          list(userscript.setRequestHeader),
          list(firefox.setRequestHeader),
        ),
      ),
      blockCookies: unique(
        list(rule.blockCookies).concat(list(userscript.blockCookies), list(firefox.blockCookies)),
      ),
      removeElements: unique(
        list(rule.removeElements).concat(
          list(userscript.removeElements),
          list(firefox.removeElements),
        ),
      ),
      clearCookies: Boolean(rule.clearCookies || userscript.clearCookies || firefox.clearCookies),
      siteStart: pick("siteStart"),
      siteIdle: pick("siteIdle"),
      privilegedStart: source(userscript.privilegedStart) ?? source(firefox.privilegedStart),
      privilegedIdle: source(userscript.privilegedIdle) ?? source(firefox.privilegedIdle),
    };
    rules.push(
      Object.fromEntries(
        Object.entries(merged).filter(
          ([, value]) =>
            value !== null && value !== false && !(Array.isArray(value) && !value.length),
        ),
      ),
    );
  }

  const header = `// Regras de paywall portadas do Burlesco (github.com/burlesco/burlesco, MIT).
// GERADO por scripts/paywall-rules.mjs a partir de rules/*.js do Burlesco; não edite à mão.
// Cada entrada é um Site: onde vale (matches) e o que fazer (técnicas). O código de
// página vai como TEXTO, pronto para rodar no mundo da página.
`;

  const body = rules
    .map((rule) => {
      const fields = Object.entries(rule).map(
        ([key, value]) => `    ${key}: ${JSON.stringify(value, null, 2).replace(/\n/g, "\n    ")},`,
      );
      return `  {\n${fields.join("\n")}\n  },`;
    })
    .join("\n");

  fs.writeFileSync(
    "electron/paywall-rules.cjs",
    `${header}\nconst RULES = [\n${body}\n];\n\nmodule.exports = { RULES };\n`,
  );
  console.log("regras:", rules.length);
  console.log("bytes:", fs.statSync("electron/paywall-rules.cjs").size);
  for (const key of ["siteStart", "siteIdle", "privilegedStart", "privilegedIdle"]) {
    console.log(
      key + ":",
      rules
        .filter((rule) => rule[key])
        .map((rule) => rule.id)
        .join(", "),
    );
  }
  if (!process.argv[2]) fs.rmSync(ROOT, { recursive: true, force: true });
})();
