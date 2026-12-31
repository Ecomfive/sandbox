// «Ecomfive · Dropi» (pedido de Hernán, 26 oct 2026): lee Dropi DESDE SU PESTAÑA, con la sesión que la persona abrió ahí, y le
// pasa lo leído al sistema. Dropi rechaza las lecturas que vienen de un servidor, por eso lo hace el navegador. Solo lee: corre los
// lectores de lectores/ (copias de scripts/*-navegador.js del sistema) dentro de la pestaña de Dropi, y cada lector sube sus
// archivos a las direcciones firmadas que da el sistema (solo se aceptan las de su carpeta temporal en Supabase). El token de
// Dropi no sale de la pestaña: a la página del sistema solo se le dice si hay sesión, de qué cuenta y cuándo vence.
//
// Pedidos que entiende (del puente en las páginas del sistema o de la ventanita de la extensión):
//   { tipo: "hola" }                              → { version }
//   { tipo: "sesion", pais: "pa"|"cr"|"mx", abrir } → { pestana, hay, tipoUsuario, tienda, vence }  (abrir: crea la pestaña si falta)
//   { tipo: "mostrar", pais }                     → pone la pestaña de Dropi de ese país al frente (la crea si falta)
//   { tipo: "lanzar", lector, subida, dias, saltar, viejas, detalles } → arranca el lector en la pestaña (sin esperarlo); `dias` solo en la primera lectura
//                                                   de un país ({ pedidos, cartera }: Costa Rica trae desde el 1 de septiembre)
//   { tipo: "avance", lector }                    → lo que lleva el lector (window.__dropiDiario / __ventasDropi, sin el detalle)
//   { tipo: "auto-fin", proxima }                 → la actualización automática terminó o no tocaba: cierra su pestaña y anota la próxima
//   { tipo: "rastrear", empresa, guia, apellidos, frente } → abre la página de rastreo de la transportadora de Costa Rica con la guía, la lee y la cierra
//                                                   → { ok, datos } | { noEncontrada, motivo } | { verificacion, motivo, pestana } (la deja abierta) | { error }
//   { tipo: "rastrear-seguir", pestana, empresa, guia, apellidos } → vuelve a leer esa pestaña (después de que una persona pasó la verificación)
//   { tipo: "rastrear-mostrar", pestana } / { tipo: "rastrear-cerrar", pestana } → la pone al frente / la cierra
//   { tipo: "drop-direccion", numero, provincia, canton, distrito, direccion, tienda, antes?, forzar? } → cambia la dirección del pedido en Drop (pestaña de Drop, cuenta de dropshipper)
//                                                   → { ok } | { error, sesion?: "falta"|"otra", conflicto? }
//   { tipo: "zadarma-llamar", numero }            → marca el número en el teléfono web de Zadarma (my.zadarma.com/connect)
//                                                   → { ok } (marcó) | { abierta } (lo abrió con el número escrito) | { error, sesion?: "falta", ocupado? }
//   { tipo: "buscar-videos", sitio: "meta"|"tiktok"|"etiqueta", q, inactivos? } → abre la búsqueda en una ventana aparte, la baja y lee sus videos
//                                                   → { lectura, n } | { sesion: "falta" } | { verificacion } (la deja abierta y al frente) | { error }
//   { tipo: "buscar-videos-fin" }                 → cierra esa ventana y vuelve a la del sistema
//
// 0.16.3 (31 dic 2026, Jhokser: 319 pedidos de Oferfy «sin movimiento» que ya estaban entregados en SISCORE): SISCORE corta el informe de guías en 3000 (las más antiguas
// primero) y con 119 días de Oferfy llegaba solo hasta el 5 de diciembre: las guías en ruta de hoy no se leían. El lector de SISCORE pide el informe por ventanas de 30 días y
// parte por la mitad la que traiga 3000 (`lectores/siscore.js`).
// 0.16.2 (29 dic 2026, Hernán: «¿por qué no actualiza Tu Winner si la cuenta está activa?»): Tu Winner estrenó página y API; el lector y la revisión de su
// sesión usan las nuevas.
//
// 0.16.0 (24 dic 2026, Hernán): «Buscar 10 videos» de Selección: lee los videos de una búsqueda de la Biblioteca de anuncios de Meta (en español) o de
// TikTok (la búsqueda pide su sesión abierta; los hashtags no). Solo lee lo que la página muestra; si pide una verificación, la pasa la persona.
//
// 0.15.4 (24 dic 2026, María José): el lector de pedidos de Panamá trae la etiqueta «Dev Confirmada por Bodega» de cada devolución.
//
// 0.16.1 (27 dic 2026, Hernán: Droplatam y Dropi no son lo mismo): lector `droplatam_competencia_mx`: todo el catálogo de Droplatam con la sesión de proveedor de su pestaña
// (mx.droplatam.com.br), para «Se vende en» y Análisis de competencia.
// 0.15.3 (22 dic 2026, Hernán: la competencia de Drop en Honduras y Nicaragua): el lector `competencia_drop` lee también el Catálogo de Drop de esos países (cuenta de dropshipper de cada uno).
// El «C$» de Nicaragua ya no se toma por dólares. El sistema reconoce el país por la moneda de los precios y guarda cada país por separado.
//
// 0.15.0 (21 dic 2026): `detalles` ([número, …], hasta 6.000): las órdenes de Dropi que el sistema todavía no tiene leídas al detalle; el lector de pedidos pide el detalle de cada una (cantidad por
// producto, lo que Dropi le paga al proveedor y el flete) y lo sube junto a los pedidos.
//
// 0.14.1 (19 dic 2026): el número va al teléfono web con «+» delante. Sin él, Zadarma le pone el código del país de la cuenta (Panamá, 507) y marcaba 507 584… o 507 506….
//
// 0.14.0 (19 dic 2026, Hernán: «las asesoras llaman desde la web de Zadarma, no desde su teléfono»): «zadarma-llamar» usa el teléfono web de Zadarma de este Chrome. Si ya está
// abierto, le escribe el número y pulsa su botón verde, y lo pone al frente; si hay una llamada en curso, no la toca. Si no está abierto, lo abre con el número escrito
// (my.zadarma.com/connect/?number=…, que no marca solo) para que la asesora pulse el botón verde la primera vez, mientras el teléfono web se conecta. Solo marca: no lee nada.
//
// 0.13.0 (19 dic 2026, cierre de septiembre): el lector de pedidos de Dropi lee por tramos de 60 días (Dropi rechaza sin error más de 90, y una lectura larga salía con 0 pedidos) y
// `viejas` ([[número, "AAAA-MM-DD"], …], hasta 1.000): las órdenes de más de 30 días que el sistema todavía tiene sin terminar; el lector las pide una por una para actualizar su estado.
//
// 0.12.1 (19 dic 2026, Hernán: «agrega el freno»): «drop-direccion» no pisa una dirección que alguien cambió directo en Drop. Recibe la dirección que tenía el sistema antes del
// cambio (`antes`); si lo que hay en Drop no es ni esa ni la nueva, no edita y vuelve `conflicto`. `forzar` («Pasar de todas formas») la pasa igual.
//
// 0.12.0 (19 dic 2026, Hernán: «el cambio de dirección va primero a Drop, incluido el distrito»): «drop-direccion» cambia la dirección de un pedido de Costa Rica en Drop desde su
// pestaña, con la sesión de dropshipper de la tienda que la persona abrió ahí (lectores/drop-direccion.js): lo busca por su número de Shopify (primero en «Sin confirmar», después en
// «Todas»), abre «Editar», elige provincia, cantón y distrito, escribe la dirección, guarda y revisa lo que quedó. Es lo único que escribe en Drop y solo toca la dirección.
//
// 0.11.1 (19 dic 2026): el aviso de verificación solo cuenta un captcha que se ve. El sello de reCAPTCHA que Moovin pone después de cada búsqueda (256×60) no lo es y
// saltaba pedidos sin motivo.
//
// 0.11.0 (19 dic 2026, Hernán: el estado de los envíos de Costa Rica tarda en llegar a Drop): «rastrear» lee la guía en la página de rastreo de Wyn, Moovin o Puerta a Puerta, en una
// pestaña de fondo que se cierra sola al terminar (lectores/rastreo.js). Si la página pide una verificación (captcha), la extensión no la toca: deja la pestaña abierta y el sistema le
// avisa a la persona que la pase; después «rastrear-seguir» lee esa misma pestaña. Solo lee; de la respuesta solo pasan estados y fechas.
//
// 0.10.0 (16 dic 2026, Hernán: «si la sesión está abierta, automatiza la actualización»): cada 15 minutos revisa si toca la actualización automática de Dropi
// Panamá (de 7 a. m. a 10 p. m. de Panamá, cada 3 horas). Si en este Chrome está abierto Dropi Panamá con la sesión de ECOMFIVE (y le quedan 45 minutos o
// más), abre en una pestaña de fondo «Actualizar Dropi» del sistema con `?auto=pa`, que corre lo mismo que el botón con la sesión del sistema de esta persona.
// El servidor decide si de verdad toca (la última de Panamá, de quien sea, fue hace 3 horas o más), así varios Chrome no la corren dos veces. Al terminar, la
// página le avisa («auto-fin») y la pestaña se cierra; si en una hora no avisó, se cierra igual. Nunca inicia sesión en Dropi ni en el sistema.
// 0.10.1 (16 dic 2026): la primera no arrancó con Dropi abierto y la sesión activa (Chrome había dormido la pestaña para ahorrar memoria y solo se aceptaba
// una despierta): ahora la despierta como «Actualizar». Y cada revisión anota cuándo fue y qué pasó (`autoRevision`, `autoMotivo`), que sale en la ventanita.
//
// Tu Winner (0.5.0, 2 nov 2026): «tw» es la pestaña de app.tuwinner.com, con el lector `tuwinner` (Testing Lab › Tu Winner). Su sesión se ve por el
// token de Tu Winner en la página (nunca sale de ahí); no tiene tipo de cuenta ni vencimiento.
// 0.5.1 (2 nov 2026): una pestaña dormida o con error ya no traba la lectura («Cannot access contents of the page»): se recarga antes de usarla.
// 0.6.0 (7 nov 2026): «drop» es la pestaña de app.soydrop.com (Drop, Costa Rica) con la cuenta de proveedor, con el lector `drop_cr` («Mis productos» y
// pedidos). Su sesión es una cookie que no se puede leer: se ve si «Mis productos» de proveedor abre o si Drop manda a otra página.
// 0.6.3 (9 nov 2026): el lector de Drop corre con su pestaña AL FRENTE (`frente`) y al terminar vuelve al frente la pestaña del sistema que lo pidió. En segundo
// plano Chrome frena sus esperas (la lectura de todos los pedidos pasó de 70 s a 9-13 min) y puede descartar la pestaña para ahorrar memoria: se perdía lo leído
// y el panel decía «Se perdió la pestaña». Una pestaña descartada ahora se dice como tal.
// 0.7.0 (9 nov 2026): «duna» es la pestaña de dunamixfy.cr (Dunamixfy, Costa Rica) con la cuenta de proveedor, con el lector `dunamixfy_cr` (productos y
// pedidos, por la API interna de la página). Su sesión también es una cookie: se ve con /api/me, que dice el rol de la cuenta (nunca sale nada más).
// 0.7.1 (9 nov 2026): junta la 0.6.3 (que solo estaba en la carpeta de la extensión, no en el sistema) con la 0.7.0; Dunamixfy también lee con su pestaña al frente.
// 0.7.2 (12 nov 2026): el lector de Drop también lee los exclusivos de cada producto (lo que Drop guarda aparte para un cliente), de su ficha.
// 0.8.1 (18 nov 2026): el lector de Drop entiende la página de pedidos nueva de Drop (la lista se llama «orders») y lee por tramos de fechas (su
// paginación se cortaba pasados ~5.500 pedidos).
// 0.8.2 (18 nov 2026): Drop volvió a cambiar la página de pedidos esa misma tarde (la lista llega en «data.orders», en un bloque aparte): el lector ya no busca
// el nombre del contenedor, sino la lista que trae pedidos, para que el próximo cambio de nombre no lo rompa.
// 0.8.3 (18 nov 2026): el lector de SISCORE recibe `saltar` (guía → estado de las que el sistema ya tiene cerradas, con su rastreo) y no vuelve a abrir el
// rastreo de las que siguen con ese estado: Oferfy pasa de ~2.500 rastreos por lectura a las nuevas y las abiertas.
// 0.9.0 (4 dic 2026): «dl» es la pestaña de mx.droplatam.com.br (Droplatam, México: Dropi México con otra marca) con la cuenta de proveedor ECOMFIVE de allá,
// con los lectores `droplatam_mx` y `droplatam_ventas_mx` (los mismos de Dropi, que en esa pestaña usan la API de Dropi México). Solo lee.
// 0.8.5 (1 dic 2026): lectores `competencia`, `competencia_cr` y `competencia_mx`: todo el catálogo de Dropi del país (Análisis de competencia) con la
// sesión de proveedor de siempre, en «Actualizar Dropi». Solo lee.
// 0.8.4 (24 nov 2026): lector `competencia_drop`: el Catálogo de Drop entero con la sesión de dropshipper (perfil aparte de Chrome), para Análisis de
// competencia y «Bajar precio» de Gestión de IDs Drop. La pestaña va a /dropshipping antes de leer; con la sesión de proveedor avisa y no guarda nada.
// 0.8.0 (12 nov 2026): «siscore» es la pestaña de servientrega-clientes.appsiscore.com (SISCORE, el portal de clientes de Servientrega Panamá) con la cuenta
// de la tienda (Kenku primero), con el lector `siscore` (informe de guías y rastreo de cada una) para Logística de tienda. SOLO LECTURA: solo consultas;
// nunca anula, crea guías, recolecciones ni confirmaciones. Su sesión es una cookie: se ve si la página es la del cliente (no la de entrar).

