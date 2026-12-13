"use client";

import { useEffect, useState } from "react";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { isLanguage, type Language } from "../lib/languages";

type T = (en: string, es: string) => string;

export default function ConnectionAccount({
  db,
  user,
  language,
  voice,
  applyPreferences,
  onNameChange,
  onSignOut,
  onGuest,
  t,
}: {
  onGuest: () => void;
  db: SupabaseClient;
  user?: User;
  language: Language;
  voice: string;
  applyPreferences: (language: Language, voice: string) => void;
  onNameChange: (name: string) => void;
  onSignOut: () => Promise<void>;
  t: T;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [profileState, setProfileState] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, retry] = useState(0);
  const [photo, setPhoto] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [bio, setBio] = useState("");
  const [interests, setInterests] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!user) return;
    setProfileState("loading");
    let current = true;
    void db
      .from("connection_profiles")
      .select("display_name,bio,interests,photo")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!current) return;
        if (error) return setProfileState("error");
        setProfileState("ready");
        if (data) {
          setName(data.display_name);
          setBio(data.bio);
          setPhoto(data.photo);
          setInterests(data.interests);
        }
      });
    return () => {
      current = false;
    };
  }, [db, user?.id, attempt]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch {
      setMessage(
        t(
          "Puente could not complete this action. Check your session and service setup.",
          "Puente no pudo completar la acción. Revisá tu sesión y la configuración del servicio.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      {!user || user.is_anonymous ? (
        <>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                if (
                  user &&
                  !confirm(
                    t(
                      "Signing in switches accounts. To keep guest data, link Google below.",
                      "Iniciar sesión cambia de cuenta. Para conservar tus datos, vinculá Google más abajo.",
                    ),
                  )
                )
                  return;
                const { error } = await db.auth.signInWithOAuth({
                  provider: "google",
                  options: { redirectTo: location.origin + "/settings" },
                });
                if (error) throw error;
              })
            }
          >
            {t("Continue with Google", "Continuar con Google")}
          </button>
          {user && (
            <button disabled={busy} onClick={onGuest}>
              {t("Continue as guest", "Continuar como invitado")}
            </button>
          )}
          <details>
            <summary>{t("Sign in with email", "Ingresar con correo y contraseña")}</summary>
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                if (
                  user &&
                  !confirm(
                    t(
                      "Guest memories will not transfer to an existing account. Continue?",
                      "Los recuerdos de invitado no se transfieren a otra cuenta. ¿Continuar?",
                    ),
                  )
                )
                  return;
                void run(async () => {
                  const { error } = await db.auth.signInWithPassword({ email: email.trim(), password });
                  if (error) throw error;
                });
              }}
            >
              <label>
                {t("Email", "Correo")}
                <input
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label>
                {t("Password", "Contraseña")}
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <button disabled={busy}>{t("Sign in", "Iniciar sesión")}</button>
              <button
                type="button"
                disabled={busy || !email.includes("@")}
                onClick={() =>
                  void run(async () => {
                    const { error } = await db.auth.resetPasswordForEmail(email.trim(), {
                      redirectTo: location.origin + "/settings",
                    });
                    if (error) throw error;
                    setMessage(
                      t(
                        "Check your email to set a new password.",
                        "Revisá tu correo para establecer una contraseña nueva.",
                      ),
                    );
                  })
                }
              >
                {t("Forgot password?", "¿Olvidaste la contraseña?")}
              </button>
            </form>
          </details>
          {!user ? (
            <details>
              <summary>{t("Create account", "Crear cuenta")}</summary>
              <form
                className="stack"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    const { error } = await db.auth.signUp({
                      email: email.trim(),
                      password,
                      options: { emailRedirectTo: location.origin + "/settings" },
                    });
                    if (error) throw error;
                    setPassword("");
                    setMessage(
                      t(
                        "Check your inbox to confirm your email.",
                        "Revisá tu correo para confirmar la cuenta.",
                      ),
                    );
                  });
                }}
              >
                <label>
                  {t("Email", "Correo")}
                  <input
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>
                <label>
                  {t("New password", "Nueva contraseña")}
                  <input
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </label>
                <button disabled={busy}>{t("Create account", "Crear cuenta")}</button>
              </form>
            </details>
          ) : (
            <details>
              <summary>
                {t("Create account and keep guest data", "Crear cuenta y conservar datos de invitado")}
              </summary>
              <p>
                {t(
                  "Verify your email, then set a password in Settings.",
                  "Confirmá tu correo y elegí una contraseña en Ajustes.",
                )}
              </p>
              <button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const { error } = await db.auth.linkIdentity({
                      provider: "google",
                      options: { redirectTo: location.origin + "/settings" },
                    });
                    if (error) throw error;
                  })
                }
              >
                {t("Link Google", "Vincular Google")}
              </button>
              <form
                className="stack"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    const { error } = await db.auth.updateUser(
                      { email: email.trim() },
                      { emailRedirectTo: location.origin + "/settings" },
                    );
                    if (error) throw error;
                    setMessage(
                      t(
                        "Check your inbox to confirm your email. Return to this browser afterwards.",
                        "Confirmá el correo desde tu bandeja de entrada y volvé a este navegador.",
                      ),
                    );
                  });
                }}
              >
                <label>
                  {t("Email", "Correo electrónico")}
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </label>
                <div className="actions">
                  <button className="primary" disabled={busy}>
                    {t("Link email", "Vincular correo")}
                  </button>
                  <button
                    type="button"
                    disabled={busy || !email.includes("@")}
                    onClick={() =>
                      void run(async () => {
                        if (
                          !window.confirm(
                            t(
                              "Signing in to another account does not transfer this guest’s memories. Continue?",
                              "Entrar con otra cuenta no transfiere los recuerdos de este invitado. ¿Continuar?",
                            ),
                          )
                        )
                          return;
                        const { error } = await db.auth.signInWithOtp({
                          email: email.trim(),
                          options: { shouldCreateUser: false, emailRedirectTo: location.origin },
                        });
                        if (error) throw error;
                        setMessage(
                          t(
                            "Check your inbox for the sign-in link.",
                            "Revisá tu correo para encontrar el enlace de acceso.",
                          ),
                        );
                      })
                    }
                  >
                    {t(
                      "Email sign-in link for existing account",
                      "Enviar enlace de acceso para cuenta existente",
                    )}
                  </button>
                </div>
              </form>
              <div>
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const { data, error } = await db.auth.refreshSession();
                      if (error) throw error;
                      if (data.user?.is_anonymous)
                        setMessage(
                          t(
                            "Email confirmation is still pending.",
                            "La confirmación del correo sigue pendiente.",
                          ),
                        );
                    })
                  }
                >
                  {t("I confirmed my email", "Ya confirmé mi correo")}
                </button>
              </div>
            </details>
          )}
        </>
      ) : (
        <div className="stack">
          <p className="muted">{user.email}</p>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const { error } = await db.auth.updateUser({ password });
                if (error) throw error;
                setPassword("");
                setMessage(t("Password updated.", "Contraseña actualizada."));
              });
            }}
          >
            <label>
              {t("New password", "Nueva contraseña")}
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <button disabled={busy}>{t("Set password", "Guardar contraseña")}</button>
          </form>
          <div>
            <button disabled={busy} onClick={() => void run(onSignOut)}>
              {t("Sign out", "Cerrar sesión")}
            </button>
          </div>
        </div>
      )}
      {user && (
        <details open={!user.is_anonymous}>
          <summary>{t("Personal profile · optional", "Perfil personal · opcional")}</summary>
          {profileState === "loading" ? (
            <p role="status">{t("Loading profile…", "Cargando perfil…")}</p>
          ) : profileState === "error" ? (
            <div role="alert">
              <p>{t("Could not load your profile.", "No se pudo cargar tu perfil.")}</p>
              <button type="button" onClick={() => retry(value => value + 1)}>{t("Retry", "Reintentar")}</button>
            </div>
          ) : (
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                const selectedVoice = /^openai:(coral|alloy|marin|cedar)$/.test(voice)
                  ? voice
                  : "openai:coral";
                const { error } = await db.from("connection_profiles").upsert({
                  user_id: user.id,
                  photo,
                  display_name: name.trim(),
                  bio: bio.trim(),
                  interests: interests.trim(),
                  language: isLanguage(language) ? language : "en",
                  voice: selectedVoice,
                });
                if (error) throw error;
                onNameChange(name.trim());
                applyPreferences(language, selectedVoice);
                setMessage(t("Profile and preferences saved.", "Perfil y preferencias guardados."));
              });
            }}
          >
            <label>
              {t("Display name", "Nombre visible")}
              <input value={name} maxLength={40} onChange={(event) => setName(event.target.value)} />
            </label>
            <label>
              {t("Bio", "Biografía")}
              <textarea
                value={bio}
                rows={2}
                maxLength={280}
                onChange={(event) => setBio(event.target.value)}
              />
            </label>
            {photo && (
              <div>
                <img src={photo} width={80} height={80} alt={t("Profile photo", "Fotografía del perfil")} />
                <button type="button" onClick={() => setPhoto(null)}>
                  {t("Remove photo", "Quitar foto")}
                </button>
              </div>
            )}
            <label>
              {t("Private photo", "Foto privada")}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  event.target.value = "";
                  void run(async () => {
                    if (file.size > 5000000 || !["image/png", "image/jpeg", "image/webp"].includes(file.type))
                      throw Error();
                    const bitmap = await createImageBitmap(file);
                    const canvas = document.createElement("canvas");
                    canvas.width = canvas.height = 160;
                    const size = Math.min(bitmap.width, bitmap.height);
                    canvas
                      .getContext("2d")!
                      .drawImage(
                        bitmap,
                        (bitmap.width - size) / 2,
                        (bitmap.height - size) / 2,
                        size,
                        size,
                        0,
                        0,
                        160,
                        160,
                      );
                    bitmap.close();
                    setPhoto(canvas.toDataURL("image/jpeg", 0.8));
                  });
                }}
              />
            </label>
            <div>
              <button disabled={busy}>
                {t("Save profile and preferences", "Guardar perfil y preferencias")}
              </button>
            </div>
          </form>
          )}
        </details>
      )}
      <div className="actions">
        <a href="/privacy" target="_blank" rel="noreferrer">{t("Privacy notice", "Aviso de privacidad")}</a>
        <a href="/terms" target="_blank" rel="noreferrer">{t("Terms of service", "Condiciones del servicio")}</a>
      </div>
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
    </div>
  );
}
