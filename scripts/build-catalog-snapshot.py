#!/usr/bin/env python3
"""
Regenerate src/lib/catalog-snapshot.json — the bundled outage fallback.

The snapshot captures the real production catalog so the site survives a
D1 quota day: DB (D1 → Neon failover) is always tried first, the snapshot
serves only when both fail. See src/lib/catalog-fallback.ts.

Sources (no D1 reads needed):
  - studyforge.db            local SQLite copy of the catalog (exams,
                             subjects, topics, questions, options)
  - scripts/seed-classrooms.py  library texts + AI classrooms + lessons
  - Project Gutenberg        full texts of the public-domain classics

Run from the repo root:
    python3 scripts/build-catalog-snapshot.py

Then deploy, and re-verify a book page renders from the snapshot (during
an outage) or at minimum that the JSON parses and sizes ~1.4 MB.
"""
import importlib.util
import json
import os
import re
import sqlite3
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Public-domain full texts: Project Gutenberg ebook ids.
GUTENBERG_BOOKS = {
    "wuthering-heights": 768,
    "a-midsummer-nights-dream": 1514,
    "antony-and-cleopatra": 2268,
}

BINSEY_POPLARS = """My aspens dear, whose airy cages quelled,
Quelled or quenched in leaves the leaping sun,
All felled, felled, are all felled;
Of a fresh and following folded rank
Not spared, not one
That dandled a sandalled
Shadow that swam or sank
On meadow and river, wind-grown seeing?

O if we knew but what we do
When we delve or hew—
Hack and rack the growing green!
Since country is so tender,
To touch, her being so slender,
That, like this sleek and seeing ball
But pricks a pin through, and the mere
Ranking, makes it rank.

After-comers cannot guess the beauty been.
Ten or twelve, only ten or twelve
Strokes of havoc unselve
The sweet especial scene,
Rural scene, a rural scene,
Sweet especial rural scene."""


def strip_gutenberg_boilerplate(text: str) -> str:
    m = re.search(
        r"\*\*\* START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK.*?\*\*\*(.*?)\*\*\* END OF",
        text,
        re.S,
    )
    return m.group(1).strip() if m else text[:5000]


def fetch_full_texts() -> dict[str, str]:
    texts: dict[str, str] = {}
    for slug, ebook_id in GUTENBERG_BOOKS.items():
        url = f"https://www.gutenberg.org/cache/epub/{ebook_id}/pg{ebook_id}.txt"
        try:
            raw = urllib.request.urlopen(url, timeout=90).read().decode("utf-8", "replace")
            texts[slug] = strip_gutenberg_boilerplate(raw)
            print(f"  {slug}: {len(texts[slug]):,} chars")
        except Exception as e:  # noqa: BLE001 — keep the other books
            print(f"  {slug}: FAILED ({e}) — keeping previous snapshot text")
    texts["binsey-poplars"] = BINSEY_POPLARS
    return texts


# Production corrections applied on top of the local db copy — these mirror
# fixes already shipped to D1; listed here so regeneration never regresses.
JAMB_DESCRIPTION = (
    "Joint Admissions and Matriculation Board Unified Tertiary Matriculation "
    "Examination — Use of English (60 questions) compulsory plus 3 subjects of "
    "40 questions each: 180 questions in 2 hours."
)
TEACHER_BY_CLASSROOM_SLUG = {
    "simultaneous-equations-made-easy": "Mrs. Okafor",
    "wounds-to-wings-jamb-2027-novel": "Mrs. Bala",
    "jamb-use-of-english-ten-marks": "Mrs. Bala",
}


