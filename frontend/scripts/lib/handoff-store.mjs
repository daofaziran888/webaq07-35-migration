import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

// 迁移交接台账：记录同一次迁移交接的两项检查、印务领取回执、
// 待补映射记录，以及补齐映射后用“原迁移回执”切换时的性质判定。
//
// 两项检查：
//   publicDelivery  新子目录公开件可打开、资源齐全（公开新件核实）
//   privateMapping  私有定位资料齐备（回执/哈希/sourcemap 定位演练通过）
//
// 切换性质：
//   supplement-evidence  映射待补期间印务已在子目录入口领取新件，
//                        补齐后只是对“已领取新件”补证
//   first-transfer       期间印务只继续领取旧件/新件仅试阅，
//                        补齐后切换是第一次从旧件转领新件

export const DEFAULT_LEDGER_DIR = resolve('proof-releases/migration')

export function nowIso() {
  return new Date().toISOString()
}

export function sha256Text(text) {
  return createHash('sha256').update(text).digest('hex')
}

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'))
}

async function writeJson(path, value) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, JSON.stringify(value, null, 2) + '\n', 'utf8')
}

export function handoffPath(ledgerDir, id) {
  return join(ledgerDir, 'handoffs', `${id}.json`)
}

export async function loadHandoff(ledgerDir, id) {
  return readJson(handoffPath(ledgerDir, id))
}

export async function saveHandoff(ledgerDir, handoff) {
  handoff.updatedAt = nowIso()
  await writeJson(handoffPath(ledgerDir, handoff.id), handoff)
  return handoff
}

export function addEvent(handoff, type, detail = {}) {
  handoff.events.push({ at: nowIso(), type, detail })
}

export async function loadEditionReceipt(releasesRoot, edition) {
  const releaseDir = join(releasesRoot, edition)
  const receipt = await readJson(join(releaseDir, 'private', 'receipt.json'))
  let manifest = null
  const manifestPath = join(releaseDir, 'public', 'edition.json')
  if (existsSync(manifestPath)) manifest = await readJson(manifestPath)
  return { edition, releaseDir, receipt, manifest, publicPrefix: receipt.publicPrefix || manifest?.publicPrefix || '/' }
}

function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[ch])
}

