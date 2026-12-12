# 试卷审校编辑台

编辑试卷题目，标注审校意见与修改痕迹，保存后可按版本对比审校过程。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 题目编辑 | `question` | 题目编辑 | 题目标题、题目正文、试卷编号 |
| 选项编排 | `option` | 选项编排 | 题目编号、选项编号、选项内容 |
| 答案设置 | `answer` | 答案设置 | 题目编号、正确答案、评分规则 |
| 审校意见 | `correction` | 审校意见 | 题目编号、意见类型、意见内容 |
| 知识点标注 | `knowledge` | 知识点标注 | 题目编号、知识点名称、认知层次 |
| 难度等级 | `difficulty` | 难度等级 | 题目编号、预估难度、区分度指标 |
| 试卷组合 | `paper` | 试卷组合 | 试卷编号、组卷方案、总分值 |
| 修改痕迹 | `trace` | 修改痕迹 | 题目编号、修改前文本、修改后文本 |
| 题目来源 | `origin` | 题目来源 | 题目编号、来源年份、原始出处 |
| 复核记录 | `review` | 复核记录 | 题目编号、复核结论、复核日期 |
| 题型分类 | `type` | 题型分类 | 分类名称、答题方式、计分规则 |
| 版面排布 | `layout` | 版面排布 | 试卷编号、题目顺序、页面对应 |
| 密封信息 | `seal` | 密封信息 | 试卷编号、密级标签、启用时间 |
| 印制登记 | `print` | 印制登记 | 试卷编号、印刷数量、领用单位 |
| 回收记录 | `recall` | 回收记录 | 试卷编号、回收数量、销毁日期 |
| 审校交接 | `handover` | 审校交接 | 试卷编号、交出审校员、接手审校员 |
| 统计报表 | `report` | 统计报表 | 试卷编号、审校通过率、平均难度 |
| 质量稽核 | `audit` | 质量稽核 | 试卷编号、稽核结论、稽核日期 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `exam-proof-desk:entries` 这一项，或调用 `resetModule(模块)`。

## 印制校样与构建交付

在「印制校样」登记试卷号、题号、正文和用途。校样预览保留段落、强调和列表，按题准印或退回。选择签发试卷后，下载的考生校样只包含该卷用途为考生且已准印的题目，内部备注保留在本地工作台。

维护人员在 `frontend` 目录执行 `INTERNAL_DEBUG=1 npm run build`，然后执行 `npm run publish-proof -- EDITION-01` 生成一次印次交付。部署只使用 `proof-releases/EDITION-01/public`。同一印次的 `private` 保存构建调试资料和签发回执，应留在维护端。已签发印次目录不会被同名指令覆盖。维护人员可以执行 `npm run locate-proof -- proof-releases/EDITION-01 assets/<脚本名>.js <行号> <列号>`，按签发回执核对脚本和调试资料并定位源码。

## 印次子目录迁移（两个印次同时领取）

根目录领取时，旧印次（`EDITION-01`）的构建使用绝对路径 `/assets/...`，在站点根下可以打开印制校样；把同一份交付直接放进 `/editions/<印次>/` 子目录后，浏览器仍去站点根领取 `/assets`，子目录页面拿不到资源，且 `index.html` 与 `desk.html` 里的 `/desk.html`、`/` 绝对链接会跳出本印次。

迁移后的约定（代码已按此实现）：

