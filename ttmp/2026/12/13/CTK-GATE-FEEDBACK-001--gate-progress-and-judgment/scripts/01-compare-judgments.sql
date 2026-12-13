SELECT r.server, r.id, r.state, r.config_hash,
       r.verdict AS item_verdict, j.verdict AS submitted_verdict
FROM requests AS r
LEFT JOIN judgments AS j ON j.server = r.server AND j.request = r.id
ORDER BY r.submitted_at DESC;
