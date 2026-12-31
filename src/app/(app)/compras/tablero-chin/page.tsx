import { headers } from "next/headers";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requirePestana } from "@/lib/auth";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { esAdministrador } from "@/lib/permisos/acceso";
import { cargarEspejo } from "@/lib/proveedor/datos";
import { cargarDesempeno } from "@/lib/proveedor/desempeno-datos";
import { hoyPanama } from "@/lib/proveedor/fechas";
import { conFotosDeCompras } from "@/lib/proveedor/fotos-pedidos";
import { estadoPagos } from "@/lib/proveedor/pagos-servidor";
import { BUCKET_PROVEEDOR } from "@/lib/proveedor/rutas";
import { traducirTextos } from "@/lib/proveedor/traducir";
import { cargarTareasChin } from "@/lib/proveedor/tareas-datos";
import { cargarCambiosRegistro, cargarRegistro } from "@/lib/proveedor/registro-datos";
import { createServiceClient } from "@/lib/supabase/server";
import { sinAccesoAlTablero } from "../acceso-compras";
import { pedidoSinOcultos, restriccionesDe, vePagosProveedor } from "../permisos-compras";
import type { CuentaPortal } from "./cuenta-proveedor";
import { etiquetasDePedidos } from "@/lib/proveedor/etiquetas-datos";
import { QueHacerChin } from "./que-hacer-chin";
import { TableroChin } from "./tablero-chin";

export const metadata = { title: "Tablero de Shen Zhen · Compras" };

export const dynamic = "force-dynamic";

/**
 * Compras › Tablero de Shen Zhen (22 oct 2026; reemplaza a la página «Portal del proveedor»): el portal de Shen Zhen tal como lo ve él, en español
 * y solo para ver; «Pagos a Shen Zhen» (avisar un pago y lo que falta pagar) y, para un administrador, las cuentas con las que Shen Zhen entra (verlas y crear una).
 * Decidir una cotización o marcar una llegada se hace en la compra, cambiando su etapa. Lee el espejo (`proveedor_pedidos`).
 */
