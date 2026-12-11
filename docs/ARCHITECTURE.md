# Architecture and prototype audit

The audit uses commit b3b1bad, which matched the locally known origin/main. The GitHub remote exists. The deployed URL, applied migration history and hosted Supabase settings were unavailable from this environment.

| Area | Evidence in the prototype | Gap |
| --- | --- | --- |
| Identity | Anonymous Supabase session, per-user RLS and authenticated AI requests | No discoverable profiles, linked identities, contact graph or moderation |
| Learn | WebRTC interpreter, WAV segments, browser and server speech, consent and a playback queue | Earlier traces showed upstream HTTP 400 mapped to 502. Browser playback and upstream behavior require real smoke tests. No moments or active-session assistant |
| Spaces | Memberships, private two-person rooms, General and Voice Messages, Postgres Changes, presence, shared ideas and tasks | Voice by turns only. No group media, custom channels, documents or durable decisions |
| Translation | Server authenticates and authorizes each room request, then translates a batch for each receiver | Different clients may regenerate the same translation. Translation must be keyed by message, room, target locale and configuration version |
| Memory | Private collections for events, conversations and teams; source and translated text, generated notes and per-session questions | No multi-source retrieval, cited evidence, knowledge graph or user-authorized audio archive |
| Delivery | Next.js production build, Supabase SQL bundle, Vercel environment script and live smoke script | Live tests stop at Auth in this environment. Hosted RLS, audio and multi-browser behavior require verification |

## Common communication engine

Use the existing authenticated room, message and membership model for direct conversations and spaces. Preserve immutable originals. Write derived captions and translations separately, with translation provenance and target locale. Transcribe a voice turn once, translate once per requested locale, and render or speak the result per participant. Keep voice personalization separate from text translation. Never log utterances or keys.

The development branch implements a bounded, process-local translation cache. Each request checks membership and reads messages through RLS before accessing it. Concurrent requests coalesce within a warm instance. Separate instances or cold starts can regenerate the same translation. A later distributed cache needs a unique key for room, message, target locale and translation version, a worker-only write path, bounded retries and expiry. Supabase Realtime sends updates. Persisted room messages remain the recovery source after disconnects.

Keep Postgres and RLS as the source of truth for membership, blocks, reporting and consent. Guest quotas stay enforced, with additional space- and project-level budgets for media and AI. Any retained audio requires opt-in, a private bucket, scoped access and a retention/deletion policy. Keep raw audio ephemeral by default.

## Group audio decision

Prototype LiveKit as a WebRTC SFU when the single-user interpreter and voice turns are measurable. LiveKit can distribute microphone tracks and allow a worker to subscribe and publish derived tracks. Supabase remains the source of authorization. Mint scoped room credentials server-side after checking membership; workers publish distinct output tracks per target language. Keep the current turn-based mode when the worker, voice license, consent or network path fails. [LiveKit media and tracks](https://docs.livekit.io/transport/media/)

The existing browser-to-OpenAI WebRTC path is useful for personal interpretation. OpenAI also documents a WebSocket path for a server receiving PCM audio, which fits a future media worker. Compare this pipeline with an SFU proof of concept for echo, time to first caption, transport under loss, simultaneous speakers and cost per language. End-to-end encryption designs must explicitly account for the worker being authorized to process media. [OpenAI Realtime translation](https://developers.openai.com/api/docs/guides/realtime-translation)

## Knowledge and discovery

Index only authorized transcripts, marked moments and room artifacts. Carry source ID and position through retrieval and citations. Guest memory starts private, and deleting a source removes its index and graph edges. Generate knowledge relationships from authorized sources with provenance and user correction. Treat retrieved content as untrusted data and keep assistant writes as drafts until accepted.

Discovery starts with opt-in interests, languages and project goals. Rank by explicit overlap, membership visibility and mutual blocks. Keep moderation records in a restricted schema and make reporting available before discovery is exposed.

## CONNECTION candidate

The provisional brand is a display-layer change. The existing repository, app/API paths, Supabase data, and historic PUENTE credit are preserved. The shared engine remains the future AION integration seam; no AION repository or database is involved.

Identity preferences are stored in the owner's `connection_profiles` row. Staging must confirm the email upgrade path preserves the guest's user ID. The existing room membership table remains the trust boundary. Rooms require a permanent identity, and the owner issues a random 24-hour invitation, with one active invitation per room. Joining and revocation serialize on the room row. Room data, presence and AI read authorization reuse the existing membership function. Revocation blocks future joins; already granted membership is independent.

Bookmarks are captured as session-relative millisecond offsets. The save RPC writes event text, segments and bookmarks transactionally through existing owner policies. Assistant citations are filtered to the authorized segments actually supplied to the model. The prompt treats captured content as evidence. Room decisions share existing Realtime and RLS through the board table.
