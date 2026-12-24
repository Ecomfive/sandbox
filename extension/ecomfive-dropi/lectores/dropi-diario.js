// Dropi al sistema, cada mañana (tarea programada «dropi-diario»): en app.dropi.pa, con la sesión del PROVEEDOR (ECOMFIVE), lee
// los pedidos de los últimos 30 días (estados al día), la cartera de los últimos 7, los retiros y el stock de nuestros productos,
// y los sube a la carpeta temporal de Storage con las direcciones firmadas que da `npx tsx scripts/dropi-diario.ts subida`.
// Después `npx tsx scripts/dropi-diario.ts cargar` los guarda con los cargadores de siempre. Solo lee en Dropi: nunca cambia nada.
//
// Se recorta todo a lo que usan los cargadores: del pedido no sube el cliente (nombre, teléfono, dirección) y del retiro no sube
// la cuenta del usuario (documento, claves), solo el saldo. El token de Dropi no sale de la página.
//
// Se arranca sin esperarla (tarda 2 a 5 minutos y la herramienta del navegador corta a los 45 s); el avance queda en
// window.__dropiDiario:
//   window.dropiDiario(<lo que imprimió «subida»>); "iniciado"
//   JSON.stringify(window.__dropiDiario)
// Panamá, 22 oct 2026: unos 15.000 pedidos en 30 días, ~250 movimientos de cartera por día, 140 retiros, 414 productos.
//
// 0.15.4 (24 dic 2026, María José): `devolucion_confirmada`: la etiqueta «Dev Confirmada por Bodega» que Dropi pone cuando despacho escanea la devolución (campo
// managed_devolution_app del listado; Dropi no da la fecha del escaneo). Solo Panamá; en los demás países no se sube.
// 0.15.2 (21 dic 2026): el detalle de cada orden se guarda en el navegador (localStorage de la pestaña de Dropi) a medida que se lee y se retoma de ahí: si la pestaña se recarga o la lectura se corta
// (se perdieron 3.300 órdenes, una hora de lectura), la siguiente no las vuelve a pedir. Se borra al subirlas. Las guardadas valen 24 horas.
// 0.15.0 (21 dic 2026, revisión de septiembre de María José): el listado de pedidos NO trae la cantidad de cada producto, ni lo que Dropi le paga al proveedor, ni el flete
// (una orden de 3 unidades contaba 1). Sí los trae el detalle de cada orden (/api/orders/myorders/<número>). `detalles` ([número, …], hasta 6.000): las órdenes que el sistema
// todavía no tiene leídas; el lector pide el detalle de cada una (2 a la vez, con pausas: Dropi limita a unas 90 consultas por minuto) y sube `detalles` junto a los pedidos: [{ id, status, ganancia, flete, descuento,
// lineas: [{ product_id, variation_id, quantity, precio_proveedor }] }]. Solo lee.
//
// 0.13.0 (19 dic 2026, cierre de septiembre): (1) Dropi no deja pedir más de 90 días de pedidos de una vez («El rango de fechas no puede exceder 90 días»,
// responde 200 con la lista vacía): una lectura larga («Traer historial completo») salía con 0 pedidos sin avisar. Ahora se lee por tramos de 60 días.
// (2) `viejas`: las órdenes de más de 30 días que el sistema todavía tiene sin terminar, como [[id, "AAAA-MM-DD"], …]. La lectura diaria solo mira los últimos 30
// días, así que esas nunca se actualizaban. Se piden una por una (textToSearch = el número, un día antes y un día después de su fecha) y se suben con las demás.