export default async function TableroChinPage({ searchParams }: { searchParams: Promise<{ ver?: string | string[] }> }) {
  const usuario = await requirePestana("compras", "tablero-chin");
  const { ver } = await searchParams;
  const supabase = createServiceClient();
  // Es el espejo del portal: todos los pedidos de Shen Zhen. Quien solo ve sus compras no lo abre (auditoría del 27 oct 2026).
  const sinTablero = sinAccesoAlTablero(usuario);
  if (sinTablero) {
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoPagina titulo="Tablero de Shen Zhen" oculto />
        <p role="alert" className="rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
          {sinTablero}
        </p>
      </Pagina>
    );
  }

  const { data: proveedor, error: errorProveedor } = await supabase.from("proveedores").select("id").eq("activo", true).order("creado_en").limit(1).maybeSingle();
  const espejo = proveedor ? await cargarEspejo(supabase, proveedor.id as string) : null;
  if (errorProveedor || !espejo || "error" in espejo) {
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoPagina titulo="Tablero de Shen Zhen" oculto />
        <p role="alert" className="rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          {espejo && "error" in espejo ? espejo.error : "No se pudo cargar el tablero de Shen Zhen."}
        </p>
      </Pagina>
    );
  }

  // Las fotos como las ve Shen Zhen: la comercial de referencia y, como real, la que subió él (enlaces de una hora) o la de la compra.
  const { pedidos, realDeCompra } = await conFotosDeCompras(
    supabase,
    espejo.pedidos.filter((p) => puedeVerPais(usuario.paisesPermitidos, p.paisCodigo)),
  );
  const activos = pedidos.filter((p) => p.etapa === "por_cotizar" || p.etapa === "cotizado" || p.etapa === "produccion" || p.etapa === "enviado");
  const fotosReales: Record<string, string> = {};
  for (const p of activos) if (realDeCompra[p.id]) fotosReales[p.id] = realDeCompra[p.id];
  const rutas = activos.map((p) => p.fotoRealRuta).filter((r): r is string => !!r);

  // Pagos: quien no ve los montos o algún pago de Compras tampoco ve los pagos a Shen Zhen (auditoría de seguridad, 18 nov 2026).
  const restricciones = restriccionesDe(usuario.afinado.compras);
  const veMontos = vePagosProveedor(restricciones);
  const admin = esAdministrador(usuario);
  const [firmadas, estado, { data: nuevasParaChin }, { data: filasCuentas }, chin, desempeno] = await Promise.all([
    rutas.length ? supabase.storage.from(BUCKET_PROVEEDOR).createSignedUrls(rutas, 3600).then((r) => r.data ?? []) : Promise.resolve([]),
    veMontos ? estadoPagos(supabase, { ...espejo, pedidos }) : Promise.resolve(null),
    supabase.from("proveedor_novedades").select("id, texto, creado_en, tipo").eq("proveedor_id", espejo.proveedor.id).eq("lado", "ecomfive").is("leida_en", null).order("creado_en", { ascending: false }).limit(20),
    supabase.from("proveedor_usuarios").select("id, nombre, email, activo, ultimo_ingreso_en").eq("proveedor_id", espejo.proveedor.id).order("creado_en"),
    cargarTareasChin(supabase, { paisesPermitidos: usuario.paisesPermitidos, veMontos }),
    // El mismo panel que ve Shen Zhen arriba de su portal (de los países que la persona ve).
    cargarDesempeno(supabase, pedidos, espejo.plazos, hoyPanama()).catch(() => null),
  ]);
  const porRuta = new Map(firmadas.map((f) => [f.path, f.signedUrl]));
  for (const p of activos) if (p.fotoRealRuta && porRuta.get(p.fotoRealRuta)) fotosReales[p.id] = porRuta.get(p.fotoRealRuta)!;

  // El Registro de pagos de Shen Zhen, solo de los países que la persona ve.
  const pagos =
    !estado || "error" in estado
      ? null
      : {
          resumen: estado.resumen,
          vencidas: estado.porPagar.filter((c) => c.estado.tono === "peligro").length,
          filas: (await cargarRegistro(supabase, espejo.proveedor.id, estado)).filter((f) => puedeVerPais(usuario.paisesPermitidos, f.paisCodigo)),
          // Cambiar celdas pide modificar Compras (ver los montos ya se pidió para tener `pagos`).
          editable: !usuario.modulosSoloLectura.includes("compras"),
          cambios: await cargarCambiosRegistro(supabase, espejo.proveedor.id),
        };

  // Lo que escribe Shen Zhen (comentarios de cotización y notas del producto), traducido al español.
  const traducciones = await traducirTextos(supabase, activos.flatMap((p) => [p.comentarioProveedor, p.notasProducto]), "es");

  // Las cuentas del proveedor solo las ve (y las crea y administra) un administrador.
  const filaCuenta = filasCuentas?.[0];
  let cuentaPortal: { cuentas: CuentaPortal[]; entrada: string } | null = null;
  if (admin) {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const entrada = host ? `${h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")}://${host}/login` : "/login";
    const cuentas = (filasCuentas ?? []).map((c) => ({
      id: c.id as string,
      nombre: c.nombre as string,
      email: (c.email as string | null) ?? null,
      activo: !!c.activo,
      ultimoIngreso: (c.ultimo_ingreso_en as string | null) ?? null,
    }));
    cuentaPortal = { cuentas, entrada };
  }

  const tablero = {
    cuenta: { nombre: (filaCuenta?.nombre as string | undefined) ?? espejo.proveedor.nombre, proveedor: espejo.proveedor.nombre, diasAnticipo: espejo.proveedor.diasAnticipo },
    // El Tablero se ve igual para todos, pero lo que la persona no ve de Compras (montos y pagos) no llega: sale «—» (auditoría de seguridad, 18 nov 2026).
    pedidos: activos.map((p) => pedidoSinOcultos(p, restricciones)),
    plazos: espejo.plazos,
    fotosReales,
    etiquetas: await etiquetasDePedidos(supabase, activos).catch(() => ({})),
    // Los avisos del Registro de pagos llevan montos: no llegan a quien no ve los montos.
    avisos: (nuevasParaChin ?? []).filter((a) => veMontos || a.tipo !== "pago").map((a) => ({ id: a.id as string, texto: a.texto as string, creadoEn: a.creado_en as string })),
    pagos: pagos ? { resumen: pagos.resumen, filas: pagos.filas, cambios: pagos.cambios } : null,
    traducciones,
    desempeno,
  };

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoPagina titulo="Tablero de Shen Zhen" oculto />
      {chin && <QueHacerChin proveedor={chin.proveedor} tareas={chin.tareas} />}
      <TableroChin
        proveedor={{ id: espejo.proveedor.id, nombre: espejo.proveedor.nombre }}
        tablero={tablero}
        pagos={pagos}
        traducciones={traducciones}
        cuentaPortal={cuentaPortal}
        vistaInicial={ver === "pagos" && pagos ? "pagos" : "tablero"}
      />
    </Pagina>
  );
}
