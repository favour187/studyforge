#!/usr/bin/env python3
"""
Seed AI classrooms + the books library into D1 (idempotent).

    python3 scripts/seed-classrooms.py > /tmp/012-seed.sql
    bash scripts/cf.sh npx wrangler d1 execute studyforge --remote --file=/tmp/012-seed.sql

Content is hand-authored (lesson scripts + library guides) so quality is
controlled. The Wounds-to-Wings facts come from JAMB's Dec 2026 notice and
December 2026 reporting; WAEC/NECO lists come from the official syllabuses.
"""
import uuid

RANDOM = {}  # slug -> stable id


def rid(slug: str) -> str:
    if slug not in RANDOM:
        RANDOM[slug] = str(uuid.uuid5(uuid.NAMESPACE_URL, f"https://studyforge.xyz/{slug}"))
    return RANDOM[slug]


def esc(s: str) -> str:
    return s.replace("'", "''")


# ---------------------------------------------------------------- lessons
W2W = {
    "slug": "wounds-to-wings-jamb-2027-novel",
    "title": "Wounds to Wings — the JAMB 2027 novel, your first class",
    "description": "Meet the novel every 2027 JAMB candidate will be tested on, whichever course you applied for: the author, the narrator, the full story, the message, and exactly how JAMB asks its ten questions.",
    "teacher": "Mrs. Okafor",
    "subject": "Literature-in-English",
    "exam": "jamb",
    "level": "JAMB 2027",
    "audio_mode": "device",
    "segments": [
        (
            "Welcome",
            "You are very welcome to this StudyForge classroom. My name is Mrs. Okafor, and today we are meeting the novel that every single JAMB candidate for 2027 will be tested on. The book is called Wounds to Wings: A Journey of Reclamation and Rise, written by Samuel Adekoya. Whether you are offering science, arts, commercial, or whatever combination, listen carefully. JAMB tests every candidate on this reading text, no matter your course. About ten of the sixty Use of English questions come from this novel. Ten marks. In an exam where one mark can move you from one institution to another, ten marks is not a small thing at all. So in this class, I will take you through the novel from the beginning: who wrote it, who is telling the story, what happens inside it, and the kind of questions JAMB likes to ask. Let us begin.",
            "# WOUNDS TO WINGS\nA Journey of Reclamation and Rise\nAuthor: Samuel Adekoya\nJAMB 2027 reading text\nEvery candidate is tested on it\n≈ 10 of 60 Use of English questions",
        ),
        (
            "The author & the narrator",
            "First, the author. His name is Samuel Adekoya. JAMB's own notice writes the name fully as Adekoya Samuel Ebunoluwa, but everywhere else he is known as Samuel Adekoya. He is a young Nigerian nurse, twenty-four years old when JAMB announced the book, and the publisher is Centurion Communication. Now, who is telling the story? The narrator is a boy called Ade, and he tells the whole story in the first person. That means we see everything through his own eyes, using the word I. That single detail can give you a whole question. For example: the story of Wounds to Wings is told through the eyes of whom? The answer is Ade. My dear, whenever you read any novel, always identify the narrator first. JAMB loves testing point of view, and this book makes it easy for you.",
            "# THE AUTHOR\nSamuel Adekoya\n(Adekoya Samuel Ebunoluwa)\nA Nigerian nurse, age 24\nPublisher: Centurion Communication\n# THE NARRATOR\nAde — first person ('I')",
        ),
        (
            "The story, part 1",
            "Now the story itself, part one. Ade is a young man who loses both of his parents as a teenager. Orphaned, he goes to live with his uncle's wife, a woman called Mrs Deji, and this is where his real trouble begins. Mrs Deji treats him cruelly. Instead of school and care, Ade is turned into a street hawker, selling goods on the road instead of sitting inside a classroom. Think about the title for a moment: wounds. Every wound in this boy's life is adding up. And notice the setting too: the streets of a Nigerian city, the hustle, the hunger. When JAMB asks about the treatment of the orphan or the hardship in the novel, this is the part of the story they are asking about. The character to remember here is Mrs Deji, the cruel guardian.",
            "# THE STORY — PART 1\nAde loses both parents\nGoes to his uncle's wife: Mrs Deji\nShe treats him cruelly\nAde becomes a street hawker\nRemember: Mrs Deji = cruel guardian",
        ),
        (
            "The story, part 2",
            "Part two of the story. As if hawking is not enough, Ade is falsely accused, an accusation that involves a woman called Mrs Bunmi, and he is thrown out of the house completely. Homeless, abandoned, with nobody on his side. But listen to me carefully, because this is the heart of the whole book: the boy refuses to let go of his dream. He wants to become an eye doctor. Write that down and underline it, an eye doctor. It is one of the most tested facts in this novel. And there is also Jimmy, a character who struggles with addiction. Compare the two of them: Jimmy is battling his own demons, while Ade is battling poverty and injustice, yet both of them are searching for a way up. That kind of contrast between characters is exactly the kind of question JAMB asks.",
            "# THE STORY — PART 2\nAde is falsely accused (Mrs Bunmi)\nThrown out of the house\nHe holds his dream: EYE DOCTOR\nJimmy — struggles with addiction\nJAMB loves character contrasts",
        ),
        (
            "The mentor & the message",
            "Every Nigerian story of rising has somebody who lights the way, and in this novel that person is Mr Fredrick, Ade's mentor. Mr Fredrick gives us the message of the whole book in one breath. He says, in essence: people who tell their stories with wounds win pity, but people who tell their stories with scars inspire. Think about it well. A wound is fresh, it is bleeding, it is still hurting. A scar is healed, closed, permanent. Pity is cheap, but inspiration is powerful. Ade chooses to turn his wounds into scars, and that is the journey of reclamation and rise that the title is talking about. If you understand only one thing from this class, understand that line. It will answer theme questions, title questions, and even character questions for you.",
            "# THE MENTOR — MR FREDRICK\nMentor to Ade\nThe message:\nwounds → pity\nscars → inspiration\nTitle: reclaim + rise",
        ),
        (
            "The shape of the book",
            "Now, the shape of the book, and the examiner's mind. The novel has eleven chapters. It opens with a chapter called Reality Check and it closes with a chapter called Collision. If JAMB asks you, the novel opens with which chapter, you now know the answer. Then the kinds of questions they will ask: they will ask you about characters, who did what. They will ask about the plot, what happened and in what order. They will ask about themes: poverty, orphanhood, resilience, mentorship, ambition. They will ask about the narrator and the meaning of the title. And they will ask you to identify details: who dreams of becoming an eye doctor, who is the mentor, who is the friend fighting addiction. Facts, facts, facts. Read this novel with a pen in your hand, because small details carry big marks.",
            "# STRUCTURE\n11 chapters\nOpens: 'Reality Check'\nEnds: 'Collision'\n# QUESTION TYPES\nCharacters · Plot · Themes\nNarrator · Title · Details",
        ),
        (
            "How to study it",
            "How do you prepare, practically? Number one: when you register for JAMB 2027, the cost of this novel is already inside your registration fee. One thousand naira of the fee is for the reading text, so your CBT centre should give you your own copy. Do not leave the centre without your novel, and do not let anybody charge you extra for the same book. Number two: after this class, open the StudyForge library. We have a study guide on this same novel with the facts you must not forget. Number three: practice. StudyForge's AI can write you predicted 2027 questions on this novel, and the past question bank drills you on Use of English itself. My dear, reading once is entertainment. Reading plus practice is preparation.",
            "# HOW TO STUDY\n1. Collect your copy at registration\n(₦1,000 already in your fee)\n2. StudyForge library guide\n3. Practice: AI predicted questions\nReading + practice = preparation",
        ),
        (
            "Closing",
            "Let me close with this, my dear students. JAMB did not choose this book by accident. Every year, thousands of candidates sit that exam carrying real wounds: poverty, loss, a family that could not help them. This book is telling your own story, that your beginning does not decide your ending. Ade lost both parents, swallowed hardship, was falsely accused, and still he rose, aiming to become an eye doctor. So when you open that question paper and you see ten questions on Wounds to Wings, answer them well. And when you close the paper, remember Mr Fredrick's words: do not tell your story with wounds, tell it with scars. Your scars will inspire somebody. Class dismissed. Go and practice on StudyForge, and I will see you in the next classroom.",
            "# REMEMBER\nYour beginning does not\ndecide your ending\nWounds win pity — scars inspire\nNow go and practice\n# Class dismissed",
        ),
    ],
}

