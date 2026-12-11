const $ = selector => document.querySelector(selector);
let state;
let refreshing = false;
let lastSnapshot = '';
const balanceText = value => typeof value === 'number' ? money(value) : value?.ciphertext || '—';
const money = n => new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(n / 100);
const titles = { overview: ['账户总览', '欢迎使用澄明网上银行。', '查看您的账户与近期交易，便捷办理转账。'], transfer: ['转账汇款', '每一笔流转，都有迹可循。', '在账户之间便捷转账，随时查看资金动态。'], history: ['交易记录', '记录每一次资金流动。', '清晰查看演示账户的全部交易。'] };
function navigate(view) {
  document.querySelectorAll('.view').forEach(el => el.hidden = el.id !== view);
  document.querySelectorAll('.nav').forEach(el => el.classList.toggle('active', el.dataset.view === view));
  const [label, title, description] = titles[view];
  $('#page-label').textContent = label; $('#page-title').textContent = title; $('#page-description').textContent = description;
}
document.querySelectorAll('[data-view]').forEach(el => el.addEventListener('click', () => navigate(el.dataset.view)));
function notice(message, error = false) { $('#notice').hidden = false; $('#notice').textContent = message; $('#notice').className = error ? 'error' : ''; }
async function api(route, body) {
  const response = await fetch('/api/' + route, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await response.json(); if (!response.ok) throw new Error(data.error); return data;
}
const escapeHTML = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function table(rows) {
  if (state.legacyEncrypted) return '<div class="empty">旧版整文件密文，请先使用原口令解密。</div>';
  if (!rows.length) return '<div class="empty">暂无交易记录</div>';
  const name = id => state.accounts.find(a => a.id === id)?.name || id;
  return '<table><thead><tr><th>交易信息</th><th>付款方 / 收款方</th><th>金额</th><th>时间</th><th>状态</th></tr></thead><tbody>' + rows.map(t => `<tr><td>${escapeHTML(t.note || '账户转账')}<span class="transaction-note">${escapeHTML(t.id)}</span></td><td>${escapeHTML(name(t.from))} / ${escapeHTML(name(t.to))}</td><td>${money(t.amount)}</td><td>${new Date(t.time).toLocaleString('zh-CN', { hour12: false })}</td><td><span class="success">已完成</span></td></tr>`).join('') + '</tbody></table>';
}
async function refresh() {
  const next = await api('state');
  const snapshot = JSON.stringify(next);
  if (snapshot === lastSnapshot) return;
  state = next;
  lastSnapshot = snapshot;
  const locked = state.encrypted;
  $('#state-badge').textContent = locked ? '转账暂不可用' : '服务正常';
  $('#state-badge').classList.toggle('locked', locked);
  $('#total').textContent = locked ? '—' : money(state.accounts.reduce((sum, a) => sum + a.balance, 0));
  $('#account-count').textContent = `${state.accounts.length} 个演示账户`;
  $('#accounts').innerHTML = state.accounts.map(a => `<article class="account"><div class="account-top"><span class="account-icon">${a.id === '8001' ? '▦' : '◉'}</span><div><div class="account-name">${escapeHTML(a.name)}</div><div class="account-type">${escapeHTML(a.type)}</div></div></div><div class="account-id">6228 •••• •••• ${a.id}</div><div class="account-amount${typeof a.balance === 'object' ? ' ciphertext' : ''}">${escapeHTML(balanceText(a.balance))}</div><div class="account-caption">可用余额 · CNY</div></article>`).join('');
  $('#recent').innerHTML = table(state.transactions.slice(0, 4)); $('#transactions').innerHTML = table(state.transactions);
  for (const key of ['from', 'to']) {
    const select = $(`[name="${key}"]`), prior = select.value;
    select.innerHTML = state.accounts.map(a => `<option value="${a.id}">${escapeHTML(a.name)} · ${a.id}</option>`).join('');
    select.value = state.accounts.some(a => a.id === prior) ? prior : state.accounts[key === 'from' ? 0 : 1]?.id || '';
  }
  $('#transfer-form').querySelectorAll('input, select, button').forEach(el => el.disabled = locked);
  $('#transfer-hint').textContent = locked ? '当前余额不可用于计算，暂时无法办理转账。' : '请核对收款账户和金额后确认转账。';

}
async function perform(button, operation, message) {
  button.disabled = true;
  try { await operation(); await refresh(); notice(message); }
  catch (error) { notice(error.message, true); }
  finally { button.disabled = button.closest('#transfer-form') ? Boolean(state?.encrypted) : false; }
}
$('#transfer-form').addEventListener('submit', async event => {
  event.preventDefault(); const form = event.currentTarget;
  await perform(form.querySelector('button'), async () => { await api('transfer', Object.fromEntries(new FormData(form))); form.elements.amount.value = ''; form.elements.note.value = ''; }, '转账成功，账户余额和交易记录已保存。');
});
async function syncState() {
  if (refreshing) return;
  refreshing = true;
  try { await refresh(); }
  catch (error) { notice('无法加载数据：' + error.message, true); }
  finally { refreshing = false; }
}
syncState();
setInterval(() => { if (!document.hidden) syncState(); }, 1500);
window.addEventListener('focus', syncState);
