"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { noEntregarPedido, registrarLlamada } from "@/app/repartidor/actions";
import { useToast } from "@/components/ui/toast";
import type { PedidoRuta } from "@/lib/despacho/datos-repartidor";
import { FRANJAS, conTexto, guionLlamada, mensajeNoContesto, textoLlamada, type Franja, type ResultadoLlamada } from "@/lib/despacho/llamadas";
import { MOTIVO_REPROGRAMO, fechasRapidas, plata } from "@/lib/despacho/panel-repartidor";
import { diaEnPanama } from "@/lib/dia-panama";
import { AVISO_PRACTICA } from "@/lib/despacho/practica";
import { PastillaTienda, telefonoLimpio } from "./piezas";
import { AVISO_VISTA, EnlaceCliente, useVistaPanel } from "./vista";

// «Llamando» (pantalla 8 del prototipo aprobado, 4 dic 2026): el guion para que el cliente recuerde qué pidió, el botón para llamar y qué dijo.
// «Me espera» es siempre para hoy. «Pide otro día» pide la fecha ahí mismo y el pedido pasa a No entregados como reprogramado (31 dic 2026, pedido de María José);
// «No lo pidió» abre la ficha para marcarlo Fallido.

/** La foto del producto (de Producto), o un recuadro con el ícono de caja si no tiene. */
export function FotoProducto({ src, alt, tamano }: { src: string | null; alt: string; tamano: number }) {
  if (!src)
    return (
      <span style={{ width: tamano, height: tamano }} className="flex shrink-0 items-center justify-center rounded-[10px] border border-[#e3e3e3] bg-[#fafafa] text-[#a1a1aa]" aria-hidden="true">
        <svg width={tamano / 2.6} height={tamano / 2.6} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 8l-9-5-9 5 9 5 9-5z" />
          <path d="M3 8v8l9 5 9-5V8" />
          <path d="M12 13v8" />
        </svg>
      </span>
    );
  return (
    // eslint-disable-next-line @next/next/no-img-element -- foto pública de Producto (bucket wms-productos), sin optimizar: es una miniatura
    <img src={src} alt={alt} loading="lazy" style={{ width: tamano, height: tamano }} className="shrink-0 rounded-[10px] border border-[#e3e3e3] bg-white object-contain" />
  );
}

