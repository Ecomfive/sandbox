// Por dónde sale un correo (17 dic 2026): Resend si hay `RESEND_API_KEY`; si no, el SMTP de una cuenta de correo (Gmail con una «contraseña de aplicación») con
// `SMTP_USER` y `SMTP_PASS`. Puro y con prueba: aquí solo se decide, no se envía nada. Las claves viven solo en las variables de Vercel, nunca `NEXT_PUBLIC_`.

export type CanalCorreo =
  | { tipo: "resend"; claveApi: string; desde: string }
  | { tipo: "smtp"; host: string; puerto: number; usuario: string; clave: string; desde: string };

export const MOTIVO_SIN_CORREO = "No hay envío de correos configurado: falta SMTP_USER y SMTP_PASS (o RESEND_API_KEY) en las variables de Vercel.";

type Entorno = Record<string, string | undefined>;

export function canalDeCorreo(env: Entorno): CanalCorreo | null {
  const claveApi = (env.RESEND_API_KEY ?? "").trim();
  if (claveApi) return { tipo: "resend", claveApi, desde: (env.RESEND_FROM ?? "").trim() || "Ecomfive <onboarding@resend.dev>" };
  const usuario = (env.SMTP_USER ?? "").trim();
  // Google muestra la contraseña de aplicación en grupos de cuatro, con espacios: se quitan.
  const clave = (env.SMTP_PASS ?? "").replace(/\s+/g, "");
  if (!usuario || !clave) return null;
  const puerto = Number.parseInt((env.SMTP_PORT ?? "").trim(), 10);
  return {
    tipo: "smtp",
    host: (env.SMTP_HOST ?? "").trim() || "smtp.gmail.com",
    puerto: Number.isInteger(puerto) && puerto > 0 && puerto < 65536 ? puerto : 465,
    usuario,
    clave,
    desde: (env.SMTP_FROM ?? "").trim() || `Ecomfive <${usuario}>`,
  };
}
