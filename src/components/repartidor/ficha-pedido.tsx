"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { avisarPagoAdelantado, entregarPedido, noEntregarPedido, pedirOtroPrecio } from "@/app/repartidor/actions";
import { useToast } from "@/components/ui/toast";
import type { PedidoRuta } from "@/lib/despacho/datos-repartidor";
import { conTexto, mensajeEnCamino, textoLlamada } from "@/lib/despacho/llamadas";
import { FORMAS_PAGO, MOTIVOS, MOTIVOS_DEVOLVER, MOTIVOS_RETIRO, MOTIVO_FUERA_RUTA, MOTIVO_REPROGRAMO, PREVIO_PAGO, SIN_FECHA, detalleReparto, formasEnTexto, instruccionesReparto, plata, tipoReparto, type FormaPago, type TipoReparto } from "@/lib/despacho/panel-repartidor";
import { MOTIVOS_PARTE, type MotivoParte } from "@/lib/despacho/entrega-parcial";
import { MOTIVOS_NO_RECOGIDO } from "@/lib/despacho/avisos-repartidor";
import { AVISO_PRACTICA } from "@/lib/despacho/practica";
import { FORMAS_ADELANTO, avisoCorto, avisoDelivery, bloqueoAdelanto, etiquetaFormaAdelanto, type FormaAdelanto, type Tono } from "@/lib/despacho/pago-adelanto";
import { TOPE_SUBIDA, comprimirFoto, comprimirFotos } from "@/lib/imagen/comprimir-foto";
import { FotoProducto, HojaLlamada } from "./hoja-llamada";
import { PastillaEstado, PastillaTienda, enlaceMapa, telefonoLimpio } from "./piezas";
import { AVISO_VISTA, EnlaceCliente, useVistaPanel } from "./vista";

/** La ubicación del celular, si la da en unos segundos (no frena la entrega si no). */
function pedirUbicacion(): Promise<{ lat: number; lng: number } | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolver) => {
    const tope = setTimeout(() => resolver(null), 5000);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        clearTimeout(tope);
        resolver({ lat: p.coords.latitude, lng: p.coords.longitude });
      },
      () => {
        clearTimeout(tope);
        resolver(null);
      },
      { enableHighAccuracy: true, timeout: 5000, maximumAge: 60_000 },
    );
  });
}

const textoEstado = (estado: string | null, tipo: TipoReparto | null) => {
  const e = (estado ?? "").toUpperCase();
  // En un retiro no se lleva nada: se busca donde el cliente.
  if (e === "RECOLECTADO") return tipo === "RETIRO" ? "por retirar" : "recolectado en bodega";
  if (e === "ENTREGADO") return tipo === "RETIRO" ? "retirado" : "entregado";
  if (e === "POSPUESTO") return "por devolver a bodega";
  if (e === "FALLIDO") return "fallido";
  return "en ruta";
};

/**
 * «ES UN RETIRO · Retirar… · Cobrar…» (31 dic 2026, pedido de María José: el recuadro lila pasaba desapercibido). Rojo, grande y en negrita; sale como aviso al
 * abrir la ficha y se queda arriba. Lo que Despacho no escribió se dice, no se adivina.
 */
function AvisoReparto({ pedido, tipo }: { pedido: PedidoRuta; tipo: TipoReparto }) {
  const { retirar, entregar } = detalleReparto(pedido.comentario);
  const nota = !retirar && !entregar ? instruccionesReparto(pedido.comentario) : null;
  const lleva = pedido.productos.length ? ` (el pedido es: ${pedido.productos.join(", ")})` : "";
  const falta = nota ? null : `pregunta a Despacho${lleva}`;
  const lineas: [string, string | null][] =
    tipo === "RETIRO" ? [["Retirar", retirar ?? falta]] : tipo === "CAMBIO" ? [["Entregar", entregar ?? falta], ["Recibir", retirar ?? (nota ? null : "pregunta a Despacho")]] : [["Entregar", entregar ?? falta]];
  const cobrar = pedido.porCobrar;
  return (
    <section role="alert" className="flex flex-col gap-1 rounded-[14px] bg-[#be123c] px-4 py-3.5 font-bold text-white">
      <span className="text-[24px] leading-tight font-extrabold">ES UN {tipo}</span>
      {nota && <span className="text-[17px] leading-snug whitespace-pre-line">{nota}</span>}
      {lineas.map(([que, texto]) => texto && (
        <span key={que} className="text-[17px] leading-snug">
          {que}: {texto}
        </span>
      ))}
      <span className="text-[17px] leading-snug">
        {pedido.prepago === "todo" || cobrar === 0 ? "No cobras nada" : cobrar === null ? "Cobrar al cliente: Despacho no puso el monto, pregunta" : `Cobrar al cliente ${plata(cobrar)}`}
      </span>
    </section>
  );
}

/** Cerrar (×) de las hojas. */
function Cerrar({ alCerrar }: { alCerrar: () => void }) {
  return (
    <button type="button" onClick={alCerrar} aria-label="Cerrar" className="flex h-10 w-10 items-center justify-center rounded-[10px] text-[#3f3f46]">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  );
}

/** La foto elegida (comprobante o evidencia), con su vista previa y el botón para tomarla. */
function Foto({ id, foto, alElegir, texto, tieneGuardadas }: { id: string; foto: File | null; alElegir: (f: File | null) => void; texto: string; tieneGuardadas: number }) {
  // La vista previa local de la foto; se suelta al cambiarla o al cerrar la hoja.
  const url = useMemo(() => (foto ? URL.createObjectURL(foto) : null), [foto]);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  return (
    <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-2.5">
      <div className="flex h-[88px] items-center justify-center overflow-hidden rounded-xl border border-dashed border-[#b38ad9] bg-primario-suave text-center text-[11px] text-[#5b2386]">
        {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:) de la foto que se va a subir */}
        {url ? <img src={url} alt="Foto elegida" className="h-full w-full object-cover" /> : tieneGuardadas ? `${tieneGuardadas} foto${tieneGuardadas === 1 ? "" : "s"} ya guardada${tieneGuardadas === 1 ? "" : "s"}` : "Sin foto"}
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="flex min-h-10 cursor-pointer items-center justify-center rounded-[10px] border border-[#dcc6f3] bg-white text-[13px] font-semibold text-[#5b2386]">
          {foto ? "Tomar otra foto" : texto}
        </label>
        {/* Sin «capture»: el celular ofrece tomar la foto o elegirla de la galería (25 nov 2026, pedido de Hernán). */}
        <input id={id} type="file" accept="image/*" className="sr-only" onChange={(e) => alElegir(e.target.files?.[0] ?? null)} />
      </div>
    </div>
  );
}

/** Las fotos de un fallido (28 dic 2026, pedido de María José): sin las tres obligatorias no se guarda. */
const EVIDENCIA_FALLIDO = [
  { id: "lugar", nombre: "Foto en el lugar", boton: "Tomar foto", obligatoria: true },
  { id: "mapa", nombre: "Captura de Google Maps", boton: "Elegir captura", obligatoria: true },
  { id: "chat", nombre: "Captura del chat", boton: "Elegir captura", obligatoria: true },
  { id: "llamada", nombre: "Captura de la llamada", boton: "Elegir captura", obligatoria: false },
] as const;
const EVIDENCIA_MINIMA = 3;

/** El cliente dice que pagó por adelantado, pero nadie ha visto el dinero (27 dic 2026). */
const AvisoEspera = () => (
  <p role="alert" className="m-0 rounded-xl border border-destructive bg-white px-3.5 py-3 text-[13px] font-semibold text-destructive">Pago en espera: no lo entregues todavía. Pregunta a Despacho.</p>
);

/** Una entrega con varios pedidos, y solo alguno pagado: el monto lo confirma Despacho. */
const AvisoParte = () => (
  <p className="m-0 rounded-xl border border-primario bg-primario-suave px-3.5 py-3 text-[13px] font-semibold text-[#5b2386]">Uno de los pedidos de esta entrega ya está pagado: pregunta a Despacho cuánto cobrar.</p>
);

const horaCorta = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("es-PA", { hour: "numeric", minute: "2-digit", timeZone: "America/Panama" }) : "");

/**
 * «El cliente dice otro precio» (29 dic 2026, App 5): cómo va la revisión. Mientras espera, la ficha se vuelve a leer cada 20 segundos para que la respuesta
 * salga aquí mismo. Aprobado, el monto a cobrar ya es el nuevo (arriba); no aprobado, se cobra el de siempre.
 */
function EstadoPrecio({ precio, tienda }: { precio: NonNullable<PedidoRuta["precio"]>; tienda: string }) {
  const router = useRouter();
  useEffect(() => {
    if (precio.estado !== "pendiente") return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 20_000);
    return () => clearInterval(t);
  }, [precio.estado, router]);
  if (precio.estado === "pendiente")
    return (
      <section role="status" className="flex flex-col gap-0.5 rounded-[14px] border border-[#f4d58a] bg-[#fef3c7] px-3.5 py-2.5 text-[13px] text-[#8a4b08]">
        <b>Revisando el precio ({plata(precio.cliente)})</b>
        <span>
          Enviado a las {horaCorta(precio.pedidoEn)} · {tienda} lo está revisando.
        </span>
        <span className="font-semibold">No cobres menos hasta que te respondan. La respuesta sale aquí mismo.</span>
      </section>
    );
  if (precio.estado === "aprobado")
    return (
      <section role="status" className="flex flex-col gap-0.5 rounded-[14px] border border-[#bbe5c8] bg-[#dcfce7] px-3.5 py-2.5 text-[13px] text-[#15803d]">
        <b>Aprobado. Cobra {plata(precio.aprobado)}</b>
        <span>
          Antes: {plata(precio.original)} · Lo aprobó atención al cliente{precio.resueltoPor ? ` (${precio.resueltoPor})` : ""}.
        </span>
        <span>En tu cierre cuenta el monto aprobado: no te sale como faltante.</span>
      </section>
    );
  return (
    <section role="status" className="flex flex-col gap-0.5 rounded-[14px] border border-[#f3b4c2] bg-[#ffe4e6] px-3.5 py-2.5 text-[13px] text-[#be123c]">
      <b>No lo aprobaron. Cobra {plata(precio.original)}</b>
      {precio.motivo && <span>Motivo: {precio.motivo}</span>}
      <span>Si el cliente no acepta, márcalo «Por devolver a bodega».</span>
    </section>
  );
}

