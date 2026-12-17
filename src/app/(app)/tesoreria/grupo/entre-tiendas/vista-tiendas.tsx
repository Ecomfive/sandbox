"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MarcoAF4 } from "@/components/af4/marco-af4";
import { claseCifra } from "@/components/af4/estilos-af4";
import { fieldClassSm, labelClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { dinero2 } from "@/lib/af4/formato";
import { ETIQUETA_TIPO_TIENDAS, saldosEntreTiendas, type SaldoTiendas } from "@/lib/finanzas/cuentas-tiendas";
import { compensarTiendas, quitarRenglonTiendas, registrarCargoTiendas, saldarTiendas } from "./actions";
import type { DatosEntreTiendas } from "./datos";

const BOTON = "rounded-md border border-border-control bg-card px-2.5 py-1 text-xs font-medium hover:bg-accent disabled:opacity-50";
const PRIMARIO = "rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background hover:opacity-90 disabled:opacity-50";

export function VistaEntreTiendas({ datos, hoy, puedeEscribir }: { datos: DatosEntreTiendas; hoy: string; puedeEscribir: boolean }) {
  const nombre = new Map(datos.tiendas.map((t) => [t.id, t.nombre]));
  const n = (id: string | null) => (id ? (nombre.get(id) ?? "—") : "—");
  const saldos = saldosEntreTiendas(datos.movs).filter((s) => s.aDebeB > 0.004 || s.bDebeA > 0.004);
  const [saldando, setSaldando] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-6">
      <MarcoAF4 id="titulo-saldos-tiendas" titulo="Quién le debe a quién" detalle="USD · por par de tiendas de la misma empresa" sinRelleno>
        {saldos.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">Las tiendas no se deben nada.</p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {saldos.map((s) => {
              const clave = `${s.a}|${s.b}`;
              return (
                <li key={clave} className="flex flex-col gap-2 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="min-w-0 flex-1 font-medium">
                      {s.debe ? `${n(s.debe)} le debe a ${n(s.aQuien)}` : `${n(s.a)} y ${n(s.b)} quedan en cero`}
                    </span>
                    <span className={`text-base font-semibold ${claseCifra}`}>{dinero2(s.neto)}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {n(s.b)} le debe {dinero2(s.bDebeA)} a {n(s.a)} · {n(s.a)} le debe {dinero2(s.aDebeB)} a {n(s.b)}
                    {s.compensable > 0 && ` · se pueden compensar ${dinero2(s.compensable)}`}
                  </p>
                  {puedeEscribir && (
                    <div className="flex flex-wrap gap-2">
                      {s.compensable > 0 && <BotonCompensar s={s} etiqueta={`Compensar ${dinero2(s.compensable)}`} />}
                      {s.neto > 0 && (
                        <button type="button" className={BOTON} aria-expanded={saldando === clave} onClick={() => setSaldando(saldando === clave ? null : clave)}>
                          Saldar con transferencia
                        </button>
                      )}
                    </div>
                  )}
                  {saldando === clave && <FormSaldar s={s} hoy={hoy} cuentas={datos.cuentas} n={n} alTerminar={() => setSaldando(null)} />}
                </li>
              );
            })}
          </ul>
        )}
      </MarcoAF4>

      {puedeEscribir && <FormCargo datos={datos} hoy={hoy} />}

      <MarcoAF4 id="titulo-movs-tiendas" titulo="Movimientos" detalle={`${datos.movs.length} renglones`} sinRelleno>
        {datos.movs.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">
            Todavía no hay movimientos. Se anotan aquí o desde el libro, en «Quién lo pagó», eligiendo otra tienda de la misma empresa.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="px-4 py-2 font-medium">Fecha</th>
                  <th className="px-4 py-2 font-medium">Tipo</th>
                  <th className="px-4 py-2 font-medium">Debe</th>
                  <th className="px-4 py-2 font-medium">A</th>
                  <th className="px-4 py-2 font-medium">Concepto</th>
                  <th className="px-4 py-2 text-right font-medium">Monto</th>
                  <th className="px-4 py-2 font-medium">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {datos.movs.map((m) => (
                  <tr key={m.id} className="border-t border-border">
                    <td className="whitespace-nowrap px-4 py-2">{m.fecha}</td>
                    <td className="px-4 py-2">{ETIQUETA_TIPO_TIENDAS[m.tipo]}</td>
                    <td className="px-4 py-2">{n(m.deudor)}</td>
                    <td className="px-4 py-2">{n(m.acreedor)}</td>
                    <td className="px-4 py-2 text-muted-foreground">
                      {m.concepto ?? "—"}
                      {m.creadoPor && <span className="block text-xs">{m.creadoPor}</span>}
                    </td>
                    <td className={`px-4 py-2 text-right ${claseCifra}`}>{dinero2(m.monto)}</td>
                    <td className="px-4 py-2 text-right">{puedeEscribir && m.origen !== "libro" && <BotonQuitar id={m.id} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </MarcoAF4>
    </div>
  );
}

function BotonCompensar({ s, etiqueta }: { s: SaldoTiendas; etiqueta: string }) {
  const [pendiente, iniciar] = useTransition();
  const router = useRouter();
  const { mostrarToast } = useToast();
  return (
    <button
      type="button"
      className={BOTON}
      disabled={pendiente}
      onClick={() =>
        iniciar(async () => {
          const r = await compensarTiendas(s.a, s.b);
          if (r.error) mostrarToast(r.error, "destructive");
          else {
            mostrarToast(`Compensado ${dinero2(r.monto ?? 0)}.`);
            router.refresh();
          }
        })
      }
    >
      {pendiente ? "Compensando…" : etiqueta}
    </button>
  );
}

function FormSaldar({
  s,
  hoy,
  cuentas,
  n,
  alTerminar,
}: {
  s: SaldoTiendas;
  hoy: string;
  cuentas: DatosEntreTiendas["cuentas"];
  n: (id: string | null) => string;
  alTerminar: () => void;
}) {
  const [pendiente, iniciar] = useTransition();
  const router = useRouter();
  const { mostrarToast } = useToast();
  return (
    <form
      className="grid gap-3 rounded-md border border-border bg-muted/40 p-3 sm:grid-cols-2 lg:grid-cols-5"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        iniciar(async () => {
          const r = await saldarTiendas(s.a, s.b, String(f.get("fecha")), f.get("monto"), f.get("sale"), f.get("entra"));
          if (r.error) mostrarToast(r.error, "destructive");
          else {
            mostrarToast("Transferencia anotada: ya está en el libro para conciliarla con el banco.");
            alTerminar();
            router.refresh();
          }
        });
      }}
    >
      <label className="flex flex-col gap-1">
        <span className={labelClassSm}>Fecha</span>
        <input type="date" name="fecha" defaultValue={hoy} required className={fieldClassSm} />
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClassSm}>Monto (USD)</span>
        <input name="monto" inputMode="decimal" defaultValue={s.neto.toFixed(2)} required className={fieldClassSm} />
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClassSm}>Sale de (cuenta de {n(s.debe)})</span>
        <select name="sale" required defaultValue="" className={fieldClassSm}>
          <option value="" disabled>
            Elige la cuenta
          </option>
          {cuentas.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClassSm}>Entra en (cuenta de {n(s.aQuien)})</span>
        <select name="entra" required defaultValue="" className={fieldClassSm}>
          <option value="" disabled>
            Elige la cuenta
          </option>
          {cuentas.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
      </label>
      <div className="flex items-end">
        <button type="submit" className={PRIMARIO} disabled={pendiente}>
          {pendiente ? "Guardando…" : "Anotar transferencia"}
        </button>
      </div>
      {s.compensable > 0 && <p className="text-xs text-muted-foreground sm:col-span-full">Antes se compensan los {dinero2(s.compensable)} que se deben las dos.</p>}
    </form>
  );
}

