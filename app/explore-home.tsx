"use client";

import { useState } from "react";
import { ArrowRight, CalendarDays, Headphones, Import, Library, Lightbulb } from "lucide-react";
import { emptyEvent, groupEvents, type EventInfo } from "../lib/explore";
import type { Session } from "../lib/languages";

export default function ExploreHome({sessions, t, begin, open, recover, discard}: {
  sessions: Session[]; t: (en:string, es:string) => string;
  begin: (mode:"mic"|"text", event:EventInfo) => void;
  open: (session: Session) => void; recover?: () => void; discard: () => void;
}) {
  const [section, setSection] = useState<"events"|"sessions"|"learning"|null>(null);
  const [event, setEvent] = useState(emptyEvent);
  const [search, setSearch] = useState("");
  const items = sessions.filter(s => s.kind === "event" || !s.kind);
  const groups = groupEvents(items);
  const filtered = items.filter(s => [s.notes?.title, s.notes?.explore?.event.name, s.notes?.explore?.personal, s.source, s.translation, ...(s.notes?.keyPoints ?? [])]
    .some(text => text?.toLowerCase().includes(search.toLowerCase().trim())));
  const learning = filtered.filter(s => s.notes?.keyPoints?.length);
  const row = (item: Session) => <button key={item.id} className="explore-record" onClick={() => open(item)}>
    <span>{item.notes?.explore?.listening?.pending && t("Draft · ","Borrador · ")}{item.notes?.title || item.notes?.explore?.event.name || t("Session","Sesión")}
      <small>{new Date(item.created_at).toLocaleString(t("en","es"))}</small></span><ArrowRight size={17}/>
  </button>;
  return <section className="explore-home stack">
    <h1>{t("Explore","Explorar")}</h1>
    {recover && <div className="notice stack"><strong>{t("Unfinished listening session","Sesión de escucha sin finalizar")}</strong>
      <div className="actions"><button onClick={recover}>{t("Review draft","Revisar borrador")}</button><button onClick={discard}>{t("Remove local copy","Eliminar copia local")}</button></div></div>}
    <button className="explore-start" onClick={() => begin("mic",emptyEvent)}>
      <Headphones size={32}/><span>{t("Start listening","Comenzar a escuchar")}<small>{t("Translated captions and audio for classes and talks","Subtítulos y audio traducidos para clases y conferencias")}</small></span><ArrowRight/>
    </button>
    <div className="explore-options">{([
      ["events", CalendarDays, t("Events","Eventos")], ["import", Import, t("Import","Importar")],
      ["sessions",Library,t("My sessions","Mis sesiones")], ["learning",Lightbulb,t("Takeaways","Aprendizajes")],
    ] as const).map(([id, Icon, label]) => <button key={id} aria-expanded={id === "import" ? undefined : section === id}
      onClick={() => { setSearch(""); if (id === "import") begin("text",emptyEvent); else setSection(section === id ? null : id); }}>
      <Icon size={21}/>{label}</button>)}</div>
    {section === "events" && <div className="stack">
      <form className="stack surface" onSubmit={e => {e.preventDefault(); if (event.name.trim()) begin("mic",{...event,name:event.name.trim()});}}>
        <label>{t("Event or course","Evento o curso")}<input required maxLength={100} value={event.name} onChange={e => setEvent({...event,name:e.target.value})}/></label>
        <label>{t("Date","Fecha")}<input type="date" value={event.date} onChange={e => setEvent({...event,date:e.target.value})}/></label>
        <small>{t("The event is created when you save its first session.","El evento se crea al guardar la primera sesión.")}</small>
        <button disabled={!event.name.trim()}>{t("Start a session","Iniciar una sesión")}</button>
      </form>
      {groups.map(({event,sessions}) => <section key={JSON.stringify(event)} className="stack surface">
        <h3>{event.name} {event.date && <small> · {event.date}</small>}</h3>
        <div className="actions"><button onClick={() => begin("mic",event)}>{t("New talk","Nueva charla")}</button><button onClick={() => begin("text",event)}>{t("Import","Importar")}</button></div>
        {sessions.map(row)}
      </section>)}
    </div>}
    {(section === "sessions" || section === "learning") && <div className="stack">
      <input type="search" placeholder={t("Search sessions","Buscar sesiones")} aria-label={t("Search sessions","Buscar sesiones")} value={search} onChange={e => setSearch(e.target.value)}/>
      {section === "sessions" ? filtered.length ? filtered.map(row) : <p>{t("No sessions found.","No se encontraron sesiones.")}</p>
        : learning.length ? learning.map(item => <section className="surface" key={item.id}>{row(item)}<ul>{item.notes?.keyPoints?.map((point,i) => <li key={i}>{point}</li>)}</ul></section>)
        : <p>{t("Key points from saved summaries appear here.","Acá aparecerán los aprendizajes de tus resúmenes guardados.")}</p>}
    </div>}
  </section>;
}
