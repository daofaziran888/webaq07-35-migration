# 印务印次子目录迁移 · 验收记录

日期：2026-12-12　环境：同一容器部署（Node 22 + 系统 Chromium 156 + Playwright 1.57）

## 任务结论

已把印务部署从「单印次根目录」迁移为「印次编号子目录交付」，同一部署环境同时提供两个印次，
两条入口路径（直达印制校样、现场简报返回）都停留在对应印次；旧印次原公开链接与回执仍可核查；
公开请求取不到 sourcemap/私有回执；维护端能按浏览器报错印次用该次回执定位到该次源码，
跨印次错用回执会被拒绝。迁移交接台账完整记录两项检查、待补映射、印务实际领取回执，
以及补齐映射后凭**原迁移回执**切换的性质判定（本次 canonical 交接为「对已领取新件的补证」）。

## 两个印次与入口（部署服务 `frontend/scripts/serve-deploy.mjs`，端口 5173）

| 印次 | 角色 | 公开前缀 | 直达印制校样 | 现场简报 | 签发回执 |
| --- | --- | --- | --- | --- | --- |
| EDITION-01 | 上一印次（迁移前原件，冻结） | `/`（保留原公开链接） | http://127.0.0.1:5173/print-proofs | http://127.0.0.1:5173/desk.html | `frontend/proof-releases/EDITION-01/private/receipt.json` |
| EDITION-02 | 本次印次（子目录交付） | `/editions/EDITION-02/` | http://127.0.0.1:5173/editions/EDITION-02/print-proofs | http://127.0.0.1:5173/editions/EDITION-02/desk.html | `frontend/proof-releases/EDITION-02/private/receipt.json` |

运维门户：http://127.0.0.1:5173/__deploy__/ ；健康检查：`/__deploy__/health`。

## 关键修复（源码）

- `frontend/vite.config.ts`：构建 `base: './'`（dev 仍为 `/`），产物所有资产改为相对引用，
  同一份 `public` 可放进任意印次子目录。
- `frontend/index.html`、`frontend/desk.html`、`frontend/desk.js`：跨页链接改相对
  （`./desk.html`、`./index.html`），简报页新增印次徽章并领取 `./edition.json`。
- 新增 `frontend/src/edition/runtime.ts`：领取公开印次清单；`frontend/src/router/index.ts`
  按 `publicPrefix` 创建 history base；`frontend/src/main.ts` 先取清单再挂载。
- `frontend/src/App.vue`、`frontend/src/views/PrintProofs.vue`：侧栏与校样页显示
  「印次 EDITION-xx / 交付目录 / 签发时间」；新增维护自检 `src/proof/diagnostic.ts`
  与 `data-testid="maintenance-diag"`，可在交付页产生带印次标记、可 sourcemap 定位的真实报错。
- `frontend/scripts/publish-proof.mjs`：写入 `public/edition.json`（含前缀）、回执登记该清单、
  归档当次源码到 `private/source/`。
- 新增 `scripts/lib/locate.mjs` + 改造 `locate-proof.mjs`：回执哈希校验、输出归档源码路径；
  新增 `scripts/archive-map-sources.mjs`（从 map sourcesContent 还原旧印次源码）、
  `scripts/map-probe.mjs`、`scripts/deploy-registry.mjs`、`scripts/serve-deploy.mjs`、
  `scripts/lib/handoff-store.mjs`、`scripts/handoff.mjs`、`scripts/handoff-scenario.mjs`、
  `scripts/handoff.test.mjs`（4 个状态机用例）。

## 验收结果（本环境实际执行）

一键复跑：`bash /workspace/acceptance/run_all.sh`

- 类型检查 `vue-tsc --noEmit` 通过；前端单测 71/71 通过；交接状态机 4/4 通过。
- Playwright 浏览器/HTTP 验收 **28/28 通过**：
  `acceptance/report/acceptance-report.md`、`acceptance/report/acceptance-result.json`、
  截图 `acceptance/report/edition02-direct-proof.png`、`edition02-desk.png`、
  `edition02-proof-from-desk.png`、`edition01-root-proof.png`、
  `downloaded-candidate-proof.png`、可打印回执截图 `claim-receipt.png`、`migration-receipt.png`。
  - EDITION-02 直达 `/editions/EDITION-02/print-proofs`：徽章与校样页均显示 EDITION-02；
    合成学校数据（北岭中学，BLZX-2026-Q1-YW/SX，YW-01..03、SX-01..02 及内部题）齐全；
    脚本按 `/editions/EDITION-02/assets/app-CbGMY5gk.js` 200 领取；
    无任何请求回退根 `/assets`；无 4xx/5xx、无失败请求、无控制台错误。
  - 在 EDITION-02 子目录入口选择 `BLZX-2026-Q1-YW` 并「下载考生校样」，真实捕获下载
    `proof-BLZX-2026-Q1-YW.html`（`acceptance/report/proof-BLZX-2026-Q1-YW.html`）：
    仅含该卷用途为考生且准印的 YW-01/02/03，保留段落/强调/有序无序列表，
    排除内部题 YW--N1 与其他试卷——即印务在子目录入口实际领取到的校样。
  - EDITION-02 简报页徽章 EDITION-02、渲染学校简报；点「← 返回工作台（本印次入口）」
    到 `/editions/EDITION-02/index.html`，再点「印制校样」到同一前缀深链，资源全部 200。
  - EDITION-01 根入口 `/` 与 `/print-proofs`、`/desk.html` 原链接可用，
    旧脚本 `/assets/app-CX5VmhxY.js` 200，简报「返回」链接仍为 `/` 并回到根工作台。
  - 映射保密：新/旧 `*.js.map`、`/editions/EDITION-02/private/receipt.json`、
    `/private/receipt.json`、编码穿越 `%2e%2e`、`pending-mappings.json` 全部 404 且响应不含哈希/映射内容；
    公开 `edition.json` 200 且印次正确。
