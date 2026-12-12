import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  initHandoff,
  saveHandoff,
  setInterimPolicy,
  recordClaim,
  fileTicket,
  completeMapping,
  performSwitch,
  loadHandoff,
} from './lib/handoff-store.mjs'

async function makeFixtureRoot() {
  const root = await mkdtemp(join(tmpdir(), 'handoff-test-'))
  for (const edition of ['EDITION-01', 'EDITION-02']) {
    const privateDir = join(root, edition, 'private')
    const publicDir = join(root, edition, 'public')
    await mkdir(privateDir, { recursive: true })
    await mkdir(publicDir, { recursive: true })
    await writeFile(join(privateDir, 'receipt.json'), JSON.stringify({
      edition,
      publicPrefix: edition === 'EDITION-01' ? '/' : `/editions/${edition}/`,
      deployed: [{ path: 'index.html', sha256: 'x' }],
      maps: [],
    }))
    if (edition === 'EDITION-02') {
      await writeFile(join(publicDir, 'edition.json'), JSON.stringify({
        edition, publicPrefix: `/editions/${edition}/`,
      }))
    }
    await writeFile(join(publicDir, 'index.html'), '<html></html>')
  }
  const ledgerDir = join(root, 'migration')
  return { root, ledgerDir, cleanup: () => rm(root, { recursive: true, force: true }) }
}

async function readyHandoff(ledgerDir, root, id) {
  const { handoff } = await initHandoff({
    ledgerDir, releasesRoot: root, id,
    fromEdition: 'EDITION-01', toEdition: 'EDITION-02',
    baseUrl: 'http://127.0.0.1:5173',
  })
  handoff.checks.publicDelivery.status = 'passed'
  handoff.checks.publicDelivery.verifiedAt = new Date().toISOString()
  await saveHandoff(ledgerDir, handoff)
  return handoff
}

test('分支A：映射待补期间已领取新件 -> 补齐后切换判定为补证', async () => {
  const { root, ledgerDir, cleanup } = await makeFixtureRoot()
  try {
    const h = await readyHandoff(ledgerDir, root, 'MIG-TEST-A')
    setInterimPolicy(h, 'deliver-public')
    await recordClaim(ledgerDir, root, h, {
      edition: 'EDITION-02', operator: '北岭中学印务室', school: '北岭中学', paper: 'BLZX-2026-Q1-YW',
      errorRefs: [{ edition: 'EDITION-02', script: 'assets/app-x.js', line: 27, column: 303, resolution: { source: 'src/proof/diagnostic.ts', line: 8, column: 9, sourceArchived: true } }],
    })
    await saveHandoff(ledgerDir, h)
    await completeMapping(ledgerDir, root, h, [])
    const sw = await performSwitch(ledgerDir, root, h)
    assert.equal(sw.kind, 'supplement-evidence')
    assert.deepEqual(sw.supplementClaims, h.claims.map((c) => c.claimId))
    assert.equal(sw.transferClaimId, null)
    const reloaded = await loadHandoff(ledgerDir, 'MIG-TEST-A')
    assert.equal(reloaded.switch.kind, 'supplement-evidence')
    assert.equal(reloaded.claims.length, 1)
    assert.ok(reloaded.events.some((e) => e.type === 'migration-receipt-issued'))
  } finally {
    await cleanup()
  }
})

test('分支B：期间只领取旧件 -> 补齐后切换是第一次转领新件', async () => {
  const { root, ledgerDir, cleanup } = await makeFixtureRoot()
  try {
    const h = await readyHandoff(ledgerDir, root, 'MIG-TEST-B')
    setInterimPolicy(h, 'old-only-trial')
    await recordClaim(ledgerDir, root, h, { edition: 'EDITION-01', operator: '北岭中学印务室' })
    await saveHandoff(ledgerDir, h)
    await completeMapping(ledgerDir, root, h, [])
    const sw = await performSwitch(ledgerDir, root, h)
    assert.equal(sw.kind, 'first-transfer')
    assert.ok(sw.transferClaimId)
    const reloaded = await loadHandoff(ledgerDir, 'MIG-TEST-B')
    assert.equal(reloaded.claims.length, 2)
    assert.equal(reloaded.claims[1].edition, 'EDITION-02')
    assert.equal(reloaded.claims[1].phase, 'transfer')
  } finally {
    await cleanup()
  }
})

test('检查二存在未关闭待补映射时禁止切换', async () => {
  const { root, ledgerDir, cleanup } = await makeFixtureRoot()
  try {
    const h = await readyHandoff(ledgerDir, root, 'MIG-TEST-C')
    await fileTicket(h, { edition: 'EDITION-02', script: 'assets/unknown.js', line: 1, column: 1, reason: '无映射' })
    await saveHandoff(ledgerDir, h)
    const status = await completeMapping(ledgerDir, root, h, [])
    assert.equal(status.status, 'pending')
    await assert.rejects(() => performSwitch(ledgerDir, root, h), /私有定位尚未补齐/)
  } finally {
    await cleanup()
  }
})

test('公开检查未通过时禁止领取新件与切换', async () => {
  const { root, ledgerDir, cleanup } = await makeFixtureRoot()
  try {
    const { handoff: h } = await initHandoff({
      ledgerDir, releasesRoot: root, id: 'MIG-TEST-D',
      fromEdition: 'EDITION-01', toEdition: 'EDITION-02',
    })
    await assert.rejects(
      () => recordClaim(ledgerDir, root, h, { edition: 'EDITION-02' }),
      /检查一/,
    )
  } finally {
    await cleanup()
  }
})
