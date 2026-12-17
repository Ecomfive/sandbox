"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { calcularDia, estadoDia, marcasDelDia, sumarDiasJornada, tendenciasDe, type DiaCalculado, type DiaJornada, type EstadoDia, type Marca, type Severidad } from "@/lib/jornada/calculo";
import type { DatosJornada } from "@/lib/jornada/datos";
import { SelectorZona } from "@/components/zona-horaria/selector-zona";
import { dur, etiquetaSemana, fechaCorta, hm, NOMBRE_ZONA, sumarDias } from "@/lib/jornada/zona";
import { guardarReporte } from "./actions";
import { DiaDetalle } from "./dia-jornada";
import { HorariosJornada, type Candidato } from "./horarios-jornada";
import { Cifra, claseChip, DIAS, DIAS_LARGOS, Pildora, Punto, Rejilla, Tarjeta, type Calculado } from "./piezas-jornada";

type Pestana = "res" | "dia" | "sem" | "hor";
const PESTANAS: [Pestana, string][] = [
  ["res", "Resumen"],
  ["dia", "Día"],
  ["sem", "Semana de cada uno"],
  ["hor", "Horarios y reglas"],
];

const minusc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const horasDeMinutos = (m: number) => +(m / 60).toFixed(2);

const CLASE_CUADRO: Record<Severidad, string> = {
  0: "bg-success-soft text-success",
  1: "border-border bg-muted text-foreground",
  2: "bg-warning-soft text-warning",
  3: "bg-destructive-soft text-destructive",
};

