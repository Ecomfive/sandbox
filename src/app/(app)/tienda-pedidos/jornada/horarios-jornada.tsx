"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { anilloFoco, fieldClass, fieldClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import type { DatosJornada, AsesorJornada } from "@/lib/jornada/datos";
import { cicloDeSemana, esZona, horaDeMinutos, minutosDeHora, NOMBRE_ZONA, type ZonaHorarios } from "@/lib/jornada/zona";
import { agregarAsesor, guardarCambioDeHorario, guardarHorarios, guardarReglas, guardarRotacion, quitarAsesor, type HorarioDia } from "./actions";
import { DIAS, DIAS_LARGOS, Tarjeta } from "./piezas-jornada";

export interface Candidato {
  id: string;
  nombre: string;
}

interface Fila {
  libre: boolean;
  entra: string;
  sale: string;
  almuerzo: string;
}

const PRESETS: { nombre: string; entra: string; sale: string; almuerzo: string }[] = [
  { nombre: "Día 8:00 – 18:00 · almuerzo 12:30", entra: "08:00", sale: "18:00", almuerzo: "12:30" },
  { nombre: "Mañana 7:00 – 15:00 · almuerzo 11:00", entra: "07:00", sale: "15:00", almuerzo: "11:00" },
  { nombre: "Tarde 14:00 – 21:00 · cena 18:00", entra: "14:00", sale: "21:00", almuerzo: "18:00" },
];

const filaDe = (h: { entra: number | null; sale: number | null; almuerzo: number | null }): Fila =>
  h.entra === null || h.sale === null ? { libre: true, entra: "", sale: "", almuerzo: "" } : { libre: false, entra: horaDeMinutos(h.entra), sale: horaDeMinutos(h.sale), almuerzo: h.almuerzo === null ? "" : horaDeMinutos(h.almuerzo) };

function aHorario(f: Fila, dia: number): HorarioDia {
  if (f.libre) return { dia, entra: null, sale: null, almuerzo: null };
  return { dia, entra: minutosDeHora(f.entra), sale: minutosDeHora(f.sale), almuerzo: f.almuerzo === "" ? null : minutosDeHora(f.almuerzo) };
}

/** Pestaña «Horarios y reglas»: las reglas de lo que se marca, los asesores de cada tienda y el horario de cada uno (entrada, salida y almuerzo, con rotación semanal). */
export function HorariosJornada({ datos, candidatos, puedeEditar }: { datos: DatosJornada; candidatos: Candidato[]; puedeEditar: boolean }) {
  const porTienda = datos.tiendas.map((t) => ({ tienda: t, asesores: datos.asesores.filter((a) => a.tiendaId === t.id) }));
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <ReglasEditor key={`${datos.reglas.leve}|${datos.reglas.moderada}|${datos.reglas.grave}|${datos.reglas.extra}|${datos.zonaBase}`} datos={datos} puedeEditar={puedeEditar} />
      {puedeEditar && <AgregarAsesor datos={datos} candidatos={candidatos.filter((c) => !datos.asesores.some((a) => a.id === c.id))} />}
      {porTienda
        .filter((x) => x.asesores.length)
        .map(({ tienda, asesores }) => (
          <Tarjeta key={tienda.id} titulo={tienda.nombre} nota={`Hora de entrada, salida y almuerzo de cada uno, en hora de ${NOMBRE_ZONA[datos.zonaBase]}`}>
            <div className="flex flex-col gap-5">
              {asesores.map((a) => (
                <EditorAsesor key={`${a.id}|${JSON.stringify(a.horarios)}|${a.ciclos}|${a.ancla}`} asesor={a} datos={datos} puedeEditar={puedeEditar} />
              ))}
            </div>
          </Tarjeta>
        ))}
      <Tarjeta titulo="Cómo se mide">
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
          <li>Cuenta un minuto cuando la persona tiene el sistema abierto y movió el mouse o el teclado en los últimos 5 minutos. Es el mismo dato de Rendimiento.</li>
          <li>Entrada y salida son el primer y el último minuto activo del día. El almuerzo es el hueco más largo, de al menos 15 minutos, que empieza cerca de su hora.</li>
          <li>Una pausa de más de 5 minutos dentro de la jornada es una ausencia. Lo que se hace fuera del sistema no se ve.</li>
          <li>La conversación de iComfly y las etiquetas de Shopify se hacen desde la ficha del pedido, así que cuentan como trabajo en el sistema.</li>
          <li>El sistema mide en hora de Panamá. Los horarios están escritos en hora de {NOMBRE_ZONA[datos.zonaBase]} y se pasan a una sola hora para compararlos, así que la diferencia no cambia nada de lo que ves.</li>
          <li>La hora extra que reporta cada asesor se anota por día, en Resumen › Un día.</li>
        </ul>
      </Tarjeta>
    </div>
  );
}

