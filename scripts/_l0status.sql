SELECT doc_id, title, canonical, quality_state, layer, authority, length(content) AS len, occurred_at FROM documents WHERE batch_id='memoir_l0_20261121' ORDER BY title;
SELECT COUNT(*) AS digested FROM ai_marker WHERE kind='digest' AND doc_id IN (SELECT doc_id FROM documents WHERE batch_id='memoir_l0_20261121');
