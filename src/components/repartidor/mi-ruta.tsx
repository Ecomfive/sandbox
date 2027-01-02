"use client";

import Link from "next/link";
import { useState } from "react";
import type { PedidoRuta } from "@/lib/despacho/datos-repartidor";
import { conTexto, enlaceRuta, grupoRuta, ordenarRuta, textoLlamada } from "@/lib/despacho/llamadas";
import { plata, tipoReparto, type ResumenCierre, type Seccion } from "@/lib/despacho/panel-repartidor";
import { coincideBusqueda } from "@/lib/despacho/buscar-pedido";
import { agruparPorTienda } from "@/lib/despacho/tiendas-app";
import { ActualizarRuta } from "./actualizar-ruta";
import type { FichaCuenta } from "@/lib/despacho/fichas-cuenta";
import { FichasCarga } from "./fichas";
import { HojaLlamada } from "./hoja-llamada";
import { AvisosRepartidor } from "./avisos";
import type { AvisoRepartidor } from "@/lib/despacho/avisos-repartidor-servidor";
import { EnlaceCliente, useVistaPanel } from "./vista";
import { EstadoConexion, NavRepartidor, PastillaAdelanto, PastillaEstado, PastillaPrecio, PastillaReparto, PastillaTienda, SelectorDia, consultaDia, enlaceMapa, telefonoLimpio } from "./piezas";

/**
 * «Mi ruta de hoy» (pantalla 1 del prototipo aprobado): el avance del día, los contadores, lo cobrado (el efectivo por tienda) y los pedidos en tres
 * pestañas: en ruta, entregados y no entregados. Cada pedido abre su ficha; Mapa va directo y Llamar abre el guion de la llamada.
 * Desde el 4 dic 2026 (pantallas 7 a 9 del prototipo), «En ruta» va en el orden de las llamadas: primero los que esperan (numerados, con la ruta en
 * Google Maps), luego los que no contestaron y los que falta llamar.
 * Desde el 31 dic 2026 (pedido de María José) los pedidos salen juntos por tienda (primero Oferfy, luego Kenku, Nuvo y ClickSi) y, dentro de cada una, en ese
 * orden. El número y el mapa siguen el orden de las paradas del día, que mezcla las tiendas.
 */
