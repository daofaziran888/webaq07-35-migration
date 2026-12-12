#!/usr/bin/env node
// 一次真实的“印务迁移交接”全流程演练（ canonical H1 ）：
//   1. 凭原迁移回执编号 H1 建账（两项检查）
//   2. 检查一：对 EDITION-02 子目录公开件逐文件 HTTP + 回执哈希核实
//   3. 过渡期策略：先交付已核实公开新件（deliver-public），私有定位遗留待补工单
//   4. 印务在 EDITION-02 子目录入口实际领取校样，生成本次印务回执，
//      回执关联浏览器真实报错坐标 -> locate-proof 回到 EDITION-02 源码
//   5. 上一印次 EDITION-01 坐标核查；演示错用新印次回执被拒并生成待补映射记录，
//      再按报错印次改回 EDITION-01 定位成功（不错用新者源码）
//   6. 补齐映射、关闭工单
//   7. 拿原迁移回执 H1 实际切换：因新件已在待补期被领取 -> 判定 supplement-evidence（补证）
// 产出：proof-releases/migration/ 台账与回执、各印次 private/claim-receipt.json、
//       /workspace/acceptance/report/handoff-scenario-report.json
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  initHandoff,
  loadHandoff,
  saveHandoff,
  verifyPublicDelivery,
  setInterimPolicy,
  recordClaim,
  fileTicket,
  resolveTicket,
  completeMapping,
  performSwitch,
} from './lib/handoff-store.mjs'
import { locatePosition, verifyReceipt } from './lib/locate.mjs'

const args = process.argv.slice(2)
const arg = (name, fallback) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : fallback
}
const BASE_URL = arg('--base-url', 'http://127.0.0.1:5173')
const LEDGER_DIR = resolve(arg('--ledger-dir', 'proof-releases/migration'))
const RELEASES_ROOT = resolve(arg('--releases-root', 'proof-releases'))
const HANDOFF_ID = arg('--id', 'MIG-20261212-H1')
const EVIDENCE_PATH = resolve(arg('--evidence', '../acceptance/evidence/edition02-browser-error.json'))
const REPORT_PATH = resolve(arg('--report', '../acceptance/report/handoff-scenario-report.json'))
const FRESH = args.includes('--fresh')

const transcript = []
function log(stage, payload) {
  const line = { at: new Date().toISOString(), stage, ...payload }
  transcript.push(line)
  console.log(`\n=== ${stage} ===`)
  console.log(JSON.stringify(payload, null, 2))
}

const assertions = []
function assert(condition, name, detail) {
  assertions.push({ name, passed: Boolean(condition), detail: detail ?? '' })
  if (!condition) throw new Error(`断言失败：${name} ${detail ?? ''}`)
}

