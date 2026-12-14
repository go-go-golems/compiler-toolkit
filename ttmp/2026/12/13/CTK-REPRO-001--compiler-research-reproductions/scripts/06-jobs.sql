SELECT r.id AS request, r.verdict, j.id AS job, j.host, j.family, j.state,
       j.started_at - j.queued_at AS queue_ms, j.ended_at - j.started_at AS run_ms
FROM requests r
JOIN job_requests l ON l.server=r.server AND l.request=r.id
JOIN jobs j ON j.server=l.server AND j.id=l.job
WHERE r.id IN ('r5580','r5588','r5597','r5601','r5606','r5653','r5663','r5676')
AND (j.family LIKE 'test/%' OR j.family IN ('bench/timed','ladder/js'))
ORDER BY r.id,j.family,j.host