function ReglasEditor({ datos, puedeEditar }: { datos: DatosJornada; puedeEditar: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, empezar] = useTransition();
  const [v, setV] = useState({ leve: String(datos.reglas.leve), moderada: String(datos.reglas.moderada), grave: String(datos.reglas.grave), extra: String(datos.reglas.extra) });
  const [zona, setZona] = useState<ZonaHorarios>(datos.zonaBase);
  const cambiado = v.leve !== String(datos.reglas.leve) || v.moderada !== String(datos.reglas.moderada) || v.grave !== String(datos.reglas.grave) || v.extra !== String(datos.reglas.extra) || zona !== datos.zonaBase;
  const campo = (clave: keyof typeof v, texto: string) => (
    <label className="flex items-center gap-2 text-sm">
      {texto}
      <input type="number" min={1} value={v[clave]} disabled={!puedeEditar} onChange={(e) => setV((x) => ({ ...x, [clave]: e.target.value }))} className={`${fieldClassSm} w-16 text-right`} />
      min
    </label>
  );
  return (
    <Tarjeta titulo="Qué se marca y con cuánta fuerza">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
        {campo("leve", "Leve desde")}
        {campo("moderada", "Moderado desde")}
        {campo("grave", "Grave desde")}
        {campo("extra", "La hora extra cuenta desde")}
        <label className="flex items-center gap-2 text-sm">
          Los horarios están en hora de
          <select value={zona} disabled={!puedeEditar} onChange={(e) => esZona(e.target.value) && setZona(e.target.value)} className={fieldClassSm}>
            <option value="America/Caracas">Venezuela</option>
            <option value="America/Panama">Panamá</option>
          </select>
        </label>
        {puedeEditar && (
          <button
            type="button"
            disabled={!cambiado || pendiente}
            onClick={() =>
              empezar(async () => {
                const r = await guardarReglas({ leve: Number(v.leve), moderada: Number(v.moderada), grave: Number(v.grave), extra: Number(v.extra), zona });
                if (r.error) mostrarToast(r.error, "destructive");
                else {
                  mostrarToast("Reglas guardadas.", "success");
                  router.refresh();
                }
              })
            }
            className={`min-h-9 rounded-md bg-foreground px-3.5 text-sm font-semibold text-background disabled:opacity-40 ${anilloFoco}`}
          >
            {pendiente ? "Guardando…" : "Guardar reglas"}
          </button>
        )}
      </div>
      <p className="mt-2.5 text-[13px] text-muted-foreground">
        Menos de «leve» se anota en gris. En «Para atender» solo salen lo grave y las tendencias; una misma falta 3 días en una semana, o 2 semanas seguidas, es una tendencia. Si los horarios se pasaron en otra hora, cámbiala aquí: los minutos guardados se leen en la hora que elijas.
      </p>
    </Tarjeta>
  );
}

function AgregarAsesor({ datos, candidatos }: { datos: DatosJornada; candidatos: Candidato[] }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, empezar] = useTransition();
  const [persona, setPersona] = useState("");
  const [tienda, setTienda] = useState(datos.tiendas[0]?.id ?? "");
  return (
    <Tarjeta titulo="Agregar un asesor">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          Persona
          <select value={persona} onChange={(e) => setPersona(e.target.value)} className={`${fieldClass} min-w-56`}>
            <option value="">Elige a la persona</option>
            {candidatos.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Tienda
          <select value={tienda} onChange={(e) => setTienda(e.target.value)} className={fieldClass}>
            {datos.tiendas.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nombre}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={!persona || !tienda || pendiente}
          onClick={() =>
            empezar(async () => {
              const r = await agregarAsesor(persona, tienda);
              if (r.error) mostrarToast(r.error, "destructive");
              else {
                setPersona("");
                mostrarToast("Agregado. Escribe su horario más abajo.", "success");
                router.refresh();
              }
            })
          }
          className={`min-h-10 rounded-md bg-foreground px-4 text-sm font-semibold text-background disabled:opacity-40 ${anilloFoco}`}
        >
          {pendiente ? "Agregando…" : "Agregar"}
        </button>
      </div>
    </Tarjeta>
  );
}

