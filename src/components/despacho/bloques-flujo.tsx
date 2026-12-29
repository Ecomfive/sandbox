"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { anilloFoco, fieldClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import {
  aprobarSolicitud,
  cancelarSolicitud,
  completarInformacion,
  cuentasParaReembolso,
  marcarEntregado,
  marcarReembolsado,
  marcarSalida,
  pedirInformacion,
  prepararSubidaComprobante,
  prepararSubidaPruebas,
  repartidoresActivos,
} from "@/app/(app)/despacho-ciudad/cambios/flujo-actions";
import type { FilaCaso } from "@/lib/postventa/datos";
import { colorEtapa, ETAPAS, nombreEtapa, nombreTipo, seRetiraPorTipo, llevaReparto, cuentaSolicitud } from "@/lib/postventa/flujo";
import { textoSobre } from "@/lib/despacho/etiquetas";
import { SubirArchivosSolicitud, type ArchivoSubido } from "./subir-archivos-solicitud";

export interface PermisosFlujo {
  atencion: boolean;
  despacho: boolean;
  finanzas: boolean;
}

const plata = (n: number) => `$${n.toFixed(2)}`;
const numero = (v: string) => (v.trim() && Number.isFinite(Number(v.replace(",", "."))) ? Math.max(0, Number(v.replace(",", "."))) : null);
const manana = () => new Date(Date.now() + 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Panama" });
const hoy = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Panama" });

/** La pastilla del estado (los 7 del flujo nuevo): cambia sola con cada botón, no se elige a mano. */
export function PastillaEtapa({ fila }: { fila: FilaCaso }) {
  const color = colorEtapa(fila.etapa);
  return (
    <span className="block h-[38px] w-full truncate px-2 text-xs leading-[38px] font-semibold tracking-wide" style={{ background: color, color: textoSobre(color) }} title={ETAPAS.find((e) => e.clave === fila.etapa)?.quien}>
      {nombreEtapa(fila.etapa)}
    </span>
  );
}

/**
 * Cambios y reembolsos › lo del flujo nuevo en el panel de una solicitud (28 dic 2026, pedido de María José): la cuenta, lo que falta, y el botón de cada
 * área según el estado. Despacho valida (aprueba o pide información) y marca la salida; Finanzas paga; atención al cliente completa y cancela.
 */
export function BloquesFlujo({ fila, permisos, alCambiar }: { fila: FilaCaso; permisos: PermisosFlujo; alCambiar: () => void }) {
  const { mostrarToast } = useToast();
  const router = useRouter();
  const [ocupado, empezar] = useTransition();
  const tipo = fila.solicitudTipo;
  const correr = (accion: () => Promise<{ error?: string }>, ok: string, despues?: () => void) =>
    empezar(async () => {
      const r = await accion();
      if (r.error) return mostrarToast(r.error, "destructive");
      mostrarToast(ok, "success");
      despues?.();
      alCambiar();
      router.refresh();
    });

  // Despacho: aprobar.
  const [seRetira, setSeRetira] = useState<boolean | null>(fila.seRetira);
  const [envioPor, setEnvioPor] = useState<"delivery" | "servientrega">("delivery");
  const [fecha, setFecha] = useState(manana());
  const [courier, setCourier] = useState("");
  const [valorEnvio, setValorEnvio] = useState("");
  const [cobra, setCobra] = useState(false);
  const [repartidores, setRepartidores] = useState<{ courier: string; nombre: string }[] | null>(null);
  const [pedir, setPedir] = useState("");
  // Atención al cliente: completar.
  const [nota, setNota] = useState("");
  const [nuevas, setNuevas] = useState<ArchivoSubido[]>([]);
  // Finanzas: pagar.
  const [cuentas, setCuentas] = useState<{ id: string; nombre: string }[] | null>(null);
  const [monto, setMonto] = useState(fila.totalSolicitud !== null ? fila.totalSolicitud.toFixed(2) : "");
  const [cuentaId, setCuentaId] = useState("");
  const [fechaPago, setFechaPago] = useState(hoy());
  const [referencia, setReferencia] = useState("");
  const [comprobante, setComprobante] = useState<ArchivoSubido[]>([]);
  // Cancelar.
  const [cancelando, setCancelando] = useState(false);
  const [motivoCancelar, setMotivoCancelar] = useState("");

  const validar = fila.etapa === "por_validar" && permisos.despacho;
  const pagar = fila.etapa === "por_reembolsar" && permisos.finanzas;
  useEffect(() => {
    let vivo = true;
    if (validar) repartidoresActivos().then((r) => vivo && setRepartidores(r));
    if (pagar) cuentasParaReembolso().then((r) => vivo && setCuentas(r));
    return () => {
      vivo = false;
    };
  }, [validar, pagar]);

  if (!tipo) return null;
  const retiro = seRetiraPorTipo(tipo, seRetira);
  const reparto = retiro !== null && llevaReparto(tipo, retiro);
  const envio = reparto ? (numero(valorEnvio) ?? 0) : 0;
  const cuentaVista = cuentaSolicitud({ tipo, productos: fila.productosTotal ?? 0, penalizacion: fila.penalizacion ?? 0, envio: validar ? envio : null, envioCobrado: validar ? cobra : false, deducciones: fila.deducciones });
  const total = validar ? cuentaVista.total : (fila.totalSolicitud ?? cuentaVista.total);
  const tarjeta = "flex flex-col gap-2 rounded-xl border border-primario/30 bg-primario-suave/40 p-3";
  const fila2 = "flex items-center justify-between gap-2 text-[13px]";
  const etiqueta = "flex flex-col gap-1 text-xs font-semibold text-muted-foreground";
  const opcion = (activo: boolean) => `min-h-8 rounded-full border px-3 text-xs font-medium ${anilloFoco} ${activo ? "border-primario bg-primario-suave text-primario" : "border-border bg-card text-foreground-soft hover:bg-muted"}`;
  const boton = `boton-neon self-start rounded-md px-3 py-1.5 text-xs font-medium text-white ${anilloFoco}`;
  const botonBorde = `self-start rounded-md border border-border px-3 py-1.5 text-xs font-medium ${anilloFoco}`;

  return (
    <>
      <section aria-labelledby="t-cuenta-flujo" className="flex flex-col gap-1.5 rounded-xl border border-border p-3">
        <h3 id="t-cuenta-flujo" className="m-0 flex items-center justify-between text-[13px] font-semibold">
          <span>
            {nombreTipo(tipo)} {fila.codigo}
          </span>
          <span className="rounded-full px-2 py-0.5 text-[11px]" style={{ background: colorEtapa(fila.etapa), color: textoSobre(colorEtapa(fila.etapa)) }}>
            {nombreEtapa(fila.etapa)}
          </span>
        </h3>
        {fila.lineas.map((l, i) => (
          <div key={`l${i}`} className={fila2}>
            <span>
              {tipo === "complemento" ? "Faltó" : tipo === "cambio" ? "Devuelve" : tipo === "retiro" ? "Se retira" : "Reembolsa"}: {l.cantidad} × {l.producto}
            </span>
            <span className="tabular-nums">{l.precio === null ? "" : plata(l.precio * l.cantidad)}</span>
          </div>
        ))}
        {fila.enviarLineas.map((l, i) => (
          <div key={`e${i}`} className={fila2}>
            <span>
              Se envía: {l.cantidad} × {l.producto}
            </span>
            <span className="tabular-nums">{l.precio === null ? "" : plata(l.precio * l.cantidad)}</span>
          </div>
        ))}
        {!!fila.penalizacion && (
          <div className={fila2}>
            <span>Penalización{fila.penalizacionMotivo ? ` (${fila.penalizacionMotivo})` : ""}</span>
            <span className="tabular-nums">{plata(fila.penalizacion)}</span>
          </div>
        )}
        {fila.deducciones.map((d, i) => (
          <div key={`d${i}`} className={fila2}>
            <span>Deducción: {d.motivo}</span>
            <span className="tabular-nums">{plata(d.monto)}</span>
          </div>
        ))}
        {(validar ? reparto && cobra : fila.costoEnvio?.includes("cliente")) && (
          <div className={fila2}>
            <span>Envío (lo paga el cliente)</span>
            <span className="tabular-nums">{plata(validar ? envio : (fila.valorEnvio ?? 0))}</span>
          </div>
        )}
        <div className="flex items-center justify-between gap-2 rounded-lg bg-primario-suave px-2.5 py-1.5 text-[13px] font-bold text-primario">
          <span>{tipo === "reembolso" ? "Se le reembolsa" : "Cobra el repartidor"}</span>
          <span className="tabular-nums">{plata(total)}</span>
        </div>
        {tipo === "reembolso" && fila.pagoForma === "saldo" && (
          <p className="m-0 text-xs text-muted-foreground">
            Saldo a favor{fila.saldoPedido ? ` en el pedido ${fila.saldoPedido}` : ""}
            {fila.saldoMonto !== null ? ` (${plata(fila.saldoMonto)})` : ""}
            {fila.saldoMonto !== null && total - fila.saldoMonto > 0 ? `; se le transfieren ${plata(Math.round((total - fila.saldoMonto) * 100) / 100)}` : ""}.
          </p>
        )}
        {fila.seRetira !== null && (tipo === "reembolso" || tipo === "cambio") && <p className="m-0 text-xs text-muted-foreground">{fila.seRetira ? "El producto se retira." : "El cliente se queda el producto (queda en Mermas)."}</p>}
        {fila.envioPor === "servientrega" && <p className="m-0 text-xs text-muted-foreground">Sale por Servientrega{fila.entregado ? ": entregada." : "."}</p>}
        <p className="m-0 text-xs text-muted-foreground">{fila.pruebas ? `${fila.pruebas} prueba${fila.pruebas === 1 ? "" : "s"}: están en Adjunto.` : "Sin pruebas."}</p>
      </section>

      {fila.etapa === "falta_informacion" && (
        <section aria-labelledby="t-falta" className="flex flex-col gap-2 rounded-xl border border-destructive/40 p-3">
          <h3 id="t-falta" className="m-0 text-[13px] font-semibold text-destructive">
            Despacho pide más información
          </h3>
          {fila.infoPedida && <p className="m-0 text-[13px] whitespace-pre-line">{fila.infoPedida}</p>}
          {permisos.atencion && (
            <>
              <label className={etiqueta}>
                Lo que faltaba
                <textarea value={nota} onChange={(e) => setNota(e.target.value)} rows={2} maxLength={1000} className={`${fieldClass} resize-y font-normal`} />
              </label>
              <SubirArchivosSolicitud archivos={nuevas} alCambiar={setNuevas} preparar={prepararSubidaPruebas} etiqueta="Pruebas nuevas" />
              <button
                type="button"
                disabled={ocupado}
                onClick={() =>
                  correr(() => completarInformacion(fila.itemId, { nota, pruebas: nuevas.map((p) => p.ruta) }), "Enviada otra vez a Despacho.", () => {
                    setNota("");
                    setNuevas([]);
                  })
                }
                className={boton}
              >
                Listo, volver a validar
              </button>
            </>
          )}
        </section>
      )}

      {validar && (
        <section aria-labelledby="t-validar" className={tarjeta}>
          <h3 id="t-validar" className="m-0 text-[13px] font-semibold">
            Despacho: validar
          </h3>
          <p className="m-0 text-xs text-muted-foreground">Revisa las pruebas en Adjunto. Si todo está bien, apruébala; si falta algo, pídeselo a atención al cliente.</p>
          {(tipo === "reembolso" || tipo === "cambio") && (
            <div className={etiqueta}>
              ¿Se retira el producto?
              <div role="group" aria-label="¿Se retira el producto?" className="flex gap-1.5">
                <button type="button" aria-pressed={seRetira === true} onClick={() => setSeRetira(true)} className={opcion(seRetira === true)}>
                  Sí, se retira
                </button>
                <button type="button" aria-pressed={seRetira === false} onClick={() => setSeRetira(false)} className={opcion(seRetira === false)}>
                  No, se lo queda
                </button>
              </div>
            </div>
          )}
          {reparto && (
            <>
              <div className={etiqueta}>
                ¿Cómo sale?
                <div role="group" aria-label="Cómo sale" className="flex gap-1.5">
                  <button type="button" aria-pressed={envioPor === "delivery"} onClick={() => setEnvioPor("delivery")} className={opcion(envioPor === "delivery")}>
                    Repartidor
                  </button>
                  <button type="button" aria-pressed={envioPor === "servientrega"} onClick={() => setEnvioPor("servientrega")} className={opcion(envioPor === "servientrega")}>
                    Servientrega
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className={etiqueta}>
                  Fecha de salida
                  <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={`${fieldClass} font-normal`} />
                </label>
                <label className={etiqueta}>
                  Valor del envío ($)
                  <input value={valorEnvio} onChange={(e) => setValorEnvio(e.target.value)} inputMode="decimal" placeholder="0.00" className={`${fieldClass} font-normal`} />
                </label>
              </div>
              {envioPor === "delivery" && (
                <label className={etiqueta}>
                  Repartidor
                  <select value={courier} onChange={(e) => setCourier(e.target.value)} className={`${fieldClass} font-normal`}>
                    <option value="">{repartidores ? "Elegir" : "Cargando…"}</option>
                    {(repartidores ?? []).map((r) => (
                      <option key={r.courier} value={r.courier}>
                        {r.nombre}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={cobra} onChange={(e) => setCobra(e.target.checked)} />
                El envío se le cobra al cliente
              </label>
            </>
          )}
          <button
            type="button"
            disabled={ocupado}
            onClick={() =>
              correr(
                () => aprobarSolicitud(fila.itemId, { seRetira, envioPor: reparto ? envioPor : null, fecha: reparto ? fecha : null, courier: reparto && envioPor === "delivery" ? courier : null, valorEnvio: reparto ? numero(valorEnvio) : null, cobraCliente: cobra }),
                tipo === "reembolso" ? "Aprobada: pasa a Finanzas." : "Aprobada: queda por preparar.",
              )
            }
            className={boton}
          >
            Aprobar
          </button>
          <div className="flex flex-col gap-1.5 border-t border-primario/20 pt-2">
            <label className={etiqueta}>
              O pide lo que falta
              <textarea value={pedir} onChange={(e) => setPedir(e.target.value)} rows={2} maxLength={500} placeholder="Ej. falta el video del producto funcionando" className={`${fieldClass} resize-y font-normal`} />
            </label>
            <button type="button" disabled={ocupado || pedir.trim().length < 5} onClick={() => correr(() => pedirInformacion(fila.itemId, pedir), "Devuelta a atención al cliente.", () => setPedir(""))} className={botonBorde}>
              Pedir más información
            </button>
          </div>
        </section>
      )}

      {fila.etapa === "por_preparar" && permisos.despacho && (
        <section aria-labelledby="t-preparar" className={tarjeta}>
          <h3 id="t-preparar" className="m-0 text-[13px] font-semibold">
            Despacho: preparar
          </h3>
          <p className="m-0 text-xs text-muted-foreground">Arma el paquete. Cuando salga con el repartidor o con Servientrega, márcala.</p>
          <button type="button" disabled={ocupado} onClick={() => correr(() => marcarSalida(fila.itemId), "Marcada como salida.")} className={boton}>
            Ya salió
          </button>
        </section>
      )}

      {fila.etapa === "asignado" && fila.envioPor === "servientrega" && !fila.entregado && permisos.despacho && (
        <section aria-labelledby="t-entregada" className={tarjeta}>
          <h3 id="t-entregada" className="m-0 text-[13px] font-semibold">
            Servientrega
          </h3>
          <button type="button" disabled={ocupado} onClick={() => correr(() => marcarEntregado(fila.itemId), "Marcada como entregada.")} className={boton}>
            Se entregó
          </button>
        </section>
      )}

      {pagar && (
        <section aria-labelledby="t-pagar" className={tarjeta}>
          <h3 id="t-pagar" className="m-0 text-[13px] font-semibold">
            Finanzas: pagar el reembolso
          </h3>
          <p className="m-0 text-xs text-muted-foreground">Los datos del cliente están en «Datos para el reembolso». Todo es obligatorio.</p>
          <div className="grid grid-cols-2 gap-2">
            <label className={etiqueta}>
              Valor reembolsado ($)
              <input value={monto} onChange={(e) => setMonto(e.target.value)} inputMode="decimal" className={`${fieldClass} font-normal`} />
            </label>
            <label className={etiqueta}>
              Fecha del pago
              <input type="date" value={fechaPago} max={hoy()} onChange={(e) => setFechaPago(e.target.value)} className={`${fieldClass} font-normal`} />
            </label>
          </div>
          <label className={etiqueta}>
            Cuenta de donde sale
            <select value={cuentaId} onChange={(e) => setCuentaId(e.target.value)} className={`${fieldClass} font-normal`}>
              <option value="">{cuentas ? "Elegir" : "Cargando…"}</option>
              {(cuentas ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className={etiqueta}>
            Referencia del banco
            <input value={referencia} onChange={(e) => setReferencia(e.target.value)} maxLength={80} className={`${fieldClass} font-normal`} />
          </label>
          <SubirArchivosSolicitud
            archivos={comprobante}
            alCambiar={setComprobante}
            preparar={async (nombres) => {
              const r = await prepararSubidaComprobante(fila.itemId, nombres[0] ?? "");
              return "error" in r ? r : { permisos: [r] };
            }}
            etiqueta="Comprobante del pago"
            conVideo={false}
            maximo={1}
          />
          {numero(monto) !== null && fila.totalSolicitud !== null && Math.abs((numero(monto) ?? 0) - fila.totalSolicitud) > 0.009 && <p className="m-0 text-xs text-warning-foreground">Ojo: el valor no es el total de la solicitud ({plata(fila.totalSolicitud)}).</p>}
          <button
            type="button"
            disabled={ocupado}
            onClick={() => correr(() => marcarReembolsado(fila.itemId, { monto: numero(monto) ?? 0, cuentaId, fecha: fechaPago, referencia, comprobante: comprobante[0]?.ruta ?? "" }), "Pagado: atención al cliente ya puede enviárselo al cliente.")}
            className={boton}
          >
            Pagado, enviar al cliente
          </button>
        </section>
      )}

      {fila.reembolsoPagado !== null && (
        <section aria-label="Pago del reembolso" className="flex flex-col gap-1 rounded-xl border border-border p-3 text-[13px]">
          <span className="font-semibold">Reembolsado {plata(fila.reembolsoPagado)}</span>
          <span className="text-xs text-muted-foreground">
            {[fila.reembolsoCuenta, fila.reembolsoFecha ? fila.reembolsoFecha.split("-").reverse().join("/") : null, fila.reembolsoReferencia ? `ref. ${fila.reembolsoReferencia}` : null].filter(Boolean).join(" · ")}
          </span>
          {fila.etapa === "pagado" && <span className="text-xs">Falta que atención al cliente pulse «Enviar» en Notificar al cliente.</span>}
        </section>
      )}

      {(permisos.atencion || permisos.despacho) && fila.etapa !== "hecho" && fila.etapa !== "asignado" && fila.etapa !== "pagado" && (
        <section aria-label="Cancelar" className="flex flex-col gap-2">
          {cancelando ? (
            <>
              <label className={etiqueta}>
                ¿Por qué se cancela?
                <textarea value={motivoCancelar} onChange={(e) => setMotivoCancelar(e.target.value)} rows={2} maxLength={300} className={`${fieldClass} resize-y font-normal`} />
              </label>
              <div className="flex gap-2">
                <button type="button" disabled={ocupado || motivoCancelar.trim().length < 5} onClick={() => correr(() => cancelarSolicitud(fila.itemId, motivoCancelar), "Solicitud cancelada.")} className={`rounded-md bg-destructive px-3 py-1.5 text-xs font-medium text-white ${anilloFoco}`}>
                  Sí, cancelar la solicitud
                </button>
                <button type="button" onClick={() => setCancelando(false)} className={botonBorde}>
                  No
                </button>
              </div>
            </>
          ) : (
            <button type="button" onClick={() => setCancelando(true)} className={`${botonBorde} text-foreground-soft hover:bg-muted`}>
              Cancelar la solicitud
            </button>
          )}
        </section>
      )}
    </>
  );
}
