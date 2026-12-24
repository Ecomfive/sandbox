import Link from "next/link";
import { ActualizarMonday } from "@/components/despacho/actualizar-monday";
import { TableroDespacho } from "@/components/despacho/tablero-despacho";
import { ultimaLecturaMonday } from "@/lib/monday/actualizar-ahora";
import { actualizarMondayDespacho } from "../actions";
import { anilloFoco } from "@/components/ui/field";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { cargarDevoluciones, rangoDespacho } from "@/lib/despacho/datos";
import { createServiceClient } from "@/lib/supabase/server";
import { getPaisActual } from "@/lib/pais";
import { tiendasDeLaPersona } from "@/lib/tienda/acceso";

export const metadata = { title: "Devoluciones" };

export const dynamic = "force-dynamic";
// Los cambios en lote (varios pedidos a la vez, cada uno también en Monday) corren aquí: con el límite por defecto se cortaban a medias.
export const maxDuration = 300;

/**
 * Gestión de tienda › Devoluciones (15 nov 2026): los pedidos de ciudad que volvieron, por tienda, como los tableros «GESTION DEVOLUCION» de Monday: sus
 * tres grupos, el estado y las observaciones de los asesores, y la regla de Monday (DESINTEGRADO pasa la fila a Rechazados / cancelados). Se lee y se
 * escribe en `mon_despachos` (migración 0970). Las filas archivadas (0971) se ven aparte, en «Archivados».
 */
export default async function DevolucionesPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const usuario = await requireModulo("despacho-devoluciones");
  const archivados = (await searchParams).archivados === "1";
  const supabase = createServiceClient();
  // Para decir en el tablero quién respondió por WhatsApp: las tiendas de la persona en el país elegido (solo a quien puede ver el chat). Va a la vez que lo demás (21 dic 2026).
  const leerTiendasChat = async () =>
    usuario.modulos.includes("tienda-pedidos")
      ? (await tiendasDeLaPersona(supabase, (await getPaisActual(supabase)).id, undefined, true)).tiendas.map((t) => ({ id: t.id, nombre: t.nombre }))
      : [];
  const [{ filas, faltaMigracion }, ultimaMonday, tiendasChat] = await Promise.all([cargarDevoluciones(supabase, archivados), ultimaLecturaMonday(supabase).catch(() => null), leerTiendasChat()]);
  const { hoy } = rangoDespacho(1);
  const chip = (activo: boolean) =>
    `inline-flex min-h-9 items-center rounded-full border px-3.5 text-[13px] font-medium ${anilloFoco} ${activo ? "border-primario bg-primario-suave text-primario" : "border-border bg-card text-foreground-soft hover:bg-muted"}`;
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-4">
      <EncabezadoPagina titulo="Devoluciones" oculto>
        Los pedidos de ciudad que volvieron, por tienda. Cambia el estado de los asesores, escribe sus observaciones o arrastra la fila a otro grupo.
      </EncabezadoPagina>
      {faltaMigracion ? (
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          Falta correr en Supabase las migraciones 0970 y 0971 (Envíos Delivery).
        </p>
      ) : (
        <>
          <nav aria-label="Ver" className="flex flex-wrap gap-1.5">
            <Link href="/despacho-ciudad/devoluciones" aria-current={!archivados ? "page" : undefined} className={chip(!archivados)}>
              Devoluciones
            </Link>
            <Link href="/despacho-ciudad/devoluciones?archivados=1" aria-current={archivados ? "page" : undefined} className={chip(archivados)}>
              Archivados
            </Link>
          </nav>
          <ActualizarMonday ultima={ultimaMonday} actualizar={actualizarMondayDespacho} />
          <TableroDespacho
            clase="devolucion"
            filas={filas}
            hoy={hoy}
            archivados={archivados}
            puedeEscribir={!usuario.modulosSoloLectura.includes("despacho-devoluciones")}
            puedeEstadoAsesores={usuario.modulos.includes("despacho-devoluciones-asesores") && !usuario.modulosSoloLectura.includes("despacho-devoluciones-asesores")}
            veChat={usuario.modulos.includes("tienda-pedidos")}
            todasLasTiendas={!(await cargarTiendasPermitidas())}
            tiendasChat={tiendasChat}
          />
        </>
      )}
    </Pagina>
  );
}
