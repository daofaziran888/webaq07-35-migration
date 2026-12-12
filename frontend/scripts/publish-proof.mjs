import { createHash } from 'node:crypto'
import { cp, lstat, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'

// 用法：
//   npm run publish-proof -- <印次编号> [交付根目录] [公开URL前缀]
// 例：
//   npm run publish-proof -- EDITION-01 proof-releases /
//   npm run publish-proof -- EDITION-02 proof-releases /editions/EDITION-02/
// 公开URL前缀会写入 public/edition.json，供页面显示印次与设置路由 base。
const [edition, candidate, prefixArgument] = process.argv.slice(2)
if (!edition || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(edition)) {
  throw new Error('用法：npm run publish-proof -- <印次编号> [交付根目录] [公开URL前缀]')
}
const source = resolve('dist')
const destination = resolve(candidate || 'proof-releases', edition)
const publicPrefix = prefixArgument ?? `/editions/${edition}/`
if (!publicPrefix.startsWith('/') || !publicPrefix.endsWith('/')) {
  throw new Error('公开 URL 前缀必须是以 / 开头并以 / 结尾的路径，例如 /editions/EDITION-02/')
}
if (relative(source, destination) === '' || !relative(source, destination).startsWith('..')) {
  throw new Error('交付目录必须在构建目录之外')
}

async function files(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const found = []
  for (const entry of entries) {
    const absolute = join(directory, entry.name)
    if (entry.isDirectory()) found.push(...await files(absolute))
    else if (entry.isFile()) found.push(absolute)
    else throw new Error(`构建产物仅允许常规文件 ${entry.name}`)
  }
  return found.sort()
}

const items = await files(source)
const front = items.filter(path => !path.endsWith('.map'))
const maps = items.filter(path => path.endsWith('.map'))
if (!front.some(path => relative(source, path) === 'index.html')) throw new Error('构建缺少入口 index.html')
if (!maps.length) throw new Error('构建缺少内部调试资料，先用 INTERNAL_DEBUG=1 npm run build')
for (const path of front.filter(path => path.endsWith('.js'))) {
  const contents = await readFile(path, 'utf8')
  if (/\/[/#*][#@]?\s*sourceMappingURL\s*=/.test(contents)) {
    throw new Error(`公开脚本包含调试指向 ${basename(path)}`)
  }
}
const deployed = []
const privateMaps = []
await mkdir(dirname(destination), { recursive: true })
await mkdir(destination)
for (const [paths, directory, manifest] of [[front, 'public', deployed], [maps, 'private', privateMaps]]) {
  await mkdir(join(destination, directory))
  for (const path of paths) {
    const name = relative(source, path)
    const target = join(destination, directory, name)
    await mkdir(dirname(target), { recursive: true })
    await cp(path, target, { errorOnExist: true, force: false })
    const data = await readFile(target)
    manifest.push({ path: name, bytes: (await lstat(target)).size, sha256: createHash('sha256').update(data).digest('hex') })
  }
}

// 公开印次清单：页面（Vue 工作台与现场简报）凭它显示本次印次、决定子目录路由 base。
const editionManifest = {
  schema: 1,
  edition,
  editionLabel: edition === 'EDITION-01' ? '上一印次（根目录原件）' : `子目录印次 ${edition}`,
  publicPrefix,
  entry: 'index.html',
  desk: 'desk.html',
  base: './',
  sourcemap: 'hidden',
  publishedAt: new Date().toISOString(),
}
const manifestBytes = Buffer.from(JSON.stringify(editionManifest, null, 2) + '\n', 'utf8')
await writeFile(join(destination, 'public', 'edition.json'), manifestBytes, { flag: 'wx' })
deployed.push({
  path: 'edition.json',
  bytes: manifestBytes.length,
  sha256: createHash('sha256').update(manifestBytes).digest('hex'),
})
deployed.sort((a, b) => a.path.localeCompare(b.path))

// 归档本次交付对应的源码快照到维护端 private/source：
// 之后即使工作区源码已切换到新印次，也能按报错印次查到该次源码。
await mkdir(join(destination, 'private', 'source'), { recursive: true })
await cp(resolve('src'), join(destination, 'private', 'source', 'src'), { recursive: true })
for (const rootFile of ['index.html', 'desk.html', 'desk.js', 'bulletin.js', 'vite.config.ts', 'package.json']) {
  try {
    await cp(resolve(rootFile), join(destination, 'private', 'source', rootFile))
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
}

await writeFile(join(destination, 'private', 'receipt.json'), JSON.stringify({
  edition,
  publicPrefix,
  deployed,
  maps: privateMaps,
}, null, 2) + '\n', { flag: 'wx' })
console.log(JSON.stringify({
  edition,
  publicPrefix,
  publicDirectory: join(destination, 'public'),
  privateDirectory: join(destination, 'private'),
  publicFiles: deployed.length,
  privateMaps: privateMaps.length,
  sourceSnapshot: join(destination, 'private', 'source'),
}, null, 2))
