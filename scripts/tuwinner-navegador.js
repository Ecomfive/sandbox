// Tu Winner al sistema (pedido de Hernán, 2 nov 2026): en app.tuwinner.com, con la sesión de Ecomfive, lee los productos ganadores de Panamá y México
// (los que Tu Winner marca con «ventas diarias») con su ID de Dropi, precio, proveedor, plataforma, stock y el stock de cada día de la última semana, y los sube
// a la dirección firmada que da el sistema. Solo lee: no cambia nada en Tu Winner. La sesión (el token de Tu Winner) no sale de la página.
// Lo corre la extensión «Ecomfive · Dropi» (lector `tuwinner`, copia exacta en extension/ecomfive-dropi/lectores/tuwinner.js) o, a mano, la consola:
//   leerTuWinner({ tuwinner: "<dirección firmada>" }); "iniciado"
//   JSON.stringify(window.__tuwinner)
// Costa Rica no está en Tu Winner.
// 14 dic 2026 (pedido de Hernán): también Colombia, Ecuador y Guatemala; de cada país, los 300 que más venden (Colombia tiene más de 2.000).
// 29 dic 2026: Tu Winner estrenó página y API (newapi.tuwinner.com). La de antes contesta «0 ganadores» sin dar error y la sesión pasó de «old_user_t» a
// «user»: por eso no se leía desde el 14 dic. Los números de cada producto (`pbId`) son los mismos de antes.

async function leerTuWinner(subida) {
  const estado = (window.__tuwinner = { fase: "inicio", productos: 0, inicio: new Date().toISOString(), fin: null, resultado: null, error: null });
  const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
  try {
    let token = null;
    try {
      token = JSON.parse(localStorage.getItem("user") || "{}").token || null;
    } catch {}
    if (!token || location.pathname.startsWith("/auth")) throw new Error("No hay sesión de Tu Winner en esta página: entra con la cuenta de Ecomfive.");
    const PAISES = ["PA", "MX", "CO", "EC", "GT"];
    const hoy = new Date();
    const dia = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;
    const TOPE = 300;
    const salida = { leido_en: new Date().toISOString(), paises: {} };
    for (const pais of PAISES) {
      estado.fase = pais;
      const items = [];
      for (let pagina = 1; pagina <= 20; pagina++) {
        const q = new URLSearchParams({ country: pais, period: "7", sort: "-sales", dailySells: "1", page: String(pagina), perPage: "50", day: dia });
        let r = null;
        for (let intento = 0; intento < 3 && !r; intento++) {
          r = await fetch(`https://newapi.tuwinner.com/api/winners/products?${q}`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
          if (!r) await espera(3000);
        }
        if (!r) throw new Error(`Tu Winner no respondió (${pais}).`);
        if (r.status === 401 || r.status === 403) throw new Error("La sesión de Tu Winner venció: vuelve a entrar con la cuenta de Ecomfive.");
        if (!r.ok) throw new Error(`Tu Winner respondió ${r.status} (${pais}).`);
        const j = await r.json();
        // Si Tu Winner vuelve a cambiar, que se diga: una lista que no viene no es «0 ganadores».
        if (!Array.isArray(j.items)) throw new Error("Tu Winner cambió su página y el lector ya no la entiende: avisa para actualizarlo.");
        for (const it of j.items) {
          const s = it.supplier || {};
          items.push({
            tw_id: String(it.pbId || ""),
            dropi_id: String(it.internalId || ""),
            nombre: it.name || "",
            precio: it.price ?? null,
            sugerido: it.suggestedPrice ?? null,
            proveedor: s.name || null,
            proveedor_id: s.internalId ? String(s.internalId) : null,
            plataforma: (s.platform && s.platform.name) || null,
            categoria: it.categoriesNames || null,
            stock: it.stock ?? null,
            ventas7: it.sales ?? null,
            imagen_v: it.imageVersion || 0,
            dias: (it.entries || []).map((e) => [String(e.date).slice(0, 10), Number(e.countNumber)]),
          });
        }
        estado.productos += j.items.length;
        // Su «totalPages» no sirve (dice 2 aunque haya más): manda «hasMore».
        if (!j.hasMore || items.length >= TOPE) break;
        await espera(700);
      }
      salida.paises[pais] = items.slice(0, TOPE);
    }
    estado.fase = "subida";
    const r = await fetch(subida.tuwinner, { method: "PUT", headers: { "x-upsert": "true", "content-type": "application/json" }, body: new Blob([JSON.stringify(salida)], { type: "application/json" }) });
    if (!r.ok) throw new Error(`No se pudo pasar la lectura al sistema (${r.status}).`);
    estado.resultado = Object.fromEntries(Object.entries(salida.paises).map(([k, v]) => [k, v.length]));
  } catch (e) {
    estado.error = String((e && e.message) || e);
  }
  estado.fase = "listo";
  estado.fin = new Date().toISOString();
  return estado;
}
