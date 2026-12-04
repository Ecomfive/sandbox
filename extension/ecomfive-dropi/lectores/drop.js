// Drop al sistema (pedido de Hernán, 7 nov 2026: «el botón de actualizar así como en Panamá» para Costa Rica). En app.soydrop.com, con la cuenta de
// PROVEEDOR de Costa Rica, lee «Mis productos» (precio, estado, inventario: Gestión de IDs Drop e Inventario) y todos los pedidos (lo que salió de la
// bodega de Drop por producto y día: Inventario › Cuadro), y lo sube a las direcciones firmadas que da el sistema. Solo lee: no cambia nada en Drop.
// La sesión de Drop (una cookie) no sale de la página. De los pedidos solo se sube lo del producto: número, estado, fechas, producto y cantidad, y el
// vendedor (el cliente de Drop que lo vendió: su id y el nombre de su tienda, 4 dic 2026, 0.8.6); nada del comprador (nombre, teléfono, dirección).
// Lo corre la extensión «Ecomfive · Dropi» (lector `drop_cr`) o, a mano, la consola:
//   leerDropProveedor({ drop: "<dirección firmada>", dropventas: "<dirección firmada>" }); "iniciado"
//   JSON.stringify(window.__leerDrop)
// «Mis productos» se lee como lo hacía scripts/scraping-proveedores-navegador.js › leerDrop (la tabla, página por página). Los pedidos vienen dentro de cada
// página de /vendor/orders (los datos con que Drop la dibuja, «initialOrders»), de a 500.