const ORIGEN = {
  // Droplatam (0.9.0): la marca blanca de Dropi México, con la cuenta de proveedor ECOMFIVE de allá.
  dl: "https://mx.droplatam.com.br",
  pa: "https://app.dropi.pa",
  cr: "https://app.dropi.cr",
  mx: "https://app.dropi.mx",
  tw: "https://app.tuwinner.com",
  drop: "https://app.soydrop.com",
  duna: "https://dunamixfy.cr",
  siscore: "https://servientrega-clientes.appsiscore.com",
};
/** Dónde abrir una pestaña nueva de cada sitio. */
const INICIO = { dl: "/dashboard/products", tw: "/dashboard/winners", drop: "/vendor/products", duna: "/inventory", siscore: "/app/app-cliente/index.php" };
const LECTORES = {
  proveedor: { pais: "pa", archivo: "lectores/dropi-diario.js", funcion: "dropiDiario", estado: "__dropiDiario", archivos: ["pedidos", "cartera", "retiros", "stock"] },
  ventas: { pais: "pa", archivo: "lectores/ventas-dropi.js", funcion: "ventasDropi", estado: "__ventasDropi", archivos: ["resumen", "movimientos"] },
  // Costa Rica (28 oct 2026): los mismos lectores en la pestaña de app.dropi.cr.
  proveedor_cr: { pais: "cr", archivo: "lectores/dropi-diario.js", funcion: "dropiDiario", estado: "__dropiDiario", archivos: ["pedidos", "cartera", "retiros", "stock"] },
  ventas_cr: { pais: "cr", archivo: "lectores/ventas-dropi.js", funcion: "ventasDropi", estado: "__ventasDropi", archivos: ["resumen", "movimientos"] },
  // Drop (0.6.0): «Mis productos» y los pedidos en la pestaña de app.soydrop.com, con la cuenta de proveedor de Costa Rica.
  drop_cr: { pais: "drop", archivo: "lectores/drop.js", funcion: "leerDropProveedor", estado: "__leerDrop", archivos: ["drop", "dropventas"], frente: true },
  // Dunamixfy (0.7.0): los productos y los pedidos en la pestaña de dunamixfy.cr, con la cuenta de proveedor de Costa Rica.
  dunamixfy_cr: { pais: "duna", archivo: "lectores/dunamixfy.js", funcion: "leerDunamixfy", estado: "__leerDunamixfy", archivos: ["dunamixfy", "dunamixfyventas"], frente: true },
  // México (0.4.0, 30 oct 2026): los mismos lectores en la pestaña de app.dropi.mx, con la cuenta de proveedor.
  proveedor_mx: { pais: "mx", archivo: "lectores/dropi-diario.js", funcion: "dropiDiario", estado: "__dropiDiario", archivos: ["pedidos", "cartera", "retiros", "stock"] },
  ventas_mx: { pais: "mx", archivo: "lectores/ventas-dropi.js", funcion: "ventasDropi", estado: "__ventasDropi", archivos: ["resumen", "movimientos"] },
  catalogo_mx: { pais: "mx", archivo: "lectores/catalogo.js", funcion: "leerCatalogo", estado: "__catalogo", archivos: ["catalogo"] },
  // Droplatam (0.9.0, 4 dic 2026): los mismos lectores de Dropi en la pestaña de mx.droplatam.com.br (Dropi México con otra marca), con la cuenta de proveedor ECOMFIVE.
  droplatam_mx: { pais: "dl", archivo: "lectores/dropi-diario.js", funcion: "dropiDiario", estado: "__dropiDiario", archivos: ["pedidos", "cartera", "retiros", "stock"] },
  droplatam_ventas_mx: { pais: "dl", archivo: "lectores/ventas-dropi.js", funcion: "ventasDropi", estado: "__ventasDropi", archivos: ["resumen", "movimientos"] },
  // La competencia de Droplatam (0.16.1): todo su catálogo con la sesión de proveedor de allá, aparte del de Dropi México.
  droplatam_competencia_mx: { pais: "dl", archivo: "lectores/competencia.js", funcion: "leerCompetencia", estado: "__competencia", archivos: ["competencia"] },
  // La competencia de Dropi (0.8.5): todo el catálogo del país con la sesión de proveedor, para Análisis de competencia.
  competencia: { pais: "pa", archivo: "lectores/competencia.js", funcion: "leerCompetencia", estado: "__competencia", archivos: ["competencia"] },
  competencia_cr: { pais: "cr", archivo: "lectores/competencia.js", funcion: "leerCompetencia", estado: "__competencia", archivos: ["competencia"] },
  competencia_mx: { pais: "mx", archivo: "lectores/competencia.js", funcion: "leerCompetencia", estado: "__competencia", archivos: ["competencia"] },
  // Tu Winner (0.5.0): los ganadores de Panamá y México en la pestaña de app.tuwinner.com.
  tuwinner: { pais: "tw", archivo: "lectores/tuwinner.js", funcion: "leerTuWinner", estado: "__tuwinner", archivos: ["tuwinner"] },
  // SISCORE (0.8.0): las guías de Servientrega de la cuenta de la tienda, para Logística de tienda. Solo lectura.
  siscore: { pais: "siscore", archivo: "lectores/siscore.js", funcion: "leerSiscore", estado: "__siscore", archivos: ["siscore"], frente: true },
  // La competencia en Drop (0.8.4): el Catálogo completo con la sesión de DROPSHIPPER (en un perfil aparte de Chrome). `ruta`: la pestaña va ahí antes de leer.
  competencia_drop: { pais: "drop", archivo: "lectores/competencia-drop.js", funcion: "leerCompetenciaDrop", estado: "__competenciaDrop", archivos: ["competenciadrop"], frente: true, ruta: "/dropshipping" },
};
// Las direcciones firmadas de subida del sistema: solo a su carpeta temporal de «Actualizar Dropi» y solo en el proyecto de Supabase
// del sistema (auditoría 27 oct 2026: antes cualquier proyecto *.supabase.co pasaba y lo leído podía terminar en otro lado).
const SUBIDA = /^https:\/\/bcpndbpxbcfruivgizjn\.supabase\.co\/storage\/v1\/object\/upload\/sign\/wms-compras\/tmp-dropi-panel\/[0-9a-f-]{36}\/[a-z]+\.json\?token=/;

