import { BookOpen, Headphones, MessageCircle, Users } from "lucide-react";
import type { View } from "../lib/views";

const areas = [
  ["connect", MessageCircle, "Connect", "Conectar"],
  ["live", Headphones, "Explore", "Explorar"],
  ["build", Users, "Build", "Construir"],
  ["memory", BookOpen, "Memory", "Memoria"],
] as const;

export default function AreaNav({
  view,
  disabled,
  go,
  t,
}: {
  view: View;
  disabled: boolean;
  go: (next: View) => void;
  t: (en: string, es: string) => string;
}) {
  if (view === "home") return null;
  return (
    <nav className="area-nav" aria-label={t("Main areas", "Áreas principales")}>
      {areas.map(([id, Icon, en, es]) => (
        <button
          key={id}
          type="button"
          disabled={disabled}
          aria-current={id === view ? "page" : undefined}
          onClick={() => {
            if (id !== view) go(id);
          }}
        >
          <Icon size={17} aria-hidden="true" />
          {t(en, es)}
        </button>
      ))}
    </nav>
  );
}
