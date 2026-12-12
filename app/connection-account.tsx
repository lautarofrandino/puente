"use client";

import { useEffect, useState } from "react";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { isLanguage, type Language } from "../lib/languages";

type T = (en: string, es: string) => string;

export default function ConnectionAccount({ db, user, language, voice, applyPreferences, onNameChange, onSignOut, t }: {
  db: SupabaseClient; user: User; language: Language; voice: string;
  applyPreferences: (language: Language, voice: string) => void; onNameChange: (name: string) => void; onSignOut: () => Promise<void>; t: T;
}) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [bio, setBio] = useState("");
  const [interests, setInterests] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let current = true;
    void db.from("connection_profiles").select("display_name,bio,interests").eq("user_id", user.id)
      .maybeSingle().then(({ data }) => {
        if (current && data) {
          setName(data.display_name);
          setBio(data.bio);
          setInterests(data.interests);
        }
      });
    return () => { current = false; };
  }, [db, user.id]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try { await action(); }
    catch { setMessage(t("Puente could not complete this action. Check your session and service setup.", "Puente no pudo completar la acción. Revisá tu sesión y la configuración del servicio.")); }
    finally { setBusy(false); }
  }

  return <div className="stack">
    <h3>{t("Private profile", "Perfil privado")}</h3>
    <form className="stack" onSubmit={(event) => {
      event.preventDefault();
      void run(async () => {
        const selectedVoice = /^openai:(coral|alloy|marin|cedar)$/.test(voice) ? voice : "openai:coral";
        const { error } = await db.from("connection_profiles").upsert({
          user_id: user.id, display_name: name.trim(), bio: bio.trim(), interests: interests.trim(),
          language: isLanguage(language) ? language : "en", voice: selectedVoice,
        });
        if (error) throw error;
        localStorage.setItem("puente-display-name", name.trim());
        onNameChange(name.trim());
        applyPreferences(language, selectedVoice);
        setMessage(t("Profile and preferences saved.", "Perfil y preferencias guardados."));
      });
    }}>
      <label>{t("Display name", "Nombre visible")}<input value={name} maxLength={40} onChange={(event) => setName(event.target.value)} /></label>
      <label>{t("Bio", "Biografía")}<textarea value={bio} rows={2} maxLength={280} onChange={(event) => setBio(event.target.value)} /></label>
      <label>{t("Interests", "Intereses")}<input value={interests} maxLength={240} onChange={(event) => setInterests(event.target.value)} /></label>
      <div><button disabled={busy}>{t("Save profile and preferences", "Guardar perfil y preferencias")}</button></div>
    </form>
    {user.is_anonymous ? <>
      <h3>{t("Keep your guest history", "Conservá tu historial de invitado")}</h3>
      <form className="stack" onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          const { error } = await db.auth.updateUser({ email: email.trim() });
          if (error) throw error;
          setMessage(t("Check your inbox to confirm your email. Return to this browser afterwards.", "Confirmá el correo desde tu bandeja de entrada y volvé a este navegador."));
        });
      }}>
        <label>{t("Email", "Correo electrónico")}<input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <div className="actions"><button className="primary" disabled={busy}>{t("Link email", "Vincular correo")}</button>
          <button type="button" disabled={busy || !email.includes("@")} onClick={() => void run(async () => {
            if (!window.confirm(t("Signing in to another account does not transfer this guest’s memories. Continue?", "Entrar con otra cuenta no transfiere los recuerdos de este invitado. ¿Continuar?"))) return;
            const { error } = await db.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: false, emailRedirectTo: location.origin } });
            if (error) throw error;
            setMessage(t("Check your inbox for the sign-in link.", "Revisá tu correo para encontrar el enlace de acceso."));
          })}>{t("Email sign-in link for existing account", "Enviar enlace de acceso para cuenta existente")}</button>
        </div>
      </form>
      <div><button disabled={busy} onClick={() => void run(async () => {
        const { data, error } = await db.auth.refreshSession();
        if (error) throw error;
        if (data.user?.is_anonymous) setMessage(t("Email confirmation is still pending.", "La confirmación del correo sigue pendiente."));
      })}>{t("I confirmed my email", "Ya confirmé mi correo")}</button></div>
    </> : <div className="stack"><p className="muted">{user.email}</p>
      <div><button disabled={busy} onClick={() => void run(onSignOut)}>{t("Sign out", "Cerrar sesión")}</button></div>
    </div>}
    {message && <p role="status" className="notice">{message}</p>}
  </div>;
}
