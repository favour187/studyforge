import { neon } from "@neondatabase/serverless";

const url = process.env.NEON_URL;
const sql = neon(url);

const ev = await sql`
  SELECT e.doc_id, count(*)::int AS n, min(e.type) AS t,
         d.room_id, (d.neon_synced_at IS NOT NULL) AS doc_marked, (d.id IS NOT NULL) AS doc_exists
    FROM whiteboard_events e LEFT JOIN whiteboard_documents d ON d.id = e.doc_id
   WHERE e.neon_synced_at IS NULL
   GROUP BY e.doc_id, d.room_id, doc_marked, doc_exists`;
console.log("straggler event groups:");
for (const r of ev) console.log(" ", JSON.stringify(r));

const meta = await sql`SELECT key, value FROM failover_meta WHERE key = 'outage_until'`;
console.log("failover_meta outage_until:", JSON.stringify(meta));

const docIds = ev.map((r) => r.doc_id);
if (docIds.length) {
  const rooms = await sql`
    SELECT r.id, r.code, r.name, r.archived_at IS NOT NULL AS archived
      FROM study_rooms r
      JOIN whiteboard_documents d ON d.room_id = r.id
     WHERE d.id IN ${docIds}`;
  console.log("their rooms:");
  for (const r of rooms) console.log(" ", JSON.stringify(r));
}
