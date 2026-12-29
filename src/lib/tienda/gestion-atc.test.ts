import { test } from "node:test";
import assert from "node:assert/strict";
import { MOTIVOS_ANULACION, esperaLevantadaEnNotas, VISTAS_ATC, confirmadoAtc, lineaCronologia, planAtc, dejarSolo, etiquetaAnulado, etiquetasDeGestion, esConfirmadoEnLlamada, cambioDeDineroBloqueado, etiquetasFijas, anuladoPorEtiqueta, planDeshacerAnular, planDeshacerConfirmar, pagoSinAcreditar, sigueSinConfirmar } from "./gestion-atc";

const PA = { codigoPais: "PA" };

test("los 12 motivos del manual más el de supervisión, todos MOT- y de menos de 40 letras", () => {
  assert.equal(MOTIVOS_ANULACION.filter((m) => !m.supervision).length, 12);
  assert.equal(MOTIVOS_ANULACION.filter((m) => m.supervision).map((m) => m.etiqueta).join(), "MOT-TIENDA-NO-GESTIONA");
  for (const m of MOTIVOS_ANULACION) assert.ok(/^MOT-[A-Z-]+$/.test(m.etiqueta) && m.etiqueta.length <= 40, m.etiqueta);
});

test("confirmar: queda solo con CONFIRMADO y la zona", () => {
  const p = planAtc("confirmar", ["por confirmar datos", "Confirmada", "chatbot", "CIUDAD"], { ...PA, zona: "INTERIOR/SERVIENTREGA" });
  assert.deepEqual(p, { zona: "INTERIOR/SERVIENTREGA", agregar: ["CONFIRMADO", "INTERIOR/SERVIENTREGA"], quitar: ["por confirmar datos", "Confirmada", "chatbot", "CIUDAD"] });
  assert.deepEqual(planAtc("confirmar", ["novedad"], { ...PA, zona: "ciudad" }), { zona: "CIUDAD", agregar: ["CONFIRMADO", "CIUDAD"], quitar: ["novedad"] });
  assert.ok("error" in planAtc("confirmar", [], { ...PA, zona: null }));
  assert.ok("error" in planAtc("confirmar", [], { ...PA, zona: "CIUDAD-GAM" }), "la zona de Costa Rica no vale en Panamá");
});

test("«confirmado» en minúscula se cambia por CONFIRMADO; las del dinero se quedan", () => {
  assert.deepEqual(dejarSolo(["confirmado", "CIUDAD", "no acreditado", "easysell_cod_form"], ["CONFIRMADO", "CIUDAD"]), { agregar: ["CONFIRMADO"], quitar: ["confirmado", "easysell_cod_form"] });
  assert.deepEqual(dejarSolo(["CONFIRMADO", "CIUDAD", "acreditado"], ["CONFIRMADO", "CIUDAD"]), { agregar: [], quitar: [] });
});

test("novedad: quita la zona y pone novedad", () => {
  assert.deepEqual(planAtc("novedad", ["CIUDAD", "chatbot"], PA), { agregar: ["novedad"], quitar: ["CIUDAD"] });
});

test("anular: queda solo con la zona, ANULADO/VERIFICADO y un motivo; sin zona la pide", () => {
  assert.deepEqual(planAtc("anular", ["CIUDAD", "CONFIRMADO", "novedad"], { ...PA, motivo: "MOT-CLIENTE-NO-CONTESTA" }), {
    zona: "CIUDAD",
    agregar: ["ANULADO/VERIFICADO", "MOT-CLIENTE-NO-CONTESTA"],
    quitar: ["CONFIRMADO", "novedad"],
  });
  assert.ok("error" in planAtc("anular", ["por confirmar datos"], { ...PA, motivo: "MOT-CLIENTE-NO-CONTESTA" }), "sin zona no se anula");
  assert.deepEqual(planAtc("anular", ["por confirmar datos", "Confirmada"], { ...PA, motivo: "MOT-CLIENTE-NO-CONTESTA", zona: "CIUDAD" }), {
    zona: "CIUDAD",
    agregar: ["CIUDAD", "ANULADO/VERIFICADO", "MOT-CLIENTE-NO-CONTESTA"],
    quitar: ["por confirmar datos", "Confirmada"],
  });
  assert.deepEqual(planAtc("anular", ["CIUDAD", "ANULADO", "MOT-CLIENTE-SIN-DINERO"], { ...PA, motivo: "MOT-CLIENTE-RECHAZA-PRECIO" }), {
    zona: "CIUDAD",
    agregar: ["ANULADO/VERIFICADO", "MOT-CLIENTE-RECHAZA-PRECIO"],
    quitar: ["ANULADO", "MOT-CLIENTE-SIN-DINERO"],
  });
  assert.ok("error" in planAtc("anular", ["CIUDAD"], { ...PA, motivo: "INVENTADA" }));
  assert.ok("error" in planAtc("anular", ["CIUDAD"], { ...PA, motivo: "MOT-TIENDA-NO-GESTIONA" }), "solo supervisión");
  assert.ok(!("error" in planAtc("anular", ["CIUDAD"], { ...PA, motivo: "MOT-TIENDA-NO-GESTIONA", supervision: true })));
});

