-- Reversa de 0373 («Entregado» en Shopify solo). Lo ya marcado en Shopify queda marcado: solo se quitan las columnas de control.
drop index if exists ven_ordenes_por_marcar_entregado;
alter table ven_ordenes drop column if exists shopify_entregado_intento_en;
alter table ven_ordenes drop column if exists shopify_entregado_motivo;
alter table ven_ordenes drop column if exists shopify_entregado_en;
notify pgrst, 'reload schema';
