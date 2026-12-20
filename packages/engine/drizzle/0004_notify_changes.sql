-- One channel for the SSE endpoint. Payloads stay small: NOTIFY caps them at 8000 bytes, clients refetch the row.
CREATE FUNCTION notify_factory_change() RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify('factory_changes', json_build_object(
    'table', TG_TABLE_NAME,
    'op', TG_OP,
    'id', NEW.id,
    'status', CASE WHEN TG_TABLE_NAME IN ('tasks', 'runs') THEN to_jsonb(NEW)->>'status' END,
    'taskId', CASE WHEN TG_TABLE_NAME = 'runs' THEN (to_jsonb(NEW)->>'task_id')::int END,
    'runId', CASE WHEN TG_TABLE_NAME = 'run_events' THEN (to_jsonb(NEW)->>'run_id')::int END
  )::text);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER tasks_notify AFTER INSERT OR UPDATE ON tasks FOR EACH ROW EXECUTE FUNCTION notify_factory_change();
--> statement-breakpoint
CREATE TRIGGER runs_notify AFTER INSERT OR UPDATE ON runs FOR EACH ROW EXECUTE FUNCTION notify_factory_change();
--> statement-breakpoint
CREATE TRIGGER run_events_notify AFTER INSERT ON run_events FOR EACH ROW EXECUTE FUNCTION notify_factory_change();
