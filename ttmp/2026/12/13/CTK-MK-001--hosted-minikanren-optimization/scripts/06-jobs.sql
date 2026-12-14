SELECT j.id,j.host,j.family,j.state,j.started_at-j.queued_at AS queue_ms,j.ended_at-j.started_at AS run_ms
FROM jobs j JOIN job_requests a ON a.server=j.server AND a.job=j.id
WHERE a.request='r5588' ORDER BY j.id
