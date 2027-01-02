import { Fragment } from "react";
import { Columnas } from "@/components/desempeno/graficas";
import { Barra, Cifras, Lista, Nota, Tarjeta, dolares, entero, pct, unaLista } from "@/components/desempeno/piezas";
import { TONOS } from "@/components/desempeno/tonos";
import { diaCorto, mesAnterior, mesCorto, nombreMes, partePct } from "@/lib/desempeno/proveeduria";
import { cargarGanancias, cargarUtilidad, type PaisProveeduria, type UtilidadMes } from "../datos-proveeduria";
import { MarcoProveeduria } from "../marco";
import { prepararProveeduria, type Busqueda } from "../preparar";

export const metadata = { title: "Dinero · Proveeduría" };
export const dynamic = "force-dynamic";

/** De la ganancia que pagó Dropi a la utilidad, paso a paso. */
function Cascada({ m }: { m: UtilidadMes }) {
  const pasos = [
    { titulo: "Costo del producto", valor: m.coste },
    { titulo: "Descuentos de Dropi", valor: m.descuentos },
    { titulo: "Comisión B280", valor: m.comision },
  ].filter((p) => p.valor !== 0);
  const fila = (titulo: string, texto: string, inicio: number, valor: number, color: string) => (
    <li key={titulo} className="grid grid-cols-[minmax(0,1fr)_110px] items-center gap-x-2.5 gap-y-1 py-1.5 text-[13px] sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_110px]">
      <span>{titulo}</span>
      <span className="max-sm:col-span-2 max-sm:row-start-2">
        <Barra inicio={inicio / m.ganancia} valor={valor / m.ganancia} color={color} />
      </span>
      <b className="text-right font-semibold tabular-nums">{texto}</b>
    </li>
  );
  return (
    <ul className="m-0 list-none p-0">
      {fila("Ganancia que pagó Dropi", dolares(m.ganancia), 0, m.ganancia, TONOS.fuerte)}
      {pasos.map((p, i) => fila(p.titulo, dolares(-p.valor), m.ganancia - pasos.slice(0, i + 1).reduce((t, x) => t + x.valor, 0), p.valor, TONOS.suave))}
      {fila("Utilidad", dolares(m.utilidad), 0, Math.max(0, m.utilidad), TONOS.fuerte)}
    </ul>
  );
}

function UtilidadPais({ p, meses }: { p: PaisProveeduria; meses: UtilidadMes[] }) {
  const u = meses.at(-1)!;
  const N = nombreMes(u.mes);
  return (
    <>
      <Cifras
        cifras={[
          { titulo: `Utilidad, ${N}`, valor: dolares(u.utilidad), detalle: `${p.nombre}, último mes completo con costos` },
          { titulo: "Margen", valor: pct(partePct(u.utilidad, u.ganancia)), detalle: "de la ganancia que pagó Dropi" },
          { titulo: "Órdenes entregadas", valor: entero(u.ordenes), detalle: `de los pedidos de ${N}` },
          { titulo: "Utilidad por orden", valor: u.ordenes ? dolares(u.utilidad / u.ordenes, 2) : "—", detalle: "antes de gastos fijos" },
        ]}
      />
      <div className="grid gap-3.5 min-[860px]:grid-cols-2">
        <Tarjeta titulo="De la ganancia a la utilidad" nota={`${p.nombre}, ${N}`}>
          <Cascada m={u} />
        </Tarjeta>
        <Tarjeta titulo="Utilidad por mes" nota={p.nombre}>
          <Columnas
            etiqueta={`Utilidad por mes en ${p.nombre}`}
            centrado
            datos={meses.slice(-8).map((m) => ({ valores: [m.utilidad], encima: `${dolares(m.utilidad / 1000)}k`, texto: `${nombreMes(m.mes)}: ${dolares(m.utilidad)}` }))}
            eje={meses.slice(-8).map((m) => mesCorto(m.mes))}
          />
        </Tarjeta>
      </div>
    </>
  );
}

