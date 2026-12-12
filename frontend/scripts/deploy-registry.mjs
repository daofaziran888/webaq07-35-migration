#!/usr/bin/env node
// 生成/更新印次部署注册表 proof-releases/deploy-registry.json。
// 约定：EDITION-01 作为迁移前的上一印次继续占用站点根 /（保留原公开链接）；
// 其余印次挂在 /editions/<印次>/ 子目录。serve-deploy.mjs 按此表路由。
// 用法：node scripts/deploy-registry.mjs init [--port 5173]
import { readdir, writeFile, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

const args = process.argv.slice(2)
const command = args[0] ?? 'init'
const portIndex = args.indexOf('--port')
const port = portIndex >= 0 ? Number(args[portIndex + 1]) : 5173
const releasesRoot = resolve('proof-releases')
const registryPath = join(releasesRoot, 'deploy-registry.json')

if (command !== 'init') throw new Error('用法：node scripts/deploy-registry.mjs init [--port N]')

const editions = (await readdir(releasesRoot, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory() && /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(entry.name))
  .map((entry) => entry.name)
  .sort()

const entries = []
for (const edition of editions) {
  const releaseDir = join('proof-releases', edition)
  const receiptPath = join(releasesRoot, edition, 'private', 'receipt.json')
  if (!existsSync(receiptPath)) continue
  const receipt = JSON.parse(await readFile(receiptPath, 'utf8'))
  const manifestPath = join(releasesRoot, edition, 'public', 'edition.json')
  let manifest = null
  if (existsSync(manifestPath)) manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  const legacyRoot = edition === 'EDITION-01' || manifest?.publicPrefix === '/'
  entries.push({
    edition: receipt.edition,
    releaseDir,
    publicDir: join(releaseDir, 'public'),
    prefix: legacyRoot ? '/' : (manifest?.publicPrefix ?? `/editions/${edition}/`),
    role: legacyRoot ? 'previous-root' : 'subdir-edition',
    hasEditionManifest: Boolean(manifest),
  })
}
// 根前缀必须排在最后匹配，服务端会按前缀长度降序匹配。
entries.sort((a, b) => b.prefix.length - a.prefix.length)
const registry = {
  schema: 1,
  generatedAt: new Date().toISOString(),
  server: { host: '127.0.0.1', port },
  entries,
}
await writeFile(registryPath, JSON.stringify(registry, null, 2) + '\n', { flag: 'w' })
console.log(JSON.stringify({ registryPath, entries: entries.map((e) => ({ edition: e.edition, prefix: e.prefix, role: e.role })) }, null, 2))