export function MiRuta({
  nombre,
  dia,
  hoy,
  diaTexto,
  seMarca,
  pedidos,
  resumen,
  avisos = [],
  fichas = [],
  ficha = null,
}: {
  nombre: string;
  dia: string;
  hoy: string;
  diaTexto: string;
  /** Si ese día todavía se puede marcar (hoy y los dos anteriores, dentro de la semana). */
  seMarca: boolean;
  pedidos: PedidoRuta[];
  resumen: ResumenCierre;
  /** Los avisos de atención al cliente sin «Entendido» (App 7). */
  avisos?: AvisoRepartidor[];
  /** Sus cargas del día si tiene varias (Deimibel: Ciudad y Zona 5) y la que se mira: los pedidos y el resumen son solo de esa. */
  fichas?: FichaCuenta[];
  ficha?: FichaCuenta | null;
}) {
  const { base } = useVistaPanel();
  const consulta = consultaDia(dia, hoy, ficha?.courier);
  const [pestana, setPestana] = useState<Seccion>("ruta");
  const [llamando, setLlamando] = useState<string | null>(null);
  // Buscador (29 dic 2026): con texto busca en todos los pedidos del día (en ruta, entregados y no entregados), no solo en la pestaña abierta.
  const [busqueda, setBusqueda] = useState("");
  const buscando = busqueda.trim().length > 0;
  const cerrados = resumen.pedidos - resumen.enRuta;
  const avance = resumen.pedidos ? Math.round((cerrados / resumen.pedidos) * 100) : 0;
  const faltaCobrar = pedidos.filter((p) => p.seccion === "ruta").reduce((t, p) => t + (p.porCobrar ?? 0), 0);
  const cuenta = (s: Seccion) => pedidos.filter((p) => p.seccion === s).length;
  const enRuta = ordenarRuta(pedidos.filter((p) => p.seccion === "ruta").map((p) => ({ ...p, corregimiento: p.cliente?.corregimiento ?? null })));
  const lista = buscando ? [...enRuta, ...pedidos.filter((p) => p.seccion !== "ruta")].filter((p) => coincideBusqueda(p, busqueda)) : pestana === "ruta" ? enRuta : pedidos.filter((p) => p.seccion === pestana);
  const esperan = enRuta.filter((p) => grupoRuta(p.llamada) === "espera");
  const ruta = enlaceRuta(esperan.map((p) => ({ direccion: p.cliente?.direccion ?? null, corregimiento: p.cliente?.corregimiento ?? null })));
  const llamados = enRuta.filter((p) => p.llamada).length;
  const elegido = pedidos.find((p) => p.itemId === llamando) ?? null;
  // Naranja como «Recolectado» en Monday, verde y gris (31 dic 2026, pedido de María José).
  const pestanas: { id: Seccion; texto: string; color: string }[] = [
    { id: "ruta", texto: `En ruta ${cuenta("ruta")}`, color: "bg-[#ff6d3b] text-[#18181b]" },
    { id: "entregados", texto: `Entregados ${cuenta("entregados")}`, color: "bg-[#15803d] text-white" },
    { id: "no", texto: `No entregados ${cuenta("no")}`, color: "bg-[#6b7280] text-white" },
  ];

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex flex-col gap-3 bg-primario px-[18px] pt-[18px] pb-4 text-white">
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <span className="text-[13px] opacity-90">{diaTexto} · {ficha?.titulo ?? "Ciudad"}</span>
            <span className="text-xl font-bold">Hola, {nombre}</span>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <EstadoConexion />
            <ActualizarRuta enPausa={buscando || !!llamando} />
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="flex justify-between text-[13px]">
            <span>
              {cerrados} de {resumen.pedidos} pedidos cerrados
            </span>
            <b>{avance} %</b>
          </div>
          <div className="h-2 rounded-full bg-white/25">
            <div className="h-2 rounded-full bg-white" style={{ width: `${avance}%` }} />
          </div>
        </div>
      </header>

      <div className="flex flex-col gap-3 px-3.5 pt-3.5">
        {avisos.length > 0 && <AvisosRepartidor avisos={avisos} />}
        <FichasCarga fichas={fichas} actual={ficha?.courier ?? null} dia={dia} hoy={hoy} />
        <SelectorDia dia={dia} hoy={hoy} ficha={ficha?.courier} />
        {!seMarca && <p className="m-0 rounded-[10px] bg-[#fef3c7] px-3 py-2 text-xs text-[#8a4b08]">Este día ya no se puede marcar desde el panel: solo se ve. Si falta algo, avísale a Soporte.</p>}
        <div className="grid grid-cols-4 gap-2">
          {[
            { n: resumen.enRuta, t: "En ruta" },
            { n: resumen.entregados, t: "Entregados" },
            { n: resumen.pospuestos, t: "Por devolver" },
            { n: resumen.fallidos, t: "Fallidos" },
          ].map((c) => (
            <div key={c.t} className="flex flex-col items-center gap-0.5 rounded-xl border border-[#e3e3e3] bg-white px-1.5 py-2">
              <span className="text-xl font-bold">{c.n}</span>
              <span className="text-[11px] text-[#636363]">{c.t}</span>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-1.5 rounded-[14px] border border-[#dcc6f3] bg-primario-suave px-3.5 py-3">
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] text-[#5b2386]">Efectivo en mano</span>
            <b className="text-[15px]">{plata(resumen.efectivoTotal)}</b>
            {resumen.efectivo.map((e) => (
              <span key={e.tienda} className="flex flex-wrap items-center gap-1 text-[11px] font-semibold text-[#18181b]">
                <PastillaTienda tienda={e.tienda} /> {e.monto.toFixed(2)}
              </span>
            ))}
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] text-[#5b2386]">Yappy, tarjeta y transf.</span>
            <b className="text-[15px]">{plata(resumen.digitalesTotal)}</b>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] text-[#5b2386]">Falta cobrar</span>
            <b className="text-[15px]">{plata(faltaCobrar)}</b>
          </div>
        </div>

        {/* «Planear mi día» (4 dic 2026): llamar a todos antes de salir. Solo hoy y con pedidos en ruta. */}
        {dia === hoy && enRuta.length > 0 && (
          <Link href={`${base}/llamadas${consulta}`} className="flex min-h-12 items-center justify-between gap-2 rounded-[14px] border border-primario bg-white px-3.5 py-2 text-[#18181b] no-underline">
            <span className="flex flex-col">
              <b className="text-sm text-[#5b2386]">Planear mi día</b>
              <span className="text-xs text-[#636363]">
                {llamados < enRuta.length ? `Llamaste a ${llamados} de ${enRuta.length}: llama a tus clientes antes de salir` : `Llamaste a todos · ${esperan.length} te esperan`}
              </span>
            </span>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--marca-violeta)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 18l6-6-6-6" />
            </svg>
          </Link>
        )}

        <nav aria-label="Pedidos" className="flex gap-2 overflow-x-auto p-1">
          {pestanas.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={!buscando && pestana === p.id}
              onClick={() => {
                setPestana(p.id);
                setBusqueda("");
              }}
              className={`min-h-9 flex-1 shrink-0 rounded-full px-2.5 text-[13px] font-bold whitespace-nowrap ${p.color} ${!buscando && pestana === p.id ? "ring-2 ring-[#18181b] ring-offset-2" : ""}`}
            >
              {p.texto}
            </button>
          ))}
        </nav>
        <div className="relative">
          <label htmlFor="buscar-pedido" className="sr-only">
            Buscar un pedido
          </label>
          <svg className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--marca-violeta)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
          <input
            id="buscar-pedido"
            type="text"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar: número, producto, cliente, zona o teléfono"
            className="min-h-10 w-full rounded-xl border border-[#dcc6f3] bg-white pr-9 pl-9 text-[14px] text-[#18181b] outline-none placeholder:text-[#9b9b9b] focus:border-primario"
          />
          {buscando && (
            <button type="button" onClick={() => setBusqueda("")} aria-label="Borrar la búsqueda" className="absolute top-1/2 right-1.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-[#636363]">
              ×
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-2 px-3.5 pt-2.5 pb-4">
        {buscando && (
          <p className="m-0 text-xs text-[#636363]" aria-live="polite">
            {lista.length === 0 ? "Ningún pedido del día coincide con la búsqueda." : `${lista.length} pedido${lista.length === 1 ? "" : "s"} del día (en ruta, entregados y no entregados).`}
          </p>
        )}
        {!buscando && lista.length === 0 && (
          <p className="m-0 rounded-[14px] border border-dashed border-[#dcc6f3] bg-white px-4 py-6 text-center text-sm text-[#636363]">
            {pestana === "ruta" ? (resumen.pedidos ? "No te quedan pedidos en ruta." : dia === hoy ? "Todavía no tienes pedidos asignados hoy." : "Ese día no tuviste pedidos.") : "Nada por aquí todavía."}
          </p>
        )}
        {!buscando && pestana === "ruta" && ruta && (
          <a href={ruta.url} target="_blank" rel="noreferrer" className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#dcc6f3] bg-primario-suave text-sm font-bold text-[#5b2386] no-underline">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2z" />
              <path d="M9 4v14M15 6v14" />
            </svg>
            Abrir la ruta en Google Maps ({ruta.paradas} parada{ruta.paradas === 1 ? "" : "s"}
            {ruta.quedan ? `; faltan ${ruta.quedan}` : ""})
          </a>
        )}
        {agruparPorTienda(lista).map((g) => (
          <section key={g.tienda} aria-label={g.tienda || "Sin tienda"} className="flex flex-col gap-2">
            <h2 className="m-0 flex items-center gap-2 pt-1 text-xs font-semibold text-[#3f3f46]">
              <PastillaTienda tienda={g.tienda} /> {g.pedidos.length} pedido{g.pedidos.length === 1 ? "" : "s"}
            </h2>
            {g.pedidos.map((p) => {
          const tel = telefonoLimpio(p.cliente?.telefono);
          const orden = !buscando && pestana === "ruta" && grupoRuta(p.llamada) === "espera" ? esperan.findIndex((x) => x.itemId === p.itemId) + 1 : 0;
          const mapa = enlaceMapa(p.cliente?.direccion, p.cliente?.corregimiento);
          const monto = p.seccion === "entregados" ? (p.cobrado ?? p.porCobrar) : p.porCobrar;
          return (
            <div key={p.itemId} className="flex flex-col gap-1.5 rounded-[14px] border border-[#e3e3e3] bg-white px-3 py-2.5">
              <Link href={`${base}/pedido/${p.itemId}${consulta}`} className="flex flex-col gap-1.5 text-[#18181b] no-underline">
                <span className="flex items-center justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    {orden > 0 && <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primario text-xs font-bold text-white">{orden}</span>}
                    <b className="text-[15px]">#{p.numero}</b>
                    <PastillaTienda tienda={p.tienda} />
                    <PastillaReparto formaPago={p.formaPago} />
                    {fichas.length > 1 && ficha && <span className="rounded-full border border-[#dcc6f3] px-2 py-px text-[11px] font-semibold text-[#5b2386]">{ficha.titulo}</span>}
                    {p.seccion !== "ruta" && <PastillaEstado estado={p.estado} formaPago={p.formaPago} />}
                  </span>
                  <b className="text-[15px]">{p.prepago === "espera" ? "No entregar" : p.prepago === "todo" ? "No cobrar" : p.seccion === "ruta" && p.porCobrar === null && tipoReparto(p.formaPago) ? "Sin monto" : plata(monto)}</b>
                </span>
                {p.seccion === "ruta" && <PastillaPrecio precio={p.precio} />}
                {/* «El cliente pagó por adelantado» (31 dic 2026): amarillo esperando, verde confirmado, rojo no cayó. */}
                {p.seccion === "ruta" && <PastillaAdelanto adelanto={p.adelanto} />}
                <span className="truncate text-[13px] text-[#3f3f46]">{p.productos.length ? `${p.productos[0]}${p.productos.length > 1 ? ` +${p.productos.length - 1}` : ""}` : "Productos: en la ficha del pedido"}</span>
                {p.seccion === "ruta" && dia === hoy && <span className={`self-start rounded-md px-1.5 py-px text-[11px] font-semibold ${p.llamada?.resultado === "espera" ? "bg-primario text-white" : "bg-primario-suave text-[#5b2386]"}`}>{textoLlamada(p.llamada)}</span>}
              </Link>
              <span className="flex items-center justify-between gap-2">
                <span className="truncate text-xs text-[#636363]">
                  {p.cliente?.corregimiento?.trim() || "Sin zona"} · {tel?.corto ?? "sin teléfono"}
                </span>
                <span className="flex shrink-0 gap-1.5">
                  {tel && (
                    <button type="button" onClick={() => setLlamando(p.itemId)} className="min-h-8 rounded-lg border border-[#dcc6f3] px-2 py-1 text-xs font-semibold text-primario">
                      Llamar
                    </button>
                  )}
                  {tel && (
                    <EnlaceCliente href={conTexto(tel.wa, p.mensaje)} nueva className="flex min-h-8 items-center rounded-lg border border-[#dcc6f3] px-2 py-1 text-xs font-semibold text-primario no-underline">
                      WhatsApp
                    </EnlaceCliente>
                  )}
                  {mapa && (
                    <a href={mapa} target="_blank" rel="noreferrer" className="flex min-h-8 items-center rounded-lg border border-[#dcc6f3] px-2 py-1 text-xs font-semibold text-primario no-underline">
                      Mapa
                    </a>
                  )}
                </span>
              </span>
            </div>
          );
            })}
          </section>
        ))}
      </div>

      <NavRepartidor activa="ruta" consulta={consulta} />
      {elegido && <HojaLlamada pedido={elegido} delivery={nombre} ficha={`${base}/pedido/${elegido.itemId}${consulta}`} alCerrar={() => setLlamando(null)} />}
    </div>
  );
}
