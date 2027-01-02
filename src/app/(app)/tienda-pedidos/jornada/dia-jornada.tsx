"use client";

import { useEffect, useState } from "react";
import { PuntoExterno } from "@/components/rendimiento/externos";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { NOMBRE_CATEGORIA } from "@/lib/jornada/acciones";
import { DESFASE_ALMUERZO, horasDelDia, marcasDelDia, NOMBRE_SEVERIDAD, severidad, veredictoDelDia, type DiaJornada, type Reglas, type Severidad } from "@/lib/jornada/calculo";
import type { DetalleDia, HoraDetalle } from "@/lib/jornada/detalle";
import { dur, fechaCorta, hm } from "@/lib/jornada/zona";
import { resumenExternos, textoDeArea } from "@/lib/rendimiento/areas-externas";
import { detalleDelDia } from "./actions";
import { FranjaDelDia, Leyenda, Pildora, Punto, Tarjeta, TiraDeHora, type Calculado } from "./piezas-jornada";

function Dato({ valor, titulo, nota, s }: { valor: string; titulo: string; nota?: string; s?: Severidad }) {
  const color = s === undefined ? "" : s === 0 ? "text-success" : s === 3 ? "text-destructive" : "text-warning";
  return (
    <div className="min-w-0 rounded-[10px] bg-muted px-3 py-2.5">
      <b className="block text-xl tabular-nums">{valor}</b>
      <span className="text-xs text-muted-foreground">{titulo}</span>
      {nota ? <em className={`mt-0.5 block text-xs font-bold not-italic ${color}`}>{nota}</em> : null}
    </div>
  );
}

type Carga = { clave: string; estado: "cargando" | "listo" | "error"; detalle?: DetalleDia; error?: string };

