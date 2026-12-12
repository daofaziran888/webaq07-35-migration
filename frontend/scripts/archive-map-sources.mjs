#!/usr/bin/env node
// 从某印次 private 的 sourcemap（sourcesContent）还原该次交付的源码快照，
// 写入 <印次目录>/private/source/。用于工作区源码已切换到新印次后，
// 仍能按旧印次报错坐标查到“当时那份交付”的源码。
// 用法：node scripts/archive-map-sources.mjs <印次目录>
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const [releaseDirectory] = process.argv.slice(2)
if (!releaseDirectory) throw new Error('用法：node scripts/archive-map-sources.mjs <印次目录>')
const root = resolve(releaseDirectory)
const receipt = JSON.parse(await readFile(join(root, 'private', 'receipt.json'), 'utf8'))
const written = []
for (const entry of receipt.maps) {
  const map = JSON.parse(await readFile(join(root, 'private', entry.path), 'utf8'))
  const sources = map.sources ?? []
  const contents = map.sourcesContent ?? []
  for (let index = 0; index < sources.length; index += 1) {
    const source = sources[index]
    const content = contents[index]
    if (typeof content !== 'string') continue
    let rel = source.replace(/^file:\/\//, '')
    // 去掉 sourcemap 中相对路径的 ../ 前缀，统一收纳到 private/source 下。
    const parts = rel.split('/')
    while (parts[0] === '..' || parts[0] === '.') parts.shift()
    if (parts.length === 0) continue
    let targetRel = parts.join('/')
    if (!targetRel.startsWith('src/') && !targetRel.startsWith('node_modules/')) {
      targetRel = `outside/${targetRel}`
    }
    const target = join(root, 'private', 'source', targetRel)
    await mkdir(join(target, '..'), { recursive: true })
    await writeFile(target, content)
    written.push(targetRel)
  }
}
const unique = [...new Set(written)].sort()
console.log(JSON.stringify({ edition: receipt.edition, files: unique.length, snapshot: join(root, 'private', 'source'), entries: unique }, null, 2))
