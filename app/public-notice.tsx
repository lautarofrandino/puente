export default function PublicNotice({ page, locale }: { page: "privacy" | "terms"; locale: "en" | "es" }) {
  const t = (en: string, es: string) => locale === "es" ? es : en;
  const privacy = t("Privacy notice", "Aviso de privacidad");
  const terms = t("Terms of service", "Condiciones del servicio");
  return (
    <main className="public-notice">
      <a href="/">← PUENTE</a>
      <h1>{page === "privacy" ? privacy : terms}</h1>
      {page === "privacy" ? (
        <>
          <h2>{t("Account and device", "Cuenta y dispositivo")}</h2>
          <p>{t(
            "Supabase manages guest and registered identities, optional profiles and saved records. If you choose Google, Google handles sign-in. This browser stores session information, preferences and pending saves.",
            "Supabase gestiona las identidades de invitados y usuarios registrados, los perfiles opcionales y los registros guardados. Si elegís Google, Google gestiona el inicio de sesión. Este navegador conserva la sesión, preferencias y guardados pendientes."
          )}</p>
          <h2>{t("Audio and text", "Audio y texto")}</h2>
          <p>{t(
            "Microphone capture requires permission. Audio and text for transcription, translation, voice, summaries and questions are processed by OpenAI. Choosing not to save a session does not prevent live processing.",
            "La captura del micrófono requiere permiso. OpenAI procesa audio y texto para transcripción, traducción, voz, resúmenes y consultas. Desactivar el guardado de una sesión no impide el procesamiento en vivo."
          )}</p>
          <h2>{t("Personal and shared content", "Contenido personal y compartido")}</h2>
          <p>{t(
            "Manage personal copies in Memory. New guest copies are accessible for 24 hours. Link your guest identity to keep access. Expiration limits access and does not guarantee deletion. Deleting a personal copy does not remove contributions shared with a team.",
            "Administrá tus copias personales en Memoria. Las nuevas copias de invitado son accesibles durante 24 horas. Vinculá tu identidad de invitado para conservar el acceso. El vencimiento limita el acceso y no garantiza el borrado. Eliminar una copia personal no elimina los aportes compartidos con el equipo."
          )}</p>
          <a href="/terms">{terms}</a>
        </>
      ) : (
        <>
          <p>{t("Record, process and share only content you have permission to use. Obtain consent from participants before capturing their voices.", "Grabá, procesá y compartí solo contenido autorizado. Obtené el consentimiento de los participantes antes de captar sus voces.")}</p>
          <p>{t("Share invitations only with intended participants. Respect access limits, usage quotas and the privacy of others.", "Compartí invitaciones solo con sus destinatarios. Respetá los límites de acceso, las cuotas de uso y la privacidad de los demás.")}</p>
          <p>{t("PUENTE is in beta. Translations and summaries can contain errors. Check important information against the original and keep copies of material you need.", "PUENTE está en beta. Las traducciones y los resúmenes pueden contener errores. Contrastá la información importante con el original y conservá copias del material que necesites.")}</p>
          <a href="/privacy">{privacy}</a>
        </>
      )}
    </main>
  );
}