MATHS = {
    "slug": "simultaneous-equations-made-easy",
    "title": "Simultaneous equations made easy — two methods, clean numbers",
    "description": "The two methods JAMB, WAEC and NECO actually test — elimination and substitution — taught with clean, calculator-free numbers, then a real exam-style word problem solved step by step on the board.",
    "teacher": "Mr. Bello",
    "subject": "Mathematics",
    "exam": "jamb",
    "level": "JAMB · WAEC · NECO",
    "audio_mode": "device",
    "segments": [
        (
            "Welcome",
            "You are welcome to this StudyForge classroom. My name is Mr. Bello, and today I am teaching you simultaneous equations, one of the easiest marks you can collect in Mathematics, whether you are writing JAMB, WAEC or NECO. The word simultaneous simply means at the same time. So a pair of simultaneous equations is two equations, each with the same two unknowns, usually x and y, and the two equations must be satisfied at the same time. One equation alone cannot pin down both unknowns. It is when the two of them work together that we find the one pair of values that satisfies both at once. There are two methods you must know: elimination and substitution. Let us take them one after the other with clean numbers, the kind you will meet in the exam hall.",
            "# SIMULTANEOUS EQUATIONS\nTwo equations, two unknowns\nSame x and y in both\nBoth must hold at the same time\nTwo methods:\n1. Elimination\n2. Substitution",
        ),
        (
            "Elimination",
            "Method one: elimination. We add or subtract the equations so that one unknown disappears. Example: x plus y equals seven, and x minus y equals three. Look at the two equations. The y in the first is positive, and the y in the second is negative, so if we add the two equations, y will cancel. Add the left sides: x plus x gives two x. y minus y gives zero. Add the right sides: seven plus three gives ten. So two x equals ten, therefore x equals five. Now put x equals five back into the first equation: five plus y equals seven, so y equals two. That is all. Elimination is simply organized addition and subtraction. Nothing more.",
            "# ELIMINATION\nx + y = 7\nx − y = 3\nAdd the two equations:\n2x = 10\nx = 5\nThen: 5 + y = 7\ny = 2",
        ),
        (
            "Substitution",
            "Method two: substitution. Here, we make one unknown the subject in one equation, then substitute it into the other. Example: x equals two y, and three x plus y equals fourteen. The first equation already tells us x in terms of y, so we substitute it. Wherever you see x in the second equation, put two y. Three times two y is six y, plus y is seven y. So seven y equals fourteen, and y equals two. Then x equals two y, which is two times two, so x equals four. Substitution is very handy when one equation already gives you one unknown directly. In the exam, look first for that gift.",
            "# SUBSTITUTION\nx = 2y\n3x + y = 14\nPut 2y wherever you see x:\n6y + y = 14\n7y = 14 → y = 2\nx = 2 × 2 = 4",
        ),
        (
            "Always check",
            "Now, the habit that saves marks: checking. After solving, take your answers and substitute them back into both original equations, not just one. Let us check x equals four and y equals two in our substitution example. First equation: x equals two y means four equals two times two, which is four. True. Second equation: three x plus y means three times four plus two, which is twelve plus two, fourteen. True. If both come out true, your answer is correct, and you walk out of that exam hall with confidence. If one comes out false, do not panic, just rework it. Checking takes thirty seconds and it has saved many students from careless mistakes.",
            "# CHECK YOUR ANSWER\nx = 4, y = 2\nEquation 1: 4 = 2×2 ✓\nEquation 2: 3(4) + 2 = 14 ✓\nBoth true → correct!\n30 seconds, saves marks",
        ),
        (
            "Word problem",
            "Now the type that frightens people: the word problem. Listen: the sum of two numbers is fifteen, and their difference is three. Find the numbers. Step one, define your unknowns: let the numbers be x and y. Step two, translate the English into mathematics. The sum is fifteen becomes x plus y equals fifteen. The difference is three becomes x minus y equals three. Step three, solve. Add the two equations: two x equals eighteen, so x equals nine. Then y equals fifteen minus nine, which is six. The numbers are nine and six. Word problems are just translation exercises. Define, translate, solve, check. Four steps, every single time.",
            "# WORD PROBLEM\nSum = 15, Difference = 3\nLet the numbers be x and y\nx + y = 15\nx − y = 3\nAdd: 2x = 18 → x = 9\ny = 6\nNumbers: 9 and 6",
        ),
        (
            "Closing",
            "Let me close like this. Simultaneous equations is not a hard topic. The examiners give you clean numbers on purpose, because they are testing method, not muscle. Two methods: elimination when the signs are set up for adding or subtracting, substitution when one equation hands you one unknown directly. Then define, translate, solve, and check. On StudyForge, go to the Mathematics subject page right now and practice. Start mixed practice with past questions, then let the AI write you a predicted set. Twenty minutes a day on this topic and it becomes free marks for you. Class dismissed. Go and collect your marks.",
            "# SUMMARY\nElimination — signs cancel\nSubstitution — one is a gift\nWord problems: define,\ntranslate, solve, check\nClean numbers = free marks\n# Class dismissed",
        ),
    ],
}