/** El día de un asesor, completo: entrada, almuerzo y salida contra su turno, el día en una franja, lo que se marcó, el tiempo fuera del sistema, hora por hora con lo que hizo y lo que logró. */
export function DiaDetalle({ calculado, dia, fecha, diaNombre, reglas, puedeEditar, anotar }: { calculado: Calculado; dia: DiaJornada; fecha: string; diaNombre: string; reglas: Reglas; puedeEditar: boolean; anotar: (horas: string) => void }) {
  const { asesor } = calculado;
  const clave = `${asesor.id}|${asesor.tiendaId}|${fecha}`;
  const [carga, setCarga] = useState<Carga>({ clave: "", estado: "cargando" });
  const [abiertas, setAbiertas] = useState<Record<number, boolean>>({});
  const mide = !dia.libre && dia.momento !== "futuro" && dia.conexion;

  useEffect(() => {
    if (!mide) return;
    let cancelado = false;
    detalleDelDia(asesor.id, fecha, asesor.tiendaId).then((r) => {
      if (cancelado) return;
      setCarga("error" in r ? { clave, estado: "error", error: r.error } : { clave, estado: "listo", detalle: r.detalle });
    }).catch(() => {
      if (!cancelado) setCarga({ clave, estado: "error", error: "No se pudo leer lo que hizo ese día." });
    });
    return () => {
      cancelado = true;
    };
  }, [asesor.id, asesor.tiendaId, fecha, clave, mide]);

  const titulo = `${asesor.nombre} · ${diaNombre} ${fechaCorta(fecha)}`;
  if (dia.libre) return <div className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground"><b className="text-foreground">{asesor.nombre} está libre el {diaNombre} {fechaCorta(fecha)}.</b><br />Elige otro día o a otra persona.</div>;
  if (dia.momento === "futuro") return <div className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground"><b className="text-foreground">{titulo}</b><br />Este día todavía no llega. Turno de {hm(dia.ini)} a {hm(dia.fin)}.</div>;

  const d = dia;
  const detalle = carga.clave === clave && carga.estado === "listo" ? carga.detalle : undefined;
  const cargando = mide && (carga.clave !== clave || carga.estado === "cargando");
  const externosDelDia = resumenExternos((detalle?.horas ?? []).flatMap((h) => h.paginas.map((p) => ({ area: p.pagina, minutos: p.minutos }))));
  const horas = horasDelDia(d);
  const marcas = marcasDelDia(d, reglas).sort((a, b) => b.severidad - a.severidad);
  const reportado = d.reportado;
  const huecos = d.segmentos.filter((s) => s.tipo === "mal" || s.tipo === "aus" || s.tipo === "alm");

  const entrada: [string, Severidad] = d.tarde >= 2 ? [`+${Math.round(d.tarde)} min tarde`, severidad(d.tarde, reglas)] : d.entro !== null && d.entro <= d.ini - 2 ? [`${d.ini - d.entro} min antes`, 0] : ["A tiempo", 0];
  const finalizado = d.momento === "pasado" || (d.salio !== null && d.salio >= d.fin);
  const salida: [string, Severidad] = d.antes >= 2 ? [`${Math.round(d.antes)} min antes`, severidad(d.antes, reglas)] : d.salio !== null && d.salio >= d.fin + 2 ? [`+${d.salio - d.fin} min después`, 0] : finalizado ? ["A su hora", 0] : ["En curso", 0];
  const fueraDeHora = d.almuerzo !== null && Math.abs(d.almuerzoDesfase) >= DESFASE_ALMUERZO;
  const almuerzo: [string, Severidad] = d.almuerzoDeMas >= 2 ? [`+${Math.round(d.almuerzoDeMas)} min de más`, severidad(d.almuerzoDeMas, reglas)] : fueraDeHora ? ["Fuera de su hora", Math.min(2, severidad(Math.abs(d.almuerzoDesfase), reglas)) as Severidad] : d.almuerzo ? ["Dentro de la hora", 0] : ["Sin almuerzo registrado", 1];

  const accionesTotal = detalle ? detalle.conteo.conf + detalle.conteo.etq + detalle.conteo.msj + detalle.conteo.otra : 0;
  const mejor = detalle?.horas.reduce<HoraDetalle | null>((m, h) => (h.acciones.length > (m?.acciones.length ?? 0) ? h : m), null) ?? null;
  const porHora = accionesTotal && d.activos ? (accionesTotal / (d.activos / 60)).toFixed(1) : "0";

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="rounded-[10px] bg-accent px-3 py-2.5 text-accent-foreground">
        <b>{titulo}.</b> {veredictoDelDia(d, reglas)}
      </div>

      {d.conexion ? (
        <div className="grid gap-2.5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
          <Dato valor={hm(d.entro!)} titulo={`Entró · turno ${hm(d.ini)}`} nota={entrada[0]} s={entrada[1]} />
          <Dato valor={d.almuerzo ? `${hm(d.almuerzo[0])}–${hm(d.almuerzo[1])}` : "—"} titulo={d.almuerzoPrevisto !== null ? `Almuerzo · turno ${hm(d.almuerzoPrevisto)}` : "Almuerzo · sin hora"} nota={almuerzo[0]} s={almuerzo[1]} />
          <Dato valor={hm(d.salio!)} titulo={`Salió · turno ${hm(d.fin)}`} nota={salida[0]} s={salida[1]} />
          <Dato valor={dur(d.activos)} titulo={`Activo · previsto ${dur(d.previsto)}`} />
          {externosDelDia.map((e) => (
            <Dato key={e.plataforma} valor={dur(e.minutos)} titulo={e.texto} />
          ))}
          {detalle?.conectadoIcomfly ? <Dato valor={dur(detalle.conectadoIcomfly)} titulo="Conectado en iComfly (presencia)" /> : null}
          <Dato valor={d.sinActividad ? dur(d.sinActividad) : "0 min"} titulo="Sin actividad en la jornada" nota={d.sinActividad >= reglas.leve ? NOMBRE_SEVERIDAD[severidad(d.sinActividad, reglas)] : undefined} s={severidad(d.sinActividad, reglas)} />
          <Dato valor={d.extra ? dur(d.extra) : "0 min"} titulo="Extra que es trabajo" nota={d.repone > 0 ? `Repone ${dur(d.repone)}` : undefined} s={d.repone >= 30 ? 2 : 0} />
        </div>
      ) : null}

      <Tarjeta titulo="El día completo" nota="De 7:00 a 22:00">
        <div className="flex flex-col gap-2.5">
          <FranjaDelDia dia={d} />
          <Leyenda />
        </div>
      </Tarjeta>

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Tarjeta titulo="Lo que se marcó este día">
          {marcas.length ? (
            <ul>
              {marcas.map((m, i) => (
                <li key={i} className="grid grid-cols-[auto_1fr_auto] items-start gap-x-2.5 border-b border-border py-2.5 last:border-b-0">
                  <span className="mt-1.5">
                    <Punto s={m.severidad} />
                  </span>
                  <div className="font-semibold">{m.texto}</div>
                  <Pildora s={m.severidad} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Sin marcas este día.</p>
          )}
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
            {puedeEditar ? (
              <label className="flex items-center gap-2 text-sm">
                Lo que reportó {asesor.nombre}:
                <input
                  key={`${clave}|${reportado ?? ""}`}
                  type="number"
                  min={0}
                  max={24}
                  step={0.25}
                  placeholder="—"
                  defaultValue={reportado === null ? "" : +(reportado / 60).toFixed(2)}
                  onBlur={(e) => {
                    const actual = reportado === null ? "" : String(+(reportado / 60).toFixed(2));
                    if (e.target.value !== actual) anotar(e.target.value);
                  }}
                  aria-label={`Horas extra que reportó ${asesor.nombre}`}
                  className={`${fieldClassSm} w-16 text-right`}
                />
                h
              </label>
            ) : (
              <span className="text-sm">Lo que reportó {asesor.nombre}: {reportado === null ? "sin anotar" : dur(reportado)}</span>
            )}
            <span className="text-[13px] text-muted-foreground">
              El sistema comprobó {d.extra ? dur(d.extra) : "0 min"}
              {reportado === null ? ". Anótalo cuando te avise." : ""}
            </span>
          </div>
        </Tarjeta>
        <Tarjeta titulo="Tiempo fuera del sistema">
          {huecos.length ? (
            <ul>
              {huecos.map((h, i) => (
                <li key={i} className="grid grid-cols-[104px_1fr_auto] gap-x-2.5 border-b border-border py-2 tabular-nums last:border-b-0">
                  <span>
                    {hm(h.desde)} – {hm(h.hasta)}
                  </span>
                  <span>{h.tipo === "alm" ? `Almuerzo (turno: ${d.almuerzoPrevisto !== null ? hm(d.almuerzoPrevisto) : "—"})${d.almuerzoDeMas >= 2 ? ` · pasó ${dur(d.almuerzoDeMas)} de más` : ""}` : h.texto}</span>
                  <b>{dur(h.hasta - h.desde)}</b>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Sin ausencias.</p>
          )}
        </Tarjeta>
      </div>

      {d.conexion && (
        <>
          <Tarjeta titulo="Hora por hora y minuto a minuto" nota="Toca una hora para ver qué hizo en ella" sinRelleno>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-muted text-[11px] uppercase tracking-wide text-muted-foreground">
                    <th scope="col" className="px-2.5 py-2 text-left">Hora</th>
                    <th scope="col" className="px-2.5 py-2 text-left">Minutos (de 0 a 60)</th>
                    <th scope="col" className="px-2.5 py-2 text-right">Activo</th>
                    <th scope="col" className="px-2.5 py-2 text-right">Acciones</th>
                    <th scope="col" className="px-2.5 py-2 text-left">Qué pasó</th>
                  </tr>
                </thead>
                <tbody>
                  {horas.map((h) => {
                    const info = detalle?.horas.find((x) => x.hora === h.hora);
                    const acciones = info?.acciones.length ?? 0;
                    const sinConexion = h.activo === 0 && h.almuerzo === 0 && h.sinActividad === 0;
                    const partes: string[] = [];
                    if (h.almuerzo) partes.push(`Almuerzo ${dur(h.almuerzo)}`);
                    if (h.sinActividad) partes.push(`Sin actividad ${dur(h.sinActividad)}`);
                    if (h.sinConexion) partes.push(`Sin conexión ${dur(h.sinConexion)}`);
                    const fuera = h.activo > 0 && (h.hora * 60 >= d.fin || h.hora * 60 + 60 <= d.ini);
                    const nota = sinConexion ? "Sin conexión" : partes.join(" · ") || (fuera ? "Fuera del horario" : "Normal");
                    const puede = h.activo > 0 || h.almuerzo > 0 || h.sinActividad > 0;
                    const abierta = !!abiertas[h.hora];
                    return (
                      <FilaHora key={h.hora} abierta={abierta} puede={puede} hora={h.hora} alternar={() => setAbiertas((a) => ({ ...a, [h.hora]: !a[h.hora] }))} tira={<TiraDeHora dia={d} hora={h.hora} />} activo={h.activo} acciones={cargando ? "…" : String(acciones)} nota={nota} apagada={sinConexion} info={info} cargando={cargando} error={carga.clave === clave && carga.estado === "error" ? carga.error : undefined} dia={d} />
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-3.5 pb-3 pt-2.5">
              <Leyenda />
            </div>
          </Tarjeta>

          <Tarjeta titulo="Qué logró este día" nota="Acciones hechas desde la ficha del pedido">
            {carga.clave === clave && carga.estado === "error" ? (
              <p className="text-sm text-destructive">{carga.error}</p>
            ) : cargando ? (
              <p className="text-sm text-muted-foreground">Leyendo lo que hizo…</p>
            ) : (
              <div className="grid gap-2.5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
                <Dato valor={String(accionesTotal)} titulo="Acciones en total" />
                <Dato valor={String(detalle?.conteo.conf ?? 0)} titulo={NOMBRE_CATEGORIA.conf} />
                <Dato valor={String(detalle?.conteo.etq ?? 0)} titulo={NOMBRE_CATEGORIA.etq} />
                <Dato valor={String(detalle?.conteo.msj ?? 0)} titulo={NOMBRE_CATEGORIA.msj} />
                {detalle?.conteo.otra ? <Dato valor={String(detalle.conteo.otra)} titulo={NOMBRE_CATEGORIA.otra} /> : null}
                <Dato valor={mejor ? `${mejor.hora}:00` : "—"} titulo={`Su mejor hora${mejor ? ` · ${mejor.acciones.length} acciones` : ""}`} />
                <Dato valor={porHora} titulo="Acciones por hora activa" />
              </div>
            )}
          </Tarjeta>
        </>
      )}
    </div>
  );
}

function FilaHora(p: {
  abierta: boolean;
  puede: boolean;
  hora: number;
  alternar: () => void;
  tira: React.ReactNode;
  activo: number;
  acciones: string;
  nota: string;
  apagada: boolean;
  info: HoraDetalle | undefined;
  cargando: boolean;
  error?: string;
  dia: Extract<DiaJornada, { libre: false }>;
}) {
  const eventos: { minuto: number; hora: string; texto: string; detalle: string; malo: boolean }[] = [];
  for (const a of p.info?.acciones ?? []) eventos.push({ minuto: a.minuto, hora: hm(a.minuto), texto: a.texto, detalle: `${a.pedido ? `Pedido ${a.pedido} · ` : ""}${NOMBRE_CATEGORIA[a.categoria]}`, malo: false });
  for (const s of p.dia.segmentos.filter((x) => (x.tipo === "aus" || x.tipo === "alm" || x.tipo === "mal") && Math.min(x.hasta, p.hora * 60 + 60) > Math.max(x.desde, p.hora * 60))) {
    const a = Math.max(s.desde, p.hora * 60);
    const b = Math.min(s.hasta, p.hora * 60 + 60);
    eventos.push({ minuto: a, hora: `${hm(a)} – ${hm(b)}`, texto: s.tipo === "alm" ? "Almuerzo" : s.texto, detalle: dur(b - a), malo: s.tipo !== "alm" });
  }
  eventos.sort((x, y) => x.minuto - y.minuto);
  return (
    <>
      <tr className={`border-t border-border ${p.apagada ? "text-muted-foreground" : ""}`}>
        <td className="px-2.5 py-1.5">
          {p.puede ? (
            <button type="button" aria-expanded={p.abierta} aria-label={`Ver qué hizo a las ${p.hora}:00`} onClick={p.alternar} className={`-mx-1.5 -my-1 inline-flex min-h-8 items-center gap-1.5 rounded-md px-1.5 py-1 font-bold hover:bg-accent ${anilloFoco}`}>
              <span aria-hidden="true" className="w-3 text-primario">
                {p.abierta ? "▾" : "▸"}
              </span>
              {p.hora}:00
            </button>
          ) : (
            <b>{p.hora}:00</b>
          )}
        </td>
        <td className="px-2.5 py-1.5">{p.tira}</td>
        <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums">{p.activo} min</td>
        <td className="px-2.5 py-1.5 text-right tabular-nums">{p.acciones}</td>
        <td className="px-2.5 py-1.5">{p.nota}</td>
      </tr>
      {p.abierta && (
        <tr className="bg-muted">
          <td />
          <td colSpan={4} className="px-2.5 py-2">
            {p.info?.paginas.length ? (
              <div className="mb-1.5 flex flex-wrap gap-1.5">
                {p.info.paginas.map((x) => (
                  <span key={x.pagina} title={textoDeArea(x.pagina) ?? undefined} className="rounded-full border border-border bg-card px-2.5 py-0.5 text-xs">
                    <PuntoExterno area={x.pagina} />
                    {x.pagina} <b>{x.minutos} min</b>
                  </span>
                ))}
              </div>
            ) : null}
            {p.cargando ? <p className="text-[13px] text-muted-foreground">Leyendo lo que hizo…</p> : null}
            {p.error ? <p className="text-[13px] text-destructive">{p.error}</p> : null}
            {eventos.length ? (
              <ul>
                {eventos.map((e, i) => (
                  <li key={i} className="grid grid-cols-[104px_1fr_auto] gap-x-2.5 border-b border-border py-1.5 tabular-nums last:border-b-0">
                    <span>{e.hora}</span>
                    <span className={e.malo ? "font-semibold text-destructive" : ""}>{e.texto}</span>
                    <span className="text-xs text-muted-foreground">{e.detalle}</span>
                  </li>
                ))}
              </ul>
            ) : !p.cargando && !p.error ? (
              <p className="text-[13px] text-muted-foreground">Sin acciones guardadas en esta hora.</p>
            ) : null}
          </td>
        </tr>
      )}
    </>
  );
}