function FormCargo({ datos, hoy }: { datos: DatosEntreTiendas; hoy: string }) {
  const [pendiente, iniciar] = useTransition();
  const [empresa, setEmpresa] = useState(datos.empresas[0]?.id ?? "");
  const router = useRouter();
  const { mostrarToast } = useToast();
  const tiendas = datos.tiendas.filter((t) => t.entidadId === empresa);
  return (
    <MarcoAF4 id="titulo-cargo-tiendas" titulo="Anotar lo que una tienda pagó por otra" detalle="Para lo que no está en el libro">
      <form
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const f = new FormData(form);
          iniciar(async () => {
            const r = await registrarCargoTiendas(f);
            if (r.error) mostrarToast(r.error, "destructive");
            else {
              mostrarToast("Anotado.");
              form.reset();
              router.refresh();
            }
          });
        }}
      >
        {datos.empresas.length > 1 && (
          <label className="flex flex-col gap-1">
            <span className={labelClassSm}>Empresa</span>
            <select value={empresa} onChange={(e) => setEmpresa(e.target.value)} className={fieldClassSm}>
              {datos.empresas.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.nombre}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1">
          <span className={labelClassSm}>Pagó</span>
          <select name="acreedor" required defaultValue="" className={fieldClassSm}>
            <option value="" disabled>
              Tienda que pagó
            </option>
            {tiendas.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className={labelClassSm}>Por cuenta de</span>
          <select name="deudor" required defaultValue="" className={fieldClassSm}>
            <option value="" disabled>
              Tienda que debe
            </option>
            {tiendas.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className={labelClassSm}>Fecha</span>
          <input type="date" name="fecha" defaultValue={hoy} required className={fieldClassSm} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={labelClassSm}>Monto (USD)</span>
          <input name="monto" inputMode="decimal" required placeholder="Ej: 120.50" className={fieldClassSm} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={labelClassSm}>Concepto</span>
          <input name="concepto" required placeholder="Ej: Pauta de Meta de noviembre" className={fieldClassSm} />
        </label>
        <div className="flex items-end">
          <button type="submit" className={PRIMARIO} disabled={pendiente}>
            {pendiente ? "Guardando…" : "Anotar"}
          </button>
        </div>
      </form>
    </MarcoAF4>
  );
}

function BotonQuitar({ id }: { id: string }) {
  const [pendiente, iniciar] = useTransition();
  const [seguro, setSeguro] = useState(false);
  const router = useRouter();
  const { mostrarToast } = useToast();
  if (!seguro)
    return (
      <button type="button" className={BOTON} onClick={() => setSeguro(true)}>
        Quitar
      </button>
    );
  return (
    <span className="inline-flex gap-1">
      <button
        type="button"
        className="rounded-md bg-destructive px-2.5 py-1 text-xs font-medium text-background disabled:opacity-50"
        disabled={pendiente}
        onClick={() =>
          iniciar(async () => {
            const r = await quitarRenglonTiendas(id);
            if (r.error) mostrarToast(r.error, "destructive");
            else router.refresh();
            setSeguro(false);
          })
        }
      >
        {pendiente ? "Quitando…" : "Sí, quitar"}
      </button>
      <button type="button" className={BOTON} onClick={() => setSeguro(false)}>
        No
      </button>
    </span>
  );
}
