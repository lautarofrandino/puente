"use client";
import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

type SharedMemory = { id: string; author_id: string; title: string; summary: string; created_at: string };
type Member = { member_id: string; room_role: string; speaker_name: string | null };
type T = (en: string, es: string) => string;

export default function TeamMemory({ db, room, userId, recap, t }: {
  db: SupabaseClient; room: { id: string; name: string; owner_id: string }; userId: string; recap: string; t: T;
}) {
  const [items, setItems] = useState<SharedMemory[] | null>(null);
  const [members, setMembers] = useState<Member[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<"error" | "published" | "unavailable" | "">("");
  const refresh = useCallback(async () => {
    const [saved, people] = await Promise.all([
      db.from("puente_shared_memories").select("id,author_id,title,summary,created_at").eq("room_id", room.id).order("created_at", { ascending: false }).limit(25),
      db.rpc("puente_list_room_members", { p_room: room.id }),
    ]);
    return { saved, people };
  }, [db, room.id]);

  useEffect(() => {
    let active = true;
    void refresh().then(({ saved, people }) => {
      if (!active) return;
      if (saved.error || people.error) setNotice("unavailable");
      if (!saved.error) setItems(saved.data);
      if (!people.error) setMembers(people.data);
    });
    return () => { active = false; };
  }, [refresh]);

  async function run(action: () => PromiseLike<{ error: unknown }>, success: typeof notice = "") {
    setBusy(true);
    setNotice("");
    try {
      const result = await action();
      if (result.error) throw result.error;
      const { saved, people } = await refresh();
      if (saved.error || people.error) throw saved.error ?? people.error;
      setItems(saved.data);
      setMembers(people.data);
      setNotice(success);
    } catch { setNotice("error"); }
    finally { setBusy(false); }
  }

  return <section className="surface stack">
    <div className="section-title"><h3>{t("Shared team memory", "Memoria compartida del equipo")}</h3>
      {items !== null && <button className="quiet" disabled={busy} onClick={() => void run(async () => ({ error: null }))}>{t("Refresh", "Actualizar")}</button>}
    </div>
    <p className="muted">{t("Only current space members can read published summaries.", "Solo quienes integran el espacio pueden leer los resúmenes publicados.")}</p>
    {recap && items !== null && <div><button disabled={busy} onClick={() => {
      if (!window.confirm(t("Share this summary with every member of this space?", "¿Compartir el resumen con todo el espacio?"))) return;
      void run(() => db.from("puente_shared_memories").insert({
        room_id: room.id, title: room.name, summary: recap.slice(0, 6000),
      }), "published");
    }}>{t("Publish recap to team", "Publicar resumen al equipo")}</button></div>}
    {items?.length === 0 && <p className="muted">{t("No summaries have been shared yet.", "Todavía no se compartieron resúmenes.")}</p>}
    {items?.map((item) => <details key={item.id}>
      <summary>{item.title} · {new Date(item.created_at).toLocaleDateString()}</summary>
      <p className="whitespace-pre-wrap">{item.summary}</p>
      {item.author_id === userId && <button className="danger" disabled={busy} onClick={() => {
        if (window.confirm(t("Remove this shared summary?", "¿Retirar este resumen compartido?"))) {
          void run(() => db.from("puente_shared_memories").delete().eq("id", item.id));
        }
      }}>{t("Remove shared summary", "Retirar resumen compartido")}</button>}
    </details>)}
    {members !== null && <><hr /><h3>{t("Members", "Integrantes")}</h3>{members.map((member) => <div className="actions" key={member.member_id}>
      <span>{member.member_id === userId ? t("You", "Vos") : member.speaker_name || t("Member", "Integrante")}{member.room_role === "owner" ? ` · ${t("Owner", "Propietario")}` : ""}</span>
      {room.owner_id === userId && member.member_id !== userId && <button className="quiet" disabled={busy} onClick={() => {
        if (window.confirm(t("Remove this member's access?", "¿Retirar el acceso de este integrante?"))) {
          void run(() => db.rpc("puente_remove_room_member", { p_room: room.id, p_member: member.member_id }));
        }
      }}>{t("Remove access", "Retirar acceso")}</button>}
    </div>)}</>}
    {notice && <p role="status" className="notice">{notice === "published" ? t("Summary shared.", "Resumen compartido.")
      : notice === "unavailable" ? t("Shared memory or member management is unavailable. Check the staging migration.", "La memoria compartida o la gestión de integrantes no está disponible. Revisá la migración de staging.")
      : t("Could not complete the operation.", "No se pudo completar la operación.")}</p>}
  </section>;
}
