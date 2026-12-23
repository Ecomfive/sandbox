// Qué tablas NO llevan `workspace_id` de la forma común (decisión humana; el resto lo genera scripts/multiespacio/generar-migraciones.mts).

/** Catálogos comunes a todos los espacios, solo de lectura para ellos: no llevan `workspace_id`. Cambiarlos es cosa de la plataforma. */
export const GLOBALES: readonly string[] = ["paises", "plataformas", "fin_tipos"];

/**
 * Tablas de personas y permisos que se tratan a mano en la migración 1200 (no por la plantilla):
 * - `perfiles` es la identidad global (una persona, una cuenta); su rol por espacio vive en `workspace_miembros`.
 * - `roles` ya tiene su `workspace_id` desde la 1200; `permisos_rol` y `permisos_afinados` cuelgan de un rol, así que son del espacio de ese rol.
 * - `permisos_persona` y `permisos_persona_afinados` (lo propio de cada persona) quedan con el Espacio 1 por ahora; en otro espacio no se aplican.
 * - `permisos_inventario_respaldo_0367` es una copia vieja.
 * - `workspaces`, `workspace_miembros` y `workspace_archivos` (1208: de quién es cada archivo) son el núcleo.
 * - `limite_contadores` (tope de intentos de ingreso) es del sistema entero: solo la tocan las funciones `limite_*`, antes de saber quién es la persona.
 */
export const MANUALES_PERSONAS: readonly string[] = [
  "perfiles",
  "roles",
  "permisos_rol",
  "permisos_afinados",
  "permisos_persona",
  "permisos_persona_afinados",
  "permisos_inventario_respaldo_0367",
  "workspaces",
  "workspace_miembros",
  "workspace_archivos",
  "limite_contadores",
];