test("confirmado: zona sin control, o la Confirmada de antes", () => {
  assert.equal(confirmadoAtc(["CIUDAD"]), true);
  assert.equal(confirmadoAtc(["CIUDAD", "por confirmar datos"]), false, "la IA pudo poner la zona, pero falta la asesora");
  assert.equal(confirmadoAtc(["Confirmada"]), true);
  assert.equal(confirmadoAtc(["chatbot"]), false);
});

test("vistas: por confirmar, 48 h, novedades, anulados sin motivo y sin etiqueta", () => {
  const ahora = Date.parse("2026-11-24T15:00:00Z");
  const v = (id: string) => VISTAS_ATC.find((x) => x.id === id)!;
  assert.equal(v("48h").incluye({ estado: "nuevo", etiquetas: ["por confirmar datos"], creado: "2026-11-21T10:00:00Z" }, ahora), true);
  assert.equal(v("48h").incluye({ estado: "nuevo", etiquetas: ["por confirmar datos"], creado: "2026-11-24T10:00:00Z" }, ahora), false);
  const listo = { estado: "confirmado" as const, etiquetas: ["CIUDAD"], creado: "" };
  assert.deepEqual([v("listos"), v("adelantados")].map((x) => x.incluye(listo, ahora)), [true, false]);
  assert.deepEqual([v("listos"), v("adelantados")].map((x) => x.incluye({ ...listo, esperaPago: true }, ahora)), [false, true], "el que espera su pago por adelantado no está listo para despacho");
  assert.equal(esperaLevantadaEnNotas(["Levantó la espera en Shopify: despacho ya puede prepararlo", lineaPaso("pago_adelantado", {})].map((texto) => ({ texto }))), false);
  assert.equal(v("por-confirmar").incluye({ estado: "nuevo", etiquetas: ["novedad"], creado: "" }, ahora), false);
  assert.equal(v("novedades").incluye({ estado: "nuevo", etiquetas: ["novedad"], creado: "" }, ahora), true);
  assert.equal(v("anulados-sin-motivo").incluye({ estado: "cancelado", etiquetas: ["CIUDAD"], creado: "2026-11-24T15:00:00Z" }, ahora), true);
  assert.equal(v("anulados-sin-motivo").incluye({ estado: "cancelado", etiquetas: ["CIUDAD", "MOT-CLIENTE-NO-CONTESTA"], creado: "2026-11-24T15:00:00Z" }, ahora), false);
  assert.equal(v("anulados-sin-motivo").incluye({ estado: "cancelado", etiquetas: ["ANULADO/VERIFICADO"], creado: "2026-11-10T15:00:00Z" }, ahora), false, "lo de antes del manual no cuenta");
  assert.equal(v("sin-pagar").incluye({ estado: "entregado", etiquetas: ["CIUDAD"], creado: "2026-11-10T15:00:00Z" }, ahora), false, "lo de antes del manual no cuenta");
  assert.equal(v("sin-pagar").incluye({ estado: "entregado", etiquetas: ["CIUDAD"], creado: "2026-11-25T15:00:00Z" }, ahora), true);
  assert.equal(v("sin-etiqueta").incluye({ estado: "nuevo", etiquetas: ["easysell_cod_form"], creado: "" }, ahora), true);
  assert.equal(v("sin-pagar").incluye({ estado: "entregado", etiquetas: ["CIUDAD", "acreditado"], creado: "" }, ahora), false);
});