ENGLISH = {
    "slug": "jamb-use-of-english-ten-marks",
    "title": "JAMB Use of English — how the paper is built and where the marks hide",
    "description": "The 2027 Use of English paper, structure by structure: comprehension and cloze, lexis and structure, oral forms, and the ten questions from the reading text — plus how to spend your seconds wisely.",
    "teacher": "Mrs. Bala",
    "subject": "Use of English",
    "exam": "jamb",
    "level": "JAMB 2027",
    "audio_mode": "device",
    "segments": [
        (
            "Welcome",
            "You are welcome to this StudyForge classroom. My name is Mrs. Bala, and this class is for every single JAMB candidate, because Use of English is compulsory for everybody. Sixty questions in that paper, and from 2027 about ten of them come from the prescribed novel, Wounds to Wings by Samuel Adekoya. The paper is built in three main parts. Section A is comprehension: one passage, five questions, and a cloze passage with ten questions, plus the ten questions from the novel. Section B is lexis and structure, twenty five questions: synonyms, antonyms, sentence completion, grammar. Section C is oral forms, ten questions on vowels, consonants, rhymes and stress. Know the map of the paper, and you will never be surprised inside the hall.",
            "# USE OF ENGLISH — 60 QUESTIONS\nSection A: Comprehension\npassage 5 · cloze 10 · novel 10\nSection B: Lexis & Structure 25\nSection C: Oral Forms 10\nCompulsory for EVERY candidate",
        ),
        (
            "The novel questions",
            "Let us start with the sweetest part: the ten questions from the reading text. These are the most predictable marks in the whole exam. They ask about characters, plot, the narrator, themes, the title, and small details. For 2027, know the novel we have on ground: Wounds to Wings. Ade is the narrator, a boy who lost both parents. Mrs Deji is the cruel guardian. Mr Fredrick is the mentor whose words about wounds and scars carry the message of the book. Jimmy battles addiction. Ade dreams of becoming an eye doctor. Master these facts and the ten questions begin to feel like a gift. StudyForge has a full class on the novel and a library guide. Use them.",
            "# THE 10 NOVEL QUESTIONS\nMost predictable marks!\nCharacters · Plot · Narrator\nThemes · Title · Details\nWounds to Wings (2027):\nAde narrates · Mrs Deji cruel\nMr Fredrick mentor · Jimmy addiction\nAde dreams: EYE DOCTOR",
        ),
        (
            "Comprehension & cloze",
            "Section A, the comprehension passage and the cloze test. For the passage: read the questions first, before reading the passage. Yes, you heard me. Read the questions first, so that when you read the passage, your eyes know exactly what they are hunting for. The answers are inside the passage; the examiner is testing locating and understanding, not your general knowledge. For the cloze test, one passage with ten gaps: before you choose any option, read the whole sentence, and where needed the sentence after it, because the clue is usually sitting right there. Context, context, context. Never choose an option because it sounds big. Choose it because the sentence around the gap demands it.",
            "# COMPREHENSION\nRead the QUESTIONS first\nAnswers are IN the passage\n# CLOZE TEST\nRead the whole sentence\nThe clue is nearby\nContext decides, not big words",
        ),
        (
            "Lexis, structure & oral forms",
            "Section B, lexis and structure. The synonym and antonym questions: when they ask which word is nearest in meaning, build a sentence with the questioned word, then test each option inside that same sentence. The wrong options are usually correct words in the wrong company. For sentence completion and grammar, let agreement guide you: subject and verb, tense, preposition. Then Section C, oral forms, ten easy marks that people neglect. Vowels and consonants, rhymes, word stress. Two minutes a day reading the oral forms section of your textbook will secure them. Do not leave free marks inside the hall because you spent all your time on the novel alone. Balance your preparation.",
            "# LEXIS & STRUCTURE\nSynonyms: test each option\nin your own sentence\nAgreement · tense · preposition\n# ORAL FORMS — 10 free marks\nVowels · consonants\nRhymes · word stress\n2 minutes daily",
        ),
        (
            "Time & closing",
            "Finally, time. The whole UTME is two hours for one hundred and eighty questions across your four subjects, so budget roughly forty seconds per question on average. English first, and if a question is delaying you, mark it, move on, and come back. Answer everything, because JAMB does not subtract marks for wrong answers. So the strategy is simple: the ten novel questions are your most secure marks, secure them first. Comprehension next, because the answers are printed in front of you. Then lexis and structure, then oral forms. On StudyForge, drill the past questions and let the AI write you a predicted 2027 set. Practice until the paper feels like an old friend. Class dismissed, go and collect your marks.",
            "# TIME STRATEGY\n2 hours · 180 questions\n≈ 40 seconds per question\nNo negative marking:\nANSWER EVERYTHING\nOrder: novel → comprehension\n→ lexis → oral forms\n# Class dismissed",
        ),
    ],
}

