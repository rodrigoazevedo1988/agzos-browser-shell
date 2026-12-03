// Regras de paywall portadas do Burlesco (github.com/burlesco/burlesco, MIT).
// GERADO por scripts/paywall-rules.mjs a partir de rules/*.js do Burlesco; não edite à mão.
// Cada entrada é um Site: onde vale (matches) e o que fazer (técnicas). O código de
// página vai como TEXTO, pronto para rodar no mundo da página.

const RULES = [
  {
    id: "bloomberg",
    name: "Bloomberg",
    matches: [
      "*://www.bloomberg.com/*"
    ],
    privilegedIdle: "() => {\n  localStorage.clear();\n  sessionStorage.clear();\n}",
  },
  {
    id: "br18",
    name: "BR18",
    matches: [
      "*://*.br18.com.br/*"
    ],
  },
  {
    id: "brpolitico",
    name: "BRPOLÍTICO",
    matches: [
      "*://*.brpolitico.com.br/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://*.estadao.com.br/paywall/*"
        ],
        "types": [
          "xmlhttprequest"
        ]
      }
    ],
  },
  {
    id: "casaejardim",
    name: "Casa e Jardim",
    matches: [
      "*://*.revistacasaejardim.globo.com/*"
    ],
    siteStart: "() => {\n  window.hasPaywall = false;\n}",
  },
  {
    id: "correio24horas",
    name: "Correio24Horas",
    matches: [
      "*://*.correio24horas.com.br/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://correio-static.cworks.cloud/vendor/bower_components/paywall.js/paywall.js*"
        ],
        "types": [
          "script"
        ]
      }
    ],
    siteIdle: "() => {\n  jQuery('[class^=paywall]').remove();\n  jQuery('[class^=blocked]').removeClass();\n  jQuery('[id^=paywall]').removeClass('hide').removeClass('is-active');\n  jQuery('.noticias-single__content__text').attr('style', 'height:auto;');\n  jQuery('[id^=paywall]').remove();\n  // The article's height is reset as the layout changes.\n  setInterval(function () {\n    jQuery('[itemprop^=articleBody]').css('height', '100%');\n    console.log('Burlesco: forçando altura...');\n  }, 1000);\n}",
  },
  {
    id: "correiodopovo",
    name: "Correio do Povo",
    matches: [
      "*://*.correiodopovo.com.br/*"
    ],
    privilegedStart: "() => {\n  const cleanPaywall = () => {\n    const div = document.querySelector('[id^=\"pwm\"] > div');\n    const iframe = document.querySelector('[id^=\"pwm\"] > iframe');\n    document.querySelector('body').style.overflow = 'initial';\n    iframe?.parentNode.removeChild(iframe);\n    div?.parentNode.removeChild(div);\n  };\n  setTimeout(cleanPaywall, 4000);\n  cleanPaywall();\n}",
  },
  {
    id: "correiopopular",
    name: "Correio Popular",
    matches: [
      "*://correio.rac.com.br/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://correio.rac.com.br/includes/js/novo_cp/fivewall.js*"
        ],
        "types": [
          "script"
        ]
      }
    ],
  },
  {
    id: "crusoe",
    name: "Crusoé",
    matches: [
      "*://crusoe.uol.com.br/*",
      "*://crusoe.com.br/*"
    ],
    siteStart: "() => {\n  document.cookie = 'crs_subscriber=1';\n}",
    privilegedStart: "() => {\n  document.cookie = 'crs_subscriber=1';\n}",
  },
  {
    id: "diarinho",
    name: "Diarinho",
    matches: [
      "*://*.diarinho.com.br/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://*.diarinho.com.br/wp-admin/admin-ajax.php"
        ],
        "types": [
          "xmlhttprequest"
        ]
      },
      {
        "urls": [
          "*://diarinho.com.br/wp-admin/admin-ajax.php"
        ]
      }
    ],
  },
  {
    id: "diarioabcpaulista",
    name: "Diário ABC Paulista",
    matches: [
      "*://*.dgabc.com.br/*"
    ],
    siteStart: "() => {\n  localStorage.emailNoticiaExclusiva = 'colaborador@dgabc.com.br';\n  $('.NoticiaExclusivaNaoLogado').hide();\n  $('.NoticiaExclusivaLogadoSemPermissao').hide();\n  $('.linhaSuperBanner').show();\n  $('.footer').show();\n  $('.NoticiaExclusivaLogado').show();\n}",
    siteIdle: "() => {\n  localStorage.emailNoticiaExclusiva = 'colaborador@dgabc.com.br';\n  $('.NoticiaExclusivaNaoLogado').hide();\n  $('.NoticiaExclusivaLogadoSemPermissao').hide();\n  $('.linhaSuperBanner').show();\n  $('.footer').show();\n  $('.NoticiaExclusivaLogado').show();\n}",
  },
  {
    id: "diariodaregiao",
    name: "Diário da Região",
    matches: [
      "*://*.diariodaregiao.com.br/*"
    ],
    siteIdle: "() => {\n  document.getElementsByClassName('noticia-texto')[0].style.display = 'block';\n  document.querySelector('.conteudo > .row').style.display = 'none';\n}",
    privilegedIdle: "() => {\n  document.getElementsByClassName('noticia-texto')[0].style.display = 'block';\n  document.querySelector('.conteudo > .row').style.display = 'none';\n}",
  },
  {
    id: "diariodecanoas",
    name: "Diário de Canoas",
    matches: [
      "*://*.diariodecanoas.com.br/*",
      "*://*.fivewall.com.br/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://*.fivewall.com.br/*"
        ],
        "types": [
          "xmlhttprequest"
        ]
      }
    ],
  },
  {
    id: "diariopopular",
    name: "Diário Popular",
    matches: [
      "*://*.diariopopular.com.br/*"
    ],
    blockCookies: [
      {
        "urls": [
          "*://www.diariopopular.com.br/*"
        ]
      }
    ],
    clearCookies: true,
  },
  {
    id: "economist",
    name: "The Economist",
    matches: [
      "*://www.economist.com/*"
    ],
    siteIdle: "() => {\n  var artBodyContainer = document.querySelector('article.article');\n  var artBody = artBodyContainer.innerHTML;\n  checkPaywall();\n  function checkPaywall() {\n    let paywallBox = document.querySelector('.layout-article-regwall');\n    if (paywallBox) {\n      artBodyContainer.innerHTML = artBody;\n    } else {\n      setTimeout(checkPaywall, 100);\n    }\n  }\n}",
  },
  {
    id: "elpais",
    name: "EL PAÍS",
    matches: [
      "*://*.elpais.com/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://prisa-el-pais-brasil-prod.cdn.arcpublishing.com/arc/subs/p.js",
          "*://prisa-el-pais-prod.cdn.arcpublishing.com/arc/subs/p.js",
          "*://brasil.elpais.com/pf/resources/dist/js/article.js*"
        ],
        "types": [
          "script"
        ]
      }
    ],
  },
  {
    id: "eltiempo",
    name: "El Tiempo",
    matches: [
      "*://www.eltiempo.com/*"
    ],
    blockRequests: [
      {
        "urls": [
          "https://www.eltiempo.com/js/desktopArticle.js*"
        ]
      }
    ],
  },
  {
    id: "em",
    name: "Estado de Minas",
    matches: [
      "*://*.em.com.br/*"
    ],
    siteStart: "() => {\n  window.id_acesso_noticia = 0;\n\n  window.style = document.createElement('style');\n  window.style.type = 'text/css';\n\n  window.css = `\n    .news-blocked {\n      display: none !important\n    }\n\n    .news-blocked-no-scroll {\n      overflow: auto !important;\n      width: auto !important;\n      position: unset !important;\n    }\n\n    div[itemprop=\"articleBody\"] {\n      height: auto !important;\n    }\n  `;\n\n  window.style.appendChild(document.createTextNode(window.css));\n  document.head.appendChild(window.style);\n}",
    privilegedIdle: "() => {\n  window.id_acesso_noticia = 0;\n\n  const style = document.createElement('style');\n  style.type = 'text/css';\n\n  const css = `\n    .news-blocked {\n      display: none !important\n    }\n    .news-blocked-no-scroll {\n      overflow: auto !important;\n      width: auto !important;\n      position: unset !important;\n    }\n\n    div[itemprop=\"articleBody\"] {\n      height: auto !important;\n    }\n  `;\n\n  style.appendChild(document.createTextNode(css));\n  document.head.appendChild(style);\n}",
  },
  {
    id: "epoca",
    name: "Época",
    matches: [
      "*://*.epoca.globo.com/*"
    ],
    siteStart: "() => {\n  window.hasPaywall = false;\n}",
  },
  {
    id: "exame",
    name: "Exame",
    matches: [
      "*://*.exame.com/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://exame.com/wp-content/themes/exame-new/js/pywll.js"
        ],
        "types": [
          "script"
        ]
      },
      {
        "urls": [
          "*://exame.com/wp-content/themes/exame-new/js/extd-acc.js?v=*"
        ],
        "types": [
          "script"
        ]
      }
    ],
    siteIdle: "() => {\n  window.setTimeout(function () {\n    document.querySelector('body').classList.remove('disabledByPaywall');\n    document.querySelector('.piano-offer-overlay').remove();\n    document.querySelector('#piano_offer').remove();\n  }, 10000);\n}",
  },
  {
    id: "folhadelondrina",
    name: "Folha de Londrina",
    matches: [
      "*://*.folhadelondrina.com.br/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://www.folhadelondrina.com.br/login.php*"
        ]
      }
    ],
  },
  {
    id: "folhadespaulo",
    name: "Folha de S.Paulo",
    matches: [
      "*://*.folha.uol.com.br/*",
      "*://*.folha.com.br/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://static.folha.uol.com.br/paywall/*"
        ]
      },
      {
        "urls": [
          "*://paywall.folha.uol.com.br/*"
        ],
        "except": [
          "*://paywall.folha.uol.com.br/status.php"
        ]
      },
      {
        "urls": [
          "*://paywall.folha.uol.com.br/*"
        ],
        "types": [
          "script"
        ]
      },
      {
        "urls": [
          "*://paywall.folha.uol.com.br/*"
        ],
        "except": [
          "*://paywall.folha.uol.com.br/status.php"
        ],
        "types": [
          "xmlhttprequest"
        ]
      }
    ],
    siteStart: "() => {\n  const originalFetch = window.fetch;\n  window.fetch = function (resource) {\n    const url = typeof resource === 'string'\n      ? resource\n      : (resource && resource.url) || String(resource);\n    if (url.includes('paywall.folha.uol.com.br/wall.json')) {\n      return Promise.resolve(new Response(\n        JSON.stringify({ paywall: 'off', status: 'ok' }),\n        { status: 200, headers: { 'Content-Type': 'application/json' } }));\n    }\n    return originalFetch.apply(this, arguments);\n  };\n}",
    siteIdle: "() => {\n  window.omtrClickUOL = function () {};\n  setTimeout(() => {\n    $('#bt-read-more-content').next().show();\n    $('#bt-read-more-content').next().show().prev().remove();\n  }, 100);\n}",
  },
  {
    id: "forbes",
    name: "Forbes",
    matches: [
      "*://*.forbes.com/*"
    ],
    privilegedIdle: "() => {\n  setInterval(() => {\n    document.querySelector('.zephr-modal-open')?.classList.remove('zephr-modal-open');\n    document.querySelector('.zephr-backdrop')?.remove();\n    document.querySelector('.zephr-generic-modal')?.remove();\n  }, 2000);\n}",
  },
  {
    id: "forbespl",
    name: "Forbes.pl / Newsweek.pl",
    matches: [
      "*://*.forbes.pl/*",
      "*://*.newsweek.pl/*"
    ],
    privilegedIdle: "() => {\n  let contentPremium = document.querySelector('.contentPremium');\n  if (contentPremium) {\n    contentPremium.classList.remove('contentPremium');\n  }\n}",
  },
  {
    id: "foreignpolicy",
    name: "Foreign Policy",
    matches: [
      "*://foreignpolicy.com/*"
    ],
    siteIdle: "() => {\n  document.getElementById('paywall_bg').remove();\n  document.body.classList.remove('overlay-no-scroll');\n  document.body.style.overflow = 'visible';\n  document.documentElement.classList.remove('overlay-no-scroll');\n}",
  },
  {
    id: "ft",
    name: "Financial Times",
    matches: [
      "*://*.ft.com/*"
    ],
  },
  {
    id: "galileu",
    name: "Revista Galileu",
    matches: [
      "*://*.revistagalileu.globo.com/*"
    ],
    siteIdle: "() => {\n  const cleanGalileu = () => {\n    const div = document.querySelector('#detecta-adblock');\n    document.querySelector('body').style.overflow = 'initial';\n    div?.parentNode.removeChild(div);\n  };\n  cleanGalileu();\n  setTimeout(cleanGalileu, 4000);\n}",
    privilegedIdle: "() => {\n  const cleanGalileu = () => {\n    const div = document.querySelector('#detecta-adblock');\n    document.querySelector('body').style.overflow = 'initial';\n    div?.parentNode.removeChild(div);\n  };\n  cleanGalileu();\n  setTimeout(cleanGalileu, 4000);\n}",
  },
  {
    id: "gauchazh",
    name: "GaúchaZH",
    matches: [
      "*://gauchazh.clicrbs.com.br/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://gauchazh.clicrbs.com.br/static/signwall.*.min.js"
        ],
        "types": [
          "script"
        ]
      }
    ],
    siteIdle: "() => {\n  (async () => {\n    const data = JSON.parse(decodeURI(window.__ISOMORPHIC_DATA__)).state.apollo.ROOT_QUERY;\n    const key = Object.keys(data).filter(key => key.includes('article'))[0];\n\n    const parts = data[key].article_body_components\n      .map(item => `<div class=\"article-paragraph\">${item.html || item.data.embed}</div>`);\n    const content = parts.reduce((acc, curr) => acc + curr);\n\n    while (true) {\n      const article = document.querySelector('.article-paragraph');\n      if (article === null) {\n        await new Promise(r => setTimeout(r, 1000));\n        continue;\n      }\n\n      article.insertAdjacentHTML('afterend', content);\n      document.querySelectorAll('.article-paragraph').forEach(item => {\n        item.style.opacity = '1';\n      });\n      document.querySelectorAll('a').forEach(item => {\n        item.addEventListener('click', (e) => {\n          e.stopImmediatePropagation();\n          return false;\n        });\n      });\n\n      const style = document.createElement('style');\n      style.textContent = '.paid-content-template::before { display: none; }';\n      // Known bug, kept by the migration: this should append `style`.\n      // Fix it and remove this comment in https://github.com/burlesco/burlesco/issues/428\n      // eslint-disable-next-line no-undef -- see #428\n      (document.head || document.documentElement).appendChild(script);\n\n      break;\n    }\n  })();\n}",
  },
  {
    id: "gazetadopovo",
    name: "Gazeta do Povo",
    matches: [
      "*://*.gazetadopovo.com.br/*",
      "*://www.netdeal.com.br/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://www.netdeal.com.br/*"
        ],
        "types": [
          "script"
        ]
      }
    ],
  },
  {
    id: "gazetaonline",
    name: "Gazeta Online",
    matches: [
      "*://www.gazetaonline.com.br/*"
    ],
    blockCookies: [
      {
        "urls": [
          "*://www.gazetaonline.com.br/*"
        ]
      }
    ],
  },
  {
    id: "gramophone",
    name: "Gramophone",
    matches: [
      "*://*.gramophone.co.uk/*"
    ],
  },
  {
    id: "haaretz",
    name: "Haaretz",
    matches: [
      "*://*.haaretz.com/*",
      "*://*.haaretz.co.il/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://*.haaretz.co.il/*/inter.js",
          "*://*.themarker.com/*/inter.js"
        ]
      }
    ],
  },
  {
    id: "jornalnh",
    name: "Jornal NH",
    matches: [
      "*://www.jornalnh.com.br/*",
      "*://*.fivewall.com.br/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://*.fivewall.com.br/*"
        ],
        "types": [
          "script"
        ]
      }
    ],
  },
  {
    id: "jornalvs",
    name: "Jornal VS",
    matches: [
      "*://www.jornalvs.com.br/*",
      "*://*.fivewall.com.br/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://*.fivewall.com.br/*"
        ],
        "types": [
          "script"
        ]
      }
    ],
  },
  {
    id: "jota",
    name: "JOTA",
    matches: [
      "*://*.jota.info/*"
    ],
    setRequestHeader: [
      {
        "urls": [
          "*://www.jota.info/*"
        ],
        "name": "User-Agent",
        "value": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"
      }
    ],
    siteIdle: "() => {\n  document.getElementsByClassName('jota-paywall')[0].remove();\n}",
  },
  {
    id: "nexo",
    name: "Nexo",
    matches: [
      "*://*.nexojornal.com.br/*"
    ],
    blockRequests: [
      {
        "urls": [
          "https://acesso.nexojornal.com.br/paywall/*"
        ],
        "types": [
          "xmlhttprequest"
        ]
      }
    ],
    siteStart: "() => {\n  const style = window.style = document.createElement('style');\n  style.type = 'text/css';\n\n  const css = `\n    body {\n      overflow: auto !important;\n    }\n\n    div[class*='PaywallBumper__wrap-container'],\n    div[class*='Datawall__wrap-container'] {\n      display: none !important;\n    }\n  `;\n\n  style.appendChild(document.createTextNode(css));\n  document.head.appendChild(style);\n}",
    siteIdle: "() => {\n  const selectors = [\n    \"div[class*='PaywallBumper__wrap-container'\",\n    \"div[class*='Datawall__wrap-container'\",\n  ];\n\n  selectors.forEach(selector => {\n    const element = document.querySelector(selector);\n    if (element) element.remove();\n  });\n}",
  },
  {
    id: "nsctotal",
    name: "NSC Total",
    matches: [
      "*://*.nsctotal.com.br/*",
      "*://api.tinypass.com/*",
      "*://cdn.tinypass.com/*",
      "*://dashboard.tinypass.com/*"
    ],
    blockRequests: [
      {
        "urls": [
          "https://paywall.nsctotal.com.br/behaviors",
          "*://dashboard.tinypass.com/xbuilder/experience/load*",
          "*://cdn.tinypass.com/api/tinypass.min.js"
        ]
      },
      {
        "urls": [
          "https://paywall.nsctotal.com.br/behaviors"
        ],
        "types": [
          "xmlhttprequest"
        ]
      },
      {
        "urls": [
          "*://*.tinypass.com/*"
        ],
        "types": [
          "script"
        ]
      }
    ],
  },
  {
    id: "nytimes",
    name: "The New York Times",
    matches: [
      "*://*.nytimes.com/*",
      "*://*.nyt.com/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://*.nytimes.com/js/mtr.js"
        ]
      }
    ],
    clearCookies: true,
  },
  {
    id: "observador",
    name: "Observador",
    matches: [
      "*://*.observador.pt/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://api.tinypass.com/*"
        ]
      },
      {
        "urls": [
          "*://*.tinypass.com/*"
        ],
        "types": [
          "script"
        ]
      }
    ],
    siteIdle: "() => {\n  document.querySelector('.piano-article-blocker').remove();\n  document.querySelector('.article-body-wrapper').style.maxHeight = 'inherit';\n  document.querySelector('.premium-article').classList.add('article-shown');\n}",
    privilegedIdle: "() => {\n  setInterval(() => {\n    document.querySelector('.piano-article-blocker').remove();\n    document.querySelector('.article-body-wrapper').style.maxHeight = 'inherit';\n    document.querySelector('.premium-article').classList.add('article-shown');\n  }, 5000);\n}",
  },
  {
    id: "oestadodespaulo",
    name: "O Estado de S. Paulo",
    matches: [
      "*://*.estadao.com.br/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://*.zephr.com/zephr-browser/*/zephr-browser.umd.js"
        ],
        "types": [
          "script"
        ]
      },
      {
        "urls": [
          "*://*.estadao.com.br/paywall/*"
        ]
      }
    ],
    siteStart: "() => {\n  Object.defineProperty(window, 'pwz', {\n    configurable: true,\n    writable: false,\n    value: function () {\n      console.log('paywall bloqueado');\n    },\n  });\n}",
  },
  {
    id: "oglobo",
    name: "O Globo",
    matches: [
      "*://*.oglobo.globo.com/*",
      "*://ogjs.infoglobo.com.br/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://ogjs.infoglobo.com.br/*/js/controla-acesso-aux.js",
          "*://static.infoglobo.com.br/paywall/register-piano/*/scripts/nova-tela-register.js",
          "*://static.infoglobo.com.br/paywall/js/tiny.js"
        ]
      }
    ],
    siteStart: "() => {\n  window.hasPaywall = false;\n}",
  },
  {
    id: "pioneiro",
    name: "Pioneiro",
    matches: [
      "*://pioneiro.clicrbs.com.br/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://www.rbsonline.com.br/cdn/scripts/SLoader.js"
        ],
        "types": [
          "script"
        ]
      }
    ],
  },
  {
    id: "quatrorodas",
    name: "Quatro Rodas",
    matches: [
      "*://quatrorodas.abril.com.br/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://*.abril.com.br/wp-content/plugins/abril-plugins/abril-paywall/js/paywall.js*"
        ]
      },
      {
        "urls": [
          "https://*.abril.com.br/wp-content/plugins/abril-plugins/abril-paywall/js/paywall.js*"
        ],
        "types": [
          "script"
        ]
      }
    ],
    siteIdle: "() => {\n  window.setTimeout(function () {\n    document.querySelector('body').classList.remove('disabledByPaywall');\n    document.querySelector('.piano-offer-overlay').remove();\n    document.querySelector('#piano_offer').remove();\n  }, 10000);\n}",
  },
  {
    id: "revistaoeste",
    name: "Revista Oeste",
    matches: [
      "*://revistaoeste.com/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://revistaoeste.com/wp-content/uploads/custom-css-js/248859.js?v=*",
          "*://revistaoeste.com/wp-content/themes/revistaoeste/assets/js/main.js?ver=*"
        ],
        "types": [
          "script"
        ]
      }
    ],
  },
  {
    id: "seudinheiro",
    name: "Seu Dinheiro",
    matches: [
      "*://*.seudinheiro.com/*"
    ],
    blockRequests: [
      {
        "urls": [
          "https://*.seudinheiro.com/app/themes/seudinheiro/src/js/lib/premium-home.js*",
          "https://*.seudinheiro.com/app/themes/seudinheiro/js/premium-production.js*"
        ],
        "types": [
          "script"
        ]
      }
    ],
    siteIdle: "() => {\n  document.querySelector('#premium-paywall').remove();\n  document.body.style.overflow = '';\n}",
    privilegedIdle: "() => {\n  document.querySelector('#premium-paywall').remove();\n  document.body.style.overflow = '';\n}",
  },
  {
    id: "superinteressante",
    name: "Superinteressante",
    matches: [
      "*://super.abril.com.br/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://*.abril.com.br/wp-content/plugins/abril-plugins/abril-paywall/js/paywall.js*"
        ]
      },
      {
        "urls": [
          "https://*.abril.com.br/wp-content/plugins/abril-plugins/abril-paywall/js/paywall.js*"
        ],
        "types": [
          "script"
        ]
      }
    ],
    siteIdle: "() => {\n  window.setTimeout(function () {\n    document.querySelector('body').classList.remove('disabledByPaywall');\n    document.querySelector('.piano-offer-overlay').remove();\n    document.querySelector('#piano_offer').remove();\n  }, 10000);\n}",
  },
  {
    id: "technologyreview",
    name: "MIT Technology Review",
    matches: [
      "*://*.technologyreview.com/*"
    ],
    privilegedIdle: "() => {\n  document.querySelector('#template-container').remove();\n  localStorage.clear();\n\n  // Expires a cookie with no path and with every path prefix, each with\n  // no domain and with every domain it may have been set for\n  // (https://stackoverflow.com/a/28081337/1840019).\n  const domains = [\n    document.domain,\n    document.domain.replace(/^www\\./, ''),\n    document.domain.replace(/^(\\w+\\.)+?(\\w+\\.\\w+)$/, '$2'),\n  ];\n  let pathStr = '';\n  const cookPaths = [''].concat(location.pathname.split('/')\n    .map(pathWord => '/' + pathWord)\n    .map(pathNode => {\n      if (pathStr) {\n        pathStr += pathNode;\n        return pathStr;\n      }\n      pathStr = '; path=';\n      return pathStr + pathNode;\n    }));\n  const expired = '; expires=Thu, 01-Jan-1970 00:00:01 GMT;';\n  const eraseCookie = cookieName => cookPaths.forEach(path => {\n    document.cookie = cookieName + '=' + path + expired;\n    for (const domain of domains) {\n      document.cookie = cookieName + '=' + path + '; domain=' + domain + expired;\n    }\n  });\n\n  ['xbc', '_pcid', '_pcus', '__tbc', '__pvi', '_pctx'].forEach(eraseCookie);\n}",
  },
  {
    id: "uol",
    name: "UOL",
    matches: [
      "*://*.uol.com.br/*",
      "*://www.uol/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://tm.jsuol.com.br/modules/content-gate.js"
        ],
        "types": [
          "script"
        ]
      }
    ],
    setRequestHeader: [
      {
        "urls": [
          "*://noticias.uol.com.br/midiaglobal/nytimes/*"
        ],
        "name": "User-Agent",
        "value": "Mozilla/5.0 (iPhone; CPU iPhone OS 6_0 like Mac OS X) AppleWebKit/536.26 (KHTML, like Gecko) Version/6.0 Mobile/10A5376e Safari/8536.25"
      }
    ],
  },
  {
    id: "valoreconomico",
    name: "Valor Econômico",
    matches: [
      "*://*.valor.globo.com/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://static.infoglobo.com.br/paywall/js/*"
        ],
        "types": [
          "script"
        ]
      }
    ],
    siteIdle: "() => {\n  const element = document.querySelector('[class*=\"paywall\"]');\n  if (element) element.remove();\n}",
  },
  {
    id: "veja",
    name: "Veja",
    matches: [
      "*://veja.abril.com.br/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://*.abril.com.br/wp-content/plugins/abril-plugins/abril-paywall/js/paywall.js*"
        ]
      },
      {
        "urls": [
          "https://*.abril.com.br/wp-content/plugins/abril-plugins/abril-paywall/js/paywall.js*"
        ],
        "types": [
          "script"
        ]
      }
    ],
    siteIdle: "() => {\n  window.setTimeout(function () {\n    document.querySelector('body').classList.remove('disabledByPaywall');\n    document.querySelector('.piano-offer-overlay').remove();\n    document.querySelector('#piano_offer').remove();\n  }, 10000);\n}",
  },
  {
    id: "washingtonpost",
    name: "The Washington Post",
    matches: [
      "*://*.washingtonpost.com/*"
    ],
    blockRequests: [
      {
        "urls": [
          "*://*.washingtonpost.com/wp-stat/pwapi/*"
        ]
      }
    ],
  },
  {
    id: "wired",
    name: "Wired",
    matches: [
      "*://*.wired.com/*"
    ],
    clearCookies: true,
    siteIdle: "() => {\n  window.onload = function () {\n    const style = document.createElement('style');\n    style.type = 'text/css';\n    const css = '.paywall-container-component {display: none !important}';\n    style.appendChild(document.createTextNode(css));\n    document.head.appendChild(style);\n  };\n  document.cookie = '';\n  localStorage.clear();\n  sessionStorage.clear();\n}",
  },
  {
    id: "wsj",
    name: "The Wall Street Journal",
    matches: [
      "*://*.wsj.com/*"
    ],
  },
];

module.exports = { RULES };
