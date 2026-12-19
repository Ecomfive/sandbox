"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CampoSkuMaestro, type OpcionSkuMaestro } from "@/components/ui/selector-sku-maestro";
import { useToast } from "@/components/ui/toast";
import { claseTdLista, claseThLista } from "@/components/panel/piezas-panel";
import { formatearMoneda } from "@/lib/formato";
import type { EstadoCosto } from "@/lib/dropi/costos-pedidos";
import { vincularSkuPublicacion } from "../../publicaciones-dropi/actions";

/** Un producto de Dropi del mes, ya resuelto en el servidor. */
export interface FilaCostoMes {
  dropiId: number;
  nombre: string;
  estado: EstadoCosto;
  motivo: string | null;
  esEnvio: boolean;
  publicacionId: string | null;
  publicacionNumero: number | null;
  publicacionNombre: string | null;
  sku: { id: string; numero: number | null; codigo: string; nombre: string } | null;
  compra: string;
  costoUnitario: number | null;
  unidades: number;
  ordenes: number;
  coste: number;
}

const TONO: Record<EstadoCosto, "success" | "warning" | "destructive"> = { relacionado: "success", por_revisar: "warning", sin_costo: "destructive" };
const TEXTO: Record<EstadoCosto, string> = { relacionado: "Relacionado", por_revisar: "Por revisar", sin_costo: "Sin costo" };

/** «Corregir»: elige otro producto de Producto para la publicación de este ID de Dropi (se guarda en Gestión de IDs). */
function Corregir({ fila, alTerminar }: { fila: FilaCostoMes; alTerminar: () => void }) {
  const { mostrarToast } = useToast();
  const router = useRouter();
  const [elegido, setElegido] = useState<OpcionSkuMaestro | null>(null);
  const [pendiente, empezar] = useTransition();
  if (!fila.publicacionId)
    return (
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span className="text-muted-foreground">Este ID de Dropi no tiene publicación en Gestión de IDs: hay que crearla o vincularla allá (ID {fila.dropiId}).</span>
        <Link href="/publicaciones-dropi" className="font-medium underline underline-offset-2">
          Abrir Gestión de IDs
        </Link>
      </div>
    );
  const guardar = () =>
    empezar(async () => {
      if (!elegido) return;
      const r = await vincularSkuPublicacion(fila.publicacionId!, elegido.id).catch(() => ({ error: "No se pudo guardar el vínculo." }));
      if (r.error) return mostrarToast(r.error, "destructive");
      mostrarToast("Publicación vinculada: el costo se recalcula");
      alTerminar();
      router.refresh();
    });
  return (
    <div className="flex flex-col gap-2">
      <p className="m-0 text-xs text-muted-foreground">
        Publicación #{fila.publicacionNumero ?? "—"} · {fila.publicacionNombre}. {fila.motivo ? `${fila.motivo}. ` : ""}Elige el producto correcto: se guarda en esa publicación de Gestión de IDs.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <CampoSkuMaestro valor={elegido?.id ?? fila.sku?.id ?? null} alCambiar={setElegido} etiquetaAria="Buscar el producto de Producto" placeholder="Buscar por SKU, nombre o N.º" claseContenedor="min-w-[18rem] flex-1" />
        <Button type="button" className="!px-3 !py-1.5 text-xs" disabled={!elegido || pendiente} onClick={guardar}>
          Guardar
        </Button>
        <Button type="button" variant="ghost" className="text-xs" disabled={pendiente} onClick={alTerminar}>
          Cancelar
        </Button>
        {fila.estado === "sin_costo" && (
          <Link href="/costos-mercancia" className="text-xs font-medium underline underline-offset-2">
            Ver Costos de producto
          </Link>
        )}
      </div>
    </div>
  );
}

