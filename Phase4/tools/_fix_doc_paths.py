# -*- coding: utf-8 -*-
import io

OLD = r'C:\Users\13071\AppData\Local\Temp\LifeOS-Cloud-Test'
NEW = r'C:\Users\13071\Documents\LifeOS-Cloud'
files = [
    'Cloud_MVP部署准备清单.md',
    'Cloud_MVP首次启动操作手册.md',
    'Cloud_正式部署操作手册.md',
    'Cloud_MVP部署前最终检查报告.md',
]
for f in files:
    t = io.open(f, encoding='utf-8', newline='').read()
    n = t.count(OLD)
    t = t.replace(OLD, NEW)
    io.open(f, 'w', encoding='utf-8', newline='').write(t)
    print(f, 'replaced', n)
