// 印制交付的维护自检：在交付页面内抛出一次带印次标记的脚本错误。
// 浏览器报错栈给出发布脚本（assets/app-<hash>.js）的行、列，
// 维护端据此用该印次 private/receipt.json + sourcemap 运行 locate-proof，
// 回到本次交付对应的源码位置。坐标必须与报错印次的回执一起使用，
// 不能拿新印次的回执去定位旧印次的脚本。
export function triggerProofDiagnostic(edition: string): never {
  const stamp = new Date().toISOString()
  throw new Error(`[proof-diagnostic] 印制交付脚本自检报错｜印次=${edition}｜时间=${stamp}`)
}