test("la línea de la cronología dice qué y por qué", () => {
  assert.equal(lineaCronologia("anular", { motivo: "MOT-CLIENTE-SIN-DINERO", nota: "paga el viernes" }), "Cancelado en Shopify · MOT-CLIENTE-SIN-DINERO — paga el viernes");
});

test("cada tienda escribe el cancelado como ya lo usa, y las de gestión se ofrecen primero", () => {
  assert.equal(etiquetaAnulado("Kenku"), "ANULADO/VERIFICADO");
  assert.equal(etiquetaAnulado("Oferfy Panamá"), "ANULADO VERIFICADO");
  assert.deepEqual(etiquetasDeGestion("PA", "Nuvo"), ["CONFIRMADO", "CIUDAD", "INTERIOR/SERVIENTREGA", "ANULADO/VERIFICADO"]);
  const p = planAtc("anular", ["CIUDAD"], { ...PA, tienda: "Oferfy", motivo: "MOT-CLIENTE-NO-CONTESTA" });
  assert.ok(!("error" in p) && p.agregar.includes("ANULADO VERIFICADO"));
  for (const e of ["ANULADO/VERIFICADO", "ANULADO VERIFICADO"]) assert.equal(anuladoPorEtiqueta(["CIUDAD", e]), true, e);
  assert.equal(confirmadoAtc(["CONFIRMADO", "CIUDAD"]), true);
});

test("«acreditado» solo lo cambia Finanzas; «no acreditado» no se quita de lo ya pagado", () => {
  assert.match(String(cambioDeDineroBloqueado(["Acreditado"], [], false, null)), /Finanzas/);
  assert.match(String(cambioDeDineroBloqueado([], ["acreditado"], false, "paid")), /Finanzas/);
  assert.match(String(cambioDeDineroBloqueado([], ["no acreditado"], false, "paid")), /Finanzas/);
  // Sin pago en Shopify, la asesora sí puede poner y quitar «no acreditado» (es su reporte de pago), y todo lo demás.
  assert.equal(cambioDeDineroBloqueado(["CIUDAD"], ["no acreditado"], false, "pending"), null);
  assert.equal(cambioDeDineroBloqueado(["no acreditado"], [], false, "paid"), null);
  assert.equal(cambioDeDineroBloqueado(["acreditado"], ["no acreditado"], true, "paid"), null);
  assert.deepEqual(etiquetasFijas(false, "PAID"), ["acreditado", "no acreditado"]);
  assert.deepEqual(etiquetasFijas(true, "paid"), []);
});

import { cumplimientoMetas, leerGuia, lineaPaso, mensajeGuiaWhatsapp, plantillaGuia, ENTREGA_MANUAL, entregaManual, entregaReciente, entregadoManualEscribeEnShopify } from "./gestion-atc";

test("la guía: número sin espacios y el enlace de rastreo de Servientrega armado con él", () => {
  assert.deepEqual(leerGuia({ numero: " 7224 1470 76 " }), { numero: "7224147076", url: "https://servientrega.com.pa/Tracking/?guia=7224147076", empresa: "Servientrega" });
  assert.ok("error" in leerGuia({ numero: "12" }));
  assert.ok("error" in leerGuia({ numero: "7224147076&x=1" }), "solo letras, números y guiones");
});

test("el WhatsApp de la guía: primer nombre, pedido, guía y enlace; sin nombre, «Hola»", () => {
  const datos = { pedido: "#1937", tienda: "Kenku", guia: "7224147076", url: "https://servientrega.com.pa/Tracking/?guia=7224147076" };
  assert.equal(
    mensajeGuiaWhatsapp({ ...datos, cliente: "STEFANNY laing" }),
    "Hola Stefanny 👋 Tu pedido #1937 de Kenku ya va en camino con Servientrega.\nNúmero de guía: 7224147076\nPuedes seguirlo aquí: https://servientrega.com.pa/Tracking/?guia=7224147076",
  );
  assert.ok(mensajeGuiaWhatsapp({ ...datos, cliente: null }).startsWith("Hola 👋 Tu pedido #1937"));
  assert.ok(mensajeGuiaWhatsapp({ ...datos, cliente: "123" }).startsWith("Hola 👋"));
  assert.equal(
    lineaPaso("guia", { guia: "7224147076", aviso: "el cliente no tiene correo: se le mandó la guía por WhatsApp (iComfly)" }),
    "Guía cargada en Shopify: 7224147076 (Servientrega), el cliente no tiene correo: se le mandó la guía por WhatsApp (iComfly)",
  );
});

