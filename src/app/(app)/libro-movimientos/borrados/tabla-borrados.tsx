"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { IconoComp } from "@/components/tabla/botones-vista";
import { TablaDatos, type ColumnaTabla } from "@/components/tabla/tabla-datos";
import { claseCifra } from "@/components/af4/estilos-af4";
import { Badge } from "@/components/ui/badge";
import { FechaHora } from "@/components/ui/fecha-hora";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { dinero2 } from "@/lib/af4/formato";
import { mesCorto } from "@/lib/af4/fecha";
import { CalendarioIcon, GastoIcon, PedidoIcon, TiendaIcon } from "@/lib/nav-icons";
import type { DefTabla } from "@/lib/tabla/motor";
import type { NombreFilas } from "@/lib/tabla/pie";
import { restaurarBorrado } from "./actions";

export interface FilaBorrado {
  id: number;
  borradoEn: string;
  /** «2026-12». */
  mes: string;
  tienda: string;
  tipo: string;
  descripcion: string;
  monto: number;
  origen: string;
  quien: string;
  estado: "Borrado" | "En el libro";
  /** Por qué no se puede devolver (null = sí se puede). */
  motivo: string | null;
}

const DEF: DefTabla<FilaBorrado> = {
  clave: "libro-borrados",
  campos: [
    { id: "descripcion", etiqueta: "Descripción", tipo: "texto", valor: (r) => r.descripcion },
    { id: "mes", etiqueta: "Mes del movimiento", tipo: "seleccion", valores: (r) => [r.mes || "Sin mes"], agrupable: true },
    { id: "tienda", etiqueta: "Tienda", tipo: "seleccion", valores: (r) => [r.tienda], agrupable: true },
    { id: "tipo", etiqueta: "Tipo", tipo: "seleccion", valores: (r) => [r.tipo], agrupable: true },
    { id: "origen", etiqueta: "Origen", tipo: "seleccion", valores: (r) => [r.origen || "Sin origen"], agrupable: true },
    { id: "quien", etiqueta: "Quién lo borró", tipo: "seleccion", valores: (r) => [r.quien], agrupable: true },
    { id: "estado", etiqueta: "Estado", tipo: "seleccion", valores: (r) => [r.estado], agrupable: true },
    { id: "dia", etiqueta: "Día en que se borró", tipo: "seleccion", valores: (r) => [r.borradoEn.slice(0, 10)], agrupable: true },
  ],
  cerrados: { etiqueta: "Ya en el libro", esCerrado: (r) => r.estado === "En el libro", campoEstado: "estado", valoresCerrados: ["En el libro"], ocultosPorDefecto: true, exclusivo: true },
};
const NOMBRE: NombreFilas = { singular: "movimiento borrado", plural: "movimientos borrados" };
const ICONOS: Record<string, IconoComp> = { descripcion: GastoIcon, tienda: TiendaIcon, tipo: PedidoIcon, mes: CalendarioIcon, dia: CalendarioIcon };

function Restaurar({ fila }: { fila: FilaBorrado }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, iniciar] = useTransition();
  const [confirmando, setConfirmando] = useState(false);
  if (fila.estado === "En el libro") return <span className="text-xs text-muted-foreground">Ya está en el libro</span>;
  if (fila.motivo) return <span className="text-xs text-muted-foreground">{fila.motivo}</span>;
  if (!confirmando) {
    return (
      <button
        type="button"
        aria-label={`Devolver al libro «${fila.descripcion}»`}
        onClick={() => setConfirmando(true)}
        className={`rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium hover:bg-muted ${anilloFoco}`}
      >
        Devolver al libro
      </button>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        disabled={pendiente}
        onClick={() =>
          iniciar(async () => {
            const r = await restaurarBorrado(fila.id);
            if (r.error) mostrarToast(r.error, "destructive");
            else mostrarToast("Movimiento devuelto al libro");
            setConfirmando(false);
            router.refresh();
          })
        }
        className={`rounded-md bg-foreground px-2.5 py-1 text-xs font-medium text-background disabled:opacity-50 ${anilloFoco}`}
      >
        {pendiente ? "Devolviendo…" : "Sí, devolver"}
      </button>
      <button type="button" disabled={pendiente} onClick={() => setConfirmando(false)} className={`rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium hover:bg-muted ${anilloFoco}`}>
        Cancelar
      </button>
    </span>
  );
}

const COLUMNAS: ColumnaTabla<FilaBorrado, null>[] = [
  { id: "borrado", label: "Se borró", ocultable: false, render: (r) => <FechaHora iso={r.borradoEn} /> },
  { id: "mes", label: "Mes", ocultable: true, render: (r) => (r.mes ? mesCorto(`${r.mes}-01`) : "—") },
  { id: "tienda", label: "Tienda", ocultable: true, render: (r) => r.tienda },
  { id: "tipo", label: "Tipo", ocultable: true, render: (r) => r.tipo },
  { id: "descripcion", label: "Descripción", ocultable: false, render: (r) => r.descripcion || "—" },
  { id: "monto", label: "Monto", ocultable: false, clase: `text-right ${claseCifra}`, render: (r) => dinero2(r.monto), total: (filas) => dinero2(filas.reduce((a, f) => a + f.monto, 0)) },
  { id: "origen", label: "Origen", ocultable: true, render: (r) => r.origen || "—" },
  { id: "quien", label: "Quién lo borró", ocultable: true, render: (r) => r.quien },
  { id: "estado", label: "Estado", ocultable: true, render: (r) => <Badge tone={r.estado === "En el libro" ? "success" : "neutral"}>{r.estado}</Badge> },
];

export function TablaBorrados({ filas, puedeEscribir, tope }: { filas: FilaBorrado[]; puedeEscribir: boolean; tope: number | null }) {
  return (
    <div className="flex flex-col gap-3">
      {tope && (
        <div className="flex items-center gap-3 rounded-md border border-border bg-card px-3 py-2 text-sm">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-warning" />
          <span>Se muestran los {tope.toLocaleString("es")} borrados más recientes.</span>
        </div>
      )}
      <TablaDatos
        def={DEF}
        filas={filas}
        columnas={COLUMNAS}
        contexto={null}
        iconos={ICONOS}
        nombre={NOMBRE}
        claveFila={(r) => String(r.id)}
        accion={puedeEscribir ? { etiqueta: "Devolver", render: (r) => <Restaurar fila={r} /> } : undefined}
        ariaLabel="Movimientos borrados del libro"
        vacio="No hay movimientos borrados."
      />
    </div>
  );
}