async function main() {
  // 0. 两个印次回执完整性
  const integrity01 = await verifyReceipt(resolve(RELEASES_ROOT, 'EDITION-01'))
  const integrity02 = await verifyReceipt(resolve(RELEASES_ROOT, 'EDITION-02'))
  log('receipt-integrity', {
    'EDITION-01': { ok: integrity01.ok, edition: integrity01.edition },
    'EDITION-02': { ok: integrity02.ok, edition: integrity02.edition },
  })
  assert(integrity01.ok && integrity02.ok, '两份签发回执哈希完整')

  // 1. 原迁移回执建账
  const init = await initHandoff({
    ledgerDir: LEDGER_DIR,
    releasesRoot: RELEASES_ROOT,
    id: HANDOFF_ID,
    fromEdition: 'EDITION-01',
    toEdition: 'EDITION-02',
    baseUrl: BASE_URL,
    force: FRESH,
  })
  let h = init.handoff
  log('init-handoff', { handoffId: h.id, migrationReceipt: init.receiptFiles, checks: h.checks })

  // 2. 检查一：公开新件逐资源核实（走部署服务，含哈希）
  const publicCheck = await verifyPublicDelivery(h)
  await saveHandoff(LEDGER_DIR, h)
  const failedResources = publicCheck.resources.filter((r) => !r.ok)
  log('check-1-public-delivery', { status: publicCheck.status, resources: publicCheck.resources.map((r) => ({ path: r.path, status: r.status, sha256Match: r.sha256Match })) })
  assert(publicCheck.status === 'passed' && failedResources.length === 0, '检查一通过：EDITION-02 子目录公开件全部可取且哈希一致')

  // 3. 过渡期策略：先交付核实过的公开新件，私有定位遗留未移交事项
  setInterimPolicy(h, 'deliver-public')
  await saveHandoff(LEDGER_DIR, h)
  log('interim-policy', h.interim)

  // 4. 读取浏览器真实报错证据（EDITION-02 第二次印次）
  const evidence = JSON.parse(await readFile(EVIDENCE_PATH, 'utf8'))
  assert(evidence.edition === 'EDITION-02', '报错证据来自 EDITION-02', evidence.script)

  // 4a. 用 EDITION-02 自己的回执定位真实报错坐标
  const e02Located = await locatePosition(
    resolve(RELEASES_ROOT, 'EDITION-02'),
    evidence.script, evidence.line, evidence.column,
  )
  log('locate-e02-real-browser-error', { coords: { script: evidence.script, line: evidence.line, column: evidence.column }, result: e02Located })
  assert(e02Located.edition === 'EDITION-02' && /diagnostic\.ts$/.test(e02Located.source), 'EDITION-02 报错回到本次交付源码 diagnostic.ts', e02Located.source)
  assert(e02Located.sourceArchived, 'EDITION-02 源码快照存在')

  // 4b. 上一印次 EDITION-01 的报错坐标（由其签发 map 的有效映射坐标代表浏览器栈位置）
  const e01Coords = { script: 'assets/app-CX5VmhxY.js', line: 18, column: 3363 }
  const e01Located = await locatePosition(resolve(RELEASES_ROOT, 'EDITION-01'), e01Coords.script, e01Coords.line, e01Coords.column)
  log('locate-e01-previous-edition', { coords: e01Coords, result: e01Located })
  assert(e01Located.edition === 'EDITION-01' && /App\.vue$/.test(e01Located.source), '上一印次 EDITION-01 仍可核查且回到其 App.vue', e01Located.source)
  assert(e01Located.sourceSha256 !== e02Located.sourceSha256 || e01Located.source !== e02Located.source, '两个印次源码定位互不相同')

  // 4c. 错用新印次回执定位旧印次脚本 -> 必须被回执守卫拒绝，并形成待补映射记录
  let wrongRoutingError = null
  try {
    await locatePosition(resolve(RELEASES_ROOT, 'EDITION-02'), e01Coords.script, e01Coords.line, e01Coords.column)
  } catch (error) {
    wrongRoutingError = { code: error.code, message: error.message }
  }
  log('wrong-routing-rejected', wrongRoutingError)
  assert(wrongRoutingError?.code === 'NO_MAPPING', '错用 EDITION-02 回执定位 EDITION-01 脚本被拒绝', JSON.stringify(wrongRoutingError))

  const ticket = await fileTicket(h, {
    edition: 'EDITION-01',
    ticketId: 'T-H1-01',
    script: e01Coords.script,
    line: e01Coords.line,
    column: e01Coords.column,
    reason: '切换期旧印次页报错；首次按最新目录 EDITION-02 定位，回执无该脚本（报错印次与定位目录不一致），登记待补映射记录',
    reportedFrom: 'EDITION-01-browser-tab',
  })
  await saveHandoff(LEDGER_DIR, h)
  log('pending-mapping-ticket', ticket)

  // 5. 印务从 EDITION-02 子目录入口实际领取校样（凭合成学校数据），生成本次印务回执
  const schoolFixture = JSON.parse(await readFile(resolve('../acceptance/fixtures/school-proofs.json'), 'utf8'))
  const claimResult = await recordClaim(LEDGER_DIR, RELEASES_ROOT, h, {
    edition: 'EDITION-02',
    operator: '北岭中学印务室（印务经办人）',
    school: schoolFixture.school.name,
    paper: 'BLZX-2026-Q1-YW',
    entryUrl: `${BASE_URL}/editions/EDITION-02/print-proofs`,
    errorRefs: [{
      edition: 'EDITION-02',
      script: evidence.script,
      line: evidence.line,
      column: evidence.column,
      message: evidence.message,
      resolution: {
        source: e02Located.source,
        line: e02Located.line,
        column: e02Located.column,
        sourcePath: e02Located.sourcePath,
        sourceArchived: e02Located.sourceArchived,
      },
    }],
  })
  h.schoolContext = { school: schoolFixture.school.name, paper: 'BLZX-2026-Q1-YW' }
  await saveHandoff(LEDGER_DIR, h)
  log('print-claim-receipt', { claimId: claimResult.claim.claimId, edition: claimResult.claim.edition, files: claimResult.files })

  // 5a. 打印回执印次 == 页面 edition.json 印次 == 浏览器报错印次
  const manifestResponse = await fetch(`${BASE_URL}/editions/EDITION-02/edition.json`)
  const manifest = await manifestResponse.json()
  const receiptOnDisk = JSON.parse(await readFile(resolve(RELEASES_ROOT, 'EDITION-02/private/claim-receipt.json'), 'utf8'))
  const consistency = {
    claimReceiptEdition: receiptOnDisk.edition,
    pageManifestEdition: manifest.edition,
    browserErrorEdition: evidence.edition,
    consistent: receiptOnDisk.edition === manifest.edition && manifest.edition === evidence.edition,
  }
  await mkdir(resolve('../acceptance/evidence'), { recursive: true })
  await writeFile(resolve('../acceptance/evidence/receipt-consistency.json'), JSON.stringify(consistency, null, 2) + '\n', 'utf8')
  log('edition-consistency', consistency)
  assert(consistency.consistent, '打印回执、页面清单、浏览器报错三者印次一致')

  // 6. 补齐映射：按报错印次正确路由关闭工单，登记演练
  resolveTicket(h, ticket.ticketId, {
    correctEdition: 'EDITION-01',
    ...e01Located,
    note: '改按报错印次 EDITION-01 自己的回执与私有 map 定位成功；EDITION-02 源码未被错用',
  })
  const mappingStatus = await completeMapping(LEDGER_DIR, RELEASES_ROOT, h, [
    {
      name: 'EDITION-02 真实浏览器报错',
      edition: 'EDITION-02',
      script: evidence.script, coords: { line: evidence.line, column: evidence.column },
      result: { source: e02Located.source, line: e02Located.line, column: e02Located.column },
    },
    {
      name: 'EDITION-01 上一印次坐标核查',
      edition: 'EDITION-01',
      script: e01Coords.script, coords: e01Coords,
      result: { source: e01Located.source, line: e01Located.line, column: e01Located.column },
    },
    {
      name: '错用新回执定位旧脚本守卫',
      edition: 'EDITION-02',
      rejectedWith: wrongRoutingError?.code,
    },
  ])
  log('check-2-mapping-completed', mappingStatus)
  assert(mappingStatus.status === 'passed', '检查二通过：映射补齐、工单关闭')

  // 7. 拿原迁移回执 H1 实际切换；判定性质
  const switchRecord = await performSwitch(LEDGER_DIR, RELEASES_ROOT, h)
  log('switch-with-original-receipt', switchRecord)
  assert(switchRecord.kind === 'supplement-evidence', '本次切换判定为对已领取新件的补证（印务已在待补期领取 EDITION-02）')
  assert(switchRecord.supplementClaims.includes(claimResult.claim.claimId), '补证关联到已存在的领取回执')

  const finalHandoff = await loadHandoff(LEDGER_DIR, HANDOFF_ID)
  const report = {
    scenario: 'canonical-migration-handoff-H1',
    finishedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    handoffId: HANDOFF_ID,
    assertions,
    transcript,
    finalState: {
      policy: finalHandoff.interim.policy,
      publicCheck: finalHandoff.checks.publicDelivery.status,
      mappingCheck: finalHandoff.checks.privateMapping.status,
      claims: finalHandoff.claims.map((c) => ({ claimId: c.claimId, edition: c.edition, phase: c.phase })),
      switchKind: finalHandoff.switch.kind,
      switchId: finalHandoff.switch.switchId,
      consistency,
    },
  }
  await mkdir(resolve(REPORT_PATH, '..'), { recursive: true })
  await writeFile(REPORT_PATH, JSON.stringify(report, null, 2) + '\n', 'utf8')
  console.log(`\n[scenario] 全部 ${assertions.length} 项断言通过；报告 ${REPORT_PATH}`)
  console.log(`[scenario] 最终切换性质：${switchRecord.kind}`)
}

main().catch((error) => {
  console.error('[scenario] 失败：', error)
  process.exit(1)
})
