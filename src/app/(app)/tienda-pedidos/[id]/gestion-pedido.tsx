"use client";

import { PAIS_DE_DROP } from "@/lib/plataformas";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { Pastilla } from "@/components/panel/piezas-panel";
import { Tooltip } from "@/components/ui/tooltip";
import { CheckIcon, DeshacerIcon } from "@/lib/nav-icons";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { anuladoPorEtiqueta, cerradoPorFinanzas, pagoSinAcreditar, TRANSPORTADORAS, ZONAS_ATC, conNovedad, enlaceRastreo, motivoAtc, porConfirmar, zonaAtc, type AccionAtc, type PasoAtc } from "@/lib/tienda/gestion-atc";
import { crearMotivoAnulacion, gestionarPedidoAtc, pasoPedidoAtc, reprogramarPedidoAtc, resolverGuiaSinCargar, type ResultadoGestion } from "../gestion-actions";
import { leerDelServidor } from "@/lib/lecturas/leer";
import { motivosCon, normalizarMotivoNuevo, type MotivoExtra } from "@/lib/tienda/motivos-extra";
import { EN_ESPERA_DE_PAGO, PAIS_ADELANTADO } from "@/lib/tienda/pago-anticipado";
import { atajosFecha, hoyPanama, textoFecha } from "@/lib/tienda/programados";

// «Pagado por adelantado» se marca y se quita junto al comprobante (`pago-anticipado.tsx`), no aquí.
type Abierto = AccionAtc | Exclude<PasoAtc, "pago_adelantado" | "deshacer_pago_adelantado"> | "fecha";

/**
 * La barra de acciones del pedido (1 dic 2026, como la app de Jorge; reglas del manual ATC): Marcar confirmado, Marcar preparado, Marcar entregado, Marcar
 * pagado y Cancelar pedido (cancela también en Shopify, con una confirmación, y no se deshace); lo ya hecho se muestra con ✓ y se puede deshacer, menos «Pagado» (Shopify no lo permite) y lo anulado en Shopify.
 *  - Asesora: confirmar (elige la zona), preparado, entregado (solo en el sistema), pagado (solo pone «no acreditado»), cancelar (solo «ANULADO/VERIFICADO», el
 *    motivo, con la zona), novedad y guía.
 *  - Finanzas: marcar pagado, con el dinero recibido; si ya está entregado, también lo marca «Entregado» en Shopify.
 * En Panamá (27 dic 2026, pedido de María José) la entrega la registran Monday y Servientrega y el pago lo acredita Conciliación: «Marcar pagado» y «Marcar entregado» quedan como
 * excepciones, con su porqué, y el «Pagado» de Shopify se marca en Cobros de tiendas.
 * Entregado no es pagado (1 dic 2026): Shopify e iComfly cambian la entrega solo con el pago confirmado. Cada botón deja su línea en la cronología.
 */