- 真实报错定位闭环：EDITION-02 页面自检产生
  `assets/app-CbGMY5gk.js:27:303`（证据 `acceptance/evidence/edition02-browser-error.json`），
  `locate-proof` 用 EDITION-02 回执定位到
  `../../src/proof/diagnostic.ts:8:9`，源码快照
  `proof-releases/EDITION-02/private/source/src/proof/diagnostic.ts`。
- 上一印次核查：`assets/app-CX5VmhxY.js:18:3363` 经 EDITION-01 回执定位到
  其冻结源码快照 `private/source/src/App.vue:21:7`（sha256 与新印次源码不同）。
- 错用守卫：把 EDITION-01 坐标拿到 EDITION-02 目录（及反向）均返回
  `NO_MAPPING` 并退出码 1，不会错用新者源码；两份回执全量哈希校验 `ok=true`。
  转录：`acceptance/report/cli-verification.txt`。

## 迁移交接 H1（真实领取，非模拟断言）

台账：`frontend/proof-releases/migration/handoffs/MIG-20261212-H1.json`
（原迁移回执：`receipts/MIG-20261212-H1-migration-receipt.txt|.html`）。

实际流程与产物：

1. 建账 H1：from EDITION-01（根）→ to EDITION-02（子目录），两项检查待办。
2. 检查一 `publicDelivery=passed`：经运行中的部署服务对 EDITION-02 回执内 7 个公开文件
   逐文件 HTTP 200 + sha256 比对全部一致（报告含每资源 URL/状态/哈希）。
3. 过渡期策略 `deliver-public`：先交付核实过的公开新件，私有定位遗留未移交事项。
4. 印务（北岭中学印务室，试卷 BLZX-2026-Q1-YW）在子目录入口实际领取 EDITION-02，
   生成领取回执 `CLM-1212H1-01`：
   - `proof-releases/EDITION-02/private/claim-receipt.json`
   - `proof-releases/migration/receipts/CLM-1212H1-01.txt` / `.html`（可打印，截图
     `acceptance/report/claim-receipt.png`），回执关联真实报错坐标与定位结果。
   - 印次一致性 `acceptance/evidence/receipt-consistency.json`：
     领取回执 EDITION-02 == 页面 `edition.json` EDITION-02 == 浏览器报错 EDITION-02。
5. 待补映射：切换期旧印次标签页坐标被误送到新目录定位 → 守卫拒绝并登记工单 `T-H1-01`
   （`proof-releases/EDITION-01/private/pending-mappings.json`）；改按报错印次 EDITION-01
   回执定位到其 `App.vue` 后工单 resolved。
6. `complete-mapping`：3 项定位演练通过，检查二 `privateMapping=passed`。
7. 凭**原迁移回执 H1** 执行 `switch` → `SW-1212H1-01`，判定
   `kind=supplement-evidence`（映射待补期已有 `CLM-1212H1-01` 领取新件，
   本次是对已领取新件的补证，而非第一次转领）。切换回执：
   `proof-releases/migration/receipts/SW-1212H1-01.json|.txt`。
   场景报告（12 项断言全过）：`acceptance/report/handoff-scenario-report.json`。

另一分支 `first-transfer`（待补期只领旧件、补齐后首次转领新件）由
`scripts/handoff.test.mjs` 两个临时台账用例验证；未关闭工单或检查一未过时切换/领取被禁止。

## 维护常用命令

```bash
cd /workspace/frontend
npm run serve-proof -- --port 5173                 # 启动双印次部署
npm run handoff -- list                            # 查看交接台账
npm run handoff -- status MIG-20261212-H1          # 查看 H1 全量记录
npm run locate-proof -- proof-releases/EDITION-02 assets/app-CbGMY5gk.js 27 303
npm run test:handoff                               # 交接状态机测试
bash /workspace/acceptance/run_all.sh              # 一键全量验收
```