async function dropiDiario(subida, dias = { pedidos: 30, cartera: 7 }, saltar, viejas, detalles) {
  const estado = (window.__dropiDiario = { fase: "inicio", pedidos: 0, cartera: 0, retiros: 0, productos: 0, inicio: new Date().toISOString(), fin: null, resultado: null, error: null });
  const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
  try {
    const token = JSON.parse(localStorage.getItem("DROPI_token") || "null");
    const usuario = JSON.parse(localStorage.getItem("DROPI_LoginResult") || "{}")?.objects;
    if (!token || !usuario?.id) throw new Error("No hay sesión de Dropi en esta página.");
    // Droplatam (0.9.0, 4 dic 2026): mx.droplatam.com.br es Dropi México con otra marca: país «mx» y la API de Dropi México.
    const droplatam = location.hostname === "mx.droplatam.com.br";
    const pais = droplatam ? "mx" : location.hostname.split(".").pop();
    // Panamá: la cuenta de proveedor ECOMFIVE. Costa Rica (28 oct 2026): su cuenta de proveedor.
    if (usuario.type_user !== "SUPPLIER" || (pais === "pa" && usuario.store_name !== "ECOMFIVE"))
      throw new Error(pais === "pa" ? "Esta sesión no es la del proveedor ECOMFIVE." : "Esta sesión no es de una cuenta de proveedor.");
    const api = droplatam ? "api.dropi.mx" : location.hostname.replace(/^app\./, "api.");
    const apiV2 = droplatam ? "api-v2.dropi.mx" : location.hostname.replace(/^app\./, "api-v2.");
    const cabeceras = { "X-Authorization": "Bearer " + token, Accept: "application/json" };

    // Fechas del país (la cartera llega en UTC y se pasa a la hora del país, como la da el Excel de Dropi): Panamá UTC−5, Costa Rica y
    // México (centro) UTC−6.
    const zona = pais === "cr" ? "America/Costa_Rica" : pais === "mx" ? "America/Mexico_City" : "America/Panama";
    const desfase = pais === "cr" || pais === "mx" ? 6 : 5;
    const diaPais = (d) => d.toLocaleDateString("en-CA", { timeZone: zona });
    const hoy = diaPais(new Date());
    const haceDias = (n) => diaPais(new Date(Date.now() - n * 86400000));
    const sumarDias = (dia, n) => new Date(Date.parse(dia + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
    const horaPais = (iso) => {
      const d = new Date(new Date(iso).getTime() - desfase * 3600000);
      const p = (n) => String(n).padStart(2, "0");
      return `${p(d.getUTCDate())}-${p(d.getUTCMonth() + 1)}-${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
    };

    // Una consulta con reintentos: 429 (Dropi limita las consultas por minuto) o un fallo de red esperan y vuelven a pedir.
    async function pedir(url, opciones = {}) {
      for (let intento = 0; intento < 5; intento++) {
        let r;
        try {
          r = await fetch(url, { headers: cabeceras, ...opciones });
        } catch {
          await espera(5000);
          continue;
        }
        if (r.status === 401) throw new Error("La sesión de Dropi expiró (401).");
        if (r.status === 429 || r.status >= 500) {
          await espera(r.status === 429 ? 30000 : 5000);
          continue;
        }
        const j = await r.json().catch(() => null);
        if (!r.ok || !j) throw new Error(`Dropi respondió ${r.status} en ${url.split("?")[0]}`);
        return j;
      }
      throw new Error(`Dropi no respondió en ${url.split("?")[0]} después de 5 intentos.`);
    }

    // 1. Pedidos (de proveedor), del más viejo al más nuevo para que los nuevos que entren mientras se lee no corran las páginas.
    estado.fase = "pedidos";
    const pedidos = new Map();
    const proyectar = (o) => ({
      id: o.id, status: o.status, total_order: o.total_order, created_at: o.created_at, user_id: o.user_id, shop_id: o.shop_id,
      shop: o.shop?.name ? { name: o.shop.name } : null, shipping_company: o.shipping_company, shipping_guide: o.shipping_guide,
      warehouse_id: o.warehouse_id, rate_type: o.rate_type,
      ...(pais === "pa" ? { devolucion_confirmada: typeof o.managed_devolution_app === "boolean" ? o.managed_devolution_app : null } : {}),
      orderdetails: (o.orderdetails || []).map((d) => ({ product_id: d.product_id, variation_id: d.variation_id, product: d.product ? { id: d.product.id, sku: d.product.sku, name: d.product.name, sale_price: d.product.sale_price } : null })).filter((d) => d.product),
    });
    const consultaPedidos = (extra) => new URLSearchParams({ orderBy: "id", orderDirection: "asc", result_number: 100, start: 0, textToSearch: "", status: "null", supplier_id: usuario.id, user_id: "null", filter_product: "undefined", radio_downloaded: "IMPRESAS Y NO IMPRESAS", tag_id: "", warranty: "false", filter_date_by: "null", invoiced: "null", ...extra });
    const desdePedidos = haceDias(dias.pedidos);
    // Por tramos de 60 días: Dropi rechaza (sin error) los de más de 90.
    for (let desdeTramo = desdePedidos; desdeTramo <= hoy; desdeTramo = sumarDias(desdeTramo, 60)) {
      const hastaTramo = sumarDias(desdeTramo, 59) < hoy ? sumarDias(desdeTramo, 59) : hoy;
      for (let start = 0; start < 200000; start += 100) {
        const j = await pedir(`https://${api}/api/orders/myorders/v2?${consultaPedidos({ start, from: desdeTramo, until: hastaTramo })}`);
        const lista = j.objects || [];
        if (!lista.length && /rango de fechas/i.test(String(j.message || ""))) throw new Error(`Dropi no aceptó el tramo ${desdeTramo} a ${hastaTramo}: ${j.message}`);
        for (const o of lista) pedidos.set(o.id, proyectar(o));
        estado.pedidos = pedidos.size;
        if (lista.length < 100) break;
        await espera(400);
      }
    }

    // 1b. Las órdenes viejas sin terminar que el sistema todavía tiene abiertas: una por una, por su número.
    const porLeer = (Array.isArray(viejas) ? viejas : []).filter((v) => Array.isArray(v) && Number.isInteger(v[0]) && /^\d{4}-\d{2}-\d{2}$/.test(String(v[1])) && !pedidos.has(v[0]));
    if (porLeer.length) {
      estado.fase = "viejas";
      estado.viejas = { pedidas: porLeer.length, leidas: 0, noEncontradas: 0 };
      for (const [id, fecha] of porLeer) {
        try {
          const j = await pedir(`https://${api}/api/orders/myorders/v2?${consultaPedidos({ textToSearch: String(id), result_number: 20, from: sumarDias(fecha, -1), until: sumarDias(fecha, 1) })}`);
          const o = (j.objects || []).find((x) => x.id === id);
          if (o) {
            pedidos.set(o.id, proyectar(o));
            estado.viejas.leidas++;
          } else estado.viejas.noEncontradas++;
        } catch (e) {
          if (/401/.test(String(e?.message))) throw e;
          estado.viejas.noEncontradas++;
        }
        estado.pedidos = pedidos.size;
        await espera(300);
      }
    }

    // 1c. El detalle de cada orden que el sistema todavía no tiene leída (0.15.0): la cantidad por producto, lo que Dropi paga al proveedor y el flete.
    const numero = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
    const resumirDetalle = (o) => ({
      id: o.id, status: o.status, ganancia: numero(o.amount_earned_supplier), flete: numero(o.shipping_amount), descuento: numero(o.discounted_amount),
      lineas: (o.orderdetails || []).map((d) => ({ product_id: d.product_id ?? d.product?.id ?? null, variation_id: d.variation_id ?? null, quantity: numero(d.quantity), precio_proveedor: numero(d.supplier_price) })),
    });
    const idsDetalle = [...new Set((Array.isArray(detalles) ? detalles : []).filter((n) => Number.isSafeInteger(n) && n > 0))].slice(0, 6000);
    const detallesLeidos = [];
    // Lo ya leído en una lectura que se cortó (0.15.2): { [número]: { t: ms, d: detalle } }, con 24 horas de vigencia.
    const CLAVE_DETALLES = `ecomfive_detalles_${pais}`;
    let guardados = {};
    try {
      guardados = JSON.parse(localStorage.getItem(CLAVE_DETALLES) || "{}") || {};
    } catch {
      guardados = {};
    }
    for (const k of Object.keys(guardados)) if (!guardados[k] || Date.now() - guardados[k].t > 86400000) delete guardados[k];
    let sinGuardar = 0;
    const guardarDetalles = () => {
      sinGuardar = 0;
      try {
        localStorage.setItem(CLAVE_DETALLES, JSON.stringify(guardados));
      } catch {
        // Sin espacio: la lectura sigue, solo que sin poder retomarse.
      }
    };
    if (idsDetalle.length) {
      estado.fase = "detalle";
      estado.detalle = { pedidas: idsDetalle.length, leidas: 0, noEncontradas: 0, retomadas: 0 };
      let siguiente = 0;
      let abortar = false;
      const trabajador = async () => {
        while (siguiente < idsDetalle.length && !abortar) {
          const id = idsDetalle[siguiente++];
          if (guardados[id]) {
            detallesLeidos.push(guardados[id].d);
            estado.detalle.leidas++;
            estado.detalle.retomadas++;
            continue;
          }
          try {
            const o = (await pedir(`https://${api}/api/orders/myorders/${id}`)).objects;
            if (o && o.id === id) {
              const r = resumirDetalle(o);
              detallesLeidos.push(r);
              guardados[id] = { t: Date.now(), d: r };
              if (++sinGuardar >= 25) guardarDetalles();
              estado.detalle.leidas++;
            } else estado.detalle.noEncontradas++;
          } catch (e) {
            if (/401/.test(String(e?.message))) {
              abortar = true;
              throw e;
            }
            estado.detalle.noEncontradas++;
          }
          // Dropi limita las consultas (429 a las ~20 seguidas; unas 90 por minuto): 2 a la vez con pausa de 900 ms, para no chocar con el límite y esperar de más.
          await espera(900);
        }
      };
      await Promise.all(Array.from({ length: 2 }, trabajador));
      guardarDetalles();
    }

    // 2. Cartera: los movimientos de la billetera, con las columnas del Excel «Descargar en Excel» (las que espera el cargador).
    estado.fase = "cartera";
    const cartera = new Map();
    for (let start = 0; start < 100000; start += 100) {
      const q = new URLSearchParams({ orderBy: "id", orderDirection: "asc", result_number: 100, start, textToSearch: "", type: "", id: "", identification_code: "", user_id: usuario.id, from: haceDias(dias.cartera), until: hoy, wallet_id: "" });
      const j = await pedir(`https://${api}/api/historywallet?${q}`);
      const lista = j.objects || [];
      for (const m of lista)
        cartera.set(m.id, { ID: m.id, FECHA: horaPais(m.created_at), TIPO: m.type, MONTO: Number(m.amount), "ORDEN ID": m.order_id ?? null, "NUMERO DE GUIA": m.order?.shipping_guide ?? null, "DESCRIPCIÓN": m.description ?? null });
      estado.cartera = cartera.size;
      if (lista.length < 100) break;
      await espera(400);
    }

    // 3. Retiros: el historial completo (Dropi lo da de una vez) y el saldo de la billetera.
    estado.fase = "retiros";
    const jr = await pedir(`https://${api}/api/withdrawal?${new URLSearchParams({ user_id: usuario.id })}`);
    const retiros = (jr.objects || []).map((w) => ({
      id: w.id, amount: w.amount, status: w.status, created_at: w.created_at, updated_at: w.updated_at, concept: w.concept,
      user_bank: { bank: { name: w.user_bank?.bank?.name ?? null } }, user: { wallets: (w.user?.wallets || []).map((x) => ({ amount: x.amount })) },
    }));
    estado.retiros = retiros.length;

    // 4. Stock: nuestros productos (activos y archivados) con su bodega, como en «Mis productos» (igual que leerNuestrosProductos).
    estado.fase = "stock";
    const t0 = performance.now();
    const productos = [];
    for (const archivo of [false, true]) {
      for (let page = 1; page <= 100; page++) {
        const j = await pedir(`https://${apiV2}/bff/catalog/products/produit/${usuario.id}/owner`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, "X-Authorization": "Bearer " + token, "X-Host": pais },
          body: JSON.stringify({ keywords: "", pageSize: 100, page, warehouse_id: null, get_stock: true, user_id: usuario.id, ...(archivo ? { archive: true } : {}) }),
        });
        if (!j.is_successful) throw new Error(`Dropi no dio la página ${page} de productos${archivo ? " archivados" : ""}.`);
        const lista = j.data?.record || [];
        for (const o of lista)
          productos.push({
            id: o.id, name: o.name, type: o.type, sale_price: o.sale_price, suggested_price: o.suggested_price, total_stock: o.total_stock,
            private_stock: o.private_stock, private_product: o.private_product, created_at: o.created_at,
            warehouses: (o.warehouses || []).map((w) => ({ id: w.id, name: w.name, stock: w.stock })),
            variation_warehouses: (o.variation_warehouses || []).map((w) => ({ id: w.id, name: w.name, stock: w.stock })),
            gallery: (o.gallery || []).map((g) => ({ urlS3: g.urlS3, url: g.url, main: g.main, variation_id: g.variation_id })), categories: (o.categories || []).map((c) => ({ name: c.name })), archivado: archivo,
          });
        estado.productos = productos.length;
        if (lista.length < 100) break;
        await espera(1300);
      }
    }
    // Las variaciones de cada producto activo con variaciones, para «Privatizar en Dropi»: la lista no las trae (5 nov 2026). Y, de lo que tiene algo reservado,
    // si es un producto privado y a qué correos están reservadas sus unidades (8 nov 2026): la lista no los distingue. Si uno no se puede leer, la lectura sigue sin él.
    for (const p of productos.filter((x) => !x.archivado && (x.type === "VARIABLE" || x.private_product || Number(x.private_stock) > 0))) {
      const j = await pedir(`https://${api}/api/products/${p.id}`).catch(() => null);
      if (p.type === "VARIABLE" && Array.isArray(j?.objects?.variations)) p.variations = j.objects.variations.map((v) => ({ id: v.id, sku: v.sku, deleted_at: v.deleted_at, attribute_values: v.attribute_values, warehouse_product_variation: (v.warehouse_product_variation || []).map((w) => ({ warehouse_id: w.warehouse_id, stock: w.stock })) }));
      if (j?.objects && (p.private_product || Number(p.private_stock) > 0))
        p.detalle_privado = { privated_product: j.objects.privated_product === true, private_product_inventories: (j.objects.private_product_inventories || []).filter((x) => !x.deleted_at).map((x) => ({ id: x.id, user_id: x.user_id, email: x.email ?? x.user?.email ?? null, stock: x.stock, variation_id: x.variation_id ?? null, user: x.user ? { id: x.user.id, name: x.user.name, surname: x.user.surname, email: x.user.email } : null })) };
      await espera(300);
    }
    const stock = { tipo: "nuestros", pais, inicio: new Date().toISOString(), duracionMs: Math.round(performance.now() - t0), productos };

    // 5. Subida (cada dirección vale para un archivo y 2 horas).
    estado.fase = "subida";
    const subir = async (url, obj) => {
      const r = await fetch(url, { method: "PUT", headers: { "x-upsert": "true", "content-type": "application/json" }, body: new Blob([JSON.stringify(obj)], { type: "application/json" }) });
      if (!r.ok) throw new Error(`No se pudo subir la lectura (${r.status}).`);
    };
    await subir(subida.pedidos, { desde: desdePedidos, hasta: hoy, pedidos: [...pedidos.values()], detalles: detallesLeidos });
    await subir(subida.cartera, [...cartera.values()]);
    await subir(subida.retiros, retiros);
    await subir(subida.stock, stock);
    // Todo subido: lo guardado en el navegador ya no hace falta.
    try {
      localStorage.removeItem(CLAVE_DETALLES);
    } catch {
      // nada
    }
    estado.resultado = { desde: desdePedidos, hasta: hoy, pedidos: pedidos.size, viejas: estado.viejas ?? null, detalle: estado.detalle ?? null, cartera: cartera.size, retiros: retiros.length, productos: productos.length, segundos: Math.round((Date.now() - new Date(estado.inicio).getTime()) / 1000) };
  } catch (e) {
    estado.error = String(e?.message ?? e);
  }
  estado.fase = "listo";
  estado.fin = new Date().toISOString();
  return estado;
}
