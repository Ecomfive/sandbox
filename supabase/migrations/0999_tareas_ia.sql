-- Tareas que la IA crea sola al leer un chat de WhatsApp (3 dic 2026, pedido de Jhokser). `tareas_dropshipper.origen` admite «ia» y cada conversación guarda
-- cuándo se leyó por última vez (para no pagar dos veces la misma lectura). Código: src/lib/crm/tareas-ia*.ts y /api/cron/tareas-ia. Se puede correr más de una vez.
-- Reversa: supabase/rollbacks/0999_rollback.sql

alter table tareas_dropshipper drop constraint if exists tareas_dropshipper_origen_check;
alter table tareas_dropshipper add constraint tareas_dropshipper_origen_check check (origen in ('manual', 'escalado', 'chat', 'llegada', 'alerta', 'alta', 'ia'));

alter table whatsapp_conversaciones add column if not exists tareas_ia_en timestamptz;
