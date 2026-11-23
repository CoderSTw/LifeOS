-- 0048：P4 优化（借鉴 ADR 成熟实践）——决策被新决策取代时留双向指针。
-- ADR 社区共识：已接受的决策不改写，变化 = 新决策 supersede 旧决策，
-- 旧行记 superseded_by，经验库/时间线可回溯"这个判断后来被哪个新决定替代"。
ALTER TABLE lifeos_decisions ADD COLUMN superseded_by TEXT;
