"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { anilloFoco, fieldClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { crearSolicitudPlantilla, pedidoParaPlantilla, prepararSubidaPruebas } from "@/app/(app)/despacho-ciudad/cambios/flujo-actions";
import { filtrarProductosEnvio, mismosDelPedido } from "@/lib/postventa/buscar-producto-envio";
import { BANCOS, cuentaSolicitud, faltaEnPlantilla, MAX_CAMBIOS_PEDIDO, nombreEtapa, TIPOS_SOLICITUD, type Deduccion, type TipoSolicitud } from "@/lib/postventa/flujo";
import type { PedidoPlantilla } from "@/lib/postventa/plantilla-datos";
import { tiendasDePostventa } from "@/lib/postventa/reglas";
import { useListasEspacio } from "@/components/espacio-contexto";
import { SubirArchivosSolicitud, type ArchivoSubido } from "./subir-archivos-solicitud";

const MOTIVOS = [
  "No es lo que esperaba",
  "Quiere otra variante, talla o graduación",
  "El producto no funciona",
  "Defecto de fábrica",
  "Llegó roto o dañado",
  "No le llegó el producto correcto",
  "Pedido incompleto (falta un producto)",
  "Cantidad incorrecta",
  "El pedido no se pudo entregar",
];

const plata = (n: number) => `$${n.toFixed(2)}`;
const numero = (v: string) => (v.trim() && Number.isFinite(Number(v.replace(",", "."))) ? Math.max(0, Number(v.replace(",", "."))) : 0);
const fechaTexto = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");
const PREGUNTA: Record<TipoSolicitud, string> = {
  reembolso: "¿Qué productos se le reembolsan?",
  cambio: "¿Qué producto se cambia?",
  retiro: "¿Qué se retira?",
  complemento: "¿Qué faltó?",
};

/**
 * Cambios y reembolsos › plantilla única (28 dic 2026, pedido de María José; pantalla 2 de su PDF). La llena atención al cliente: con la tienda y el número
 * salen los productos y el total del pedido; se elige la solicitud (reembolso, cambio, retiro o complemento), se marcan los productos, el motivo, el
 * responsable, las pruebas y la cuenta en un solo cuadro. En un reembolso, la cuenta para la transferencia (desde el 29 dic 2026 no hay saldo a favor). Las mismas reglas que el
 * servidor (`faltaEnPlantilla`) dicen qué falta antes de crearla.
 */
