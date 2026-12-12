#!/usr/bin/env node
// 印次子目录交付服务器：
//   /                              -> 注册表中 prefix='/' 的上一印次 public（EDITION-01 原公开链接）
//   /editions/<印次>/...           -> 该印次 public（相对基址构建，资源按子目录领取）
//   /__deploy__/health|registry|/  -> 部署运维入口（不暴露 private 与 sourcemap）
// 安全约定：只暴露各印次 public 目录；.map、private、receipt 一律 404；路径穿越拒绝。
// 用法：node scripts/serve-deploy.mjs [--host 127.0.0.1] [--port 5173] [--registry proof-releases/deploy-registry.json]
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { existsSync } from 'node:fs'
import { dirname, extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
function option(name, fallback) {
  const index = args.indexOf(name)
  return index >= 0 ? args[index + 1] : fallback
}
const host = option('--host', process.env.DEPLOY_HOST || '127.0.0.1')
const port = Number(option('--port', process.env.DEPLOY_PORT || process.env.PORT || 5173))
const registryArg = option('--registry', 'proof-releases/deploy-registry.json')
// 脚本位于 <frontend>/scripts/，默认以前端目录为根，保证从任意 cwd 启动都能找到交付树；
// 也可用 --root 显式指定。
const scriptDirectory = dirname(fileURLToPath(import.meta.url))
const frontendRoot = resolve(option('--root', dirname(scriptDirectory)))

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
}

async function loadRegistry() {
  const registryPath = resolve(frontendRoot, registryArg)
  if (existsSync(registryPath)) {
    const registry = JSON.parse(await readFile(registryPath, 'utf8'))
    return registry.entries.map((entry) => ({
      edition: entry.edition,
      prefix: entry.prefix,
      publicDir: resolve(frontendRoot, entry.publicDir),
      role: entry.role ?? 'subdir-edition',
    }))
  }
  // 无注册表时的约定：EDITION-01 挂根，其余印次挂 /editions/<id>/。
  const releasesRoot = resolve(frontendRoot, 'proof-releases')
  const entries = []
  if (existsSync(releasesRoot)) {
    const { readdir } = await import('node:fs/promises')
    for (const name of await readdir(releasesRoot, { withFileTypes: true })) {
      if (!name.isDirectory() || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name.name)) continue
      const publicDir = join(releasesRoot, name.name, 'public')
      if (!existsSync(join(publicDir, 'index.html'))) continue
      entries.push({
        edition: name.name,
        prefix: name.name === 'EDITION-01' ? '/' : `/editions/${name.name}/`,
        publicDir,
        role: name.name === 'EDITION-01' ? 'previous-root' : 'subdir-edition',
      })
    }
  }
  return entries.sort((a, b) => b.prefix.length - a.prefix.length)
}

const entries = await loadRegistry()
// 长前缀优先，避免 '/' 抢先匹配。
entries.sort((a, b) => b.prefix.length - a.prefix.length)

function decodePathname(rawUrl) {
  const url = new URL(rawUrl, `http://${host}:${port}`)
  let pathname = url.pathname
  try {
    pathname = decodeURIComponent(pathname)
  } catch {
    return null
  }
  return pathname
}

function matchEntry(pathname) {
  for (const entry of entries) {
    if (entry.prefix === '/') {
      return { entry, relativePath: pathname.replace(/^\//, '') }
    }
    if (pathname === entry.prefix.slice(0, -1)) {
      return { entry, redirect: `${entry.prefix}${new URL('http://x' + pathname).search}` }
    }
    if (pathname.startsWith(entry.prefix)) {
      return { entry, relativePath: pathname.slice(entry.prefix.length) }
    }
  }
  return null
}

function isForbiddenPublicPath(relativePath) {
  const normalized = normalize(relativePath).replaceAll('\\', '/')
  if (normalized === 'private' || normalized.startsWith('private/')) return true
  if (normalized.endsWith('.map')) return true
  if (/(^|\/)receipt\.json$/.test(normalized)) return true
  if (/(^|\/)pending-mappings\.json$/.test(normalized)) return true
  if (normalized.includes('/../') || normalized.startsWith('..')) return true
  return false
}

function sendFile(response, filePath, status = 200) {
  const type = MIME[extname(filePath).toLowerCase()] ?? 'application/octet-stream'
  response.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': filePath.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  })
  createReadStream(filePath).on('error', () => {
    if (!response.headersSent) response.writeHead(500)
    response.end('internal error')
  }).pipe(response)
}

function sendJson(response, payload, status = 200) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(payload, null, 2))
}

