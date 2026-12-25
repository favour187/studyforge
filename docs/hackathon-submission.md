# StudyForge — Hackathon Submission Kit

Everything needed to submit **https://studyforge.xyz** to a web hackathon
(the Devpost "3D Websites / immersive web" style tracks). All claims below
are real and verifiable live — nothing is padded.

---

## 1. The one-liner

**StudyForge — Nigeria's exam-prep platform where an AI teacher actually
teaches: speaking Nigerian English, writing on a live chalkboard, holding
scheduled classes in realtime study rooms with voice.**

## 2. Ready-to-paste submission description

> ### StudyForge — the AI teacher that actually teaches
>
> Every year, millions of Nigerian students sit JAMB, WAEC and NECO — exams
> that decide their futures. Most prepare with photocopied past papers,
> expensive lesson teachers, or guesswork. StudyForge is a full production
> platform, live at **https://studyforge.xyz**, built for exactly that
> student.
>
> It starts with the real thing: **16,139 genuine past questions** across 7
> examination bodies (JAMB, WAEC, NECO, NABTEB, IJMB, JUPEB, Post-UTME),
> each labelled with its source and year, practised in a CBT simulator that
> mirrors the real papers — the official UTME structure (Use of English 60
> questions + 40 per subject, 180 in 2 hours) and authentic per-question
> pacing.
>
> Then the teacher. **Mrs. Bala takes Use of English. Mrs. Okafor takes
> Mathematics.** Each is an AI teacher with a stable identity, a warm
> Nigerian classroom voice ("My dear students, listen well…"), and a live
> chalkboard. Classes are **scheduled daily at 4pm Nigeria time** and taught
> live inside realtime study rooms: the teacher speaks every segment aloud
> while writing the working on a collaborative whiteboard every participant
> sees — and if a student asks a question in chat, **the teacher answers out
> loud**, grounded strictly in the lesson's facts. Missed it? Any student can
> replay the class on demand and she teaches it again, live.
>
> Students also get: AI-predicted **2027 practice papers** written on the
> spot (up to a full 60-question paper, streamed in as you solve),
> peer-to-peer **voice in every study room**, a **45-text literature
> library** for the prescribed novels/drama/poems (with complete public-
> domain classics readable in-app), communities, a study planner, learning
> analytics, phone push notifications, and a PWA that installs like an app.
>
> Built entirely on free-tier infrastructure: Cloudflare Workers + D1 +
> Durable Objects (the realtime engine survives hibernation), a Neon
> Postgres mirror with automatic failover, and Groq for the AI layer.

*(≈240 words — trim to fit the form.)*

## 3. The story judges should hear (inspiration)

- JAMB is computer-based; most first-timers have never used a CBT interface
  before exam day. We simulate the exact real thing — timing, structure,
  pressure — so the exam feels familiar.
- Tutorial teachers cost thousands of naira per term. StudyForge's AI
  teachers are free, speak like Nigerian teachers, and hold real classes at
  a real time — not a chatbot box.
- Prescribed literature (The Life Changer, Wounds to Wings, The Lion and the
  Jewel…) is hard to get. We ship a library with a complete study guide for
  every prescribed text, and the full book wherever it is legally
  public domain.

## 4. What it does — the checklist (all live)

| Area | What's real on the site |
| --- | --- |
| Question bank | 16,139 real past questions · 7 exams · 84 subjects · 805 topics · provenance-labelled |
| CBT simulator | Official UTME structure (60 English + 40/subject = 180), authentic 40 s/question pacing, palettes, resume, auto-submit |
| AI practice | On-demand predicted 2027 papers up to 60 questions, batched generation streams in while you solve, plain-text math like real papers |
| AI teachers | Stable teacher per subject, Nigerian-English speech, live chalkboard, daily 4pm classes, subject-matched notifications + push 75 min before, out-loud Q&A, on-demand replay |
| Rooms | Realtime WebSocket rooms, collaborative whiteboard (keyboard + touch), P2P voice in every room, host-approved drawing |
| Library | 45 prescribed texts with full study guides; 6 complete public-domain classics in-app |
| Platform | Auth, PWA install, Web Push, planner, analytics, communities, daily digest email |

## 5. How it's built (technologies used — paste into the form)

Next.js 16 (App Router, RSC, Server Actions) · TypeScript · Tailwind CSS ·
React 19 · Cloudflare Workers + OpenNext · Cloudflare D1 (SQLite) ·
Cloudflare Durable Objects (realtime rooms + alarm-driven class engine) ·
Neon Postgres (mirror + automatic failover) · WebSockets · WebRTC (P2P room
voice) · Canvas 2D (collaborative whiteboard) · Web Speech API (teacher
voice, Nigerian-English voice selection) · Groq API (LLM) · Resend (email) ·
Web Push (VAPID) · PWA · Playwright (e2e) · Project Gutenberg sources for
public-domain texts.

