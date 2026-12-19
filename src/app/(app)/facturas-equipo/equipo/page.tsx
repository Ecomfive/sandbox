import Link from "next/link";
import { EncabezadoAF4 } from "@/components/af4/encabezado-af4";
import { EstadoVacioAF4 } from "@/components/af4/estado-af4";
import { Pagina } from "@/components/ui/pagina";
import { armarPersonasConAcceso, type PerfilConRol, type PermisoDeRol, type PermisoPropioDeModulo } from "@/lib/acceso-seccion";
import { fechaCorta } from "@/lib/af4/fecha";
import { requireModulo } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { traerTodasConError } from "@/lib/supabase/paginar";

export const metadata = { title: "Equipo · Facturas del equipo" };
export const dynamic = "force-dynamic";

const MODULO = "facturas-equipo";

interface Correo {
  usuario_id: string;
  correo: string;
  ultima_lectura: string | null;
  ultimo_error: string | null;
}

/**
 * Quién del equipo puede conectar su correo, quién ya lo conectó (y cuáles), cuándo leyó por última vez y cuántas facturas
 * salieron de cada uno. Solo lectura y solo para quien revisa: dar el acceso se hace en Usuarios y roles.
 */
export default async function EquipoFacturasPage() {
  const usuario = await requireModulo("revisar-facturas");
  const supabase = createServiceClient();
  const [rol, propios, perfiles, roles, correos, facturas] = await Promise.all([
    supabase.from("permisos_rol").select("rol_id, solo_lectura, roles(nombre)").eq("modulo", MODULO),
    supabase.from("permisos_persona").select("perfil_id, nivel").eq("modulo", MODULO),
    supabase.from("perfiles").select("id, nombre, email, avatar_url, rol_id, activo").eq("activo", true),
    supabase.from("roles").select("id, nombre"),
    supabase.from("fac_gmail").select("usuario_id, correo, ultima_lectura, ultimo_error").order("conectado_en"),
    traerTodasConError<{ usuario_id: string; estado: string }>((d, h) => supabase.from("fac_facturas").select("usuario_id, estado").order("id").range(d, h)),
  ]);
  if (correos.error || facturas.error || perfiles.error) {
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoAF4 titulo="Equipo" imprimir={false} />
        <EstadoVacioAF4 titulo="Falta la base de Facturas del equipo">Correr las migraciones 1033 y 1034 en Supabase.</EstadoVacioAF4>
      </Pagina>
    );
  }

  const permisos: PermisoDeRol[] = (rol.data ?? []).map((p) => ({
    rol_id: p.rol_id as string,
    solo_lectura: p.solo_lectura as boolean,
    rol: (p.roles as unknown as { nombre: string } | null)?.nombre ?? "Sin rol",
  }));
  const personas = armarPersonasConAcceso(
    (perfiles.data ?? []) as PerfilConRol[],
    permisos,
    (propios.error ? [] : (propios.data ?? [])) as PermisoPropioDeModulo[],
    new Map((roles.data ?? []).map((r) => [r.id as string, r.nombre as string])),
  );
  const correosDe = new Map<string, Correo[]>();
  for (const c of (correos.data ?? []) as Correo[]) correosDe.set(c.usuario_id, [...(correosDe.get(c.usuario_id) ?? []), c]);
  const cuenta = new Map<string, { total: number; porRevisar: number }>();
  for (const f of facturas.data ?? []) {
    const x = cuenta.get(f.usuario_id) ?? { total: 0, porRevisar: 0 };
    x.total++;
    if (f.estado === "por_revisar") x.porRevisar++;
    cuenta.set(f.usuario_id, x);
  }
  const conectados = personas.filter((p) => correosDe.has(p.id)).length;
  const puedeDarAcceso = usuario.modulos.includes("usuarios");
  // Primero quien falta por conectar (es a quien hay que avisarle); después el resto, por nombre.
  const lista = [...personas].sort((a, b) => Number(correosDe.has(a.id)) - Number(correosDe.has(b.id)) || (a.nombre ?? a.email).localeCompare(b.nombre ?? b.email, "es"));

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-5">
      <EncabezadoAF4 titulo="Equipo" imprimir={false} />
      <p className="text-sm text-muted-foreground">
        Quién puede conectar su correo para que el sistema saque sus facturas. Cada persona conecta el suyo (y, si le llegan facturas a otra cuenta, de @ecomfive.io, un Gmail de trabajo o su Gmail personal, la agrega con «+ Agregar otro correo») desde «Mis facturas»; cada quien ve solo lo suyo.
      </p>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-md border border-border bg-card px-4 py-3">
          <p className="text-xs text-muted-foreground">Con acceso</p>
          <p className="text-xl font-semibold">{personas.length}</p>
        </div>
        <div className="rounded-md border border-border bg-card px-4 py-3">
          <p className="text-xs text-muted-foreground">Ya conectaron su correo</p>
          <p className="text-xl font-semibold">{conectados}</p>
        </div>
        <div className="rounded-md border border-border bg-card px-4 py-3">
          <p className="text-xs text-muted-foreground">Falta que lo conecten</p>
          <p className="text-xl font-semibold">{personas.length - conectados}</p>
        </div>
      </div>

      <section className="overflow-x-auto rounded-md border border-border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-muted text-left text-xs text-muted-foreground">
              <th className="px-4 py-2 font-medium">Persona</th>
              <th className="px-3 py-2 font-medium">Correos conectados</th>
              <th className="px-3 py-2 font-medium">Última lectura</th>
              <th className="px-3 py-2 text-right font-medium">Facturas</th>
              <th className="px-3 py-2 text-right font-medium">Por revisar</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((p) => {
              const cs = correosDe.get(p.id) ?? [];
              const ultima = cs.map((c) => c.ultima_lectura).filter((x): x is string => !!x).sort().at(-1) ?? null;
              const error = cs.find((c) => c.ultimo_error)?.ultimo_error ?? null;
              const n = cuenta.get(p.id);
              return (
                <tr key={p.id} className="border-t border-border/60 align-top">
                  <td className="px-4 py-2">
                    <span className="font-medium">{p.nombre || p.email}</span>
                    <span className="block text-xs text-muted-foreground">
                      {p.rol}
                      {p.soloLectura ? " · solo ver (no puede conectar)" : ""}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    {cs.length ? (
                      cs.map((c) => (
                        <span key={c.correo} className="block">
                          {c.correo}
                        </span>
                      ))
                    ) : (
                      <span className="rounded bg-accent px-1.5 py-0.5 text-xs text-accent-foreground">Sin conectar</span>
                    )}
                    {error && <span className="block text-xs text-destructive">{error}</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">{ultima ? fechaCorta(ultima.slice(0, 10)) : cs.length ? "Todavía no" : "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{n?.total ?? 0}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{n?.porRevisar ?? 0}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <p className="text-xs text-muted-foreground">
        Para sumar a alguien: {puedeDarAcceso ? <Link href="/usuarios" className="underline">Usuarios y roles</Link> : "Usuarios y roles"} › la persona › Permisos propios › «Facturas del equipo» con «Puede modificar». Se conectan cuentas @ecomfive.io, Gmail de trabajo (como el de marketing) y también el Gmail personal de quien paga cosas de la empresa con él. El sistema solo guarda lo que parece un cobro de la empresa y salta los gastos personales (streaming, comida, supermercado…); si se cuela uno, se descarta en la Bandeja. Tope de Google: 100 cuentas en total.
      </p>
    </Pagina>
  );
}
