// 从 sourcemap 中挑出若干“发布脚本坐标 -> 源码坐标”的有效映射，
// 供验收时把浏览器报错坐标与 locate-proof 的结果互相核对。
// 用法: node map-probe.mjs <releaseDir> <assets/xxx.js> [count]
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const [releaseDir, file, countText] = process.argv.slice(2)
const count = Number(countText || 5)
const receipt = JSON.parse(await readFile(join(releaseDir, 'private', 'receipt.json'), 'utf8'))
const mapping = receipt.maps.find((entry) => entry.path === `${file}.map`)
if (!mapping) throw new Error(`回执中没有 ${file}.map`)
const map = JSON.parse(await readFile(join(releaseDir, 'private', mapping.path), 'utf8'))

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const decodeVlq = (text) => {
  const values = []
  let shift = 0
  let value = 0
  for (const ch of text) {
    const digit = B64.indexOf(ch)
    value += (digit & 31) << shift
    const continuation = digit & 32
    if (continuation) {
      shift += 5
    } else {
      const sign = value & 1
      values.push(sign ? -(value >> 1) : value >> 1)
      value = 0
      shift = 0
    }
  }
  return values
}

const results = []
let generatedLine = 0
let sourceIndex = 0
let sourceLine = 0
let sourceColumn = 0
let nameIndex = 0
for (const line of map.mappings.split(';')) {
  generatedLine += 1
  let generatedColumn = 0
  const segments = line.split(',')
  for (const segment of segments) {
    if (!segment) continue
    const fields = decodeVlq(segment)
    let cursor = 0
    generatedColumn += fields[cursor++] ?? 0
    if (fields.length >= 4) {
      sourceIndex += fields[cursor++] ?? 0
      sourceLine += fields[cursor++] ?? 0
      sourceColumn += fields[cursor++] ?? 0
      if (fields.length >= 5) nameIndex += fields[cursor + 0] ?? 0
      results.push({
        file,
        line: generatedLine,
        column: generatedColumn + 1,
        source: map.sources[sourceIndex],
        sourceLine: sourceLine + 1,
        sourceColumn: sourceColumn + 1,
        name: map.names?.[nameIndex] ?? null,
      })
    }
  }
}
const picked = results.filter((entry) => entry.source && /src\//.test(entry.source)).slice(0, count)
console.log(JSON.stringify({ edition: receipt.edition, file, picked }, null, 2))
