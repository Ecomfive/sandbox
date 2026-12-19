import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import type { Aviso } from "@/lib/agentes/compras/avisos";
import { diasEntre, hoyPanama } from "@/lib/agentes/compras/datos";
import { AGENTE, DIAS_DATOS_VIEJOS } from "@/lib/agentes/compras/ejecutar";
import { getPaisActual } from "@/lib/pais";
import { esAdministrador } from "@/lib/permisos/acceso";
import { fechaHoraLectura } from "@/lib/publicaciones/sincronizar-dropi";
import { createServiceClient } from "@/lib/supabase/server";
import { BotonesAgente } from "./botones-agente";
import { PanelAvisos, type AvisoFila } from "./panel-avisos";

export const metadata = { title: "Agente de Compras · Compras" };

export const dynamic = "force-dynamic";

const ORDEN: Record<string, number> = { urgente: 0, pedir: 1, vigilar: 2 };

const ESTADO: Record<string, { texto: string; punto: string }> = {
  ok: { texto: "Todo alcanza", punto: "bg-success" },
  con_avisos: { texto: "Con avisos", punto: "bg-warning" },
  datos_viejos: { texto: "Datos viejos", punto: "bg-warning" },
  error: { texto: "Falló", punto: "bg-destructive" },
  apagado: { texto: "Apagado", punto: "bg-muted-foreground" },
};

const ETIQUETA_ACCION: Record<string, string> = {
  aviso_nuevo: "Aviso nuevo",
  aviso_subio: "Subió de nivel",
  aviso_sigue: "Nota",
  aviso_cerrado: "Cerrado",
  datos_viejos: "Datos",
  notificacion: "Notificó",
  resumen_ia: "Resumen IA",
  error: "Problema",
};

type Fila = Record<string, unknown>;

