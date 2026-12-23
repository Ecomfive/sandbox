"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AvatarPersona } from "@/components/ui/avatar-persona";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { Chip } from "@/components/permisos/piezas-permisos";
import { AfinarIcon, OjoIcon } from "@/lib/nav-icons";
import { colorDeRol } from "@/lib/permisos/color-rol";
import { iniciarVistaPreviaPersona } from "@/lib/vista-previa-actions";
import { cambiarActivoUsuario, eliminarUsuario, generarContrasenaTemporal, quitarDosPasos } from "../../actions";
import { faltantesDePersona } from "../../def-usuarios";
import { EstadoPresencia } from "../../estado-presencia";

export interface PersonaCabecera {
  id: string;
  email: string;
  nombre: string | null;
  avatarUrl: string | null;
  activo: boolean;
  rolId: string | null;
  rolNombre: string | null;
  rolColor: string | null;
  creadoEn: string;
  primerIngresoEn: string | null;
  ultimoIngresoEn: string | null;
  ultimaActividadEn: string | null;
  fotoRecordadaEn: string | null;
}

/**
 * La cabecera de la ficha de una persona: quién es, su rol y qué le falta, y lo que se hace con su cuenta (ver así, contraseña, quitar la
 * verificación en dos pasos, suspender, eliminar). `dosPasos`: si tiene la verificación activa (null si no se pudo leer).
 */
