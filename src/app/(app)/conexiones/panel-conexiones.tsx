"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FechaHora } from "@/components/ui/fecha-hora";
import { fieldClass, labelClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { cambiarTarea, guardarConexion, quitarConexion } from "@/lib/espacios/conexiones-acciones";

export interface ConexionFila {
  cual: string;
  cuando: string;
  valores: Record<string, string>;
  guardados: string[];
}
export interface ServicioFila {
  clave: string;
  nombre: string;
  para: string;
  repetible: "tienda" | "numero" | "pais" | null;
  campos: { variable: string; etiqueta: string; secreto: boolean; opcional: boolean; ayuda: string | null }[];
  webhook: string | null;
  conectadas: ConexionFila[];
}
export interface TareaFila {
  clave: string;
  nombre: string;
  que: string;
  activa: boolean;
  ultima: string | null;
  ultimoOk: boolean | null;
  falta: string | null;
}

const CUAL = { tienda: "Tienda", numero: "Número, con el código del país", pais: "País" } as const;
const nombreCual = (s: ServicioFila, cual: string) => (s.repetible === "numero" ? `+${cual}` : cual.replaceAll("_", " "));

export function PanelConexiones({ servicios, tareas, conCuenta, paises, listo }: { servicios: ServicioFila[]; tareas: TareaFila[]; conCuenta: { nombre: string; href: string }[]; paises: { codigo: string; nombre: string }[]; listo: boolean }) {
  const [pestana, setPestana] = useState<"conexiones" | "tareas">("conexiones");
  const pestanas = [
    { clave: "conexiones", texto: "Conexiones", n: servicios.filter((s) => s.conectadas.length).length },
    { clave: "tareas", texto: "Tareas automáticas", n: tareas.filter((t) => t.activa).length },
  ] as const;
  return (
    <div className="mt-3 flex flex-col gap-3">
      <div role="tablist" aria-label="Conexiones del espacio" className="flex gap-1 border-b border-border">
        {pestanas.map((p) => (
          <button key={p.clave} type="button" role="tab" id={`tab-${p.clave}`} aria-selected={pestana === p.clave} aria-controls={`panel-${p.clave}`} onClick={() => setPestana(p.clave)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${pestana === p.clave ? "border-primario text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
            {p.texto} <span className="tabular-nums text-muted-foreground">{p.n}</span>
          </button>
        ))}
      </div>
      {!listo && <p role="alert" className="text-sm text-destructive">Todavía no se pueden guardar claves: falta INTEGRACIONES_TOKEN_KEY en el servidor.</p>}
      <div role="tabpanel" id={`panel-${pestana}`} aria-labelledby={`tab-${pestana}`}>
        {pestana === "conexiones" ? (
          <>
            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
              {servicios.map((s) => <Servicio key={s.clave} servicio={s} paises={paises} listo={listo} />)}
            </ul>
            <p className="mt-3 text-sm text-muted-foreground">
              Se conectan entrando con la cuenta, en su propia pantalla:{" "}
              {conCuenta.map((c, i) => (
                <span key={c.href}>{i > 0 && " · "}<Link href={c.href} className="font-medium text-primario underline-offset-2 hover:underline">{c.nombre}</Link></span>
              ))}
            </p>
          </>
        ) : (
          <Tareas tareas={tareas} />
        )}
      </div>
    </div>
  );
}

function Servicio({ servicio: s, paises, listo }: { servicio: ServicioFila; paises: { codigo: string; nombre: string }[]; listo: boolean }) {
  /** Qué se está editando: una conexión ya guardada, una nueva («») o nada. */
  const [abierta, setAbierta] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const { mostrarToast } = useToast();
  const router = useRouter();
  const actual = s.conectadas.find((c) => c.cual === abierta);
  const puedeOtra = s.repetible !== null || s.conectadas.length === 0;

  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{s.nombre}</p>
          <p className="text-xs text-muted-foreground">{s.para}</p>
        </div>
        {puedeOtra && abierta === null && (
          <Button type="button" variant="secondary" disabled={!listo} onClick={() => setAbierta("")}>{s.conectadas.length ? "Agregar otra" : "Conectar"}</Button>
        )}
      </div>
      {s.conectadas.map((c) => (
        <div key={c.cual} className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-muted px-3 py-1.5 text-sm">
          <Badge tone="info">Conectado</Badge>
          {s.repetible && <span className="font-medium">{nombreCual(s, c.cual)}</span>}
          <span className="text-xs text-muted-foreground"><FechaHora iso={c.cuando} /></span>
          <span className="ml-auto flex gap-1">
            <Button type="button" variant="ghost" disabled={pending} onClick={() => setAbierta(abierta === c.cual ? null : c.cual)}>Cambiar</Button>
            <Button type="button" variant="ghost" disabled={pending}
              onClick={() => {
                if (!window.confirm(`¿Desconectar ${s.nombre}${s.repetible ? ` · ${nombreCual(s, c.cual)}` : ""}? El sistema deja de usarla; los datos que ya trajo se quedan.`)) return;
                start(async () => {
                  const r = await quitarConexion(s.clave, c.cual);
                  mostrarToast(r.ok ? r.mensaje : r.error, r.ok ? undefined : "destructive");
                  router.refresh();
                });
              }}>
              Desconectar
            </Button>
          </span>
        </div>
      ))}
      {abierta !== null && (
        <form
          key={abierta}
          autoComplete="off"
          className="mt-3 grid gap-3 rounded-md border border-border p-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            start(async () => {
              const r = await guardarConexion(s.clave, abierta || String(f.get("cual") ?? ""), Object.fromEntries(s.campos.map((c) => [c.variable, String(f.get(c.variable) ?? "")])));
              mostrarToast(r.ok ? r.mensaje : r.error, r.ok ? undefined : "destructive");
              if (r.ok) setAbierta(null);
              router.refresh();
            });
          }}
        >
          {s.repetible && !abierta && (
            <label className="flex flex-col gap-1 sm:col-span-2">
              <span className={labelClassSm}>{CUAL[s.repetible]}</span>
              {s.repetible === "pais" ? (
                <select name="cual" required defaultValue="" className={fieldClass}>
                  <option value="" disabled>Elige el país</option>
                  {paises.map((p) => <option key={p.codigo} value={p.codigo}>{p.nombre}</option>)}
                </select>
              ) : (
                <input name="cual" required maxLength={40} className={fieldClass} />
              )}
            </label>
          )}
          {s.campos.map((c) => {
            const guardado = actual?.guardados.includes(c.variable) ?? false;
            return (
              <label key={c.variable} className="flex min-w-0 flex-col gap-1">
                <span className={labelClassSm}>{c.etiqueta}{c.opcional ? " (opcional)" : ""}</span>
                <input name={c.variable} type={c.secreto ? "password" : "text"} autoComplete={c.secreto ? "new-password" : "off"} spellCheck={false} required={!c.opcional && !(c.secreto && guardado)}
                  defaultValue={c.secreto ? "" : (actual?.valores[c.variable] ?? "")} placeholder={c.secreto && guardado ? "Guardada: déjalo vacío para no cambiarla" : (c.ayuda ?? "")} className={fieldClass} />
              </label>
            );
          })}
          {s.webhook && (
            <p className="text-xs text-muted-foreground sm:col-span-2">
              Dirección para los avisos (se pega en {s.nombre}): <code className="break-all text-foreground">{s.webhook}</code>
            </p>
          )}
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" disabled={pending}>{pending ? "Probando…" : "Guardar y probar"}</Button>
            <Button type="button" variant="ghost" disabled={pending} onClick={() => setAbierta(null)}>Cancelar</Button>
          </div>
        </form>
      )}
    </li>
  );
}

