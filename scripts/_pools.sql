SELECT kind, status, COUNT(*) AS n FROM lifeos_gap GROUP BY kind, status ORDER BY kind, status;
SELECT status, COUNT(*) AS n FROM lifeos_person WHERE COALESCE(deleted_at,'')='' GROUP BY status;
SELECT COUNT(*) AS proposals FROM pinned_proposal WHERE status='pending';
SELECT COUNT(*) AS events_draft FROM lifeos_event WHERE status='draft' AND COALESCE(deleted_at,'')='';
