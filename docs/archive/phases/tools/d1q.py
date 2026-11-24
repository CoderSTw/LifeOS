import subprocess, json, os, sys

# 工程根目录：本文件位于 <root>/Phase4/tools/d1q.py，向上三级即根目录。
# 不写死绝对路径，工程整体搬目录后无需改代码。
PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def q(sql, retries=3):
    """执行一条 D1 远程 SQL，返回 results 数组。

    注意：wrangler 的 --json 输出里可能夹着 ▲ [WARNING] 之类的非 JSON 行，
    而且 JSON 数组后面还可能跟别的输出。因此用 raw_decode 只解析"第一个完整的
    JSON 值"，忽略其后的所有内容，避免 Extra data 报错。
    """
    env = dict(os.environ, WRANGLER_SEND_METRICS="false")
    p = subprocess.run(["node", "node_modules/wrangler/bin/wrangler.js", "d1", "execute",
                        "lifeos-mvp-db", "--remote", "-c", "wrangler.production.jsonc",
                        "--json", "--command=" + sql],
                       capture_output=True, text=True, encoding="utf-8", errors="replace", env=env,
                       cwd=PROJECT_ROOT)
    out = p.stdout or ""
    i = out.find("[")
    if i >= 0:
        try:
            obj, _ = json.JSONDecoder().raw_decode(out[i:])
            if isinstance(obj, list) and obj:
                return obj[0].get("results", [])
            return []
        except json.JSONDecodeError:
            pass
    if retries > 0:
        import time
        time.sleep(3)
        return q(sql, retries - 1)
    raise RuntimeError((out + p.stderr)[:600])


if __name__ == "__main__":
    for r in q(sys.argv[1]):
        print(json.dumps(r, ensure_ascii=False))