LESSONS = [W2W, MATHS, ENGLISH]


def lesson_sql() -> list[str]:
    out = []
    for lesson in LESSONS:
        dur = sum(max(8000, int(len(s) / 15 * 1000)) for _, s, _ in lesson["segments"]) // 1000
        out.append(
            f"INSERT OR IGNORE INTO classrooms (id, slug, title, description, teacher_name, subject, exam_slug, level, accent, audio_mode, duration_seconds, is_published) VALUES "
            f"('{rid('c-' + lesson['slug'])}', '{lesson['slug']}', '{esc(lesson['title'])}', '{esc(lesson['description'])}', "
            f"'{esc(lesson['teacher'])}', '{esc(lesson['subject'])}', '{lesson['exam']}', '{esc(lesson['level'])}', 'Nigerian English', "
            f"'{lesson['audio_mode']}', {dur}, 1);"
        )
        for i, (heading, speech, board) in enumerate(lesson["segments"], 1):
            dur_ms = max(8000, int(len(speech) / 15 * 1000))
            out.append(
                f"INSERT OR IGNORE INTO lesson_segments (id, classroom_id, position, heading, speech, board, audio_url, duration_ms) VALUES "
                f"('{rid('s-' + lesson['slug'] + '-' + str(i))}', '{rid('c-' + lesson['slug'])}', {i}, '{esc(heading)}', '{esc(speech)}', "
                f"'{esc(board)}', NULL, {dur_ms});"
            )
    return out


# ---------------------------------------------------------------- library
def T(slug, exam, category, title, author, yf, yt, summary, pd=0, full=None, url=None, sort=0):
    return (
        f"INSERT OR IGNORE INTO library_texts (id, slug, exam_slug, category, title, author, year_from, year_to, summary_md, public_domain, full_text, source_url, sort) VALUES "
        f"('{rid('l-' + slug)}', '{slug}', '{exam}', '{esc(category)}', '{esc(title)}', '{esc(author)}', {yf}, {yt}, '{esc(summary)}', {pd}, "
        f"{'NULL' if full is None else chr(39) + esc(full) + chr(39)}, {'NULL' if url is None else chr(39) + url + chr(39)}, {sort});"
    )

BYRON = """She walks in beauty, like the night
Of cloudless climes and starry skies;
And all that's best of dark and bright
Meet in her aspect and her eyes;
Thus mellowed to that tender light
Which heaven to gaudy day denies.

One shade the more, one ray the less,
Had half impaired the nameless grace
Which waves in every raven tress,
Or softly lightens o'er her face;
Where thoughts serenely sweet express
How pure, how dear their dwelling-place.

And on that cheek, and o'er that brow,
So soft, so calm, yet eloquent,
The smiles that win, the tints that glow,
But tell of days in goodness spent,
A mind at peace with all below,
A heart whose love is innocent!"""

DONNE = """I wonder, by my troth, what thou and I
Did, till we loved? Were we not weaned till then?
But sucked on country pleasures, childishly?
Or snorted we in the Seven Sleepers' den?
'Twas so; but this, all pleasures fancies be.
If ever any beauty I did see,
Which I desired, and got, 'twas but a dream of thee.

And now good-morrow to our waking souls,
Which watch not one another out of fear;
For love, all love of other sights controls,
And makes one little room an everywhere.
Let sea-discoverers to new worlds have gone,
Let maps to other, worlds on worlds have shown,
Let us possess one world; each hath one, and is one.

Where can we find two better hemispheres,
Without sharp north, without declining west?
Whatever dies, was not mixed equally;
If our two loves be one, or, thou and I
Love so alike, that none do slacken, none can die."""

