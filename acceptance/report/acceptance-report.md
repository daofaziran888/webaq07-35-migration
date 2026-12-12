# 印务子目录迁移 · 浏览器验收报告

- 时间：2026-12-12T07:31:49.003465+00:00
- 部署地址：http://127.0.0.1:5173
- 结果：**28/28 通过**

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| http-health | ✅ | {   "ok": true,   "service": "proof-deploy",   "editions": [     "EDITION-02",     "EDITION-01"   ] } |
| e02-direct-edition | ✅ | 本次印次 EDITION-02 交付目录 /editions/EDITION-02/ 签发时间 2026/12/12 07:13:59 |
| e02-direct-school-data | ✅ | missing=[]; tableChars=729 |
| e02-resource-app-200 | ✅ | {'url': 'http://127.0.0.1:5173/editions/EDITION-02/assets/app-CbGMY5gk.js', 'status': 200, 'content_type': 'text/javascript; charset=utf-8'} |
| e02-no-root-asset | ✅ | [] |
| e02-no-failed-resources | ✅ | failed=[]; bad=[]; consoleErrors=[] |
| e02-claim-download | ✅ | file=proof-BLZX-2026-Q1-YW.html, suggested=proof-BLZX-2026-Q1-YW.html, bytes=669 |
| e02-browser-error-captured | ✅ | {"script": "assets/app-CbGMY5gk.js", "line": 27, "column": 303, "fullScriptUrl": "http://127.0.0.1:5173/editions/EDITION-02/assets/app-CbGMY5gk.js", "message": "[proof-diagnostic] 印制交付脚本自检报错｜印次=EDITION-02｜时间=2026-12-12T0 |
| e02-error-edition-marked | ✅ | [proof-diagnostic] 印制交付脚本自检报错｜印次=EDITION-02｜时间=2026-12-12T07:31:45.921Z |
| e02-desk-edition-badge | ✅ | 印次 EDITION-02 /editions/EDITION-02/ |
| e02-desk-bulletin-data | ✅ | 北岭中学 2026 年秋季第一次月考印制现场简报：  本次两个印次（EDITION-01 根目录原件、EDITION-02 子目录交付）在同一部署环境并行领取，校样资源均按印次目录加载。  · 七年级语文卷 BLZX-2026-Q1-YW：3 道考生题已准印 · 七年级数学卷 BLZX-2026-Q1-SX：2 道考生 |
| e02-desk-back-relative | ✅ | href=./index.html |
| e02-desk-return-same-edition | ✅ | http://127.0.0.1:5173/editions/EDITION-02/index.html |
| e02-desk-to-proof | ✅ | http://127.0.0.1:5173/editions/EDITION-02/print-proofs |
| e02-desk-resources-ok | ✅ | failed=[]; bad=[] |
| e01-root-entry | ✅ | http://127.0.0.1:5173/ |
| e01-root-proof-data | ✅ | 试卷号	题号	用途	校样预览	内部备注	状态	办理 BLZX-2026-Q1-YW	YW-01	考生	  下列词语中，加点字注音全部正确的一项是（　）  北岭（běi lǐng）　栈道（zhàn dào） 修葺（xiū qì）　镌刻（juā |
| e01-root-old-asset-200 | ✅ | {'url': 'http://127.0.0.1:5173/assets/app-CX5VmhxY.js', 'status': 200, 'content_type': 'text/javascript; charset=utf-8'} |
| e01-root-resources-ok | ✅ | failed=[]; bad=[] |
| e01-desk-original-link | ✅ | href=/ |
| e01-desk-return-root | ✅ | http://127.0.0.1:5173/ |
| secrecy-map-e02 | ✅ | status=404, leaked=False |
| secrecy-map-e01 | ✅ | status=404, leaked=False |
| secrecy-receipt-e02-private | ✅ | status=404, leaked=False |
| secrecy-receipt-e01-private | ✅ | status=404, leaked=False |
| secrecy-traversal-private | ✅ | status=404, leaked=False |
| secrecy-pending-tickets | ✅ | status=404, leaked=False |
| public-edition-manifest | ✅ | status=200, edition=EDITION-02 |