- Vite 构建使用 `base: './'`（仅 build；`npm run dev` 仍为根目录），同一份 `public` 交付放在任意印次子目录都按当前入口相对领取资源。
- `index.html` 的「编辑现场简报」改为相对的 `./desk.html`；`desk.html` 的「返回工作台」改为 `./index.html`，从简报返回始终回到同一印次入口。
- 每次签发在该印次 `public/edition.json` 写入公开印次清单（`edition`、`publicPrefix`、签发时间）；Vue 工作台与现场简报都显示「印次 EDITION-xxx」，Vue Router 以清单里的 `publicPrefix` 为 base，直达 `/editions/EDITION-02/print-proofs` 这类 history 深链也留在本印次。
- `publish-proof` 同时把当次 `src` 与入口源码归档到 `<印次>/private/source/`；旧印次也可用 `npm run archive-sources -- proof-releases/EDITION-01` 从其 sourcemap 的 `sourcesContent` 还原当时源码。定位输出带 `sourcePath`，保证按报错印次查到的是该次交付源码，而不是工作区当前源码。

当前部署布局（验收环境已实际生成）：

```text
frontend/proof-releases/
├── deploy-registry.json                 # 印次 -> URL 前缀 / public 目录路由表
├── EDITION-01/                          # 上一印次（迁移前原件，原公开链接保留）
│   ├── public/                          # 由部署服务挂在站点根 /
│   │   ├── index.html desk.html assets/…（绝对 /assets 引用，根下可用）
│   │   └── …（无 edition.json，保持原交付）
│   └── private/
│       ├── receipt.json                 # 原签发回执（脚本/映射 sha256）
│       ├── pending-mappings.json        # 该印次待补映射记录（维护端）
│       ├── assets/*.js.map
│       └── source/                      # EDITION-01 当时源码快照
├── EDITION-02/                          # 本次印次（子目录交付）
│   ├── public/                          # 挂在 /editions/EDITION-02/
│   │   ├── edition.json                # { edition:"EDITION-02", publicPrefix:"/editions/EDITION-02/" }
│   │   ├── index.html desk.html assets/…（全部相对引用）
│   └── private/
│       ├── receipt.json
│       ├── claim-receipt.json           # 本次印务领取回执
│       ├── assets/*.js.map
│       └── source/                      # EDITION-02 源码快照（含 proof/diagnostic.ts）
└── migration/                           # 迁移交接台账（维护端，不公开）
    ├── handoffs/MIG-20261212-H1.json    # 原迁移回执台账：两项检查/领取/工单/切换判定
    └── receipts/                        # 迁移回执、印务领取回执（.txt/.html 可打印）、切换回执
```

启动同一部署环境（一个进程同时服务两个印次）：

```bash
cd frontend
npm run deploy-registry -- init --port 5173   # 首次生成 deploy-registry.json
npm run serve-proof -- --host 127.0.0.1 --port 5173
# 或：DEPLOY_PORT=5173 node scripts/serve-deploy.mjs
```

路由与安全行为：

- `/`、`/print-proofs`、`/desk.html`、`/assets/...` → `EDITION-01/public`（旧印次原公开链接，含 SPA 深链回退）。
- `/editions/EDITION-02/`、`/editions/EDITION-02/print-proofs`、`/editions/EDITION-02/desk.html`、`/editions/EDITION-02/assets/...` → `EDITION-02/public`。
- 无扩展名导航路径回退到该印次 `index.html`；带扩展名但不存在的资源返回 404，让资源缺失可见。
- 只暴露各印次 `public`：`.map`、`private/`、`receipt.json`、`pending-mappings.json` 以及路径穿越请求一律 404；`/__deploy__/` 提供印次入口门户与健康检查。

## 验收（合成学校示例数据）

合成学校数据在 `acceptance/fixtures/school-proofs.json`（北岭中学 2026 秋季月考，试卷 `BLZX-2026-Q1-YW`、`BLZX-2026-Q1-SX` 与现场简报内容）。一键验收：

```bash
bash /workspace/acceptance/run_all.sh
```