export function CabeceraPersona({
  persona,
  propios,
  esYo,
  puedeEscribir,
  dosPasos = null,
}: {
  persona: PersonaCabecera;
  propios: number;
  esYo: boolean;
  puedeEscribir: boolean;
  dosPasos?: boolean | null;
}) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, empezar] = useTransition();
  const [contrasena, setContrasena] = useState<string | null>(null);
  const faltan = faltantesDePersona({ primerIngresoEn: persona.primerIngresoEn, ultimoIngresoEn: persona.ultimoIngresoEn, avatarUrl: persona.avatarUrl, rolId: persona.rolId });
  const color = colorDeRol(persona.rolColor, persona.rolNombre ?? "");
  const nombre = persona.nombre ?? persona.email;

  const boton = `inline-flex h-9 items-center gap-2 rounded-[10px] border border-border-control bg-card px-3.5 text-[13px] font-semibold whitespace-nowrap hover:bg-muted disabled:opacity-50 ${anilloFoco}`;

  function verAsi() {
    empezar(async () => {
      try {
        await iniciarVistaPreviaPersona(persona.id);
      } catch (e) {
        mostrarToast(e instanceof Error ? e.message : "No se pudo iniciar la vista previa.", "destructive");
      }
    });
  }

  function generar() {
    const formData = new FormData();
    formData.set("id", persona.id);
    empezar(async () => {
      const r = await generarContrasenaTemporal(formData).catch(() => ({ error: "Inténtalo de nuevo." }) as { error: string; contrasena?: undefined; aviso?: undefined });
      if (r.error) mostrarToast(r.error, "destructive");
      else {
        setContrasena(r.contrasena ?? null);
        if (r.aviso) mostrarToast(r.aviso, "destructive");
      }
    });
  }

  function quitarVerificacion() {
    if (!confirm(`¿Quitar la verificación en dos pasos de ${nombre}? Se cerrarán sus sesiones y, al volver a entrar, tendrá que activarla de nuevo con su celular.`)) return;
    const formData = new FormData();
    formData.set("id", persona.id);
    empezar(async () => {
      const r = await quitarDosPasos(formData).catch(() => ({ error: "Inténtalo de nuevo." }));
      if (r.error) mostrarToast(r.error, "destructive");
      else {
        mostrarToast("Verificación en dos pasos quitada");
        router.refresh();
      }
    });
  }

  function suspender() {
    const formData = new FormData();
    formData.set("id", persona.id);
    formData.set("activo", String(!persona.activo));
    empezar(async () => {
      const r = await cambiarActivoUsuario(formData).catch(() => ({ error: "No se pudo cambiar el estado.", aviso: undefined }));
      if (r.error) {
        mostrarToast(r.error, "destructive");
        return;
      }
      // Suspendida, pero algo de la salida falló (bloquear el ingreso o cerrar sus sesiones): se avisa, no se calla.
      if (r.aviso) mostrarToast(r.aviso, "destructive");
      else mostrarToast(persona.activo ? "Suspendida: se cerraron sus sesiones" : "Reactivada");
      router.refresh();
    });
  }

  function eliminar() {
    if (!confirm(`¿Eliminar a ${nombre}? Ya no podrá entrar ni se podrá reactivar, y no se puede deshacer. Lo que hizo en el sistema se conserva con su nombre.`)) return;
    const formData = new FormData();
    formData.set("id", persona.id);
    empezar(async () => {
      const r: { error?: string; conservada?: boolean } = await eliminarUsuario(formData).catch(() => ({ error: "Inténtalo de nuevo." }));
      if (r.error) mostrarToast(r.error, "destructive");
      else {
        mostrarToast(r.conservada ? "Cuenta eliminada: su historial se conserva con su nombre" : "Usuario eliminado");
        router.push("/usuarios");
      }
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-[14px] border border-border bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-center gap-[18px]">
          <AvatarPersona nombre={persona.nombre} email={persona.email} avatarUrl={persona.avatarUrl} tamano="lg" />
          <div className="min-w-64 grow">
            <h2 className="text-2xl font-bold tracking-tight">{nombre}</h2>
            {persona.nombre && <p className="text-sm text-muted-foreground">{persona.email}</p>}
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              {persona.rolNombre ? (
                <span className="inline-flex h-6 items-center rounded-full px-2.5 text-xs font-semibold" style={{ backgroundColor: color.fondo, color: color.texto }}>
                  {persona.rolNombre}
                </span>
              ) : (
                <Chip tono="aviso">Sin rol</Chip>
              )}
              {propios > 0 && (
                <Chip tono="primario">
                  <AfinarIcon className="h-3.5 w-3.5" />
                  {propios} permiso{propios === 1 ? "" : "s"} propio{propios === 1 ? "" : "s"}
                </Chip>
              )}
              {!persona.activo && <Chip>Suspendida</Chip>}
              {dosPasos && <Chip tono="primario">Verificación en dos pasos</Chip>}
              {persona.activo && faltan.length > 0 && <Chip tono="aviso">Falta: {faltan.join(", ")}</Chip>}
              <EstadoPresencia ultimaActividadEn={persona.ultimaActividadEn} ultimoIngresoEn={persona.ultimoIngresoEn} />
            </div>
          </div>
          {puedeEscribir && (
            <div className="flex flex-wrap items-center gap-2">
              {!esYo && (
                <button type="button" onClick={verAsi} disabled={pendiente} className={`${boton} !border-foreground !bg-foreground !text-background hover:!bg-foreground-soft`}>
                  <OjoIcon className="h-4 w-4" />
                  Ver así
                </button>
              )}
              <button type="button" onClick={generar} disabled={pendiente} className={boton}>
                Generar contraseña temporal
              </button>
              {!esYo && dosPasos && (
                <button type="button" onClick={quitarVerificacion} disabled={pendiente} className={boton}>
                  Quitar verificación en dos pasos
                </button>
              )}
              {!esYo && (
                <>
                  <button type="button" onClick={suspender} disabled={pendiente} className={boton}>
                    {persona.activo ? "Suspender" : "Reactivar"}
                  </button>
                  {!persona.activo && (
                    <button type="button" onClick={eliminar} disabled={pendiente} className={`${boton} !border-destructive !text-destructive hover:!bg-destructive-soft`}>
                      Eliminar
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
      {contrasena && (
        <div role="status" className="flex flex-col gap-1 rounded-xl border border-border bg-muted p-4">
          <p className="text-sm text-muted-foreground">Pásasela a mano — no se vuelve a mostrar. Al entrar, elegirá la suya:</p>
          <p className="font-mono text-base font-semibold select-all">{contrasena}</p>
        </div>
      )}
    </div>
  );
}