/** La tabla de Costos del mes: un renglón por producto de Dropi. */
export function TablaCostosMes({ filas, codigoPais, puedeCorregir }: { filas: FilaCostoMes[]; codigoPais: string; puedeCorregir: boolean }) {
  const [abierta, setAbierta] = useState<number | null>(null);
  const total = filas.reduce((suma, f) => suma + (f.estado === "relacionado" ? f.coste : 0), 0);
  const dinero = (v: number | null) => (v === null ? "—" : formatearMoneda(v, codigoPais));
  return (
    <div role="region" aria-label="Costos del mes por producto de Dropi" tabIndex={0} className="overflow-x-auto rounded-[10px] border border-border bg-card">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr>
            <th scope="col" className={claseThLista}>Producto de Dropi</th>
            <th scope="col" className={claseThLista}>Producto de Producto</th>
            <th scope="col" className={claseThLista}>Compra usada</th>
            <th scope="col" className={`${claseThLista} text-right`}>Costo unitario</th>
            <th scope="col" className={`${claseThLista} text-right`}>Unidades entregadas</th>
            <th scope="col" className={`${claseThLista} text-right`}>Coste</th>
            <th scope="col" className={claseThLista}>Estado</th>
            <th scope="col" className={claseThLista}>
              <span className="sr-only">Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <FilaTabla key={f.dropiId} f={f} dinero={dinero} puedeCorregir={puedeCorregir} abierta={abierta === f.dropiId} alAbrir={() => setAbierta(abierta === f.dropiId ? null : f.dropiId)} />
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold">
            <td className={claseTdLista} colSpan={4}>
              Total de lo relacionado{filas.some((f) => f.estado !== "relacionado") ? " (sin los que faltan por arreglar)" : ""}
            </td>
            <td className={`${claseTdLista} text-right tabular-nums`}>{filas.filter((f) => f.estado === "relacionado").reduce((s, f) => s + f.unidades, 0).toLocaleString("es")}</td>
            <td className={`${claseTdLista} text-right tabular-nums`}>{dinero(Math.round(total * 100) / 100)}</td>
            <td className={claseTdLista} colSpan={2} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function FilaTabla({ f, dinero, puedeCorregir, abierta, alAbrir }: { f: FilaCostoMes; dinero: (v: number | null) => string; puedeCorregir: boolean; abierta: boolean; alAbrir: () => void }) {
  return (
    <>
      <tr>
        <td className={`${claseTdLista} max-w-[22rem] !whitespace-normal`}>
          <span className="block font-medium">{f.nombre || "Sin nombre"}</span>
          <span className="text-xs text-muted-foreground">
            ID {f.dropiId || "—"} · {f.ordenes.toLocaleString("es")} {f.ordenes === 1 ? "orden" : "órdenes"}
          </span>
        </td>
        <td className={`${claseTdLista} max-w-[20rem] !whitespace-normal`}>
          {f.sku ? (
            <>
              <span className="block font-medium">{f.sku.nombre}</span>
              <span className="text-xs text-muted-foreground">
                {f.sku.numero !== null ? `#${f.sku.numero} · ` : ""}
                {f.sku.codigo}
              </span>
            </>
          ) : f.esEnvio ? (
            <span className="text-muted-foreground">No es un producto: cuesta el valor de su línea</span>
          ) : (
            <span className="text-xs text-warning">{f.motivo ?? "Sin producto"}</span>
          )}
        </td>
        <td className={`${claseTdLista} max-w-[16rem] !whitespace-normal text-xs text-muted-foreground`}>{f.compra}</td>
        <td className={`${claseTdLista} text-right tabular-nums`}>{dinero(f.costoUnitario)}</td>
        <td className={`${claseTdLista} text-right tabular-nums`}>{f.unidades.toLocaleString("es")}</td>
        <td className={`${claseTdLista} text-right tabular-nums`}>{f.estado === "relacionado" ? dinero(f.coste) : "—"}</td>
        <td className={claseTdLista}>
          <Badge tone={TONO[f.estado]}>{TEXTO[f.estado]}</Badge>
        </td>
        <td className={`${claseTdLista} text-right`}>
          {!f.esEnvio && (f.estado !== "relacionado" || puedeCorregir) && (
            <Button type="button" variant="secondary" className="!px-3 !py-1 text-xs" onClick={alAbrir} aria-expanded={abierta}>
              {abierta ? "Cerrar" : "Corregir"}
            </Button>
          )}
        </td>
      </tr>
      {abierta && (
        <tr>
          <td colSpan={8} className="border-b border-border bg-primario-suave/40 px-3 py-3">
            {puedeCorregir ? <Corregir fila={f} alTerminar={alAbrir} /> : <p className="m-0 text-xs text-muted-foreground">Cambiar el producto de una publicación lo hace quien edita Gestión de IDs Dropi. {f.motivo ?? ""}</p>}
          </td>
        </tr>
      )}
    </>
  );
}