/** La pantalla de Pedidos de tienda › Jornada de asesores, igual al prototipo aprobado. Todo lo que se calcula (`calcularDia`) es lo mismo en el servidor y aquí. */
export function PanelJornada({ datos, candidatos, puedeEditar }: { datos: DatosJornada; candidatos: Candidato[]; puedeEditar: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [, empezar] = useTransition();
  const [pestana, setPestana] = useState<Pestana>("res");
  const [tienda, setTienda] = useState<string>("todas");
  const [modo, setModo] = useState<"dia" | "sem">("dia");
  const hoyIndice = datos.semana <= datos.hoy && datos.hoy <= sumarDias(datos.semana, 6) ? Math.round((Date.parse(`${datos.hoy}T00:00:00Z`) - Date.parse(`${datos.semana}T00:00:00Z`)) / 86_400_000) : 0;
  const [dsel, setDsel] = useState(hoyIndice);
  const [aid, setAid] = useState<string | null>(null);
  // Lo anotado que todavía no volvió del servidor: se ve al instante. Al llegar datos nuevos, se descarta.
  const [pendiente, setPendiente] = useState<{ para: DatosJornada; valores: Record<string, number | null> }>({ para: datos, valores: {} });
  const sobre = pendiente.para === datos ? pendiente.valores : null;

  const { reglas, zona } = datos;
  const calculados: Calculado[] = useMemo(
    () =>
      datos.asesores.map((asesor) => ({
        asesor,
        dias: asesor.dias.map((d) => {
          const clave = `${asesor.id}|${d.fecha}`;
          return calcularDia({ ...d, reportado: sobre && clave in sobre ? sobre[clave] : d.reportado }, reglas);
        }),
      })),
    [datos, sobre, reglas],
  );
  const visibles = calculados.filter((c) => tienda === "todas" || c.asesor.tiendaId === tienda);
  const tiendasConAsesores = datos.tiendas.filter((t) => datos.asesores.some((a) => a.tiendaId === t.id));
  const activo = visibles.find((c) => c.asesor.id === aid) ?? visibles[0] ?? null;
  const semanaDe = (c: Calculado) => c.dias.slice(7);
  const anteriorDe = (c: Calculado) => c.dias.slice(0, 7);
  const fechaDe = (i: number) => sumarDias(datos.semana, i);

  function anotar(asesorId: string, fecha: string, horas: string) {
    const numero = horas.trim() === "" ? null : Number(horas.replace(",", "."));
    if (numero !== null && (!Number.isFinite(numero) || numero < 0)) return;
    const minutos = numero === null ? null : Math.round(numero * 60);
    setPendiente({ para: datos, valores: { ...(sobre ?? {}), [`${asesorId}|${fecha}`]: minutos } });
    empezar(async () => {
      const r = await guardarReporte(asesorId, fecha, minutos);
      if (r.error) mostrarToast(r.error, "destructive");
      router.refresh();
    });
  }
  function irAlDia(asesorId: string, indice: number) {
    setAid(asesorId);
    setDsel(indice);
    setPestana("dia");
    window.scrollTo({ top: 0 });
  }
  function irALaSemana(asesorId: string) {
    setAid(asesorId);
    setPestana("sem");
    window.scrollTo({ top: 0 });
  }
  const cambiarSemana = (lunes: string) => router.push(`/tienda-pedidos/jornada?semana=${lunes}`);

  const barra = (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" aria-pressed={tienda === "todas"} className={claseChip(tienda === "todas")} onClick={() => setTienda("todas")}>
        Todas
      </button>
      {tiendasConAsesores.map((t) => (
        <button key={t.id} type="button" aria-pressed={tienda === t.id} className={claseChip(tienda === t.id)} onClick={() => setTienda(t.id)}>
          {t.nombre}
        </button>
      ))}
      <span className="flex-1" />
      <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
        Semana
        <select aria-label="Semana" className={fieldClassSm} value={datos.semana} onChange={(e) => cambiarSemana(e.target.value)}>
          {datos.semanas.map((l, i) => (
            <option key={l} value={l}>
              {etiquetaSemana(l)}
              {i === 0 ? " (esta)" : ""}
            </option>
          ))}
        </select>
      </label>
    </div>
  );

  const chipsDias = (
    <div className="grid grid-cols-7 gap-1.5" role="group" aria-label="Día de la semana">
      {DIAS.map((n, i) => {
        const marcado = i === dsel;
        return (
          <button key={n} type="button" aria-pressed={marcado} onClick={() => setDsel(i)} className={`min-h-11 rounded-[10px] border px-0.5 py-1.5 text-center ${anilloFoco} ${marcado ? "border-foreground bg-foreground text-background" : "border-border bg-card hover:bg-muted"}`}>
            <b className="block text-xs">{n}</b>
            <span className={`text-[11px] ${marcado ? "opacity-90" : "text-muted-foreground"}`}>{fechaCorta(fechaDe(i))}</span>
          </button>
        );
      })}
    </div>
  );

  const sinAsesores = !datos.asesores.length;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Qué horario tiene cada uno, qué hizo en el sistema y cuánto de lo extra es trabajo de verdad.</p>
        <div className="flex flex-wrap items-center gap-2">
          <SelectorZona zona={zona} />
          <span className="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground" title="El sistema mide en hora de Panamá y los horarios se escribieron en la hora de Venezuela: todo se pasa a la hora elegida para que no se crucen.">
            Todas las horas están en hora de {NOMBRE_ZONA[zona]}
          </span>
        </div>
      </div>

      <div role="tablist" aria-label="Jornada de asesores" className="flex gap-0.5 overflow-x-auto border-b border-border">
        {PESTANAS.map(([id, nombre]) => (
          <button key={id} type="button" role="tab" aria-selected={pestana === id} onClick={() => setPestana(id)} className={`whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm font-semibold ${anilloFoco} ${pestana === id ? "border-primario text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
            {nombre}
          </button>
        ))}
      </div>

      {sinAsesores && pestana !== "hor" ? (
        <div className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Todavía no hay asesores en la jornada. Agrégalos y escribe sus horarios en «Horarios y reglas».</div>
      ) : null}

      {pestana === "res" && !sinAsesores && (
        <Resumen barra={barra} chipsDias={chipsDias} visibles={visibles} modo={modo} setModo={setModo} dsel={dsel} semana={datos.semana} fechaDe={fechaDe} semanaDe={semanaDe} anteriorDe={anteriorDe} reglas={reglas} puedeEditar={puedeEditar} anotar={anotar} irAlDia={irAlDia} irALaSemana={irALaSemana} />
      )}
      {pestana === "dia" && !sinAsesores && (
        <div className="flex min-w-0 flex-col gap-4">
          {barra}
          <Tarjeta titulo="Elige el día y quién">
            <div className="flex flex-col gap-3">
              {chipsDias}
              <div className="flex flex-wrap gap-2" role="group" aria-label="Asesor">
                {visibles.map((c) => {
                  const e = estadoDia(semanaDe(c)[dsel], reglas);
                  const marcado = activo?.asesor.id === c.asesor.id;
                  return (
                    <button key={c.asesor.id} type="button" aria-pressed={marcado} onClick={() => setAid(c.asesor.id)} className={`flex min-h-11 flex-col items-start gap-px rounded-[10px] border px-3 py-1.5 text-left ${anilloFoco} ${marcado ? "border-foreground bg-accent" : "border-border bg-card hover:bg-muted"}`}>
                      <b className="text-[13px]">{c.asesor.nombre}</b>
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        {c.asesor.sinHorario ? (
                          "Sin horario"
                        ) : e.tipo === "libre" || e.tipo === "futuro" ? (
                          e.etiqueta
                        ) : (
                          <>
                            <Punto s={e.severidad === 0 ? "ok" : e.severidad} />
                            {e.resumen}
                          </>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </Tarjeta>
          {activo && <DiaDetalle key={`${activo.asesor.id}|${fechaDe(dsel)}|${zona}`} calculado={activo} dia={semanaDe(activo)[dsel]} fecha={fechaDe(dsel)} diaNombre={DIAS_LARGOS[dsel]} reglas={reglas} puedeEditar={puedeEditar} anotar={(horas) => anotar(activo.asesor.id, fechaDe(dsel), horas)} />}
        </div>
      )}
      {pestana === "sem" && !sinAsesores && (
        <SemanaDeCadaUno barra={barra} visibles={visibles} activo={activo} setAid={setAid} semana={datos.semana} fechaDe={fechaDe} semanaDe={semanaDe} anteriorDe={anteriorDe} reglas={reglas} irAlDia={irAlDia} cambiarSemana={cambiarSemana} semanas={datos.semanas} />
      )}
      {pestana === "hor" && <HorariosJornada datos={datos} candidatos={candidatos} puedeEditar={puedeEditar} />}
    </div>
  );
}

/* ===== Resumen ===== */

interface PropsResumen {
  barra: React.ReactNode;
  chipsDias: React.ReactNode;
  visibles: Calculado[];
  modo: "dia" | "sem";
  setModo: (m: "dia" | "sem") => void;
  dsel: number;
  semana: string;
  fechaDe: (i: number) => string;
  semanaDe: (c: Calculado) => DiaJornada[];
  anteriorDe: (c: Calculado) => DiaJornada[];
  reglas: DatosJornada["reglas"];
  puedeEditar: boolean;
  anotar: (asesorId: string, fecha: string, horas: string) => void;
  irAlDia: (asesorId: string, indice: number) => void;
  irALaSemana: (asesorId: string) => void;
}

interface Aviso {
  clave: string;
  c: Calculado;
  grave: boolean;
  titulo: string;
  meta: string;
  dia?: number;
}

function Resumen(p: PropsResumen) {
  const { visibles, modo, dsel, reglas } = p;
  const dias = modo === "dia" ? [dsel] : [0, 1, 2, 3, 4, 5, 6];
  const periodo = modo === "dia" ? `${DIAS_LARGOS[dsel]} ${fechaCorta(p.fechaDe(dsel))}` : `semana del ${etiquetaSemana(p.semana)}`;
  const sumasDe = (c: Calculado) => sumarDiasJornada(dias.map((i) => p.semanaDe(c)[i]), reglas);
  const total = visibles.reduce(
    (t, c) => {
      const s = sumasDe(c);
      return { extra: t.extra + s.extra, fuera: t.fuera + s.fuera, repone: t.repone + s.repone, aus: t.aus + s.sinActividad, tarde: t.tarde + s.tarde, antes: t.antes + s.antes, alm: t.alm + s.almuerzos };
    },
    { extra: 0, fuera: 0, repone: 0, aus: 0, tarde: 0, antes: 0, alm: 0 },
  );

  // Para atender: solo lo grave y las tendencias.
  const avisos: Aviso[] = [];
  for (const c of visibles) {
    for (const i of dias) {
      const d = p.semanaDe(c)[i];
      if (d.libre) continue;
      for (const m of marcasDelDia(d, reglas).filter((x) => x.severidad === 3))
        avisos.push({ clave: `${c.asesor.id}|${i}|${m.tipo}`, c, grave: true, titulo: `${c.asesor.nombre}: ${minusc(m.texto)}`, meta: `${DIAS_LARGOS[i]} ${fechaCorta(p.fechaDe(i))}, turno de ${d.turno.toLowerCase()}`, dia: i });
    }
    for (const t of tendenciasDe(p.semanaDe(c), p.anteriorDe(c), reglas))
      avisos.push({ clave: `${c.asesor.id}|t|${t.tipo}`, c, grave: false, titulo: `${c.asesor.nombre} ${t.que} con frecuencia`, meta: `${t.dias} días esta semana${t.otra ? ` y ${t.otra} en la anterior` : ""}. Es una tendencia, no un día aislado` });
  }
  avisos.sort((a, b) => Number(b.grave) - Number(a.grave));

  const porTienda = new Map<string, Calculado[]>();
  for (const c of visibles) (porTienda.get(c.asesor.tienda) ?? porTienda.set(c.asesor.tienda, []).get(c.asesor.tienda)!).push(c);

  const enlace = `font-semibold text-primario hover:underline ${anilloFoco}`;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {p.barra}
      <div className="inline-flex w-fit overflow-hidden rounded-[10px] border border-border bg-card" role="group" aria-label="Periodo">
        {(["dia", "sem"] as const).map((m) => (
          <button key={m} type="button" aria-pressed={modo === m} onClick={() => p.setModo(m)} className={`min-h-9 px-3.5 text-sm font-semibold ${modo === m ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted"}`}>
            {m === "dia" ? "Un día" : "La semana"}
          </button>
        ))}
      </div>
      {modo === "dia" && p.chipsDias}
      <Rejilla>
        <Cifra titulo="Extra comprobada" punto={total.extra > 120 ? 2 : "ok"} valor={total.extra ? dur(total.extra) : "0 min"} detalle={`Fuera del horario: ${dur(total.fuera)}. Repone ausencias: ${dur(total.repone)}`} />
        <Cifra titulo="Sin actividad en jornada" punto={total.aus > 240 ? 2 : 0} valor={dur(total.aus)} detalle="Pausas de más de 5 min, sin el almuerzo" />
        <Cifra titulo="Llegadas tarde" punto={total.tarde > 3 ? 2 : "ok"} valor={total.tarde} detalle={`Desde ${reglas.leve} min`} />
        <Cifra titulo="Salidas antes de hora" punto={total.antes ? 2 : "ok"} valor={total.antes} detalle={`Desde ${reglas.leve} min`} />
        <Cifra titulo="Almuerzos pasados" punto={total.alm > 1 ? 2 : "ok"} valor={total.alm} detalle={`Desde ${reglas.leve} min`} />
      </Rejilla>

      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <Tarjeta titulo="Para atender" nota={`Lo grave y las tendencias · ${periodo}`}>
          {avisos.length ? (
            <ul>
              {avisos.map((a) => (
                <li key={a.clave} className="grid grid-cols-[auto_1fr_auto] items-start gap-x-2.5 gap-y-1 border-b border-border py-2.5 last:border-b-0">
                  <span className="mt-1.5">
                    <Punto s={a.grave ? 3 : 2} />
                  </span>
                  <div className="font-semibold">{a.titulo}</div>
                  <Pildora s={a.grave ? 3 : 2} texto={a.grave ? "Grave" : "Tendencia"} />
                  <div className="col-span-2 col-start-2 text-[13px] text-muted-foreground">
                    {a.meta} ·{" "}
                    {a.dia !== undefined ? (
                      <button type="button" className={enlace} onClick={() => p.irAlDia(a.c.asesor.id, a.dia!)}>
                        Ver el día
                      </button>
                    ) : (
                      <button type="button" className={enlace} onClick={() => p.irALaSemana(a.c.asesor.id)}>
                        Ver su semana
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-1.5 text-sm text-muted-foreground">Nada grave ni tendencias en este periodo.</p>
          )}
          <p className="mt-2 text-[13px] text-muted-foreground">Lo moderado y lo leve está en la ficha de cada asesor.</p>
        </Tarjeta>

        <Tarjeta titulo="Horas extra: lo que reportó cada uno y lo que comprobó el sistema" sinRelleno>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-muted text-[11px] uppercase tracking-wide text-muted-foreground">
                  <th scope="col" className="px-2.5 py-2 text-left">Asesor</th>
                  <th scope="col" className="whitespace-nowrap px-2.5 py-2 text-right">{modo === "dia" ? "Lo que reportó" : "Lo que reportaron"}</th>
                  <th scope="col" className="whitespace-nowrap px-2.5 py-2 text-right">Fuera del horario</th>
                  <th scope="col" className="whitespace-nowrap px-2.5 py-2 text-right">Es trabajo</th>
                  <th scope="col" className="whitespace-nowrap px-2.5 py-2 text-right">Repone ausencias</th>
                  <th scope="col" className="px-2.5 py-2 text-left">Resultado</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((c) => (
                  <FilaExtra key={c.asesor.id} c={c} p={p} dias={dias} sumas={sumasDe(c)} />
                ))}
              </tbody>
            </table>
          </div>
          <p className="px-3.5 pb-3 pt-2 text-[13px] text-muted-foreground">
            {modo === "dia" ? "Anota en horas lo que cada asesor te avisó al terminar el día; déjalo vacío si no avisó. Al anotarlo, el sistema lo compara con lo que vio." : "La semana suma lo que se anotó cada día. Para anotarlo, elige «Un día»."} Es trabajo solo lo que el sistema vio activo por encima de las horas del turno; el resto repone ausencias.
          </p>
        </Tarjeta>
      </div>

      <Tarjeta titulo="Cómo le fue a cada uno cada día" nota="Cada cuadro dice lo que más pesó ese día" sinRelleno>
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5 px-3.5 pt-2.5 text-xs text-muted-foreground">
          <li className="inline-flex items-center gap-1.5"><i aria-hidden="true" className="inline-block h-2.5 w-[18px] rounded-sm bg-success-soft ring-1 ring-success" />Todo en orden</li>
          <li className="inline-flex items-center gap-1.5"><i aria-hidden="true" className="inline-block h-2.5 w-[18px] rounded-sm bg-muted ring-1 ring-border" />Falta leve</li>
          <li className="inline-flex items-center gap-1.5"><i aria-hidden="true" className="inline-block h-2.5 w-[18px] rounded-sm bg-warning-soft" />Falta moderada</li>
          <li className="inline-flex items-center gap-1.5"><i aria-hidden="true" className="inline-block h-2.5 w-[18px] rounded-sm bg-destructive-soft" />Falta grave</li>
          <li className="inline-flex items-center gap-1.5"><i aria-hidden="true" className="inline-block h-2.5 w-[18px] rounded-sm ring-1 ring-muted-foreground" />Día libre</li>
          <li>Toca un cuadro para ver ese día; toca un nombre para ver su semana.</li>
        </ul>
        <div className="overflow-x-auto pt-2">
          <table className="w-full min-w-[820px] border-collapse text-sm">
            <thead>
              <tr className="bg-muted text-[11px] uppercase tracking-wide text-muted-foreground">
                <th scope="col" className="px-2.5 py-2 text-left">Asesor</th>
                {DIAS.map((d, i) => (
                  <th key={d} scope="col" className={`px-2.5 py-2 text-center ${modo === "dia" && i === dsel ? "bg-accent text-accent-foreground" : ""}`}>
                    {d} {fechaCorta(p.fechaDe(i)).split(" ")[0]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...porTienda].map(([tienda, lista]) => (
                <GrupoTienda key={tienda} tienda={tienda} lista={lista} p={p} />
              ))}
            </tbody>
          </table>
        </div>
      </Tarjeta>
    </div>
  );
}

function FilaExtra({ c, p, dias, sumas }: { c: Calculado; p: PropsResumen; dias: number[]; sumas: ReturnType<typeof sumarDiasJornada> }) {
  const { modo, dsel } = p;
  const s = sumas;
  const dia = p.semanaDe(c)[dsel];
  const nombre = (
    <button type="button" className={`font-semibold text-primario hover:underline ${anilloFoco}`} onClick={() => p.irALaSemana(c.asesor.id)}>
      {c.asesor.nombre}
    </button>
  );
  if (modo === "dia" && !dia.libre && dia.momento === "futuro") return null;
  if (s.trabajados === 0)
    return (
      <tr className="border-t border-border">
        <td className="px-2.5 py-2">{nombre}</td>
        <td colSpan={5} className="px-2.5 py-2 text-[13px] text-muted-foreground">
          {c.asesor.sinHorario ? "Sin horario: escríbelo en «Horarios y reglas»" : dias.length === 1 && dia.libre ? "Libre" : "Sin días de trabajo todavía"}
        </td>
      </tr>
    );
  const valor = s.anotados ? String(horasDeMinutos(s.reportado)) : "";
  return (
    <tr className="border-t border-border">
      <td className="px-2.5 py-2">{nombre}</td>
      <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">
        {modo === "dia" && p.puedeEditar ? (
          <>
            <input
              key={`${c.asesor.id}|${dsel}|${valor}`}
              type="number"
              min={0}
              max={24}
              step={0.25}
              placeholder="—"
              defaultValue={valor}
              onBlur={(e) => {
                if (e.target.value !== valor) p.anotar(c.asesor.id, p.fechaDe(dsel), e.target.value);
              }}
              aria-label={`Horas extra que reportó ${c.asesor.nombre}`}
              className={`${fieldClassSm} w-16 text-right`}
            />{" "}
            h
          </>
        ) : s.anotados ? (
          dur(s.reportado)
        ) : (
          <span className="text-[13px] text-muted-foreground">Sin anotar</span>
        )}
      </td>
      <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">{s.fuera ? dur(s.fuera) : "0 min"}</td>
      <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">{s.extra ? dur(s.extra) : "0 min"}</td>
      <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">{s.repone ? dur(s.repone) : "0 min"}</td>
      <td className="px-2.5 py-2">
        {!s.anotados ? (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-bold text-muted-foreground">Sin anotar</span>
        ) : s.reportado > s.extra + 30 ? (
          <span className="rounded-full bg-destructive-soft px-2 py-0.5 text-xs font-bold text-destructive">No coincide</span>
        ) : s.repone >= 30 ? (
          <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-bold text-warning">Repone ausencias</span>
        ) : s.reportado === 0 && s.extra === 0 ? (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-bold text-muted-foreground">Sin extra</span>
        ) : (
          <span className="rounded-full bg-success-soft px-2 py-0.5 text-xs font-bold text-success">Coincide</span>
        )}
      </td>
    </tr>
  );
}

function GrupoTienda({ tienda, lista, p }: { tienda: string; lista: Calculado[]; p: PropsResumen }) {
  return (
    <>
      <tr>
        <td colSpan={8} className="bg-muted px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
          {tienda}
        </td>
      </tr>
      {lista.map((c) => (
        <tr key={c.asesor.id} className="border-t border-border">
          <td className="px-2.5 py-1.5">
            <button type="button" className={`font-bold text-primario hover:underline ${anilloFoco}`} onClick={() => p.irALaSemana(c.asesor.id)}>
              {c.asesor.nombre}
            </button>
          </td>
          {p.semanaDe(c).map((d, i) => (
            <td key={i} className="min-w-[112px] px-1.5 py-1.5 text-center">
              <CuadroDelDia dia={d} reglas={p.reglas} marcado={p.modo === "dia" && i === p.dsel} onClick={() => p.irAlDia(c.asesor.id, i)} nombre={`${c.asesor.nombre}, ${DIAS_LARGOS[i]}`} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

function CuadroDelDia({ dia, reglas, marcado, onClick, nombre }: { dia: DiaJornada; reglas: DatosJornada["reglas"]; marcado: boolean; onClick: () => void; nombre: string }) {
  const e: EstadoDia = estadoDia(dia, reglas);
  if (e.tipo === "libre" || e.tipo === "futuro") return <div className="flex min-h-[72px] items-center justify-center rounded-[10px] border border-dashed border-border text-xs text-muted-foreground">{e.etiqueta}</div>;
  const d = dia as DiaCalculado;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${nombre}: ${e.etiqueta} ${e.detalle}`}
      className={`flex min-h-[72px] w-full flex-col items-center justify-center gap-0.5 rounded-[10px] border border-transparent px-1.5 py-2 text-center text-xs hover:border-primario ${CLASE_CUADRO[e.severidad]} ${marcado ? "ring-2 ring-primario" : ""} ${anilloFoco}`}
    >
      <b className="text-[13px] leading-tight">
        {e.severidad === 0 ? "✓ " : ""}
        {e.etiqueta}
      </b>
      {e.detalle ? <span className="tabular-nums">{e.detalle}</span> : null}
      {e.severidad >= 1 ? <Pildora s={e.severidad} sobreFondo /> : null}
      {d.cuenta && d.extra > 0 ? <span className="rounded-full bg-card px-1.5 text-[11px] font-bold text-[color:var(--jornada-fuera)]">+{dur(d.extra)} extra</span> : null}
    </button>
  );
}

/* ===== Semana de cada uno ===== */

interface PropsSemana {
  barra: React.ReactNode;
  visibles: Calculado[];
  activo: Calculado | null;
  setAid: (id: string) => void;
  semana: string;
  fechaDe: (i: number) => string;
  semanaDe: (c: Calculado) => DiaJornada[];
  anteriorDe: (c: Calculado) => DiaJornada[];
  reglas: DatosJornada["reglas"];
  irAlDia: (asesorId: string, indice: number) => void;
  cambiarSemana: (lunes: string) => void;
  semanas: string[];
}

function SemanaDeCadaUno(p: PropsSemana) {
  const [q, setQ] = useState("");
  const { activo, reglas } = p;
  const filtrados = p.visibles.filter((c) => !q || c.asesor.nombre.toLowerCase().includes(q.toLowerCase()));
  if (!activo) return null;
  const dias = p.semanaDe(activo);
  const s = sumarDiasJornada(dias, reglas);
  const marcas: { dia: number; m: Marca }[] = [];
  dias.forEach((d, i) => marcasDelDia(d, reglas).forEach((m) => marcas.push({ dia: i, m })));
  marcas.sort((a, b) => a.dia - b.dia || b.m.severidad - a.m.severidad);
  const tendencias = tendenciasDe(dias, p.anteriorDe(activo), reglas);
  const diasConMarca = new Set(marcas.filter((x) => x.m.severidad >= 1).map((x) => x.dia)).size;
  const indiceSemana = p.semanas.indexOf(p.semana);
  const enlace = `font-semibold text-primario hover:underline ${anilloFoco}`;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {p.barra}
      <Tarjeta titulo="Elige a quién ver" acciones={<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre" aria-label="Buscar asesor" className={`${fieldClassSm} w-48`} />}>
        {filtrados.length ? (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Asesor">
            {filtrados.map((c) => {
              const marcado = c.asesor.id === activo.asesor.id;
              return (
                <button key={c.asesor.id} type="button" aria-pressed={marcado} onClick={() => p.setAid(c.asesor.id)} className={`flex min-h-11 flex-col items-start gap-px rounded-[10px] border px-3 py-1.5 text-left ${anilloFoco} ${marcado ? "border-foreground bg-accent" : "border-border bg-card hover:bg-muted"}`}>
                  <b className="text-[13px]">{c.asesor.nombre}</b>
                  <span className="text-[11px] text-muted-foreground">{c.asesor.tienda}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Nadie coincide con esa búsqueda.</p>
        )}
      </Tarjeta>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[17px] font-semibold">
          {activo.asesor.nombre} <span className="text-sm font-normal text-muted-foreground">· {activo.asesor.tienda} · semana del {etiquetaSemana(p.semana)}</span>
        </h2>
        <div className="flex items-center gap-1.5">
          <button type="button" aria-label="Semana anterior" disabled={indiceSemana >= p.semanas.length - 1} onClick={() => p.cambiarSemana(p.semanas[indiceSemana + 1])} className={`min-h-9 min-w-9 rounded-lg border border-border bg-card font-bold disabled:opacity-40 ${anilloFoco}`}>
            ‹
          </button>
          <button type="button" aria-label="Semana siguiente" disabled={indiceSemana <= 0} onClick={() => p.cambiarSemana(p.semanas[indiceSemana - 1])} className={`min-h-9 min-w-9 rounded-lg border border-border bg-card font-bold disabled:opacity-40 ${anilloFoco}`}>
            ›
          </button>
        </div>
      </div>

      <Rejilla>
        <Cifra titulo="Activo en el sistema" punto={s.activos < s.previsto - 120 ? 2 : "ok"} valor={dur(s.activos)} detalle={`Previsto: ${dur(s.previsto)}`} />
        <Cifra titulo="Extra que es trabajo" punto={s.anotados && s.reportado > s.extra + 30 ? 2 : "ok"} valor={s.extra ? dur(s.extra) : "0 min"} detalle={`Reportó ${s.reportado ? dur(s.reportado) : "0 min"}`} />
        <Cifra titulo="Sin actividad en jornada" punto={s.sinActividad > 120 ? 2 : 0} valor={dur(s.sinActividad)} detalle="Pausas de más de 5 min" />
        <Cifra titulo="Días con marcas" punto={tendencias.length ? 2 : "ok"} valor={`${diasConMarca} de ${s.trabajados}`} detalle={tendencias.length ? `${tendencias.length} tendencia${tendencias.length > 1 ? "s" : ""}` : "Sin tendencias"} />
      </Rejilla>

      <div className="grid gap-2.5" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(168px, 1fr))" }}>
        {dias.map((d, i) => {
          const e = estadoDia(d, reglas);
          const cab = (
            <div className="flex flex-wrap items-baseline justify-between gap-1.5">
              <b>{DIAS[i]}</b>
              <span className="text-[13px] text-muted-foreground">
                {fechaCorta(p.fechaDe(i))}
                {!d.libre ? ` · ${d.turno}` : ""}
              </span>
            </div>
          );
          if (d.libre)
            return (
              <div key={i} className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-dashed border-border bg-muted p-3">
                {cab}
                <span className="text-xs text-muted-foreground">Libre</span>
              </div>
            );
          if (d.momento === "futuro")
            return (
              <div key={i} className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-dashed border-border p-3">
                {cab}
                <span className="text-xs text-muted-foreground">
                  Por venir · {hm(d.ini)} – {hm(d.fin)}
                </span>
              </div>
            );
          const otras = marcasDelDia(d, reglas).filter((m) => m.severidad < 3).length;
          return (
            <button key={i} type="button" onClick={() => p.irAlDia(activo.asesor.id, i)} aria-label={`${DIAS_LARGOS[i]} ${fechaCorta(p.fechaDe(i))}: ${e.etiqueta} ${e.detalle}`} className={`flex min-w-0 flex-col gap-1.5 rounded-xl border border-border bg-card p-3 text-left hover:border-primario ${anilloFoco}`}>
              {cab}
              <div className={`flex items-center gap-1.5 font-bold ${e.severidad === 0 ? "text-success" : e.severidad === 3 ? "text-destructive" : e.severidad >= 1 ? "text-warning" : ""}`}>
                <Punto s={e.severidad === 0 ? "ok" : e.severidad} />
                {e.etiqueta}
                {e.detalle ? ` ${e.detalle}` : ""}
              </div>
              {d.conexion ? (
                <dl className="grid grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 text-[13px]">
                  <dt className="text-muted-foreground">Entró</dt>
                  <dd className="text-right tabular-nums">{hm(d.entro!)}</dd>
                  <dt className="text-muted-foreground">Almuerzo</dt>
                  <dd className="text-right tabular-nums">{d.almuerzo ? dur(d.almuerzo[1] - d.almuerzo[0]) : "Sin registro"}</dd>
                  <dt className="text-muted-foreground">Salió</dt>
                  <dd className="text-right tabular-nums">{hm(d.salio!)}</dd>
                  <dt className="text-muted-foreground">Activo</dt>
                  <dd className="text-right tabular-nums">{dur(d.activos)}</dd>
                </dl>
              ) : (
                <span className="text-[13px] text-muted-foreground">Sin minutos en el sistema</span>
              )}
              {d.cuenta && d.extra > 0 ? <span className="text-xs font-bold text-[color:var(--jornada-fuera)]">+{dur(d.extra)} de extra</span> : null}
              <span className="text-xs text-muted-foreground">{otras ? `${otras} marca${otras > 1 ? "s" : ""} más · ver el día` : "Ver el día"}</span>
            </button>
          );
        })}
      </div>

      <Tarjeta titulo="Todo lo que se marcó esta semana" nota="Incluye lo moderado, lo leve y lo menor">
        {tendencias.length || marcas.length ? (
          <ul>
            {tendencias.map((t) => (
              <li key={t.tipo} className="grid grid-cols-[auto_1fr_auto] items-start gap-x-2.5 gap-y-1 border-b border-border py-2.5">
                <span className="mt-1.5">
                  <Punto s={2} />
                </span>
                <div className="font-semibold">{`${activo.asesor.nombre} ${t.que} con frecuencia`}</div>
                <Pildora s={2} texto="Tendencia" />
                <div className="col-span-2 col-start-2 text-[13px] text-muted-foreground">
                  {t.dias} días esta semana{t.otra ? ` y ${t.otra} en la anterior` : ""}. Es una tendencia, no un día aislado
                </div>
              </li>
            ))}
            {marcas.map((x, i) => (
              <li key={i} className="grid grid-cols-[auto_1fr_auto] items-start gap-x-2.5 gap-y-1 border-b border-border py-2.5 last:border-b-0">
                <span className="mt-1.5">
                  <Punto s={x.m.severidad} />
                </span>
                <div className="font-semibold">{x.m.texto}</div>
                <Pildora s={x.m.severidad} />
                <div className="col-span-2 col-start-2 text-[13px] text-muted-foreground">
                  {DIAS_LARGOS[x.dia]} {fechaCorta(p.fechaDe(x.dia))} ·{" "}
                  <button type="button" className={enlace} onClick={() => p.irAlDia(activo.asesor.id, x.dia)}>
                    Ver el día
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Sin marcas esta semana.</p>
        )}
      </Tarjeta>
    </div>
  );
}
