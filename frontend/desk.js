import { renderBulletin } from './bulletin.js';

// 印次标识由本次交付 public 下的 edition.json 提供（publish-proof 签发时写入）。
// 简报页与工作台同处一个印次子目录，返回链接始终是相对的 ./index.html。
async function renderEditionBadge() {
  const badge = document.querySelector('#desk-edition-badge');
  if (!badge) return;
  try {
    const url = new URL('./edition.json', document.baseURI).href;
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error(`edition.json HTTP ${response.status}`);
    const manifest = await response.json();
    badge.innerHTML = '';
    const label = document.createElement('span');
    label.textContent = `印次 ${manifest.edition}`;
    badge.append(label);
    if (manifest.publicPrefix) {
      const prefix = document.createElement('span');
      prefix.className = 'edition-prefix';
      prefix.textContent = manifest.publicPrefix;
      badge.append(prefix);
    }
    document.title = `现场简报 · ${manifest.edition}`;
  } catch {
    // 本地开发或未注入印次清单时保持中性显示，不影响简报编辑。
    badge.textContent = '印次 DEV';
  }
}

renderEditionBadge();

const draft = document.querySelector('#draft');
const article = document.querySelector('#published');
draft.value = localStorage.getItem('field-bulletin') ?? '<p>北岭步道开放</p>';
renderBulletin(article, draft.value);
document.querySelector('#save').addEventListener('click', () => {
  localStorage.setItem('field-bulletin', draft.value);
  renderBulletin(article, draft.value);
});
