import { createClient } from "@supabase/supabase-js";
const s = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const nums = ["151144","CS23827","151103","151229","46459","2605","46213","3454","CS23787","3391","46317","150570"];
const { data, error } = await s.from("mon_despachos").select("item_id, numero_pedido, nombre, courier, fecha_despacho, estado, reprogramado_para, motivo_devolver, comentario, archivado_en, origen, tablero_id, tienda_texto, retiro_recibido").eq("clase","ciudad").gte("fecha_despacho","2026-12-20").limit(5000).or(nums.map(n=>`numero_pedido.ilike.*${n}*`).join(","));
if (error) { console.log(error.message); process.exit(); }
for (const n of nums) {
  const fs = (data??[]).filter((r:any)=> String(r.numero_pedido??"").includes(n));
  console.log("==", n, fs.length);
  for (const r of fs as any[]) console.log("  ", r.item_id, r.numero_pedido, r.courier, r.fecha_despacho, r.estado, "para:", r.reprogramado_para, "mot:", r.motivo_devolver, "arch:", r.archivado_en?.slice(0,16), r.origen, "| com:", String(r.comentario??"").slice(0,60));
}
