import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

const action = process.argv[2];
if (!['encrypt', 'decrypt', 'reset'].includes(action)) {
  console.error('用法：npm run encrypt / npm run decrypt / npm run reset');
  process.exit(1);
}
let hidden = false;
const output = new Writable({ write(chunk, encoding, callback) { if (!hidden) process.stdout.write(chunk, encoding); callback(); } });
const rl = createInterface({ input: process.stdin, output, terminal: Boolean(process.stdin.isTTY) });
async function secret(prompt) {
  process.stdout.write(prompt);
  hidden = true;
  try { return await rl.question(''); }
  finally { hidden = false; process.stdout.write('\n'); }
}
try {
  let body;
  if (action === 'reset') {
    const answer = await rl.question('此操作会清除当前演示数据。输入 RESET 确认：');
    if (answer !== 'RESET') throw new Error('已取消重置');
    body = { confirm: 'RESET' };
  } else {
    const password = await secret(action === 'encrypt' ? '设置加密口令（至少 8 位，输入不显示）：' : '输入解密口令（输入不显示）：');
    if (action === 'encrypt' && password !== await secret('再次输入口令：')) throw new Error('两次口令不一致，未修改数据');
    body = { password };
  }
  const response = await fetch(`http://127.0.0.1:${Number(process.env.PORT || 3000)}/api/${action}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  console.log({ encrypt: '余额已加密，网页将自动显示实际密文。', decrypt: '余额已解密，网页将自动恢复数值余额。', reset: '已恢复初始演示数据。' }[action]);
} catch (error) {
  console.error(error.cause?.code === 'ECONNREFUSED' ? '请先运行 npm start 启动银行服务。' : error.message);
  process.exitCode = 1;
} finally { rl.close(); }
