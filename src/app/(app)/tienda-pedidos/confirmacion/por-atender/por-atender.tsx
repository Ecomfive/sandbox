"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { FechaHora } from "@/components/ui/fecha-hora";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { leerDelServidor } from "@/lib/lecturas/leer";
import { llaveDeChat, type ChatPorAtender, type PaginaChats } from "@/lib/tienda/por-atender";
import type { PorAtender } from "@/lib/tienda/por-atender-datos";
import type { SinLeerRespaldados } from "@/lib/tienda/respaldo-chats";
import { actualizarRespaldoChats } from "../../respaldo-chats-actions";
import { ChatsEnEspera } from "../../chats-en-espera";
import { CasillaLeidos } from "../../whatsapp-pendientes";
import { NuevaConversacionChat } from "@/components/tienda/nueva-conversacion-chat";
import { MarcarLeidosAtendidos } from "./marcar-leidos";

type Vista = "sinResponder" | "botApagado" | "todos" | "noLeidos";
type FiltroTodos = "todos" | "sinPedido" | "conPedido" | "esperan";

/** De cuántos en cuántos chats se dibuja «Todos los chats» (pueden ser cientos). */
const POR_TANDA = 100;

const FILTROS_TODOS: { id: FiltroTodos; texto: string }[] = [
  { id: "todos", texto: "Todos" },
  { id: "sinPedido", texto: "Sin pedido" },
  { id: "conPedido", texto: "Con pedido" },
  { id: "esperan", texto: "Esperan a una persona" },
];

const sinTildes = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Cada cuánto se vuelve a leer solo, con la pestaña a la vista. */
const CADA_MS = 2 * 60_000;

const boton = `min-h-9 cursor-pointer rounded-md border border-border-control bg-card px-3 text-sm font-medium text-foreground hover:bg-muted disabled:cursor-default disabled:opacity-50 ${anilloFoco}`;