它会：类型检查与全部单测（含交接状态机 `npm run test:handoff`）→ 用 `/opt/webaq01-browser` 的 Playwright + 系统 Chromium 跑 `acceptance/run_acceptance.py`（28 项检查：两个印次分别直达印制校样、从现场简报点「返回工作台」回到同一印次再进校样、资源全 200、EDITION-02 不回退根 `/assets`、页面印次与清单一致、在子目录入口真实下载考生校样并核对考生/准印过滤、真实触发维护自检报错并解析 `assets/app-*.js:行:列`、公开请求取不到 map/回执/穿越）→ 执行 `npm run handoff-scenario -- --fresh` 完成一次真实交接 → 跑 `acceptance/cli_checks.sh` 做双印次 locate 与错用守卫。报告在 `acceptance/report/`（`acceptance-report.md`、`acceptance-result.json`、截图与下载的校样、`handoff-scenario-report.json`、`cli-verification.txt`）。

手工核对要点：

```bash
# 第二印次浏览器真实报错坐标 -> 该次源码
node scripts/locate-proof.mjs proof-releases/EDITION-02 assets/app-CbGMY5gk.js 27 303
# 上一印次坐标 -> EDITION-01 自己的 App.vue 源码快照
node scripts/locate-proof.mjs proof-releases/EDITION-01 assets/app-CX5VmhxY.js 18 3363
# 错用新回执定位旧脚本必须被回执清单守卫拒绝（NO_MAPPING）
node scripts/locate-proof.mjs proof-releases/EDITION-02 assets/app-CX5VmhxY.js 18 3363
```

## 迁移交接、印务领取回执与切换判定

`scripts/handoff.mjs` 是交接台账 CLI（`init|list|status|verify-public|policy|claim|ticket|resolve-ticket|complete-mapping|switch`）。同一次迁移交接包含两项检查：

1. `publicDelivery`：新子目录公开件可打开、每个公开文件 HTTP 200 且与签发回执 sha256 一致（`verify-public`）。
2. `privateMapping`：私有回执、map 哈希与 locate 定位演练齐备；未解决的坐标形成该印次 `private/pending-mappings.json` 待补映射记录。

当「新子目录能打开但私有定位暂待补」时，台账支持两种过渡期处置（由 `policy` 记录）：

- `deliver-public`：先交付核实过的公开新件，印务在子目录入口实际领取并生成 `CLM-*` 领取回执（`private/claim-receipt.json` 与 `migration/receipts/*.txt|.html` 可打印），维护保留待补工单；
- `old-only-trial`：印务只继续领取根目录旧件，新件仅作试阅。

补齐映射后必须拿**原迁移回执编号**（如 `MIG-20261212-H1`，其 `.txt/.html` 即原迁移回执）执行 `switch`。切换性质由台账自动判定并写入切换回执：

- 待补期已有新印次领取记录 → `supplement-evidence`（对已领取新件的补证，不是第一次转领；本次环境的 canonical 交接 H1 即此路径，印务 `CLM-1212H1-01` 领取 EDITION-02，页面徽章、`edition.json`、领取回执、浏览器报错印次四者一致）；
- 待补期只领旧件 → `first-transfer`（切换动作自动生成新印次领取回执，即第一次从旧件转领新件）。

两种分支的状态机行为由 `scripts/handoff.test.mjs`（`npm run test:handoff`，4 个用例）在临时台账上覆盖。

## 重新生成两个印次（可复现说明）

`proof-releases/` 已随验收实际生成并保留。若要在干净环境重建：先从迁移前源码构建并签发 EDITION-01（根目录原件），再应用本仓库的子目录迁移改动后 `INTERNAL_DEBUG=1 npm run build`，签发 EDITION-02 并指定前缀，最后生成注册表并启动服务：

```bash
INTERNAL_DEBUG=1 npm run build
npm run publish-proof -- EDITION-02 proof-releases /editions/EDITION-02/
npm run deploy-registry -- init --port 5173
npm run serve-proof -- --port 5173
```

EDITION-01 的原始交付与回执不会被同名指令覆盖（已签发目录不可覆盖）；其源码可由 `npm run archive-sources -- proof-releases/EDITION-01` 从私有 map 还原。
