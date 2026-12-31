import Link from "next/link";
import { ActualizarMonday } from "@/components/despacho/actualizar-monday";
import { TableroDespacho } from "@/components/despacho/tablero-despacho";
import { ultimaLecturaMonday } from "@/lib/monday/actualizar-ahora";
import { actualizarMondayDespacho } from "./actions";
import { BarraPeriodo } from "@/components/despacho/barra-periodo";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requirePanel } from "@/lib/auth";
import { cargarCiudad, rangoDespacho } from "@/lib/despacho/datos";
import { diaTexto, rangoElegido } from "@/lib/despacho/etiquetas";
import { cargarCierres } from "@/lib/despacho/cierres";
import { esAdministrador } from "@/lib/permisos/acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { getPaisActual } from "@/lib/pais";
import { tiendasDeLaPersona } from "@/lib/tienda/acceso";
import { gestionaCuentasRepartidor } from "@/lib/despacho/permiso-cuentas";

export const metadata = { title: "Envíos Delivery" };

export const dynamic = "force-dynamic";
// Los cambios en lote (varios pedidos a la vez, cada uno también en Monday) corren aquí: con el límite por defecto se cortaban a medias.
export const maxDuration = 300;

const RANGOS = [
  { id: "3", etiqueta: "Últimos 3 días", dias: 3 },
  { id: "7", etiqueta: "Últimos 7 días", dias: 7 },
  { id: "30", etiqueta: "Últimos 30 días", dias: 30 },
] as const;

/**
 * Gestión de tienda › Envíos Delivery (15 nov 2026): los repartos de ciudad de todas las tiendas, como el tablero de Monday «DELIVERY REPORTES DIARIOS» y
 * los de cada repartidor, pero en el sistema. Se lee y se escribe en `mon_despachos` (migración 0970): lo que se anota aquí actualiza los pedidos igual
 * que antes lo hacía Monday. Muestra los días elegidos (y los dos siguientes, para lo programado).
 */