export function PlantillaSolicitud({ hoy, inicial }: { hoy: string; inicial: { ordenId: string | null; tienda: string | null; pedido: PedidoPlantilla | null } }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [ocupado, empezar] = useTransition();
  const tiendas = tiendasDePostventa(useListasEspacio());
  const [tienda, setTienda] = useState(inicial.tienda ?? tiendas[0]?.nombre ?? "");
  const [numeroPedido, setNumeroPedido] = useState(inicial.pedido?.numero.replace(/^#/, "") ?? "");
  const [pedido, setPedido] = useState<PedidoPlantilla | null | undefined>(inicial.pedido ?? undefined);
  const [tipo, setTipo] = useState<TipoSolicitud | null>(null);
  const [marcadas, setMarcadas] = useState<Record<number, number>>({});
  const [enviar, setEnviar] = useState<{ varianteId: string; cantidad: number }[]>([]);
  const [buscarProducto, setBuscarProducto] = useState("");
  const [motivo, setMotivo] = useState("");
  const [causa, setCausa] = useState<string | null>(null);
  const [observacion, setObservacion] = useState("");
  const [fecha, setFecha] = useState(hoy);
  const [pruebas, setPruebas] = useState<ArchivoSubido[]>([]);
  const [penal, setPenal] = useState("");
  const [penalMotivo, setPenalMotivo] = useState("");
  const [deducciones, setDeducciones] = useState<{ monto: string; motivo: string }[]>([]);
  // Siempre por transferencia (29 dic 2026): el saldo a favor ya no va en los reembolsos de clientes.
  const [pago] = useState<"transferencia" | "saldo" | null>("transferencia");
  const [banco, setBanco] = useState("");
  const [bancoOtro, setBancoOtro] = useState("");
  const [tipoCuenta, setTipoCuenta] = useState("");
  const [numeroCuenta, setNumeroCuenta] = useState("");
  const [titular, setTitular] = useState("");
  const [saldoPedido, setSaldoPedido] = useState("");
  const [saldoMonto, setSaldoMonto] = useState("");
  const [intento, setIntento] = useState(false);

  // Al cambiar de pedido, se empieza de nuevo con lo marcado.
  const [pedidoPrevio, setPedidoPrevio] = useState(pedido);
  if (pedidoPrevio !== pedido) {
    setPedidoPrevio(pedido);
    setMarcadas({});
    setEnviar([]);
  }

  const buscar = (t = tienda, n = numeroPedido) => {
    if (n.replace(/\D/g, "").length < 3) return setPedido(undefined);
    empezar(async () => {
      const r = await pedidoParaPlantilla({ tienda: t, numero: n });
      if ("error" in r) return mostrarToast(r.error, "destructive");
      setPedido(r.pedido);
    });
  };

  useEffect(() => {
    if (!inicial.ordenId || inicial.pedido) return;
    let vivo = true;
    pedidoParaPlantilla({ ordenId: inicial.ordenId }).then((r) => {
      if (!vivo || "error" in r) return;
      setPedido(r.pedido);
      if (r.tienda) setTienda(r.tienda);
      if (r.pedido) setNumeroPedido(r.pedido.numero.replace(/^#/, ""));
    });
    return () => {
      vivo = false;
    };
  }, [inicial.ordenId, inicial.pedido]);

  const lineasElegidas = (pedido?.lineas ?? []).filter((l) => marcadas[l.linea]).map((l) => ({ linea: l.linea, producto: l.producto, cantidad: marcadas[l.linea], precio: tipo === "cambio" ? l.precioVenta : (l.precioPagado ?? l.precioVenta) }));
  const enviarElegido = enviar.map((e) => {
    const p = pedido?.productos.find((x) => x.varianteId === e.varianteId);
    return { varianteId: e.varianteId, producto: p?.nombre ?? "", cantidad: e.cantidad, precio: p?.precio ?? null, disponible: p?.disponible ?? null };
  });
  const productosTotal = Math.round(lineasElegidas.reduce((t, l) => t + (l.precio ?? 0) * l.cantidad, 0) * 100) / 100;
  const dedNum: Deduccion[] = deducciones.map((d) => ({ monto: numero(d.monto), motivo: d.motivo })).filter((d) => d.monto > 0 || d.motivo.trim());
  const cuenta = tipo ? cuentaSolicitud({ tipo, productos: productosTotal, penalizacion: numero(penal), envio: null, envioCobrado: false, deducciones: dedNum }) : null;
  const plantilla = {
    tipo,
    lineas: lineasElegidas,
    enviar: enviarElegido,
    causa,
    motivo,
    pruebas: pruebas.length,
    penalizacion: numero(penal),
    penalizacionMotivo: penalMotivo,
    deducciones: dedNum,
    pago: tipo === "reembolso" ? pago : null,
    banco,
    bancoOtro,
    tipoCuenta,
    numeroCuenta,
    titular,
    saldoPedido,
    saldoMonto: saldoMonto.trim() ? numero(saldoMonto) : null,
    total: cuenta?.total ?? 0,
  };
  const faltaBase = !pedido ? "Escribe la tienda y el número del pedido." : faltaEnPlantilla(plantilla);
  // Lo escrito en el buscador no cuenta hasta pulsar el producto en la lista: se dice, en vez de repetir «elige lo que se envía» a quien ya escribió.
  const falta = faltaBase && tipo === "cambio" && !enviar.length && buscarProducto.trim() ? "Escribiste el producto pero falta pulsarlo en la lista para elegirlo." : faltaBase;
  const transferir = tipo === "reembolso" && cuenta ? (pago === "saldo" ? Math.max(0, Math.round((cuenta.total - numero(saldoMonto)) * 100) / 100) : cuenta.total) : 0;
  const sinPermisoTipo = (t: TipoSolicitud) => (pedido && !pedido.entregado ? (pedido.prepagado && t === "reembolso" ? null : "Solo con el pedido entregado") : t === "cambio" && pedido && pedido.cambios >= MAX_CAMBIOS_PEDIDO ? `Ya tiene ${MAX_CAMBIOS_PEDIDO} cambios` : null);

  const productosFiltrados = useMemo(() => {
    const q = buscarProducto.trim().toLowerCase();
    if (!pedido || !q) return [];
    return filtrarProductosEnvio(pedido.productos, q);
  }, [buscarProducto, pedido]);
  const mismos = useMemo(() => (pedido ? mismosDelPedido(pedido.productos, pedido.lineas).filter((p) => !enviar.some((e) => e.varianteId === p.varianteId)) : []), [pedido, enviar]);
  const elegirEnviar = (varianteId: string) => {
    setEnviar((es) => (es.some((x) => x.varianteId === varianteId) ? es : [...es, { varianteId, cantidad: 1 }]));
    setBuscarProducto("");
  };

  const crear = () => {
    setIntento(true);
    if (falta || !pedido || !tipo) return mostrarToast(falta ?? "Revisa la plantilla.", "destructive");
    empezar(async () => {
      const r = await crearSolicitudPlantilla({
        tienda,
        numero: pedido.numero,
        ordenId: pedido.ordenId,
        tipo,
        lineas: lineasElegidas.map((l) => ({ linea: l.linea, cantidad: l.cantidad })),
        enviar: enviar,
        causa,
        motivo,
        observacion,
        fecha: fecha || null,
        pruebas: pruebas.map((p) => p.ruta),
        penalizacion: numero(penal),
        penalizacionMotivo: penalMotivo,
        deducciones: dedNum,
        pago: tipo === "reembolso" ? pago : null,
        banco,
        bancoOtro,
        tipoCuenta,
        numeroCuenta,
        titular,
        saldoPedido,
        saldoMonto: saldoMonto.trim() ? numero(saldoMonto) : null,
      });
      if (r.error) return mostrarToast(r.error, "destructive");
      mostrarToast("Solicitud creada: queda por validar en Despacho.", "success");
      router.push(`/despacho-ciudad/cambios?caso=${r.itemId}`);
    });
  };

  const chip = (activo: boolean) => `min-h-9 rounded-full border px-3.5 text-[13px] font-medium ${anilloFoco} ${activo ? "border-primario bg-primario-suave text-primario" : "border-border bg-card text-foreground-soft hover:bg-muted"} disabled:cursor-not-allowed disabled:opacity-50`;
  const tarjeta = "flex flex-col gap-3 rounded-xl border border-border bg-card p-4";
  const etiqueta = "flex flex-col gap-1 text-[13px] font-semibold";
  const titulo = "m-0 text-[14px] font-bold";
  const fila = "flex items-center justify-between gap-3 border-b border-border/50 py-1.5 text-[13px]";

  return (
    <div className="grid grid-cols-1 items-start gap-4 min-[1200px]:grid-cols-[minmax(0,1fr)_380px]">
      <div className="flex flex-col gap-3">
        <section className={tarjeta} aria-labelledby="p-pedido">
          <h2 id="p-pedido" className={titulo}>
            El pedido
          </h2>
          <div className="flex flex-wrap items-end gap-3">
            <label className={`${etiqueta} basis-40`}>
              Tienda
              <select
                value={tienda}
                onChange={(e) => {
                  setTienda(e.target.value);
                  buscar(e.target.value);
                }}
                className={fieldClass}
              >
                {tiendas.map((t) => (
                  <option key={t.nombre} value={t.nombre}>
                    {t.nombre}
                  </option>
                ))}
              </select>
            </label>
            <label className={`${etiqueta} basis-48`}>
              Número de pedido
              <input value={numeroPedido} onChange={(e) => setNumeroPedido(e.target.value)} onBlur={() => buscar()} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), buscar())} placeholder="Ej. 1234" className={fieldClass} />
            </label>
            <button type="button" onClick={() => buscar()} disabled={ocupado} className={`min-h-10 rounded-md border border-border px-3 text-sm ${anilloFoco}`}>
              Buscar
            </button>
          </div>
          {pedido === null && <p className="m-0 rounded-md bg-warning-soft px-3 py-2 text-xs">No se encontró ese pedido de {tienda} en Pedidos de tienda: revisa el número.</p>}
          {pedido && (
            <div className="rounded-lg border border-primario/30 bg-primario-suave/40 px-3 py-2 text-[13px]">
              Encontrado en Pedidos de tienda: <b>#{pedido.numero.replace(/^#/, "")}</b> · {pedido.lineas.length} producto{pedido.lineas.length === 1 ? "" : "s"}, {plata(pedido.total)}
              {pedido.entregado ? `, entregado${pedido.entregadoEl ? ` el ${fechaTexto(pedido.entregadoEl)}` : ""}` : pedido.prepagado ? ", pagado por adelantado y sin entregar" : `, ${pedido.estado || "sin entregar"}`}.
              {pedido.aviso && <div className="mt-1 text-xs font-medium text-destructive">{pedido.aviso}</div>}
              {pedido.solicitudes.length > 0 && (
                <div className="mt-1 text-xs text-muted-foreground">
                  Ya tiene: {pedido.solicitudes.map((s) => `${s.codigo ?? (s.tipo ? TIPOS_SOLICITUD.find((t) => t.clave === s.tipo)?.nombre : "Solicitud")} (${nombreEtapa(s.etapa)})`).join(" · ")}
                </div>
              )}
            </div>
          )}
        </section>

        <section className={tarjeta} aria-labelledby="p-tipo">
          <h2 id="p-tipo" className={titulo}>
            Solicitud
          </h2>
          <div role="group" aria-label="Solicitud" className="flex flex-wrap gap-1.5">
            {TIPOS_SOLICITUD.map((t) => {
              const no = sinPermisoTipo(t.clave);
              return (
                <button key={t.clave} type="button" aria-pressed={tipo === t.clave} disabled={!!no} title={no ?? t.que} onClick={() => setTipo(t.clave)} className={chip(tipo === t.clave)}>
                  {t.nombre}
                </button>
              );
            })}
          </div>
          {tipo && <p className="m-0 text-xs text-muted-foreground">{TIPOS_SOLICITUD.find((t) => t.clave === tipo)?.que}</p>}
          {tipo === "cambio" && <p className="m-0 text-xs text-muted-foreground">Máximo {MAX_CAMBIOS_PEDIDO} cambios por pedido y dentro de los 10 días desde la entrega.</p>}
        </section>

        {tipo && pedido && (
          <section className={tarjeta} aria-labelledby="p-productos">
            <div className="flex items-center justify-between gap-2">
              <h2 id="p-productos" className={titulo}>
                {PREGUNTA[tipo]}
              </h2>
              <button type="button" onClick={() => setMarcadas(Object.fromEntries(pedido.lineas.map((l) => [l.linea, l.cantidad])))} className={`text-xs font-medium text-primario underline-offset-2 hover:underline ${anilloFoco}`}>
                Marcar todos
              </button>
            </div>
            {pedido.lineas.map((l) => {
              const marcado = !!marcadas[l.linea];
              const precio = tipo === "cambio" ? l.precioVenta : (l.precioPagado ?? l.precioVenta);
              return (
                <div key={l.linea} className="grid grid-cols-[1fr_72px_80px] items-center gap-2 text-[13px]">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={marcado} onChange={(e) => setMarcadas((m) => ({ ...m, [l.linea]: e.target.checked ? l.cantidad : 0 }))} />
                    {l.producto}
                  </label>
                  <input
                    value={marcado ? marcadas[l.linea] : l.cantidad}
                    disabled={!marcado}
                    inputMode="numeric"
                    aria-label={`Unidades de ${l.producto}`}
                    onChange={(e) => setMarcadas((m) => ({ ...m, [l.linea]: Math.min(l.cantidad, Math.max(1, Math.round(Number(e.target.value) || 1))) }))}
                    className={`${fieldClass} text-right`}
                  />
                  <span className="text-right tabular-nums">{precio === null ? "sin precio" : plata(precio)}</span>
                </div>
              );
            })}

            {tipo === "cambio" && (
              <div className="flex flex-col gap-2 border-t border-border pt-3">
                <h3 className="m-0 text-[13px] font-semibold">Lo que se le envía</h3>
                <p className="m-0 text-xs text-muted-foreground">Mismo producto, otra variante u otro producto del mismo precio de venta, con lo que hay en {pedido.bodega ?? "la bodega"}.</p>
                {mismos.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-muted-foreground">El mismo:</span>
                    {mismos.map((p) => (
                      <button key={p.varianteId} type="button" onClick={() => elegirEnviar(p.varianteId)} className={`${chip(false)} max-w-full truncate`}>
                        {p.nombre}
                      </button>
                    ))}
                  </div>
                )}
                <input
                  value={buscarProducto}
                  onChange={(e) => setBuscarProducto(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    const primero = productosFiltrados.find((p) => p.disponible === null || p.disponible >= 1);
                    if (primero) elegirEnviar(primero.varianteId);
                  }}
                  placeholder="Busca el producto y púlsalo para elegirlo"
                  aria-label="Buscar el producto que se envía"
                  className={fieldClass}
                />
                {buscarProducto.trim() && productosFiltrados.length === 0 && (
                  <p role="status" className="m-0 text-xs text-destructive">
                    No hay un producto activo con «{buscarProducto.trim().slice(0, 60)}»{pedido.bodega ? ` en ${pedido.bodega}` : ""}. Prueba con una o dos palabras del nombre.
                  </p>
                )}
                {productosFiltrados.length > 0 && (
                  <ul className="m-0 flex max-h-56 list-none flex-col overflow-y-auto rounded-md border border-border p-0">
                    {productosFiltrados.map((p) => {
                      const sinStock = p.disponible !== null && p.disponible < 1;
                      return (
                        <li key={p.varianteId}>
                          <button
                            type="button"
                            disabled={sinStock}
                            onClick={() => elegirEnviar(p.varianteId)}
                            className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[13px] hover:bg-muted disabled:cursor-not-allowed disabled:text-muted-foreground ${anilloFoco}`}
                          >
                            <span>{p.nombre}</span>
                            <span className="shrink-0 text-xs tabular-nums">
                              {p.precio === null ? "sin precio" : plata(p.precio)} · {p.disponible === null ? "stock sin dato" : sinStock ? "sin stock" : `${p.disponible} en bodega`}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {enviarElegido.map((e) => (
                  <div key={e.varianteId} className="grid grid-cols-[1fr_72px_80px_auto] items-center gap-2 text-[13px]">
                    <span>{e.producto}</span>
                    <input
                      value={e.cantidad}
                      inputMode="numeric"
                      aria-label={`Unidades de ${e.producto}`}
                      onChange={(ev) => setEnviar((es) => es.map((x) => (x.varianteId === e.varianteId ? { ...x, cantidad: Math.max(1, Math.round(Number(ev.target.value) || 1)) } : x)))}
                      className={`${fieldClass} text-right`}
                    />
                    <span className="text-right tabular-nums">{e.precio === null ? "sin precio" : plata(e.precio)}</span>
                    <button type="button" onClick={() => setEnviar((es) => es.filter((x) => x.varianteId !== e.varianteId))} aria-label={`Quitar ${e.producto}`} className={`rounded-md border border-border px-2 py-1 text-xs ${anilloFoco}`}>
                      Quitar
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {tipo && (
          <section className={tarjeta} aria-labelledby="p-motivo">
            <h2 id="p-motivo" className={titulo}>
              Motivo y responsable
            </h2>
            <label className={etiqueta}>
              Motivo
              <input value={motivo} onChange={(e) => setMotivo(e.target.value)} list="motivos-solicitud" placeholder="Elige o escribe el motivo" className={`${fieldClass} font-normal`} />
              <datalist id="motivos-solicitud">
                {MOTIVOS.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </label>
            <div className={etiqueta}>
              Responsable
              <div role="group" aria-label="Responsable" className="flex gap-1.5">
                {["Cliente", "Tienda"].map((c) => (
                  <button key={c} type="button" aria-pressed={causa === c} onClick={() => setCausa(c)} className={chip(causa === c)}>
                    {c}
                  </button>
                ))}
              </div>
            </div>
            <label className={etiqueta}>
              Observación <span className="text-xs font-normal text-muted-foreground">(lo que dijo el cliente)</span>
              <textarea value={observacion} onChange={(e) => setObservacion(e.target.value)} rows={2} maxLength={500} className={`${fieldClass} resize-y font-normal`} />
            </label>
            <label className={`${etiqueta} max-w-56`}>
              Fecha acordada con el cliente
              <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={fieldClass} />
            </label>
          </section>
        )}

        {tipo === "reembolso" && (
          <section className={tarjeta} aria-labelledby="p-pago">
            <h2 id="p-pago" className={titulo}>
              Cuenta para la transferencia
            </h2>
            <p className="m-0 text-xs text-muted-foreground">Al cliente siempre se le devuelve el dinero por transferencia.</p>
            {pago === "saldo" && (
              <div className="flex flex-wrap gap-3">
                <label className={`${etiqueta} basis-40`}>
                  Pedido nuevo donde se usa
                  <input value={saldoPedido} onChange={(e) => setSaldoPedido(e.target.value)} placeholder="#1500" className={`${fieldClass} font-normal`} />
                </label>
                <label className={`${etiqueta} basis-32`}>
                  Saldo que se usa ($)
                  <input value={saldoMonto} onChange={(e) => setSaldoMonto(e.target.value)} inputMode="decimal" className={`${fieldClass} font-normal`} />
                </label>
                {transferir > 0 && <p className="m-0 basis-full text-xs text-muted-foreground">Sobran {plata(transferir)}: se le transfieren. Llena la cuenta.</p>}
              </div>
            )}
            {(pago === "transferencia" || (pago === "saldo" && transferir > 0)) && (
              <div className="grid grid-cols-1 gap-3 min-[640px]:grid-cols-2">
                <label className={etiqueta}>
                  Banco
                  <select value={banco} onChange={(e) => setBanco(e.target.value)} className={`${fieldClass} font-normal`}>
                    <option value="">Elegir</option>
                    {BANCOS.map((b) => (
                      <option key={b}>{b}</option>
                    ))}
                  </select>
                </label>
                {banco === "Otro" && (
                  <label className={etiqueta}>
                    ¿Cuál banco?
                    <input value={bancoOtro} onChange={(e) => setBancoOtro(e.target.value)} placeholder="Escribe el nombre" className={`${fieldClass} font-normal`} />
                  </label>
                )}
                <label className={etiqueta}>
                  Tipo de cuenta
                  <select value={tipoCuenta} onChange={(e) => setTipoCuenta(e.target.value)} className={`${fieldClass} font-normal`}>
                    <option value="">Elegir</option>
                    <option>Ahorro</option>
                    <option>Corriente</option>
                  </select>
                </label>
                <label className={etiqueta}>
                  Número de cuenta
                  <input value={numeroCuenta} onChange={(e) => setNumeroCuenta(e.target.value)} inputMode="numeric" autoComplete="off" className={`${fieldClass} font-normal`} />
                </label>
                <label className={etiqueta}>
                  Nombre del titular
                  <input value={titular} onChange={(e) => setTitular(e.target.value)} autoComplete="off" className={`${fieldClass} font-normal`} />
                </label>
              </div>
            )}
            <p className="m-0 text-xs text-muted-foreground">Sin Yappy. Los datos de pago solo los ve Finanzas y se borran después de pagar.</p>
          </section>
        )}

        {tipo && (
          <section className={tarjeta} aria-labelledby="p-pruebas">
            <h2 id="p-pruebas" className={titulo}>
              Pruebas <span className="text-xs font-normal text-destructive">(obligatorias)</span>
            </h2>
            <SubirArchivosSolicitud archivos={pruebas} alCambiar={setPruebas} preparar={prepararSubidaPruebas} etiqueta="Pruebas de la solicitud" obligatorio={intento} />
          </section>
        )}
      </div>

      <aside aria-label="La cuenta" className={`${tarjeta} min-[1200px]:sticky min-[1200px]:top-4`}>
        <h2 className={titulo}>{tipo === "reembolso" ? "Total a reembolsar" : "La cuenta"}</h2>
        {pedido && (
          <div className={fila}>
            <span className="text-muted-foreground">Total del pedido</span>
            <span className="tabular-nums">{plata(pedido.total)}</span>
          </div>
        )}
        {tipo === "reembolso" && (
          <div className={fila}>
            <span className="text-muted-foreground">Productos marcados</span>
            <span className="tabular-nums">{plata(productosTotal)}</span>
          </div>
        )}
        <div className="flex flex-col gap-1 border-b border-border/50 py-1.5 text-[13px]">
          <div className="flex items-center justify-between gap-3">
            <span>Penalización</span>
            <input value={penal} onChange={(e) => setPenal(e.target.value)} inputMode="decimal" placeholder="0.00" aria-label="Penalización" className={`${fieldClass} max-w-24 text-right`} />
          </div>
          {numero(penal) > 0 && <input value={penalMotivo} onChange={(e) => setPenalMotivo(e.target.value)} placeholder="Motivo de la penalización" aria-label="Motivo de la penalización" className={`${fieldClass} text-xs`} />}
        </div>
        <div className={fila}>
          <span>Envío, si se le cobra</span>
          <span className="text-xs text-muted-foreground">lo pone Despacho</span>
        </div>
        {deducciones.map((d, i) => (
          <div key={i} className="flex flex-col gap-1 border-b border-border/50 py-1.5 text-[13px]">
            <div className="flex items-center justify-between gap-3">
              <span>Otra deducción</span>
              <span className="flex items-center gap-1">
                <input value={d.monto} onChange={(e) => setDeducciones((ds) => ds.map((x, k) => (k === i ? { ...x, monto: e.target.value } : x)))} inputMode="decimal" placeholder="0.00" aria-label={`Deducción ${i + 1}`} className={`${fieldClass} max-w-24 text-right`} />
                <button type="button" onClick={() => setDeducciones((ds) => ds.filter((_, k) => k !== i))} aria-label={`Quitar la deducción ${i + 1}`} className={`rounded px-1 text-muted-foreground hover:text-foreground ${anilloFoco}`}>
                  ×
                </button>
              </span>
            </div>
            <input value={d.motivo} onChange={(e) => setDeducciones((ds) => ds.map((x, k) => (k === i ? { ...x, motivo: e.target.value } : x)))} placeholder="Motivo" aria-label={`Motivo de la deducción ${i + 1}`} className={`${fieldClass} text-xs`} />
          </div>
        ))}
        {deducciones.length < 5 && (
          <button type="button" onClick={() => setDeducciones((ds) => [...ds, { monto: "", motivo: "" }])} className={`self-start text-xs font-medium text-primario hover:underline ${anilloFoco}`}>
            + Agregar otra deducción
          </button>
        )}
        <div className="flex items-center justify-between gap-3 rounded-lg bg-primario-suave px-3 py-2 text-[14px] font-bold text-primario">
          <span>{tipo === "reembolso" ? "Se le reembolsa" : "Cobra el repartidor"}</span>
          <span className="tabular-nums">{plata(cuenta?.total ?? 0)}</span>
        </div>
        {tipo !== "reembolso" && <p className="m-0 text-xs text-muted-foreground">Más el envío, si Despacho decide cobrárselo al cliente.</p>}
        {intento && falta && (
          <p role="alert" className="m-0 text-xs text-destructive">
            {falta}
          </p>
        )}
        <button type="button" onClick={crear} disabled={ocupado} className={`boton-neon min-h-10 rounded-md px-4 text-sm font-medium text-white ${anilloFoco}`}>
          {ocupado ? "Creando…" : "Crear solicitud"}
        </button>
        <Link href="/despacho-ciudad/cambios" className={`text-center text-xs text-muted-foreground hover:underline ${anilloFoco}`}>
          Volver a la lista
        </Link>
      </aside>
    </div>
  );
}
