SELECT r.server, r.id, j.id AS job, j.suite, j.arch, j.state,
       j.started_at - j.queued_at AS wait_ms,
       min(i.at) - j.started_at AS first_report_ms,
       count(i.item) AS reports,
       j.ended_at - j.started_at AS run_ms,
       r.finished_at - r.submitted_at AS request_ms
FROM requests r
JOIN job_requests x ON x.server = r.server AND x.request = r.id
JOIN jobs j ON j.server = x.server AND j.id = x.job
LEFT JOIN items i ON i.server = j.server AND i.job = j.id
WHERE (r.id, r.tree) IN (('r5275', 'f1caa7170257d3bc'), ('r5281', '94eacaab398633f5'), ('r5444', '5bb2a5dd3721fd15'))
GROUP BY r.server, r.id, j.id
ORDER BY r.id, j.arch, j.suite, j.id
