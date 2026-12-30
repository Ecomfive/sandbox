/** El candidato y lo nuestro, uno al lado del otro, para decidir a la vista si es el mismo producto (Selección y Scraping de proveedores). */
export function DosFotos({ candidato, nuestro }: { candidato: { foto: string | null; nombre: string }; nuestro: { foto: string | null; nombre: string } }) {
  return (
    <div className="flex gap-3">
      <Foto {...candidato} titulo="El candidato" />
      <Foto {...nuestro} titulo="Lo nuestro" />
    </div>
  );
}

function Foto({ foto, titulo, nombre }: { foto: string | null; titulo: string; nombre: string }) {
  return (
    <figure className="m-0 flex min-w-0 flex-1 flex-col gap-1">
      <span className="text-[11px] font-semibold text-muted-foreground">{titulo}</span>
      {foto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={foto} alt="" className="h-36 w-full rounded-md border border-border bg-white object-contain" />
      ) : (
        <div className="flex h-36 w-full items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">Sin foto</div>
      )}
      <figcaption className="text-xs font-medium break-words">{nombre}</figcaption>
    </figure>
  );
}
