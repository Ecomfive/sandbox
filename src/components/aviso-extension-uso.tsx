/**
 * Franja roja arriba de toda la app para quien tiene que tener la extensión «Ecomfive · Uso» y no la tiene o la tiene vieja (2 ene 2027, pedido de Jhokser): desde la 0.3.0 la
 * extensión mide también el tiempo en iComfly, que entra en Rendimiento y en la Jornada, y hace falta que todas las asesoras la tengan. No se puede cerrar: se quita sola cuando
 * la extensión avisa su versión nueva (`uso_externo_extensiones`, `avisoExtensionUso`). Es de servidor: no lleva JavaScript.
 */
export function AvisoExtensionUso({ estado, version }: { estado: "sin" | "vieja"; version: string }) {
  return (
    <div role="alert" className="bg-destructive px-4 py-2.5 text-sm text-background">
      <p className="m-0 font-semibold">
        {estado === "sin" ? "Falta instalar la extensión «Ecomfive · Uso»" : "Hay que actualizar la extensión «Ecomfive · Uso»"}: es obligatoria para todas las asesoras (versión {version}).
      </p>
      <p className="m-0 mt-0.5">
        Mide el tiempo que trabajas en iComfly para que cuente en Rendimiento y en tu Jornada. No lee las páginas ni guarda pedidos o clientes. Es distinta de «Ecomfive · Dropi»: hay que tener las dos, cada una en su carpeta.{" "}
        <a href="/extensiones/ecomfive-uso.zip" download className="font-semibold underline underline-offset-2">
          Descargar la extensión
        </a>
      </p>
      <details className="mt-1">
        <summary className="cursor-pointer font-semibold">Cómo {estado === "sin" ? "instalarla" : "actualizarla"}</summary>
        <ol className="m-0 mt-1 list-decimal pl-5">
          <li>Descarga el archivo y extráelo: queda una carpeta «ecomfive-uso» (si dentro ves otra igual, entra hasta la que tiene el archivo manifest.json).</li>
          <li>En Chrome abre chrome://extensions y activa «Modo de desarrollador».</li>
          {estado === "vieja" && <li>Si ya tenías «Ecomfive · Uso», quita solo esa (botón «Quitar» de su tarjeta; nunca la de «Ecomfive · Dropi») antes de cargar la nueva.</li>}
          <li>Pulsa «Cargar descomprimida» y elige la carpeta «ecomfive-uso», la que tiene dentro manifest.json (no una subcarpeta).</li>
          <li>Vuelve a abrir el sistema: este aviso se quita solo en cuanto la extensión avise su versión.</li>
        </ol>
      </details>
    </div>
  );
}
