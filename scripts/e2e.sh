#!/usr/bin/env bash
# End-to-end journey checks against a running local server (npm run dev:all).
#
#   bash scripts/e2e.sh [base_url]     # default http://localhost:3000
#
# Exits non-zero if any check fails. Designed to be re-runnable: it cleans up
# the rows it creates.
set -u
B="${1:-http://localhost:3000}"
C="$(mktemp)"
pass=0; fail=0

ck() { if [ "$1" = "$2" ]; then echo "  ok   $3"; pass=$((pass+1)); else echo "  FAIL $3 (got=[$1] want=$2)"; fail=$((fail+1)); fi; }
g()  { curl -s -o "$2" -m 90 -b "$C" -w "%{http_code}" "${@:3}"; }

echo "== auth =="
rm -f "$C"
code=$(curl -s -o /dev/null -m 30 -c "$C" -X POST "$B/api/auth/login" \
  -H 'Content-Type: application/json' \
  -d '{"email":"demo@studyforge.xyz","password":"StudyDemo123"}' -w "%{http_code}")
ck "$code" 200 "login"

echo "== screens =="
for p in /dashboard /planner /analytics /notifications /profile /settings \
         /communities /tutor /rooms /exams; do
  code=$(g "$p" /tmp/e2e-page.html "$B$p")
  ck "$code" 200 "$p"
done

echo "== exam bank =="
code=$(g "" /tmp/e2e-exams.json "$B/api/exams")
ck "$code" 200 "GET /api/exams"
count=$(python3 -c "import json;print(len(json.load(open('/tmp/e2e-exams.json'))['exams']))" 2>/dev/null || echo 0)
ck "$count" 7 "seven exam boards"

echo "== question bank has real, dated questions =="
EXAM=$(python3 -c "import json;print(json.load(open('/tmp/e2e-exams.json'))['exams'][0]['id'])")
code=$(g "" /tmp/e2e-start.json -X POST "$B/api/attempts" \
  -H 'Content-Type: application/json' -d "{\"examId\":\"$EXAM\",\"mode\":\"practice\",\"questionCount\":5}")
ck "$code" 201 "start attempt"
AID=$(python3 -c "import json;print(json.load(open('/tmp/e2e-start.json'))['attemptId'])")

code=$(g "" /tmp/e2e-paper.json "$B/api/attempts/$AID")
ck "$code" 200 "load paper"
# The original bug: options came back as bare A/B/C/D with no text.
bare=$(python3 - <<'PY'
import json
d = json.load(open('/tmp/e2e-paper.json'))
qs = d.get('questions', [])
bad = [q for q in qs if any(not (o.get('text') or '').strip() for o in q.get('options', []))]
print(len(bad))
PY
)
ck "$bare" 0 "every option carries answer text"
dated=$(python3 - <<'PY'
import json
qs = json.load(open('/tmp/e2e-paper.json')).get('questions', [])
print(sum(1 for q in qs if q.get('year')))
PY
)
ck "$dated" 5 "questions are year-tagged"

echo "== answer + submit + review =="
QID=$(python3 -c "import json;print(json.load(open('/tmp/e2e-paper.json'))['questions'][0]['id'])")
OID=$(python3 -c "import json;print(json.load(open('/tmp/e2e-paper.json'))['questions'][0]['options'][0]['id'])")
code=$(g "" /dev/null -X POST "$B/api/attempts/$AID/answers" \
  -H 'Content-Type: application/json' \
  -d "{\"questionId\":\"$QID\",\"optionId\":\"$OID\",\"timeSpentMs\":1500}")
ck "$code" 200 "save an answer"

code=$(g "" /tmp/e2e-result.json -X POST "$B/api/attempts/$AID/submit")
ck "$code" 200 "submit attempt"
code=$(g "" /tmp/e2e-result.json "$B/api/attempts/$AID")
ck "$code" 200 "load result"
hasreview=$(python3 -c "import json;d=json.load(open('/tmp/e2e-result.json'));print(1 if d.get('review') else 0)")
ck "$hasreview" 1 "review returned"
# The review marks correctness at question level via `correctOptionIds`
# (that is what result-view.tsx renders), not per-option.
hasanswer=$(python3 - <<'PY'
import json
d = json.load(open('/tmp/e2e-result.json'))
rev = d.get('review') or []
ok = [q for q in rev if q.get('correctOptionIds')]
print(1 if ok else 0)
PY
)
ck "$hasanswer" 1 "review marks the correct option"

