// «Ecomfive · Dropi» › videos (0.16.0, 24 dic 2026, Hernán: que el sistema busque solo los videos del producto elegido): corre en la ventana que la
// extensión abre con una búsqueda de la Biblioteca de anuncios de Meta o de TikTok. Lee los videos que se ven y baja la página para que carguen más;
// cada llamada a __ecoVideos() junta lo nuevo con lo anterior. SOLO LECTURA: no pulsa nada, no escribe nada y no toma nada de la sesión. Si la página
// pide iniciar sesión o una verificación, lo dice y no intenta pasarla. El resultado tiene la misma forma que el favorito «Guardar videos».
(() => {
  if (window.__ecoVideos) return;
  const vistos = new Map();
  const visible = (e) => !!e && e.getClientRects().length > 0;

  function leerMeta() {
    const ids = [...document.querySelectorAll("span,div")].filter((e) => !e.children.length && /^(Identificador de la biblioteca|Library ID)/.test(e.textContent));
    for (const id of ids) {
      const clave = (id.textContent.match(/\d{6,}/) || [])[0];
      if (!clave || (vistos.get(clave) || {}).v) continue;
      // La tarjeta: se sube desde el identificador hasta antes de juntar dos anuncios.
      let n = id;
      let tarjeta = n;
      while (n.parentElement) {
        const p = n.parentElement;
        if (ids.filter((x) => p.contains(x)).length > 1 || p.innerText.length > 6000 || /Ordenar por|Sort by|Order by/.test(p.innerText)) break;
        tarjeta = p;
        n = p;
      }
      const pagina = [...tarjeta.querySelectorAll("a[href]")].find((a) => /^https:\/\/www\.facebook\.com\/[^/?#]+\/?$/.test(a.href));
      const video = tarjeta.querySelector("video");
      const src = video ? video.currentSrc || video.src || "" : "";
      vistos.set(clave, {
        x: (tarjeta.innerText || "").slice(0, 1500),
        p: pagina ? pagina.href.slice(0, 300) : null,
        v: /^https:/.test(src) ? src.slice(0, 2000) : null,
        d: video && Number.isFinite(video.duration) ? Math.round(video.duration) : null,
      });
    }
  }

  function leerTiktok() {
    for (const a of document.querySelectorAll('a[href*="/video/"]')) {
      const m = a.href.match(/^https:\/\/www\.tiktok\.com\/@[^/?#]+\/video\/\d+/);
      if (!m) continue;
      const img = a.querySelector("img");
      const texto = ((img && img.alt) || a.title || a.innerText || "").replace(/\s+creado por [\s\S]*$/, "").slice(0, 300);
      const ya = vistos.get(m[0]);
      if (!ya || texto.length > ya.x.length) vistos.set(m[0], { l: m[0], x: texto });
    }
  }

  window.__ecoVideos = () => {
    const meta = /(^|\.)facebook\.com$/.test(location.hostname);
    const texto = (document.body && document.body.innerText) || "";
    if (meta) leerMeta();
    else leerTiktok();
    const n = vistos.size;
    const verificacion =
      [...document.querySelectorAll('[id*="captcha" i],[class*="captcha" i]')].some(visible) || /\/checkpoint\//.test(location.pathname) || (!n && /Arrastra la pieza|Verifica para continuar|Verify to continue|Drag the slider/i.test(texto));
    const sesion = !n && (/^\/login/.test(location.pathname) || (!meta && /Inicia sesi[oó]n para|Log in to (TikTok|see)|Inicia sesi[oó]n en TikTok/i.test(texto)));
    const vacio = !n && /No hay anuncios que coincidan|No ads match|No se encontraron resultados|No results found/i.test(texto);
    window.scrollTo(0, document.documentElement.scrollHeight);
    return {
      n,
      verificacion,
      sesion,
      vacio,
      oculta: document.hidden,
      lectura: {
        v: 1,
        o: meta ? "meta" : "tiktok",
        u: location.href.slice(0, 600),
        r: meta ? ((texto.match(/~?\s*[\d][\d.,\s]*\s+(resultados?|results?)/i) || [""])[0] || "").slice(0, 80) : "",
        t: [...vistos.values()].slice(0, 100),
      },
    };
  };
})();