LIBRARY = [
    # ---- JAMB reading texts
    T("wounds-to-wings", "jamb", "Reading text", "Wounds to Wings: A Journey of Reclamation and Rise", "Samuel Adekoya", 2027, 2027,
      "The JAMB 2027 UTME reading text, named in JAMB's sales notice of 4 December 2026 and tested on every candidate whatever their course (about 10 of the 60 Use of English questions).\n\n"
      "## The facts examiners test\n"
      "- Author: Samuel Adekoya (JAMB lists him as Adekoka Samuel Ebunoluwa — a young Nigerian nurse); publisher Centurion Communication.\n"
      "- Narrator: Ade, a boy telling the story in the first person.\n"
      "- Plot: orphaned as a teenager, Ade lives with his uncle's wife Mrs Deji, who treats him cruelly and turns him into a street hawker; he is falsely accused (Mrs Bunmi) and thrown out, yet holds on to his dream of becoming an eye doctor.\n"
      "- Mentor: Mr Fredrick — 'people who tell their stories with wounds win pity, but people who tell them with scars inspire.'\n"
      "- Also: Jimmy struggles with addiction; eleven chapters, opening with 'Reality Check' and ending with 'Collision'.\n\n"
      "## How to read it\n"
      "Collect your copy at registration (₦1,000 of your fee covers it), read with a pen, and drill the facts with the AI classroom and predicted 2027 questions on StudyForge."),
    T("the-lekki-headmaster", "jamb", "Reading text", "The Lekki Headmaster", "Kabir Alabi Garba", 2025, 2026,
      "The JAMB reading text for 2025 and 2026 UTME, now a past text — useful background and still examined in banks of practice questions.\n\n"
      "Set around a school community in modern Lagos, the novel follows a dedicated headmaster whose commitment to his pupils meets the realities of class, money and politics in a fast-changing city. Themes to hold onto: education as service, integrity versus compromise, community and change.\n\n"
      "If you wrote or are drilling 2025–2026 papers, treat the characters and their motivations as the question focus: what the headmaster wants, what stands in his way, and what each choice costs."),
    T("the-life-changer", "jamb", "Reading text", "The Life Changer", "Khadija Abubakar Jalil", 2021, 2024,
      "JAMB's reading text for 2021–2024, still the most drilled novel in practice banks.\n\n"
      "The story centres on Ummi and her family, framed around her son Omar's admission into university — the moment that opens the door to Ummi's own memories of university life, her roommates (the bold Salma among them) and the lessons that changed her.\n\n"
      "## What examiners ask\n"
      "- Narrator and point of view; the family members and their traits; the university episodes and their moral lessons.\n- Themes: education as transformation (the 'life changer'), parental guidance, campus life, integrity and consequence."),
    # ---- WAEC 2026–2030
    T("antony-and-cleopatra", "waec", "Shakespearean text", "Antony and Cleopatra", "William Shakespeare", 2026, 2030,
      "The Shakespearean text for WASSCE 2026–2030. Paper 1 sets about twenty context questions on it — theme, characterisation, style and setting — so mastery of the story is direct marks.\n\n"
      "Mark Antony, one of Rome's three rulers, is captivated by Cleopatra, Egypt's queen, and neglects duty and wife (Octavia) for the pleasure of Alexandria. Octavius Caesar warrs against him; Antony's forces lose at Actium, his fortunes collapse, and the lovers die — Cleopatra by her own hand with the asp.\n\n"
      "## Exam angle\nRome (duty, order, restraint) versus Egypt (passion, excess, sensuality); honour and reputation; the tragic hero undone by love; imagery of strength melting to weakness.",
      pd=1, url="https://www.gutenberg.org/ebooks/search/?query=antony+cleopatra", sort=1),
    T("so-the-path-does-not-die", "waec", "African prose", "So the Path Does Not Die", "Pede Hollist", 2026, 2030,
      "A Sierra Leonean novel on tradition versus progress. Finaba, a girl from a tradition-bound home, and her family's clash over female circumcision drive the story — her mother's resistance sets her on a different path through education, exile in America, and return.\n\n"
      "## Exam angle\nTradition and human rights; the girl-child and education; diaspora and return; the title's meaning: a life path that refuses to be cut off."),
    T("redemption-road", "waec", "African prose", "Redemption Road", "Elma Shaw", 2026, 2030,
      "A Liberian novel of civil war and healing. Bendu Johnson, a survivor of abuse during the war, becomes an advocate for women and children as Liberia struggles toward justice and peace.\n\n"
      "## Exam angle\nWar trauma and recovery; justice versus revenge; women's strength; the meaning of 'redemption' — what each character must do to be set free.", sort=2),
    T("to-kill-a-mockingbird", "waec", "Non-African prose", "To Kill a Mockingbird", "Harper Lee", 2026, 2030,
      "Scout Finch narrates her childhood in Maycomb, a sleepy Alabama town, where her father Atticus — a lawyer of quiet integrity — defends Tom Robinson, a Black man falsely accused of raping a white woman.\n\n"
      "## Exam angle\nRacial injustice and moral courage; the mockingbird symbol (innocence destroyed — Tom Robinson and Boo Radley); growing up; Atticus as the moral centre; the children's journey from fear of Boo Radley to understanding.", sort=1),
    T("path-of-lucas", "waec", "Non-African prose", "Path of Lucas: The Journey He Endured", "Susanne Bellefeuille", 2026, 2030,
      "The second non-African prose text on the WASSCE 2026–2030 list, less widely documented than the classics — so lean on your teacher's notes and the guided reading.\n\n"
      "It follows Lucas's journey through hardship and family bonds, testing endurance, love and the choices that shape a life. Focus on the sequence of events in his journey, the people who help or hinder him, and what the journey costs and teaches him.", sort=2),
    T("once-upon-an-elephant", "waec", "African drama", "Once Upon an Elephant", "Bosede Ademilua-Afolayan", 2026, 2030,
      "A Nigerian play satirising power and its worshippers. The elephant of the title looms over a community whose members jostle for position around it — a pointed comedy about sycophancy, opportunism and what society will trade for favour.\n\n"
      "## Exam angle\nSatire of leadership and followership; the elephant as symbol; character types (the opportunist, the truth-teller, the silent crowd); dramatic irony and humour with a message.", sort=1),
    T("the-marriage-of-anansewa", "waec", "African drama", "The Marriage of Anansewa", "Efua Sutherland", 2026, 2030,
      "A Ghanaian comedy of trickery. The spider-man Ananse, Ghana's famous folk trickster, 'sells' his daughter Anansewa in marriage to four chiefs at once — then must escape the trap he has built when the chiefs converge on the same engagement ceremony.\n\n"
      "## Exam angle\nAnanse as the trickster undone by his own greed; the Anansegirl awakening (Anansewa finds her own voice); satire on polygamous ambition and materialism; music and storytelling conventions of Ghanaian drama.", sort=2),
    T("an-inspector-calls", "waec", "Non-African drama", "An Inspector Calls", "J. B. Priestley", 2026, 2030,
      "The prosperous Birling family's dinner is interrupted by Inspector Goole, who reveals that a young working-class woman, Eva Smith, has died — and that every member of the family helped push her there. The play is a moral puzzle that leaves the family arguing whether the 'inspector' was real, and whether that even matters.\n\n"
      "## Exam angle\nCollective responsibility ('we are members of one body'); generational contrast (the young Sheila and Eric change, the old do not); capitalism versus social duty; the Inspector as moral voice; dramatic irony via the 1912/1945 time gap.", sort=1),
    T("a-man-for-all-seasons", "waec", "Non-African drama", "A Man for All Seasons", "Robert Bolt", 2026, 2030,
      "Sir Thomas More, Lord Chancellor of England, refuses to bless King Henry VIII's divorce and break from Rome — not out of rebellion but conscience. Torn between loyalty to king and to God, More chooses silence, prison and finally the scaffold over an oath he cannot honestly swear.\n\n"
      "## Exam angle\nConscience versus power; the Common Man as narrator/commentator; Richard Rich's corruption as foil ('it profits a man nothing to give his soul for the whole world… but for Wales?'); integrity that costs everything.", sort=2),
    T("once-upon-a-time-okara", "waec", "African poetry", "Once Upon a Time", "Gabriel Okara", 2026, 2030,
      "A father laments the false, learned smiles of adulthood — 'they used to laugh with their hearts… now they only laugh with their teeth' — and resolves to relearn how to be natural, even childlike, again.\n\n"
      "## Exam angle\nSincerity lost to modern society; the father-son relationship; the repetition of 'once upon a time' as the rhythm of lost innocence; contrast of past and present; the closing wish to unlearn hypocrisy.", sort=1),
    T("new-tongue", "waec", "African poetry", "New Tongue", "Elizabeth L. A. Kamara", 2026, 2030,
      "A Sierra Leonean poem from the WASSCE 2026–2030 African poetry list. It explores the power of speech reborn — a tongue that finds a new voice, new confidence, new purpose.\n\n"
      "## Exam angle\nVoice and identity; what the 'new tongue' gains and what it replaces; imagery of speech and silence; the speaker's transformation. Pair it with your teacher's notes on the lines your class focused on.", sort=2),
    T("night-soyinka", "waec", "African poetry", "Night", "Wole Soyinka", 2026, 2030,
      "Soyinka's short meditation on night — its mystery, its menace, and what humans do under its cover. Night is personified as a living presence whose hand 'dashes' through the dark.\n\n"
      "## Exam angle\nPersonification of night; contrast of day's honesty with night's cover for human wickedness; the ironic question 'who shall...'; sound and rhythm; Soyinka's precise, startling imagery.", sort=3),
    T("not-my-business", "waec", "African poetry", "Not My Business", "Niyi Osundare", 2026, 2030,
      "A political parable in stanzas: the speaker stays indifferent as the security state beats Akanni, drags Danladi, sacks the house of Chinwe — 'what business of mine is it?' — until the jeep finally comes for the speaker himself.\n\n"
      "## Exam angle\nDictatorship and complicity; the rhythm of the repeated refrain; food-and-kitchen imagery framing the speaker's selfish comfort; the twist of the last stanza; the poem as warning to every 'by-stander'.", sort=4),
    T("hearty-garlands", "waec", "African poetry", "Hearty Garlands", "S. O. H. Afriyie-Vidza", 2026, 2030,
      "From the WASSCE 2026–2030 African poetry list. The poem works through the image of garlands offered from the heart — what is given, what it costs, and what it says about giver and receiver.\n\n"
      "## Exam angle\nThe garland as symbol of honour and offering; tone and address; the emotional turn of the poem. Work through the exact lines with your teacher's notes and the past questions on this list.", sort=5),
    T("the-breast-of-the-sea", "waec", "African poetry", "The Breast of the Sea", "Syl Cheney-Coker", 2026, 2030,
      "The Sierra Leonean poet addresses the sea — its vastness, nurture and indifference — as a mother figure for the continent's history.\n\n"
      "## Exam angle\nThe sea as mother/nature (the 'breast' image of nourishment); imagery of expanse and eternity; the relationship between the speaker and the sea; sound and sweep of the lines.", sort=6),
    T("she-walks-in-beauty", "waec", "Non-African poetry", "She Walks in Beauty", "Lord Byron", 2026, 2030,
      "Byron's celebration of a woman whose beauty is a calm harmony of dark and bright — outward loveliness as the sign of an innocent, peaceful heart.\n\n"
      "## Exam angle\nThe opening simile (night/cloudless climes); the balance of light and dark through all three stanzas; inner virtue matching outer beauty; the closing 'a mind at peace… a heart whose love is innocent'.\n\nThe full text is below — it is in the public domain.",
      pd=1, full=BYRON, sort=1),
    T("the-nuns-priests-tale", "waec", "Non-African poetry", "The Nun's Priest's Tale", "Geoffrey Chaucer (shortened)", 2026, 2030,
      "A mock-heroic beast fable from The Canterbury Tales: the proud cock Chauntecleer, flattered by the fox, is caught — then returns the trick and escapes. Behind the animal comedy sits a joke about flattery, dreams, and human vanity.\n\n"
      "## Exam angle\nMock-heroic style (grand language for farmyard animals); flattery and pride as the trap; the dream debate; the narrator's ironic moral 'taketh the fruit, and leave the chaff'; the shortened version's plot order.", sort=2),
    T("digging", "waec", "Non-African poetry", "Digging", "Seamus Heaney", 2026, 2030,
      "Heaney watches his father dig potato drills and remembers his grandfather cutting turf — then accepts that his own tool is not the spade but the pen: 'Between my finger and my thumb / The squat pen rests. I'll dig with it.'\n\n"
      "## Exam angle\nThe pen as spade (inheritance redirected, not abandoned); sensory detail of the digging; the window as the frame between generations; the poem as a definition of the poet's vocation.", sort=3),
    T("still-i-rise", "waec", "Non-African poetry", "Still I Rise", "Maya Angelou", 2026, 2030,
      "The speaker answers oppression with defiant joy — 'You may trod me in the very dirt / But still, like dust, I'll rise' — swaggering through the questions of her persecutors toward inevitable rising.\n\n"
      "## Exam angle\nRefrain and repetition as engine of defiance; similes (dust, air, ocean, gold); the address to the oppressor; the shift to the ancestors' gift; tone that refuses pity.", sort=4),
    T("the-telephone-call", "waec", "Non-African poetry", "The Telephone Call", "Fleur Adcock", 2026, 2030,
      "A short, unsettling poem about an anonymous late call: the caller claims a connection, and the speaker plays a dangerous game with the voice on the line.\n\n"
      "## Exam angle\nSuspense built through ordinary detail; the caller's presumptions and the speaker's shifting responses; ambiguity of who is in control; the ending's unease. Rely on your class's line-by-line notes.", sort=5),
    T("the-stone", "waec", "Non-African poetry", "The Stone", "Wilfrid Wilson Gibson", 2026, 2030,
      "From the WASSCE 2026–2030 non-African poetry list. Gibson's spare, plain style uses the stone as a quiet, loaded symbol of endurance and indifference.\n\n"
      "## Exam angle\nThe stone's meaning as it moves through the poem; plain diction and short lines; what the stone witnesses; tone. Anchor your revision on the actual lines taught in class and past questions on this list.", sort=6),
    # ---- NECO (2021–2025 cycle, still current)
    T("second-class-citizen", "neco", "African prose", "Second Class Citizen", "Buchi Emecheta", 2024, 2026,
      "Adah, a determined Igbo girl from Lagos, dreams of education, marries Francis, and follows him to London — where she discovers she is a 'second-class citizen' twice over: as a woman and as a Black immigrant in 1960s Britain.\n\n"
      "## Exam angle\nSexism and racism as double burden; Adah's ambition versus Francis's smallness; the cost of keeping the family going; the Pa's grooming and Adah's endurance; the title's meaning.", sort=1),
    T("unexpected-joy-at-dawn", "neco", "African prose", "Unexpected Joy at Dawn", "Alex Agyei-Agyiri", 2024, 2026,
      "Brother and sister Nii and Mama Orojo, separated as children by the Ghana–Nigeria expulsions of the 1980s, search for each other across two countries — a story of migration, identity and family re-found.\n\n"
      "## Exam angle\nThe expulsions as history inside the story; identity and belonging; faith and its leaders (Pastor Osofo); the twists of the reunion; the meaning of the title's 'unexpected joy'.", sort=2),
    T("wuthering-heights", "neco", "Non-African prose", "Wuthering Heights", "Emily Brontë", 2024, 2026,
      "On the Yorkshire moors, the foundling Heathcliff and Catherine Earnshaw love each other destructively; her choice of comfortable marriage over him lights a fire of revenge that burns through two families and two generations.\n\n"
      "## Exam angle\nLove as destruction; revenge completing its full circle; nature (the moors) versus civilisation; the double frame of narrators (Lockwood and Nelly); Heathcliff as Byronic anti-hero.", sort=1),
    T("invisible-man", "neco", "Non-African prose", "Invisible Man", "Ralph Ellison", 2024, 2026,
      "An unnamed Black narrator in mid-century America describes his invisibility — seen through, not seen — from a southern boys' scholarship to the Brotherhood's politics in Harlem, ending in his underground hole full of light.\n\n"
      "## Exam angle\nInvisibility as metaphor (prejudice blinding the looker); the battle royal and the scholarship's poisoned gift; the grandfather's advice; the Brotherhood's use and disposal; identity as choice at the end.", sort=2),
    T("let-me-die-alone", "neco", "African drama", "Let Me Die Alone", "John K. Kargbo", 2024, 2026,
      "A Sierra Leonean drama of widowhood and injustice: the widow Gbanabom is stripped of home and dignity by custom and by grasping relatives, and the play asks what remains for her when society takes everything.\n\n"
      "## Exam angle\nWidowhood rites under the microscope; the clash of custom and compassion; the greed of the powerful; the title's cry — dignity in death versus injustice in life.", sort=1),
    T("the-lion-and-the-jewel", "neco", "African drama", "The Lion and the Jewel", "Wole Soyinka", 2024, 2026,
      "In the Yoruba village of Ilujinle, the young schoolteacher Lakunle courts the beautiful Sidi with 'civilised' words while refusing to pay her bride-price — and the old Bale, Baroka, the lion, quietly wins her with cunning (and the stamped 'vore' image that flatters her vanity).\n\n"
      "## Exam angle\nTradition versus modernity (and who really wins); Baroka's trickery (the false rumour of his impotence); Lakunle's imported civilisation as comedy; Sidi's choice; dance, song and mime in the plot.", sort=2),
    T("look-back-in-anger", "neco", "Non-African drama", "Look Back in Anger", "John Osborne", 2024, 2026,
      "Jimmy Porter — educated, bitter, working in a sweet-stall — rages at his upper-class wife Alison, her friend Helena, and a post-war England that promised everything and delivered a stall in the market. The bear-and-squirrel game and Alison's return end the play on a fragile truce.\n\n"
      "## Exam angle\nThe 'angry young man' and class resentment; love and cruelty in the same breath; the bear/squirrel game as escape; Alison's loss and return; the trumpet as Jimmy's one tenderness.", sort=1),
    T("fences", "neco", "Non-African drama", "Fences", "August Wilson", 2024, 2026,
      "Troy Maxson, a Black garbage-collector denied Major-League baseball by his era, builds fences — against death, against his son Cory's football dream, against the truth of his affair — while his wife Rose asks only that he stay in the yard of the family.\n\n"
      "## Exam angle\nThe fence as symbol (keeping out, keeping in); Troy's baseball bitterness shaping his fatherhood; Rose's endurance and her final refusal; Gabriel the angel and the gates of heaven; the Pitt cycle's 1950s Black American life.", sort=2),
    T("a-midsummer-nights-dream", "neco", "Non-African drama", "A Midsummer Night's Dream", "William Shakespeare", 2024, 2026,
      "Four young lovers flee into an enchanted wood where the fairy king and queen quarrel, a mischievous sprite mis-applies a love-juice, and an amateur theatre company (one of them transformed into an ass) stumbles through the rehearsal of a play.\n\n"
      "## Exam angle\nThe dream-frame and love's irrationality; the forest versus the court; Bottom's transformation and the play-within-a-play's comedy; Puck's epilogue. NECO sets objective/context questions on drama with this text.",
      pd=1, url="https://www.gutenberg.org/ebooks/search/?query=midsummer+night%27s+dream", sort=3),
    T("black-woman", "neco", "African poetry", "Black Woman", "Léopold Sédar Senghor", 2024, 2026,
      "The Senegalese president-poet celebrates the Black woman as Africa itself — 'Naked woman, black woman, clothed with your colour which is life' — mother, lover and land in one.\n\n"
      "## Exam angle\nThe woman-as-Africa metaphor; colour and life imagery; the movement of the address (praise → intimacy → promise); Negritude's affirmation of Black beauty.", sort=1),
    T("the-leader-and-the-led", "neco", "African poetry", "The Leader and the Led", "Niyi Osundare", 2024, 2026,
      "An animal fable of leadership: the lion is too authoritarian, the hyena and the rest too cruel or too meek — until the forest accepts that the leader the pack craves 'treads forcefully, but leaves no hoofprints'.\n\n"
      "## Exam angle\nSatire on Nigerian leadership; the tally of rejected animals and their vices; the qualities of the ideal leader in the closing lines; the fable form carrying a political lesson.", sort=2),
    T("the-grieved-lands", "neco", "African poetry", "The Grieved Lands", "Agostinho Neto", 2024, 2026,
      "Angola's poet-president grieves for Africa — lands grieved by slave ships, colonial theft and war — yet ends with the grieved lands 'blossoming' anew: grief that does not end in despair.\n\n"
      "## Exam angle\nPersonification of the lands; the slave-ship and colonial imagery; the turn to hope and rebirth; repetition building a lament's rhythm.", sort=3),
    T("the-song-of-the-woman-of-my-land", "neco", "African poetry", "The Song of the Woman of my Land", "Oumar Farouk Sesay", 2024, 2026,
      "A poem of Sierra Leonean women's suffering and song: the woman's pain is carried in song so that even time and death cannot silence it — the song outlives the singer.\n\n"
      "## Exam angle\nSong as survival and witness; imagery of suffering transformed into music; the woman as representative of a people; the power given to the artist who records it.", sort=4),
    T("raider-of-the-treasure-trove", "neco", "African poetry", "Raider of the Treasure Trove", "Lade Wosomu", 2024, 2026,
      "The poem names 'rage' as the raider that loots the heart's treasure — calm, clarity, joy — and warns that the choice between rage and inner peace is a choice about life itself.\n\n"
      "## Exam angle\nRage personified as a robber; the 'treasure trove' as the inner self; the repeated counsel to guard your calm; the connection between temperament and health/destiny.", sort=5),
    T("a-government-driver-on-his-retirement", "neco", "African poetry", "A Government Driver on His Retirement", "Onu Chibuike", 2024, 2026,
      "After thirty-five loyal years, the government driver finally receives his due, is free to drive himself — and celebrates his freedom so hard on his first night of liberty that the poem's ending is pure tragic irony.\n\n"
      "## Exam angle\nIrony of the ending; freedom that arrives too late or too briefly; 'faithful servant' duty and its poor rewards; the celebration-turned-dirge.", sort=6),
    T("the-good-morrow", "neco", "Non-African poetry", "The Good-Morrow", "John Donne", 2024, 2026,
      "Donne's lovers wake into a love that makes 'one little room an everywhere' — the whole poem argues that true love is a world sufficient to itself, and cannot die.\n\n"
      "## Exam angle\nThe waking metaphor; the Seven Sleepers allusion; the maps/new-world imagery of exploration replaced by the shared world; the compass of 'two better hemispheres'; logical argument inside passion.\n\nThe full text is below — it is in the public domain.",
      pd=1, full=DONNE, sort=1),
    T("caged-bird", "neco", "Non-African poetry", "Caged Bird", "Maya Angelou", 2024, 2026,
      "Two birds in counterpoint: the free bird claims the sky while the caged bird, feet tied, can only open his throat to sing — of freedom.\n\n"
      "## Exam angle\nThe alternating structure (free bird's ease / caged bird's restraint); the song as the only freedom available; what the cage stands for; the poem's restraint in never naming the oppressor directly.", sort=2),
    T("the-journey-of-the-magi", "neco", "Non-African poetry", "The Journey of the Magi", "T. S. Eliot", 2024, 2026,
      "One of the three wise men remembers the hard journey to Bethlehem — 'A cold coming we had of it' — and confesses that finding the birth of the new faith meant the death of his old world, leaving him uneasy in his own kingdom.\n\n"
      "## Exam angle\nThe journey as spiritual crisis, not Christmas card; birth and death yoked together; the dramatic monologue of an old king; Eliot's conversion behind the poem.", sort=3),
    T("do-not-go-gentle", "neco", "Non-African poetry", "Do Not Go Gentle into That Good Night", "Dylan Thomas", 2024, 2026,
      "A son begs his dying father — and by extension every man — to 'rage, rage against the dying of the light': wise men, good men, wild men and grave men all shown failing to accept death quietly.\n\n"
      "## Exam angle\nThe villanelle's strict form against its raw emotion; the four types of men and their regrets; light and dark (night) as life and death; the direct address to the father in the last stanza.", sort=4),
    T("binsey-poplars", "neco", "Non-African poetry", "Binsey Poplars (felled 1879)", "Gerard Manley Hopkins", 2024, 2026,
      "Hopkins grieves the felling of a row of poplars: nature's delicate 'dappled' beauty, once cut, cannot be undone — 'After-comers cannot guess the beauty been'.\n\n"
      "## Exam angle\nMan's blindness ('we have not wept') and what the eye takes for granted; the exact, loving description of the trees; sprig rhythm and alliteration; the poem as early environmental lament.", sort=5),
    T("bat", "neco", "Non-African poetry", "Bat", "D. H. Lawrence", 2024, 2026,
      "An evening swallow-dance darkens into horror as Lawrence realises the flying things are bats, not birds — and the poem tips from beauty to disgust at the 'winged mice' that fly 'unclean'.\n\n"
      "## Exam angle\nThe swing of tone (delight → loathing); bats versus swallows/pipistrelles; the 'dark air-life' the poet cannot accept; how one small realization rewrites a whole scene.", sort=6),
]


if __name__ == "__main__":
    import sys

    if "--json" in sys.argv:
        # Statement list for the D1 REST API applier (handles semicolons
        # inside poem text, which wrangler --file cannot).
        import json

        print(json.dumps(lesson_sql() + LIBRARY))
    else:
        print("-- 012 seed: AI classrooms + library (idempotent INSERT OR IGNORE)")
        print("BEGIN TRANSACTION;")
        for stmt in lesson_sql():
            print(stmt)
        for stmt in LIBRARY:
            print(stmt)
        print("COMMIT;")