/** Hoja «¿Qué precio le dieron?» (App 5): el precio que dice el cliente y la foto del chat, las dos obligatorias. El monto no cambia hasta que lo aprueben. */
function HojaOtroPrecio({ pedido, alCerrar }: { pedido: PedidoRuta; alCerrar: () => void }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const { soloVista, practica } = useVistaPanel();
  const opciones = (pedido.pedidosEntrega ?? []).filter((p) => p.pago !== "todo" && (p.cobrar ?? 0) > 0);
  const [orden, setOrden] = useState(opciones[0]?.ordenId ?? "");
  const [precio, setPrecio] = useState("");
  const [foto, setFoto] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const elegido = opciones.find((p) => p.ordenId === orden);
  const enSistema = elegido ? elegido.cobrar : pedido.porCobrar;

  async function enviar() {
    if (soloVista) {
      mostrarToast(AVISO_VISTA);
      return alCerrar();
    }
    if (!precio.trim()) return mostrarToast("Escribe el precio que dice el cliente.", "destructive");
    if (!foto) return mostrarToast("Toma la foto del chat donde se vea el precio. Sin la foto no se puede enviar.", "destructive");
    if (practica) {
      mostrarToast(AVISO_PRACTICA);
      return alCerrar();
    }
    setEnviando(true);
    try {
      const chica = await comprimirFoto(foto);
      if (chica.size > TOPE_SUBIDA) return mostrarToast("La foto pesa demasiado: toma otra o elige una más pequeña.", "destructive");
      const d = new FormData();
      if (orden) d.set("orden", orden);
      d.set("precio", precio.trim());
      d.set("foto_precio", chica);
      const r = await pedirOtroPrecio(pedido.itemId, d);
      if (r.error) return mostrarToast(r.error, "destructive");
      mostrarToast("Enviado a atención al cliente. No cobres menos hasta que te respondan.");
      router.refresh();
      alCerrar();
    } catch {
      mostrarToast("No se pudo enviar: revisa la señal y vuelve a probar.", "destructive");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-center justify-between">
        <div className="flex flex-col">
          <b className="text-lg">¿Qué precio le dieron?</b>
          <span className="text-xs text-[#636363]">
            #{pedido.numero} <PastillaTienda tienda={pedido.tienda} /> en el sistema {plata(enSistema)}
          </span>
        </div>
        <Cerrar alCerrar={alCerrar} />
      </div>
      {opciones.length > 1 && (
        <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
          <legend className="mb-1 text-[13px] font-semibold">¿De cuál pedido?</legend>
          {opciones.map((p) => (
            <label key={p.ordenId} className={`flex min-h-11 items-center gap-2.5 rounded-[10px] border px-3 text-sm ${orden === p.ordenId ? "border-primario bg-primario-suave" : "border-[#e3e3e3]"}`}>
              <input type="radio" name="orden-precio" checked={orden === p.ordenId} onChange={() => setOrden(p.ordenId)} />
              #{p.numero} <PastillaTienda tienda={p.tiendaTitulo} /> {plata(p.cobrar)}
            </label>
          ))}
        </fieldset>
      )}
      <label className="flex flex-col gap-1 text-[13px] font-semibold">
        Precio que dice el cliente
        <input value={precio} onChange={(e) => setPrecio(e.target.value)} inputMode="decimal" placeholder="Ej. 34.99" className="min-h-11 rounded-[10px] border border-[#e3e3e3] px-3 text-base font-normal" />
      </label>
      <div className="flex flex-col gap-1">
        <span className="text-[13px] font-semibold">Foto del chat</span>
        <span className="text-xs text-[#636363]">Donde se vea el precio que le ofrecieron. Pídele al cliente que te muestre el mensaje. Sin la foto no se puede enviar.</span>
        <Foto id="foto-precio" foto={foto} alElegir={setFoto} texto="Tomar foto del chat" tieneGuardadas={0} />
      </div>
      <button type="button" disabled={enviando} onClick={enviar} className="flex min-h-[52px] items-center justify-center rounded-xl bg-primario text-base font-bold text-white disabled:opacity-60">
        {enviando ? "Enviando…" : "Enviar a atención al cliente"}
      </button>
      <span className="text-center text-xs text-[#636363]">El monto a cobrar no cambia hasta que atención al cliente lo apruebe.</span>
    </div>
  );
}

const CAJA_TONO: Record<Tono, string> = {
  amarillo: "border-[#f4d58a] bg-[#fef3c7] text-[#8a4b08]",
  verde: "border-[#bbe5c8] bg-[#dcfce7] text-[#15803d]",
  rojo: "border-[#f3b4c2] bg-[#ffe4e6] text-[#be123c]",
  morado: "border-primario bg-primario-suave text-[#5b2386]",
};

/**
 * «El cliente pagó por adelantado» (31 dic 2026, pedido de María José): cómo va. Mientras Conciliación no responde, la ficha se vuelve a leer cada 20 segundos
 * para que la respuesta salga aquí mismo (amarillo esperando, verde confirmado, rojo no cayó).
 */
function EstadoAdelanto({ adelanto }: { adelanto: NonNullable<PedidoRuta["adelanto"]> }) {
  const router = useRouter();
  const espera = adelanto.estado === "por_confirmar" || adelanto.estado === "en_proceso";
  useEffect(() => {
    if (!espera) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 20_000);
    return () => clearInterval(t);
  }, [espera, router]);
  const a = avisoDelivery(adelanto.estado);
  return (
    <section role="status" className={`flex flex-col gap-0.5 rounded-[14px] border-2 px-3.5 py-2.5 text-[13px] ${CAJA_TONO[a.tono]}`}>
      <b className="text-[15px]">{a.titulo}</b>
      <span>
        {plata(adelanto.monto)} por {etiquetaFormaAdelanto(adelanto.forma).toLowerCase()}
        {adelanto.pedidoEn ? ` · enviado a las ${horaCorta(adelanto.pedidoEn)}` : ""}
        {adelanto.resueltoPor && adelanto.estado !== "por_confirmar" ? ` · respondió ${adelanto.resueltoPor}` : ""}
      </span>
      {adelanto.observacion && <span className="font-semibold">Observación: {adelanto.observacion}</span>}
      <span>{a.detalle}</span>
      {adelanto.estado === "no_cayo" && <span>Si el cliente te manda otro comprobante, vuelve a tocar «El cliente pagó por adelantado».</span>}
    </section>
  );
}