async function leerDropProveedor(subida) {
  const estado = (window.__leerDrop = { fase: "inicio", productos: 0, pedidos: 0, inicio: new Date().toISOString(), fin: null, resultado: null, error: null });
  const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));
  try {
    if (location.hostname !== "app.soydrop.com") throw new Error("Esto se corre en app.soydrop.com.");
    // Con otra cuenta, Drop manda «Mis productos» de proveedor al catálogo (dropshipper) o a entrar.
    const prueba = await fetch("/vendor/products", { credentials: "include" });
    if (!new URL(prueba.url).pathname.startsWith("/vendor")) throw new Error("La sesión de Drop no es la de proveedor: entra con la cuenta de proveedor de Costa Rica.");

    // 1) «Mis productos»: la tabla de cada página, en un marco oculto.
    estado.fase = "productos";
    const t0 = performance.now();
    async function filasDePagina(n) {
      const marco = document.createElement("iframe");
      marco.style.cssText = "position:fixed;left:-5000px;top:0;width:1400px;height:900px;border:0";
      marco.src = `/vendor/products?page=${n}`;
      document.body.appendChild(marco);
      try {
        let vacia = 0;
        for (let i = 0; i < 120; i++) {
          await pausa(250);
          const doc = marco.contentDocument;
          const filas = doc ? [...doc.querySelectorAll("table tbody tr")].filter((tr) => tr.querySelector("a[href*='/details/']")) : [];
          if (filas.length) {
            await pausa(300);
            const cabeza = [...doc.querySelectorAll("table thead th")].map((th) => th.innerText.trim().toLowerCase());
            const col = (nombre) => cabeza.findIndex((c) => c.startsWith(nombre));
            const celda = (tr, nombre) => (col(nombre) >= 0 ? (tr.querySelectorAll("td")[col(nombre)]?.innerText ?? "") : "");
            return [...doc.querySelectorAll("table tbody tr")]
              .filter((tr) => tr.querySelector("a[href*='/details/']"))
              .map((tr) => ({
                dropId: /\/details\/([0-9a-f]{24})/.exec(tr.querySelector("a[href*='/details/']").getAttribute("href"))?.[1] ?? "",
                producto: celda(tr, "producto"),
                sku: celda(tr, "sku"),
                estado: celda(tr, "estado"),
                precio: celda(tr, "precio"),
                inventario: celda(tr, "inventario"),
                creado: celda(tr, "creado"),
                foto: tr.querySelector("img")?.getAttribute("src") ?? null,
              }));
          }
          if (doc?.readyState === "complete" && doc.querySelector("table thead") && ++vacia > 16) return [];
        }
        throw new Error(`La página ${n} de «Mis productos» de Drop no cargó: revisa que la sesión siga abierta.`);
      } finally {
        marco.remove();
      }
    }
    const productos = new Map();
    const paginas = [];
    for (let n = 1; n <= 300; n++) {
      const filas = await filasDePagina(n);
      paginas.push(filas.length);
      let nuevas = 0;
      for (const f of filas) if (f.dropId && !productos.has(f.dropId)) (productos.set(f.dropId, f), nuevas++);
      estado.productos = productos.size;
      if (filas.length < 10 || !nuevas) break;
    }
    if (!productos.size) throw new Error("No se leyó ningún producto de Drop: revisa que la sesión sea la del proveedor.");

    // 1b) Los exclusivos de cada producto (12 nov 2026, pedido de Hernán): lo que Drop guarda aparte para un cliente («Producto exclusivo» en la ficha) no
    // entra en el «Inventario» de la tabla. Viene en los datos con que Drop dibuja la ficha (`exclusiveSellers`): cliente, variante, unidades y si está activo.
    estado.fase = "exclusivos";
    estado.exclusivos = 0;
    const flujoDe = (html) => {
      let flujo = "";
      const re = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
      let m;
      while ((m = re.exec(html))) flujo += JSON.parse(m[1]);
      return flujo;
    };
    const listaDe = (flujo, clave) => {
      const i = flujo.indexOf(`"${clave}":`);
      if (i < 0) return null;
      const j = flujo.indexOf("[", i);
      if (j < 0 || j > i + clave.length + 4) return null;
      let d = 0;
      let enTexto = false;
      let escape = false;
      for (let k = j; k < flujo.length; k++) {
        const c = flujo[k];
        if (enTexto) {
          if (escape) escape = false;
          else if (c === "\\") escape = true;
          else if (c === '"') enTexto = false;
          continue;
        }
        if (c === '"') enTexto = true;
        else if (c === "[" || c === "{") d++;
        else if (c === "]" || c === "}") {
          d--;
          if (d === 0) return JSON.parse(flujo.slice(j, k + 1));
        }
      }
      return null;
    };
    const ids = [...productos.keys()];
    async function exclusivosDe(id) {
      for (let intento = 0; intento < 3; intento++) {
        const r = await fetch(`/vendor/products/details/${id}`, { credentials: "include" }).catch(() => null);
        if (r && r.ok && new URL(r.url).pathname.startsWith("/vendor")) {
          const lista = listaDe(flujoDe(await r.text()), "exclusiveSellers");
          return (Array.isArray(lista) ? lista : []).map((x) => ({
            cliente: String(x?.sellerName ?? "").slice(0, 120),
            variante: x?.variantName ? String(x.variantName).slice(0, 120) : null,
            cantidad: Number(x?.quantity) || 0,
            activo: x?.active !== false,
          }));
        }
        if (r && !new URL(r.url).pathname.startsWith("/vendor")) throw new Error("La sesión de Drop venció mientras se leían los exclusivos.");
        await pausa(2000);
      }
      return null; // no se pudo leer: el sistema conserva lo que tenía
    }
    let siguiente = 0;
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        while (siguiente < ids.length) {
          const id = ids[siguiente++];
          productos.get(id).exclusivos = await exclusivosDe(id);
          estado.exclusivos++;
        }
      }),
    );
    const lecturaProductos = { tipo: "drop", pais: "cr", inicio: estado.inicio, duracionMs: Math.round(performance.now() - t0), paginas, productos: [...productos.values()] };

    // 2) Los pedidos: los datos de cada página de /vendor/orders, de a 500, del más nuevo al más viejo. Sin periodo, Drop solo da los últimos 30 días (9 nov 2026: las
    // ventas empezaban el 8 de octubre), así que se pide desde antes de que existiera la cuenta hasta hoy.
    // 18 nov 2026 (0.8.1): Drop cambió la página — la lista ya no se llama «initialOrders» sino «orders» (dentro de «initialQuery») y su paginación se corta
    // pasados ~5.500 pedidos (la página 12 traía 3 de 1.258). Por eso se pide por tramos: hasta junio de 2026 de una vez y después mes por mes.
    estado.fase = "pedidos";
    const POR_PAGINA = 500;
    const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Costa_Rica" });
    const tramos = [["2025-01-01", "2026-06-30"]];
    for (let d = new Date("2026-07-01T12:00:00Z"); d.toISOString().slice(0, 10) <= hoy; d.setUTCMonth(d.getUTCMonth() + 1)) {
      const fin = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
      tramos.push([d.toISOString().slice(0, 10), fin < hoy ? fin : hoy]);
    }
    async function datosDePagina(n, desde, hasta) {
      let html = null;
      for (let intento = 0; intento < 3 && html === null; intento++) {
        const r = await fetch(`/vendor/orders?tab=all&limit=${POR_PAGINA}&all.page=${n}&all.from=${desde}&all.to=${hasta}`, { credentials: "include" }).catch(() => null);
        if (r && r.ok && new URL(r.url).pathname.startsWith("/vendor")) html = await r.text();
        else if (r && !new URL(r.url).pathname.startsWith("/vendor")) throw new Error("La sesión de Drop venció mientras se leían los pedidos.");
        else await pausa(3000);
      }
      if (html === null) throw new Error(`Drop no respondió la página ${n} de pedidos.`);
      let flujo = "";
      const re = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
      let m;
      while ((m = re.exec(html))) flujo += JSON.parse(m[1]);
      return listaDePedidos(flujo);
    }
    // La lista de pedidos dentro de los datos de la página. Drop le cambia el nombre seguido: «initialOrders» (hasta el 17 nov 2026), «orders» dentro de
    // «initialQuery» (mañana del 18 nov) y «data.orders» en un bloque aparte que apunta «initialQueryPromise» (tarde del 18 nov; a veces las dos en el mismo
    // día). Por eso no se busca por el nombre del contenedor (0.8.2): se prueba cada lista «orders»/«initialOrders» y vale la que trae pedidos
    // (con «orderInfo»), o una vacía si el tramo no tiene pedidos.
    function arregloDesde(flujo, j) {
      let d = 0;
      let enTexto = false;
      let escape = false;
      for (let k = j; k < flujo.length; k++) {
        const c = flujo[k];
        if (enTexto) {
          if (escape) escape = false;
          else if (c === "\\") escape = true;
          else if (c === '"') enTexto = false;
          continue;
        }
        if (c === '"') enTexto = true;
        else if (c === "[" || c === "{") d++;
        else if (c === "]" || c === "}") {
          d--;
          if (d === 0) return flujo.slice(j, k + 1);
        }
      }
      return null;
    }
    function listaDePedidos(flujo) {
      const re = /"(?:initialOrders|orders)":\[/g;
      let vacia = false;
      let cortada = false;
      let m;
      while ((m = re.exec(flujo))) {
        const texto = arregloDesde(flujo, m.index + m[0].length - 1);
        if (texto === null) {
          cortada = true;
          continue;
        }
        let lista;
        try {
          lista = JSON.parse(texto);
        } catch {
          continue;
        }
        if (!Array.isArray(lista)) continue;
        if (!lista.length) vacia = true;
        else if (lista.some((o) => o && typeof o === "object" && o.id && o.orderInfo)) return lista;
      }
      // Vacía solo si la página no trae ningún pedido en ninguna parte: si hay pedidos que no se supo leer, mejor fallar que guardar menos.
      if (vacia && !flujo.includes('"orderInfo"')) return [];
      throw new Error(cortada ? "Drop cambió la página de pedidos: los datos vinieron cortados." : "Drop cambió la página de pedidos: no se encontraron los datos.");
    }
    const pedidos = new Map();
    for (const [desde, hasta] of tramos) {
      for (let n = 1; n <= 200; n++) {
        const lista = await datosDePagina(n, desde, hasta);
        let nuevos = 0;
        for (const o of lista) {
          if (!o || !o.id || pedidos.has(o.id)) continue;
          const info = o.orderInfo || {};
          const linea = (info.statusTimeline || []).map((s) => ({ estado: String(s.status ?? ""), en: s.occurredAt || null }));
          pedidos.set(o.id, {
            id: String(o.id),
            numero: info.orderNumber ? String(info.orderNumber) : null,
            estado: info.status != null ? String(info.status) : null,
            creado: info.createdAt || null,
            despachado: info.dispatchedAt || linea.find((s) => s.estado === "fulfilled")?.en || null,
            linea,
            productos: (o.productSnapshots || []).map((p) => ({ id: String(p.productId || ""), variante: p.productVariantId ? String(p.productVariantId) : null, nombre: String(p.productName || ""), cantidad: Number(p.quantity) || 0 })),
            // El cliente de Drop que vendió el pedido (su tienda), para saber qué cliente vende cada producto. Sin su apellido ni datos del comprador.
            vendedor: o.seller ? { id: String(o.seller.sellerId || o.seller.id || "").slice(0, 60), nombre: String(o.seller.name || "").slice(0, 120) } : null,
          });
          nuevos++;
        }
        estado.pedidos = pedidos.size;
        if (lista.length < POR_PAGINA || !nuevos) break;
        await pausa(500);
      }
    }
    const lecturaPedidos = { tipo: "drop-pedidos", pais: "cr", inicio: estado.inicio, pedidos: [...pedidos.values()] };

    // 3) Al sistema.
    estado.fase = "subida";
    for (const [archivo, cuerpo] of [
      ["drop", lecturaProductos],
      ["dropventas", lecturaPedidos],
    ]) {
      const r = await fetch(subida[archivo], { method: "PUT", headers: { "x-upsert": "true", "content-type": "application/json" }, body: new Blob([JSON.stringify(cuerpo)], { type: "application/json" }) });
      if (!r.ok) throw new Error(`No se pudo pasar la lectura de Drop al sistema (${r.status}).`);
    }
    estado.resultado = { productos: productos.size, pedidos: pedidos.size };
  } catch (e) {
    estado.error = String((e && e.message) || e);
  }
  estado.fase = "listo";
  estado.fin = new Date().toISOString();
  return estado;
}