/** El texto del agente con su forma: párrafos y viñetas (las líneas que empiezan con «-» o «•»). */
function TextoAgente({ texto }: { texto: string }) {
  const bloques: { vinetas: boolean; lineas: string[] }[] = [];
  for (const crudo of texto.split("\n")) {
    const linea = crudo.trim();
    if (!linea) continue;
    const esVineta = /^[-•*]\s+/.test(linea);
    const limpia = linea.replace(/^[-•*]\s+/, "");
    const ultimo = bloques[bloques.length - 1];
    if (ultimo && ultimo.vinetas && esVineta) ultimo.lineas.push(limpia);
    else bloques.push({ vinetas: esVineta, lineas: [limpia] });
  }
  return (
    <div className="flex flex-col gap-2.5 text-sm leading-relaxed">
      {bloques.map((b, i) =>
        b.vinetas ? (
          <ul key={i} className="flex flex-col gap-1.5 pl-1">
            {b.lineas.map((l, j) => (
              <li key={j} className="flex gap-2">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primario/60" aria-hidden />
                <span>{l}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p key={i}>{b.lineas.join(" ")}</p>
        ),
      )}
    </div>
  );
}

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
    supabase.from("agente_alertas").select("clave, nivel, datos").eq("agente", AGENTE).eq("pais_id", pais.id).eq("estado", "abierta"),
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
  const acciones = ultima ? (((await supabase.from("agente_acciones").select("tipo, titulo, detalle").eq("ejecucion_id", String(ultima.id)).order("creado_en")).data ?? []) as Fila[]) : [];
  const avisos: AvisoFila[] = ((avisosR.data ?? []) as Fila[])
    .map((a) => ({ nivel: String(a.nivel) as AvisoFila["nivel"], a: a.datos as Aviso }))
    .sort((x, y) => (ORDEN[x.nivel] ?? 9) - (ORDEN[y.nivel] ?? 9) || (x.a.diasConLoQueViene ?? 0) - (y.a.diasConLoQueViene ?? 0) || y.a.porDia - x.a.porDia);

  const datosAl = ultima?.datos_al ? String(ultima.datos_al) : null;
  const atraso = datosAl ? diasEntre(datosAl, hoyPanama()) : null;
  const metricas = (ultima?.metricas ?? {}) as Record<string, number | boolean>;
  const revisados = ultima && metricas.evaluados !== undefined ? Number(metricas.evaluados) : null;

  // Lo que hizo, contado por tipo, para el resumen de una línea.
  const porTipo = new Map<string, number>();
  for (const x of acciones) porTipo.set(String(x.tipo), (porTipo.get(String(x.tipo)) ?? 0) + 1);
  const resumenAcciones = [...porTipo].map(([t, n]) => `${n} ${(ETIQUETA_ACCION[t] ?? t).toLowerCase()}`).join(" · ");

  const chip = "inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs";

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-5">
      <EncabezadoPagina titulo="Agente de Compras" oculto />

      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="flex max-w-[62ch] flex-col gap-1.5">
            <h2 className="text-2xl font-bold tracking-tight">Agente de Compras</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Cada mañana compara lo que se vende en Dropi con el stock y con lo que ya viene en compras, y avisa qué pedir antes de que se agote. Por ahora solo observa y reporta: no crea ni cambia compras.
            </p>
          </div>
          {admin && <BotonesAgente activo={activo} avisa={avisa} />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={chip}>
            <span className={`h-2 w-2 rounded-full ${activo ? "bg-success" : "bg-muted-foreground"}`} aria-hidden />
            {activo ? "Encendido" : "Apagado"}
          </span>
          <span className={chip}>{vigilaEstePais ? `Vigila ${pais.nombre}` : `No vigila ${pais.nombre} todavía`}</span>
          <span className={chip}>{avisa ? "Avisa al equipo de Compras" : "Todavía no avisa al equipo"}</span>
          <span className={chip}>{ultima ? `Última revisión ${fechaHoraLectura(String(ultima.iniciada_en))}` : "Todavía no ha corrido"}</span>
          {datosAl && <span className={chip}>Ventas hasta el {datosAl}</span>}
        </div>
      </header>

      {ultima && atraso !== null && atraso > 2 && (
        <p role="alert" className={`rounded-lg border border-border bg-card px-4 py-3 text-sm ${atraso > DIAS_DATOS_VIEJOS ? "text-destructive" : "text-warning"}`}>
          Las ventas de Dropi {pais.nombre} llegan hasta el {datosAl} (hace {atraso} días). {atraso > DIAS_DATOS_VIEJOS ? "Con tanto atraso el agente no decide nada." : "Decide con ellas, pero conviene actualizarlas."} Se actualizan desde «Actualizar datos».
        </p>
      )}

      {ultima?.resumen ? (
        <section aria-labelledby="ag-resumen" className="rounded-[10px] border border-primario/25 bg-primario-suave/40 px-5 py-4">
          <h3 id="ag-resumen" className="mb-2.5 text-xs font-semibold tracking-[0.04em] text-primario uppercase">
            Lo que dice el agente
          </h3>
          <TextoAgente texto={String(ultima.resumen)} />
          {metricas.ia === false && ultima.estado !== "datos_viejos" && <p className="mt-2.5 text-xs text-muted-foreground">Texto armado por el sistema: la IA no pudo escribir el resumen esta vez.</p>}
        </section>
      ) : null}

      <PanelAvisos avisos={avisos} revisados={revisados} pais={pais.codigo} />

      <details className="group rounded-[10px] border border-border bg-card">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-[10px] px-4 py-3 text-sm marker:hidden">
          <span>
            <span className="font-semibold">Lo que hizo en la última revisión</span>
            <span className="ml-2 text-xs text-muted-foreground">{acciones.length ? resumenAcciones : "sin acciones todavía"}</span>
          </span>
          <span className="text-xs font-medium text-primario group-open:hidden">Ver</span>
          <span className="hidden text-xs font-medium text-primario group-open:inline">Ocultar</span>
        </summary>
        {acciones.length > 0 && (
          <ul className="max-h-[28rem] divide-y divide-border/50 overflow-y-auto border-t border-border">
            {acciones.map((x, i) => (
              <li key={i} className="flex flex-col gap-0.5 px-4 py-2.5 text-[13px]">
                <span className="flex items-baseline gap-2">
                  <span className="w-24 shrink-0 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{ETIQUETA_ACCION[String(x.tipo)] ?? String(x.tipo)}</span>
                  <span>{String(x.titulo)}</span>
                </span>
                {x.detalle ? <span className="pl-[6.5rem] text-xs leading-relaxed text-muted-foreground">{String(x.detalle)}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </details>

      <details className="group rounded-[10px] border border-border bg-card">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-[10px] px-4 py-3 text-sm marker:hidden">
          <span>
            <span className="font-semibold">Revisiones anteriores</span>
            <span className="ml-2 text-xs text-muted-foreground">{(corridas.data ?? []).length} guardadas</span>
          </span>
          <span className="text-xs font-medium text-primario group-open:hidden">Ver</span>
          <span className="hidden text-xs font-medium text-primario group-open:inline">Ocultar</span>
        </summary>
        <ul className="divide-y divide-border/50 border-t border-border">
          {((corridas.data ?? []) as Fila[]).map((c) => {
            const e = ESTADO[String(c.estado)] ?? { texto: String(c.estado), punto: "bg-muted-foreground" };
            return (
              <li key={String(c.id)} className="flex flex-col gap-1 px-4 py-3 text-[13px]">
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium tabular-nums">{fechaHoraLectura(String(c.iniciada_en))}</span>
                  <span className="inline-flex items-center gap-1.5 text-xs">
                    <span className={`h-2 w-2 rounded-full ${e.punto}`} aria-hidden />
                    {e.texto}
                  </span>
                  {c.origen === "manual" && <span className="text-xs text-muted-foreground">a mano</span>}
                  {c.datos_al ? <span className="text-xs text-muted-foreground">ventas hasta el {String(c.datos_al)}</span> : null}
                </span>
                <span className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{String(c.resumen ?? c.error ?? "—")}</span>
              </li>
            );
          })}
        </ul>
      </details>
    </Pagina>
  );
}