function Tareas({ tareas }: { tareas: TareaFila[] }) {
  const [pending, start] = useTransition();
  const { mostrarToast } = useToast();
  const router = useRouter();
  return (
    <ul className="divide-y divide-border rounded-xl border border-border bg-card">
      {tareas.map((t) => (
        <li key={t.clave} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2.5">
          <input id={`tarea-${t.clave}`} type="checkbox" checked={t.activa} disabled={pending || (!t.activa && t.falta !== null)} className="h-4 w-4 shrink-0 accent-primario"
            onChange={(e) => {
              const activa = e.target.checked;
              start(async () => {
                const r = await cambiarTarea(t.clave, activa);
                mostrarToast(r.ok ? r.mensaje : r.error, r.ok ? undefined : "destructive");
                router.refresh();
              });
            }} />
          <label htmlFor={`tarea-${t.clave}`} className="min-w-0 flex-1">
            <span className="block text-sm font-medium">{t.nombre}</span>
            <span className="block text-xs text-muted-foreground">{t.que}</span>
          </label>
          <span className="w-full pl-7 text-xs text-muted-foreground sm:w-auto sm:pl-0 sm:text-right">
            {t.falta ? `Falta conectar: ${t.falta}` : t.ultima ? <>{t.ultimoOk === false ? <span className="text-destructive">Falló · </span> : null}<FechaHora iso={t.ultima} /></> : t.activa ? "Todavía no corre" : "Apagada"}
          </span>
        </li>
      ))}
    </ul>
  );
}