export function PorAtenderLista({
  datos,
  tiendas,
  tiendaElegida,
  codigoPais,
  variasTiendas,
  puedeEscribir,
}: {
  datos: PorAtender;
  tiendas: { id: string; nombre: string }[];
  tiendaElegida: string | null;
  codigoPais: string;
  variasTiendas: boolean;
  puedeEscribir: boolean;
}) {
  const router = useRouter();
  const [vista, setVista] = useState<Vista>("sinResponder");
  const [abierto, setAbierto] = useState(false);
  const [actualizando, empezar] = useTransition();
  const actualizar = () => empezar(() => router.refresh());
  // Se vuelve a leer solo mientras no haya un chat abierto.
  useEffect(() => {
    if (abierto) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, CADA_MS);
    return () => clearInterval(t);
  }, [abierto, router]);
  // Quedaron chats por mirar al armar la lista: se vuelve a pedir en unos segundos.
  useEffect(() => {
    if (abierto || !datos.faltan) return;
    const t = setTimeout(() => router.refresh(), 8_000);
    return () => clearTimeout(t);
  }, [abierto, datos, router]);
  const [conLeidos, setConLeidos] = useState(false);
  // «Todos los chats»: los pedidos se buscan aparte (cruza cientos de chats con la base) cuando se abre la vista y cada vez que se vuelve a leer la lista.
  const [filtro, setFiltro] = useState<FiltroTodos>("todos");
  const [busqueda, setBusqueda] = useState("");
  const [visibles, setVisibles] = useState(POR_TANDA);
  const [pedidos, setPedidos] = useState<{ leidoEn: string; sinPedido: Set<string> } | null>(null);
  const idsTiendas = useMemo(() => (tiendaElegida ? [tiendaElegida] : tiendas.map((t) => t.id)), [tiendaElegida, tiendas]);
  // Los chats más antiguos que la primera página: iComfly los entrega de a 100 y se piden con el botón de abajo.
  const [masChats, setMasChats] = useState<ChatPorAtender[]>([]);
  const [masSinPedido, setMasSinPedido] = useState<Set<string>>(new Set());
  const [masPaginas, setMasPaginas] = useState<Record<string, PaginaChats>>({});
  const [cargandoMas, setCargandoMas] = useState(false);
  const [errorMas, setErrorMas] = useState<string | null>(null);
  // «No leídos en iComfly»: los chats que iComfly tiene sin leer, también los más antiguos, de lo que guarda el respaldo (iComfly no tiene un filtro de no leídos).
  const [sinLeer, setSinLeer] = useState<SinLeerRespaldados | null>(null);
  const [actualizandoRespaldo, setActualizandoRespaldo] = useState<string | null>(null);
  const [errorRespaldo, setErrorRespaldo] = useState<string | null>(null);
  async function cargarSinLeer() {
    setSinLeer(await leerDelServidor("chatsSinLeerIcomfly", idsTiendas).catch(() => null));
  }
  /** «Actualizar ahora»: recorre los chats de cada tienda en pasadas de ~40 s hasta terminar la vuelta (como mucho 6 pasadas por tienda). */
  async function actualizarRespaldo() {
    setErrorRespaldo(null);
    for (const id of idsTiendas) {
      const nombre = tiendas.find((t) => t.id === id)?.nombre ?? "";
      for (let paso = 1; paso <= 6; paso++) {
        setActualizandoRespaldo(`Revisando los chats de ${nombre} (${paso})…`);
        const r = await actualizarRespaldoChats(id).catch(() => ({ paginas: 0, guardados: 0, vueltaCompleta: false, error: "No se pudo comunicar con el servidor." }));
        if (r.error) {
          setErrorRespaldo(`${nombre}: ${r.error}`);
          break;
        }
        if (r.vueltaCompleta || r.paginas === 0) break;
      }
    }
    setActualizandoRespaldo(null);
    await cargarSinLeer();
  }
  // Espejo de `masPaginas` para el botón de marcar leídos, que pide varias páginas seguidas y no puede leer el estado de un dibujo anterior.
  const masPaginasRef = useRef<Record<string, PaginaChats>>({});
  const paginaDeTienda = (id: string): PaginaChats | undefined => masPaginas[id] ?? datos.paginas[id];
  const hayMas = idsTiendas.some((id) => paginaDeTienda(id)?.hayMas);
  // El «total» que dice iComfly no sirve para contar (con 140 chats cargados decía 100): solo se dice si hay más o por qué no se puede seguir.
  const sinCursor = idsTiendas.some((id) => paginaDeTienda(id)?.sinCursor);
  /** Pide la página siguiente de chats antiguos de cada tienda y la suma a la lista; devuelve lo nuevo y si todavía quedan más. */
  async function pedirPaginaAntigua(): Promise<{ chats: ChatPorAtender[]; quedan: boolean } | { error: string }> {
    const pedidosDePagina = idsTiendas.flatMap((id) => {
      const p = masPaginasRef.current[id] ?? paginaDeTienda(id);
      return p?.hayMas && p.siguiente ? [{ id, siguiente: p.siguiente }] : [];
    });
    const respuestas = await Promise.all(pedidosDePagina.map((p) => leerDelServidor("masChatsRecientes", p.id, p.siguiente).catch(() => ({ error: "No se pudo comunicar con el servidor." }))));
    const nuevos: ChatPorAtender[] = [];
    const sinPedido: string[] = [];
    const paginas: Record<string, PaginaChats> = {};
    let error = null as string | null;
    respuestas.forEach((r, i) => {
      if ("error" in r) {
        error = r.error;
        return;
      }
      nuevos.push(...r.chats);
      sinPedido.push(...r.sinPedido);
      paginas[pedidosDePagina[i].id] = r.pagina;
    });
    masPaginasRef.current = { ...masPaginasRef.current, ...paginas };
    setMasChats((x) => [...x, ...nuevos]);
    setMasSinPedido((x) => new Set([...x, ...sinPedido]));
    setMasPaginas((x) => ({ ...x, ...paginas }));
    if (error && !nuevos.length) return { error };
    return { chats: nuevos, quedan: idsTiendas.some((id) => (masPaginasRef.current[id] ?? datos.paginas[id])?.hayMas) };
  }
  async function cargarMas() {
    setCargandoMas(true);
    setErrorMas(null);
    const r = await pedirPaginaAntigua();
    if ("error" in r) setErrorMas(r.error);
    setCargandoMas(false);
  }
  useEffect(() => {
    if (vista !== "todos") return;
    let cancelado = false;
    leerDelServidor("chatsSinPedido", idsTiendas)
      .then((r) => {
        if (!cancelado) setPedidos({ leidoEn: datos.leidoEn, sinPedido: new Set(r.sinPedido) });
      })
      .catch(() => {
        if (!cancelado) setPedidos(null);
      });
    return () => {
      cancelado = true;
    };
  }, [vista, idsTiendas, datos.leidoEn]);
  useEffect(() => {
    if (vista !== "noLeidos") return;
    let cancelado = false;
    leerDelServidor("chatsSinLeerIcomfly", idsTiendas)
      .then((r) => {
        if (!cancelado) setSinLeer(r);
      })
      .catch(() => {
        if (!cancelado) setSinLeer(null);
      });
    return () => {
      cancelado = true;
    };
  }, [vista, idsTiendas]);
  const buscandoPedidos = vista === "todos" && pedidos?.leidoEn !== datos.leidoEn;
  const todosConPedido = useMemo(() => {
    const primeros = new Set(datos.todos.map(llaveDeChat));
    const base = datos.todos.map((c) => (pedidos ? { ...c, sinPedido: pedidos.sinPedido.has(llaveDeChat(c)) } : c));
    const antiguos = masChats.filter((c) => !primeros.has(llaveDeChat(c))).map((c) => ({ ...c, sinPedido: masSinPedido.has(llaveDeChat(c)) }));
    return [...base, ...antiguos];
  }, [datos.todos, pedidos, masChats, masSinPedido]);
  const filtrados = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    return todosConPedido.filter((c) => {
      if (q && !sinTildes(c.nombre).includes(q) && !sinTildes(c.ultimo).includes(q)) return false;
      if (filtro === "sinPedido") return c.sinPedido === true;
      if (filtro === "conPedido") return pedidos !== null && c.sinPedido === false;
      if (filtro === "esperan") return c.minutos !== null || c.cuenta > 0 || c.ultimoDe === "cliente";
      return true;
    });
  }, [todosConPedido, busqueda, filtro, pedidos]);
  const chats = vista === "todos" ? filtrados.slice(0, visibles) : vista === "noLeidos" ? (sinLeer?.chats ?? []) : vista === "sinResponder" && conLeidos ? [...datos.sinResponder, ...datos.leidos] : datos[vista];
  const vistas: { id: Vista; texto: string; n: number }[] = [
    { id: "sinResponder", texto: "Sin responder", n: datos.sinResponder.length },
    { id: "botApagado", texto: "Bot desactivado", n: datos.botApagado.length },
    { id: "todos", texto: "Todos los chats", n: todosConPedido.length },
    { id: "noLeidos", texto: "No leídos en iComfly", n: sinLeer ? sinLeer.total : -1 },
  ];
  return (
    <section aria-label="Chats por atender" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Lista" className="flex flex-wrap gap-2">
          {vistas.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={vista === v.id}
              onClick={() => setVista(v.id)}
              className={`inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm font-medium ${anilloFoco} ${vista === v.id ? "border-foreground bg-foreground text-background" : "border-border-control bg-card hover:bg-muted"}`}
            >
              {v.texto}
              {v.n >= 0 && <span className="tabular-nums">{v.n}</span>}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>
            Leído: <FechaHora iso={datos.leidoEn} />
          </span>
          <button type="button" onClick={actualizar} disabled={actualizando} className={boton}>
            {actualizando ? "Actualizando…" : "Actualizar"}
          </button>
          {puedeEscribir && (
            <NuevaConversacionChat
              tiendas={tiendas}
              tiendaInicial={tiendaElegida}
              codigoPais={codigoPais}
              alIniciada={actualizar}
            />
          )}
        </div>
      </div>

      {datos.avisos.map((a) => (
        <p key={a} role="status" className="m-0 flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm">
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-warning" />
          {a}
        </p>
      ))}
      {vista === "botApagado" && <p className="m-0 text-xs text-muted-foreground">Salen los que se desactivaron desde este sistema: iComfly no informa los que se apagan en su panel.</p>}

      {vista === "sinResponder" && <CasillaLeidos marcada={conLeidos} n={datos.leidos.length} alCambiar={setConLeidos} />}
      {puedeEscribir && (
        <MarcarLeidosAtendidos
          key={vista}
          chats={(vista === "todos" ? todosConPedido.filter((c) => c.cuenta > 0) : vista === "noLeidos" ? (sinLeer?.chats ?? []) : datos[vista]).filter((c) => !c.leidoPor)}
          alTerminar={() => {
            if (vista === "noLeidos") void cargarSinLeer();
            actualizar();
          }}
          masAntiguos={vista === "todos" && hayMas ? pedirPaginaAntigua : undefined}
        />
      )}
      {vista === "noLeidos" && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <button type="button" onClick={() => void actualizarRespaldo()} disabled={actualizandoRespaldo !== null} aria-busy={actualizandoRespaldo !== null} className={boton}>
              {actualizandoRespaldo ?? "Actualizar ahora"}
            </button>
            {sinLeer && (
              <span role="status" className="text-xs text-muted-foreground">
                {sinLeer.total} chats sin leer en iComfly{sinLeer.chats.length < sinLeer.total ? ` (se muestran ${sinLeer.chats.length})` : ""}
              </span>
            )}
          </div>
          {sinLeer && idsTiendas.some((id) => !sinLeer.vueltas[id]) && (
            <p role="status" className="m-0 flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm">
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-warning" />
              Todavía no se ha terminado de recorrer todos los chats de {idsTiendas.filter((id) => !sinLeer.vueltas[id]).map((id) => tiendas.find((t) => t.id === id)?.nombre ?? "").join(", ")}: puede faltar algún chat antiguo sin leer. «Actualizar ahora» sigue el recorrido.
            </p>
          )}
          {errorRespaldo && (
            <p role="alert" className="m-0 text-sm text-destructive">
              {errorRespaldo}
            </p>
          )}
        </div>
      )}
      {vista === "todos" && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Qué chats ver" className="flex flex-wrap gap-2">
              {FILTROS_TODOS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={filtro === f.id}
                  onClick={() => {
                    setFiltro(f.id);
                    setVisibles(POR_TANDA);
                  }}
                  className={`inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm font-medium ${anilloFoco} ${filtro === f.id ? "border-foreground bg-foreground text-background" : "border-border-control bg-card text-foreground hover:bg-muted"}`}
                >
                  {f.texto}
                  {f.id === "sinPedido" && pedidos && <span className="tabular-nums">{todosConPedido.filter((c) => c.sinPedido).length}</span>}
                </button>
              ))}
            </div>
            <label className="flex min-w-56 flex-1 items-center gap-2 text-sm">
              <span className="sr-only">Buscar por nombre o mensaje</span>
              <input
                type="search"
                value={busqueda}
                onChange={(e) => {
                  setBusqueda(e.target.value);
                  setVisibles(POR_TANDA);
                }}
                placeholder="Buscar por nombre o mensaje"
                className={`${fieldClassSm} w-full`}
              />
            </label>
          </div>
          <p className="m-0 text-xs text-muted-foreground" role="status">
            {buscandoPedidos ? "Buscando el pedido de cada chat…" : `Mostrando ${todosConPedido.length} chats recientes de iComfly, atienda la IA, el equipo o nadie${hayMas ? "; hay más, más antiguos" : "; iComfly no entregó más"}${sinCursor ? " (dice que hay más pero no indicó desde dónde seguir)" : ""}. «Sin pedido» es un chat al que no se le encontró ningún pedido por su teléfono, por el pedido que nombra o por su nombre.`}
            {filtro !== "todos" && !buscandoPedidos && ` Mostrando ${filtrados.length}.`}
          </p>
        </div>
      )}
      <ChatsEnEspera
        chats={chats}
        etiqueta={vista === "noLeidos" ? "Chats sin leer en iComfly" : vista === "sinResponder" ? "Chats sin responder" : vista === "todos" ? "Todos los chats recientes" : "Chats con el bot desactivado"}
        vacio={vista === "noLeidos" ? (sinLeer ? "No hay chats sin leer en lo guardado." : "Buscando los chats sin leer…") : vista === "sinResponder" ? "No hay chats esperando respuesta." : vista === "todos" ? (filtro === "sinPedido" && buscandoPedidos ? "Buscando el pedido de cada chat…" : "No hay chats con ese filtro.") : "No hay chats con el bot desactivado desde el sistema."}
        variasTiendas={variasTiendas}
        puedeEscribir={puedeEscribir}
        alCerrar={actualizar}
        alAbierto={setAbierto}
      />
      {vista === "todos" && hayMas && (
        <div className="flex flex-col items-center gap-2">
          <button type="button" onClick={() => void cargarMas()} disabled={cargandoMas} aria-busy={cargandoMas} className={boton}>
            {cargandoMas ? "Cargando…" : "Cargar chats más antiguos de iComfly"}
          </button>
          {errorMas && (
            <p role="alert" className="m-0 text-sm text-destructive">
              {errorMas}
            </p>
          )}
        </div>
      )}
      {vista === "todos" && filtrados.length > visibles && (
        <button type="button" onClick={() => setVisibles((v) => v + POR_TANDA)} className={`${boton} self-center`}>
          Ver {Math.min(POR_TANDA, filtrados.length - visibles)} más ({filtrados.length - visibles} sin mostrar)
        </button>
      )}
    </section>
  );
}
