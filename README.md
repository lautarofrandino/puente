# PUENTE

Beyond Language.

PUENTE translates live speech, saves original and translated transcripts, and generates searchable event memories. The interface opens in English and can switch to Spanish. Translation and summaries have their own language setting.

## Run locally

1. Install dependencies with `npm install` using Node.js 24.
2. Copy `.env.example` to `.env.local` and fill in the three values for a dedicated PUENTE project.
3. Review the target Supabase schema and apply the migration in `supabase/migrations`. It adds a private per-user quota and a session table with row-level security.
4. In Supabase → Authentication → Sign In / Providers, enable anonymous sign-ins. Guest sessions use an authenticated Supabase identity and persist in the browser. Clearing site data can remove access to guest memories.
5. Run `npm run dev`. Use localhost or HTTPS for microphone capture.
6. Verify with `npm run typecheck` and `npm run build`.

Open Listen. Choose an output language and use the microphone with consent, or translate a pasted transcript in Text mode. Stop and save to open Memory. Review the original transcript, ask a question, and reload in the same browser to verify the history.

For Vercel, add the same variables to the Production environment and authorize the public origin in Supabase Auth. The OpenAI API key is server-only.

## Apply one SQL bundle

Run `npm run --silent db:sql | pbcopy` on macOS. Paste into the dedicated PUENTE project's Supabase SQL Editor and run it. The bundle applies the session, collaboration, segment, private conversation, rate-limit and voice-channel migrations as one transaction. Alternatively, apply the versioned files through the linked Supabase CLI.

Build room links contain a private invite code. Anyone with the link and a signed-in account can join. Room messages and tasks are visible to members. Connect uses the same room infrastructure with a two-member admission limit enforced in PostgreSQL. Translation sends message bodies to OpenAI. General and Voice Messages share each room. Voice Messages captures a short, consented turn, transcribes it, and publishes only text. Receivers can play the translation with a voice available in their browser. Presence uses a private Realtime topic with a membership policy. No raw microphone audio is archived.

## Verify a deployment

`npm run test:live -- https://your-puente-deployment.example` creates a guest and runs persistence, authenticated text and Realtime credential checks. To use an existing test account, supply `PUENTE_TEST_EMAIL` and `PUENTE_TEST_PASSWORD` in the shell. The script removes its test memory and leaves the guest identity. Test microphone permission, translated playback and room synchronization in browsers.

Use `npm run test:live -- --realtime-only` to check credential issuance without repeating the database and AI smoke tests. In Listen, select segment captions to verify the audio fallback with your microphone. Use headphones when enabling spoken translation. Fallback segments use the existing daily translation quota.

Confirm a live room with two independent browser profiles. Create a room, copy the invite to a second browser, select different output languages, post a message and toggle a task. The second browser should receive the update, and a browser account without membership should be unable to read it.