const portalHtml = (() => {
  const rows = entries.map((entry) => {
    const proofUrl = entry.prefix === '/' ? '/print-proofs' : `${entry.prefix}print-proofs`
    const deskUrl = `${entry.prefix}desk.html`
    return `<li><strong>${entry.edition}</strong> <span class="role">${entry.role}</span>
      <a href="${proofUrl}">直达印制校样</a> <a href="${deskUrl}">现场简报</a>
      <code>${entry.prefix}</code></li>`
  }).join('\n')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>印次部署入口</title>
<style>body{font-family:sans-serif;max-width:860px;margin:40px auto;padding:0 20px;color:#1f2937}li{margin:14px 0}a{margin-right:14px}code{color:#50665e}</style></head>
<body><h1>印务子目录部署 · 印次入口</h1><p>同一部署环境同时提供以下印次；公开请求不提供 sourcemap 与 private 回执。</p><ul>${rows}</ul>
<p><a href="/__deploy__/health">健康检查</a> · <a href="/__deploy__/registry.json">部署注册表</a></p></body></html>`
})()

const server = createServer(async (request, response) => {
  const started = Date.now()
  const log = (status, extra = '') => {
    console.log(`${new Date().toISOString()} ${request.method} ${request.url} -> ${status} ${extra} (${Date.now() - started}ms)`)
  }
  try {
    const pathname = decodePathname(request.url)
    if (!pathname) { response.writeHead(400); response.end('bad request'); return log(400, 'bad encoding') }

    if (pathname === '/favicon.ico') {
      response.writeHead(204, { 'Cache-Control': 'no-store' })
      response.end()
      return log(204, 'favicon')
    }

    if (pathname === '/__deploy__/health') {
      sendJson(response, { ok: true, service: 'proof-deploy', editions: entries.map((e) => e.edition) })
      return log(200, 'health')
    }
    if (pathname === '/__deploy__/registry.json') {
      sendJson(response, { schema: 1, entries: entries.map(({ edition, prefix, role, publicDir }) => ({ edition, prefix, role, publicDir })) })
      return log(200, 'registry')
    }
    if (pathname === '/__deploy__/' || pathname === '/__deploy__') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
      response.end(portalHtml)
      return log(200, 'portal')
    }

    const match = matchEntry(pathname)
    if (!match) { response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); response.end('no edition mapping'); return log(404, 'no mapping') }
    if (match.redirect) {
      response.writeHead(301, { Location: match.redirect })
      response.end()
      return log(301, `${match.entry.edition} trailing slash`)
    }
    const { entry, relativePath } = match
    if (isForbiddenPublicPath(relativePath)) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('not found')
      return log(404, `forbidden ${relativePath} @${entry.edition}`)
    }

    const publicRoot = resolve(entry.publicDir)
    let target = resolve(publicRoot, relativePath || 'index.html')
    if (!target.startsWith(publicRoot + sep) && target !== publicRoot) {
      response.writeHead(403); response.end('forbidden'); return log(403, 'traversal')
    }

    let info = null
    try { info = await stat(target) } catch { info = null }
    if (info?.isDirectory()) target = join(target, 'index.html')

    if (info && info.isFile()) {
      sendFile(response, target)
      return log(200, `${entry.edition} ${relativePath || 'index.html'}`)
    }

    // 不存在的路径：无扩展名的导航路由回退到该印次 index.html（history 路由深链）；
    // 带资源扩展名的请求直接 404，让“拿不到资源”在验收中可见。
    const hasExtension = extname(pathname) !== ''
    const acceptsHtml = (request.headers.accept ?? '').includes('text/html')
    if (!hasExtension || acceptsHtml) {
      const indexFile = join(publicRoot, 'index.html')
      if (existsSync(indexFile)) {
        sendFile(response, indexFile)
        return log(200, `${entry.edition} SPA fallback ${relativePath}`)
      }
    }
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    response.end('resource not found')
    return log(404, `${entry.edition} missing ${relativePath}`)
  } catch (error) {
    console.error('server error', error)
    if (!response.headersSent) response.writeHead(500)
    response.end('server error')
    log(500, String(error?.message ?? error))
  }
})

server.listen(port, host, () => {
  console.log(`[serve-deploy] 印务部署服务已启动 http://${host}:${port}`)
  for (const entry of entries) {
    console.log(`[serve-deploy]   ${entry.edition} ${entry.prefix} -> ${entry.publicDir} (${entry.role})`)
  }
  console.log(`[serve-deploy] 运维入口 http://${host}:${port}/__deploy__/`)
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)))
}
