import { ref } from 'vue'

// 一次印次交付的公开身份清单。
// publish-proof 签发时把 edition.json 写入该印次的 public 目录；
// 子目录部署下页面通过相对路径 ./edition.json 领取，和 assets 一样不依赖站点根。
export interface EditionManifest {
  schema: 1
  edition: string
  editionLabel?: string
  publicPrefix?: string
  entry?: string
  desk?: string
  publishedAt?: string
  base?: string
}

// 应用内共享的当前印次（bootstrap 时先领取清单再挂载）。
export const editionInfo = ref<EditionManifest | null>(null)

function fallbackManifest(): EditionManifest {
  // 本地 vite dev 没有签发清单：按根目录开发台处理，不显示伪造印次。
  return { schema: 1, edition: 'DEV', editionLabel: '本地开发', publicPrefix: '/' }
}

export async function loadEditionManifest(): Promise<EditionManifest> {
  if (editionInfo.value) return editionInfo.value
  try {
    // document.baseURI 对深链（如 /editions/EDITION-02/print-proofs）仍指向当前文档，
    // ./edition.json 会解析到该印次入口目录，而不是站点根。
    const url = new URL('./edition.json', document.baseURI).href
    const response = await fetch(url, { cache: 'no-store' })
    if (!response.ok) throw new Error(`edition.json HTTP ${response.status}`)
    const manifest = (await response.json()) as EditionManifest
    if (!manifest.edition) throw new Error('edition.json 缺少 edition')
    editionInfo.value = manifest
    return manifest
  } catch {
    const fallback = fallbackManifest()
    editionInfo.value = fallback
    return fallback
  }
}

// vue-router 的 history base 必须与子目录前缀一致，
// 这样 /print-proofs 这类前端路由在 /editions/<印次>/ 下不会跳到站点根。
export function routerBase(manifest: EditionManifest): string {
  const prefix = manifest.publicPrefix || '/'
  return prefix.charAt(0) === '/' ? prefix : `/${prefix}`
}