export default async function DespachoCiudadPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const usuario = await requirePanel("/despacho-ciudad", "despacho-ciudad");
  const sp = await searchParams;
  const rango = RANGOS.find((r) => r.id === sp.dias) ?? RANGOS[1];
  // Un día o un rango elegido («Del … al …», 24 nov 2026, para los cierres de pago a los mensajeros): manda sobre los últimos N días.
  const { hoy, desde: ayer } = rangoDespacho(2);
  const archivados = sp.archivados === "1";
  // Se entra en el día de hoy, viendo un repartidor a la vez (28 dic 2026, pedido de María José: 392 pedidos juntos no se entendían). Los rangos siguen en el período.
  const elegido = rangoElegido(sp.desde, sp.hasta) ?? (!sp.dias && !archivados ? { desde: hoy, hasta: hoy } : null);
  const { desde, hasta } = elegido ?? rangoDespacho(rango.dias);
  const unDia = !archivados && !!elegido && elegido.desde === elegido.hasta;
  const supabase = createServiceClient();
  // Para decir en el tablero quién respondió por WhatsApp: las tiendas de la persona en el país elegido (solo a quien puede ver el chat). Va a la vez que lo demás (21 dic 2026).
  const leerTiendasChat = async () =>
    usuario.modulos.includes("tienda-pedidos")
      ? (await tiendasDeLaPersona(supabase, (await getPaisActual(supabase)).id, undefined, true)).tiendas.map((t) => ({ id: t.id, nombre: t.nombre }))
      : [];
  const [{ filas, faltaMigracion }, cierres, ultimaMonday, tiendasChat] = await Promise.all([
    cargarCiudad(supabase, desde, hasta, archivados),
    archivados ? Promise.resolve([]) : cargarCierres(supabase, desde, hasta),
    ultimaLecturaMonday(supabase).catch(() => null),
    leerTiendasChat(),
  ]);
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-4">
      <EncabezadoPagina titulo="Envíos Delivery" oculto>
        Los repartos de ciudad de todas las tiendas, como en Monday: toca un color para cambiarlo, escribe en las celdas, arrastra una fila a otro día y ábrela para
        comentar o subir el comprobante.
      </EncabezadoPagina>
      {faltaMigracion ? (
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          Falta correr en Supabase las migraciones 0970 y 0971 (Envíos Delivery).
        </p>
      ) : (
        <>
          {/* Menos botones sueltos (24 nov 2026, pedido de despacho): el período en un botón y lo demás en «Más», como Monday. */}
          <BarraPeriodo
            actual={archivados ? "Archivados" : elegido ? (elegido.desde === elegido.hasta ? (elegido.desde === hoy ? "Hoy" : elegido.desde === ayer ? "Ayer" : diaTexto(elegido.desde)) : `Del ${diaTexto(elegido.desde)} al ${diaTexto(elegido.hasta)}`) : rango.etiqueta}
            opciones={[
              { etiqueta: "Hoy", href: `/despacho-ciudad?desde=${hoy}&hasta=${hoy}`, activa: !archivados && elegido?.desde === hoy && elegido.hasta === hoy },
              { etiqueta: "Ayer", href: `/despacho-ciudad?desde=${ayer}&hasta=${ayer}`, activa: !archivados && elegido?.desde === ayer && elegido.hasta === ayer },
              ...RANGOS.map((r) => ({ etiqueta: r.etiqueta, href: `/despacho-ciudad?dias=${r.id}`, activa: !archivados && !elegido && r.id === rango.id })),
            ]}
            desde={elegido?.desde ?? ""}
            hasta={elegido?.hasta ?? ""}
            mas={[
              { etiqueta: "Hoja del día", href: "/despacho-ciudad/hoja", activa: false },
              ...(gestionaCuentasRepartidor(usuario, esAdministrador(usuario)) ? [{ etiqueta: "Cuentas de repartidores", href: "/despacho-ciudad/repartidores", activa: false }] : []),
              archivados ? { etiqueta: "Volver al tablero", href: "/despacho-ciudad", activa: false } : { etiqueta: "Archivados", href: "/despacho-ciudad?archivados=1", activa: false },
            ]}
          />
          {elegido && !archivados && (
            <p className="m-0 text-[13px] text-muted-foreground">
              Mostrando {elegido.desde === elegido.hasta ? `el ${diaTexto(elegido.desde)}` : `del ${diaTexto(elegido.desde)} al ${diaTexto(elegido.hasta)}`}. Combínalo con el repartidor y los
              filtros de abajo.
            </p>
          )}
          {/* Los cierres que mandan los repartidores desde su panel se validan en la pestaña Cierres (25 nov 2026); aquí solo el aviso. */}
          {usuario.modulos.includes("despacho-ciudad-control") && cierres.some((c) => c.estado === "enviado") && (
            <p className="m-0 rounded-lg border border-border bg-card px-4 py-2.5 text-[13px]">
              <b>{cierres.filter((c) => c.estado === "enviado").length} cierres por validar.</b>{" "}
              <Link href="/despacho-ciudad/cierres" className="font-medium text-primario">
                Ir a Cierres
              </Link>
            </p>
          )}
          <ActualizarMonday ultima={ultimaMonday} actualizar={actualizarMondayDespacho} />
          <TableroDespacho
            clase="ciudad"
            filas={filas}
            hoy={hoy}
            archivados={archivados}
            mostrarHoy={!elegido || (elegido.desde <= hoy && hoy <= elegido.hasta)}
            puedeEscribir={!usuario.modulosSoloLectura.includes("despacho-ciudad")}
            veChat={usuario.modulos.includes("tienda-pedidos")}
            tiendasChat={tiendasChat}
            porRepartidor={unDia}
            dia={unDia ? elegido!.desde : null}
          />
        </>
      )}
    </Pagina>
  );
}