test("la plantilla de la guía: contra entrega con valor a pagar, pagado sin él; el enlace va con la transportadora", () => {
  const base = { cliente: "stefanny laing", guia: "7224147076", url: "https://servientrega.com.pa/Tracking/?guia=7224147076", total: 32.9 };
  const productos = [{ producto: "Fat‑Burn Shorts", cantidad: 2 }, { producto: "Envío", cantidad: null }];
  assert.deepEqual(plantillaGuia({ ...base, pagado: false, productos }), {
    nombre: "guia_transporte_utilidad_",
    valores: ["7224147076", "Stefanny", "2x Fat‑Burn Shorts, 1x Envío", "$32.90", "Servientrega. Síguelo aquí: https://servientrega.com.pa/Tracking/?guia=7224147076"],
  });
  assert.deepEqual(plantillaGuia({ ...base, pagado: true, productos: [], cliente: null }).valores, [
    "cliente",
    "7224147076",
    "pedido",
    "Servientrega. Síguelo aquí: https://servientrega.com.pa/Tracking/?guia=7224147076",
  ]);
  const muchos = [1, 2, 3, 4, 5].map((i) => ({ producto: `P${i}`, cantidad: 1 }));
  assert.equal(plantillaGuia({ ...base, pagado: true, productos: muchos }).valores[2], "1x P1, 1x P2, 1x P3, y 2 más");
});

test("metas del puesto: cumple si llega a la meta", () => {
  const m = cumplimientoMetas({ confirmacion: 86, entrega: 65, ticket: null, unidades: 2 });
  assert.deepEqual(m.map((x) => x.cumple), [true, false, null, true]);
});

import { INICIO_GUIAS_SOLAS, MOTIVOS_GUIA_SIN_CARGAR, VISTAS_ATC as VISTAS, desdeGuiasSolas, guiaSolaSinShopify } from "./gestion-atc";

test("guías solas: desde el 24 nov 2026 y nunca más de 10 días atrás", () => {
  assert.equal(desdeGuiasSolas("2026-11-25"), INICIO_GUIAS_SOLAS);
  assert.equal(desdeGuiasSolas("2026-12-20"), "2026-12-10");
});

test("guías solas: anulado va a «Guía sin cargar»; la misma guía ya cargada no se toca; si no, a Shopify", () => {
  const base = { etiquetas: ["INTERIOR/SERVIENTREGA"], estadoEntrega: "en_transito", guia: null };
  assert.equal(guiaSolaSinShopify(base, "7224161722"), null);
  assert.deepEqual(guiaSolaSinShopify({ ...base, guia: "7224161722" }, "7224161722"), { estado: "ya_tenia", motivo: null });
  assert.deepEqual(guiaSolaSinShopify({ ...base, etiquetas: ["INTERIOR/SERVIENTREGA", "MOT-CLIENTE-NO-CONTESTA"] }, "7224161722"), { estado: "pendiente", motivo: MOTIVOS_GUIA_SIN_CARGAR.anuladoSistema });
  assert.equal(guiaSolaSinShopify({ ...base, estadoEntrega: "cancelada" }, "7224161722")?.estado, "pendiente");
});

test("la vista «Guía sin cargar» trae los pedidos con motivo", () => {
  const v = VISTAS.find((x) => x.id === "guia-sin-cargar")!;
  assert.equal(v.incluye({ estado: "en_camino", creado: "", guiaSinCargar: "Guía 7224161722: no está preparado en Shopify" }, 0), true);
  assert.equal(v.incluye({ estado: "en_camino", creado: "" }, 0), false);
});

import { esperaDeIcomfly } from "./gestion-atc";

