SELECT started_at, substr(detail,instr(detail,'"narrative"'),260) AS narr FROM lifeos_daily_job WHERE job='modelscope_spend' AND detail LIKE '%"narrative"%' ORDER BY rowid DESC LIMIT 8;
SELECT COUNT(*) AS persons FROM lifeos_person WHERE COALESCE(deleted_at,'')='';
SELECT COUNT(*) AS night_events FROM lifeos_event WHERE category LIKE '夜间叙事%';