const validarPais = (p) => {
  if (!Object.hasOwn(ORIGEN, p)) throw new Error("País no válido.");
  return p;
};

function cargada(id) {
  return new Promise((ok) => {
    const reloj = setTimeout(listo, 30000);
    function listo() {
      clearTimeout(reloj);
      chrome.tabs.onUpdated.removeListener(alCambiar);
      ok();
    }
    function alCambiar(tid, info) {
      if (tid === id && info.status === "complete") listo();
    }
    chrome.tabs.onUpdated.addListener(alCambiar);
  });
}

/** Si no se puede entrar a la pestaña (dormida por Chrome o con una página de error), se recarga una vez y se espera (0.5.1, 2 nov 2026). */
async function despierta(t) {
  const entra = () =>
    chrome.scripting
      .executeScript({ target: { tabId: t.id }, world: "MAIN", func: () => true })
      .then(() => true)
      .catch(() => false);
  if (!t.discarded && (await entra())) return t;
  await chrome.tabs.reload(t.id);
  await cargada(t.id);
  return chrome.tabs.get(t.id);
}

/**
 * La pestaña de Dropi del país: la que ya está abierta o, con `crear`, una nueva. `frente`: la pone al frente. Entre varias abiertas prefiere una despierta
 * y cargada; si la elegida no deja entrar (dormida o con error, como la de Tu Winner el 2 nov 2026), la recarga antes de usarla.
 */