test("iComfly pide esperar: se espera lo que dice más un segundo; otro error no se reintenta", () => {
  assert.equal(esperaDeIcomfly("Error: Vas muy rápido (límite de seguridad del conector, no es una falla ni una caída de iComfly). Espera ~7s antes del siguiente mensaje."), 8000);
  assert.equal(esperaDeIcomfly("Vas muy rápido"), 9000);
  assert.equal(esperaDeIcomfly("fuera de la ventana de 24 horas"), null);
  assert.equal(esperaDeIcomfly(null), null);
});

import { entraEnEspera, leerDireccion, planLevantarEspera } from "./gestion-atc";

test("pedido nuevo: entra en espera si nadie lo gestionó; la «confirmada» del bot no lo salva", () => {
  assert.equal(entraEnEspera([]), true);
  assert.equal(entraEnEspera(["confirmada"]), true);
  assert.equal(entraEnEspera(["CIUDAD"]), false);
  assert.equal(entraEnEspera(["novedad"]), false);
  assert.equal(entraEnEspera(["INTERIOR/SERVIENTREGA", "MOT-CLIENTE-NO-CONTESTA"]), false);
});

test("dirección escrita a mano: limpia espacios y pide la dirección exacta", () => {
  assert.deepEqual(leerDireccion("  Calle 50,   casa 12  ", " Bella Vista "), { direccion: "Calle 50, casa 12", corregimiento: "Bella Vista" });
  assert.ok("error" in leerDireccion("abc", "Bella Vista"));
  assert.deepEqual(leerDireccion("Calle 50 casa 12", null), { direccion: "Calle 50 casa 12", corregimiento: "" });
});

import { cerradoPorFinanzas, etiquetasAlAcreditar, etiquetasAlPagar, pagoParaEntregar } from "./gestion-atc";

test("entregado lleva «no acreditado»; acreditar la cambia por «acreditado»; pagado en Shopify no cierra si dice «no acreditado»", () => {
  assert.deepEqual(etiquetasAlPagar(["CIUDAD"]), { agregar: ["no acreditado"], quitar: [] });
  assert.deepEqual(etiquetasAlPagar(["CIUDAD", "No Acreditado"]), { agregar: [], quitar: [] });
  assert.deepEqual(etiquetasAlPagar(["CIUDAD", "acreditado"]), { agregar: [], quitar: [] });
  assert.deepEqual(etiquetasAlAcreditar(["CIUDAD", "no acreditado"]), { agregar: ["acreditado"], quitar: ["no acreditado"] });
  assert.deepEqual(etiquetasAlAcreditar(["CIUDAD", "acreditado"]), { agregar: [], quitar: [] });
  assert.equal(cerradoPorFinanzas(["CIUDAD", "no acreditado"], "paid"), false);
  assert.equal(cerradoPorFinanzas(["CIUDAD", "acreditado"], "pending"), true);
  assert.equal(cerradoPorFinanzas(["CIUDAD"], "paid"), true, "lo de antes del manual: pagado es cerrado");
});

test("«Entregado» en Shopify: con el pago de Finanzas o con un pago por adelantado ya «Pagado»; nunca con solo «no acreditado»", () => {
  assert.equal(pagoParaEntregar(["CIUDAD", "acreditado"], "paid", false), true, "Finanzas ya lo confirmó");
  assert.equal(pagoParaEntregar(["CIUDAD", "no acreditado"], "paid", false), false, "pago reportado sin pago por adelantado: espera a Finanzas");
  assert.equal(pagoParaEntregar(["CIUDAD", "no acreditado"], "paid", true), true, "pago por adelantado: Shopify ya está pagado y falta la entrega");
  assert.equal(pagoParaEntregar(["CIUDAD", "no acreditado"], "pending", true), false, "la marca sin el «Pagado» de Shopify no alcanza");
  assert.equal(pagoParaEntregar(["CIUDAD"], "pending", false), false);
  const linea = lineaPaso("pago_adelantado", { nota: "Yappy" });
  assert.match(linea, /^Pagado por adelantado, en espera.*«no acreditado».*Despacho no lo prepara.*Yappy$/);
  assert.doesNotMatch(linea, /marcado como pagado en Shopify/, "marcarlo ya no pasa el pedido a «Pagado» en Shopify");
  assert.match(lineaPaso("deshacer_pago_adelantado", {}), /se vuelve a cobrar/);
  assert.match(lineaPaso("acreditar", { sinPagado: true }), /^Finanzas confirmó el pago.*«Pagado» se marca en Cobros de tiendas/);
  assert.match(lineaPaso("acreditar", {}), /marcado como pagado/, "donde no hay Cobros de tiendas, acreditar sigue marcando «Pagado»");
});

