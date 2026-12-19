"use client";

import { useMemo, useState, useTransition } from "react";
import { fieldClass, fieldClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { PAISES_FESTIVOS } from "@/lib/festivos/datos";
import { cambiarPaisFestivos, enviarAvisoFestivosAhora, enviarPruebaFestivos, pedirConfirmarPaisAhora, reenviarCorregidaAhora } from "./dias-festivos-actions";

export interface PersonaFestivos {
  id: string;
  nombre: string;
  rol: string | null;
  /** PA, VE, CL o vacío (no recibe el aviso). */
  pais: string;
  /** Ya se le mandó el aviso del año. */
  enviado: boolean;
}

/**
 * Configuración › «Días festivos» (17 dic 2026, pedido de Jhokser): a quién se le manda, por correo, el aviso de principio de año con los días festivos de su país
 * (Panamá, Venezuela o Chile) y el calendario para Google Calendar. Una lista con el país de cada persona (guarda al elegir); el cron manda el aviso solo en enero.
 */
export function DiasFestivosConfig({ personas, anio, puedeEscribir, miId }: { personas: PersonaFestivos[]; anio: number; puedeEscribir: boolean; /** Quien está en la pantalla: «Probar con» arranca en el país que tiene marcado. */ miId: string }) {
  const [paises, setPaises] = useState<Record<string, string>>(() => Object.fromEntries(personas.map((p) => [p.id, p.pais])));
  const [buscar, setBuscar] = useState("");
  const [paisPrueba, setPaisPrueba] = useState(() => personas.find((p) => p.id === miId)?.pais || "PA");
  const [confirmando, setConfirmando] = useState<"" | "aviso" | "pais" | "corregida">("");
  const [ocupado, startTransition] = useTransition();
  const { mostrarToast } = useToast();

  const visibles = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return q ? personas.filter((p) => p.nombre.toLowerCase().includes(q) || (p.rol ?? "").toLowerCase().includes(q)) : personas;
  }, [personas, buscar]);
  const marcadas = personas.filter((p) => paises[p.id]);
  const porEnviar = marcadas.filter((p) => !p.enviado);
  const delPais = marcadas.filter((p) => paises[p.id] === paisPrueba);
  const nombrePrueba = PAISES_FESTIVOS.find((c) => c.codigo === paisPrueba)?.nombre ?? paisPrueba;

  const cambiar = (p: PersonaFestivos, pais: string) => {
    const antes = paises[p.id] ?? "";
    setPaises((m) => ({ ...m, [p.id]: pais }));
    startTransition(async () => {
      const r = await cambiarPaisFestivos(p.id, pais || null);
      if (r.error) {
        setPaises((m) => ({ ...m, [p.id]: antes }));
        mostrarToast(r.error, "destructive");
      } else mostrarToast(pais ? `${p.nombre} recibirá los días festivos de ${PAISES_FESTIVOS.find((x) => x.codigo === pais)?.nombre}` : `${p.nombre} ya no recibe el aviso`);
    });
  };

  const prueba = () =>
    startTransition(async () => {
      const r = await enviarPruebaFestivos(paisPrueba);
      mostrarToast(r.error ?? r.ok ?? "Listo", r.error ? "destructive" : "success");
    });

  const enviarAhora = () =>
    startTransition(async () => {
      const cual = confirmando;
      setConfirmando("");
      const r = cual === "pais" ? await pedirConfirmarPaisAhora() : cual === "corregida" ? await reenviarCorregidaAhora(paisPrueba) : await enviarAvisoFestivosAhora();
      mostrarToast(r.error ?? r.ok ?? "Listo", r.error ? "destructive" : "success");
    });

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
      <p className="m-0 text-sm text-muted-foreground">
        Elige el país de cada persona: a quien lo tenga marcado le llegan por correo, a principios de {anio}, los días festivos de ese país con un calendario para importar en Google Calendar.{" "}
        {marcadas.length === 1 ? "1 persona marcada" : `${marcadas.length} personas marcadas`}.
      </p>
      <label className="flex flex-col gap-1">
        <span className="sr-only">Buscar persona</span>
        <input type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar por nombre o rol" className={fieldClass} />
      </label>
      <ul className="m-0 flex max-h-96 list-none flex-col divide-y divide-border overflow-y-auto p-0">
        {visibles.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 py-2">
            <span className="min-w-0 flex-1 basis-40 truncate text-sm font-medium">{p.nombre}</span>
            {p.rol && <span className="shrink-0 text-xs text-muted-foreground">{p.rol}</span>}
            {p.enviado && paises[p.id] && <span className="shrink-0 text-xs text-success">Enviado</span>}
            <label className="shrink-0">
              <span className="sr-only">País de {p.nombre}</span>
              <select value={paises[p.id] ?? ""} onChange={(e) => cambiar(p, e.target.value)} disabled={!puedeEscribir} className={`${fieldClassSm} min-h-9`}>
                <option value="">Sin aviso</option>
                {PAISES_FESTIVOS.map((c) => (
                  <option key={c.codigo} value={c.codigo}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </label>
          </li>
        ))}
        {visibles.length === 0 && <li className="px-1 py-2 text-sm text-muted-foreground">Nadie coincide con «{buscar}».</li>}
      </ul>
      {puedeEscribir && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Probar con</span>
            <select value={paisPrueba} onChange={(e) => setPaisPrueba(e.target.value)} className={`${fieldClassSm} min-h-9`}>
              {PAISES_FESTIVOS.map((c) => (
                <option key={c.codigo} value={c.codigo}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={prueba} disabled={ocupado} className="min-h-9 rounded-md border border-border-control bg-card px-3 text-sm font-medium hover:bg-accent disabled:opacity-60">
            Enviarme una prueba
          </button>
          <button type="button" onClick={() => setConfirmando("corregida")} disabled={ocupado || delPais.length === 0} title="Para cuando se corrige la lista de un país: la manda otra vez a quienes están marcados en él, avisando que reemplaza la anterior" className="min-h-9 rounded-md border border-border-control bg-card px-3 text-sm font-medium hover:bg-accent disabled:opacity-60">
            Reenviar corregida a {nombrePrueba} ({delPais.length})
          </button>
          <span className="flex-1" />
          {confirmando ? (
            <span className="flex flex-wrap items-center gap-2 text-sm">
              <span>
                {confirmando === "corregida" ? `¿Reenviar la lista corregida de ${nombrePrueba} a ${delPais.map((p) => p.nombre).join(", ")}?` : confirmando === "pais" ? `¿Pedirle a ${marcadas.length} ${marcadas.length === 1 ? "persona" : "personas"} que confirme su país?` : `¿Enviar ya a ${porEnviar.length} ${porEnviar.length === 1 ? "persona" : "personas"}?`}
              </span>
              <button type="button" onClick={enviarAhora} disabled={ocupado} className="min-h-9 rounded-md bg-foreground px-3 text-sm font-medium text-background disabled:opacity-60">
                Sí, enviar
              </button>
              <button type="button" onClick={() => setConfirmando("")} className="min-h-9 rounded-md border border-border-control bg-card px-3 text-sm font-medium hover:bg-accent">
                No
              </button>
            </span>
          ) : (
            <>
              <button type="button" onClick={() => setConfirmando("pais")} disabled={ocupado || marcadas.length === 0} className="min-h-9 rounded-md border border-border-control bg-card px-3 text-sm font-medium hover:bg-accent disabled:opacity-60">
                Pedir que confirmen su país
              </button>
              <button type="button" onClick={() => setConfirmando("aviso")} disabled={ocupado || porEnviar.length === 0} className="min-h-9 rounded-md border border-border-control bg-card px-3 text-sm font-medium hover:bg-accent disabled:opacity-60">
                Enviar ya el aviso de {anio}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