/** Hoja «El cliente pagó por adelantado»: el aviso corto (con la regla del fin de semana si toca), la forma, el monto y la foto del comprobante. */
function HojaAdelanto({ pedido, finDeSemana, alCerrar }: { pedido: PedidoRuta; finDeSemana: boolean; alCerrar: () => void }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const { soloVista, practica } = useVistaPanel();
  const formas = FORMAS_ADELANTO.filter((f) => pedido.formas.includes(f.id));
  const [forma, setForma] = useState<FormaAdelanto | null>(formas.length === 1 ? formas[0].id : null);
  const total = pedido.precio?.estado === "aprobado" && pedido.precio.aprobado !== null ? pedido.precio.aprobado : pedido.porCobrar;
  const [monto, setMonto] = useState(total !== null ? total.toFixed(2) : "");
  const [foto, setFoto] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar() {
    if (soloVista) {
      mostrarToast(AVISO_VISTA);
      return alCerrar();
    }
    if (!forma) return mostrarToast("Elige cómo pagó el cliente.", "destructive");
    if (!monto.trim()) return mostrarToast("Escribe el monto que pagó el cliente.", "destructive");
    if (!foto) return mostrarToast("Sube la foto del comprobante: sin ella no se puede enviar.", "destructive");
    if (practica) {
      mostrarToast(AVISO_PRACTICA);
      return alCerrar();
    }
    setEnviando(true);
    try {
      const chica = await comprimirFoto(foto);
      if (chica.size > TOPE_SUBIDA) return mostrarToast("La foto pesa demasiado: toma otra o elige una más pequeña.", "destructive");
      const d = new FormData();
      d.set("forma_adelanto", forma);
      d.set("monto", monto.trim());
      d.set("foto_adelanto", chica);
      const r = await avisarPagoAdelantado(pedido.itemId, d);
      if (r.error) return mostrarToast(r.error, "destructive");
      mostrarToast(finDeSemana ? "Guardado: se valida el lunes. Al llegar, pide ver el pago en la app del banco." : "Enviado a Conciliación. No entregues hasta que salga en verde.");
      router.refresh();
      alCerrar();
    } catch {
      mostrarToast("No se pudo enviar: revisa la señal y vuelve a probar.", "destructive");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-center justify-between">
        <div className="flex flex-col">
          <b className="text-lg">El cliente pagó por adelantado</b>
          <span className="text-xs text-[#636363]">
            #{pedido.numero} <PastillaTienda tienda={pedido.tienda} /> total {plata(total)}
          </span>
        </div>
        <Cerrar alCerrar={alCerrar} />
      </div>
      <ul className={`m-0 flex list-disc flex-col gap-1 rounded-xl border-2 py-2.5 pr-3 pl-7 text-[13px] ${finDeSemana ? CAJA_TONO.morado : CAJA_TONO.amarillo}`}>
        {avisoCorto(finDeSemana).map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-2 p-0 text-xs font-semibold text-[#3f3f46]">¿Cómo pagó?</legend>
        <div className="grid grid-cols-2 gap-2">
          {formas.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={forma === f.id}
              onClick={() => setForma(f.id)}
              className={`min-h-12 rounded-xl text-[15px] font-semibold ${forma === f.id ? "border-2 border-primario bg-primario-suave text-[#5b2386]" : "border border-[#e3e3e3] bg-white text-[#3f3f46]"}`}
            >
              {f.nombre}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-[#3f3f46]">Monto que pagó</span>
        <span className="flex min-h-12 items-center rounded-[10px] border border-[#8a8a8a] px-3 text-lg font-bold">
          $
          <input value={monto} onChange={(e) => setMonto(e.target.value)} inputMode="decimal" aria-label="Monto que pagó" className="ml-1 w-full border-0 bg-transparent text-lg font-bold outline-0" />
        </span>
        <span className="text-xs text-[#636363]">Tiene que ser el total del pedido. Si pagó otro monto, pregunta a Despacho.</span>
      </label>
      <div className="flex flex-col gap-1">
        <span className="text-[13px] font-semibold">
          Foto del comprobante <span className="text-[#be123c]">*</span>
        </span>
        <span className="text-xs text-[#636363]">La que te mandó el cliente. Al entregar ya no la vuelves a subir.</span>
        <Foto id="foto-adelanto" foto={foto} alElegir={setFoto} texto="Subir foto del comprobante" tieneGuardadas={0} />
      </div>
      <button type="button" disabled={enviando} onClick={enviar} className="flex min-h-[52px] items-center justify-center rounded-xl bg-primario text-base font-bold text-white disabled:opacity-60">
        {enviando ? "Enviando…" : finDeSemana ? "Guardar (se valida el lunes)" : "Enviar a Conciliación"}
      </button>
    </div>
  );
}

/** Hoja «Entregar #…» (pantalla 3 del prototipo): forma de pago, monto, comprobante y confirmar. */
function HojaEntregado({ pedido, fechas, volver, alCerrar }: { pedido: PedidoRuta; fechas: { iso: string; texto: string }[]; volver: string; alCerrar: () => void }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const { soloVista, practica } = useVistaPanel();
  const [forma, setForma] = useState<FormaPago>("efectivo");
  const pagado = pedido.prepago === "todo";
  // Un cambio, retiro o complemento sin nada que cobrar (28 dic 2026): se entrega sin elegir cómo pagó.
  const tipo = tipoReparto(pedido.formaPago);
  // Si Despacho no puso el monto (31 dic 2026), se pregunta si cobró algo: el envío o la diferencia no se quedan sin anotar.
  const preguntaCobro = !pagado && !!tipo && pedido.porCobrar === null;
  const [cobro, setCobro] = useState<"si" | "no" | null>(null);
  const sinCobro = !pagado && !!tipo && !((pedido.porCobrar ?? 0) > 0) && cobro !== "si";
  const [monto, setMonto] = useState(pedido.porCobrar !== null ? pedido.porCobrar.toFixed(2) : "");
  const [foto, setFoto] = useState<File | null>(null);
  const [comentario, setComentario] = useState("");
  const [propina, setPropina] = useState("");
  const [enviando, setEnviando] = useState(false);
  // Pago por adelantado (31 dic 2026): confirmado, no se cobra ni se sube nada; del fin de semana, la foto del pago en la app del banco del cliente.
  const adelanto = pedido.adelanto && (pedido.adelanto.estado === "confirmado" || pedido.adelanto.estado === "fin_semana") ? pedido.adelanto : null;
  const [fotoBanco, setFotoBanco] = useState<File | null>(null);
  // Cambio o retiro (29 dic 2026, App 6): «¿Te lo entregó?» el producto anterior. Sí, con su foto; no, con el motivo.
  const recoge = tipo === "CAMBIO" || tipo === "RETIRO";
  // En un retiro, «Retiro realizado» ya dice que lo tiene; si no se lo entregó, es «Fallido» (31 dic 2026, pedido de María José).
  const esRetiro = tipo === "RETIRO";
  const [recogido, setRecogido] = useState<"si" | "no" | null>(esRetiro ? "si" : null);
  const [fotoRecogido, setFotoRecogido] = useState<File | null>(null);
  const [motivoRecogido, setMotivoRecogido] = useState("");
  const [otroRecogido, setOtroRecogido] = useState("");
  // Varios pedidos del mismo cliente (29 dic 2026, punto 5): «Entregué todo» o «Entregué solo una parte»; el monto sale de lo que marque.
  const juntos = !tipo && (pedido.pedidosEntrega?.length ?? 0) >= 2 ? pedido.pedidosEntrega! : null;
  const [modo, setModo] = useState<"todo" | "parte">("todo");
  const [quedo, setQuedo] = useState<string[]>([]);
  const [restos, setRestos] = useState<Record<string, { motivo: MotivoParte | null; fecha: string }>>({});
  const elegirParte = (nuevoModo: "todo" | "parte", nuevos: string[]) => {
    setModo(nuevoModo);
    setQuedo(nuevos);
    if (!juntos) return;
    const suma = juntos.filter((p) => nuevoModo === "todo" || nuevos.includes(p.ordenId)).reduce((t, p) => t + (p.cobrar ?? 0), 0);
    setMonto((Math.round(suma * 100) / 100).toFixed(2));
  };
  const porCobrarVisto = juntos && modo === "parte" ? Math.round(juntos.filter((p) => quedo.includes(p.ordenId)).reduce((t, p) => t + (p.cobrar ?? 0), 0) * 100) / 100 : pedido.porCobrar;
  const nombreForma = FORMAS_PAGO.find((f) => f.id === forma)!.nombre;
  const faltaComprobante = !adelanto && !pagado && !sinCobro && forma !== "efectivo" && !foto && !(pedido.seccion === "entregados" && pedido.comprobantes > 0);
  const montoN = Number(monto.replace(",", "."));
  const igual = porCobrarVisto !== null && Number.isFinite(montoN) && Math.abs(montoN - porCobrarVisto) < 0.005;

  async function confirmar() {
    if (soloVista) {
      mostrarToast(AVISO_VISTA);
      return alCerrar();
    }
    if (recoge) {
      if (!recogido) return mostrarToast("Dinos si el cliente te entregó el producto anterior.", "destructive");
      if (recogido === "si" && !fotoRecogido) return mostrarToast("Toma la foto del producto que recogiste: te protege.", "destructive");
      if (recogido === "no" && !motivoRecogido) return mostrarToast("Dinos por qué no te lo entregó.", "destructive");
      if (recogido === "no" && motivoRecogido === "Otro" && otroRecogido.trim().length < 4) return mostrarToast("Escribe por qué no te lo entregó.", "destructive");
    }
    if (preguntaCobro && !cobro) return mostrarToast("Dinos si le cobraste algo al cliente.", "destructive");
    if (juntos && modo === "parte") {
      if (!quedo.length) return mostrarToast("Marca lo que entregaste. Si no entregaste ninguno, usa «No se entregó».", "destructive");
      if (quedo.length === juntos.length) return mostrarToast("Marcaste todos: elige «Entregué todo».", "destructive");
      const falta = juntos.find((p) => !quedo.includes(p.ordenId) && (!restos[p.ordenId]?.motivo || (restos[p.ordenId]?.motivo === "otro_dia" && !restos[p.ordenId]?.fecha)));
      if (falta) return mostrarToast(`#${falta.numero}: dinos qué dijo el cliente${restos[falta.ordenId]?.motivo === "otro_dia" ? " y para cuándo" : ""}.`, "destructive");
    }
    // Sin el comprobante no se confirma (31 dic 2026, pedido de María José); solo se corrige sin foto nueva algo que ya se había entregado con la suya.
    if (faltaComprobante) return mostrarToast(`Toma la foto del comprobante de ${nombreForma}: sin ella no se puede confirmar.`, "destructive");
    if (adelanto?.estado === "fin_semana" && !fotoBanco) return mostrarToast("Toma la foto del pago en la app del banco del cliente. Si no puede mostrarlo, no entregues: reprográmalo para el lunes.", "destructive");
    if (practica) {
      mostrarToast(AVISO_PRACTICA);
      return alCerrar();
    }
    setEnviando(true);
    try {
      const d = new FormData();
      if (juntos && modo === "parte") {
        d.set("parcial", "1");
        for (const id of quedo) d.append("quedo", id);
        for (const p of juntos.filter((x) => !quedo.includes(x.ordenId))) {
          d.set(`resto:${p.ordenId}`, restos[p.ordenId]?.motivo ?? "");
          if (restos[p.ordenId]?.motivo === "otro_dia") d.set(`fecha:${p.ordenId}`, restos[p.ordenId]?.fecha ?? "");
        }
      }
      if (recoge && recogido) {
        d.set("recogido", recogido);
        if (recogido === "no") {
          d.set("motivo_recogido", motivoRecogido);
          if (motivoRecogido === "Otro") d.set("otro_recogido", otroRecogido.trim());
        }
        if (recogido === "si" && fotoRecogido) {
          const chica = await comprimirFoto(fotoRecogido);
          if (chica.size > TOPE_SUBIDA) return mostrarToast("La foto pesa demasiado: toma otra o elige una más pequeña.", "destructive");
          d.set("foto_recogido", chica);
        }
      }
      d.set("forma", adelanto ? "adelanto" : pagado ? "previo" : sinCobro ? "sin_cobro" : forma);
      d.set("monto", adelanto ? String(adelanto.monto) : pagado || sinCobro ? "0" : monto);
      if (adelanto && fotoBanco) {
        const chica = await comprimirFoto(fotoBanco);
        if (chica.size > TOPE_SUBIDA) return mostrarToast("La foto pesa demasiado: toma otra o elige una más pequeña.", "destructive");
        d.set("foto_banco", chica);
      }
      if (comentario.trim()) d.set("comentario", comentario.trim());
      if (propina.trim()) d.set("propina", propina.trim());
      // La foto se achica antes de subirla: entera pesa más de lo que recibe el sistema y el envío se quedaba esperando.
      if (foto) {
        const chica = await comprimirFoto(foto);
        if (chica.size > TOPE_SUBIDA) return mostrarToast("La foto pesa demasiado: toma otra o elige una más pequeña.", "destructive");
        d.append("foto", chica);
      }
      const u = await pedirUbicacion();
      if (u) {
        d.set("lat", String(u.lat));
        d.set("lng", String(u.lng));
      }
      const r = await entregarPedido(pedido.itemId, d);
      if (r.error) return mostrarToast(r.error, "destructive");
      mostrarToast(juntos && modo === "parte" ? "Guardado: entregado en parte. Trae lo que no se quedó y entrégalo a Despacho." : esRetiro ? `#${pedido.numero}: retiro realizado. Entrega el producto a Despacho.` : `#${pedido.numero} entregado.`);
      router.push(volver);
      router.refresh();
    } catch {
      mostrarToast("No se pudo guardar: revisa la señal y vuelve a probar.", "destructive");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-center justify-between">
        <div className="flex flex-col">
          <b className="text-lg">{esRetiro ? "Retiro" : "Entregar"} #{pedido.numero}</b>
          <span className="text-xs text-[#636363]">
            <PastillaTienda tienda={pedido.tienda} /> {pedido.cliente?.corregimiento?.trim() || "Sin zona"} · {pagado ? "no cobrar" : tipo && pedido.porCobrar === null ? "sin monto" : `por cobrar ${plata(pedido.porCobrar)}`}
          </span>
        </div>
        <Cerrar alCerrar={alCerrar} />
      </div>

      {recoge && (
        <section aria-label="El producto anterior" className="flex flex-col gap-2 rounded-xl border border-[#e3e3e3] p-3">
          <span className="text-xs font-semibold text-[#3f3f46]">{esRetiro ? "Foto del producto que retiraste" : "El producto anterior: ¿te lo entregó?"}</span>
          <div className={esRetiro ? "hidden" : "grid grid-cols-2 gap-2"}>
            {(["si", "no"] as const).map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={recogido === r}
                onClick={() => setRecogido(r)}
                className={`min-h-12 rounded-xl px-2 text-[14px] font-semibold ${recogido === r ? "border-2 border-primario bg-primario-suave text-[#5b2386]" : "border border-[#e3e3e3] bg-white text-[#3f3f46]"}`}
              >
                {r === "si" ? "Sí, lo tengo" : "No me lo entregó"}
              </button>
            ))}
          </div>
          {recogido === "si" && (
            <>
              <Foto id="foto-recogido" foto={fotoRecogido} alElegir={setFotoRecogido} texto="Foto del producto" tieneGuardadas={0} />
              <span className="text-xs text-[#636363]">La foto te protege: muestra cómo lo recibiste. Entrégalo a Despacho al volver; si se pierde, se te descuenta el costo del producto.{esRetiro ? " Si el cliente no te lo entregó, cierra esto y marca «Fallido»." : ""}</span>
            </>
          )}
          {recogido === "no" && (
            <>
              <span className="text-xs text-[#636363]">¿Por qué?</span>
              {MOTIVOS_NO_RECOGIDO.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={motivoRecogido === m}
                  onClick={() => setMotivoRecogido(m)}
                  className={`min-h-10 rounded-[10px] px-2.5 text-left text-sm font-semibold ${motivoRecogido === m ? "border-2 border-primario bg-primario-suave text-[#5b2386]" : "border border-[#e3e3e3] bg-white text-[#3f3f46]"}`}
                >
                  {m}
                </button>
              ))}
              {motivoRecogido === "Otro" && <input value={otroRecogido} onChange={(e) => setOtroRecogido(e.target.value)} maxLength={200} aria-label="Por qué no te lo entregó" className="min-h-10 rounded-[10px] border border-[#8a8a8a] px-2.5 text-sm" />}
              <span className="text-xs text-[#636363]">Atención al cliente lo contacta. A ti se te paga el cambio que entregaste.</span>
            </>
          )}
        </section>
      )}

      {juntos && (
        <section aria-label="Pedidos de esta entrega" className="flex flex-col gap-2 rounded-xl border border-[#e3e3e3] p-3">
          <span className="text-xs font-semibold text-[#3f3f46]">
            {juntos.length} pedidos, 1 envío. ¿Con qué se quedó el cliente?
          </span>
          <div className="grid grid-cols-2 gap-2">
            {(["todo", "parte"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={modo === m}
                onClick={() => elegirParte(m, [])}
                className={`min-h-12 rounded-xl px-2 text-[14px] font-semibold ${modo === m ? "border-2 border-primario bg-primario-suave text-[#5b2386]" : "border border-[#e3e3e3] bg-white text-[#3f3f46]"}`}
              >
                {m === "todo" ? "Entregué todo" : "Entregué solo una parte"}
              </button>
            ))}
          </div>
          {modo === "parte" && (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {juntos.map((p) => {
                const marcado = quedo.includes(p.ordenId);
                const resto = restos[p.ordenId] ?? { motivo: null, fecha: fechas[0]?.iso ?? "" };
                return (
                  <li key={p.ordenId} className="flex flex-col gap-1.5 rounded-[10px] border border-[#e3e3e3] p-2.5">
                    <label className="flex items-center gap-2 text-[15px] font-semibold">
                      <input type="checkbox" checked={marcado} onChange={() => elegirParte("parte", marcado ? quedo.filter((x) => x !== p.ordenId) : [...quedo, p.ordenId])} className="size-5" />
                      #{p.numero} <PastillaTienda tienda={p.tiendaTitulo} />
                      <span className="ml-auto text-sm">{p.pago === "todo" ? "pagado" : plata(p.cobrar)}</span>
                    </label>
                    {!marcado && (
                      <div className="flex flex-col gap-1.5 pl-7">
                        <span className="text-xs text-[#636363]">No se lo quedó: ¿qué dijo el cliente?</span>
                        {MOTIVOS_PARTE.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            aria-pressed={resto.motivo === m.id}
                            onClick={() => setRestos((r) => ({ ...r, [p.ordenId]: { ...resto, motivo: m.id } }))}
                            className={`flex min-h-10 flex-col items-start rounded-[10px] px-2.5 py-1.5 text-left text-sm font-semibold ${resto.motivo === m.id ? "border-2 border-primario bg-primario-suave text-[#5b2386]" : "border border-[#e3e3e3] bg-white text-[#3f3f46]"}`}
                          >
                            {m.texto}
                            <span className="text-xs font-normal text-[#636363]">{m.ayuda}</span>
                          </button>
                        ))}
                        {resto.motivo === "otro_dia" && (
                          <input
                            type="date"
                            aria-label={`Para cuándo #${p.numero}`}
                            value={resto.fecha}
                            min={fechas[0]?.iso}
                            onChange={(e) => setRestos((r) => ({ ...r, [p.ordenId]: { ...resto, fecha: e.target.value } }))}
                            className="min-h-10 rounded-[10px] border border-[#8a8a8a] px-2.5 text-sm"
                          />
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {modo === "parte" && <span className="text-xs text-[#636363]">El monto cambia solo según lo que marques. Trae lo que no se quedó y entrégalo a Despacho. Es un solo envío: se te paga una entrega.</span>}
        </section>
      )}

      {preguntaCobro && (
        <section aria-label="Cobro" className="flex flex-col gap-2 rounded-xl border border-[#e3e3e3] p-3">
          <span className="text-xs font-semibold text-[#3f3f46]">¿Le cobraste algo al cliente (el envío o la diferencia)?</span>
          <div className="grid grid-cols-2 gap-2">
            {(["si", "no"] as const).map((r) => (
              <button key={r} type="button" aria-pressed={cobro === r} onClick={() => setCobro(r)} className={`min-h-12 rounded-xl px-2 text-[14px] font-semibold ${cobro === r ? "border-2 border-primario bg-primario-suave text-[#5b2386]" : "border border-[#e3e3e3] bg-white text-[#3f3f46]"}`}>
                {r === "si" ? "Sí, le cobré" : "No le cobré nada"}
              </button>
            ))}
          </div>
        </section>
      )}

      {preguntaCobro && cobro !== "si" ? null : adelanto ? (
        <>
          <p className="m-0 rounded-xl border-2 border-primario bg-primario-suave px-3.5 py-3 text-[15px] font-semibold text-[#5b2386]">
            No cobres nada: pagó por adelantado {plata(adelanto.monto)} por {etiquetaFormaAdelanto(adelanto.forma).toLowerCase()}. El comprobante ya está en el pedido.
          </p>
          {adelanto.estado === "fin_semana" && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-[#3f3f46]">
                Foto del pago en la app del banco del cliente <span className="text-[#be123c]">*</span>
              </span>
              <span className="text-xs text-[#636363]">En su teléfono, no una captura. Si no puede mostrarlo, no entregues: reprográmalo para el lunes.</span>
              <Foto id={`banco-${pedido.itemId}`} foto={fotoBanco} alElegir={setFotoBanco} texto="Tomar foto del pago" tieneGuardadas={0} />
            </div>
          )}
        </>
      ) : pagado || sinCobro ? (
        <>
          <p className="m-0 rounded-xl border-2 border-primario bg-primario-suave px-3.5 py-3 text-[15px] font-semibold text-[#5b2386]">
            {pagado ? "No cobres nada: el cliente ya pagó este pedido." : `No cobras nada en este ${tipo!.toLowerCase()}.`}
          </p>
          <div className={esRetiro ? "hidden" : "flex flex-col gap-1.5"}>
            <span className="text-xs font-semibold text-[#3f3f46]">Foto de la entrega (opcional)</span>
            <Foto id={`comprobante-${pedido.itemId}`} foto={foto} alElegir={setFoto} texto="Tomar o elegir foto" tieneGuardadas={pedido.comprobantes} />
          </div>
        </>
      ) : (
        <>
          {pedido.prepago === "parte" && <AvisoParte />}
        {pedido.prepago === "espera" && <AvisoEspera />}
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-2 p-0 text-xs font-semibold text-[#3f3f46]">¿Cómo pagó el cliente?</legend>
            {/* Solo las formas de este pedido (28 dic 2026): Nuvo sin Yappy; MiPOS solo con punto de venta y nunca en ClickSi. */}
            <div className="grid grid-cols-2 gap-2">
              {FORMAS_PAGO.filter((f) => pedido.formas.includes(f.id)).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={forma === f.id}
                  onClick={() => setForma(f.id)}
                  className={`min-h-12 rounded-xl text-[15px] font-semibold ${forma === f.id ? "border-2 border-primario bg-primario-suave text-[#5b2386]" : "border border-[#e3e3e3] bg-white text-[#3f3f46]"}`}
                >
                  {f.nombre}
                </button>
              ))}
            </div>
          </fieldset>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-[#3f3f46]">Monto cobrado</span>
            <span className="flex min-h-12 items-center rounded-[10px] border border-[#8a8a8a] px-3 text-lg font-bold">
              $
              <input value={monto} onChange={(e) => setMonto(e.target.value)} inputMode="decimal" aria-label="Monto cobrado" className="ml-1 w-full border-0 bg-transparent text-lg font-bold outline-0" />
            </span>
            {porCobrarVisto !== null && <span className={`text-xs ${igual ? "text-[#15803d]" : "text-[#b45309]"}`}>{igual ? "Igual a lo que había que cobrar" : `Había que cobrar ${plata(porCobrarVisto)}`}</span>}
          </label>

          {forma !== "efectivo" && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-[#3f3f46]">
                Comprobante de {nombreForma} <span className="text-[#be123c]">*</span>
              </span>
              <Foto id={`comprobante-${pedido.itemId}`} foto={foto} alElegir={setFoto} texto="Tomar o elegir foto" tieneGuardadas={pedido.seccion === "entregados" ? pedido.comprobantes : 0} />
              {faltaComprobante && <span className="text-xs font-semibold text-[#be123c]">Sin la foto del comprobante no se puede confirmar.</span>}
            </div>
          )}

        </>
      )}

      {/* La propina (28 dic 2026, pedido de María José): se anota en el comentario como «$2 PROPINA», igual que en Monday, y se le paga en la semana. */}
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-[#3f3f46]">Propina que te dio el cliente (opcional)</span>
        <span className="flex min-h-11 items-center rounded-[10px] border border-[#8a8a8a] px-3 text-base font-semibold">
          $
          <input value={propina} onChange={(e) => setPropina(e.target.value)} inputMode="decimal" placeholder="0.00" aria-label="Propina" className="ml-1 w-full border-0 bg-transparent text-base font-semibold outline-0" />
        </span>
        <span className="text-xs text-[#636363]">Solo si te la dio aparte del monto del pedido. Se suma a tu pago de la semana.</span>
      </label>

      {/* El comentario (25 nov 2026: en lugar del número de comprobante, y también en efectivo). */}
      <label className="flex flex-col gap-1">
        <span className="text-xs font-semibold text-[#3f3f46]">Comentario (opcional)</span>
        <textarea rows={2} value={comentario} onChange={(e) => setComentario(e.target.value)} maxLength={500} placeholder="Ej. pagó con billete de 50, lo recibió el portero…" className="resize-none rounded-[10px] border border-[#8a8a8a] px-2.5 py-2 text-sm" />
      </label>

      <p className="m-0 rounded-[10px] bg-[#fafafa] px-2.5 py-2 text-xs text-[#636363]">
        Se guardan solas la hora {esRetiro ? "del retiro" : "de la entrega"} y tu ubicación. En Envíos Delivery el pedido pasa a{" "}
        <b>
          ENTREGADO · {tipo ?? (adelanto ? etiquetaFormaAdelanto(adelanto.forma) : pagado ? PREVIO_PAGO : FORMAS_PAGO.find((f) => f.id === forma)!.etiqueta.toUpperCase())}{sinCobro ? "" : " · PAGADO"}
        </b>{" "}
        al instante{pagado || sinCobro ? "." : <>, <b>por acreditar</b>: el dinero queda acreditado cuando Conciliación lo cruza con el banco.</>}
      </p>

      <button type="button" onClick={confirmar} disabled={enviando} className="min-h-[52px] rounded-xl bg-[#15803d] text-base font-bold text-white disabled:opacity-60">
        {enviando ? "Guardando…" : esRetiro ? "Confirmar retiro realizado" : "Confirmar entrega"}
      </button>
    </div>
  );
}

/** Hoja «No se entregó #…» (pantalla 4 del prototipo): pospuesto o fallido, motivo, fecha, comentario y evidencia. */
function HojaNoEntregado({ pedido, inicial, fechas, volver, alCerrar }: { pedido: PedidoRuta; inicial: "POSPUESTO" | "FALLIDO"; fechas: { iso: string; texto: string }[]; volver: string; alCerrar: () => void }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const { soloVista, practica } = useVistaPanel();
  const [tipo, setTipo] = useState(inicial);
  // Si viene de la llamada, el motivo ya va puesto («Pide otro día» → «Pidió otra fecha»; «No lo pidió» → «No lo quiso»).
  // «Por devolver a bodega» (antes Pospuesto) tiene sus motivos (29 dic 2026); el fallido sigue con los suyos.
  const [motivo, setMotivoCrudo] = useState<string>(pedido.llamada?.resultado === "otro_dia" ? MOTIVO_REPROGRAMO : pedido.llamada?.resultado === "no_pidio" ? "No lo quiso" : inicial === "POSPUESTO" ? MOTIVOS_DEVOLVER[0] : MOTIVOS[0]);
  const setMotivo = setMotivoCrudo;
  const [donde, setDonde] = useState("");
  const esRetiro = tipoReparto(pedido.formaPago) === "RETIRO";
  const motivos: readonly string[] = tipo === "POSPUESTO" ? MOTIVOS_DEVOLVER : esRetiro ? MOTIVOS_RETIRO : MOTIVOS;
  const motivoValido = motivos.includes(motivo) ? motivo : motivos[0];
  const [fecha, setFecha] = useState(fechas[0]?.iso ?? "");
  const [otra, setOtra] = useState(false);
  const [ninguna, setNinguna] = useState(false);
  const [comentario, setComentario] = useState("");
  const [foto, setFoto] = useState<File | null>(null);
  // La evidencia de un fallido (28 dic 2026, pedido de María José): foto en el lugar, captura de Google Maps y del chat; la de la llamada si hablaron.
  const [evidencia, setEvidencia] = useState<Record<string, File | null>>({});
  const [enviando, setEnviando] = useState(false);
  const producto = pedido.productos[0] ?? "";

  async function guardar() {
    if (soloVista) {
      mostrarToast(AVISO_VISTA);
      return alCerrar();
    }
    setEnviando(true);
    try {
      const d = new FormData();
      d.set("tipo", tipo);
      d.set("motivo", motivoValido);
      if (comentario.trim()) d.set("comentario", comentario.trim());
      if (tipo === "POSPUESTO") {
        if (motivoValido === MOTIVO_FUERA_RUTA && !donde.trim()) return mostrarToast("Escribe dónde es.", "destructive");
        d.set("fecha", motivoValido === MOTIVO_REPROGRAMO && !ninguna ? fecha : SIN_FECHA);
        if (motivoValido === MOTIVO_FUERA_RUTA) d.set("donde", donde.trim());
      }
      if (tipo === "FALLIDO") {
        const falta = EVIDENCIA_FALLIDO.find((e) => e.obligatoria && !evidencia[e.id]);
        if (falta && pedido.comprobantes < EVIDENCIA_MINIMA) return mostrarToast(`Falta la ${falta.nombre.toLowerCase()}.`, "destructive");
        const chicas = await comprimirFotos(EVIDENCIA_FALLIDO.map((e) => evidencia[e.id]).filter((f): f is File => !!f));
        if (!chicas) return mostrarToast("El celular no dejó leer una de las fotos: tómala otra vez desde aquí.", "destructive");
        for (const chica of chicas) d.append("foto", chica);
      } else if (foto) {
        const chica = await comprimirFoto(foto);
        if (chica.size > TOPE_SUBIDA) return mostrarToast("La foto pesa demasiado: toma otra o elige una más pequeña.", "destructive");
        d.append("foto", chica);
      }
      if (practica) {
        mostrarToast(AVISO_PRACTICA);
        return alCerrar();
      }
      const u = await pedirUbicacion();
      if (u) {
        d.set("lat", String(u.lat));
        d.set("lng", String(u.lng));
      }
      const r = await noEntregarPedido(pedido.itemId, d);
      if (r.error) return mostrarToast(r.error, "destructive");
      mostrarToast(tipo === "POSPUESTO" ? `#${pedido.numero}: por devolver a bodega.` : `#${pedido.numero} marcado fallido.`);
      router.push(volver);
      router.refresh();
    } catch {
      mostrarToast("No se pudo guardar: revisa la señal y vuelve a probar.", "destructive");
    } finally {
      setEnviando(false);
    }
  }

  const chip = (activo: boolean) => `min-h-[38px] rounded-full px-3 text-[13px] ${activo ? "border-2 border-primario bg-primario-suave font-semibold text-[#5b2386]" : "border border-[#e3e3e3] bg-white font-medium text-[#3f3f46]"}`;

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-center justify-between">
        <div className="flex min-w-0 flex-col">
          <b className="text-lg">{esRetiro ? "No se retiró" : "No se entregó"} #{pedido.numero}</b>
          <span className="truncate text-xs text-[#636363]">
            <PastillaTienda tienda={pedido.tienda} /> {producto}
          </span>
        </div>
        <Cerrar alCerrar={alCerrar} />
      </div>

      <div role="group" aria-label="Qué pasó" className="grid grid-cols-2 rounded-xl border border-[#e3e3e3] bg-[#fafafa] p-[3px]">
        {(["POSPUESTO", "FALLIDO"] as const).map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={tipo === t}
            onClick={() => setTipo(t)}
            className={`min-h-[42px] rounded-[9px] text-sm ${tipo === t ? "bg-white font-bold text-[#18181b] shadow-[0_1px_2px_rgba(0,0,0,0.12)]" : "bg-transparent font-semibold text-[#636363]"}`}
          >
            {t === "POSPUESTO" ? "Por devolver a bodega" : "Fallido"}
          </button>
        ))}
      </div>

      <fieldset className="m-0 border-0 p-0">
        <legend className="mb-2 p-0 text-xs font-semibold text-[#3f3f46]">Motivo</legend>
        <div className="flex flex-wrap gap-1.5">
          {motivos.map((m) => (
            <button key={m} type="button" aria-pressed={motivoValido === m} onClick={() => setMotivo(m)} className={chip(motivoValido === m)}>
              {m}
            </button>
          ))}
        </div>
      </fieldset>

      {tipo === "POSPUESTO" && motivoValido === MOTIVO_FUERA_RUTA && (
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-[#3f3f46]">
            ¿Dónde es? <span className="text-[#be123c]">*</span>
          </span>
          <input value={donde} onChange={(e) => setDonde(e.target.value)} maxLength={120} placeholder="Ej. Curundú" className="min-h-10 rounded-[10px] border border-[#8a8a8a] px-2.5 text-sm" />
        </label>
      )}

      {tipo === "POSPUESTO" && motivoValido === MOTIVO_REPROGRAMO && (
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-[#3f3f46]">¿Para qué fecha?</span>
          <span className="grid grid-cols-2 gap-1.5">
            {fechas.map((f) => (
              <button
                key={f.iso}
                type="button"
                aria-pressed={!otra && !ninguna && fecha === f.iso}
                onClick={() => {
                  setOtra(false);
                  setNinguna(false);
                  setFecha(f.iso);
                }}
                className={`min-h-10 flex-1 rounded-[10px] text-[13px] ${!otra && !ninguna && fecha === f.iso ? "border-2 border-primario bg-primario-suave font-semibold text-[#5b2386]" : "border border-[#e3e3e3] bg-white font-medium text-[#3f3f46]"}`}
              >
                {f.texto}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={otra}
              onClick={() => {
                setOtra(true);
                setNinguna(false);
              }}
              className={`min-h-10 flex-1 rounded-[10px] text-[13px] ${otra ? "border-2 border-primario bg-primario-suave font-semibold text-[#5b2386]" : "border border-[#e3e3e3] bg-white font-medium text-[#3f3f46]"}`}
            >
              Otra fecha
            </button>
            {/* «Ninguna» (25 nov 2026): no se reprograma; vuelve como devolución. */}
            <button
              type="button"
              aria-pressed={ninguna}
              onClick={() => {
                setNinguna(true);
                setOtra(false);
              }}
              className={`min-h-10 flex-1 rounded-[10px] text-[13px] ${ninguna ? "border-2 border-primario bg-primario-suave font-semibold text-[#5b2386]" : "border border-[#e3e3e3] bg-white font-medium text-[#3f3f46]"}`}
            >
              Ninguna
            </button>
          </span>
          {otra && <input type="date" aria-label="Otra fecha" value={fecha} min={fechas[0]?.iso} onChange={(e) => setFecha(e.target.value)} className="min-h-10 rounded-[10px] border border-[#8a8a8a] px-2.5 text-sm" />}
        </div>
      )}

      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-[#3f3f46]">Comentario</span>
        <textarea rows={2} value={comentario} onChange={(e) => setComentario(e.target.value)} maxLength={500} placeholder={motivo} className="resize-none rounded-[10px] border border-[#8a8a8a] px-2.5 py-2 text-sm" />
      </label>

      {tipo === "FALLIDO" ? (
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-semibold">Evidencia del fallido</span>
          {EVIDENCIA_FALLIDO.map((e) => (
            <div key={e.id} className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-[#3f3f46]">
                {e.nombre} {e.obligatoria ? <span className="text-[#be123c]">*</span> : <span className="font-medium text-[#636363]">(si hablaron)</span>}
              </span>
              <Foto id={`evidencia-${e.id}-${pedido.itemId}`} foto={evidencia[e.id] ?? null} alElegir={(f) => setEvidencia((x) => ({ ...x, [e.id]: f }))} texto={e.boton} tieneGuardadas={0} />
            </div>
          ))}
          <span className="text-xs text-[#636363]">
            Un fallido se te paga solo con la evidencia y cuando Despacho lo aprueba. Si te encontraste con el cliente, la foto lleva al cliente con el pedido abierto.
          </span>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold">
            Foto <span className="font-medium text-[#636363]">(opcional)</span>
          </span>
          <Foto id={`evidencia-${pedido.itemId}`} foto={foto} alElegir={setFoto} texto="Tomar o elegir foto" tieneGuardadas={pedido.comprobantes} />
          <span className="text-xs text-[#636363]">Por devolver a bodega no se paga. {esRetiro ? "El retiro queda para otro día." : "Trae el paquete a Despacho al rendir cuentas."}</span>
        </div>
      )}

      <p className="m-0 rounded-[10px] bg-[#fafafa] px-2.5 py-2 text-xs text-[#636363]">
        {tipo === "POSPUESTO"
          ? motivoValido !== MOTIVO_REPROGRAMO || ninguna
            ? `Queda en Envíos Delivery con tu motivo, sin fecha nueva: el pedido vuelve como devolución. Atención al cliente de ${pedido.tiendaTitulo} lo ve ahí.`
            : `Queda en Envíos Delivery con tu motivo, para que Atención al cliente de ${pedido.tiendaTitulo} hable con el cliente. El pedido pasa al día que elegiste.`
          : `Queda en Envíos Delivery con tu motivo y la evidencia, para que Atención al cliente de ${pedido.tiendaTitulo} hable con el cliente.`}
      </p>

      <button type="button" onClick={guardar} disabled={enviando} className="min-h-[52px] rounded-xl bg-primario text-base font-bold text-white disabled:opacity-60">
        {enviando ? "Guardando…" : tipo === "POSPUESTO" ? "Guardar por devolver" : "Guardar fallido"}
      </button>
    </div>
  );
}

/** Las tiendas a las que se les cobra en esta entrega («KENKU», o «KENKU,NUVO» si lleva pedidos de las dos), para que «Cómo pagar» muestre solo esas. */
function tiendasDelCobro(pedido: PedidoRuta): string {
  const porCobrar = (pedido.pedidosEntrega ?? []).filter((p) => p.pago !== "todo").map((p) => p.tiendaTitulo.toUpperCase());
  return [...new Set(porCobrar.length ? porCobrar : [pedido.tiendaTitulo.toUpperCase()])].join(",");
}

/** La ficha del pedido (pantalla 2 del prototipo) con sus dos hojas. */
export function FichaPedidoRepartidor({
  pedido,
  fechas,
  volver,
  seMarca,
  delivery,
  marcar = null,
  adelantoActivo = false,
  finDeSemana = false,
}: {
  pedido: PedidoRuta;
  fechas: { iso: string; texto: string }[];
  volver: string;
  seMarca: boolean;
  /** El nombre del delivery, para el guion de la llamada y el WhatsApp. */
  delivery: string;
  /** Viene de la llamada («Pide otro día» / «No lo pidió»): abre esa hoja de una vez. */
  marcar?: "POSPUESTO" | "FALLIDO" | null;
  /** «El cliente pagó por adelantado» (31 dic 2026): si le sale el botón (interruptor en Cuentas de repartidores) y si hoy es fin de semana en Panamá. */
  adelantoActivo?: boolean;
  finDeSemana?: boolean;
}) {
  const [hoja, setHoja] = useState<null | "entregado" | "precio" | "adelanto" | "POSPUESTO" | "FALLIDO">(seMarca && pedido.seccion === "ruta" ? marcar : null);
  const [llamando, setLlamando] = useState(false);
  const { soloVista, base } = useVistaPanel();
  const tel = telefonoLimpio(pedido.cliente?.telefono);
  const mapa = enlaceMapa(pedido.cliente?.direccion, pedido.cliente?.corregimiento);
  const cobrar = pedido.porCobrar ?? 0;
  const pagado = pedido.prepago === "todo";
  const tipo = tipoReparto(pedido.formaPago);
  // El aviso del cambio o retiro sale encima apenas abre la ficha (31 dic 2026, pedido de María José).
  const [aviso, setAviso] = useState(!!tipo && pedido.seccion === "ruta" && !marcar);
  const seccion = "text-[11px] font-semibold tracking-[0.04em] text-[#636363]";
  const { mostrarToast } = useToast();
  // Con un pago por adelantado esperando (o que no cayó) no se entrega: el botón lo dice en lugar de abrir la hoja.
  const frenoAdelanto = pedido.seccion === "ruta" && pedido.adelanto ? bloqueoAdelanto(pedido.adelanto.estado === "fin_semana" ? "confirmado" : pedido.adelanto.estado, true) : null;
  const puedeAdelanto = adelantoActivo && seMarca && pedido.seccion === "ruta" && !pagado && !tipo && cobrar > 0 && pedido.prepago !== "espera" && pedido.precio?.estado !== "pendiente" && (!pedido.adelanto || pedido.adelanto.estado === "no_cayo");

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center gap-2.5 border-b border-[#e3e3e3] bg-white px-4 py-3.5">
        <Link href={volver} aria-label="Volver a mi ruta" className="flex h-10 w-10 items-center justify-center rounded-[10px] text-[#18181b]">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </Link>
        <div className="flex flex-1 flex-col">
          <b className="text-[17px]">#{pedido.numero}</b>
          <span className="flex items-center gap-1.5 text-xs text-[#636363]">
            <PastillaTienda tienda={pedido.tienda} /> {textoEstado(pedido.estado, tipo)}
          </span>
        </div>
        <PastillaEstado estado={pedido.estado} formaPago={pedido.formaPago} />
      </header>

      <div className="flex flex-1 flex-col gap-3 p-3.5">
        {/* Un reparto de Cambios y reembolsos (28 dic 2026): qué hay que retirar o entregar, siempre a la vista y en rojo. */}
        {tipo && <AvisoReparto pedido={pedido} tipo={tipo} />}

        <section className="flex items-center justify-between rounded-2xl bg-primario px-4 py-3.5 text-white">
          <div className="flex flex-col gap-0.5">
            <span className="text-xs opacity-90">{pagado ? "Ya está pagado" : pedido.seccion === "entregados" ? "Cobrado" : tipo ? "Cobrar al cliente" : "Cobrar al entregar"}</span>
            <b className="text-[28px] leading-tight">{pagado ? "No cobrar" : tipo && pedido.seccion !== "entregados" && pedido.porCobrar === null ? "Sin monto" : plata(pedido.seccion === "entregados" ? (pedido.cobrado ?? cobrar) : cobrar)}</b>
          </div>
          <span className="text-right text-xs opacity-95">
            {pagado ? (
              <>
                El cliente pagó
                <br />
                por adelantado
              </>
            ) : pedido.seccion === "entregados" && pedido.formaPago ? (
              pedido.formaPago
            ) : tipo ? (
              <>
                {{ RETIRO: "Retiro", CAMBIO: "Cambio", COMPLEMENTO: "Complemento" }[tipo]}
                {cobrar > 0 && (
                  <>
                    <br />
                    {formasEnTexto(pedido.formas)}
                  </>
                )}
              </>
            ) : (
              <>
                Contra entrega
                <br />
                {formasEnTexto(pedido.formas)}
              </>
            )}
          </span>
        </section>

        {pedido.prepago === "parte" && <AvisoParte />}
        {pedido.prepago === "espera" && <AvisoEspera />}

        {/* «El cliente pagó por adelantado» (31 dic 2026): cómo va, o el botón para avisarlo (apagado hasta encenderlo en Cuentas de repartidores). */}
        {pedido.adelanto && pedido.seccion === "ruta" && <EstadoAdelanto adelanto={pedido.adelanto} />}
        {puedeAdelanto && (
          <div className="flex flex-col gap-1">
            <button type="button" onClick={() => setHoja("adelanto")} className="flex min-h-11 items-center justify-center rounded-[10px] border border-primario bg-white text-sm font-semibold text-[#5b2386]">
              El cliente pagó por adelantado
            </button>
            <span className="px-1 text-xs text-[#636363]">Si te mandó el comprobante antes de la entrega. Ya no lo mandes al grupo: va directo a Conciliación.</span>
          </div>
        )}

        {/* «El cliente dice otro precio» (29 dic 2026, App 5): cómo va la revisión, o el botón para pedirla. El monto lo aprueba atención al cliente. */}
        {pedido.precio && pedido.seccion === "ruta" && <EstadoPrecio precio={pedido.precio} tienda={pedido.tiendaTitulo} />}
        {seMarca && pedido.seccion === "ruta" && !pagado && !tipo && cobrar > 0 && pedido.precio?.estado !== "pendiente" && (
          <div className="flex flex-col gap-1">
            <button type="button" onClick={() => setHoja("precio")} className="flex min-h-11 items-center justify-center rounded-[10px] border border-[#8a4b08] bg-white text-sm font-semibold text-[#8a4b08]">
              El cliente dice otro precio
            </button>
            <span className="px-1 text-xs text-[#636363]">Solo si el cliente te muestra en el chat un precio menor. Toma la foto del chat y espera la respuesta antes de cobrar.</span>
          </div>
        )}

        {/* «Cómo pagar» de la tienda del pedido (28 dic 2026, pedido de María José): el QR de Yappy y la cuenta, para mostrárselos al cliente. */}
        {!pagado && pedido.seccion !== "entregados" && !(tipo && pedido.porCobrar === 0) && (
          <Link
            href={`${base}/como-pagar?${pedido.grupoPago ? `g=${pedido.grupoPago}&t=${encodeURIComponent(tiendasDelCobro(pedido))}&` : ""}volver=${encodeURIComponent(`${base}/pedido/${pedido.itemId}`)}`}
            className="flex min-h-11 items-center justify-center gap-2 rounded-[10px] border border-primario bg-white text-sm font-bold text-[#5b2386] no-underline"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="3" width="7" height="7" rx="1" />
              <rect x="3" y="14" width="7" height="7" rx="1" />
              <path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3" />
            </svg>
            Cómo pagar · muéstraselo al cliente
          </Link>
        )}

        <section className="flex flex-col gap-2.5 rounded-[14px] border border-[#e3e3e3] bg-white px-3.5 py-3">
          <div className="flex flex-col gap-0.5">
            <span className={seccion}>CLIENTE</span>
            <span className="text-[15px] font-semibold">{pedido.cliente?.nombre?.trim() || "Sin nombre en el pedido"}</span>
            <span className="text-[13px] text-[#3f3f46]">{pedido.cliente?.telefono ? (soloVista && tel ? `Tel. ${tel.corto.replace("tel. ", "")}` : `Tel. ${pedido.cliente.telefono}`) : "Sin teléfono"}</span>
          </div>
          {pedido.llamada && (
            <span className="text-xs text-[#636363]">
              Llamada: {textoLlamada(pedido.llamada)}
              {pedido.llamada.veces > 1 ? ` (${pedido.llamada.veces} llamadas)` : ""}
            </span>
          )}
          {tel && (
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setLlamando(true)} className="col-span-2 flex min-h-12 items-center justify-center rounded-[10px] bg-primario text-[15px] font-bold text-white">
                Llamar
              </button>
              {/* El WhatsApp de contacto con la plantilla de la tienda (30 dic 2026, pedido de María José): abre el chat y lo manda el delivery. */}
              <EnlaceCliente
                href={conTexto(tel.wa, pedido.mensaje)}
                nueva
                className="flex min-h-11 items-center justify-center rounded-[10px] border border-[#dcc6f3] bg-primario-suave text-sm font-semibold text-[#5b2386] no-underline"
              >
                WhatsApp
              </EnlaceCliente>
              {/* «Voy en camino» (4 dic 2026): el WhatsApp ya escrito, desde el WhatsApp del delivery. */}
              <EnlaceCliente
                href={conTexto(tel.wa, mensajeEnCamino({ cliente: pedido.cliente?.nombre, delivery, tienda: pedido.tiendaTitulo, lineas: pedido.lineas, cobrar: pedido.porCobrar, numero: pedido.numero }))}
                nueva
                className="flex min-h-11 items-center justify-center rounded-[10px] border border-[#dcc6f3] bg-primario-suave text-sm font-semibold text-[#5b2386] no-underline"
              >
                Voy en camino
              </EnlaceCliente>
            </div>
          )}
          <div className="h-px bg-[#e3e3e3]" />
          <div className="flex flex-col gap-0.5">
            <span className={seccion}>ZONA</span>
            <span className="text-sm">{[pedido.cliente?.corregimiento?.trim(), pedido.zona].filter(Boolean).join(" · ") || "Sin zona en el pedido"}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className={seccion}>DIRECCIÓN</span>
            <span className="text-sm">{pedido.cliente?.direccion?.trim() || "Sin dirección en el pedido"}</span>
          </div>
          {mapa && (
            <a href={mapa} target="_blank" rel="noreferrer" className="flex min-h-11 items-center justify-center rounded-[10px] border border-[#e3e3e3] bg-white text-sm font-semibold text-[#18181b] no-underline">
              Abrir en Google Maps o Waze
            </a>
          )}
        </section>

        {/* La foto y las unidades de cada producto (4 dic 2026, pantalla 10 del prototipo): el delivery revisa que lleva lo correcto. */}
        <section className="flex flex-col gap-2.5 rounded-[14px] border border-[#e3e3e3] bg-white px-3.5 py-3">
          <span className={seccion}>{tipo === "RETIRO" ? "EL PEDIDO DEL CLIENTE" : "LLEVAS"}{pedido.pedidosEntrega ? ` · ${pedido.pedidosEntrega.length} PEDIDOS EN ESTA ENTREGA` : ""}</span>
          {/* Una entrega con varios pedidos (28 dic 2026): cada pedido con su tienda, lo que se cobra y sus productos. */}
          {pedido.pedidosEntrega ? (
            pedido.pedidosEntrega.map((p) => (
              <div key={p.numero} className="flex flex-col gap-2 rounded-xl border border-[#dcc6f3] px-3 py-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <b className="text-sm">
                    #{p.numero} <PastillaTienda tienda={p.tiendaTitulo} />
                  </b>
                  <span className="text-sm font-bold text-[#5b2386]">{p.pago === "todo" ? "Ya pagado" : p.pago === "espera" ? "Pago en espera" : p.cobrar !== null ? `Cobrar ${plata(p.cobrar)}` : "Sin monto"}</span>
                </div>
                {p.lineas.length ? (
                  p.lineas.map((l, i) => (
                    <div key={i} className="flex items-center gap-3">
                      <FotoProducto src={l.foto} alt={l.nombre} tamano={56} />
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-sm leading-snug font-semibold">{l.nombre}</span>
                        <span className="text-[13px] text-[#3f3f46]">
                          <b className="text-lg text-[#5b2386]">{l.cantidad}</b> unidad{l.cantidad === 1 ? "" : "es"}
                        </span>
                      </div>
                    </div>
                  ))
                ) : (
                  <span className="text-sm text-[#636363]">Sin el detalle de productos en el sistema.</span>
                )}
              </div>
            ))
          ) : pedido.lineas.length ? (
            pedido.lineas.map((l, i) => (
              <div key={i} className="flex items-center gap-3">
                <FotoProducto src={l.foto} alt={l.nombre} tamano={pedido.lineas.length > 1 ? 64 : 88} />
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm leading-snug font-semibold">{l.nombre}</span>
                  <span className="text-[13px] text-[#3f3f46]">
                    <b className="text-lg text-[#5b2386]">{l.cantidad}</b> unidad{l.cantidad === 1 ? "" : "es"}
                  </span>
                </div>
              </div>
            ))
          ) : (
            <span className="text-sm text-[#636363]">El pedido no tiene el detalle de productos en el sistema.</span>
          )}
          <span className="text-xs text-[#636363]">
            {tipo === "RETIRO"
              ? "Retira lo que dice el aviso rojo y tómale la foto."
              : pedido.pedidosEntrega
              ? "Son varios pedidos: entrega todo y cobra el total."
              : pedido.lineas.reduce((t, l) => t + l.cantidad, 0) > 1
                ? "Revisa que vayan todas las unidades en la bolsa."
                : "Revisa que sea este producto antes de entregar."}
          </span>
        </section>

        {/* La nota del pedido en Shopify: indicaciones del cliente o lo que anotan los asesores (25 nov 2026). */}
        {pedido.cliente?.notas?.trim() && (
          <section className="flex flex-col gap-0.5 rounded-[14px] border border-[#dcc6f3] bg-primario-suave px-3.5 py-2.5">
            <span className="text-[11px] font-semibold tracking-[0.04em] text-[#5b2386]">NOTAS DEL PEDIDO (SHOPIFY)</span>
            <span className="text-[13px] whitespace-pre-line text-[#3f3f46]">{pedido.cliente.notas}</span>
          </section>
        )}

        {pedido.notaEquipo && (
          <section className="flex flex-col gap-0.5 rounded-[14px] border border-[#f4d58a] bg-[#fef3c7] px-3.5 py-2.5">
            <span className="text-[11px] font-semibold tracking-[0.04em] text-[#8a4b08]">NOTA DE ATENCIÓN AL CLIENTE</span>
            <span className="text-[13px] text-[#3f3f46]">{pedido.notaEquipo}</span>
          </section>
        )}

        {/* La revisión del fallido (28 dic 2026): se paga solo aprobado por Despacho. */}
        {pedido.revisionFallido && (
          <section
            className={`flex flex-col gap-0.5 rounded-[14px] border px-3.5 py-2.5 text-[13px] ${pedido.revisionFallido.revision === "aprobado" ? "border-[#bbe5c8] bg-[#dcfce7] text-[#15803d]" : pedido.revisionFallido.revision === "rechazado" ? "border-[#f3b4c2] bg-[#ffe4e6] text-[#be123c]" : "border-[#f4d58a] bg-[#fef3c7] text-[#8a4b08]"}`}
          >
            <b>
              {pedido.revisionFallido.revision === "aprobado"
                ? "Fallido aprobado: se te paga."
                : pedido.revisionFallido.revision === "rechazado"
                  ? "Fallido no aprobado: no se paga."
                  : "Fallido por aprobar: Despacho revisa tu evidencia."}
            </b>
            {pedido.revisionFallido.revision === "rechazado" && pedido.revisionFallido.motivo && <span>Motivo: {pedido.revisionFallido.motivo}</span>}
            {pedido.revisionFallido.por && <span className="text-xs opacity-80">Lo revisó {pedido.revisionFallido.por}.</span>}
          </section>
        )}

        {pedido.comentario && pedido.seccion !== "ruta" && !tipo && (
          <section className="flex flex-col gap-0.5 rounded-[14px] border border-[#e3e3e3] bg-white px-3.5 py-2.5">
            <span className={seccion}>LO QUE ANOTASTE</span>
            <span className="text-[13px] text-[#3f3f46]">{pedido.comentario}</span>
          </section>
        )}
      </div>

      {!seMarca && (
        <p className="sticky bottom-0 m-0 border-t border-[#e3e3e3] bg-[#fef3c7] px-4 py-3 text-center text-[13px] text-[#8a4b08]">Este día ya no se puede marcar desde el panel: solo se ve. Si falta algo, avísale a Soporte.</p>
      )}
      <div className={`sticky bottom-0 grid grid-cols-2 gap-2 border-t border-[#e3e3e3] bg-white px-3.5 pt-3 pb-4 ${seMarca ? "" : "hidden"}`}>
        <button type="button" onClick={() => (frenoAdelanto ? mostrarToast(frenoAdelanto, "destructive") : setHoja("entregado"))} className="col-span-2 flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-[#15803d] text-base font-bold text-white">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12l5 5L20 7" />
          </svg>
          {tipo === "RETIRO" ? "Retiro realizado" : "Entregado"}
        </button>
        <button type="button" onClick={() => setHoja("POSPUESTO")} className="min-h-[48px] rounded-xl bg-[#b45309] text-sm font-bold text-white">
          Por devolver a bodega
          {tipo === "RETIRO" && <span className="block text-[11px] font-medium">se pospone</span>}
        </button>
        <button type="button" onClick={() => setHoja("FALLIDO")} className="min-h-[48px] rounded-xl bg-[#be123c] text-sm font-bold text-white">
          Fallido
          {tipo === "RETIRO" && <span className="block text-[11px] font-medium">el cliente no lo entregó</span>}
        </button>
      </div>

      {llamando && (
        <HojaLlamada
          pedido={pedido}
          delivery={delivery}
          ficha=""
          alCerrar={() => setLlamando(false)}
          alMarcar={(tipo) => {
            setLlamando(false);
            if (seMarca && pedido.seccion === "ruta") setHoja(tipo);
          }}
        />
      )}
      {aviso && tipo && !hoja && (
        <div role="dialog" aria-modal="true" aria-label={`Es un ${tipo.toLowerCase()}`} className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(24,24,27,0.6)] p-5">
          <div className="flex w-full max-w-[390px] flex-col gap-3 rounded-[18px] bg-white p-3">
            <AvisoReparto pedido={pedido} tipo={tipo} />
            <button type="button" autoFocus onClick={() => setAviso(false)} className="min-h-[50px] rounded-xl border-2 border-[#be123c] bg-white text-base font-bold text-[#be123c]">
              Entendido
            </button>
          </div>
        </div>
      )}
      {hoja && (
        <div role="dialog" aria-modal="true" aria-label={hoja === "entregado" ? "Marcar entregado" : hoja === "precio" ? "El cliente dice otro precio" : hoja === "adelanto" ? "El cliente pagó por adelantado" : "No se entregó"} className="fixed inset-0 z-50 flex justify-center bg-[rgba(24,24,27,0.45)]">
          <div className="mt-auto flex max-h-[92dvh] w-full max-w-[430px] flex-col gap-3.5 overflow-y-auto rounded-t-[22px] bg-white px-[18px] pt-2.5 pb-[18px]">
            <div className="h-[5px] w-11 self-center rounded-full bg-[#d4d4d8]" />
            {hoja === "entregado" ? (
              <HojaEntregado pedido={pedido} fechas={fechas} volver={volver} alCerrar={() => setHoja(null)} />
            ) : hoja === "precio" ? (
              <HojaOtroPrecio pedido={pedido} alCerrar={() => setHoja(null)} />
            ) : hoja === "adelanto" ? (
              <HojaAdelanto pedido={pedido} finDeSemana={finDeSemana} alCerrar={() => setHoja(null)} />
            ) : (
              <HojaNoEntregado key={hoja} pedido={pedido} inicial={hoja} fechas={fechas} volver={volver} alCerrar={() => setHoja(null)} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
