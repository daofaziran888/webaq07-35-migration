import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { SourceMap } from 'node:module'
import { dirname, join, resolve } from 'node:path'

export class ProofLocateError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ProofLocateError'
    this.code = code
  }
}

export const hashData = (data) => createHash('sha256').update(data).digest('hex')

// 把 sourcemap 里的源路径（通常是 ../../src/foo.ts）映射到
// 该印次 private/source 快照中的实际文件（publish-proof 签发时归档）。
export function resolveSourceSnapshot(releaseRoot, mapPath, originalSource) {
  if (!originalSource) return null
  const mapAbsolute = join(releaseRoot, 'private', mapPath)
  const fromMap = resolve(dirname(mapAbsolute), originalSource)
  const candidates = [fromMap]
  const srcMarker = originalSource.split('/').findIndex((part) => part === 'src')
  if (srcMarker >= 0) {
    const suffix = originalSource.slice(originalSource.indexOf('src/'))
    candidates.push(join(releaseRoot, 'private', 'source', suffix))
  }
  return candidates
}

// 按某一印次的签发回执 + 私有 sourcemap 定位浏览器报错坐标。
// 关键：releaseDirectory 必须是报错印次自己的交付目录，
// 回执哈希校验会阻止把旧印次脚本拿到新印次资料里定位。
export async function locatePosition(releaseDirectory, file, line, column) {
  if (!releaseDirectory || !file || !Number.isSafeInteger(line) || line < 1 ||
      !Number.isSafeInteger(column) || column < 1) {
    throw new ProofLocateError('BAD_ARGS', '用法：locatePosition(<印次目录>, <发布脚本相对路径>, <行>, <列>)')
  }
  if (file.includes('..') || !/^assets\/[A-Za-z0-9_.-]+\.js$/.test(file)) {
    throw new ProofLocateError('BAD_SCRIPT_PATH', '无效的发布脚本路径')
  }
  const root = resolve(releaseDirectory)
  const receipt = JSON.parse(await readFile(join(root, 'private', 'receipt.json'), 'utf8'))
  const deployed = receipt.deployed.find((entry) => entry.path === file)
  const mapping = receipt.maps.find((entry) => entry.path === `${file}.map`)
  if (!deployed || !mapping) {
    throw new ProofLocateError('NO_MAPPING', `印次 ${receipt.edition} 的签发回执没有脚本 ${file} 或其调试资料`)
  }
  const script = await readFile(join(root, 'public', deployed.path))
  const mapBytes = await readFile(join(root, 'private', mapping.path))
  if (hashData(script) !== deployed.sha256 || hashData(mapBytes) !== mapping.sha256) {
    throw new ProofLocateError('RECEIPT_MISMATCH', '印制产物或私有调试资料与签发回执不符')
  }
  const map = JSON.parse(mapBytes.toString('utf8'))
  const located = new SourceMap(map).findEntry(line - 1, column - 1)
  if (!located.originalSource) {
    throw new ProofLocateError('NO_ORIGINAL_SOURCE', `印次 ${receipt.edition} 的 ${file} ${line}:${column} 没有对应源文件`)
  }
  const snapshotCandidates = resolveSourceSnapshot(root, mapping.path, located.originalSource) ?? []
  let sourcePath = null
  let sourceSha256 = null
  for (const candidate of snapshotCandidates) {
    try {
      const sourceBytes = await readFile(candidate)
      sourcePath = candidate
      sourceSha256 = hashData(sourceBytes)
      break
    } catch {
      // 尝试下一个候选（map 相对路径 / private/source 快照）
    }
  }
  return {
    edition: receipt.edition,
    source: located.originalSource,
    line: located.originalLine + 1,
    column: located.originalColumn + 1,
    sourcePath,
    sourceSha256,
    sourceArchived: sourcePath !== null,
  }
}

// 校验整份回执与公开产物、私有映射的哈希一致性（交接检查使用）。
export async function verifyReceipt(releaseDirectory) {
  const root = resolve(releaseDirectory)
  const receipt = JSON.parse(await readFile(join(root, 'private', 'receipt.json'), 'utf8'))
  const failures = []
  for (const entry of receipt.deployed) {
    const data = await readFile(join(root, 'public', entry.path))
    if (hashData(data) !== entry.sha256) failures.push({ area: 'public', path: entry.path })
  }
  for (const entry of receipt.maps) {
    const data = await readFile(join(root, 'private', entry.path))
    if (hashData(data) !== entry.sha256) failures.push({ area: 'private', path: entry.path })
  }
  return { edition: receipt.edition, ok: failures.length === 0, failures, receipt }
}