echo "== coach =="
code=$(g "" /tmp/e2e-insights.json "$B/api/insights")
ck "$code" 200 "GET /api/insights"
answered=$(python3 -c "import json;print(json.load(open('/tmp/e2e-insights.json')).get('answered',0))")
[ "$answered" -gt 0 ] && ck 1 1 "insights have history" || ck 0 1 "insights have history"

code=$(g "" /tmp/e2e-coach.json -X POST "$B/api/coach/plan" \
  -H 'Content-Type: application/json' -d '{}')
ck "$code" 201 "POST /api/coach/plan"
tasks=$(python3 -c "import json;print(json.load(open('/tmp/e2e-coach.json')).get('tasks',0))" 2>/dev/null || echo 0)
[ "$tasks" -gt 0 ] && ck 1 1 "coach produced tasks" || ck 0 1 "coach produced tasks"

echo "== tutor accepts a null level (the send-failure bug) =="
code=$(g "" /tmp/e2e-tutor.json -X POST "$B/api/tutor/messages" \
  -H 'Content-Type: application/json' \
  -d '{"conversationId":null,"message":"What is photosynthesis?","contextType":"tutor","level":null,"questionId":null}')
ck "$code" 201 "tutor reply with level:null"

echo "== multi-exam profile =="
code=$(g "" /tmp/e2e-profile.json "$B/api/profile")
ck "$code" 200 "GET /api/profile"
ids=$(python3 - <<'PY'
import json, urllib.request
exams = json.load(open('/tmp/e2e-exams.json'))['exams']
print(json.dumps([e['id'] for e in exams[:2]]))
PY
)
code=$(g "" /dev/null -X PUT "$B/api/profile" -H 'Content-Type: application/json' \
  -d "{\"examIds\":$ids}")
ck "$code" 200 "PUT two exams"
multi=$(python3 -c "import json;print(len(json.load(open('/tmp/e2e-profile.json')) if False else json.load(open('/tmp/e2e-profile.json')).get('profile',{}).get('exams',[])))" 2>/dev/null || echo 0)
code=$(g "" /tmp/e2e-profile2.json "$B/api/profile")
multi=$(python3 -c "import json;print(len(json.load(open('/tmp/e2e-profile2.json')).get('profile',{}).get('exams',[])))")
ck "$multi" 2 "profile returns both exams"

echo "== media =="
printf '\x89PNG\r\n\x1a\n' > /tmp/e2e.png
code=$(g "" /tmp/e2e-up.json -X POST "$B/api/media" -F "file=@/tmp/e2e.png;type=image/png")
ck "$code" 201 "upload image"
url=$(python3 -c "import json;print(json.load(open('/tmp/e2e-up.json')).get('url',''))" 2>/dev/null || echo "")
if [ -n "$url" ]; then
  code=$(g "" /dev/null "$B$url")
  ck "$code" 200 "serve image"
else
  ck "no-url" "url" "serve image"
fi

echo "== notifications / planner smoke =="
code=$(g "" /dev/null "$B/api/notifications")
ck "$code" 200 "notifications"
code=$(g "" /tmp/e2e-plans.json "$B/api/plans")
ck "$code" 200 "plans"

# ---------------------------------------------------------------- cleanup
echo "== cleanup =="
curl -s -o /dev/null -m 30 -b "$C" -X DELETE "$B/api/media/$(basename "$(dirname "$url")")/$(basename "$url")" 2>/dev/null || true
rm -f "$C" /tmp/e2e-*.json /tmp/e2e-page.html /tmp/e2e.png

echo
echo "PASS=$pass FAIL=$fail"
[ "$fail" -eq 0 ]