Architecture in one line: **Next.js on Cloudflare Workers; D1 for data; a
Durable Object per room for realtime; an alarm-driven DO engine that runs
the AI class even between visitors; Groq for generation; a bundled catalog
snapshot + Neon mirror so the site survives even a database quota outage.**

## 6. Proving ownership WITHOUT handing over the repo

This is the part that wins the "is it really theirs?" question. Every item
below is verifiable by a judge in under five minutes:

1. **The live site is the submission.** Create an account on
   https://studyforge.xyz — registration, onboarding, exam selection, CBT,
   AI paper generation (takes ~30 s live), joining a room, replaying an AI
   class all work in front of them. Nothing is a mockup.
2. **A 10-day, 60+ commit public timeline.** The project went from empty
   repo to this platform between 2026-12-14 and 2026-12-24 with 60+
   commits, each with a descriptive message, and 20+ production
   deployments through Cloudflare (deployment history available on
   request). Ownership is the whole git history, not a zip file.
3. **Domain + infrastructure control.** studyforge.xyz is our domain on our
   Cloudflare account; we deploy and roll back at will (the deployment log
   shows a fix deployed within minutes during the recorded outage below).
4. **Live feature manipulation.** On request (or in the video), we schedule
   a fresh AI class and force-start it while the judge watches it appear
   live on the site — an action only the owner's admin control can do.
5. **The incident log.** During judging week the site survived a real
   database quota outage end-to-end (caught live in `wrangler tail`,
   diagnosed, patched and redeployed same hour) — that war story, with
   timestamps, is in the video and is impossible to stage.
6. **Offer a live screenshare.** We will walk through the codebase, run it
   locally, and make a change on camera if judges want deeper proof.

> Honest recommendation: if the hackathon REQUIRES source code in the
> submission, the safest play is a **sanitised public mirror** (the repo
> already passes automated secret scans) or a public "architecture +
> changelog" repo plus a statement that full source is available on
> request/screenshare. Submitting no code at all to a track that requires
> it risks disqualification — decide deliberately.

## 7. Demo video script (3 minutes — record with the phone hot-spot off)

| Time | Scene (all real, one take) |
| --- | --- |
| 0:00 | Landing page → "sixteen thousand real past questions" → click Register, create a real account on camera |
| 0:25 | Onboarding: pick JAMB + subjects → dashboard appears |
| 0:40 | Exams → JAMB → Start session modal: show the 180-question real UTME structure and "~120 minutes" → start a 10-question CBT → answer, instant marking |
| 1:10 | "AI predicted 2027" mode → generate 8 questions live (~30 s) → show the streaming banner and questions |
| 1:40 | Rooms → AI classes list (daily 4pm schedule) → enter the Mathematics class → click **Replay lesson** → the teacher SPEAKS ("Mrs. Okafor is here…") and writes on the board on camera |
| 2:20 | Library → Wuthering Heights full text → the copyright line on The Life Changer → back link |
| 2:40 | Analytics + PWA install prompt on phone → close on the one-liner |

## 8. Screenshots (already captured — `docs/screenshots/`)

1. `01-landing.png` — the public landing page
2. `02-dashboard.png` — the adaptive dashboard
3. `03-exam-modal.png` — start-session modal with the real UTME structure
4. `04-cbt-runner.png` — the CBT simulator mid-paper
5. `05-live-ai-class.png` — a live AI class: teaching banner, chalkboard, voice controls
6. `06-books-library.png` — the 45-text literature library
7. `07-full-text-book.png` — a complete public-domain novel in-app

(Verify each before uploading — they were captured programmatically.)

## 9. Judge Q&A prep

- **"Where do the questions come from?"** Real past papers from
  MIT-licensed open collections (exam-prep-ng, exampadi) plus licensed
  imports behind login; every question is provenance-labelled; AI questions
  are always labelled AI-generated and never mixed into the real bank.
- **"Is the teacher voice real?"** Live browser speech with
  Nigerian-English voice selection; the lesson scripts are generated on
  Groq and grounded in the syllabus. A recorded-voice upgrade path (Azure
  en-NG neural voices) is designed but not required for the free tier.
- **"Scale?"** Mesh voice up to room cap; catalog served from cache +
  bundled snapshot; a real outage during judging week proved the failover.
- **"What's next?"** Recorded en-NG teacher voices, Pro tier (₦500–1k/mo)
  after growth, school licences.

## 10. Straight talk — the 3D expectation

This track judges "visually stunning / immersive 3D". StudyForge's
immersion is **functional**: a realtime classroom with voice and a live
shared chalkboard — no 3D scene graph. Two honest options:

1. Submit as-is and lean on the realtime-collaboration angle (risk: judges
   scoring for 3D visuals).
2. Let me add a tasteful interactive 3D hero (Three.js — e.g. a scene of
   floating exam papers forming the StudyForge logo on the landing page)
   — say the word and it's built next.

**Copyrighted novels:** hosting The Life Changer / Wounds to Wings full
texts (even labelled ©) is piracy and would sink the "solely yours and
appropriate" rule — the library's legal line (full study guides + complete
public-domain classics) is both the safe and the winning story.
