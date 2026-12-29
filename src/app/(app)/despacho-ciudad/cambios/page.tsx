import Link from "next/link";
import { TableroCambios } from "@/components/despacho/tablero-cambios";
import { CambiosProductoDespacho } from "@/components/despacho/cambios-producto-despacho";
import { LeerMonday } from "@/components/despacho/leer-monday";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { cambiosPendientes } from "@/lib/tienda/cambios-producto-datos";
import { anilloFoco } from "@/components/ui/field";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { cargarCasos } from "@/lib/postventa/datos";
import { createServiceClient } from "@/lib/supabase/server";

export const metadata = { title: "Cambios y reembolsos" };

export const dynamic = "force-dynamic";

const VISTAS = [
  { id: "60", etiqueta: "Realizados: últimos 60 días", dias: 60 as number | null },
  { id: "todos", etiqueta: "Todos los realizados", dias: null },
];

/**
 * Gestión de tienda › Cambios y reembolsos (16 nov 2026): el tablero «CAMBIOS Y REEMBOLSOS PANAMA» de Monday en el sistema, para todas las tiendas.
 * Se lee y se escribe en `mon_postventa` (migración 0972), la misma tabla que leen la ficha del pedido, Pedidos y Logística.
 */
export default async function CambiosPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const usuario = await requireModulo("despacho-cambios");
  const sp = await searchParams;
  const archivados = sp.archivados === "1";
  // Los cambios de producto de la ficha del pedido (2 dic 2026, migración 0384): imprimir el ticket, marcar la salida y recibir el retiro.
  const deProducto = sp.vista === "producto";
  const vista = VISTAS.find((v) => v.id === sp.realizados) ?? VISTAS[0];
  const caso = typeof sp.caso === "string" ? sp.caso : null;
  const supabase = createServiceClient();
  const [{ filas, personas, faltaMigracion, falta0365 }, producto] = await Promise.all([
    cargarCasos(supabase, { diasRealizados: vista.dias, archivados }),
    cargarTiendasPermitidas().then((p) => cambiosPendientes(supabase, p)),
  ]);
  const puedeEscribir = !usuario.modulosSoloLectura.includes("despacho-cambios");
  // Marcar la salida o el retiro de un cambio de producto mueve inventario: es de despacho, no de quien solo pide cambios (10 dic 2026).
  const puedeDespachar = ["despacho-ciudad", "tienda-logistica"].some((m) => usuario.modulos.includes(m) && !usuario.modulosSoloLectura.includes(m));
  // Flujo nuevo (28 dic 2026): quién hace cada paso. Atención al cliente crea y completa, Despacho valida y Finanzas paga.
  const permisos = { atencion: puedeEscribir, despacho: puedeDespachar, finanzas: puedeEscribir && usuario.modulos.includes("despacho-cambios-cuentas") };
  const chip = (activo: boolean) =>
    `inline-flex min-h-9 items-center rounded-full border px-3.5 text-[13px] font-medium ${anilloFoco} ${activo ? "border-primario bg-primario-suave text-primario" : "border-border bg-card text-foreground-soft hover:bg-muted"}`;
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-4">
      <EncabezadoPagina titulo="Cambios y reembolsos" oculto>
        Las solicitudes de reembolso, cambio, retiro y complemento de todas las tiendas: atención al cliente las crea con la plantilla, Despacho las valida y Finanzas paga los reembolsos.
      </EncabezadoPagina>
      {faltaMigracion ? (
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          Falta correr en Supabase la migración 0972 (Cambios y reembolsos).
        </p>
      ) : (
        <>
          {falta0365 && (
            <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
              Falta correr en Supabase la migración 0365: hasta entonces no se guardan el Responsable (Cliente o Tienda) ni el comprobante.
            </p>
          )}
          <nav aria-label="Ver" className="flex flex-wrap gap-1.5">
            {VISTAS.map((v) => (
              <Link key={v.id} href={`/despacho-ciudad/cambios?realizados=${v.id}`} aria-current={!archivados && !deProducto && v.id === vista.id ? "page" : undefined} className={chip(!archivados && !deProducto && v.id === vista.id)}>
                {v.etiqueta}
              </Link>
            ))}
            {/* «Generar cambio» de la ficha pasó a la plantilla única (28 dic 2026): la pestaña queda solo mientras haya alguno pendiente. */}
            {(producto.cambios.length > 0 || deProducto) && (
              <Link href="/despacho-ciudad/cambios?vista=producto" aria-current={deProducto ? "page" : undefined} className={chip(deProducto)}>
                Cambios de producto{producto.cambios.length ? ` (${producto.cambios.length})` : ""}
              </Link>
            )}
            <Link href="/despacho-ciudad/cambios?archivados=1" aria-current={archivados ? "page" : undefined} className={`${chip(archivados)} ml-auto`}>
              Archivados
            </Link>
            <LeerMonday />
          </nav>
          {deProducto ? (
            producto.faltaMigracion ? (
              <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
                Falta correr en Supabase la migración 0384 (cambios de producto).
              </p>
            ) : (
              <CambiosProductoDespacho cambios={producto.cambios} puedeEscribir={puedeDespachar} />
            )
          ) : (
            <TableroCambios filas={filas} personas={personas} archivados={archivados && !deProducto} casoInicial={caso} puedeEscribir={puedeEscribir} permisos={permisos} />
          )}
        </>
      )}
    </Pagina>
  );
}