/** Desempeño › Proveeduría › Dinero: ¿cuánto queda? */
export default async function DineroProveeduriaPage({ searchParams }: { searchParams: Busqueda }) {
  const { supabase, paises, marco } = await prepararProveeduria(searchParams);
  const pregunta = "¿Cuánto queda?";
  if (!paises.length) return <MarcoProveeduria pregunta={pregunta} {...marco}>{null}</MarcoProveeduria>;
  const [ganancias, utilidades] = await Promise.all([cargarGanancias(supabase), Promise.all(paises.map(async (p) => ({ p, u: await cargarUtilidad(p.id, supabase).catch(() => null) })))]);
  const corte = paises.map((p) => p.ventas.corte).sort().at(-1)!;
  // El mes en curso sale en la gráfica, pero la cifra es del último completo.
  const ultimo = mesAnterior(corte.slice(0, 7), Number(corte.slice(8, 10)) >= 28 ? 0 : 1);
  const seis = Array.from({ length: 6 }, (_, i) => mesAnterior(ultimo, 5 - i));
  const de = (id: string, m: string) => ganancias.get(id)?.[m] ?? 0;
  const maximo = Math.max(1, ...paises.flatMap((p) => seis.map((m) => de(p.id, m)))) * 1.05;
  const falta = utilidades.flatMap(({ p, u }) => {
    if (!u) return [{ clave: p.codigo, titulo: `${p.nombre}: costo por orden`, detalle: "Los costos de compra existen; falta cruzarlos con cada orden entregada." }];
    if (u.hasta.slice(0, 7) < corte.slice(0, 7)) return [{ clave: p.codigo, titulo: `${p.nombre}: costos después del ${diaCorto(u.hasta)}`, detalle: "El Excel diario con los costos dejó de cargarse ese día." }];
    return [];
  });
  const notas = [
    paises.some((p) => p.codigo !== "PA") && "Colones y pesos pasados a dólares con la tasa promedio del mes; antes de octubre de 2026, con la primera tasa registrada.",
    paises.some((p) => p.codigo === "MX") && "México incluye Droplatam.",
    paises.some((p) => p.codigo === "CR") && "En Costa Rica falta lo que pagan Drop, Effi y Dunamixfy.",
  ].filter(Boolean);

  return (
    <MarcoProveeduria pregunta={pregunta} {...marco}>
      <Tarjeta titulo="Ganancia que pagó Dropi" nota={`En dólares${paises.length > 1 ? ", misma escala" : ""}`}>
        {ganancias.size ? (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-5">
            {paises.map((p) => (
              <div key={p.codigo} className="min-w-0">
                <b className="font-semibold">{p.nombre}</b>{" "}
                <span className="text-[13px] text-muted-foreground">
                  {dolares(de(p.id, ultimo))} en {nombreMes(ultimo)}
                </span>
                <Columnas
                  alto={120}
                  maximo={maximo}
                  etiqueta={`Ganancia por mes en ${p.nombre}`}
                  datos={seis.map((m) => ({ valores: [de(p.id, m)], texto: `${p.nombre}, ${nombreMes(m)}: ${dolares(de(p.id, m))}` }))}
                  eje={[mesCorto(seis[0]), mesCorto(ultimo)]}
                />
              </div>
            ))}
          </div>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">No se pudo leer la ganancia de Finanzas. Vuelve a cargar la página.</p>
        )}
        {notas.length > 0 && <Nota>{notas.join(" ")}</Nota>}
      </Tarjeta>
      {utilidades.map(({ p, u }) => (
        <Fragment key={p.codigo}>{u && <UtilidadPais p={p} meses={u.meses} />}</Fragment>
      ))}
      {falta.length > 0 && (
        <Tarjeta titulo="Qué falta para ver la utilidad completa" nota={unaLista(falta.map((f) => f.titulo.split(":")[0]))} sinMargen>
          <Lista items={falta} vacio="" />
        </Tarjeta>
      )}
    </MarcoProveeduria>
  );
}