import { ENTREGADO_AUTOMATICO_DESDE, desdeEntregadoAutomatico } from "./gestion-atc";

test("«Entregado» solo: nada antes del 1 dic 2026 y después solo las entregas de los últimos 2 días", () => {
  assert.equal(desdeEntregadoAutomatico(new Date("2026-11-28T20:00:00Z")), ENTREGADO_AUTOMATICO_DESDE);
  assert.equal(desdeEntregadoAutomatico(new Date("2026-12-10T12:00:00Z")), "2026-12-08T12:00:00.000Z");
});

test("cancelar solo pone etiquetas y se puede deshacer con lo que había", () => {
  assert.equal(anuladoPorEtiqueta(["CIUDAD", "ANULADO"]), true);
  assert.equal(anuladoPorEtiqueta(["ANULADO/VERIFICADO"]), true);
  assert.equal(anuladoPorEtiqueta(["MOT-TIENDA-SIN-STOCK"]), true);
  assert.equal(anuladoPorEtiqueta(["CIUDAD", "novedad"]), false);
  // Con el historial: vuelve lo que se había quitado y sale lo que se había puesto.
  assert.deepEqual(planDeshacerAnular(["CIUDAD", "ANULADO", "MOT-CLIENTE-NO-CONTESTA"], { agregadas: ["CIUDAD", "ANULADO", "MOT-CLIENTE-NO-CONTESTA"], quitadas: ["por confirmar datos"] }), {
    agregar: ["por confirmar datos"],
    quitar: ["CIUDAD", "ANULADO", "MOT-CLIENTE-NO-CONTESTA"],
  });
  // Sin historial: queda por confirmar.
  assert.deepEqual(planDeshacerAnular(["CIUDAD", "ANULADO"], null), { agregar: ["por confirmar datos"], quitar: ["ANULADO"] });
  assert.ok("error" in planDeshacerAnular(["CIUDAD"], null));
});

test("deshacer la confirmación quita la zona y vuelve a «por confirmar datos»", () => {
  assert.deepEqual(planDeshacerConfirmar(["CIUDAD", "Confirmada", "chatbot"]), { agregar: ["por confirmar datos"], quitar: ["CIUDAD", "Confirmada"] });
  assert.ok("error" in planDeshacerConfirmar(["chatbot"]));
  assert.ok("error" in planDeshacerConfirmar(["CIUDAD", "ANULADO"]));
});

test("el pago que reporta atención al cliente queda por acreditar", () => {
  assert.equal(pagoSinAcreditar(["CIUDAD", "No acreditado"]), true);
  assert.equal(pagoSinAcreditar(["CIUDAD", "acreditado"]), false);
  assert.equal(cerradoPorFinanzas(["no acreditado"], "PENDING"), false);
  assert.match(lineaPaso("reportar_pago", { nota: "Yappy" }), /no acreditado.*Yappy/);
});

test("la espera se reintenta solo en lo que sigue sin confirmar", () => {
  assert.equal(sigueSinConfirmar(["releasit_cod_form"]), true);
  assert.equal(sigueSinConfirmar(["por confirmar datos"]), true);
  for (const e of ["CIUDAD", "Confirmada", "novedad", "ANULADO/VERIFICADO", "Cancelado", "MOT-TIENDA-SIN-STOCK"]) assert.equal(sigueSinConfirmar([e]), false, e);
});

test("entregado a mano: solo se deshace la entrega que marcó una persona; al confirmar el pago, solo una entrega reciente va a Shopify", () => {
  const ev = (detalle: string, fase_despues = "entregada") => ({ tipo: "fase", fase_despues, detalle });
  assert.equal(entregaManual([ev(lineaPaso("entregado", { nota: "lo confirmó" }))]), true);
  assert.equal(entregaManual([ev("Monday: ENTREGADO"), ev(ENTREGA_MANUAL)]), false, "manda la entrega más reciente");
  assert.equal(entregaManual([ev(ENTREGA_MANUAL, "despachada")]), false);
  assert.equal(entregaManual([]), false);
  const ahora = new Date("2026-12-10T12:00:00Z");
  assert.equal(entregaReciente("2026-12-05T12:00:00Z", ahora), true);
  assert.equal(entregaReciente("2026-12-01T12:00:00Z", ahora), false);
  assert.equal(entregaReciente(null, ahora), false);
});


