#!/usr/bin/env bash
# 印务子目录迁移 · 一键验收（合成学校示例数据，同一部署环境两个印次）。
# 步骤：
#   0. 必要时启动印次部署服务器（127.0.0.1:5173）
#   1. 交接状态机单测 + 前端单测 + 类型检查
#   2. Playwright 浏览器验收（直达校样 / 简报往返 / 印次一致 / 资源 / 映射保密）
#   3. 执行一次真实迁移交接 H1（领取回执 -> 待补映射 -> 补齐 -> 原回执切换=补证）
#   4. 维护端 locate CLI 双印次核查与错用守卫
# 产物：/workspace/acceptance/report/* 与 /workspace/frontend/proof-releases/migration/*
set -euo pipefail

ACCEPT=/workspace/acceptance
FRONT=/workspace/frontend
PORT="${DEPLOY_PORT:-5173}"
BASE_URL="${ACCEPTANCE_BASE_URL:-http://127.0.0.1:${PORT}}"
PYTHON_BIN="${PLAYWRIGHT_PYTHON:-/opt/webaq01-browser/bin/python}"
if [ ! -x "$PYTHON_BIN" ]; then PYTHON_BIN="python3"; fi
export ACCEPTANCE_BASE_URL="$BASE_URL"

cd "$FRONT"

echo "### 0. 部署服务器健康检查 ($BASE_URL)"
if curl -s -m 3 "$BASE_URL/__deploy__/health" | grep -q '"ok": true'; then
  echo "服务器已在运行：$BASE_URL"
else
  echo "启动 serve-deploy（detached）..."
  setsid nohup node scripts/serve-deploy.mjs --port "$PORT" > "$ACCEPT/server.log" 2>&1 < /dev/null &
  for i in $(seq 1 30); do
    if curl -s -m 2 "$BASE_URL/__deploy__/health" | grep -q '"ok": true'; then break; fi
    sleep 1
  done
fi
curl -s "$BASE_URL/__deploy__/health"; echo

echo "### 1. 代码质量与状态机测试"
npm run typecheck
npm test
npm run test:handoff

echo "### 2. Playwright 浏览器验收"
"$PYTHON_BIN" -I "$ACCEPT/run_acceptance.py"

echo "### 3. 真实迁移交接 H1（--fresh 重建本次台账与回执）"
npm run handoff-scenario -- --fresh --base-url "$BASE_URL"

echo "### 4. 维护端 CLI 核查"
bash "$ACCEPT/cli_checks.sh"

echo
echo "### 验收报告"
echo "浏览器报告：$ACCEPT/report/acceptance-report.md"
echo "交接场景：  $ACCEPT/report/handoff-scenario-report.json"
echo "CLI 转录：  $ACCEPT/report/cli-verification.txt"
echo "台账目录：  $FRONT/proof-releases/migration/"
echo "全部步骤完成。"
