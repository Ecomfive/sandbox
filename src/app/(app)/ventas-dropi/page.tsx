import { redirect } from "next/navigation";
import { Columnas } from "@/components/desempeno/graficas";
import { BarraConPct, Cambio, Cifras, Enlace, Lista, Nota, Tabla, Tarjeta, dolares, entero, pct } from "@/components/desempeno/piezas";
import {
  alPasoActual, alertasProveeduria, compararMes, entregaPct, mesAnterior, mesCorto, metaVigente, nombreMes, partePct, porReponer, resumirDropshippers, resumirInventario, sumarUnidades,
} from "@/lib/desempeno/proveeduria";
import { CampoMeta } from "./campo-meta";
import { cargarDropshippers, cargarEntregas, cargarGanancias, cargarMetas, conEnCamino } from "./datos-proveeduria";
import { MarcoProveeduria, mesDeLaPagina, parametro, rutaProveeduria } from "./marco";
import { prepararProveeduria, type Busqueda } from "./preparar";

export const metadata = { title: "Proveeduría" };
export const dynamic = "force-dynamic";

/**
 * Desempeño › Proveeduría › Resumen (1 ene 2027, pedido de Hernán; prototipo aprobado): ¿vamos bien? Las cuatro cifras, lo que pide una decisión, cada país
 * contra su meta y las netas por mes. Antes esta ruta era «Ventas Proveeduría»; ese tablero, producto por producto, quedó en Ventas › Ver detalle por producto.
 * La ruta y el módulo de permisos siguen siendo `ventas-dropi`.
 */
