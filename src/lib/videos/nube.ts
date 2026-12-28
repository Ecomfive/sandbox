// La nube de Claude del Generador de videos (Managed Agents): solo servidor. Prepara una vez el motor, la máquina y el agente (sus identificadores se guardan en
// `gv_ajustes.nube`) y abre una sesión por video, con su tope de gasto. La clave es `ANTHROPIC_API_KEY` del espacio y nunca viaja a la máquina.

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import Anthropic, { toFile } from "@anthropic-ai/sdk";
import { credenciales } from "@/lib/espacios/credenciales";
import { createHash } from "node:crypto";
import { empaquetar, type ArchivoMotor } from "./empaquetar";
import { costoDeSesion, MODELO_VIDEOS, SISTEMA_AGENTE, SITIOS_PERMITIDOS, type EventoSesion } from "./encargo";

const BETA = "managed-agents-2026-04-01" as const;
const CARPETA_MOTOR = path.join(process.cwd(), "agentes", "videos");

export const SIN_CLAVE = "Falta conectar Claude (ANTHROPIC_API_KEY).";

/** El cliente de Claude con la clave del espacio, o `null` si no está conectada. */
export async function clienteClaude(): Promise<Anthropic | null> {
  const apiKey = (await credenciales()).ANTHROPIC_API_KEY?.trim();
  return apiKey ? new Anthropic({ apiKey, maxRetries: 2, timeout: 120_000 }) : null;
}

/** Un error de la API en palabras de quien usa el sistema. */
export function mensajeDeError(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return "La clave de Claude no es válida.";
  if (e instanceof Anthropic.PermissionDeniedError) return "Claude rechazó la clave: revisa que tenga permiso para agentes.";
  if (e instanceof Anthropic.RateLimitError) return "Se alcanzó el límite de Claude por ahora. Se vuelve a intentar solo.";
  if (e instanceof Anthropic.APIError) return /credit|billing|balance/i.test(e.message) ? "La cuenta de Claude no tiene créditos." : `Claude respondió con un error (${e.status ?? "sin conexión"}).`;
  return "No se pudo hablar con Claude.";
}
/** Los errores que se arreglan solos: el trabajo vuelve a la cola en vez de marcarse como fallido. */
export const esPasajero = (e: unknown) => e instanceof Anthropic.RateLimitError || e instanceof Anthropic.APIConnectionError || (e instanceof Anthropic.APIError && Number(e.status) >= 500);

/** Un error que es solo de ese encargo (no de la cuenta ni de la nube): los demás pueden seguir. */
export const esDelEncargo = (e: unknown) => e instanceof Anthropic.APIError && [400, 413, 422].includes(Number(e.status)) && !/credit|billing|balance/i.test(e.message);

async function leerMotor(): Promise<ArchivoMotor[]> {
  const sale: ArchivoMotor[] = [];
  const entra = async (carpeta: string, dentro: string) => {
    for (const x of await readdir(carpeta, { withFileTypes: true })) {
      if (x.name.startsWith(".") || x.name === "__pycache__") continue;
      const ruta = dentro ? `${dentro}/${x.name}` : x.name;
      if (x.isDirectory()) await entra(path.join(carpeta, x.name), ruta);
      else if (x.isFile()) sale.push({ ruta, datos: await readFile(path.join(carpeta, x.name)) });
    }
  };
  await entra(CARPETA_MOTOR, "");
  if (!sale.some((a) => a.ruta === "LEEME.md")) throw new Error("Falta el motor de videos en el servidor.");
  return sale;
}

export interface DatosNube {
  motorId?: string;
  motorHuella?: string;
  entornoId?: string;
  entornoHuella?: string;
  agenteId?: string;
  agenteHuella?: string;
}

const huellaDe = (o: unknown) => createHash("sha256").update(JSON.stringify(o)).digest("hex").slice(0, 24);

/** Deja listos el motor, la máquina y el agente. Solo crea lo que falta o cambió; `guardar` se llama después de cada uno para no repetirlo si algo corta. */
export async function prepararNube(cliente: Anthropic, actual: DatosNube, guardar: (n: DatosNube) => Promise<void>): Promise<Required<Pick<DatosNube, "motorId" | "entornoId" | "agenteId">>> {
  const n = { ...actual };
  const { bytes, huella } = empaquetar(await leerMotor(), "motor");
  if (!n.motorId || n.motorHuella !== huella) {
    const f = await cliente.beta.files.upload({ file: await toFile(bytes, "motor.tgz", { type: "application/gzip" }) });
    n.motorId = f.id;
    n.motorHuella = huella;
    await guardar(n);
  }
  const red = { type: "limited" as const, allowed_hosts: SITIOS_PERMITIDOS, allow_package_managers: false, allow_mcp_servers: false };
  if (!n.entornoId || n.entornoHuella !== huellaDe(red)) {
    const e = await cliente.beta.environments.create({ name: `videos-${huellaDe(red).slice(0, 8)}-${Date.now().toString(36)}`, config: { type: "cloud", networking: red } });
    n.entornoId = e.id;
    n.entornoHuella = huellaDe(red);
    await guardar(n);
  }
  const agente = {
    name: "Generador de videos",
    model: { id: MODELO_VIDEOS, effort: "medium" as const },
    system: SISTEMA_AGENTE,
    tools: [
      {
        type: "agent_toolset_20260401" as const,
        // Sin internet: solo su máquina y sus archivos. No hay nadie que apruebe pasos, y lo que puede tocar está limitado por la red y el tope.
        default_config: { enabled: true, permission_policy: { type: "always_allow" as const } },
        configs: [
          { name: "web_search" as const, enabled: false },
          { name: "web_fetch" as const, enabled: false },
        ],
      },
    ],
  };
  if (!n.agenteId || n.agenteHuella !== huellaDe(agente)) {
    const a = await cliente.beta.agents.create(agente);
    n.agenteId = a.id;
    n.agenteHuella = huellaDe(agente);
    await guardar(n);
  }
  return { motorId: n.motorId, entornoId: n.entornoId, agenteId: n.agenteId };
}