export function HojaLlamada({
  pedido,
  delivery,
  ficha,
  alCerrar,
  alMarcar,
}: {
  pedido: PedidoRuta;
  delivery: string;
  /** La ficha del pedido, para marcarlo Fallido después de «No lo pidió». */
  ficha: string;
  alCerrar: () => void;
  /** Si ya se está en la ficha: abre ahí la hoja de Fallido. */
  alMarcar?: (tipo: "FALLIDO") => void;
}) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const { soloVista, practica } = useVistaPanel();
  const [enviando, iniciar] = useTransition();
  const [conHora, setConHora] = useState(false);
  const [hora, setHora] = useState("");
  const [sinRespuesta, setSinRespuesta] = useState(false);
  const [otroDia, setOtroDia] = useState(false);
  const [fecha, setFecha] = useState("");
  const fechas = fechasRapidas(diaEnPanama());
  const tel = telefonoLimpio(pedido.cliente?.telefono);
  const datos = { cliente: pedido.cliente?.nombre, delivery, tienda: pedido.tiendaTitulo, lineas: pedido.lineas, cobrar: pedido.porCobrar };
  const foto = pedido.lineas.find((l) => l.foto)?.foto ?? null;

  const guardar = (resultado: ResultadoLlamada, franja?: Franja) => {
    if (soloVista || practica) {
      if (resultado === "no_contesto") setSinRespuesta(true);
      else if (practica && resultado === "no_pidio" && alMarcar) alMarcar("FALLIDO");
      else mostrarToast(practica ? AVISO_PRACTICA : AVISO_VISTA);
      return;
    }
    const d = new FormData();
    d.set("resultado", resultado);
    if (franja) d.set("franja", franja);
    if (franja === "hora") d.set("hora", hora);
    iniciar(async () => {
      const r = await registrarLlamada(pedido.itemId, d);
      if (r.error) return mostrarToast(r.error, "destructive");
      if (resultado === "no_contesto") {
        setSinRespuesta(true);
        router.refresh();
        return;
      }
      if (resultado === "no_pidio") {
        if (alMarcar) alMarcar("FALLIDO");
        else router.push(`${ficha}${ficha.includes("?") ? "&" : "?"}marcar=FALLIDO`);
        router.refresh();
        return;
      }
      mostrarToast(`Guardado: ${textoLlamada({ resultado, franja: franja ?? null, hora: franja === "hora" ? hora : null, volverA: null, en: "", veces: 1 })}`);
      alCerrar();
      router.refresh();
    });
  };

  /** Guarda la llamada y pasa el pedido a No entregados, reprogramado para la fecha que pidió el cliente. */
  const reprogramar = (dia: string) => {
    if (soloVista || practica) return mostrarToast(practica ? AVISO_PRACTICA : AVISO_VISTA);
    iniciar(async () => {
      const llamada = new FormData();
      llamada.set("resultado", "otro_dia");
      const a = await registrarLlamada(pedido.itemId, llamada);
      if (a.error) return mostrarToast(a.error, "destructive");
      const d = new FormData();
      d.set("tipo", "POSPUESTO");
      d.set("motivo", MOTIVO_REPROGRAMO);
      d.set("fecha", dia);
      const r = await noEntregarPedido(pedido.itemId, d);
      if (r.error) return mostrarToast(r.error, "destructive");
      mostrarToast(`#${pedido.numero} reprogramado para el ${dia.slice(8, 10)}/${dia.slice(5, 7)}: ya está en No entregados.`);
      alCerrar();
      router.refresh();
    });
  };

  const chip = "flex min-h-11 items-center justify-center rounded-[10px] border text-[13px] font-semibold disabled:opacity-60";

  return (
    <div role="dialog" aria-modal="true" aria-label={`Llamar al cliente del pedido ${pedido.numero}`} className="fixed inset-0 z-50 flex justify-center bg-[rgba(24,24,27,0.45)]">
      <div className="mt-auto flex max-h-[92dvh] w-full max-w-[430px] flex-col gap-3 overflow-y-auto rounded-t-[22px] bg-white px-[18px] pt-2.5 pb-[18px]">
        <div className="h-[5px] w-11 self-center rounded-full bg-[#d4d4d8]" />
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-col">
            <b className="text-[17px]">Llamar · #{pedido.numero}</b>
            <span className="text-xs text-[#636363]">
              <PastillaTienda tienda={pedido.tienda} /> {pedido.cliente?.corregimiento?.trim() || "sin zona"}
              {pedido.llamada ? ` · ${textoLlamada(pedido.llamada)}${pedido.llamada.veces > 1 ? ` (${pedido.llamada.veces} llamadas)` : ""}` : ""}
            </span>
          </div>
          <button type="button" onClick={alCerrar} aria-label="Cerrar" className="flex h-10 w-10 items-center justify-center rounded-[10px] text-[#3f3f46]">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <section className="flex items-center gap-3 rounded-[14px] border border-[#e3e3e3] bg-white px-3 py-2.5">
          <FotoProducto src={foto} alt={pedido.lineas[0]?.nombre ?? "Producto"} tamano={60} />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-[15px] font-semibold">{pedido.cliente?.nombre?.trim() || "Sin nombre en el pedido"}</span>
            <span className="text-[13px] text-[#3f3f46]">{tel ? (soloVista ? tel.corto.replace("tel.", "Tel.") : `Tel. ${pedido.cliente?.telefono}`) : "Sin teléfono en el pedido"}</span>
            <span className="text-[13px] text-[#3f3f46]">{pedido.porCobrar ? <>Cobrar <b>{plata(pedido.porCobrar)}</b></> : "Ya está pagado"}</span>
          </div>
        </section>

        <section className="flex flex-col gap-1.5 rounded-[14px] border border-[#dcc6f3] bg-primario-suave px-3.5 py-3">
          <span className="text-[11px] font-semibold tracking-[0.04em] text-[#5b2386]">QUÉ DECIRLE</span>
          <p className="m-0 text-[15px] leading-[1.45]">«{guionLlamada(datos)}»</p>
        </section>

        {tel && (
          <EnlaceCliente href={`tel:${tel.tel}`} className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-primario text-[15px] font-bold text-white no-underline">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" />
            </svg>
            Llamar ahora
          </EnlaceCliente>
        )}

        {sinRespuesta ? (
          <section className="flex flex-col gap-2 rounded-[14px] border border-[#dcc6f3] bg-white px-3.5 py-3">
            <b className="text-[15px] text-[#5b2386]">No contestó: vuelve a salir en media hora.</b>
            <span className="text-[13px] text-[#3f3f46]">Mándale un WhatsApp para que sepa quién lo llamó y para qué.</span>
            {tel && (
              <EnlaceCliente href={conTexto(tel.wa, mensajeNoContesto({ ...datos, numero: pedido.numero }))} nueva className="flex min-h-11 items-center justify-center rounded-[10px] border border-[#dcc6f3] bg-primario-suave text-sm font-semibold text-[#5b2386] no-underline">
                Mandar WhatsApp
              </EnlaceCliente>
            )}
            <button type="button" onClick={alCerrar} className="min-h-11 rounded-[10px] border border-[#e3e3e3] bg-white text-sm font-semibold text-[#3f3f46]">
              Listo
            </button>
          </section>
        ) : (
          <section className="flex flex-col gap-2">
            <span className="text-[11px] font-semibold tracking-[0.04em] text-[#636363]">¿QUÉ DIJO?</span>
            <div className="flex flex-col gap-2 rounded-[14px] border border-primario bg-white px-3 py-2.5">
              <span className="text-[15px] font-bold text-[#5b2386]">Me espera hoy</span>
              <div className="grid grid-cols-2 gap-1.5">
                {FRANJAS.map((f) => (
                  <button key={f.id} type="button" disabled={enviando} onClick={() => guardar("espera", f.id)} className={`${chip} border-[#dcc6f3] bg-white text-[#5b2386]`}>
                    {f.texto}
                  </button>
                ))}
                <button type="button" disabled={enviando} aria-pressed={conHora} onClick={() => setConHora((v) => !v)} className={`${chip} ${conHora ? "border-primario bg-primario text-white" : "border-[#dcc6f3] bg-white text-[#5b2386]"}`}>
                  A una hora…
                </button>
              </div>
              {conHora && (
                <div className="flex gap-2">
                  <label className="flex flex-1 items-center gap-2 rounded-[10px] border border-[#e3e3e3] px-3 text-sm">
                    <span className="text-[#636363]">A las</span>
                    <input type="time" value={hora} onChange={(e) => setHora(e.target.value)} aria-label="Hora a la que lo espera" className="min-h-11 flex-1 border-0 bg-transparent text-base font-semibold outline-0" />
                  </label>
                  <button type="button" disabled={enviando || !hora} onClick={() => guardar("espera", "hora")} className="min-h-11 rounded-[10px] bg-primario px-4 text-sm font-semibold text-white disabled:opacity-60">
                    Guardar
                  </button>
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={enviando} onClick={() => guardar("no_contesto")} className="flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl border border-[#dcc6f3] bg-white text-sm font-semibold disabled:opacity-60">
                No contestó
                <span className="text-[11px] font-medium text-[#636363]">WhatsApp y volver a llamar</span>
              </button>
              <button type="button" disabled={enviando} aria-expanded={otroDia} onClick={() => setOtroDia((v) => !v)} className={`flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl border text-sm font-semibold disabled:opacity-60 ${otroDia ? "border-primario bg-primario-suave" : "border-[#dcc6f3] bg-white"}`}>
                Pide otro día
                <span className="text-[11px] font-medium text-[#636363]">pasa a No entregados</span>
              </button>
            </div>
            {otroDia && (
              <div className="flex flex-col gap-2 rounded-[14px] border border-primario bg-white px-3 py-2.5">
                <span className="text-[13px] font-bold text-[#5b2386]">¿Para qué día?</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {fechas.map((f) => (
                    <button key={f.iso} type="button" disabled={enviando} onClick={() => reprogramar(f.iso)} className={`${chip} border-[#dcc6f3] bg-white text-[#5b2386]`}>
                      {f.texto === "Mañana" ? `Mañana ${f.iso.slice(8, 10)}/${f.iso.slice(5, 7)}` : f.texto}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input type="date" value={fecha} min={fechas[0]?.iso} onChange={(e) => setFecha(e.target.value)} aria-label="Otra fecha" className="min-h-11 flex-1 rounded-[10px] border border-[#e3e3e3] bg-transparent px-3 text-base font-semibold outline-0" />
                  <button type="button" disabled={enviando || !fecha} onClick={() => reprogramar(fecha)} className="min-h-11 rounded-[10px] bg-primario px-4 text-sm font-semibold text-white disabled:opacity-60">
                    Guardar
                  </button>
                </div>
                <span className="text-xs text-[#636363]">Queda reprogramado y sale de En ruta. Trae el paquete a Despacho al volver.</span>
              </div>
            )}
            <button type="button" disabled={enviando} onClick={() => guardar("no_pidio")} className="min-h-[46px] rounded-xl border border-[#e3e3e3] bg-white text-sm font-semibold text-[#3f3f46] disabled:opacity-60">
              No lo pidió · número equivocado
            </button>
          </section>
        )}
      </div>
    </div>
  );
}
