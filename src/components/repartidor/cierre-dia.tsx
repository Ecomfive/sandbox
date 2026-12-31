"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { cerrarSesion } from "@/app/login/actions";
import { enviarCierre, guardarDeposito } from "@/app/repartidor/actions";
import { useToast } from "@/components/ui/toast";
import type { CierreGuardado } from "@/lib/despacho/datos-repartidor";
import type { DepositoGuardado } from "@/lib/despacho/depositos-servidor";
import { TIENDAS_DEPOSITO_JUNTO, plata, type ResumenCierre } from "@/lib/despacho/panel-repartidor";
import { AVISO_PRACTICA } from "@/lib/despacho/practica";
import { comprimirFotos } from "@/lib/imagen/comprimir-foto";
import type { FichaCuenta } from "@/lib/despacho/fichas-cuenta";
import { ElegirClave } from "./elegir-clave";
import { FichasCarga } from "./fichas";
import { NavRepartidor, PastillaTienda, SelectorDia, consultaDia } from "./piezas";
import { AVISO_VISTA, useVistaPanel } from "./vista";

/** Solo en el Espacio 1 (ClickSi es otra empresa, cliente de fulfillment). */
const NOTA_CLICKSI = "ClickSi siempre va en su propio depósito: es otra empresa.";

/**
 * «Cierre del día» (pantalla 5 del prototipo aprobado): lo que hay que resolver, el efectivo a depositar por tienda (cada una con la foto de su
 * depósito), los pagos digitales por tienda, su pago de envíos (entregados + fallidos con evidencia) y «Enviar cierre a Soporte».
 */