export interface Adjunto {
  nombre: string;
  tipo: string;
  bytes: Uint8Array;
}

/** Se cortó la conexión justo al abrir: puede que la sesión exista y esté gastando. No se vuelve a intentar enseguida. */
export class AperturaDudosa extends Error {}

/** Abre una sesión que empieza sola. Devuelve su id. Si algo falla antes de abrirla, borra lo que subió. */
export async function abrirSesion(cliente: Anthropic, n: { motorId: string; entornoId: string; agenteId: string }, d: { titulo: string; encargo: string; topeUsd: number; adjuntos: Adjunto[]; trabajoId: string }): Promise<string> {
  const subidos: { id: string; nombre: string }[] = [];
  try {
    for (const a of d.adjuntos) {
      const f = await cliente.beta.files.upload({ file: await toFile(a.bytes, a.nombre, { type: a.tipo }) });
      subidos.push({ id: f.id, nombre: a.nombre });
    }
    const s = await cliente.beta.sessions.create(
      {
        agent: n.agenteId,
        environment_id: n.entornoId,
        title: d.titulo.slice(0, 120),
        metadata: { trabajo: d.trabajoId },
        budget: { type: "limit", max_list_cost: { amount: String(Math.round(d.topeUsd * 100)), currency: "USD" } },
        resources: [{ type: "file", file_id: n.motorId, mount_path: "motor.tgz" }, ...subidos.map((f) => ({ type: "file" as const, file_id: f.id, mount_path: f.nombre }))],
        initial_events: [{ type: "user.message", content: [{ type: "text", text: d.encargo }] }],
      },
      // Sin reintentos: repetir este pedido abriría (y pagaría) dos veces el mismo video.
      { maxRetries: 0 },
    ).catch((e: unknown) => {
      throw e instanceof Anthropic.APIConnectionError ? new AperturaDudosa() : e;
    });
    return s.id;
  } catch (e) {
    if (!(e instanceof AperturaDudosa)) await Promise.allSettled(subidos.map((f) => cliente.beta.files.delete(f.id)));
    throw e;
  }
}

export interface ArchivoSalida {
  id: string;
  nombre: string;
  bytes: number;
}
export interface EstadoSesion {
  estado: string;
  costoUsd: number;
  eventos: EventoSesion[];
  archivos: ArchivoSalida[];
}

/** Cómo va una sesión: su estado, lo gastado, los últimos eventos (del más nuevo al más viejo) y, si ya paró, los archivos que dejó. */
export async function mirarSesion(cliente: Anthropic, id: string): Promise<EstadoSesion> {
  const [s, eventos] = await Promise.all([
    cliente.beta.sessions.retrieve(id),
    cliente.beta.sessions.events.list(id, { order: "desc", limit: 40, types: ["agent.tool_use", "agent.message", "session.status_idle"] }).then((p) => p.data as unknown as EventoSesion[]),
  ]);
  const archivos: ArchivoSalida[] = [];
  if (s.status !== "running" && s.status !== "rescheduling") {
    const p = await cliente.beta.files.list({ scope_id: id, limit: 100, betas: [BETA] });
    for (const f of p.data) if (f.downloadable) archivos.push({ id: f.id, nombre: f.filename, bytes: f.size_bytes });
  }
  return { estado: s.status, costoUsd: costoDeSesion(s.usage), eventos, archivos };
}

export async function bajarArchivo(cliente: Anthropic, a: ArchivoSalida, maximo: number): Promise<Uint8Array> {
  if (a.bytes > maximo) throw new Error(`El archivo ${a.nombre} pesa demasiado.`);
  const r = await cliente.beta.files.download(a.id);
  const b = new Uint8Array(await r.arrayBuffer());
  if (!b.length || b.length > maximo) throw new Error(`El archivo ${a.nombre} no llegó bien.`);
  return b;
}

/** Nadie está mirando: si la máquina pide permiso para algo, la respuesta es no. */
export async function negarPermisos(cliente: Anthropic, id: string, ids: string[]): Promise<void> {
  if (!ids.length) return;
  await cliente.beta.sessions.events.send(id, { events: ids.map((x) => ({ type: "user.tool_confirmation" as const, tool_use_id: x, result: "deny" as const, deny_message: "Sigue sin eso." })) });
}
export async function cortarSesion(cliente: Anthropic, id: string): Promise<void> {
  await cliente.beta.sessions.events.send(id, { events: [{ type: "user.interrupt" }] });
}
