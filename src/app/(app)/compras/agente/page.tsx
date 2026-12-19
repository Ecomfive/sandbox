import Link from "next/link";
import { CabeceraTarjeta, Indicador, TableroIndicadores, claseTdLista, claseThLista } from "@/components/panel/piezas-panel";
import { anilloFoco } from "@/components/ui/field";
import { Pagina } from "@/components/ui/pagina";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { requireModulo } from "@/lib/auth";
import { AGENTE, DIAS_DATOS_VIEJOS } from "@/lib/agentes/compras/ejecutar";
import { hoyPanama, diasEntre } from "@/lib/agentes/compras/datos";
import type { Aviso } from "@/lib/agentes/compras/avisos";
import { getPaisActual } from "@/lib/pais";
import { esAdministrador } from "@/lib/permisos/acceso";
import { fechaHoraLectura } from "@/lib/publicaciones/sincronizar-dropi";
import { createServiceClient } from "@/lib/supabase/server";
import { BotonesAgente } from "./botones-agente";

export const metadata = { title: "Agente de Compras · Compras" };

export const dynamic = "force-dynamic";

const entero = (n: number) => n.toLocaleString("es-PA", { maximumFractionDigits: 0 });
const decimal = (n: number) => n.toLocaleString("es-PA", { maximumFractionDigits: 1 });

const ESTADO: Record<string, { texto: string; clase: string }> = {
  ok: { texto: "Todo alcanza", clase: "text-success" },
  con_avisos: { texto: "Con avisos", clase: "text-warning" },
  datos_viejos: { texto: "Datos viejos", clase: "text-warning" },
  error: { texto: "Falló", clase: "text-destructive" },
  apagado: { texto: "Apagado", clase: "text-muted-foreground" },
};

const NIVEL: Record<string, { texto: string; clase: string; orden: number }> = {
  urgente: { texto: "Urgente", clase: "border-destructive/40 bg-destructive/10 text-destructive", orden: 0 },
  pedir: { texto: "Pedir ya", clase: "border-warning/40 bg-warning/10 text-warning", orden: 1 },
  vigilar: { texto: "Vigilar", clase: "border-border bg-muted text-muted-foreground", orden: 2 },
};

const TENDENCIA = { sube: "↗ sube", baja: "↘ baja", estable: "→ estable" } as const;

const ETIQUETA_ACCION: Record<string, string> = {
  aviso_nuevo: "Aviso nuevo",
  aviso_subio: "Subió de nivel",
  aviso_sigue: "Sin cambios",
  aviso_cerrado: "Cerrado",
  datos_viejos: "Datos",
  notificacion: "Notificó",
  resumen_ia: "Resumen IA",
  error: "Problema",
};

type Fila = Record<string, unknown>;

/**
 * Compras › Agente (19 dic 2026): el agente de Compras. Cada mañana compara lo que se vende en Dropi con el stock y con lo que viene en
 * compras abiertas, y avisa qué pedir antes de que se agote. En esta etapa solo observa y reporta; esta página muestra lo que encontró, lo
 * que hizo en cada corrida y por qué. Solo un administrador lo enciende, lo apaga o lo corre a mano.
 */