test("levantar la espera: confirma con la zona que ya tiene y deja solo CONFIRMADO y la zona", () => {
  assert.deepEqual(planLevantarEspera(["CIUDAD", "por confirmar datos", "Confirmada", "easysell_cod_form"], "PA"), {
    zona: "CIUDAD",
    agregar: ["CONFIRMADO"],
    quitar: ["por confirmar datos", "Confirmada", "easysell_cod_form"],
  });
  // Ya confirmado así: no hay etiquetas que cambiar (solo se levanta la espera).
  assert.deepEqual(planLevantarEspera(["CONFIRMADO", "INTERIOR/SERVIENTREGA"], "PA"), { zona: "INTERIOR/SERVIENTREGA", agregar: [], quitar: [] });
});

test("levantar la espera: sin zona, en novedad o cancelado no se puede", () => {
  assert.match(String((planLevantarEspera(["por confirmar datos"], "PA") as { error: string }).error), /zona/);
  assert.match(String((planLevantarEspera(["CIUDAD", "novedad"], "PA") as { error: string }).error), /novedad/i);
  assert.ok("error" in planLevantarEspera(["CIUDAD", "ANULADO", "MOT-CLIENTE-NO-CONTESTA"], "PA"));
});

test("la línea de la cronología dice la zona", () => {
  assert.match(lineaPaso("levantar_espera", { zona: "CIUDAD", nota: "ok" }), /^Levantó la espera en Shopify: revisó que la zona \(CIUDAD\) está bien.* — ok$/);
});

test("la espera levantada se lee de las notas y se pierde con una novedad, deshacer la confirmación o cancelar", () => {
  const n = (...t: string[]) => t.map((texto) => ({ texto }));
  assert.equal(esperaLevantadaEnNotas(n("Entró «En espera» y con «por confirmar datos»: despacho lo prepara cuando la asesora lo confirme.")), false);
  assert.equal(esperaLevantadaEnNotas(n("Entró «En espera»", "Levantó la espera en Shopify: revisó que la zona (CIUDAD) está bien y despacho ya puede prepararlo")), true);
  assert.equal(esperaLevantadaEnNotas(n("Entró «En espera»", "Confirmado con el cliente · zona CIUDAD")), true, "confirmar también levanta la espera");
  assert.equal(esperaLevantadaEnNotas(n("Levantó la espera en Shopify: x", "Se deshizo la confirmación: vuelve a «por confirmar datos»")), false);
  assert.equal(esperaLevantadaEnNotas(n("Levantó la espera en Shopify: x", "Novedad: el cliente pidió esperar")), false);
  assert.equal(esperaLevantadaEnNotas(n("Levantó la espera en Shopify: x", "Cancelado en Shopify · MOT-CLIENTE-NO-CONTESTA")), false);
});