export function GestionPedido({
  ordenId,
  etiquetas,
  codigoPais,
  estadoEntrega,
  estadoPago,
  entregadoShopify,
  entregaManual,
  entregaContradicha = false,
  esperaLevantada = false,
  pagoPrevio,
  pagoAdelantado = false,
  enEsperaDePago = false,
  guia,
  guiaSinCargar,
  programado,
  finanzas,
  soloFinanzas,
  alHecho,
}: {
  ordenId: string;
  etiquetas: string[];
  codigoPais: string;
  estadoEntrega: string | null;
  estadoPago: string | null;
  /** Está marcado «Entregado» en Shopify. */
  entregadoShopify: boolean;
  /** La entrega la marcó una persona en el sistema (se puede deshacer aquí). */
  entregaManual: boolean;
  /** El sistema lo tiene entregado pero Monday o Servientrega dicen otra cosa (10 dic 2026): la asesora lo revisa y, si de verdad no se entregó, quita el «Entregado» aquí. */
  entregaContradicha?: boolean;
  /** Ya se levantó la espera en Shopify para que despacho pueda prepararlo. */
  esperaLevantada?: boolean;
  /** La prueba del pago que traen Monday o Servientrega: pago previo, por confirmar. */
  pagoPrevio: string | null;
  /** «Pagado por adelantado»: el cliente pagó antes de recibir (se marca y se quita en «Comprobantes»). */
  pagoAdelantado?: boolean;
  /** Pagado por adelantado y sin acreditar: no sale a despacho hasta que Conciliación vea el dinero (27 dic 2026). */
  enEsperaDePago?: boolean;
  guia: string | null;
  /** La guía de SISCORE que no entró sola en Shopify (o cuyo aviso al cliente no salió), con el motivo (24 nov 2026). */
  guiaSinCargar?: { guia: string; motivo: string } | null;
  /** Para cuándo lo quiere el cliente, si está programado (30 nov 2026). */
  programado?: { fecha: string; dijo: string | null } | null;
  /** Puede acreditar y pasar a «Pagado». */
  finanzas: boolean;
  /** Solo lo de Finanzas (no edita Pedidos de tienda). */
  soloFinanzas: boolean;
  /** Termina cuando la ficha ya muestra el cambio: mientras tanto los botones siguen quietos. */
  alHecho: (r: Extract<ResultadoGestion, { ok: true }>) => void | Promise<void>;
}) {
  const [abierta, setAbierta] = useState<Abierto | null>(null);
  const [zona, setZona] = useState<string>("");
  const [motivo, setMotivo] = useState<string>("");
  const [nota, setNota] = useState("");
  const [fecha, setFecha] = useState("");
  const [hoy] = useState(() => hoyPanama());
  const [numeroGuia, setNumeroGuia] = useState("");
  const numeroLimpio = numeroGuia.replace(/\s+/g, "");
  const [error, setError] = useState<string | null>(null);
  // Cancelar pide una segunda confirmación (2 dic 2026): cancela también en Shopify y no se puede deshacer.
  const [confirmandoAnular, setConfirmandoAnular] = useState(false);
  const [pendiente, iniciar] = useTransition();
  // Motivos de cancelación que no son del manual (12 dic 2026): los creados por el equipo y los que ya están puestos en Shopify. Se leen al abrir «Cancelar».
  const [extras, setExtras] = useState<MotivoExtra[] | null>(null);
  const [creandoMotivo, setCreandoMotivo] = useState(false);
  const [nuevoNombre, setNuevoNombre] = useState("");
  const [nuevoCuando, setNuevoCuando] = useState("");
  const [errorMotivo, setErrorMotivo] = useState<string | null>(null);
  const [guardandoMotivo, iniciarMotivo] = useTransition();
  useEffect(() => {
    if (abierta !== "anular") return;
    let vigente = true;
    leerDelServidor("motivosDeAnulacion")
      .then((m) => vigente && setExtras(m))
      .catch(() => vigente && setExtras((x) => x ?? []));
    return () => {
      vigente = false;
    };
  }, [abierta]);

  const enPanama = codigoPais === PAIS_ADELANTADO;
  const zonas = ZONAS_ATC[codigoPais] ?? ZONAS_ATC.PA;
  const zonaActual = zonaAtc(etiquetas);
  const motivoActual = motivoAtc(etiquetas);
  const entregado = estadoEntrega === "entregada";
  const anulado = anuladoPorEtiqueta(etiquetas) || estadoEntrega === "cancelada";
  // «Pagado» con «acreditado» de Finanzas: el de la prueba de la entrega lleva «no acreditado» y todavía espera a Finanzas.
  // Uno por adelantado sin acreditar no está pagado aunque Shopify lo diga (28 dic 2026, Kenku #3982: el «Pagado» escondía «Acreditar» y nadie podía sacarlo de la espera).
  const pagado = !enEsperaDePago && cerradoPorFinanzas(etiquetas, estadoPago);
  const confirmado = !!zonaActual && !porConfirmar(etiquetas) && !conNovedad(etiquetas);
  const entregadoYa = entregado || entregadoShopify;
  const preparado = estadoEntrega === "en_transito" || estadoEntrega === "devuelta" || entregadoYa;
  const acreditado = etiquetas.some((e) => e.trim().toLowerCase() === "acreditado");
  const hayPrevio = !pagado && (!!pagoPrevio || pagoSinAcreditar(etiquetas));
  const interior = !!zonaActual && /^interior/i.test(zonaActual);
  const estado = anulado
    ? { texto: `Cancelado${motivoActual ? ` · ${motivoActual}` : " · falta el motivo"}`, tono: "peligro" as const }
    : entregadoYa
      ? pagado
        ? { texto: "Cerrado: entregado y pagado", tono: "exito" as const }
        : { texto: enPanama || pagoAdelantado ? "Entregado · por acreditar" : hayPrevio ? "Entregado · pago previo, por confirmar" : "Entregado · falta el pago", tono: "aviso" as const }
      : conNovedad(etiquetas)
        ? { texto: programado ? `Novedad: lo quiere para el ${textoFecha(programado.fecha, hoy)}` : "Novedad: el cliente pidió esperar", tono: "aviso" as const }
        : enEsperaDePago
          ? { texto: "Pagado por adelantado · en espera", tono: "aviso" as const }
        : pagado || pagoSinAcreditar(etiquetas)
          ? { texto: pagado ? "Pagado por adelantado · no se cobra, falta entregar" : "Pago por acreditar · falta entregar", tono: "aviso" as const }
          : !confirmado
            ? { texto: "Por confirmar datos", tono: "aviso" as const }
            : { texto: `${preparado ? "Preparado" : "Confirmado"} · ${zonaActual}${guia ? ` · guía ${guia}` : ""}`, tono: "neutro" as const };

  function abrir(a: Abierto) {
    setError(null);
    setConfirmandoAnular(false);
    setNota("");
    setFecha(a === "fecha" ? (programado?.fecha ?? "") : "");
    setMotivo("");
    setCreandoMotivo(false);
    setErrorMotivo(null);
    setNumeroGuia(guia ?? guiaSinCargar?.guia ?? "");
    setZona(zonaActual ?? "");
    setAbierta((x) => (x === a ? null : a));
  }

  function crearMotivo() {
    setErrorMotivo(null);
    iniciarMotivo(async () => {
      const r = await crearMotivoAnulacion(nuevoNombre, nuevoCuando);
      if ("error" in r) {
        setErrorMotivo(r.error);
        return;
      }
      setExtras((x) => [...(x ?? []).filter((m) => m.etiqueta.toLowerCase() !== r.motivo.etiqueta.toLowerCase()), r.motivo]);
      setMotivo(r.motivo.etiqueta);
      setCreandoMotivo(false);
      setNuevoNombre("");
      setNuevoCuando("");
    });
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!abierta) return;
    setError(null);
    // Primero «Cancelar el pedido» pregunta; solo con el sí se cancela en Shopify.
    if (abierta === "anular" && !confirmandoAnular) {
      setConfirmandoAnular(true);
      return;
    }
    iniciar(async () => {
      const r =
        abierta === "fecha"
          ? await reprogramarPedidoAtc(ordenId, fecha, nota)
          : abierta === "confirmar" || abierta === "novedad" || abierta === "anular"
            ? await gestionarPedidoAtc(ordenId, abierta, { zona, motivo, nota, fecha: abierta === "novedad" ? fecha : undefined })
            : await pasoPedidoAtc(ordenId, abierta, { guia: numeroGuia, nota });
      if ("error" in r) {
        setError(r.error);
        setConfirmandoAnular(false);
        return;
      }
      await alHecho(r);
      setAbierta(null);
      setConfirmandoAnular(false);
    });
  }

  const base = `inline-flex min-h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-semibold disabled:opacity-40 ${anilloFoco}`;
  /** Un paso por hacer. Con `falta`, apagado y dice por qué. */
  const boton = (a: Abierto, texto: string, falta?: string, secundario = false) => {
    const b = (
      <button
        type="button"
        onClick={() => !falta && abrir(a)}
        disabled={pendiente}
        aria-disabled={falta ? true : undefined}
        aria-expanded={abierta === a}
        className={`${base} ${
          falta ? "cursor-not-allowed border-border bg-muted/50 text-muted-foreground" : abierta === a ? "border-primario bg-primario text-white" : secundario ? "border-border bg-card text-foreground hover:bg-muted" : "border-primario/40 bg-card text-primario hover:bg-primario-suave"
        }`}
      >
        {texto}
      </button>
    );
    return falta ? (
      <Tooltip key={a} texto={falta}>
        {b}
      </Tooltip>
    ) : (
      <span key={a}>{b}</span>
    );
  };
  /** Un paso ya hecho: con `deshacer`, al pulsarlo pregunta y lo revierte; sin él, dice por qué no se puede. */
  const hecho = (clave: string, texto: string, porque: string, deshacer?: Abierto) =>
    deshacer ? (
      <Tooltip key={clave} texto="Deshacer">
        <button
          type="button"
          onClick={() => abrir(deshacer)}
          disabled={pendiente}
          aria-expanded={abierta === deshacer}
          aria-label={`${texto}. Deshacer`}
          className={`${base} ${abierta === deshacer ? "border-primario bg-primario text-white" : "border-success/40 bg-success-soft text-success"}`}
        >
          <CheckIcon className="h-3.5 w-3.5" aria-hidden="true" />
          {texto}
          <DeshacerIcon className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </Tooltip>
    ) : (
      <Tooltip key={clave} texto={porque}>
        <span tabIndex={0} className={`${base} border-success/40 bg-success-soft text-success`}>
          <CheckIcon className="h-3.5 w-3.5" aria-hidden="true" />
          {texto}
        </span>
      </Tooltip>
    );

  /** Lo cancelado, en rojo: con `deshacer`, al pulsarlo pregunta y lo revierte. */
  const cancelado = (texto: string, deshacer: Abierto) => (
    <Tooltip key="cancelado" texto="Deshacer">
      <button
        type="button"
        onClick={() => abrir(deshacer)}
        disabled={pendiente}
        aria-expanded={abierta === deshacer}
        aria-label={`${texto}. Deshacer`}
        className={`${base} ${abierta === deshacer ? "border-primario bg-primario text-white" : "border-destructive/40 bg-destructive-soft text-destructive"}`}
      >
        {texto}
        <DeshacerIcon className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </Tooltip>
  );

  // Los cinco pasos, en el orden del recorrido; lo demás va aparte, debajo.
  const botones: React.ReactNode[] = [];
  const otros: React.ReactNode[] = [];
  // Finanzas pasa el pago a «Pagado» (y acredita). Atención al cliente solo lo reporta: pone «no acreditado», sin cambiar el estado en Shopify.
  const reportado = pagoSinAcreditar(etiquetas);
  const pagadoShopify = /^paid$/i.test(estadoPago ?? "");
  const pagarBoton = pagado
    ? pagadoShopify
      ? hecho("pagado", "Pagado", "«Pagado» no se puede quitar en Shopify")
      : hecho("pagado", "Acreditado", "El «Pagado» de Shopify se marca en Cobros de tiendas")
    : finanzas
      ? anulado
        ? null
        : boton("acreditar", enEsperaDePago && !preparado ? "Acreditar y levantar la espera" : enPanama ? "Acreditar" : "Marcar pagado")
      : enPanama
        ? enEsperaDePago && !soloFinanzas && !anulado
          ? hecho("pagado", "Pagado por adelantado · en espera", "Se quita en «Comprobantes»")
          : null
      : pagadoShopify
        ? hecho("pagado", "Pagado · por acreditar", "«Pagado» no se puede quitar en Shopify")
        : soloFinanzas || anulado
          ? null
          : reportado
            ? hecho("pagado", "Pagado · por acreditar", "", "deshacer_reportar_pago")
            : boton("reportar_pago", "Marcar pagado");
  if (soloFinanzas) {
    if (pagarBoton) botones.push(pagarBoton);
  } else if (!anulado) {
    botones.push(confirmado || preparado ? hecho("confirmado", "Confirmado", "Para deshacerlo, quita primero el «Preparado»", confirmado && !preparado ? "deshacer_confirmar" : undefined) : boton("confirmar", "Marcar confirmado"));
    // «Levantar espera» (2 dic 2026): la asesora revisó la etiqueta de zona que puso la IA y le da el visto bueno a despacho. Sin zona, apagado.
    // En un pago por adelantado sin acreditar no sale (27 dic 2026): la espera se levanta sola cuando Conciliación acredita.
    if (!preparado && !entregadoYa && !enEsperaDePago) {
      const yaLevantada = esperaLevantada && !conNovedad(etiquetas);
      botones.push(
        yaLevantada
          ? hecho("levantar_espera", "Espera levantada", "Ya se levantó la espera en Shopify")
          : boton(
              "levantar_espera",
              "Levantar espera",
              conNovedad(etiquetas)
                ? "El pedido está en novedad: confírmalo con «Marcar confirmado»"
                : zonaActual
                  ? undefined
                  : "Todavía no tiene etiqueta de zona: usa «Marcar confirmado» y elige la zona",
            ),
      );
    }
    // Costa Rica (16 dic 2026): lo prepara Drop (carga la guía en Shopify); aquí no se marca ni se deshace.
    const deDrop = codigoPais === PAIS_DE_DROP;
    botones.push(
      preparado
        ? hecho("preparado", "Preparado", deDrop ? "Lo preparó Drop" : entregadoYa ? "Para deshacerlo, quita primero el «Entregado»" : "Ya tiene un final registrado", !deDrop && estadoEntrega === "en_transito" && !entregadoYa ? "deshacer_preparado" : undefined)
        : boton("preparado", "Marcar preparado", deDrop ? "En Costa Rica lo prepara Drop: se marca solo cuando Drop carga la guía" : enEsperaDePago ? EN_ESPERA_DE_PAGO : confirmado ? undefined : "Primero marca el pedido como confirmado"),
    );
    if (entregadoYa || !enPanama) botones.push(
      entregadoYa
        ? hecho(
            "entregado",
            "Entregado",
            entregaManual ? "Finanzas ya confirmó el pago: lo revisa Finanzas" : "Lo registran Monday o Servientrega: se corrige allá (si dicen otra cosa, aparece «Quitar el Entregado»)",
            (entregado ? (entregaManual && !acreditado) || entregaContradicha : !pagado) ? "deshacer_entregado" : undefined,
          )
        : boton("entregado", "Marcar entregado", preparado ? undefined : "Primero marca el pedido como preparado"),
    );
    if (pagarBoton) botones.push(pagarBoton);
    if (!entregadoYa) botones.push(boton("anular", "Cancelar pedido", undefined, true));
  } else {
    if (pagarBoton && pagado) botones.push(pagarBoton);
    botones.push(
      estadoEntrega === "cancelada" ? (
        <Tooltip key="anulado-shopify" texto="Ya está cancelado en Shopify: no se puede deshacer"><span tabIndex={0} className={`${base} border-destructive/40 bg-destructive-soft text-destructive`}>Cancelado en Shopify</span></Tooltip>
      ) : (
        cancelado("Cancelado", "deshacer_anular")
      ),
    );
    otros.push(boton("anular", motivoActual ? "Cambiar motivo" : "Poner motivo", undefined, true));
  }
  // Lo demás del recorrido.
  // Las excepciones de Panamá: lo que normalmente registran Monday, Servientrega o Conciliación.
  if (!soloFinanzas && enPanama && !anulado) {
    if (preparado && !entregadoYa) otros.push(boton("entregado", "Marcar entregado (excepción)", undefined, true));
    if (!finanzas && !pagado && !pagoAdelantado && !pagadoShopify) otros.push(reportado ? boton("deshacer_reportar_pago", "Quitar «no acreditado»", undefined, true) : boton("reportar_pago", "Marcar pagado (excepción)", undefined, true));
  }
  if (!soloFinanzas && finanzas && !anulado && reportado && !pagoAdelantado && !pagadoShopify) otros.push(boton("deshacer_reportar_pago", "Quitar «no acreditado»", undefined, true));
  if (!soloFinanzas && !anulado && !entregadoYa) {
    if (!conNovedad(etiquetas)) otros.push(boton("novedad", "Novedad", undefined, true));
    else otros.push(boton("fecha", programado ? "Cambiar fecha" : "Poner fecha", undefined, true));
    if (confirmado) otros.push(<span key="zona">{boton("confirmar", "Cambiar zona", undefined, true)}</span>);
    if (confirmado && interior) otros.push(boton("guia", guia ? "Cambiar guía" : "Cargar guía", enEsperaDePago ? EN_ESPERA_DE_PAGO : undefined, true));
  }

  // El árbol del manual: se baja por las preguntas y se detiene en el primer sí.
  const todosLosMotivos = motivosCon(extras ?? []);
  const grupos = todosLosMotivos.reduce<{ pregunta: string; motivos: typeof todosLosMotivos }[]>((acc, m) => {
    const g = acc.find((x) => x.pregunta === m.pregunta);
    if (g) g.motivos.push(m);
    else acc.push({ pregunta: m.pregunta, motivos: [m] });
    return acc;
  }, []);

  const textoNota: Record<Abierto, string> = {
    levantar_espera: "Nota para la cronología (opcional)",
    reportar_pago: enPanama ? "Por qué lo marcas a mano (queda en la cronología)" : "Cómo pagó o la referencia (opcional, queda en la cronología)",
    deshacer_reportar_pago: "Por qué se quita (opcional, queda en la cronología)",
    preparado: "Nota para la cronología (opcional)",
    deshacer_preparado: "Por qué se quita (opcional, queda en la cronología)",
    deshacer_confirmar: "Por qué se deshace (opcional, queda en la cronología)",
    deshacer_anular: "Por qué vuelve el pedido (opcional, queda en la cronología)",
    confirmar: "Nota para la cronología (opcional)",
    novedad: "Qué pidió el cliente (queda en la cronología)",
    fecha: "Qué dijo el cliente (opcional, queda en la cronología)",
    anular: "Por qué se anula (queda en la cronología)",
    guia: "Nota para la cronología (opcional)",
    entregado: enPanama ? "Por qué lo marcas a mano: qué reportó el repartidor o Servientrega" : "Evidencia de la entrega (opcional): qué reportó Servientrega o el repartidor",
    deshacer_entregado: "Por qué se quita (opcional, queda en la cronología)",
    acreditar: "Referencia del depósito (opcional)",
  };
  const textoBoton: Record<Abierto, string> = {
    levantar_espera: "Levantar la espera en Shopify",
    confirmar: "Confirmar en Shopify",
    novedad: fecha ? `Poner en novedad para el ${textoFecha(fecha, hoy)}` : "Poner en novedad",
    fecha: fecha ? `Guardar para el ${textoFecha(fecha, hoy)}` : "Guardar la fecha",
    anular: "Cancelar el pedido",
    reportar_pago: "Marcar pagado (por acreditar)",
    deshacer_reportar_pago: "Quitar «no acreditado»",
    preparado: "Marcar preparado en Shopify",
    deshacer_preparado: "Quitar el «Preparado» en Shopify",
    deshacer_confirmar: "Deshacer la confirmación",
    deshacer_anular: "Deshacer la cancelación",
    guia: "Cargar guía en Shopify",
    entregado: "Marcar entregado",
    deshacer_entregado: "Quitar el «Entregado»",
    acreditar: enEsperaDePago && !preparado ? "Acreditar y levantar la espera" : enPanama ? "Acreditar" : "Marcar pagado en Shopify",
  };

  return (
    <section aria-label="Gestión del pedido" className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto" aria-busy={pendiente}>
      <div className="flex flex-wrap items-center gap-2">
        <Pastilla tono={estado.tono}>{estado.texto}</Pastilla>
      </div>
      {/* Por qué no sale «Levantar espera» y quién la levanta (28 dic 2026). */}
      {enEsperaDePago && !preparado && !anulado && (
        <p className="m-0 text-xs text-muted-foreground">
          {finanzas
            ? "La espera se levanta al acreditar: cuando veas el dinero en el banco, pulsa «Acreditar y levantar la espera»."
            : "La espera la levanta Conciliación (quien edita Cobros de tiendas) cuando ve el dinero en el banco; ya tiene el aviso."}
          {pagadoShopify && " En Shopify ya dice «Pagado», pero eso no alcanza para despacharlo."}
          {finanzas && (
            <Link href={`/conciliacion-bancaria/cobros-tiendas?ver=adelantados&pedido=${ordenId}`} className="mt-2 flex min-h-9 w-fit items-center rounded-md border border-primario/40 px-3 text-[13px] font-semibold text-primario no-underline hover:bg-primario-suave">
              Ver en Cobros de tiendas
            </Link>
          )}
        </p>
      )}

      {guiaSinCargar && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-md border border-primario/30 bg-card px-3 py-2 text-xs">
          <span>
            <b>Guía sin cargar:</b> {guiaSinCargar.guia} de Servientrega — {guiaSinCargar.motivo}
          </span>
          {!soloFinanzas && (
            <button
              type="button"
              disabled={pendiente}
              onClick={() =>
                iniciar(async () => {
                  setError(null);
                  const r = await resolverGuiaSinCargar(ordenId);
                  if ("error" in r) setError(r.error);
                  else await alHecho(r);
                })
              }
              className={`ml-auto inline-flex min-h-7 items-center rounded-md border border-primario/40 px-2.5 font-semibold text-primario hover:bg-primario-suave disabled:opacity-40 ${anilloFoco}`}
            >
              Ya está resuelto
            </button>
          )}
        </div>
      )}
      {!abierta && error && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      )}

      {abierta && (
        <form onSubmit={enviar} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3 text-sm">
          {abierta === "confirmar" && (
            <fieldset className="flex flex-wrap items-center gap-2">
              <legend className="mb-1 text-xs font-medium text-muted-foreground">Zona del pedido (el cliente confirmó nombre, dirección, referencias y teléfono)</legend>
              {zonas.map((z) => (
                <label key={z.etiqueta} className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs ${zona === z.etiqueta ? "border-primario bg-primario-suave font-semibold" : "border-border"}`}>
                  <input type="radio" name={`zona-${ordenId}`} value={z.etiqueta} checked={zona === z.etiqueta} onChange={() => setZona(z.etiqueta)} className="accent-[var(--primario)]" />
                  {z.etiqueta}
                  <span className="font-normal text-muted-foreground">· {z.envio}</span>
                </label>
              ))}
            </fieldset>
          )}

          {(abierta === "novedad" || abierta === "fecha") && (
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1 text-xs font-medium text-muted-foreground">
                ¿Para cuándo lo quiere?{abierta === "novedad" ? " (si dijo una fecha: el pedido sale en «Programados» en ese orden)" : ""}
              </legend>
              <div className="flex flex-wrap items-center gap-1.5">
                {atajosFecha(hoy).map((a) => (
                  <button
                    key={a.etiqueta}
                    type="button"
                    aria-pressed={fecha === a.fecha}
                    onClick={() => setFecha((x) => (x === a.fecha && abierta === "novedad" ? "" : a.fecha))}
                    className={`inline-flex min-h-7 items-center rounded-md border px-2.5 text-xs font-medium ${fecha === a.fecha ? "border-primario bg-primario text-white" : "border-border bg-card hover:bg-primario-suave"} ${anilloFoco}`}
                  >
                    {a.etiqueta}
                  </button>
                ))}
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  Otra fecha
                  <input type="date" value={fecha} min={hoy} onChange={(e) => setFecha(e.target.value)} required={abierta === "fecha"} className={`${fieldClassSm} w-40`} />
                </label>
              </div>
              <p className="m-0 text-xs text-muted-foreground">
                {fecha
                  ? `Queda para el ${textoFecha(fecha, hoy)}. Si no dijo día exacto («para enero»), elige el primero que lo quiere.`
                  : "Sin fecha queda solo en «Novedades». Si dijo para cuándo, elígelo: así se le contacta cerca de esa fecha para recuperar la venta."}
              </p>
            </fieldset>
          )}

          {abierta === "anular" && (
            <>
              {!zonaActual && (
                <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                  Zona (al anular se deja la zona: sin ella no se sabe si el flete de vuelta se paga)
                  <select value={zona} onChange={(e) => setZona(e.target.value)} className={`${fieldClassSm} w-60`} required>
                    <option value="">Elige la zona…</option>
                    {zonas.map((z) => (
                      <option key={z.etiqueta} value={z.etiqueta}>
                        {z.etiqueta}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                Motivo (uno solo: baja por las preguntas y detente en el primer sí)
                <select value={motivo} onChange={(e) => setMotivo(e.target.value)} className={`${fieldClassSm} max-w-full`} required>
                  <option value="">Elige el motivo…</option>
                  {grupos.map((g) => (
                    <optgroup key={g.pregunta} label={g.pregunta}>
                      {g.motivos.map((m) => (
                        <option key={m.etiqueta} value={m.etiqueta}>
                          {m.etiqueta} — {m.cuando}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              {creandoMotivo ? (
                <fieldset className="m-0 flex flex-col gap-2 rounded-md border border-border bg-card p-3">
                  <legend className="px-1 text-xs font-medium text-muted-foreground">Motivo nuevo</legend>
                  <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                    Nombre
                    <input
                      value={nuevoNombre}
                      onChange={(e) => setNuevoNombre(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter") return;
                        e.preventDefault();
                        if (!guardandoMotivo) crearMotivo();
                      }}
                      maxLength={40}
                      placeholder="Ej: cliente ya compró en otra tienda"
                      className={`${fieldClassSm} w-full max-w-md`}
                      autoFocus
                    />
                  </label>
                  {nuevoNombre.trim() !== "" && (() => {
                    const n = normalizarMotivoNuevo(nuevoNombre);
                    return "etiqueta" in n ? (
                      <p className="m-0 text-xs text-muted-foreground">
                        Etiqueta en Shopify: <b className="text-foreground">{n.etiqueta}</b>
                      </p>
                    ) : null;
                  })()}
                  <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                    Cuándo se usa
                    <input
                      value={nuevoCuando}
                      onChange={(e) => setNuevoCuando(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter") return;
                        e.preventDefault();
                        if (!guardandoMotivo) crearMotivo();
                      }}
                      maxLength={160}
                      placeholder="Ej: El cliente dijo que ya lo compró en otra tienda"
                      className={`${fieldClassSm} w-full`}
                    />
                  </label>
                  {errorMotivo && (
                    <p role="alert" className="m-0 text-xs font-medium text-destructive">
                      {errorMotivo}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={crearMotivo}
                      disabled={guardandoMotivo}
                      className={`inline-flex min-h-8 items-center rounded-md border border-foreground bg-foreground px-3 text-xs font-medium text-background disabled:opacity-60 ${anilloFoco}`}
                    >
                      {guardandoMotivo ? "Guardando…" : "Guardar motivo"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCreandoMotivo(false);
                        setErrorMotivo(null);
                      }}
                      className={`inline-flex min-h-8 items-center rounded-md border border-border bg-card px-3 text-xs font-medium hover:bg-primario-suave ${anilloFoco}`}
                    >
                      Cancelar
                    </button>
                  </div>
                </fieldset>
              ) : (
                <button
                  type="button"
                  onClick={() => setCreandoMotivo(true)}
                  className={`inline-flex min-h-8 w-fit items-center rounded-md border border-border bg-card px-3 text-xs font-medium hover:bg-primario-suave ${anilloFoco}`}
                >
                  + Crear un motivo nuevo
                </button>
              )}
              {confirmandoAnular ? (
                <p role="alert" className="m-0 rounded-md border border-destructive/40 bg-card px-3 py-2 text-sm font-medium text-destructive">
                  ¿Seguro que quieres cancelar este pedido? Se cancela también en Shopify (el inventario vuelve, sin avisarle al cliente) y no se puede deshacer.
                </p>
              ) : (
                <p className="m-0 text-xs text-muted-foreground">Cancela el pedido en Shopify (el inventario vuelve, sin avisarle al cliente) y lo deja solo con la zona, «ANULADO/VERIFICADO» y el motivo. Antes de cancelar te pregunta una vez más. Queda a tu nombre en la cronología.</p>
              )}
            </>
          )}

          {abierta === "guia" && (
            <>
              <div className="flex flex-wrap gap-2">
                <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                  Número de guía ({TRANSPORTADORAS[0].nombre})
                  <input value={numeroGuia} onChange={(e) => setNumeroGuia(e.target.value)} required maxLength={40} inputMode="text" className={`${fieldClassSm} w-48`} placeholder="Ej.: 7224147076" />
                </label>
              </div>
              <p className="m-0 text-xs text-muted-foreground">
                El enlace de rastreo se arma solo con el número
                {numeroLimpio.length >= 5 && (
                  <>
                    {": "}
                    <a href={enlaceRastreo(numeroLimpio)} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline">
                      {enlaceRastreo(numeroLimpio)}
                    </a>{" "}
                    (ábrelo para revisar que la guía sea la correcta)
                  </>
                )}
                . Shopify le manda al cliente el correo con el seguimiento; si el cliente no dejó correo, el sistema le manda la guía por WhatsApp (iComfly).
              </p>
            </>
          )}

          {abierta === "entregado" && (
            <p className="m-0 text-xs text-muted-foreground">
              {codigoPais === PAIS_DE_DROP
                ? "Queda entregado en el sistema y también se marca «Entregado» en Shopify (el estado del pago no cambia). Si te equivocas, lo deshaces aquí."
                : `Queda entregado solo en el sistema: en Shopify e iComfly no cambia nada ${pagado ? "hasta que Monday o Servientrega registren la entrega." : "hasta que Finanzas confirme el pago."}`}
            </p>
          )}
          {abierta === "deshacer_entregado" && <p className="m-0 text-xs text-muted-foreground">Para un «Entregado» puesto por error. No cambia el pago.</p>}
          {abierta === "reportar_pago" && <p className="m-0 text-xs text-muted-foreground">Pone la etiqueta «no acreditado» en Shopify, sin pasar el pedido a «Pagado»: eso lo hace Finanzas con el dinero en el banco.</p>}
          {abierta === "deshacer_reportar_pago" && <p className="m-0 text-xs text-muted-foreground">Quita «no acreditado». El estado del pago en Shopify no cambia.</p>}
          {abierta === "preparado" && <p className="m-0 text-xs text-muted-foreground">Marca el pedido como preparado en Shopify, sin avisar al cliente.</p>}
          {abierta === "deshacer_preparado" && <p className="m-0 text-xs text-muted-foreground">El pedido vuelve a «No preparado» en Shopify. Si tenía una guía cargada, se quita con él. Si es para cancelarlo, avisa antes a despacho o a Servientrega para que lo detengan.</p>}
          {abierta === "levantar_espera" && (
            <p className="m-0 text-xs text-muted-foreground">
              Revisa que la etiqueta de zona ({zonaActual ?? "sin zona"}) sea la correcta: al levantar la espera, despacho ya puede imprimir el ticket y prepararlo. El pedido queda solo con «CONFIRMADO» y su zona, y se levanta la espera en Shopify.
            </p>
          )}
          {abierta === "deshacer_confirmar" && <p className="m-0 text-xs text-muted-foreground">Se quita la zona y vuelve a «por confirmar datos»: despacho no lo prepara.</p>}
          {abierta === "deshacer_anular" && <p className="m-0 text-xs text-muted-foreground">Se quitan la etiqueta de cancelado y el motivo, y vuelven las etiquetas que tenía.</p>}
          {abierta === "acreditar" && (
            <p className="m-0 text-xs text-muted-foreground">
              {enEsperaDePago
                ? `Solo con el dinero ya en el banco: pone «acreditado» y «Pagado» en Shopify${preparado ? "" : " y levanta la espera para que Despacho lo prepare"}. El «Pagado» no se puede deshacer.`
                : enPanama ? "Solo con el dinero ya en el banco: pone «acreditado» en Shopify. El «Pagado» se marca después, en Cobros de tiendas." : "Solo con el dinero ya recibido: pone «acreditado» y pasa el pago a «Pagado» en Shopify. No se puede deshacer."}
              {!enPanama && entregado && !entregadoShopify && " Como ya está entregado, también lo marca «Entregado» en Shopify y al cliente le llega el mensaje de iComfly (si se entregó hace 7 días o menos)."}
              {pagoPrevio && <> Pago previo registrado — {pagoPrevio}.</>}
            </p>
          )}

          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            {textoNota[abierta]}
            <textarea
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              rows={2}
              maxLength={500}
              required={abierta === "novedad" || abierta === "anular" || (enPanama && (abierta === "reportar_pago" || abierta === "entregado"))}
              placeholder={abierta === "novedad" ? "Ej.: consulta con su esposo, responde mañana" : abierta === "anular" ? "Ej.: no contestó 3 mensajes ni 2 llamadas" : ""}
              className={`${fieldClassSm} h-auto py-1.5`}
            />
          </label>

          {error && (
            <p role="alert" className="m-0 text-xs text-destructive">
              {error}
            </p>
          )}
          <div className="flex items-center gap-2">
            <button type="submit" disabled={pendiente} className="inline-flex min-h-8 items-center rounded-md bg-primario px-3 text-xs font-semibold text-white disabled:opacity-50">
              {pendiente ? "Guardando en Shopify…" : abierta === "anular" && confirmandoAnular ? "Sí, cancelar en Shopify" : textoBoton[abierta]}
            </button>
            <button type="button" onClick={() => (confirmandoAnular ? setConfirmandoAnular(false) : setAbierta(null))} disabled={pendiente} className={`min-h-8 text-xs text-muted-foreground hover:text-foreground ${anilloFoco}`}>
              {confirmandoAnular ? "No, volver" : "Cerrar"}
            </button>
          </div>
        </form>
      )}

      {botones.length > 0 && <div className="flex flex-wrap items-center gap-2">{botones}</div>}
      {otros.length > 0 && <div className="flex flex-wrap items-center gap-2">{otros}</div>}
    </section>
  );
}