export default async function ResumenProveeduriaPage({ searchParams }: { searchParams: Busqueda }) {
  // Los enlaces viejos a una plataforma (`?ver=drop`) llevan al detalle.
  const ver = parametro(await searchParams, "ver");
  if (ver) redirect(`/ventas-dropi/ventas/detalle?ver=${encodeURIComponent(ver)}`);
  const { usuario, sp, supabase, verCostos, paises, marco } = await prepararProveeduria(searchParams);
  if (!paises.length) return <MarcoProveeduria pregunta="¿Vamos bien?" {...marco}>{null}</MarcoProveeduria>;

  const { mes, meses, corte } = mesDeLaPagina(sp, paises);
  const previo = mesAnterior(mes);
  const [ganancias, metas, detalle] = await Promise.all([
    cargarGanancias(supabase),
    cargarMetas(supabase, paises.map((p) => p.id)),
    Promise.all(
      paises.map(async (p) => {
        const [entregas, ds, productos] = await Promise.all([cargarEntregas(supabase, p.id, mes), cargarDropshippers(supabase, p.id), conEnCamino(supabase, usuario, p)]);
        return { p, entregas, dropshippers: ds ? resumirDropshippers(ds.filas, ds.nombres, mes) : null, productos, comparacion: compararMes(p.ventas.serie, mes, p.ventas.corte) };
      }),
    ),
  ]);

  const actual = sumarUnidades(detalle.map((d) => d.comparacion.actual));
  const antes = sumarUnidades(detalle.map((d) => d.comparacion.anterior));
  const enCurso = detalle.some((d) => d.comparacion.enCurso);
  const hasta = Math.max(...detalle.map((d) => d.comparacion.hasta));
  const gan = (id: string, m: string) => ganancias.get(id)?.[m] ?? 0;
  const g = paises.reduce((t, p) => t + gan(p.id, mes), 0);
  const gAntes = paises.reduce((t, p) => t + gan(p.id, previo), 0);
  const entregas = detalle.map((d) => d.entregas).filter((e) => e !== null);
  const inventario = resumirInventario(paises.flatMap((p) => p.ventas.productos));
  const lenta = inventario.plata.lento + inventario.plata.quieto;
  // Las alertas de inventario son de hoy; las demás, del mes que se mira.
  const alertas = alertasProveeduria(
    detalle.map((d) => ({ codigo: d.p.codigo, comparacion: d.comparacion, entregas: d.entregas, reponer: porReponer(d.productos), dropshippers: d.dropshippers })),
    mes,
  );
  const puedeEditar = !usuario.modulosSoloLectura.includes("ventas-dropi") && metas.listas;
  const doce = Array.from({ length: 12 }, (_, i) => mesAnterior(mes, 11 - i));
  const maximo = Math.max(...paises.flatMap((p) => doce.map((m) => p.ventas.serie.meses[m]?.netas ?? 0))) * 1.05;
  const frente = enCurso ? `frente a los mismos días de ${nombreMes(previo)}` : `frente a ${nombreMes(previo)}`;

  return (
    <MarcoProveeduria pregunta="¿Vamos bien?" {...marco} mes={{ mes, meses }}>
      <Cifras
        cifras={[
          { titulo: `Unidades netas, ${nombreMes(mes)}${enCurso ? ` (1 al ${hasta})` : ""}`, valor: entero(actual.netas), detalle: <><Cambio actual={actual.netas} antes={antes.netas} /> {frente}</> },
          {
            titulo: "Ganancia que pagó Dropi",
            valor: ganancias.size ? dolares(g) : "—",
            detalle: enCurso ? `en lo que va del mes; ${dolares(gAntes)} en todo ${nombreMes(previo)}` : <><Cambio actual={g} antes={gAntes} /> frente a {nombreMes(previo)}</>,
          },
          { titulo: "Se entrega", valor: pct(entregaPct(entregas)), detalle: `de los pedidos de ${nombreMes(previo)} terminados` },
          verCostos
            ? { titulo: "Plata en stock lento", valor: dolares(lenta), detalle: "hoy, sin ventas o para más de 180 días" }
            : { titulo: "Unidades en stock lento", valor: entero(inventario.unidades.lento + inventario.unidades.quieto), detalle: "hoy, sin ventas o para más de 180 días" },
        ]}
      />
      <Tarjeta titulo="Lo que pide tu decisión" nota={alertas.length ? `${alertas.length} ${alertas.length === 1 ? "alerta" : "alertas"}` : undefined} sinMargen>
        <Lista
          vacio="Nada se salió de lo normal."
          items={alertas.map((a, i) => ({
            clave: `${a.tipo}-${a.pais}-${i}`,
            titulo: a.titulo,
            detalle: a.detalle,
            enlace: a.ir ? <Enlace href={rutaProveeduria(a.ir.pestana, { pais: a.pais, mes: parametro(sp, "mes") })}>{a.ir.texto}</Enlace> : undefined,
          }))}
        />
      </Tarjeta>
      <Tarjeta titulo="Cada país contra su meta" nota={`Unidades netas de ${nombreMes(mes)}`} sinMargen>
        <Tabla
          etiqueta="Cada país contra su meta"
          vacio="Sin países que mostrar."
          columnas={[{ titulo: "País" }, { titulo: "Netas", derecha: true }, { titulo: "Cambio", derecha: true }, { titulo: "Meta del mes", derecha: true }, { titulo: "Avance" }, { titulo: "Se entrega", derecha: true }, { titulo: "Ganancia", derecha: true }]}
          filas={detalle.map(({ p, comparacion: c, entregas: e }) => {
            const meta = metaVigente(metas.porPais.get(p.id) ?? [], mes);
            const paso = alPasoActual(c, mes);
            return {
              clave: p.codigo,
              celdas: [
                p.nombre,
                entero(c.actual.netas),
                <Cambio key="c" actual={c.actual.netas} antes={c.anterior.netas} />,
                <CampoMeta key={`${p.codigo}-${mes}-${meta?.netas ?? ""}`} pais={p.codigo} nombre={p.nombre} mes={mes} netas={meta?.netas ?? null} editable={puedeEditar} />,
                meta ? (
                  <span key="a" className="block">
                    <BarraConPct valor={c.actual.netas / meta.netas} texto={pct(partePct(Math.max(0, c.actual.netas), meta.netas))} />
                    {paso !== null && <span className="text-xs text-muted-foreground">a este paso, {entero(paso)}</span>}
                  </span>
                ) : (
                  <span key="a" className="text-muted-foreground">Sin meta</span>
                ),
                pct(e ? entregaPct([e]) : null),
                ganancias.size ? dolares(gan(p.id, mes)) : "—",
              ],
            };
          })}
        />
        <Nota enTabla>
          {metas.listas
            ? puedeEditar
              ? "Escribe la meta y pulsa Enter. Vale desde ese mes y sigue en los siguientes hasta que pongas otra."
              : "La meta la pone quien puede modificar Proveeduría."
            : "Las metas se podrán escribir cuando se corra en Supabase la migración 1280."}
        </Nota>
      </Tarjeta>
      <Tarjeta titulo="Unidades netas por mes" nota={paises.length > 1 ? "Misma escala en todos los países" : undefined}>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-5">
          {paises.map((p) => (
            <div key={p.codigo} className="min-w-0">
              <b className="font-semibold">{p.nombre}</b>{" "}
              <span className="text-[13px] text-muted-foreground">
                {entero(p.ventas.serie.meses[mes]?.netas ?? 0)} en {nombreMes(mes)}
              </span>
              <Columnas
                alto={120}
                maximo={maximo}
                etiqueta={`Unidades netas por mes en ${p.nombre}`}
                eje={[mesCorto(doce[0]), mesCorto(mes)]}
                datos={doce.map((m) => {
                  const u = p.ventas.serie.meses[m];
                  return { valores: [u?.netas ?? 0], texto: `${p.nombre}, ${nombreMes(m)}: ${u ? `${entero(u.netas)} netas de ${entero(u.pedidas)} pedidas${m === corte.slice(0, 7) && enCurso ? ", mes en curso" : ""}` : "sin ventas"}` };
                })}
              />
            </div>
          ))}
        </div>
      </Tarjeta>
    </MarcoProveeduria>
  );
}
