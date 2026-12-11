import { randomBytes, scryptSync, createCipheriv, createDecipheriv } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';

export class BankStore {
  constructor(dir) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.file = path.join(dir, 'bank-data.json');
    if (!existsSync(this.file)) this.reset();
  }
  read() { return JSON.parse(readFileSync(this.file, 'utf8')); }
  save(value) {
    const temp = this.file + '.tmp';
    writeFileSync(temp, JSON.stringify(value, null, 2), { mode: 0o600 });
    renameSync(temp, this.file);
  }
  reset() {
    this.save({ version: 1, encrypted: false, accounts: [
      { id: '1001', name: '林知夏', type: '个人活期账户', balance: 12865000 },
      { id: '1002', name: '陈亦舟', type: '个人活期账户', balance: 4820000 },
      { id: '8001', name: '青禾设计工作室', type: '企业结算账户', balance: 32680000 }
    ], transactions: [{ id: 'DEMO-001', from: '演示期初', to: '1001', amount: 12865000, note: '演示账户期初余额', time: new Date().toISOString() }] });
  }
  data() { const data = this.read(); if (data.encrypted) throw new Error('余额已加密，请先解密后转账'); return data; }
  encrypt(password) {
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) throw new Error('口令长度需要为 8–128 个字符');
    const data = this.data();
    const salt = randomBytes(16);
    const key = scryptSync(password, salt, 32);
    try {
      data.accounts = data.accounts.map(account => {
        const iv = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', key, iv);
        cipher.setAAD(Buffer.from(`balance:${account.id}`));
        const ciphertext = Buffer.concat([cipher.update(String(account.balance), 'utf8'), cipher.final()]);
        return { ...account, balance: { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') } };
      });
      data.encrypted = true;
      data.encryption = { scope: 'account-balances', algorithm: 'AES-256-GCM', kdf: 'scrypt', salt: salt.toString('base64') };
      this.save(data);
    } finally { key.fill(0); }
  }
  decrypt(password) {
    const data = this.read();
    if (!data.encrypted) throw new Error('余额已经是明文状态');
    if (typeof password !== 'string' || password.length > 128) throw new Error('请输入有效口令');
    let plain;
    const legacy = !data.encryption && typeof data.ciphertext === 'string';
    const key = scryptSync(password, Buffer.from(legacy ? data.salt : data.encryption.salt, 'base64'), 32);
    try {
      const decryptValue = (value, accountId) => {
        const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(value.iv, 'base64'));
        if (!legacy) decipher.setAAD(Buffer.from(`balance:${accountId}`));
        decipher.setAuthTag(Buffer.from(value.tag, 'base64'));
        return Buffer.concat([decipher.update(Buffer.from(value.ciphertext, 'base64')), decipher.final()]).toString('utf8');
      };
      // Allow previously created whole-file ciphertext to be recovered with its original password.
      if (legacy) plain = JSON.parse(decryptValue(data));
      else {
        if (data.encryption.scope !== 'account-balances' || !data.accounts.length) throw new Error('Invalid encrypted data');
        const accounts = data.accounts.map(account => {
          const balance = Number(decryptValue(account.balance, account.id));
          if (!Number.isSafeInteger(balance) || balance < 0) throw new Error('Invalid balance');
          return { ...account, balance };
        });
        plain = { ...data, accounts, encrypted: false };
        delete plain.encryption;
      }
    } catch { throw new Error('口令错误或余额密文已被篡改，原文件保持不变'); }
    finally { key.fill(0); }
    this.save(plain);
  }
  transfer({ from, to, amount, note = '' }) {
    const data = this.data();
    if (typeof amount !== 'string' || !/^\d{1,9}(\.\d{1,2})?$/.test(amount)) throw new Error('请输入有效金额，最多两位小数');
    const cents = Math.round(Number(amount) * 100);
    const source = data.accounts.find(a => a.id === from), target = data.accounts.find(a => a.id === to);
    if (!source || !target || from === to) throw new Error('请选择两个不同的账户');
    if (cents <= 0 || cents > source.balance) throw new Error('金额必须大于零且不能超过可用余额');
    if (typeof note !== 'string' || note.length > 100) throw new Error('备注不能超过 100 字');
    source.balance -= cents; target.balance += cents;
    data.transactions.unshift({ id: randomBytes(6).toString('hex').toUpperCase(), from, to, amount: cents, note, time: new Date().toISOString() });
    this.save(data);
  }
}