async function pestana(pais, crear, frente) {
  const abiertas = await chrome.tabs.query({ url: `${ORIGEN[pais]}/*` });
  const elegida = abiertas.find((x) => !x.discarded && x.status === "complete") || abiertas.find((x) => !x.discarded) || abiertas[0];
  const t = elegida ? await despierta(elegida) : null;
  if (t) {
    if (frente) {
      await chrome.tabs.update(t.id, { active: true });
      await chrome.windows.update(t.windowId, { focused: true });
    }
    return t;
  }
  if (!crear) return null;
  const nueva = await chrome.tabs.create({ url: `${ORIGEN[pais]}${INICIO[pais] || "/dashboard/home"}`, active: !!frente });
  await cargada(nueva.id);
  if (frente) await chrome.windows.update(nueva.windowId, { focused: true });
  return chrome.tabs.get(nueva.id);
}

async function enPagina(tabId, func, args = []) {
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func, args });
  return r ? r.result : undefined;
}

// Corre dentro de la pestaña de Dropi: si hay sesión, de qué cuenta y cuándo vence. Nunca devuelve el token.
function leerSesion() {
  let t = null;
  let o = {};
  let vence = null;
  try {
    t = JSON.parse(localStorage.getItem("DROPI_token") || "null");
  } catch {}
  try {
    o = (JSON.parse(localStorage.getItem("DROPI_LoginResult") || "{}") || {}).objects || {};
  } catch {}
  try {
    vence = t ? new Date(JSON.parse(atob(t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).exp * 1000).toISOString() : null;
  } catch {}
  return { hay: !!t && !location.pathname.startsWith("/auth"), tipoUsuario: o.type_user || null, tienda: o.store_name || null, vence };
}

// Corre dentro de la pestaña de Tu Winner: si hay sesión (su token está en la página). Nunca devuelve el token.
function leerSesionTuWinner() {
  // 29 dic 2026: con la página nueva de Tu Winner la sesión está en «user» (antes, «old_user_t»).
  let hay = false;
  try {
    hay = !!JSON.parse(localStorage.getItem("user") || "{}").token;
  } catch {}
  return { hay: hay && !location.pathname.startsWith("/auth"), tipoUsuario: null, tienda: null, vence: null };
}

// Corre dentro de la pestaña de Drop: si la cuenta abierta es la de proveedor (su «Mis productos» abre) o si Drop manda al catálogo de dropshipper o a entrar.
// La sesión es una cookie: nunca se lee ni sale de la página.
async function leerSesionDrop() {
  try {
    const r = await fetch("/vendor/products", { credentials: "include" });
    const ruta = new URL(r.url).pathname;
    if (ruta.startsWith("/vendor")) return { hay: true, tipoUsuario: "VENDOR", tienda: null, vence: null };
    if (/^\/(dropshipping|dashboard|catalog)/.test(ruta)) return { hay: true, tipoUsuario: "DROPSHIPPER", tienda: null, vence: null };
    return { hay: false, tipoUsuario: null, tienda: null, vence: null };
  } catch {
    return { hay: false, tipoUsuario: null, tienda: null, vence: null };
  }
}

// Corre dentro de la pestaña de Dunamixfy: si hay sesión y de qué cuenta (el rol que dice /api/me: «SUPPLIER» es la de proveedor). La cookie nunca sale de la página.
async function leerSesionDunamixfy() {
  try {
    const r = await fetch("/api/me", { credentials: "include" });
    if (!r.ok) return { hay: false, tipoUsuario: null, tienda: null, vence: null };
    const u = ((await r.json()) || {}).user || {};
    return { hay: true, tipoUsuario: typeof u.role === "string" ? u.role : null, tienda: null, vence: null };
  } catch {
    return { hay: false, tipoUsuario: null, tienda: null, vence: null };
  }
}

// Corre dentro de la pestaña de SISCORE: si hay sesión (la página es la del cliente, no la de entrar) y de qué tienda es la cuenta («sent=KENKU»).
// La sesión es una cookie: nunca se lee ni sale de la página.
function leerSesionSiscore() {
  const enCliente = location.pathname.startsWith("/app/app-cliente/") && !/index\.php$/.test(location.pathname);
  const tienda = new URLSearchParams(location.search).get("sent") || ((document.body && document.body.innerText.match(/Desde\s+([A-Z0-9 ._-]{2,40})/)) || [])[1] || null;
  return { hay: enCliente, tipoUsuario: enCliente ? "CLIENTE" : null, tienda: tienda ? tienda.trim() : null, vence: null };
}

// ── Teléfono web de Zadarma (0.14.0) ──
const ZADARMA = "https://my.zadarma.com";

// Corre en la pestaña del teléfono web de Zadarma: escribe el número y pulsa el botón verde, como la asesora. `state` y `phoneProblem` son del teléfono web (phoneView2.js).
function marcarEnZadarma(numero) {
  try {
    /* global state, phoneProblem */
    if (typeof state !== "undefined" && state !== "notcalling") return { ocupado: true, error: "El teléfono web de Zadarma tiene una llamada en curso: termínala y vuelve a pulsar «Llamar»." };
    if (typeof phoneProblem !== "undefined" && phoneProblem) return { error: "El teléfono web de Zadarma no está listo (micrófono o conexión): revísalo en su pestaña." };
    const campo = document.getElementById("phoneNumber");
    const boton = document.querySelector(".call");
    if (!campo || !boton || !window.jQuery) return { error: "La pestaña de Zadarma no muestra el teléfono web." };
    window.jQuery(campo).val("+" + numero).change();
    boton.click();
    return { ok: true };
  } catch (e) {
    return { error: String((e && e.message) || e) };
  }
}

async function llamarEnZadarma(m) {
  const numero = String((m && m.numero) || "").replace(/\D/g, "");
  if (!/^\d{8,15}$/.test(numero)) throw new Error("Número no válido.");
  const abiertas = await chrome.tabs.query({ url: `${ZADARMA}/connect/*` });
  const elegida = abiertas.find((x) => !x.discarded && x.status === "complete") || abiertas.find((x) => !x.discarded) || abiertas[0];
  if (!elegida) {
    const nueva = await chrome.tabs.create({ url: `${ZADARMA}/connect/?number=${encodeURIComponent("+" + numero)}`, active: true });
    await cargada(nueva.id);
    await chrome.windows.update(nueva.windowId, { focused: true });
    const t = await chrome.tabs.get(nueva.id);
    if (!new URL(t.url || ZADARMA).pathname.startsWith("/connect")) return { sesion: "falta", error: "Entra a Zadarma en la pestaña que se abrió y vuelve a pulsar «Llamar»." };
    return { abierta: true };
  }
  const t = await despierta(elegida);
  await chrome.tabs.update(t.id, { active: true });
  await chrome.windows.update(t.windowId, { focused: true });
  if (!new URL(t.url || ZADARMA).pathname.startsWith("/connect")) return { sesion: "falta", error: "Entra a Zadarma en su pestaña y vuelve a pulsar «Llamar»." };
  return (await enPagina(t.id, marcarEnZadarma, [numero])) || { error: "El teléfono web de Zadarma no respondió." };
}

async function atender(m, remitente) {
  switch (m && m.tipo) {
    case "zadarma-llamar":
      return llamarEnZadarma(m);
    case "hola":
      return { version: chrome.runtime.getManifest().version };
    case "auto-fin":
      return finAuto(m, remitente);
    case "rastrear":
      return rastrear(m);
    case "rastrear-seguir": {
      const d = datosRastreo(m);
      const t = await pestanaRastreoValida(m.pestana, d.empresa);
      return leerRastreoEnPestana(t.id, d);
    }
    case "rastrear-mostrar": {
      const t = await pestanaRastreoValida(m.pestana);
      await chrome.tabs.update(t.id, { active: true });
      await chrome.windows.update(t.windowId, { focused: true });
      return { ok: true };
    }
    case "rastrear-cerrar": {
      const t = await pestanaRastreoValida(m.pestana).catch(() => null);
      if (t) await chrome.tabs.remove(t.id).catch(() => null);
      await anotarPestanaRastreo(m.pestana, false);
      return { ok: true };
    }
    case "drop-direccion":
      return direccionEnDrop(m);
    case "buscar-videos":
      return buscarVideos(m);
    case "buscar-videos-fin":
      return finBuscarVideos(remitente);
    case "sesion": {
      const t = await pestana(validarPais(m.pais), !!m.abrir, false);
      if (!t) return { pestana: false, hay: false, tipoUsuario: null, tienda: null, vence: null };
      const lector = m.pais === "tw" ? leerSesionTuWinner : m.pais === "drop" ? leerSesionDrop : m.pais === "duna" ? leerSesionDunamixfy : m.pais === "siscore" ? leerSesionSiscore : leerSesion;
      return { pestana: true, ...(await enPagina(t.id, lector)) };
    }
    case "mostrar":
      await pestana(validarPais(m.pais), true, true);
      return { ok: true };
    case "lanzar": {
      const l = LECTORES[m.lector];
      if (!l || !Object.hasOwn(LECTORES, m.lector)) throw new Error("Lector desconocido.");
      const subida = {};
      for (const a of l.archivos) {
        const u = m.subida && m.subida[a];
        if (typeof u !== "string" || !SUBIDA.test(u)) throw new Error("Dirección de subida no válida.");
        subida[a] = u;
      }
      const d = m.dias;
      // Hasta 1.000 días (MAX_DIAS_LECTURA del sistema): la primera lectura de México trae desde julio de 2024.
      const entero = (x) => Number.isInteger(x) && x > 0 && x <= 1000;
      const dias = d && entero(d.pedidos) && entero(d.cartera) ? { pedidos: d.pedidos, cartera: d.cartera } : null;
      // Las guías que el lector de SISCORE no vuelve a rastrear (0.8.3): solo números de guía y su estado, con tope.
      const ss = m.saltar;
      const saltar =
        ss && typeof ss === "object" && !Array.isArray(ss)
          ? Object.fromEntries(Object.entries(ss).filter(([k, v]) => /^[0-9A-Za-z-]{4,40}$/.test(k) && typeof v === "string" && v.length <= 200).slice(0, 20000))
          : null;
      // Las órdenes viejas sin terminar del lector de pedidos de Dropi (0.13.0): pares [número, fecha], con tope.
      const viejas = Array.isArray(m.viejas)
        ? m.viejas.filter((v) => Array.isArray(v) && Number.isSafeInteger(v[0]) && v[0] > 0 && /^\d{4}-\d{2}-\d{2}$/.test(String(v[1]))).slice(0, 1000).map((v) => [v[0], String(v[1])])
        : null;
      // Las órdenes de Dropi que el sistema todavía no tiene leídas al detalle (0.15.0): solo números, con tope.
      const detalles = Array.isArray(m.detalles) ? m.detalles.filter((n) => Number.isSafeInteger(n) && n > 0).slice(0, 6000) : null;
      const t = await pestana(l.pais, true, !!l.frente);
      // Un lector que lee una página fija (la competencia, en el Catálogo de Drop): la pestaña va ahí antes de leer.
      if (l.ruta && new URL(t.url || ORIGEN[l.pais]).pathname !== l.ruta) {
        await chrome.tabs.update(t.id, { url: `${ORIGEN[l.pais]}${l.ruta}` });
        await cargada(t.id);
      }
      await chrome.scripting.executeScript({ target: { tabId: t.id }, world: "MAIN", files: [l.archivo] });
      await enPagina(
        t.id,
        (funcion, s, dd, sa, vi, de) => {
          window[funcion](s, dd || undefined, sa || undefined, vi || undefined, de || undefined);
          return "iniciado";
        },
        [l.funcion, subida, dias, saltar, viejas, detalles],
      );
      await chrome.storage.session.set({ [`pestana-${m.lector}`]: t.id });
      // La pestaña del sistema que lo pidió, para devolverla al frente cuando termine.
      if (l.frente && remitente && remitente.tab) await chrome.storage.session.set({ [`volver-${m.lector}`]: remitente.tab.id });
      return { ok: true };
    }
    case "avance": {
      const l = LECTORES[m.lector];
      if (!l || !Object.hasOwn(LECTORES, m.lector)) throw new Error("Lector desconocido.");
      const guardada = (await chrome.storage.session.get(`pestana-${m.lector}`))[`pestana-${m.lector}`];
      // Si la extensión se recargó a medias, no recuerda la pestaña: se busca la de Dropi del país (27 oct 2026).
      const t = (guardada ? await chrome.tabs.get(guardada).catch(() => null) : null) || (await pestana(l.pais, false, false));
      const nombre = l.pais === "dl" ? "Droplatam" : l.pais === "drop" ? "Drop" : l.pais === "duna" ? "Dunamixfy" : l.pais === "tw" ? "Tu Winner" : l.pais === "siscore" ? "SISCORE" : "Dropi";
      if (!t) throw new Error(`Se cerró la pestaña de ${nombre} mientras se leía.`);
      if (t.discarded) throw new Error(`Chrome cerró la pestaña de ${nombre} para ahorrar memoria y se perdió lo leído: vuelve a pulsar «Actualizar» y deja esa pestaña abierta.`);
      const a = await enPagina(
        t.id,
        (variable) => {
          const e = window[variable];
          if (!e) return null;
          const { errores, ...resto } = e;
          return JSON.parse(JSON.stringify({ ...resto, errores: errores ? Object.keys(errores).length : 0 }));
        },
        [l.estado],
      );
      // Terminó: vuelve al frente la pestaña del sistema (una sola vez).
      const clave = `volver-${m.lector}`;
      const volver = a && a.fin ? (await chrome.storage.session.get(clave))[clave] : null;
      if (volver) {
        await chrome.storage.session.remove(clave);
        const s = await chrome.tabs.get(volver).catch(() => null);
        if (s) await chrome.tabs.update(s.id, { active: true }).catch(() => null);
      }
      return a;
    }
  }
  throw new Error("Pedido desconocido.");
}

// ── Rastreo de guías de Costa Rica (0.11.0) ──
const RASTREO = {
  wyn: { host: "wynexpress.com", url: (g) => `https://wynexpress.com/es/tracking?number_id=${encodeURIComponent(g)}` },
  // Moovin: el formulario se llena en la página (pide guía y apellido); su consulta va por una acción de su servidor.
  moovin: { host: "www.moovin.me", url: () => "https://www.moovin.me/rastreo?pais=CR" },
  pap: { host: "tracking.puertaapuertacr.com", url: (g) => `https://tracking.puertaapuertacr.com/?number=${encodeURIComponent(g)}` },
};

function datosRastreo(m) {
  if (!m || !Object.hasOwn(RASTREO, m.empresa)) throw new Error("Transportadora no válida.");
  const guia = String(m.guia || "").trim().toUpperCase();
  if (!/^[A-Z0-9-]{4,40}$/.test(guia)) throw new Error("Guía no válida.");
  const apellidos = (Array.isArray(m.apellidos) ? m.apellidos : []).filter((a) => typeof a === "string" && /^[\p{L}' -]{2,40}$/u.test(a)).slice(0, 3);
  return { empresa: m.empresa, guia, apellidos };
}

async function pestanasRastreo() {
  return (await chrome.storage.session.get("rastreo-pestanas"))["rastreo-pestanas"] || [];
}
async function anotarPestanaRastreo(id, poner) {
  const ids = (await pestanasRastreo()).filter((x) => x !== id);
  if (poner) ids.push(id);
  await chrome.storage.session.set({ "rastreo-pestanas": ids.slice(-20) });
}
/** Solo una pestaña que esta extensión abrió para rastrear y que sigue en la página de esa transportadora. */
async function pestanaRastreoValida(id, empresa) {
  if (!Number.isInteger(id) || !(await pestanasRastreo()).includes(id)) throw new Error("Esa pestaña no es de un rastreo.");
  const t = await chrome.tabs.get(id).catch(() => null);
  if (!t) throw new Error("Se cerró la pestaña de la transportadora.");
  if (empresa && new URL(t.url || "about:blank").host !== RASTREO[empresa].host) throw new Error("La pestaña ya no está en la página de la transportadora.");
  return t;
}

async function leerRastreoEnPestana(tabId, d) {
  let r;
  try {
    await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", files: ["lectores/rastreo.js"] });
    r = await enPagina(tabId, (e, g, a) => window.__ecoRastrear(e, g, a), [d.empresa, d.guia, d.apellidos]);
  } catch (e) {
    r = { error: String((e && e.message) || e) };
  }
  if (r && r.verificacion) {
    await anotarPestanaRastreo(tabId, true);
    return { verificacion: true, motivo: r.motivo, pestana: tabId };
  }
  await anotarPestanaRastreo(tabId, false);
  await chrome.tabs.remove(tabId).catch(() => null);
  return r || { error: "La página de la transportadora no respondió." };
}

async function rastrear(m) {
  const d = datosRastreo(m);
  const t = await chrome.tabs.create({ url: RASTREO[d.empresa].url(d.guia), active: !!m.frente });
  await cargada(t.id);
  return leerRastreoEnPestana(t.id, d);
}

// ── «Buscar 10 videos» de Selección (0.16.0) ──
const SITIO_VIDEOS = {
  meta: (q, inactivos) =>
    `https://www.facebook.com/ads/library/?active_status=${inactivos ? "all" : "active"}&ad_type=all&country=ALL&media_type=video&search_type=keyword_unordered&content_languages[0]=es&q=${encodeURIComponent(q)}`,
  tiktok: (q) => `https://www.tiktok.com/search/video?q=${encodeURIComponent(q)}`,
  etiqueta: (q) => `https://www.tiktok.com/tag/${encodeURIComponent(q)}`,
};

/** La ventana de las búsquedas: la que ya abrió esta extensión o una nueva. Es una ventana aparte porque una pestaña de fondo no carga los videos. */
async function ventanaVideos(url) {
  const id = (await chrome.storage.session.get("videos-pestana"))["videos-pestana"];
  const abierta = Number.isInteger(id) ? await chrome.tabs.get(id).catch(() => null) : null;
  if (abierta) {
    const lista = cargada(abierta.id);
    await chrome.tabs.update(abierta.id, { url });
    await lista;
    return chrome.tabs.get(abierta.id);
  }
  const v = await chrome.windows.create({ url, type: "popup", focused: false, width: 1000, height: 820 });
  const t = (v.tabs && v.tabs[0]) || (await chrome.tabs.query({ windowId: v.id }))[0];
  await chrome.storage.session.set({ "videos-pestana": t.id });
  if (t.status !== "complete") await cargada(t.id);
  return chrome.tabs.get(t.id);
}

async function buscarVideos(m) {
  if (!m || !Object.hasOwn(SITIO_VIDEOS, m.sitio)) throw new Error("Sitio no válido.");
  const q = String(m.q || "").trim();
  if (!/^[\p{L}\p{N}\s&'.+-]{3,80}$/u.test(q)) throw new Error("Búsqueda no válida.");
  const t = await ventanaVideos(SITIO_VIDEOS[m.sitio](q, !!m.inactivos));
  let r = null;
  let antes = 0;
  let quietas = 0;
  for (let i = 0; i < 16; i++) {
    await new Promise((ok) => setTimeout(ok, 2000));
    await chrome.scripting.executeScript({ target: { tabId: t.id }, world: "MAIN", files: ["lectores/videos.js"] });
    r = await enPagina(t.id, () => window.__ecoVideos());
    if (!r) continue;
    // Si otra ventana la tapa, Chrome la duerme y no carga: se pone al frente.
    if (r.oculta || r.verificacion) await chrome.windows.update(t.windowId, { focused: true });
    if (r.verificacion) return { verificacion: true };
    if ((r.sesion && i >= 2) || r.vacio || r.n >= 45) break;
    quietas = r.n === antes ? quietas + 1 : 0;
    antes = r.n;
    if (quietas >= 3 && (r.n > 0 || i >= 7)) break;
  }
  if (!r) return { error: "La página no respondió." };
  if (r.sesion) return { sesion: "falta" };
  return { n: r.n, lectura: r.lectura };
}

async function finBuscarVideos(remitente) {
  const id = (await chrome.storage.session.get("videos-pestana"))["videos-pestana"];
  await chrome.storage.session.remove("videos-pestana");
  if (Number.isInteger(id)) await chrome.tabs.remove(id).catch(() => null);
  if (remitente && remitente.tab) await chrome.windows.update(remitente.tab.windowId, { focused: true }).catch(() => null);
  return { ok: true };
}

// ── Cambio de dirección en Drop (0.12.0; freno 0.12.1) ──
function datosDireccionDrop(m) {
  const s = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const a = m.antes && typeof m.antes === "object" ? m.antes : null;
  const antes = a ? { provincia: s(a.provincia, 60), canton: s(a.canton, 60), distrito: s(a.distrito, 80), direccion: s(a.direccion, 600) } : null;
  const d = {
    numero: s(m.numero, 30),
    provincia: s(m.provincia, 60),
    canton: s(m.canton, 60),
    distrito: s(m.distrito, 80),
    direccion: typeof m.direccion === "string" ? m.direccion.slice(0, 255) : "",
    tienda: s(m.tienda, 80),
    antes: antes && antes.direccion ? antes : null,
    forzar: m.forzar === true,
  };
  if (!/^[A-Za-z0-9#-]{2,30}$/.test(d.numero)) throw new Error("Número de pedido no válido.");
  if (!d.provincia || !d.canton || d.direccion.trim().length < 5) throw new Error("Faltan datos de la dirección.");
  return d;
}

// Corre en la pestaña de Drop: el nombre de la cuenta abierta (el botón de abajo del menú, «Nuvo Costa Rica Dropshipper»).
function cuentaDrop() {
  const b = [...document.querySelectorAll("button")].find((x) => /dropshipper$/i.test((x.textContent || "").replace(/\s+/g, " ").trim()));
  return b ? b.textContent.replace(/\s+/g, " ").replace(/dropshipper$/i, "").trim() : null;
}

async function direccionEnDrop(m) {
  const c = datosDireccionDrop(m);
  const t = await pestana("drop", true, false);
  const s = await enPagina(t.id, leerSesionDrop);
  if (!s || !s.hay) return { sesion: "falta", error: "No hay sesión abierta en Drop: entra con la cuenta de dropshipper de la tienda en la pestaña de Drop y vuelve a pulsar «Actualizar en Drop»." };
  if (s.tipoUsuario !== "DROPSHIPPER") return { sesion: "otra", error: "La pestaña de Drop tiene abierta la cuenta de proveedor: para cambiar direcciones hay que entrar con la cuenta de dropshipper de la tienda." };
  for (const tab of ["unconfirmed", "all"]) {
    await chrome.tabs.update(t.id, { url: `${ORIGEN.drop}/orders-history?tab=${tab}&${tab}.shopifyOrderNumber=${encodeURIComponent(c.numero)}` });
    await cargada(t.id);
    if (c.tienda && tab === "unconfirmed") {
      const cuenta = await enPagina(t.id, cuentaDrop).catch(() => null);
      const norma = (x) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
      if (cuenta && !norma(cuenta).includes(norma(c.tienda)) && !norma(c.tienda).includes(norma(cuenta))) return { sesion: "otra", error: `La cuenta abierta en Drop es «${cuenta}», no «${c.tienda}»: entra con la cuenta de dropshipper de ${c.tienda}.` };
    }
    let r;
    try {
      await chrome.scripting.executeScript({ target: { tabId: t.id }, world: "MAIN", files: ["lectores/drop-direccion.js"] });
      r = await enPagina(t.id, (x) => window.__ecoDireccionDrop(x), [c]);
    } catch (e) {
      r = { error: String((e && e.message) || e) };
    }
    if (!r || !r.noEsta) return r || { error: "Drop no respondió." };
  }
  return { error: `Drop no tiene el pedido ${c.numero} (ni en «Sin confirmar» ni en las órdenes del último mes).` };
}

// La única página que puede hablarle a la extensión (por el puente). La ventanita de la extensión también puede.
const SISTEMA = "https://mom-beta-proveduria.vercel.app";

// ── Actualización automática de Dropi Panamá (0.10.0) ──
const AUTO_RUTA = "/publicaciones-dropi/actualizar";
const AUTO_URL = `${SISTEMA}${AUTO_RUTA}?auto=pa`;
const AUTO_MAX_MS = 60 * 60000;
const MIN = 60000;
const horaPanama = () => new Date(Date.now() - 5 * 60 * MIN).getUTCHours();

function programarAuto() {
  chrome.alarms.get("auto-dropi", (a) => {
    if (!a) chrome.alarms.create("auto-dropi", { delayInMinutes: 1, periodInMinutes: 15 });
  });
}
chrome.runtime.onInstalled.addListener(programarAuto);
chrome.runtime.onStartup.addListener(programarAuto);
programarAuto();
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "auto-dropi") revisarAuto().catch(() => null);
});

const anotar = (motivo) => chrome.storage.local.set({ autoRevision: Date.now(), autoMotivo: motivo });

async function revisarAuto() {
  const g = await chrome.storage.local.get(["autoTab", "autoDesde", "autoProxima"]);
  // Hay una en curso: se espera; si pasó una hora sin avisar, se cierra y se vuelve a intentar en media hora.
  if (g.autoTab) {
    const t = await chrome.tabs.get(g.autoTab).catch(() => null);
    if (t && Date.now() - (g.autoDesde || 0) < AUTO_MAX_MS) return anotar("Actualizando ahora.");
    if (t) await chrome.tabs.remove(t.id).catch(() => null);
    await chrome.storage.local.set({ autoTab: null, autoProxima: Date.now() + 30 * MIN });
    return anotar("La anterior no terminó en una hora: se cerró y se reintenta en 30 minutos.");
  }
  const h = horaPanama();
  if (h < 7 || h >= 22) return anotar("Fuera de horario (7 a. m. a 10 p. m. de Panamá).");
  if (g.autoProxima && Date.now() < g.autoProxima) return anotar("Todavía no toca.");
  // Solo con Dropi Panamá abierto en este Chrome (si Chrome la durmió, se despierta) y la sesión de proveedor ECOMFIVE con tiempo para leer.
  // Nunca abre Dropi ni inicia sesión.
  const dropi = await pestana("pa", false, false).catch(() => null);
  if (!dropi) return anotar("Dropi Panamá no está abierto en este Chrome.");
  const s = await enPagina(dropi.id, leerSesion).catch(() => null);
  if (!s || !s.hay) return anotar("Dropi Panamá no tiene la sesión abierta.");
  if (s.tipoUsuario !== "SUPPLIER" || s.tienda !== "ECOMFIVE") return anotar("Dropi Panamá tiene otra cuenta (no la de proveedor ECOMFIVE).");
  if (s.vence && Date.parse(s.vence) < Date.now() + 45 * MIN) return anotar("La sesión de Dropi Panamá vence en menos de 45 minutos.");
  await anotar("Abrió «Actualizar Dropi» en una pestaña de fondo.");
  const nueva = await chrome.tabs.create({ url: AUTO_URL, active: false });
  await chrome.storage.local.set({ autoTab: nueva.id, autoDesde: Date.now() });
  await cargada(nueva.id);
  const c = await chrome.tabs.get(nueva.id).catch(() => null);
  // Sin sesión en el sistema (la página manda a entrar): se cierra y se vuelve a intentar en una hora.
  if (!c || !String(c.url || "").startsWith(`${SISTEMA}${AUTO_RUTA}`)) {
    if (c) await chrome.tabs.remove(c.id).catch(() => null);
    await chrome.storage.local.set({ autoTab: null, autoProxima: Date.now() + 60 * MIN });
    await anotar("El sistema pidió iniciar sesión: se reintenta en una hora.");
  }
}

/** La página automática terminó (o no tocaba): se anota la próxima (entre ahora y 24 horas; si no, en 3 horas) y se cierra su pestaña. */
async function finAuto(m, remitente) {
  const g = await chrome.storage.local.get(["autoTab"]);
  if (!remitente || !remitente.tab || remitente.tab.id !== g.autoTab) return { ok: false };
  const p = Date.parse((m && m.proxima) || "");
  const proxima = Number.isFinite(p) && p > Date.now() && p < Date.now() + 24 * 60 * MIN ? p : Date.now() + 3 * 60 * MIN;
  await chrome.storage.local.set({ autoTab: null, autoProxima: proxima, autoRevision: Date.now(), autoMotivo: "Terminó la última automática." });
  const id = remitente.tab.id;
  setTimeout(() => chrome.tabs.remove(id).catch(() => null), 2000);
  return { ok: true };
}

chrome.runtime.onMessage.addListener((msg, remitente, responder) => {
  // Solo de esta misma extensión, y si viene del puente, solo desde una página del sistema (auditoría 27 oct 2026).
  if (remitente.id !== chrome.runtime.id) return false;
  const desdeVentanita = !remitente.tab && (remitente.url || "").startsWith(chrome.runtime.getURL(""));
  if (!desdeVentanita && remitente.origin !== SISTEMA) return false;
  atender(msg, remitente).then(responder, (e) => responder({ error: String((e && e.message) || e) }));
  return true;
});
