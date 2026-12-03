-- Reversa de 0999_tareas_ia.sql: las tareas creadas por la IA pasan a ser «chat» antes de quitar «ia» de la lista.
update tareas_dropshipper set origen = 'chat' where origen = 'ia';
alter table tareas_dropshipper drop constraint if exists tareas_dropshipper_origen_check;
alter table tareas_dropshipper add constraint tareas_dropshipper_origen_check check (origen in ('manual', 'escalado', 'chat', 'llegada', 'alerta', 'alta'));
alter table whatsapp_conversaciones drop column if exists tareas_ia_en;