// 生成可打印的迁移交接回执（原迁移回执）文本与 HTML。
export function renderMigrationReceipt(h) {
  const lines = [
    '====== 印务迁移交接回执（原迁移回执） ======',
    `交接编号：${h.id}`,
    `生成时间：${h.createdAt}`,
    `旧印次（原件/根目录）：${h.from.edition}  前缀 ${h.from.publicPrefix}`,
    `新印次（子目录交付）：${h.to.edition}  前缀 ${h.to.publicPrefix}`,
    `部署地址：${h.baseUrl ?? '(未记录)'}`,
    '',
    '两项检查：',
    `  检查一 公开新件（子目录可打开、资源齐全）：${h.checks.publicDelivery.status}`,
    `  检查二 私有定位（回执/映射/源码定位）：${h.checks.privateMapping.status}`,
    '',
    '本回执是本次迁移交接的原始凭证；补齐映射后的实际切换必须凭本编号办理，',
    '并区分“对已领取新件的补证”与“第一次从旧件转领新件”。',
    '============================================',
  ].join('\n')
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>迁移交接回执 ${escapeHtml(h.id)}</title>
<style>body{font-family:'PingFang SC','Microsoft YaHei',sans-serif;max-width:760px;margin:32px auto;padding:0 24px;color:#1f2937}
.receipt{border:2px solid #175849;border-radius:12px;padding:24px 28px}h1{color:#175849;font-size:20px;margin-top:0}
table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border:1px solid #cfdbd5;padding:8px 10px;font-size:14px;text-align:left}
.ok{color:#175849;font-weight:700}.pending{color:#b45309;font-weight:700}
@media print{body{margin:0}.receipt{border:none}}</style></head><body><div class="receipt">
<h1>印务迁移交接回执（原迁移回执）</h1>
<table>
<tr><th>交接编号</th><td>${escapeHtml(h.id)}</td></tr>
<tr><th>生成时间</th><td>${escapeHtml(h.createdAt)}</td></tr>
<tr><th>旧印次 / 原件</th><td>${escapeHtml(h.from.edition)}　前缀 <code>${escapeHtml(h.from.publicPrefix)}</code></td></tr>
<tr><th>新印次 / 子目录</th><td>${escapeHtml(h.to.edition)}　前缀 <code>${escapeHtml(h.to.publicPrefix)}</code></td></tr>
<tr><th>部署地址</th><td>${escapeHtml(h.baseUrl ?? '')}</td></tr>
<tr><th>检查一 · 公开新件</th><td class="${h.checks.publicDelivery.status === 'passed' ? 'ok' : 'pending'}">${escapeHtml(h.checks.publicDelivery.status)}</td></tr>
<tr><th>检查二 · 私有定位</th><td class="${h.checks.privateMapping.status === 'passed' ? 'ok' : 'pending'}">${escapeHtml(h.checks.privateMapping.status)}</td></tr>
</table>
<p>本回执是本次迁移交接的原始凭证；补齐映射后的实际切换必须凭本编号办理，并区分
“对已领取新件的补证（supplement-evidence）”与“第一次从旧件转领新件（first-transfer）”。</p>
</div></body></html>`
  return { text: lines + '\n', html }
}

// 生成印务领取回执（本次印务回执），印次与页面徽章/edition.json 必须一致。
export function renderClaimReceipt(claim, handoff) {
  const errorLines = (claim.errorRefs ?? []).map((ref, i) => {
    const resolved = ref.resolution
      ? `定位源码 ${ref.resolution.source} ${ref.resolution.line}:${ref.resolution.column}${ref.resolution.sourceArchived ? '（已归档该印次源码）' : ''}`
      : `待补映射记录 ${ref.ticketId ?? ''}：${ref.script} ${ref.line}:${ref.column}（${ref.reason ?? '回执无对应映射'}）`
    return `  报错${i + 1} ${ref.script}:${ref.line}:${ref.column} [${ref.edition}] -> ${resolved}`
  })
  const lines = [
    '====== 印务领取回执（本次印务回执） ======',
    `回执编号：${claim.claimId}`,
    `关联迁移交接：${claim.handoffId}（原迁移回执）`,
    `本次印次：${claim.edition}`,
    `领取单位/经办人：${claim.operator}`,
    `合成学校数据：${claim.school ?? ''}　试卷：${claim.paper ?? ''}`,
    `领取时间：${claim.claimedAt}`,
    `子目录入口：${claim.entryUrl}`,
    `页面印次核对：${claim.edition}（与页面“本次印次”显示一致）`,
    '',
    '回执关联的脚本位置与办理结果：',
    ...(errorLines.length ? errorLines : ['  （本次领取未附带脚本报错坐标）']),
    '',
    '维护员凭本回执按报错印次运行 locate-proof，',
    '必须使用本印次交付目录 proof-releases/' + claim.edition + '，不得错用另一印次源码。',
    '==========================================',
  ].join('\n')
  const refsHtml = (claim.errorRefs ?? []).map((ref) => {
    const result = ref.resolution
      ? `[已定位] ${escapeHtml(ref.resolution.source)}:${ref.resolution.line}:${ref.resolution.column}`
      : `[待补映射] ${escapeHtml(ref.ticketId ?? '')}：${escapeHtml(ref.script)} ${ref.line}:${ref.column}`
    return `<tr><td>${escapeHtml(ref.script)}</td><td>${ref.line}:${ref.column}</td><td>${result}</td></tr>`
  }).join('')
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>印务领取回执 ${escapeHtml(claim.claimId)}</title>
<style>body{font-family:'PingFang SC','Microsoft YaHei',sans-serif;max-width:820px;margin:32px auto;padding:0 24px;color:#1f2937}
.receipt{border:2px solid #1f6feb;border-radius:12px;padding:24px 28px}h1{color:#1f6feb;font-size:20px;margin-top:0}
table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border:1px solid #d8dee6;padding:8px 10px;font-size:13px;text-align:left}
.edition{display:inline-block;background:#175849;color:#fff;border-radius:999px;padding:4px 16px;font-weight:700;font-size:16px}
@media print{body{margin:0}.receipt{border:none}}</style></head><body><div class="receipt">
<h1>印务领取回执（本次印务回执）</h1>
<p>本次印次：<span class="edition">${escapeHtml(claim.edition)}</span>　<span>与印制校样页面显示的印次一致</span></p>
<table>
<tr><th>回执编号</th><td>${escapeHtml(claim.claimId)}</td></tr>
<tr><th>关联迁移交接</th><td>${escapeHtml(claim.handoffId)}（原迁移回执）</td></tr>
<tr><th>领取单位/经办人</th><td>${escapeHtml(claim.operator)}</td></tr>
<tr><th>学校/试卷</th><td>${escapeHtml(claim.school ?? '')} / ${escapeHtml(claim.paper ?? '')}</td></tr>
<tr><th>领取时间</th><td>${escapeHtml(claim.claimedAt)}</td></tr>
<tr><th>子目录入口</th><td>${escapeHtml(claim.entryUrl)}</td></tr>
<tr><th>领取阶段</th><td>${claim.phase === 'transfer' ? '补齐映射后首次转领' : '映射待补期间在子目录入口实际领取'}</td></tr>
</table>
<h2 style="font-size:15px">回执关联脚本位置与办理结果</h2>
<table><thead><tr><th>发布脚本</th><th>行:列</th><th>定位结果</th></tr></thead><tbody>${refsHtml || '<tr><td colspan="3">无</td></tr>'}</tbody></table>
<p style="font-size:12px;color:#64748b">维护员按本回执关联的印次目录办理：npm run locate-proof -- proof-releases/${escapeHtml(claim.edition)} assets/&lt;脚本&gt;.js &lt;行&gt; &lt;列&gt;</p>
</div></body></html>`
  return { text: lines + '\n', html }
}

export async function writeClaimArtifacts(ledgerDir, claim) {
  const dir = join(ledgerDir, 'receipts')
  await mkdir(dir, { recursive: true })
  await writeJson(join(dir, `${claim.claimId}.json`), claim)
  const { text, html } = renderClaimReceipt(claim)
  await writeFile(join(dir, `${claim.claimId}.txt`), text, 'utf8')
  await writeFile(join(dir, `${claim.claimId}.html`), html, 'utf8')
  return { json: join(dir, `${claim.claimId}.json`), text: join(dir, `${claim.claimId}.txt`), html: join(dir, `${claim.claimId}.html`) }
}

export async function writeMigrationReceiptArtifact(ledgerDir, handoff) {
  const dir = join(ledgerDir, 'receipts')
  await mkdir(dir, { recursive: true })
  const { text, html } = renderMigrationReceipt(handoff)
  const txtPath = join(dir, `${handoff.id}-migration-receipt.txt`)
  const htmlPath = join(dir, `${handoff.id}-migration-receipt.html`)
  await writeFile(txtPath, text, 'utf8')
  await writeFile(htmlPath, html, 'utf8')
  return { text: txtPath, html: htmlPath }
}

// 待补映射记录：按印次落在该交付 private/pending-mappings.json（维护端，不公开）。
export async function writePendingTickets(releasesRoot, handoff) {
  const tickets = handoff.checks.privateMapping.tickets
  const byEdition = new Map()
  for (const ticket of tickets) {
    if (!byEdition.has(ticket.edition)) byEdition.set(ticket.edition, [])
    byEdition.get(ticket.edition).push(ticket)
  }
  const written = []
  for (const [edition, list] of byEdition) {
    const path = join(releasesRoot, edition, 'private', 'pending-mappings.json')
    await writeJson(path, { edition, updatedAt: nowIso(), tickets: list })
    written.push(path)
  }
  return written
}

export async function initHandoff(options) {
  const ledgerDir = resolve(options.ledgerDir || DEFAULT_LEDGER_DIR)
  const releasesRoot = resolve(options.releasesRoot || 'proof-releases')
  const id = options.id || `MIG-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
  const path = handoffPath(ledgerDir, id)
  if (existsSync(path) && !options.force) throw new Error(`迁移交接 ${id} 已存在；如需重建请使用 --fresh`)
  const from = await loadEditionReceipt(releasesRoot, options.fromEdition)
  const to = await loadEditionReceipt(releasesRoot, options.toEdition)
  const handoff = {
    id,
    schema: 1,
    kind: 'migration-handoff',
    createdAt: nowIso(),
    updatedAt: nowIso(),
    from: { edition: from.edition, releaseDir: from.releaseDir, publicPrefix: from.publicPrefix },
    to: { edition: to.edition, releaseDir: to.releaseDir, publicPrefix: to.publicPrefix },
    baseUrl: options.baseUrl || null,
    checks: {
      publicDelivery: { status: 'pending', verifiedAt: null, resources: [] },
      privateMapping: { status: 'pending', completedAt: null, tickets: [], drills: [] },
    },
    interim: { policy: null, decidedAt: null },
    claims: [],
    switch: null,
    events: [],
  }
  addEvent(handoff, 'init', { from: from.edition, to: to.edition })
  await saveHandoff(ledgerDir, handoff)
  const receiptFiles = await writeMigrationReceiptArtifact(ledgerDir, handoff)
  addEvent(handoff, 'migration-receipt-issued', receiptFiles)
  await saveHandoff(ledgerDir, handoff)
  return { handoff, ledgerDir, receiptFiles }
}

// 通过部署服务对新印次公开件做逐文件 HTTP 核实，并与签发回执哈希比对。
export async function verifyPublicDelivery(handoff, { fetchImpl = globalThis.fetch } = {}) {
  const prefix = handoff.to.publicPrefix === '/' ? '/' : handoff.to.publicPrefix
  const base = (handoff.baseUrl || '').replace(/\/$/, '')
  if (!base) throw new Error('缺少 baseUrl（请先启动 serve-deploy 并在 init/verify 时传入）')
  const toReceipt = JSON.parse(await readFile(join(handoff.to.releaseDir, 'private', 'receipt.json'), 'utf8'))
  const resources = []
  let allOk = true
  for (const entry of toReceipt.deployed) {
    const url = `${base}${prefix}${entry.path}`
    let status = 0
    let hashMatch = false
    let error = null
    try {
      const response = await fetchImpl(url)
      status = response.status
      const bytes = Buffer.from(await response.arrayBuffer())
      hashMatch = createHash('sha256').update(bytes).digest('hex') === entry.sha256
    } catch (err) {
      error = String(err?.message ?? err)
    }
    const ok = status === 200 && hashMatch && !error
    if (!ok) allOk = false
    resources.push({ path: entry.path, url, status, sha256Match: hashMatch, ok, error })
  }
  handoff.checks.publicDelivery = {
    status: allOk ? 'passed' : 'failed',
    verifiedAt: nowIso(),
    baseUrl: base,
    resources,
  }
  addEvent(handoff, 'verify-public', { passed: allOk, resourceCount: resources.length })
  return handoff.checks.publicDelivery
}

export function setInterimPolicy(handoff, policy) {
  if (!['deliver-public', 'old-only-trial'].includes(policy)) {
    throw new Error(' interim policy 必须是 deliver-public 或 old-only-trial')
  }
  handoff.interim = { policy, decidedAt: nowIso() }
  addEvent(handoff, 'set-interim-policy', { policy })
  return handoff
}

let claimSeq = 0
export function nextClaimId(handoff) {
  claimSeq += 1
  const suffix = handoff.id.replace(/[^A-Za-z0-9]/g, '').slice(-6)
  return `CLM-${suffix}-${String(handoff.claims.length + 1).padStart(2, '0')}`
}

// 印务实际领取一个印次并生成回执。errorRefs 为浏览器报错坐标及办理结果。
export async function recordClaim(ledgerDir, releasesRoot, handoff, options) {
  const edition = options.edition
  if (edition !== handoff.from.edition && edition !== handoff.to.edition) {
    throw new Error(`领取印次 ${edition} 不在交接范围 ${handoff.from.edition} / ${handoff.to.edition}`)
  }
  if (handoff.checks.publicDelivery.status !== 'passed' && edition === handoff.to.edition) {
    throw new Error('新子目录公开件尚未通过检查一，不能作为已核实新件交付领取')
  }
  const isTransferClaim = options.phase === 'transfer'
  const claim = {
    claimId: options.claimId || nextClaimId(handoff),
    handoffId: handoff.id,
    edition,
    operator: options.operator || '印务室',
    school: options.school || '',
    paper: options.paper || '',
    claimedAt: nowIso(),
    entryUrl: options.entryUrl || defaultEntryUrl(handoff, edition),
    phase: isTransferClaim ? 'transfer' : 'interim',
    errorRefs: options.errorRefs || [],
  }
  handoff.claims.push(claim)
  addEvent(handoff, 'claim', { claimId: claim.claimId, edition, phase: claim.phase })
  const files = await writeClaimArtifacts(ledgerDir, claim)
  // 本次印务回执同时在该印次维护端留一份 JSON 副本，供维护按印次取用。
  const editionPrivate = join(releasesRoot, edition, 'private')
  await mkdir(editionPrivate, { recursive: true })
  await writeJson(join(editionPrivate, 'claim-receipt.json'), claim)
  return { claim, files }
}

export function defaultEntryUrl(handoff, edition) {
  const base = (handoff.baseUrl || 'http://127.0.0.1:5173').replace(/\/$/, '')
  if (edition === handoff.to.edition) return `${base}${handoff.to.publicPrefix}print-proofs`
  return `${base}${handoff.from.publicPrefix}print-proofs`
}

export async function fileTicket(handoff, options) {
  const ticket = {
    ticketId: options.ticketId || `T-${String(handoff.checks.privateMapping.tickets.length + 1).padStart(2, '0')}`,
    edition: options.edition,
    script: options.script,
    line: options.line,
    column: options.column,
    reason: options.reason || '',
    reportedFrom: options.reportedFrom || '',
    status: 'open',
    createdAt: nowIso(),
    resolution: null,
  }
  handoff.checks.privateMapping.tickets.push(ticket)
  addEvent(handoff, 'file-pending-mapping', { ticketId: ticket.ticketId, edition: ticket.edition, script: ticket.script })
  return ticket
}

export function resolveTicket(handoff, ticketId, resolution) {
  const ticket = handoff.checks.privateMapping.tickets.find((t) => t.ticketId === ticketId)
  if (!ticket) throw new Error(`找不到待补映射记录 ${ticketId}`)
  ticket.status = 'resolved'
  ticket.resolvedAt = nowIso()
  ticket.resolution = resolution
  addEvent(handoff, 'resolve-pending-mapping', { ticketId, resolution })
  return ticket
}

// 补齐映射：登记定位演练结果；所有工单关闭后检查二才可通过。
export async function completeMapping(ledgerDir, releasesRoot, handoff, drills) {
  handoff.checks.privateMapping.drills.push(...drills.map((d) => ({ ...d, at: nowIso() })))
  const open = handoff.checks.privateMapping.tickets.filter((t) => t.status !== 'resolved')
  if (open.length) {
    handoff.checks.privateMapping.status = 'pending'
    addEvent(handoff, 'mapping-still-pending', { openTickets: open.map((t) => t.ticketId) })
  } else {
    handoff.checks.privateMapping.status = 'passed'
    handoff.checks.privateMapping.completedAt = nowIso()
    addEvent(handoff, 'mapping-completed', { drills: drills.length })
  }
  await writePendingTickets(releasesRoot, handoff)
  await saveHandoff(ledgerDir, handoff)
  return handoff.checks.privateMapping
}

// 拿原迁移回执实际切换：依据“映射待补期间是否已领取新件”判定性质。
export async function performSwitch(ledgerDir, releasesRoot, handoff) {
  if (handoff.checks.publicDelivery.status !== 'passed') throw new Error('检查一未通过：公开新件尚未核实')
  if (handoff.checks.privateMapping.status !== 'passed') throw new Error('检查二未通过：私有定位尚未补齐，不能凭原回执切换')
  const interimNewClaims = handoff.claims.filter((c) => c.edition === handoff.to.edition && c.phase === 'interim')
  const kind = interimNewClaims.length > 0 ? 'supplement-evidence' : 'first-transfer'
  let transferClaim = null
  if (kind === 'first-transfer') {
    // 印务第一次从旧件转领新件：切换动作本身生成新印次领取回执。
    const result = await recordClaim(ledgerDir, releasesRoot, handoff, {
      edition: handoff.to.edition,
      phase: 'transfer',
      operator: '印务室',
      school: handoff.schoolContext?.school ?? '',
      paper: handoff.schoolContext?.paper ?? '',
      errorRefs: [],
    })
    transferClaim = result.claim
  }
  const switchRecord = {
    switchId: `SW-${handoff.id.replace(/[^A-Za-z0-9]/g, '').slice(-6)}-01`,
    handoffId: handoff.id,
    receiptRef: handoff.id,
    at: nowIso(),
    kind,
    classificationReason: kind === 'supplement-evidence'
      ? `映射待补期间已有 ${interimNewClaims.map((c) => c.claimId).join(', ')} 领取 ${handoff.to.edition}，本次切换是对已领取新件的补证`
      : `映射待补期间印务只领取旧印次 ${handoff.from.edition}（或新件仅试阅），本次是第一次从旧件转领新件`,
    supplementClaims: interimNewClaims.map((c) => c.claimId),
    transferClaimId: transferClaim?.claimId ?? null,
    mappingDrills: handoff.checks.privateMapping.drills,
  }
  handoff.switch = switchRecord
  addEvent(handoff, 'switch', { switchId: switchRecord.switchId, kind })
  await saveHandoff(ledgerDir, handoff)
  const dir = join(ledgerDir, 'receipts')
  await mkdir(dir, { recursive: true })
  await writeJson(join(dir, `${switchRecord.switchId}.json`), switchRecord)
  const text = [
    '====== 印务迁移切换回执 ======',
    `切换编号：${switchRecord.switchId}`,
    `凭原迁移回执：${handoff.id}`,
    `切换时间：${switchRecord.at}`,
    `旧印次：${handoff.from.edition} -> 新印次：${handoff.to.edition}`,
    `切换性质：${kind === 'supplement-evidence' ? '补证（对已领取新件的补证，非首次转领）' : '首次转领（印务第一次从旧件转领新件）'}`,
    `判定依据：${switchRecord.classificationReason}`,
    '==============================',
  ].join('\n') + '\n'
  await writeFile(join(dir, `${switchRecord.switchId}.txt`), text, 'utf8')
  return switchRecord
}

export async function listHandoffs(ledgerDir) {
  const dir = join(ledgerDir, 'handoffs')
  if (!existsSync(dir)) return []
  const files = (await readdir(dir)).filter((f) => f.endsWith('.json')).sort()
  return Promise.all(files.map((f) => readJson(join(dir, f))))
}
