<p align="center"><img src="app/icon.svg" width="68" height="68" alt="PUENTE bridge logo"></p>
<h1 align="center">PUENTE</h1>
<p align="center"><strong>Beyond Language.</strong></p>
<p align="center"><a href="https://puente-nu-five.vercel.app">Try the live demo</a> · Public beta · <a href="#local-development">Local development</a></p>

PUENTE helps people who speak different languages understand each other, work together, and remember what they decided.

Imagine a design review in Spanish and English. One teammate proposes a change in Spanish. Another reads the translation in English. They turn the proposal into a task in their shared workspace. Later, each can revisit the parts of the conversation they chose to save.

## Four ways to use PUENTE

| Area | What you can do |
| --- | --- |
| **Connect** | Talk or type in your own language and follow the other person's translated replies. |
| **Explore** | Follow a talk with live captions and translated audio. Mark moments to revisit. |
| **Build** | Invite teammates to a multilingual workspace and organize ideas, decisions, and tasks. |
| **Memory** | Search saved conversations, compare originals with translations, and ask questions about selected material. |

## Origin

PUENTE began at Supabase Builder Day in San Francisco. Its name means “bridge” in Spanish. The first question was how two people could understand each other in the moment. The next was what would happen after they finished talking. That question led to shared workspaces and personal memory.

## Architecture

- **Browser.** Next.js App Router, React, and TypeScript power the interface. The browser handles microphone permission, audio capture, WebRTC sessions, and playback.
- **Application server.** Next.js route handlers validate requests, check access and usage limits, and call OpenAI for translation, speech, and assistance. The server issues temporary credentials for supported real-time sessions.
- **Data and identity.** Supabase Auth identifies guests and account holders. PostgreSQL functions and row-level security (RLS) govern access to rooms and saved content. Supabase Realtime delivers room updates.

## Local development

Use Node.js 24, npm, an isolated Supabase development project with the PUENTE schema, and an OpenAI API key. Live AI requests can incur charges.

```sh
git clone https://github.com/lautarofrandino/puente.git
cd puente
npm ci
cp -n .env.example .env.local
```

Set these values in `.env.local` before starting the app.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | URL of the development project |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser-safe publishable key for that project |
| `OPENAI_API_KEY` | Server-only key for AI services |

For a fresh database, review the ordered SQL files in [supabase/migrations](supabase/migrations) and apply them in timestamp order to the empty development project. Enable anonymous sign-ins for guest access. For an existing database, check its migration history before applying any changes.

Run `npm run dev` and open [localhost:3000](http://localhost:3000). Run `npm run check:release` to check types, run automated tests, build the app, exercise compiled routes, and scan for secrets.

## Security and privacy

Microphone access requires permission. Audio and text used for AI features may be sent to OpenAI for processing. Personal saves and shared workspace contributions have separate audiences. Guest access is temporary, and shared contributions can remain after a guest leaves.

Keep private keys out of browser code and version control. See [Security](SECURITY.md) for responsible disclosure.

## Beta roadmap

The live demo may differ from the development branch. Current priorities include testing translated audio across phones and laptops, verifying guest access and expiration across accounts, and measuring latency and translation quality in multilingual conversations.

[Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

---

Founded by [Lautaro Frandino](https://github.com/lautarofrandino) · [PUENTE on GitHub](https://github.com/lautarofrandino/puente)