export default async function AgenteComprasPage() {
  const usuario = await requireModulo("compras");
  const admin = esAdministrador(usuario);
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);

  const [cfg, corridas, avisosR] = await Promise.all([
    supabase.from("agente_config").select("activo, parametros").eq("agente", AGENTE).maybeSingle(),
    supabase.from("agente_ejecuciones").select("id, origen, iniciada_en, terminada_en, estado, datos_al, resumen, metricas, error").eq("agente", AGENTE).eq("pais_id", pais.id).order("iniciada_en", { ascending: false }).limit(15),
    supabase.from("agente_alertas").select("clave, nivel, nombre, datos, abierta_en").eq("agente", AGENTE).eq("pais_id", pais.id).eq("estado", "abierta"),
  ]);

  if (cfg.error || corridas.error || avisosR.error) {
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoPagina titulo="Agente de Compras" oculto />
        <p role="status" className="rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
          El agente de Compras todavía no está instalado en la base: falta correr la migración 1044.
        </p>
      </Pagina>
    );
  }

  const activo = cfg.data ? !!cfg.data.activo : true;
  const paisesActivos = ((cfg.data?.parametros as { paises?: string[] } | null)?.paises ?? ["PA"]) as string[];
  const avisa = (cfg.data?.parametros as { avisar?: boolean } | null)?.avisar === true;
  const vigilaEstePais = paisesActivos.includes(pais.codigo);
  const ultima = ((corridas.data ?? []) as Fila[])[0] ?? null;
  const acciones = ultima
    ? ((await supabase.from("agente_acciones").select("tipo, titulo, detalle, creado_en").eq("ejecucion_id", String(ultima.id)).order("creado_en")).data ?? ([] as Fila[]))
    : [];
  const avisos = ((avisosR.data ?? []) as Fila[])
    .map((a) => ({ nivel: String(a.nivel), abierta: String(a.abierta_en), a: a.datos as Aviso }))
    .sort((x, y) => (NIVEL[x.nivel]?.orden ?? 9) - (NIVEL[y.nivel]?.orden ?? 9) || (x.a.diasConLoQueViene ?? 0) - (y.a.diasConLoQueViene ?? 0));
  const n = (nivel: string) => avisos.filter((a) => a.nivel === nivel).length;

  const datosAl = ultima?.datos_al ? String(ultima.datos_al) : null;
  const atraso = datosAl ? diasEntre(datosAl, hoyPanama()) : null;
  const metricas = (ultima?.metricas ?? {}) as Record<string, number | boolean>;

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoPagina titulo="Agente de Compras" oculto />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex max-w-[75ch] flex-col gap-1.5">
          <h2 className="text-2xl font-bold tracking-tight">Agente de Compras</h2>
          <p className="text-sm text-muted-foreground">
            Cada mañana (7:00, hora de Panamá) compara lo que se vende en Dropi con el stock y con lo que ya viene en compras, y avisa qué pedir antes de que se agote. Por ahora solo observa y reporta: no crea ni cambia compras.
          </p>
          <p className="text-xs text-muted-foreground">
            {activo ? "Encendido" : "Apagado"} · {avisa ? "avisa al equipo de Compras" : "todavía no avisa al equipo (solo lo ves tú)"} · {vigilaEstePais ? `vigila ${pais.nombre}` : `no vigila ${pais.nombre} todavía (solo ${paisesActivos.join(", ")}): lo que corras a mano aquí queda anotado`}
            {ultima ? ` · última revisión ${fechaHoraLectura(String(ultima.iniciada_en))}` : " · todavía no ha corrido"}
          </p>
        </div>
        {admin && <BotonesAgente activo={activo} avisa={avisa} />}
      </header>

      {ultima && atraso !== null && atraso > 2 && (
        <p role="alert" className={`rounded-lg border border-border bg-card px-4 py-3 text-sm ${atraso > DIAS_DATOS_VIEJOS ? "text-destructive" : "text-warning"}`}>
          Las ventas de Dropi {pais.nombre} llegan hasta el {datosAl} (hace {atraso} días).{" "}
          {atraso > DIAS_DATOS_VIEJOS ? "Con tanto atraso el agente no decide nada." : "Decide con ellas, pero conviene actualizarlas."} Se actualizan desde «Actualizar datos».
        </p>
      )}

      <TableroIndicadores etiqueta="Indicadores">
        <Indicador titulo="Urgentes" valor={entero(n("urgente"))} detalle="se agotan antes de que llegue una compra nueva" punto={n("urgente") ? "peligro" : undefined} />
        <Indicador titulo="Pedir ya" valor={entero(n("pedir"))} detalle="alcanzan, pero sin margen de seguridad" punto={n("pedir") ? "aviso" : undefined} />
        <Indicador titulo="Vigilar" valor={entero(n("vigilar"))} detalle="alcanzan, a menos de 15 días de pedir" />
        <Indicador titulo="Productos revisados" valor={ultima && metricas.evaluados !== undefined ? entero(Number(metricas.evaluados)) : "—"} detalle="activos y con ventas" />
      </TableroIndicadores>

      {ultima?.resumen ? (
        <section aria-labelledby="ag-resumen" className="rounded-[10px] border border-border bg-card">
          <CabeceraTarjeta id="ag-resumen" titulo="Lo que dice el agente" />
          <p className="px-3.5 py-3 text-sm leading-relaxed whitespace-pre-line">{String(ultima.resumen)}</p>
          {metricas.ia === false && ultima.estado !== "datos_viejos" && <p className="px-3.5 pb-3 text-xs text-muted-foreground">Texto armado por el sistema: la IA no pudo escribir el resumen esta vez.</p>}
        </section>
      ) : null}

      <section aria-labelledby="ag-avisos" className="min-w-0 rounded-[10px] border border-border bg-card">
        <CabeceraTarjeta id="ag-avisos" titulo={`Productos por pedir (${avisos.length})`} />
        {avisos.length === 0 ? (
          <p className="px-3.5 py-8 text-center text-sm text-muted-foreground">{ultima ? "Nada por pedir: todo lo que se vende alcanza hasta que llegue una compra nueva." : "Cuando el agente corra, aquí verás lo que no alcanza."}</p>
        ) : (
          <div role="region" aria-label="Productos por pedir" tabIndex={0} className={`overflow-x-auto ${anilloFoco}`}>
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={claseThLista}>Producto</th>
                  <th className={claseThLista}>Nivel</th>
                  <th className={`${claseThLista} text-right`}>Stock</th>
                  <th className={`${claseThLista} text-right`}>Vende por día</th>
                  <th className={`${claseThLista} text-right`}>Alcanza</th>
                  <th className={`${claseThLista} text-right`}>Compra nueva tarda</th>
                  <th className={claseThLista}>Ya viene</th>
                  <th className={`${claseThLista} text-right`}>Sugerido</th>
                  <th className={claseThLista}>
                    <span className="sr-only">Acción</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {avisos.map(({ nivel, a }) => (
                  <tr key={a.clave}>
                    <td className={`${claseTdLista} whitespace-normal`}>
                      <span className="flex min-w-[14rem] max-w-[24rem] flex-col">
                        <span className="font-medium">{a.nombre}</span>
                        <span className="text-xs text-muted-foreground">{a.motivo}</span>
                        <span className="font-mono text-xs text-muted-foreground">{a.codigo}</span>
                      </span>
                    </td>
                    <td className={claseTdLista}>
                      <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${NIVEL[nivel]?.clase ?? ""}`}>{NIVEL[nivel]?.texto ?? nivel}</span>
                    </td>
                    <td className={`${claseTdLista} text-right tabular-nums ${a.stock <= 0 ? "font-semibold text-destructive" : ""}`}>{entero(a.stock)}</td>
                    <td className={`${claseTdLista} text-right tabular-nums`}>
                      {decimal(a.porDia)}
                      <span className="block text-xs text-muted-foreground">
                        {a.agotado ? "estaba agotado" : TENDENCIA[a.tendencia]}
                        {a.confianza === "baja" ? " · poca venta" : ""}
                      </span>
                    </td>
                    <td className={`${claseTdLista} text-right tabular-nums`}>
                      {a.diasStock === null ? "—" : `${entero(a.diasStock)} días`}
                      {a.enCamino > 0 && a.diasConLoQueViene !== null && <span className="block text-xs text-muted-foreground">{entero(a.diasConLoQueViene)} con lo que viene</span>}
                    </td>
                    <td className={`${claseTdLista} text-right tabular-nums`}>
                      {a.plazoDias} días
                      <span className="block text-xs text-muted-foreground">{a.plazoOrigen === "producto" ? "sus compras" : a.plazoOrigen === "pais" ? "mediana del país" : "valor por defecto"}</span>
                    </td>
                    <td className={`${claseTdLista} whitespace-normal`}>
                      {a.comprasEnCamino.length > 0 || a.cotizaciones.length > 0 ? (
                        <span className="flex min-w-[10rem] flex-col text-xs">
                          {a.comprasEnCamino.slice(0, 2).map((c) => (
                            <span key={c.numero}>
                              <span className="font-medium tabular-nums">{entero(c.unidades)} u.</span> <span className="text-muted-foreground">{c.numero}</span>
                            </span>
                          ))}
                          {a.cotizaciones.slice(0, 2).map((c) => (
                            <span key={c.numero} className="text-muted-foreground">
                              En cotización: {entero(c.unidades)} u. {c.numero}
                            </span>
                          ))}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">Nada</span>
                      )}
                    </td>
                    <td className={`${claseTdLista} text-right text-base font-semibold tabular-nums`}>{a.sugerido > 0 ? entero(a.sugerido) : "—"}</td>
                    <td className={claseTdLista}>
                      {a.sugerido > 0 && (
                        <Link
                          href={`/compras/lista?ver=${encodeURIComponent(pais.codigo)}&reponer=${a.skuId}.${a.sugerido}`}
                          className={`inline-flex items-center rounded-md border border-primario/40 bg-primario-suave px-2.5 py-1 text-xs font-medium whitespace-nowrap text-primario hover:border-primario ${anilloFoco}`}
                        >
                          Crear compra
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="border-t border-border/45 px-3.5 py-2 text-xs text-muted-foreground">
          «Ya viene» cuenta solo compras en producción o más adelante; una cotización no es mercancía en camino. El stock es el de Dropi {pais.nombre}. Lo sugerido deja stock para el plazo de compra, {vigilaEstePais ? "el margen de seguridad" : "el margen"} y 30 días más de venta.
        </p>
      </section>

      <section aria-labelledby="ag-hizo" className="min-w-0 rounded-[10px] border border-border bg-card">
        <CabeceraTarjeta id="ag-hizo" titulo={ultima ? `Lo que hizo en la última revisión (${acciones.length})` : "Lo que hizo"} />
        {acciones.length === 0 ? (
          <p className="px-3.5 py-6 text-center text-sm text-muted-foreground">Sin acciones todavía.</p>
        ) : (
          <ul className="divide-y divide-border/45">
            {(acciones as Fila[]).map((x, i) => (
              <li key={i} className="flex flex-col gap-0.5 px-3.5 py-2.5 text-[13px]">
                <span>
                  <span className="mr-2 rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">{ETIQUETA_ACCION[String(x.tipo)] ?? String(x.tipo)}</span>
                  {String(x.titulo)}
                </span>
                {x.detalle ? <span className="text-xs text-muted-foreground">{String(x.detalle)}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="ag-hist" className="min-w-0 rounded-[10px] border border-border bg-card">
        <CabeceraTarjeta id="ag-hist" titulo="Revisiones anteriores" />
        {(corridas.data ?? []).length === 0 ? (
          <p className="px-3.5 py-6 text-center text-sm text-muted-foreground">Todavía no hay revisiones.</p>
        ) : (
          <div role="region" aria-label="Revisiones anteriores" tabIndex={0} className={`overflow-x-auto ${anilloFoco}`}>
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={claseThLista}>Cuándo</th>
                  <th className={claseThLista}>Resultado</th>
                  <th className={claseThLista}>Ventas hasta</th>
                  <th className={claseThLista}>Resumen</th>
                </tr>
              </thead>
              <tbody>
                {((corridas.data ?? []) as Fila[]).map((c) => {
                  const e = ESTADO[String(c.estado)] ?? { texto: String(c.estado), clase: "" };
                  return (
                    <tr key={String(c.id)}>
                      <td className={claseTdLista}>
                        {fechaHoraLectura(String(c.iniciada_en))}
                        {c.origen === "manual" ? <span className="ml-1 text-xs text-muted-foreground">(a mano)</span> : null}
                      </td>
                      <td className={`${claseTdLista} font-medium ${e.clase}`}>{e.texto}</td>
                      <td className={`${claseTdLista} tabular-nums`}>{c.datos_al ? String(c.datos_al) : "—"}</td>
                      <td className={`${claseTdLista} max-w-[40rem] truncate`} title={String(c.resumen ?? c.error ?? "")}>
                        {String(c.resumen ?? c.error ?? "—")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </Pagina>
  );
}
