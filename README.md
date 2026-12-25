# StudyForge

**Prepare together. Pass together.**

A collaborative exam-preparation platform for Nigerian examinations — **JAMB/UTME, WAEC, NECO, NABTEB, IJMB, JUPEB and Post-UTME** — with a timed CBT simulator, live study rooms, a shared whiteboard, an AI tutor and analytics that tell you what to study next.

**Target domain:** `studyforge.xyz`

---

## Stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router) + React 19 + TypeScript |
| Styling | Tailwind CSS 4 + in-house shadcn-style design system (`src/components/ui.tsx`) |
| Database | PostgreSQL 17 (local: embedded binaries, no root needed) |
| Realtime | WebSockets (`server/realtime.ts`), platform-agnostic core in `src/realtime/core.ts` |
| AI | Provider-independent (`src/lib/ai`) — **Groq free tier** by default, OpenAI-compatible fallback, built-in offline tutor |
| Media | Cloudflare R2 (planned for uploads) |
| Deploy | Cloudflare (OpenNext Workers) — see *Deployment status* |

---

## Feature surface

- **Auth & profiles** — register/login (scrypt + `sf_session` cookie), onboarding, profile & settings, password change with session rotation.
- **Timed CBT simulator** — question loading, per-answer autosave with abort, countdown + auto-submit, auto-marking, per-subject/per-topic breakdown, full review with explanations.
- **Study rooms** — create/join by 6-char code, roles (owner/moderator/participant), approval & ban checks, invite links.
- **Collaborative whiteboard** — pen, highlighter, eraser, line, arrow, rectangle, ellipse, text, images, maths symbols, undo, clear; normalised 0..1 coordinates, append-only event log with monotonic `seq` and replay on rejoin.
- **Simultaneous solving** — focus a question for everyone in the room, live presence, chat, typing indicators.
- **AI tutor** — hint / explain / generate / weakest-topic, question-context aware, rate-limited 24/min, provider banner in the UI.
- **Communities** — create/join, posts (discussion/question/resource), comments, reactions, moderation reports.
- **Study planner** — weekly plan, tasks by day, completion, focus (pomodoro) timer with session logging.
- **Analytics** — accuracy trend, subject bars, weak/strong topics, recommendations, attempt history.
- **Notifications & bookmarks** — in-app inbox with unread badge, save questions with notes.

---

## Local development

```bash
npm install

# one command: starts PostgreSQL, applies migrations, seeds, runs realtime + Next
npm run dev:all
```

Open http://localhost:3000 (web) and http://localhost:3001/health (realtime).

Individual commands:

```bash
npm run db:pg        # start embedded PostgreSQL on 127.0.0.1:5433
npm run db:migrate   # apply migrations/*.sql (tracked in schema_migrations)
npm run db:seed      # catalogue + question bank + communities (idempotent)
npm run db:seed -- --demo   # …plus the demo student and their progress
npm run db:reset     # wipe and re-seed
npm run realtime     # WebSocket server on :3001 (/ws, cookie-authenticated)
npm run dev          # Next.js dev server on :3000
npm run build        # production build (type-checks)
npm run lint
npm run typecheck
```

### Demo account

```
email:    demo@studyforge.xyz
password: StudyDemo123
```

Seeded with 7 attempts (80 answers), an active weekly plan with 6 tasks, focus sessions,
bookmarks, notifications and two community memberships so every screen has real data.
All of it is clearly-labelled **seed data** for that one account.

### Environment

Copy `.env.example` to `.env.local`:

| Variable | Required | Notes |
| --- | --- | --- |
| `DATABASE_URL` | yes | defaults to the local embedded Postgres URL |
| `GROQ_API_KEY` | **no** | free tier at console.groq.com. Without it the tutor runs the built-in offline mode, which still teaches from the question bank. |
| `AI_PROVIDER` | no | `groq` (default) \| `openai` \| `local` |
| `OPENAI_BASE_URL` / `OPENAI_API_KEY` | no | any OpenAI-compatible endpoint |
| `REALTIME_PORT` | no | defaults to `3001` |
| `R2_*` | deploy only | Cloudflare R2 media bucket |

No secret is ever read by client code — every key stays server-side.

---

## Architecture notes

- **Realtime core is platform-agnostic.** `src/realtime/core.ts` holds `authenticate` / `loadRoomState` / `handleMessage` and the message types; `server/realtime.ts` is a thin Node `ws` adapter. The same core is intended to run unchanged inside a Cloudflare Durable Object.
- **The browser client degrades honestly.** `src/lib/realtime-client.ts` reconnects with backoff and, only after WebSocket failure, falls back to 8s REST polling — it never pretends polling is live.
- **Whiteboard events are append-only** with a server-authoritative `seq`; the server overwrites `author` so clients cannot spoof identity.
- **Rate limits are in-memory per instance** today. Production needs KV/DO-backed counters.
- **Migrations** are checksummed: editing an applied file fails loudly rather than silently diverging.

---

## Deployment status

Not yet deployed. Remaining work:

1. GitHub repository `favour187/studyforge` (created via API, pushed).
2. Cloudflare: OpenNext Workers setup (`@opennextjs/cloudflare`), R2 bucket, secrets in Workers env.
3. Production PostgreSQL (Neon/Hyperdrive) — the embedded local database does not run on Workers.
4. Register `studyforge.xyz` and attach it to the Workers custom domain.
5. GitHub ↔ Cloudflare connection needs a browser OAuth handshake.

Claim nothing as live until the deployed URL has been tested end to end.

---

## Licence

Private project — all rights reserved.

Built by Favour Onilamo.