export function CierreDia({
  nombreCompleto,
  nombre,
  dia,
  hoy,
  seEnvia,
  diaTexto,
  resumen,
  cierre,
  depositos,
  principal,
  fichas = [],
  ficha = null,
}: {
  nombreCompleto: string;
  nombre: string;
  dia: string;
  hoy: string;
  /** Si el cierre de ese día todavía se puede enviar (hoy y los dos anteriores, dentro de la semana). */
  seEnvia: boolean;
  diaTexto: string;
  resumen: ResumenCierre;
  cierre: CierreGuardado | null;
  /** Las fotos de depósito ya guardadas (se guardan al elegirlas, antes de enviar el cierre). */
  depositos: DepositoGuardado[];
  /** En el Espacio 1: Oferfy y Kenku pueden ir en un depósito y ClickSi va aparte. En otro espacio, un depósito por tienda. */
  principal: boolean;
  /** Sus cargas del día si tiene varias y la de este cierre: cada una manda el suyo (30 dic 2026). */
  fichas?: FichaCuenta[];
  ficha?: FichaCuenta | null;
}) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const { soloVista, practica } = useVistaPanel();
  const [subiendo, setSubiendo] = useState<string | null>(null);
  // Oferfy y Kenku en un solo depósito (28 dic 2026): se ofrece si cobró efectivo de las dos.
  const sePuedeJunto = principal && TIENDAS_DEPOSITO_JUNTO.every((t) => resumen.efectivo.some((e) => e.tienda === t));
  const [junto, setJunto] = useState(sePuedeJunto && depositos.some((d) => d.junto));
  const [primera, segunda] = TIENDAS_DEPOSITO_JUNTO;
  const [enviando, setEnviando] = useState(false);
  const [cambiarClave, setCambiarClave] = useState(false);
  const validado = cierre?.estado === "validado";
  const bloqueado = resumen.enRuta > 0 || validado || resumen.pedidos === 0 || !seEnvia;
  const etiqueta = "text-[11px] font-semibold tracking-[0.04em]";

  if (cambiarClave) return <ElegirClave temporal={false} nombre={nombre} alCancelar={() => setCambiarClave(false)} />;

  /** Guarda la foto de un depósito al momento, o solo si vale para las dos tiendas. */
  async function guardar(tienda: string, foto: File | null, conJunto: boolean): Promise<boolean> {
    if (soloVista || practica) {
      if (foto) mostrarToast(practica ? AVISO_PRACTICA : AVISO_VISTA);
      return true;
    }
    setSubiendo(tienda);
    try {
      const d = new FormData();
      d.set("tienda", tienda);
      if (conJunto) d.set("junto", "1");
      if (ficha) d.set("ficha", ficha.courier);
      if (foto) {
        const chicas = await comprimirFotos([foto]);
        if (!chicas) {
          mostrarToast("El celular no dejó leer la foto: tómala otra vez.", "destructive");
          return false;
        }
        d.set("foto", chicas[0]);
      }
      const r = await guardarDeposito(dia, d);
      if (r.error) {
        mostrarToast(r.error, "destructive");
        return false;
      }
      if (foto) mostrarToast(`Foto del depósito de ${tienda} guardada.`);
      router.refresh();
      return true;
    } catch {
      mostrarToast("No se pudo guardar la foto: revisa la señal y vuelve a probar.", "destructive");
      return false;
    } finally {
      setSubiendo(null);
    }
  }

  async function cambiarJunto(v: boolean) {
    setJunto(v);
    if (depositos.some((d) => d.tienda === primera) && !(await guardar(primera, null, v))) setJunto(!v);
  }

  async function enviar() {
    if (soloVista || practica) return mostrarToast(practica ? AVISO_PRACTICA : AVISO_VISTA);
    setEnviando(true);
    try {
      const d = new FormData();
      // Las fotos ya están guardadas (31 dic 2026): aquí solo va si fue un solo depósito.
      if (junto) d.set("junto", "1");
      if (ficha) d.set("ficha", ficha.courier);
      const r = await enviarCierre(dia, d);
      if (r.error) return mostrarToast(r.error, "destructive");
      mostrarToast("Cierre enviado a Soporte.");
      router.refresh();
    } catch {
      mostrarToast("No se pudo enviar: revisa la señal y vuelve a probar.", "destructive");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex flex-col gap-1 bg-primario p-[18px] text-white">
        <span className="text-[13px] opacity-90">
          {nombreCompleto} · {diaTexto}
        </span>
        <b className="text-xl">Cierre del día{ficha ? ` · ${ficha.titulo}` : ""}</b>
      </header>

      <div className="flex flex-1 flex-col gap-3 p-3.5">
        <SelectorDia dia={dia} hoy={hoy} ficha={ficha?.courier} ruta="/cierre" />
        <FichasCarga fichas={fichas} actual={ficha?.courier ?? null} dia={dia} hoy={hoy} ruta="/cierre" />
        {fichas.length > 1 && <span className="text-xs text-[#636363]">Cada carga tiene su propio cierre: envía uno por cada una.</span>}
        {resumen.enRuta > 0 && (
          <section className="flex items-start gap-2.5 rounded-[14px] border border-[#f4d58a] bg-[#fef3c7] px-3.5 py-2.5">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8a4b08" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-0.5 shrink-0">
              <path d="M12 9v4M12 17h.01" />
              <path d="M10.3 3.9L2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
            </svg>
            <span className="text-[13px] text-[#3f3f46]">
              <b>
                {resumen.enRuta} pedido{resumen.enRuta === 1 ? " sigue" : "s siguen"} en ruta.
              </b>{" "}
              Márcalos antes de enviar el cierre.
            </span>
          </section>
        )}

        {cierre && (
          <section
            className={`rounded-[14px] border px-3.5 py-2.5 text-[13px] ${cierre.estado === "validado" ? "border-[#bbe5c8] bg-[#dcfce7] text-[#15803d]" : cierre.estado === "devuelto" ? "border-[#f3b4c2] bg-[#ffe4e6] text-[#be123c]" : "border-[#dcc6f3] bg-primario-suave text-[#5b2386]"}`}
          >
            {cierre.estado === "validado" ? (
              <b>Soporte validó tu cierre{cierre.revisadoPor ? ` (${cierre.revisadoPor})` : ""}.</b>
            ) : cierre.estado === "devuelto" ? (
              <>
                <b>Soporte te devolvió el cierre.</b> {cierre.nota ?? ""} Corrige y vuelve a enviarlo.
              </>
            ) : (
              <b>Enviado a Soporte · por validar.</b>
            )}
          </section>
        )}

        <section className="flex justify-between rounded-[14px] border border-[#e3e3e3] bg-white px-3.5 py-2.5 text-[13px]">
          <span>
            <b className="text-[#15803d]">{resumen.entregados}</b> entregados
          </span>
          <span>
            <b className="text-[#8a4b08]">{resumen.pospuestos}</b> por devolver
          </span>
          <span>
            <b className="text-[#be123c]">{resumen.fallidos}</b> fallidos
          </span>
          <span>
            <b className="text-[#5b2386]">{resumen.enRuta}</b> en ruta
          </span>
        </section>

        {/* Lo mismo por tienda, con sus propinas (31 dic 2026, pedido de María José). */}
        {(resumen.porTienda ?? []).length > 0 && (
          <section aria-label="Por tienda" className="flex flex-col gap-2 rounded-[14px] border border-[#e3e3e3] bg-white px-3.5 py-3">
            <span className={`${etiqueta} text-[#636363]`}>POR TIENDA</span>
            {(resumen.porTienda ?? []).map((t) => (
              <div key={t.tienda} className="flex flex-col gap-1 border-t border-[#f1f1f1] pt-2 text-[13px]">
                <span className="self-start">
                  <PastillaTienda tienda={t.tienda} />
                </span>
                <span className="text-[#3f3f46]">
                  <b>{t.entregados}</b> entregado{t.entregados === 1 ? "" : "s"} · <b>{t.porDevolver}</b> por devolver · <b>{t.fallidos}</b> fallido{t.fallidos === 1 ? "" : "s"} · propinas <b>{plata(t.propinas)}</b>
                </span>
              </div>
            ))}
          </section>
        )}

        <section className="flex flex-col gap-2 rounded-[14px] border border-[#dcc6f3] bg-white px-3.5 py-3">
          <div className="flex items-baseline justify-between">
            <span className={`${etiqueta} text-[#5b2386]`}>EFECTIVO A DEPOSITAR, POR TIENDA</span>
            <b className="text-[15px] text-[#5b2386]">{plata(resumen.efectivoTotal)}</b>
          </div>
          {resumen.efectivo.length === 0 && <span className="text-[13px] text-[#636363]">Sin efectivo cobrado.</span>}
          {sePuedeJunto && !validado && seEnvia && (
            <label className="flex items-center gap-2 rounded-[10px] border border-[#dcc6f3] px-2.5 py-2 text-[13px]">
              <input type="checkbox" checked={junto} disabled={!!subiendo} onChange={(ev) => void cambiarJunto(ev.target.checked)} className="size-4 accent-[#7c3aed]" />
              <span>
                Hice <b>un solo depósito</b> para <PastillaTienda tienda={primera} /> y <PastillaTienda tienda={segunda} /> ({plata((resumen.efectivo.find((e) => e.tienda === primera)?.monto ?? 0) + (resumen.efectivo.find((e) => e.tienda === segunda)?.monto ?? 0))})
              </span>
            </label>
          )}
          {resumen.efectivo.map((e) => {
            const guardado = depositos.find((d) => d.tienda === e.tienda);
            const id = `deposito-${e.tienda}`;
            if (junto && e.tienda === segunda)
              return (
                <div key={e.tienda} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2.5 rounded-[10px] bg-primario-suave px-2.5 py-2 text-sm">
                  <span>
                    <PastillaTienda tienda={e.tienda} />{" "}
                    <span className="text-xs text-[#636363]">
                      · {e.pedidos} pedido{e.pedidos === 1 ? "" : "s"}
                    </span>
                  </span>
                  <b>{plata(e.monto)}</b>
                  <span className="text-[11px] font-semibold text-[#5b2386]">con {primera}</span>
                </div>
              );
            return (
              <div key={e.tienda} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-[10px] bg-primario-suave px-2.5 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <PastillaTienda tienda={e.tienda} />{" "}
                  <span className="text-xs text-[#636363]">
                    · {e.pedidos} pedido{e.pedidos === 1 ? "" : "s"}
                  </span>
                </span>
                <b>{plata(e.monto)}</b>
                {guardado?.url && (
                  <a href={guardado.url} target="_blank" rel="noreferrer" className="rounded-lg px-1.5 py-1 text-[11px] font-semibold text-[#15803d] underline">
                    Ver foto ✓
                  </a>
                )}
                {!validado && seEnvia ? (
                  <label htmlFor={id} className={`cursor-pointer rounded-lg px-1.5 py-1 text-[11px] font-semibold border border-dashed border-[#b38ad9] text-[#5b2386]`}>
                    {subiendo === e.tienda ? "Guardando…" : guardado ? "Cambiar" : "Foto depósito"}
                    <input id={id} type="file" accept="image/*" disabled={!!subiendo}
                      className="sr-only"
                      onChange={(ev) => {
                        const f = ev.target.files?.[0];
                        ev.target.value = "";
                        if (f) void guardar(e.tienda, f, junto && e.tienda === primera);
                      }} />
                  </label>
                ) : (
                  !guardado && <span className="text-[11px] font-semibold text-[#be123c]">sin foto</span>
                )}
              </div>
            );
          })}
          <span className="text-xs text-[#636363]">
            Un depósito por tienda, cada uno con su foto{sePuedeJunto ? ` (${primera} y ${segunda} pueden ir juntos)` : ""}.{principal ? ` ${NOTA_CLICKSI}` : ""}
          </span>
        </section>

        <section className="flex flex-col gap-1.5 rounded-[14px] border border-[#e3e3e3] bg-white px-3.5 py-3">
          <div className="flex items-baseline justify-between gap-3">
            <span className={`${etiqueta} text-[#636363]`}>COBRADO POR YAPPY, TRANSFERENCIA O PUNTO DE VENTA (NO SE DEPOSITA)</span>
            <b className="text-sm">{plata(resumen.digitalesTotal)}</b>
          </div>
          {resumen.digitales.length === 0 && <span className="text-[13px] text-[#636363]">No hubo cobros de esos.</span>}
          {resumen.digitales.map((d) => (
            <div key={d.tienda} className="flex justify-between gap-2 text-[13px]">
              <span>
                <PastillaTienda tienda={d.tienda} /> <span className="text-[#636363]">· {d.detalle}</span>
              </span>
              <b>{plata(d.monto)}</b>
            </div>
          ))}
          {resumen.digitalesPedidos > 0 && (
            <span className={`text-xs ${resumen.digitalesConComprobante === resumen.digitalesPedidos ? "text-[#15803d]" : "text-[#b45309]"}`}>
              {resumen.digitalesConComprobante} de {resumen.digitalesPedidos} con foto del comprobante
            </span>
          )}
        </section>

        <section className="flex flex-col gap-1 rounded-[14px] border border-[#e3e3e3] bg-white px-3.5 py-3">
          <div className="flex items-baseline justify-between">
            <span className={`${etiqueta} text-[#636363]`}>TU PAGO DE ENVÍOS</span>
            <b className="text-base">{plata(resumen.pago.monto)}</b>
          </div>
          {resumen.pago.detalle?.length ? (
            <span className="text-[13px]">{resumen.pago.detalle.join(" + ")}</span>
          ) : (
            <span className="text-[13px]">
              {resumen.entregados} entregado{resumen.entregados === 1 ? "" : "s"} + {resumen.fallidosConEvidencia} fallido{resumen.fallidosConEvidencia === 1 ? "" : "s"} con evidencia
              {resumen.pago.tarifa !== null ? ` = ${resumen.pago.pedidos} × ${plata(resumen.pago.tarifa)}` : ` = ${resumen.pago.pedidos} pedidos`}
            </span>
          )}
          {(resumen.pago.porAprobar?.fallidos ?? 0) > 0 && (
            <span className="rounded-[10px] bg-[#fef3c7] px-2.5 py-2 text-[13px] text-[#8a4b08]">
              <b>
                {resumen.pago.porAprobar!.fallidos} fallido{resumen.pago.porAprobar!.fallidos === 1 ? "" : "s"} por aprobar: {plata(resumen.pago.porAprobar!.monto)}.
              </b>{" "}
              Se suman cuando Despacho los apruebe.
            </span>
          )}
          <span className="text-xs text-[#636363]">Lo que devuelves a bodega no se paga. Un fallido sin evidencia tampoco.</span>
        </section>

        <p className={`m-0 text-center text-xs text-[#636363] ${soloVista ? "hidden" : ""}`}>
          <button type="button" onClick={() => setCambiarClave(true)} className="text-xs font-medium text-primario underline-offset-2 hover:underline">
            Cambiar clave
          </button>
          {" · "}
          <button type="button" onClick={() => cerrarSesion("/repartidor/entrar")} className="text-xs font-medium text-primario underline-offset-2 hover:underline">
            Salir
          </button>
        </p>
      </div>

      <div className="sticky bottom-14 flex flex-col gap-1.5 border-t border-[#e3e3e3] bg-white px-3.5 pt-3 pb-4">
        <button type="button" onClick={enviar} disabled={bloqueado || enviando || !!subiendo} className="min-h-[52px] rounded-xl bg-primario text-base font-bold text-white disabled:opacity-50">
          {enviando ? "Enviando…" : validado ? "Cierre validado" : !seEnvia ? "Este día ya no se envía desde el panel" : cierre ? "Volver a enviar a Soporte" : "Enviar cierre a Soporte"}
        </button>
        <span className="text-center text-xs text-[#636363]">Soporte lo valida en Envíos Delivery y te llega la confirmación.</span>
      </div>
      <NavRepartidor activa="cierre" consulta={consultaDia(dia, hoy, ficha?.courier)} />
    </div>
  );
}
