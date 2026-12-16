import { EncabezadoAF4 } from "@/components/af4/encabezado-af4";
import { EstadoVacioAF4 } from "@/components/af4/estado-af4";
import { claseCifra } from "@/components/af4/estilos-af4";
import { Pagina } from "@/components/ui/pagina";
import { fechaCorta } from "@/lib/af4/fecha";
import { dinero2, SIN_DATO } from "@/lib/af4/formato";
import { requireModulo } from "@/lib/auth";
import { configGmail, leerConexionGmail } from "@/lib/finanzas/facturas-gmail";
import { variablesGmailFaltantes } from "@/lib/finanzas/facturas-gmail-oauth";
import { createServiceClient } from "@/lib/supabase/server";
import { ETIQUETA_ESTADO, leerFacturas } from "./datos";
import { BotonPdf, LectorCorreos } from "./lector-correos";

export const metadata = { title: "Facturas del equipo" };
export const dynamic = "force-dynamic";
// Cada tanda de «Leer mis correos» lee hasta 12 correos con IA.
export const maxDuration = 300;

const MENSAJES: Record<string, string> = {
  conectado: "Listo: tu correo quedó conectado. Pulsa «Leer mis correos» para buscar tus facturas.",
  cancelado: "No se conectó: cancelaste en la pantalla de Google.",
  "sin-variables": "Falta configurar la conexión con Google en el sistema (avísale a Hernán).",
  "state-invalido": "La conexión no se pudo comprobar: vuelve a pulsar «Conectar mi correo».",
  "sin-codigo": "Google no devolvió la autorización: vuelve a intentarlo.",
  "sin-permiso": "Hay que marcar el permiso de leer el correo en la pantalla de Google.",
  error: "No se pudo conectar el correo. Si es una cuenta que no es @ecomfive.io, Google no la deja.",
};

export default async function MisFacturasPage({ searchParams }: { searchParams: Promise<{ gmail?: string }> }) {
  const usuario = await requireModulo("facturas-equipo");
  const puedeEscribir = !usuario.modulosSoloLectura.includes("facturas-equipo");
  const supabase = createServiceClient();
  const [conexion, facturas, { gmail }] = await Promise.all([leerConexionGmail(supabase, usuario.id), leerFacturas(supabase, usuario.id), searchParams]);
  if ((conexion && "error" in conexion) || facturas === null) {
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoAF4 titulo="Facturas del equipo" imprimir={false} />
        <EstadoVacioAF4 titulo="Falta la base de Facturas del equipo">Correr la migración 1033 en Supabase.</EstadoVacioAF4>
      </Pagina>
    );
  }
  const faltan = variablesGmailFaltantes(process.env);
  const mensaje = gmail ? MENSAJES[gmail] : null;
  const devueltas = facturas.filter((f) => f.estado === "devuelta");

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-5">
      <EncabezadoAF4 titulo="Facturas del equipo" imprimir={false} />
      {mensaje && <p className="rounded-md border border-border bg-accent px-3 py-2 text-sm text-accent-foreground">{mensaje}</p>}

      <section className="flex flex-col gap-3 rounded-md border border-border bg-card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold">Tu correo</h2>
          {conexion && <span className="text-xs text-muted-foreground">Solo lectura · el sistema nunca envía, borra ni cambia nada de tu correo</span>}
        </div>
        {!conexion ? (
          <div className="flex flex-col gap-2 text-sm">
            <p className="text-muted-foreground">
              Conecta tu correo de @ecomfive.io y el sistema busca solo las facturas y recibos de lo que pagamos (apps, publicidad, servicios) de los últimos 12 meses. María José las revisa y pasan al libro con su PDF. Los demás correos no se guardan.
            </p>
            {faltan.length ? (
              <p className="text-muted-foreground">Falta configurar la conexión con Google en el sistema: {faltan.join(", ")}.</p>
            ) : puedeEscribir ? (
              <a href="/api/facturas/gmail/conectar" className="boton-neon self-start rounded-md px-3 py-1.5 font-medium text-white">
                Conectar mi correo
              </a>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-3 text-sm">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt className="text-muted-foreground">Cuenta</dt>
              <dd className="font-medium">{conexion.correo}</dd>
              <dt className="text-muted-foreground">Busca desde</dt>
              <dd>{fechaCorta(conexion.leer_desde)}</dd>
              <dt className="text-muted-foreground">Última lectura</dt>
              <dd>{conexion.ultima_lectura ? fechaCorta(conexion.ultima_lectura.slice(0, 10)) : "Todavía no"}</dd>
              {conexion.ultimo_error && (
                <>
                  <dt className="text-muted-foreground">Último error</dt>
                  <dd className="text-destructive">{conexion.ultimo_error}</dd>
                </>
              )}
            </dl>
            <LectorCorreos puedeEscribir={puedeEscribir && !faltan.length} />
          </div>
        )}
      </section>

      {devueltas.length > 0 && (
        <section className="flex flex-col gap-1 rounded-md border border-border bg-card p-4 text-sm">
          <h2 className="font-semibold">María José te devolvió {devueltas.length === 1 ? "una factura" : `${devueltas.length} facturas`}</h2>
          {devueltas.map((f) => (
            <p key={f.id}>
              <span className="font-medium">{f.servicio ?? "Factura"}</span> · {f.fecha ? fechaCorta(f.fecha) : SIN_DATO} · {dinero2(f.total, f.moneda)}: <span className="text-muted-foreground">{f.nota}</span>
            </p>
          ))}
        </section>
      )}

      <section className="flex flex-col rounded-md border border-border bg-card">
        <h2 className="border-b border-border bg-muted px-4 py-2 text-sm font-semibold">Lo que encontró el sistema en tu correo ({facturas.length})</h2>
        {facturas.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">{conexion ? "Todavía no hay facturas: pulsa «Leer mis correos»." : "Conecta tu correo para empezar."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="px-4 py-2 font-medium">Fecha</th>
                  <th className="px-3 py-2 font-medium">Servicio</th>
                  <th className="px-3 py-2 font-medium">Detalle</th>
                  <th className="px-3 py-2 text-right font-medium">Monto</th>
                  <th className="px-3 py-2 font-medium">Estado</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {facturas.map((f) => (
                  <tr key={f.id} className="border-t border-border/60">
                    <td className="whitespace-nowrap px-4 py-1.5">{f.fecha ? fechaCorta(f.fecha) : SIN_DATO}</td>
                    <td className="px-3 py-1.5 font-medium">{f.servicio ?? f.proveedor ?? SIN_DATO}</td>
                    <td className="max-w-md truncate px-3 py-1.5 text-muted-foreground" title={f.asunto ?? undefined}>
                      {f.concepto ?? f.asunto ?? SIN_DATO}
                    </td>
                    <td className={`whitespace-nowrap px-3 py-1.5 text-right ${claseCifra}`}>{dinero2(f.total, f.moneda)}</td>
                    <td className="whitespace-nowrap px-3 py-1.5">
                      <span className={`rounded px-1.5 py-0.5 text-xs ${f.estado === "por_revisar" ? "bg-accent text-accent-foreground" : f.estado === "devuelta" ? "text-destructive" : "text-muted-foreground"}`}>
                        {ETIQUETA_ESTADO[f.estado]}
                        {f.automatica ? " (sola)" : ""}
                      </span>
                    </td>
                    <td className="px-3 py-1.5 text-right">{f.tienePdf && <BotonPdf id={f.id} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </Pagina>
  );
}
