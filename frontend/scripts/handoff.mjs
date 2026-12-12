#!/usr/bin/env node
// 印务迁移交接台账 CLI。
// 用法见 README「印次子目录迁移与迁移交接」一节。
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  DEFAULT_LEDGER_DIR,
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
  listHandoffs,
} from './lib/handoff-store.mjs'
import { locatePosition, ProofLocateError } from './lib/locate.mjs'

const [command, id, ...rest] = process.argv.slice(2)

function optionsFromArgs(args) {
  const opts = {}
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i]
    if (token.startsWith('--')) {
      const key = token.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())
      const next = args[i + 1]
      if (next === undefined || next.startsWith('--')) {
        opts[key] = true
      } else {
        opts[key] = next
        i += 1
      }
    }
  }
  return opts
}

const opts = optionsFromArgs(rest)
const ledgerDir = resolve(opts.ledgerDir || DEFAULT_LEDGER_DIR)
const releasesRoot = resolve(opts.releasesRoot || 'proof-releases')
const emit = (value) => console.log(JSON.stringify(value, null, 2))

async function getHandoff() {
  if (!id) throw new Error('缺少交接编号（先运行 init）')
  return loadHandoff(ledgerDir, id)
}

async function resolveErrorRefs(handoff, refs) {
  const resolved = []
  for (const ref of refs) {
    const targetEdition = ref.edition || handoff.to.edition
    const releaseDir = joinRelease(releasesRoot, targetEdition)
    const item = { ...ref, edition: targetEdition }
    try {
      const result = await locatePosition(releaseDir, ref.script, Number(ref.line), Number(ref.column))
      item.resolution = {
        source: result.source,
        line: result.line,
        column: result.column,
        sourcePath: result.sourcePath,
        sourceArchived: result.sourceArchived,
      }
    } catch (error) {
      item.resolution = null
      item.reason = error instanceof ProofLocateError ? error.message : String(error?.message ?? error)
      const ticket = await fileTicket(handoff, {
        edition: targetEdition,
        script: ref.script,
        line: Number(ref.line),
        column: Number(ref.column),
        reason: item.reason,
        reportedFrom: ref.reportedFrom || 'browser-error',
      })
      item.ticketId = ticket.ticketId
    }
    resolved.push(item)
  }
  return resolved
}

function joinRelease(root, edition) {
  return resolve(root, edition)
}

async function readErrorFile(path) {
  const data = JSON.parse(await readFile(resolve(path), 'utf8'))
  if (Array.isArray(data.errors)) return data.errors
  if (data.script && data.line && data.column) return [data]
  return []
}

switch (command) {
  case 'init': {
    const result = await initHandoff({
      ledgerDir,
      releasesRoot,
      id: opts.id,
      fromEdition: opts.from,
      toEdition: opts.to,
      baseUrl: opts.baseUrl,
      force: Boolean(opts.fresh),
    })
    emit({ handoffId: result.handoff.id, receipt: result.receiptFiles, from: result.handoff.from, to: result.handoff.to })
    break
  }
  case 'list': {
    emit(await listHandoffs(ledgerDir))
    break
  }
  case 'status': {
    emit(await getHandoff())
    break
  }
  case 'verify-public': {
    const handoff = await getHandoff()
    if (opts.baseUrl) handoff.baseUrl = opts.baseUrl
    const summary = await verifyPublicDelivery(handoff)
    await saveHandoff(ledgerDir, handoff)
    emit({ id: handoff.id, publicDelivery: summary })
    break
  }
  case 'policy': {
    const handoff = await getHandoff()
    setInterimPolicy(handoff, opts.policy)
    await saveHandoff(ledgerDir, handoff)
    emit({ id: handoff.id, interim: handoff.interim })
    break
  }
  case 'claim': {
    const handoff = await getHandoff()
    let errorRefs = []
    if (opts.errorFile) errorRefs = await readErrorFile(opts.errorFile)
    errorRefs = await resolveErrorRefs(handoff, errorRefs)
    const { claim, files } = await recordClaim(ledgerDir, releasesRoot, handoff, {
      edition: opts.edition,
      operator: opts.operator || '印务室',
      school: opts.school || '',
      paper: opts.paper || '',
      errorRefs,
      phase: opts.phase || 'interim',
    })
    await saveHandoff(ledgerDir, handoff)
    emit({ claimId: claim.claimId, edition: claim.edition, files, errorRefs: claim.errorRefs })
    break
  }
  case 'ticket': {
    const handoff = await getHandoff()
    const ticket = await fileTicket(handoff, {
      edition: opts.edition,
      script: opts.script,
      line: Number(opts.line),
      column: Number(opts.column),
      reason: opts.reason || '',
      reportedFrom: opts.reportedFrom || 'manual',
    })
    await saveHandoff(ledgerDir, handoff)
    emit(ticket)
    break
  }
  case 'resolve-ticket': {
    const handoff = await getHandoff()
    const ticketId = opts.ticketId
    let resolution = null
    if (opts.script) {
      const result = await locatePosition(
        joinRelease(releasesRoot, opts.correctEdition || opts.edition || handoff.to.edition),
        opts.script, Number(opts.line), Number(opts.column),
      )
      resolution = { source: result.source, line: result.line, column: result.column, sourcePath: result.sourcePath, sourceArchived: result.sourceArchived }
    } else {
      resolution = { note: opts.note || '人工核查后关闭' }
    }
    resolveTicket(handoff, ticketId, resolution)
    await saveHandoff(ledgerDir, handoff)
    emit(handoff.checks.privateMapping.tickets.find((t) => t.ticketId === ticketId))
    break
  }
  case 'complete-mapping': {
    const handoff = await getHandoff()
    const drills = []
    for (const ref of handoff.claims.flatMap((c) => c.errorRefs ?? [])) {
      if (ref.resolution) {
        drills.push({ claimId: handoff.claims.find((c) => c.errorRefs?.includes(ref))?.claimId, edition: ref.edition, script: ref.script, line: ref.line, column: ref.column, result: ref.resolution })
      }
    }
    const status = await completeMapping(ledgerDir, releasesRoot, handoff, drills)
    emit({ id: handoff.id, privateMapping: status })
    break
  }
  case 'switch': {
    const handoff = await getHandoff()
    const record = await performSwitch(ledgerDir, releasesRoot, handoff)
    emit(record)
    break
  }
  default:
    throw new Error(`未知子命令 ${command}。可用：init|list|status|verify-public|policy|claim|ticket|resolve-ticket|complete-mapping|switch`)
}
