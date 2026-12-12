import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

export type Member = { user_id: string; display_name: string | null };
export type Task = {
  id: string;
  body: string;
  kind: "idea" | "task";
  done: boolean;
  in_progress: boolean;
  author_id: string | null;
  assigned_to: string | null;
  due_on: string | null;
  message_id: string | null;
  is_decision: boolean;
};
type Source = { id: string; body: string };
type Props = {
  db: SupabaseClient;
  room: string;
  user: string;
  language: string;
  members: Member[];
  tasks: Task[];
  ideas: boolean;
  source?: Source;
  busy: boolean;
  paused: boolean;
  clear: () => void;
  refresh: () => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
  t: (en: string, es: string) => string;
  ai: <T>(operation: string, payload: object, signal?: AbortSignal) => Promise<T>;
};

export default function ProjectBoard({
  db,
  room,
  user,
  language,
  members,
  tasks,
  ideas,
  source,
  busy: saving,
  paused,
  clear,
  refresh,
  run,
  t,
  ai,
}: Props) {
  const busy = saving || paused;
  const [draft, setDraft] = useState("");
  const [decision, setDecision] = useState(false);
  const [editing, setEditing] = useState("");
  const [body, setBody] = useState("");
  const [quote, setQuote] = useState<Source>();
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const translate = useRef(ai);
  translate.current = ai;
  const rows = tasks.filter((item) => ideas === (item.kind === "idea"));
  const batch = JSON.stringify(
    rows
      .filter((row) => !translations[row.id + row.body])
      .slice(0, 8)
      .map(({ id, body }) => ({ id, body })),
  );
  useEffect(() => {
    if (paused || failed || batch === "[]") return;
    const controller = new AbortController();
    const items: Source[] = JSON.parse(batch);
    void translate
      .current<{ translations: { id: string; text: string }[] }>(
        "room_translate",
        { room, language, board: true, ids: items.map((item) => item.id) },
        controller.signal,
      )
      .then((result) => {
        if (controller.signal.aborted) return;
        const values: Record<string, string> = {};
        for (const item of items) {
          const text = result.translations.find((row) => row.id === item.id)?.text;
          if (!text) throw Error();
          values[item.id + item.body] = text;
        }
        setTranslations((old) => ({ ...old, ...values }));
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [batch, failed, room, language, paused]);
  const label = (id: string | null) =>
    id === user
      ? t("You", "Vos")
      : members.find((m) => m.user_id === id)?.display_name ||
        (id ? t("Member ", "Integrante ") + id.slice(0, 6) : t("Unknown author", "Autor desconocido"));
  const errorText = t(
    "Could not save. Check access and retry.",
    "No se pudo guardar. Revisá el acceso y reintentá.",
  );
  async function add(text: string, idea: boolean, message_id: string | null) {
    const result = await db
      .from("puente_room_tasks")
      .insert({
        room_id: room,
        kind: idea ? "idea" : "task",
        body: text,
        is_decision: idea && decision,
        message_id,
      });
    if (result.error) throw Error(errorText);
    await refresh();
  }
  function update(row: Task, patch: Partial<Task>) {
    if (busy) return;
    void run(async () => {
      const result = await db
        .from("puente_room_tasks")
        .update(patch)
        .eq("room_id", room)
        .eq("id", row.id)
        .select("id")
        .single();
      if (result.error) throw Error(errorText);
      setEditing("");
      await refresh();
    });
  }
  return (
    <section className="surface stack project-board">
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy || !draft.trim()) return;
          void run(async () => {
            await add(draft.trim(), ideas, source?.id ?? null);
            setDraft("");
            setDecision(false);
            clear();
          });
        }}
      >
        {source && (
          <blockquote>
            {source.body}{" "}
            <button type="button" onClick={clear}>
              {t("Unlink", "Desvincular")}
            </button>
          </blockquote>
        )}
        <label>
          {ideas ? t("New idea", "Nueva idea") : t("New task", "Nueva tarea")}
          <input
            required
            maxLength={240}
            disabled={busy}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
        </label>
        <div className="actions">
          {ideas && (
            <label className="check">
              <input type="checkbox" disabled={busy} checked={decision} onChange={(e) => setDecision(e.target.checked)} />
              {t("Record a decision", "Registrar una decisión")}
            </label>
          )}
          <button className="primary" disabled={busy || !draft.trim()}>
            {ideas ? t("Share", "Compartir") : t("Create task", "Crear tarea")}
          </button>
        </div>
      </form>
      {paused ? (
        <small role="status">{t("Board paused until access is verified.", "Tablero en pausa hasta verificar el acceso.")}</small>
      ) : failed ? (
        <button onClick={() => setFailed(false)}>{t("Retry translation", "Reintentar traducción")}</button>
      ) : (
        batch !== "[]" && <small role="status">{t("Translating…", "Traduciendo…")}</small>
      )}
      {rows.map((row) => (
        <article key={row.id} className="stack">
          <small>
            {row.is_decision ? t("Decision · ", "Decisión · ") : ""}
            {label(row.author_id)}
          </small>
          <p>{translations[row.id + row.body] || row.body}</p>
          {translations[row.id + row.body] && translations[row.id + row.body] !== row.body && (
            <details>
              <summary>Original</summary>
              {row.body}
            </details>
          )}
          {row.message_id && (
            <div>
              <button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const result = await db
                      .from("puente_room_messages")
                      .select("id,body")
                      .eq("room_id", room)
                      .eq("id", row.message_id)
                      .single();
                    if (!result.data) throw Error(t("Source unavailable", "Fuente no disponible"));
                    setQuote(result.data);
                  })
                }
              >
                {t("Source message", "Mensaje de origen")}
              </button>
              {quote?.id === row.message_id && <blockquote>{quote.body}</blockquote>}
            </div>
          )}
          {editing === row.id ? (
            <form
              className="actions"
              onSubmit={(e) => {
                e.preventDefault();
                update(row, { body: body.trim() });
              }}
            >
              <input
                aria-label="Original"
                disabled={busy}
                maxLength={240}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
              <button disabled={busy || !body.trim()}>{t("Save", "Guardar")}</button>
              <button type="button" onClick={() => setEditing("")}>
                {t("Cancel", "Cancelar")}
              </button>
            </form>
          ) : (
            <div className="actions">
              {row.author_id === user && (
                <button
                  disabled={busy}
                  onClick={() => {
                    setEditing(row.id);
                    setBody(row.body);
                  }}
                >
                  {t("Edit original", "Editar original")}
                </button>
              )}
              {ideas && (
                <button disabled={busy} onClick={() => void run(() => add(row.body, false, row.message_id))}>
                  {t("Create task from idea", "Crear tarea desde la idea")}
                </button>
              )}
            </div>
          )}
          {!ideas && (
            <div className="project-fields">
              <label>
                {t("Owner", "Responsable")}
                <select
                  disabled={busy}
                  value={row.assigned_to ?? ""}
                  onChange={(e) => update(row, { assigned_to: e.target.value || null })}
                >
                  <option value="">{t("Unassigned", "Sin asignar")}</option>
                  {row.assigned_to && !members.some((m) => m.user_id === row.assigned_to) && (
                    <option value={row.assigned_to}>{t("Former member", "Exintegrante")}</option>
                  )}
                  {members.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {label(m.user_id)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("Status", "Estado")}
                <select
                  disabled={busy}
                  value={row.done ? "done" : row.in_progress ? "active" : "open"}
                  onChange={(e) =>
                    update(row, { done: e.target.value === "done", in_progress: e.target.value === "active" })
                  }
                >
                  <option value="open">{t("Pending", "Pendiente")}</option>
                  <option value="active">{t("In progress", "En curso")}</option>
                  <option value="done">{t("Completed", "Completada")}</option>
                </select>
              </label>
              <label>
                {t("Due", "Vencimiento")}
                <input
                  disabled={busy}
                  type="date"
                  value={row.due_on ?? ""}
                  onChange={(e) => update(row, { due_on: e.target.value || null })}
                />
              </label>
            </div>
          )}
        </article>
      ))}
    </section>
  );
}