test("si Shopify no levantó la espera, la línea no cuenta como espera levantada", async () => {
  const { lineaSinEsperaLevantada, lineaPaso, esperaLevantadaEnNotas } = await import("./gestion-atc");
  const base = lineaPaso("levantar_espera", { zona: "CIUDAD" });
  const mala = lineaSinEsperaLevantada(base, "Shopify sigue con el pedido «En espera».");
  assert.match(mala, /^Etiquetas puestas, pero Shopify NO levantó la espera: Shopify sigue con el pedido «En espera»\. \(Levantó la espera/);
  assert.equal(esperaLevantadaEnNotas([{ texto: base }]), true);
  assert.equal(esperaLevantadaEnNotas([{ texto: mala }]), false);
});

test("al editar etiquetas a mano, la espera se levanta solo cuando el pedido pasa a confirmado", async () => {
  const { debeLevantarEsperaAlEtiquetar } = await import("./gestion-atc");
  const sinConfirmar = ["CIUDAD", "por confirmar datos", "Confirmada"];
  assert.equal(debeLevantarEsperaAlEtiquetar(sinConfirmar, ["CIUDAD", "CONFIRMADO"], "pendiente"), true);
  // Ya estaba confirmado: no se vuelve a tocar (ahí manda «Levantar espera»).
  assert.equal(debeLevantarEsperaAlEtiquetar(["CIUDAD", "CONFIRMADO"], ["CIUDAD", "CONFIRMADO", "VIP"], "pendiente"), false);
  // Sigue sin confirmar (falta la zona o sigue «por confirmar datos»).
  assert.equal(debeLevantarEsperaAlEtiquetar(sinConfirmar, ["por confirmar datos", "CIUDAD", "x"], "pendiente"), false);
  // Anulado, entregado o cancelado: nunca.
  assert.equal(debeLevantarEsperaAlEtiquetar(sinConfirmar, ["CIUDAD", "MOT-CLIENTE-NO-CONTESTA"], "pendiente"), false);
  assert.equal(debeLevantarEsperaAlEtiquetar(sinConfirmar, ["CIUDAD", "CONFIRMADO"], "entregada"), false);
  assert.equal(debeLevantarEsperaAlEtiquetar(sinConfirmar, ["CIUDAD", "CONFIRMADO"], "cancelada"), false);
});

test("las etiquetas de anulado y de motivo no se ponen a mano (17 dic 2026)", async () => {
  const { bloqueoDeCancelarConEtiquetas, MENSAJE_CANCELAR_PREPARADO } = await import("./gestion-atc");
  assert.match(bloqueoDeCancelarConEtiquetas(["ANULADO/VERIFICADO"], "pendiente") ?? "", /Cancelar pedido/);
  assert.match(bloqueoDeCancelarConEtiquetas(["MOT-CLIENTE-NO-CONTESTA"], "despachada") ?? "", /Cancelar pedido/);
  assert.match(bloqueoDeCancelarConEtiquetas(["ANULADO VERIFICADO"], null) ?? "", /Cancelar pedido/);
  // Preparado: primero despacho o Servientrega.
  assert.equal(bloqueoDeCancelarConEtiquetas(["ANULADO/VERIFICADO", "MOT-X"], "en_transito"), MENSAJE_CANCELAR_PREPARADO);
  // Lo demás pasa: otras etiquetas, la de supervisión y un pedido que ya está cancelado.
  assert.equal(bloqueoDeCancelarConEtiquetas(["VIP", "CIUDAD"], "pendiente"), null);
  assert.equal(bloqueoDeCancelarConEtiquetas(["MOT-TIENDA-NO-GESTIONA"], "pendiente"), null);
  assert.equal(bloqueoDeCancelarConEtiquetas(["MOT-CLIENTE-NO-CONTESTA"], "cancelada"), null);
  assert.equal(bloqueoDeCancelarConEtiquetas([], "pendiente"), null);
});

test("confirmar conserva «confirmado en llamada» si el pedido ya la traía, y no la agrega", () => {
  for (const e of ["CONFIRMADO POR LLAMADA", "CONFIRMADO EN LLAMADA", "Confirmado en llamada", "confirmado llamada", "Confirmada en llamada"]) assert.equal(esConfirmadoEnLlamada(e), true, e);
  for (const e of ["CONFIRMADO", "Confirmada", "llamar al cliente", "por confirmar datos"]) assert.equal(esConfirmadoEnLlamada(e), false, e);
  const p = planAtc("confirmar", ["por confirmar datos", "Confirmado en llamada", "chatbot", "CIUDAD"], { ...PA, zona: "CIUDAD" });
  assert.ok(!("error" in p));
  if (!("error" in p)) {
    assert.deepEqual(p.agregar, ["CONFIRMADO"]);
    assert.deepEqual(p.quitar.sort(), ["chatbot", "por confirmar datos"]);
  }
  const sin = planAtc("confirmar", ["por confirmar datos", "CIUDAD"], { ...PA, zona: "CIUDAD" });
  assert.ok(!("error" in sin));
  if (!("error" in sin)) assert.deepEqual(sin.agregar, ["CONFIRMADO"]);
});

test("en Costa Rica el «Marcar entregado» de una asesora también se escribe en Shopify; en los demás países, no", () => {
  assert.equal(entregadoManualEscribeEnShopify("CR"), true);
  for (const pais of ["PA", "MX", "VE", "", null, undefined]) assert.equal(entregadoManualEscribeEnShopify(pais), false, String(pais));
});
