"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { TablaRep, type ColumnaRep } from "@/app/(app)/tienda-reporteria/tabla-rep";
import { usePuedeAbrir } from "@/components/modulos-contexto";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { fieldClass, fieldClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { DIAS_PREDETERMINADOS, NOMBRE_FUENTE_BANCO, type FuenteBanco } from "@/lib/conciliacion/avisos-bancos";
import type { EstadoBancos } from "@/lib/conciliacion/avisos-bancos-servidor";
import type { ModuloBanco, PersonaBanco } from "@/lib/conciliacion/personas-bancos";
import { claseBoton, claseEnlace } from "../cobros-tiendas/piezas";
import { anotarDescargaBancos } from "../registro-actions";
import { desconectarCorreoBancos, guardarAvisosBancos, guardarRemitentesBancos, leerCorreoAhora } from "./actions";

export interface EventoBanco {
  id: string;
  cuando: string;
  quien: string;
  tipo: "entrada" | "descarga" | "cambio";
  que: string;
}

interface BuzonVista {
  correo: string;
  remitentes: string[];
  conectadoPor: string | null;
  ultimaLectura: string | null;
  error: string | null;
}

const NOMBRE_MODULO: Record<ModuloBanco, string> = { "conciliacion-bancaria": "Conciliación", "cobros-tiendas": "Cobros de tiendas", extractos: "Extractos", "bancos-control": "Control" };
const NOMBRE_TIPO = { entrada: "Entró", descarga: "Descargó", cambio: "Cambió" } as const;
const RESULTADO: Record<string, string> = {
  conectado: "Correo conectado. Escribe de quién se aceptan archivos.",
  cancelado: "No se conectó: se canceló en Google.",
  "sin-permiso": "Google no dio el permiso para leer. Vuelve a conectar y acéptalo.",
  "sin-variables": "Falta configurar la conexión con Google en el servidor.",
};

const Tarjeta = ({ titulo, accion, children }: { titulo: string; accion?: ReactNode; children: ReactNode }) => (
  <section aria-label={titulo} className="flex min-w-0 flex-col rounded-xl border border-border bg-card">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2">
      <h2 className="m-0 text-sm font-semibold">{titulo}</h2>
      {accion}
    </div>
    {children}
  </section>
);

export function ControlBancos({ estado, personas, eventos, buzon, correoDisponible, resultadoCorreo, puedeEscribir }: { estado: EstadoBancos | null; personas: PersonaBanco[]; eventos: EventoBanco[]; buzon: BuzonVista | null; correoDisponible: boolean; resultadoCorreo: string | null; puedeEscribir: boolean }) {
  return (
    <>
      {estado && <Avisos estado={estado} personas={personas} puedeEscribir={puedeEscribir} />}
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <QuienVe personas={personas} />
        <Correo buzon={buzon} disponible={correoDisponible} resultado={resultadoCorreo} puedeEscribir={puedeEscribir} />
      </div>
      <Registro eventos={eventos} />
    </>
  );
}

function Avisos({ estado, personas, puedeEscribir }: { estado: EstadoBancos; personas: PersonaBanco[]; puedeEscribir: boolean }) {
  const [reciben, setReciben] = useState<ReadonlySet<string>>(() => new Set(estado.ajustes.personas));
  const [dias, setDias] = useState<Record<FuenteBanco, string>>(() => Object.fromEntries(Object.entries(estado.ajustes.dias).map(([f, d]) => [f, String(d)])) as Record<FuenteBanco, string>);
  const [guardando, setGuardando] = useState(false);
  const { mostrarToast } = useToast();
  const router = useRouter();
  const cambio = estado.fuentes.some((f) => dias[f.fuente] !== String(f.limite)) || reciben.size !== estado.ajustes.personas.length || estado.ajustes.personas.some((p) => !reciben.has(p));

  async function guardar() {
    setGuardando(true);
    const r = await guardarAvisosBancos([...reciben], Object.fromEntries(Object.entries(dias).map(([f, d]) => [f, Number(d)])) as Record<FuenteBanco, number>).catch(() => ({ error: "Se cortó la conexión." }));
    setGuardando(false);
    mostrarToast(r.error ?? "Avisos guardados", r.error ? "destructive" : "success");
    if (!r.error) router.refresh();
  }

  return (
    <Tarjeta
      titulo="Archivos y avisos"
      accion={
        puedeEscribir && cambio ? (
          <Button type="button" onClick={guardar} disabled={guardando}>
            {guardando ? "Guardando…" : "Guardar"}
          </Button>
        ) : undefined
      }
    >
      <div className="grid gap-x-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="overflow-x-auto px-4 py-2" tabIndex={0} role="region" aria-label="Archivos de los bancos">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col" className="py-2 pr-3 text-left font-medium">Archivo</th>
                <th scope="col" className="px-3 py-2 text-left font-medium">Último dato</th>
                <th scope="col" className="px-3 py-2 text-left font-medium">Estado</th>
                <th scope="col" className="py-2 pl-3 text-right font-medium">Avisar después de</th>
              </tr>
            </thead>
            <tbody>
              {estado.fuentes.map((f) => (
                <tr key={f.fuente} className="border-t border-border/60">
                  <th scope="row" className="py-2 pr-3 text-left font-medium">{NOMBRE_FUENTE_BANCO[f.fuente]}</th>
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">{f.ultima ? `${f.ultima.slice(8, 10)}/${f.ultima.slice(5, 7)}/${f.ultima.slice(0, 4)}` : "Nunca"}</td>
                  <td className="px-3 py-2">
                    <Badge tone={f.falta ? "warning" : "success"}>{f.falta ? (f.dias === null ? "Falta" : `Falta, ${f.dias} días`) : "Al día"}</Badge>
                  </td>
                  <td className="py-2 pl-3 text-right whitespace-nowrap">
                    <input
                      inputMode="numeric"
                      aria-label={`Días para avisar de ${NOMBRE_FUENTE_BANCO[f.fuente]}`}
                      value={dias[f.fuente]}
                      placeholder={String(DIAS_PREDETERMINADOS[f.fuente])}
                      disabled={!puedeEscribir}
                      onChange={(e) => setDias((d) => ({ ...d, [f.fuente]: e.target.value.replace(/\D/g, "").slice(0, 2) }))}
                      className={`${fieldClassSm} w-14 text-right tabular-nums`}
                    />{" "}
                    días
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {estado.fallas.length > 0 && (
            <ul aria-label="Lecturas con fallas" className="m-0 flex list-none flex-col gap-1 border-t border-border p-0 py-3 text-sm text-destructive">
              {estado.fallas.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          )}
        </div>
        <fieldset disabled={!puedeEscribir} className="m-0 min-w-0 border-0 border-t border-border p-4 lg:border-t-0 lg:border-l">
          <legend className="float-left mb-2 w-full p-0 text-sm font-medium">Reciben el aviso ({reciben.size})</legend>
          <ul className="clear-both m-0 flex max-h-64 list-none flex-col overflow-y-auto p-0">
            {personas.map((p) => (
              <li key={p.id}>
                <label className="flex min-h-9 items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    className="h-4 w-4 shrink-0"
                    checked={reciben.has(p.id)}
                    onChange={(e) =>
                      setReciben((s) => {
                        const n = new Set(s);
                        if (e.target.checked) n.add(p.id);
                        else n.delete(p.id);
                        return n;
                      })
                    }
                  />
                  <span className="min-w-0 flex-1 truncate">{p.nombre}</span>
                  <span className="truncate text-xs text-muted-foreground">{p.rol}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      </div>
    </Tarjeta>
  );
}

function QuienVe({ personas }: { personas: PersonaBanco[] }) {
  const administra = usePuedeAbrir("usuarios");
  return (
    <Tarjeta titulo={`Quién ve los bancos (${personas.length})`}>
      <ul className="m-0 flex max-h-96 list-none flex-col overflow-y-auto p-0">
        {personas.map((p) => (
          <li key={p.id} className="flex flex-col gap-0.5 border-b border-border/60 px-4 py-2 text-sm last:border-0">
            <span className="flex flex-wrap items-baseline justify-between gap-x-3">
              {administra ? (
                <Link href={`/usuarios/personas/${p.id}`} className={claseEnlace}>
                  {p.nombre}
                </Link>
              ) : (
                <span className="font-medium">{p.nombre}</span>
              )}
              <span className="text-xs text-muted-foreground">{p.rol}</span>
            </span>
            <span className="text-xs text-muted-foreground">
              {(Object.keys(p.modulos) as ModuloBanco[]).map((m) => `${NOMBRE_MODULO[m]}${p.modulos[m] === "lectura" ? " (solo ver)" : ""}`).join(", ")}
            </span>
          </li>
        ))}
      </ul>
    </Tarjeta>
  );
}

function Correo({ buzon, disponible, resultado, puedeEscribir }: { buzon: BuzonVista | null; disponible: boolean; resultado: string | null; puedeEscribir: boolean }) {
  const [remitentes, setRemitentes] = useState(buzon?.remitentes.join("\n") ?? "");
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [quitar, setQuitar] = useState(false);
  const { mostrarToast } = useToast();
  const router = useRouter();
  const correr = async (que: string, accion: () => Promise<{ error?: string; aviso?: string }>, listo: string) => {
    setOcupado(que);
    const r = await accion().catch(() => ({ error: "Se cortó la conexión." }) as { error?: string; aviso?: string });
    setOcupado(null);
    setQuitar(false);
    mostrarToast(r.error ?? r.aviso ?? listo, r.error ? "destructive" : "success");
    if (!r.error) router.refresh();
  };
  return (
    <Tarjeta titulo="Archivos por correo" accion={<Badge tone={buzon ? (buzon.error ? "destructive" : "success") : "neutral"}>{buzon ? (buzon.error ? "Con error" : "Conectado") : "Sin conectar"}</Badge>}>
      <div className="flex flex-col gap-4 p-4 text-sm">
        {resultado && <p role="status" className="m-0">{RESULTADO[resultado] ?? "No se pudo conectar. Vuelve a intentarlo."}</p>}
        {!buzon ? (
          <>
            <p className="m-0 text-muted-foreground">{disponible ? "Los archivos se siguen subiendo a mano hasta conectar el correo donde llegan. El sistema solo lo lee." : "Los archivos se siguen subiendo a mano. Falta configurar la conexión con Google en el servidor."}</p>
            {puedeEscribir && disponible && (
              // Sale a Google: es una navegación completa, no una página del sistema.
              <a href="/api/facturas/gmail/conectar?para=bancos" className={`${claseBoton} inline-flex w-fit items-center no-underline`}>
                Conectar el correo
              </a>
            )}
          </>
        ) : (
          <>
            <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
              <dt className="text-muted-foreground">Correo</dt>
              <dd className="m-0 truncate">{buzon.correo}</dd>
              <dt className="text-muted-foreground">Última lectura</dt>
              <dd className="m-0">{buzon.ultimaLectura ?? "Ninguna"}</dd>
              {buzon.conectadoPor && (
                <>
                  <dt className="text-muted-foreground">Lo conectó</dt>
                  <dd className="m-0">{buzon.conectadoPor}</dd>
                </>
              )}
            </dl>
            {buzon.error && <p role="alert" className="m-0 text-destructive">{buzon.error}</p>}
            <label className="flex flex-col gap-1">
              <span className="font-medium">Se aceptan archivos de</span>
              <textarea rows={4} value={remitentes} disabled={!puedeEscribir} onChange={(e) => setRemitentes(e.target.value)} placeholder={"alertas@banco.com\nbanco.com"} className={fieldClass} />
            </label>
            {puedeEscribir && (
              <div className="flex flex-wrap gap-2">
                {remitentes.trim() !== buzon.remitentes.join("\n") && (
                  <Button type="button" disabled={!!ocupado} onClick={() => correr("remitentes", () => guardarRemitentesBancos(remitentes), "Remitentes guardados")}>
                    {ocupado === "remitentes" ? "Guardando…" : "Guardar"}
                  </Button>
                )}
                <button type="button" disabled={!!ocupado} onClick={() => correr("leer", leerCorreoAhora, "Correo leído")} className={claseBoton}>
                  {ocupado === "leer" ? "Leyendo…" : "Leer ahora"}
                </button>
                <button type="button" disabled={!!ocupado} onClick={() => (quitar ? correr("quitar", desconectarCorreoBancos, "Correo desconectado") : setQuitar(true))} className={claseBoton}>
                  {ocupado === "quitar" ? "Desconectando…" : quitar ? "Sí, desconectar" : "Desconectar"}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </Tarjeta>
  );
}

const COLUMNAS: ColumnaRep<EventoBanco>[] = [
  { id: "cuando", titulo: "Fecha y hora", valor: (e) => e.cuando, celda: (e) => <span className="whitespace-nowrap tabular-nums">{e.cuando}</span> },
  { id: "quien", titulo: "Quién", valor: (e) => e.quien, celda: (e) => <span className="font-medium whitespace-nowrap">{e.quien}</span> },
  { id: "tipo", titulo: "Hizo", valor: (e) => NOMBRE_TIPO[e.tipo], celda: (e) => <Badge tone={e.tipo === "descarga" ? "warning" : e.tipo === "cambio" ? "azul" : "neutral"}>{NOMBRE_TIPO[e.tipo]}</Badge> },
  { id: "que", titulo: "Qué", valor: (e) => e.que },
];

function Registro({ eventos }: { eventos: EventoBanco[] }) {
  const [quien, setQuien] = useState("");
  const [tipo, setTipo] = useState("");
  const personas = useMemo(() => [...new Set(eventos.map((e) => e.quien))].sort((a, b) => a.localeCompare(b, "es")), [eventos]);
  const filas = useMemo(() => eventos.filter((e) => (!quien || e.quien === quien) && (!tipo || e.tipo === tipo)), [eventos, quien, tipo]);
  return (
    <TablaRep
      clave="registro-bancos"
      etiqueta="Registro de los bancos"
      filas={filas}
      columnas={COLUMNAS}
      llave={(e) => e.id}
      vacio="Nada en los últimos 60 días."
      antesDeDescargar={async (formato, n) => (await anotarDescargaBancos("Registro de los bancos", formato, n)).ok}
      extra={
        <>
          <h2 className="m-0 mr-2 text-sm font-semibold">Registro</h2>
          <select aria-label="Persona" value={quien} onChange={(e) => setQuien(e.target.value)} className={`min-h-9 ${fieldClassSm}`}>
            <option value="">Todas las personas</option>
            {personas.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          <select aria-label="Qué hizo" value={tipo} onChange={(e) => setTipo(e.target.value)} className={`min-h-9 ${fieldClassSm}`}>
            <option value="">Todo</option>
            <option value="entrada">Entradas</option>
            <option value="descarga">Descargas</option>
            <option value="cambio">Cambios</option>
          </select>
        </>
      }
    />
  );
}