function EditorAsesor({ asesor, datos, puedeEditar }: { asesor: AsesorJornada; datos: DatosJornada; puedeEditar: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, empezar] = useTransition();
  const [ciclo, setCiclo] = useState<0 | 1 | 2>(asesor.ciclos === 2 ? cicloDeSemana(datos.semana, asesor.ancla, 2) : 0);
  const [filas, setFilas] = useState<Fila[][]>(() => asesor.horarios.map((c) => c.map(filaDe)));
  const [quitar, setQuitar] = useState(false);
  const original = asesor.horarios[ciclo].map(filaDe);
  const actual = filas[ciclo];
  const sucio = JSON.stringify(original) !== JSON.stringify(actual);
  const sucioOtro = (c: 0 | 1 | 2) => JSON.stringify(asesor.horarios[c].map(filaDe)) !== JSON.stringify(filas[c]);

  const poner = (dia: number, cambio: Partial<Fila>) => setFilas((f) => f.map((c, i) => (i === ciclo ? c.map((x, d) => (d === dia ? { ...x, ...cambio } : x)) : c)));
  const aplicar = (p: (typeof PRESETS)[number]) => {
    const algunoTrabaja = actual.some((x) => !x.libre);
    setFilas((f) => f.map((c, i) => (i === ciclo ? c.map((x, d) => (algunoTrabaja ? !x.libre : d < 5) ? { libre: false, entra: p.entra, sale: p.sale, almuerzo: p.almuerzo } : x) : c)));
  };
  const copiarLunes = () => setFilas((f) => f.map((c, i) => (i === ciclo ? c.map((x, d) => (d === 0 ? x : { ...c[0] })) : c)));

  function guardar() {
    const dias = actual.map((f, d) => aHorario(f, d));
    if (dias.some((d, i) => !actual[i].libre && (d.entra === null || d.sale === null))) {
      mostrarToast("Escribe la hora de entrada y la de salida de cada día que no sea libre.", "destructive");
      return;
    }
    empezar(async () => {
      const r = await guardarHorarios(asesor.id, ciclo, dias);
      if (r.error) mostrarToast(r.error, "destructive");
      else {
        mostrarToast("Horario guardado.", "success");
        router.refresh();
      }
    });
  }
  function cambio(desde: string | null) {
    empezar(async () => {
      const r = await guardarCambioDeHorario(asesor.id, desde);
      if (r.error) mostrarToast(r.error, "destructive");
      else {
        if (desde === null && ciclo === 2) setCiclo(0);
        router.refresh();
      }
    });
  }
  const pestanas: (0 | 1 | 2)[] = [...(asesor.ciclos === 2 ? ([0, 1] as const) : ([0] as const)), ...(asesor.cambioDesde ? ([2] as const) : ([] as const))];
  const nombreCiclo = (c: 0 | 1 | 2) => (c === 2 ? "Horario anterior" : asesor.ciclos === 2 ? `Semana ${c === 0 ? "A" : "B"}` : "Horario actual");
  function rotacion(ciclos: 1 | 2, ancla: string | null) {
    empezar(async () => {
      const r = await guardarRotacion(asesor.id, ciclos, ancla);
      if (r.error) mostrarToast(r.error, "destructive");
      else router.refresh();
    });
  }

  return (
    <div className="min-w-0 rounded-xl border border-border p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[15px] font-semibold">{asesor.nombre}</h3>
        {puedeEditar &&
          (quitar ? (
            <span className="flex items-center gap-2 text-sm">
              ¿Sacar a {asesor.nombre} de la jornada?
              <button type="button" disabled={pendiente} onClick={() => empezar(async () => { const r = await quitarAsesor(asesor.id); if (r.error) mostrarToast(r.error, "destructive"); else router.refresh(); })} className={`min-h-9 rounded-md bg-destructive px-3 text-sm font-semibold text-white ${anilloFoco}`}>
                Sí, sacar
              </button>
              <button type="button" onClick={() => setQuitar(false)} className={`min-h-9 rounded-md border border-border px-3 text-sm ${anilloFoco}`}>
                No
              </button>
            </span>
          ) : (
            <button type="button" onClick={() => setQuitar(true)} className={`min-h-9 rounded-md border border-border px-3 text-sm text-muted-foreground hover:bg-muted ${anilloFoco}`}>
              Quitar
            </button>
          ))}
      </div>

      {puedeEditar && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[10px] bg-accent px-3 py-2 text-sm text-accent-foreground">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={asesor.ciclos === 2} disabled={pendiente} onChange={(e) => rotacion(e.target.checked ? 2 : 1, e.target.checked ? (asesor.ancla ?? datos.semana) : null)} />
            Rota cada semana con otro turno
          </label>
          {asesor.ciclos === 2 && (
            <>
              <label className="flex items-center gap-2">
                La semana A empieza el lunes
                <input type="date" value={asesor.ancla ?? ""} disabled={pendiente} onChange={(e) => e.target.value && rotacion(2, e.target.value)} className={fieldClassSm} />
              </label>
              <span>Esta semana toca la {cicloDeSemana(datos.semana, asesor.ancla, 2) === 0 ? "A" : "B"}; cada lunes se invierten.</span>
            </>
          )}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={asesor.cambioDesde !== null} disabled={pendiente} onChange={(e) => cambio(e.target.checked ? datos.semana : null)} />
            Antes de una fecha tenía otro horario
          </label>
          {asesor.cambioDesde !== null && (
            <label className="flex items-center gap-2">
              El horario actual rige desde el
              <input type="date" value={asesor.cambioDesde} disabled={pendiente} onChange={(e) => e.target.value && cambio(e.target.value)} className={fieldClassSm} />
            </label>
          )}
        </div>
      )}

      {pestanas.length > 1 && (
        <div className="mt-2.5 inline-flex overflow-hidden rounded-[10px] border border-border" role="group" aria-label="Horario que se edita">
          {pestanas.map((c) => (
            <button key={c} type="button" aria-pressed={ciclo === c} onClick={() => setCiclo(c)} className={`min-h-9 px-3.5 text-sm font-semibold ${ciclo === c ? "bg-foreground text-background" : "bg-card text-muted-foreground hover:bg-muted"}`}>
              {nombreCiclo(c)}
              {sucioOtro(c) ? " •" : ""}
            </button>
          ))}
        </div>
      )}

      <div className="mt-2.5 overflow-x-auto">
        <table className="w-full min-w-[480px] border-collapse text-sm">
          <thead>
            <tr className="bg-muted text-[11px] uppercase tracking-wide text-muted-foreground">
              <th scope="col" className="px-2.5 py-2 text-left">Día</th>
              <th scope="col" className="px-2.5 py-2 text-left">Libre</th>
              <th scope="col" className="px-2.5 py-2 text-left">Entra</th>
              <th scope="col" className="px-2.5 py-2 text-left">Sale</th>
              <th scope="col" className="px-2.5 py-2 text-left">Almuerzo</th>
            </tr>
          </thead>
          <tbody>
            {actual.map((f, d) => (
              <tr key={d} className="border-t border-border">
                <th scope="row" className="px-2.5 py-1.5 text-left font-semibold">{DIAS[d]}</th>
                <td className="px-2.5 py-1.5">
                  <input type="checkbox" aria-label={`${asesor.nombre} libra el ${DIAS_LARGOS[d]}`} checked={f.libre} disabled={!puedeEditar} onChange={(e) => poner(d, e.target.checked ? { libre: true } : { libre: false, entra: f.entra || "08:00", sale: f.sale || "18:00" })} />
                </td>
                {(["entra", "sale", "almuerzo"] as const).map((campo) => (
                  <td key={campo} className="px-2.5 py-1.5">
                    <input type="time" aria-label={`${asesor.nombre}, ${DIAS_LARGOS[d]}: ${campo === "entra" ? "entrada" : campo === "sale" ? "salida" : "almuerzo"}`} value={f[campo]} disabled={!puedeEditar || f.libre} onChange={(e) => poner(d, { [campo]: e.target.value })} className={fieldClassSm} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {puedeEditar && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {PRESETS.map((p) => (
            <button key={p.nombre} type="button" onClick={() => aplicar(p)} className={`min-h-9 rounded-full border border-border bg-card px-3 text-[13px] font-semibold text-muted-foreground hover:bg-muted ${anilloFoco}`}>
              {p.nombre}
            </button>
          ))}
          <button type="button" onClick={copiarLunes} className={`min-h-9 rounded-full border border-border bg-card px-3 text-[13px] font-semibold text-muted-foreground hover:bg-muted ${anilloFoco}`}>
            Copiar el lunes a los demás días
          </button>
          <span className="flex-1" />
          {sucio && (
            <button type="button" onClick={() => setFilas((f) => f.map((c, i) => (i === ciclo ? original : c)))} className={`min-h-9 rounded-md border border-border px-3 text-sm ${anilloFoco}`}>
              Descartar
            </button>
          )}
          <button type="button" disabled={!sucio || pendiente} onClick={guardar} className={`min-h-9 rounded-md bg-foreground px-4 text-sm font-semibold text-background disabled:opacity-40 ${anilloFoco}`}>
            {pendiente ? "Guardando…" : "Guardar horario"}
          </button>
        </div>
      )}
    </div>
  );
}
