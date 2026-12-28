// Análisis de competencia en «Actualizar Dropi» (1 dic 2026, pedido de Hernán: el stock de la competencia estaba viejo). TODO el catálogo de Dropi del país de
// esta pestaña, con el proveedor de cada producto. Es el mismo recorrido de scripts/scraping-proveedores-navegador.js › scrapingCompetencia, pero corre con la
// sesión de PROVEEDOR de siempre: desde nov 2026 Dropi ya no responde 401 a esa cuenta en el catálogo (comprobado el 1 dic 2026 en Panamá). Manda los mismos
// campos que esa función (los lee normalizarCompetencia del sistema) y los sube a la dirección firmada. Solo lee. El avance queda en window.__competencia.
// En la pestaña de Droplatam (mx.droplatam.com.br, 0.16.1) lee el catálogo de Droplatam con su sesión de proveedor.

async function leerCompetencia(subida) {
  const estado = (window.__competencia = { fase: "catalogo", paginas: 0, productos: 0, inicio: new Date().toISOString(), fin: null, resultado: null, error: null });
  const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const t0 = performance.now();
  try {
    const token = JSON.parse(localStorage.getItem("DROPI_token") || "null");
    const login = JSON.parse(localStorage.getItem("DROPI_LoginResult") || "{}");
    if (!token) throw new Error("No hay sesión de Dropi en esta página.");
    const pais = login?.countries?.[0]?.name || "PANAMA";
    // Droplatam (0.16.1, 27 dic 2026): mx.droplatam.com.br usa la API de Dropi México con su propia cuenta de proveedor; su catálogo se guarda aparte del de Dropi.
    const droplatam = location.hostname === "mx.droplatam.com.br";
    const api = droplatam ? "api.dropi.mx" : location.hostname.replace(/^app\./, "api.");
    const productos = new Map();
    const paginas = [];
    for (let desde = 0; desde < 300000; desde += 100) {
      let r;
      for (let intento = 0; intento < 6; intento++) {
        try {
          r = await fetch(`https://${api}/api/products/v4/index`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, "x-authorization": "Bearer " + token },
            body: JSON.stringify({
              pageSize: 100, startData: desde, privated_product: false, userVerified: false, favorite: false, with_collection: true,
              get_stock: false, no_count: true, search_type: "simple", country: pais, order_by: "created_at", order_type: "desc",
            }),
          });
        } catch {
          await espera(5000);
          continue;
        }
        if (r.status === 401) throw new Error("Dropi no deja ver el catálogo con esta sesión (401): vuelve a entrar a Dropi.");
        if (r.status !== 429 && r.status < 500) break;
        await espera(r.status === 429 ? 30000 : 5000);
      }
      const j = r ? await r.json().catch(() => null) : null;
      if (!r || !r.ok || !j?.isSuccess) throw new Error(`Dropi respondió ${r ? r.status : 0} en la página ${desde / 100 + 1} del catálogo.`);
      const objetos = j.objects || [];
      paginas.push(objetos.length);
      for (const o of objetos) {
        productos.set(o.id, {
          id: o.id, sku: o.sku, name: o.name, type: o.type, sale_price: o.sale_price, suggested_price: o.suggested_price,
          privated_product: o.privated_product, created_at: o.created_at, user: { id: o.user?.id, name: o.user?.name },
          gallery: (o.gallery || []).map((g) => ({ urlS3: g.urlS3, url: g.url, main: g.main })),
          categories: (o.categories || []).map((c) => ({ name: c.name })),
          warehouse_product: (o.warehouse_product || []).map((w) => ({ stock: w.stock })),
          variations: (o.variations || []).map((v) => ({ warehouse_product_variation: (v.warehouse_product_variation || []).map((w) => ({ stock: w.stock })) })),
          videos: (() => {
            let n = null;
            for (const [k, v] of Object.entries(o)) if (/video/i.test(k)) n = (n ?? 0) + (Array.isArray(v) ? v.length : v ? 1 : 0);
            return n;
          })(),
          descripcion_largo: typeof o.description === "string" ? o.description.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().length : null,
        });
      }
      estado.paginas = paginas.length;
      estado.productos = productos.size;
      // Dropi México devuelve páginas de menos de 100 aunque haya más (filtra después de paginar): se sigue hasta una vacía.
      if (!objetos.length) break;
      await espera(300);
    }
    estado.fase = "subida";
    const cuerpo = { tipo: "competencia", pais: droplatam ? "mx" : location.hostname.split(".").pop(), inicio: estado.inicio, duracionMs: Math.round(performance.now() - t0), paginas, productos: [...productos.values()] };
    const r = await fetch(subida.competencia, { method: "PUT", headers: { "x-upsert": "true", "content-type": "application/json" }, body: new Blob([JSON.stringify(cuerpo)], { type: "application/json" }) });
    if (!r.ok) throw new Error(`No se pudo subir la lectura (${r.status}).`);
    estado.resultado = { productos: productos.size, paginas: paginas.length, segundos: Math.round((performance.now() - t0) / 1000) };
  } catch (e) {
    estado.error = String(e?.message ?? e);
  }
  estado.fase = "listo";
  estado.fin = new Date().toISOString();
  return estado;
}