def main() -> None:
    db = sqlite3.connect(f"file:{ROOT}/studyforge.db?mode=ro", uri=True)
    db.row_factory = sqlite3.Row
    rows = lambda q, p=(): [dict(r) for r in db.execute(q, p)]  # noqa: E731

    exams = rows("SELECT e.*, (SELECT count(*) FROM questions q WHERE q.exam_id = e.id AND q.is_active) AS question_count FROM examinations e ORDER BY e.position, e.slug")
    jamb_id = next(e["id"] for e in exams if e["slug"] == "jamb")
    for e in exams:
        if e["slug"] == "jamb":
            e["default_question_count"] = 60
            e["description"] = JAMB_DESCRIPTION

    subjects = rows("SELECT s.*, (SELECT count(*) FROM questions q WHERE q.subject_id = s.id AND q.is_active) AS question_count, (SELECT count(*) FROM topics t WHERE t.subject_id = s.id) AS topic_count FROM subjects s ORDER BY s.position, s.name")
    for s in subjects:  # JAMB: only Use of English is compulsory (official rule)
        if s["name"] == "Mathematics" and s["exam_id"] == jamb_id:
            s["is_compulsory"] = 0

    topics = rows("SELECT t.id, t.subject_id, t.slug, t.name, t.description, t.position, (SELECT COUNT(*) FROM questions q WHERE q.topic_id = t.id AND q.is_active) AS question_count FROM topics t ORDER BY t.position, t.name")

    # Public sample questions (MIT sources only — the public-bank rules)
    per_subject: dict[str, list[dict]] = {}
    for s in subjects:
        qs = rows(
            """SELECT q.id, q.stem, q.explanation, q.year, q.subject_id
                 FROM questions q WHERE q.subject_id = ?1 AND q.is_active
                   AND q.source IN ('exam-prep-ng','exampadi')
                   AND q.explanation IS NOT NULL AND length(q.explanation) > 40
                   AND (SELECT count(*) FROM question_options o WHERE o.question_id = q.id) BETWEEN 4 AND 5
                 ORDER BY q.year DESC, q.id LIMIT 8""",
            (s["id"],),
        )
        if not qs:
            continue
        opts = {
            q["id"]: [(o["label"], o["text"]) for o in rows("SELECT label, text FROM question_options WHERE question_id = ? ORDER BY position", (q["id"],))]
            for q in qs
        }
        per_subject[s["id"]] = [{**{k: q[k] for k in ("id", "stem", "explanation", "year", "subject_id")}, "options": opts[q["id"]]} for q in qs]

    # Library + classrooms from the seed script (deterministic)
    spec = importlib.util.spec_from_file_location("seed", f"{ROOT}/scripts/seed-classrooms.py")
    seed = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(seed)
    tmp = sqlite3.connect(":memory:")
    tmp.execute("""CREATE TABLE classrooms (id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL, description TEXT NOT NULL,
        teacher_name TEXT NOT NULL, subject TEXT NOT NULL, exam_slug TEXT NOT NULL, level TEXT NOT NULL DEFAULT '',
        accent TEXT NOT NULL DEFAULT 'Nigerian English', audio_mode TEXT NOT NULL DEFAULT 'device',
        duration_seconds INTEGER NOT NULL DEFAULT 0, views INTEGER NOT NULL DEFAULT 0, is_published INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')))""")
    tmp.execute("""CREATE TABLE lesson_segments (id TEXT PRIMARY KEY, classroom_id TEXT NOT NULL, position INTEGER NOT NULL,
        heading TEXT NOT NULL, speech TEXT NOT NULL, board TEXT NOT NULL, audio_url TEXT, duration_ms INTEGER NOT NULL DEFAULT 60000)""")
    tmp.execute("""CREATE TABLE library_texts (id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, exam_slug TEXT NOT NULL, category TEXT NOT NULL,
        title TEXT NOT NULL, author TEXT NOT NULL, year_from INTEGER NOT NULL, year_to INTEGER NOT NULL, summary_md TEXT NOT NULL,
        public_domain INTEGER NOT NULL DEFAULT 0, full_text TEXT, source_url TEXT, sort INTEGER NOT NULL DEFAULT 0)""")
    for stmt in seed.lesson_sql() + seed.LIBRARY:
        tmp.execute(stmt)
    tmp.row_factory = sqlite3.Row

    full_texts = fetch_full_texts()
    library = [dict(r) for r in tmp.execute("SELECT * FROM library_texts")]
    for t in library:
        if t["slug"] in full_texts:
            t["full_text"] = full_texts[t["slug"]]
        if t["slug"] in ("wuthering-heights", "a-midsummer-nights-dream", "binsey-poplars"):
            t["public_domain"] = 1
        if t["slug"] == "wuthering-heights" and not t.get("source_url"):
            t["source_url"] = "https://www.gutenberg.org/ebooks/768"
        if t["slug"] == "a-midsummer-nights-dream" and not t.get("source_url"):
            t["source_url"] = "https://www.gutenberg.org/ebooks/1514"
        if t["slug"] == "antony-and-cleopatra" and not t.get("source_url"):
            t["source_url"] = "https://www.gutenberg.org/ebooks/2268"

    classrooms = [dict(r) for r in tmp.execute("SELECT * FROM classrooms")]
    for c in classrooms:
        if c["slug"] in TEACHER_BY_CLASSROOM_SLUG:
            c["teacher_name"] = TEACHER_BY_CLASSROOM_SLUG[c["slug"]]
    lessons = [dict(r) for r in tmp.execute("SELECT * FROM lesson_segments")]

    snapshot = {
        "_comment": "Outage fallback. Regenerate with scripts/build-catalog-snapshot.py (see HANDOFF.md). Real production data, no user rows. Public samples follow public-bank source rules (exam-prep-ng/exampadi, MIT).",
        "generatedAt": __import__("datetime").date.today().isoformat(),
        "examinations": exams,
        "subjects": subjects,
        "topics": topics,
        "publicSamples": per_subject,
        "libraryTexts": library,
        "classrooms": classrooms,
        "lessonSegments": lessons,
    }
    out = f"{ROOT}/src/lib/catalog-snapshot.json"
    with open(out, "w") as f:
        json.dump(snapshot, f, separators=(",", ":"))
    print(f"snapshot written: {os.path.getsize(out) / 1e6:.2f} MB — exams {len(exams)}, subjects {len(subjects)}, topics {len(topics)}, sample subjects {len(per_subject)}, library {len(library)}, classrooms {len(classrooms)}")


if __name__ == "__main__":
    main()
