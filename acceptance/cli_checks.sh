#!/usr/bin/env bash
# 维护端 CLI 核查：用两个印次各自的回执定位浏览器报错坐标，
# 并验证“报错印次与定位目录不一致”会被回执守卫拒绝。
# 输出转录到 /workspace/acceptance/report/cli-verification.txt。
set -u
cd /workspace/frontend
OUT=/workspace/acceptance/report/cli-verification.txt
mkdir -p "$(dirname "$OUT")"
: > "$OUT"

say() { echo "$@" | tee -a "$OUT"; }
run() { say "\$ $*"; "$@" 2>&1 | tee -a "$OUT"; say "exit=${PIPESTATUS[0]}"; }

say "== 1) EDITION-02 真实浏览器报错坐标（来自 Playwright 证据） =="
E02_SCRIPT=$(node -e "const d=require('/workspace/acceptance/evidence/edition02-browser-error.json');console.log(d.script)")
E02_LINE=$(node -e "const d=require('/workspace/acceptance/evidence/edition02-browser-error.json');console.log(d.line)")
E02_COL=$(node -e "const d=require('/workspace/acceptance/evidence/edition02-browser-error.json');console.log(d.column)")
run node scripts/locate-proof.mjs proof-releases/EDITION-02 "$E02_SCRIPT" "$E02_LINE" "$E02_COL"

say
say "== 2) EDITION-01 上一印次坐标（其签发 map 的有效映射坐标） =="
run node scripts/locate-proof.mjs proof-releases/EDITION-01 assets/app-CX5VmhxY.js 18 3363

say
say "== 3) 错用 EDITION-02 回执定位 EDITION-01 脚本：必须拒绝（NO_MAPPING） =="
node scripts/locate-proof.mjs proof-releases/EDITION-02 assets/app-CX5VmhxY.js 18 3363 2>&1 | tee -a "$OUT"
say "exit=${PIPESTATUS[0]}（期望非 0）"

say
say "== 4) 反向错用 EDITION-01 回执定位 EDITION-02 脚本：必须拒绝 =="
node scripts/locate-proof.mjs proof-releases/EDITION-01 "$E02_SCRIPT" "$E02_LINE" "$E02_COL" 2>&1 | tee -a "$OUT"
say "exit=${PIPESTATUS[0]}（期望非 0）"

say
say "== 5) 两份签发回执哈希完整性 =="
run node -e "import('./scripts/lib/locate.mjs').then(async m=>{for(const e of ['EDITION-01','EDITION-02']){const r=await m.verifyReceipt('proof-releases/'+e);console.log(e,JSON.stringify({ok:r.ok,failures:r.failures.length}))}})"

say
say "== 6) 迁移交接台账状态 =="
run node scripts/handoff.mjs status MIG-20261212-H1
say "CLI 核查完成：$OUT"
