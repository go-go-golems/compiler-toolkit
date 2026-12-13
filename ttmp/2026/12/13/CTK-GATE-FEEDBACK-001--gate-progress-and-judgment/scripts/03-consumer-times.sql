SELECT r.server, r.id, r.submitted_at, r.finished_at, r.items_shared, r.items_cached,
       j.id AS job, j.queued_at, j.started_at, j.ended_at,
       j.started_at - max(r.submitted_at, j.queued_at) AS queue_overlap_ms
FROM requests r
JOIN job_requests x ON x.server = r.server AND x.request = r.id
JOIN jobs j ON j.server = x.server AND j.id = x.job
WHERE r.server = '0cfb9f' AND r.id IN ('r5281', 'r5444')
ORDER BY r.id, j.queued_at, j.id;
