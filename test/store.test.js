import { randomBytes, scryptSync, createCipheriv } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BankStore } from '../store.js';
function fixture(t) { const dir = mkdtempSync(path.join(tmpdir(), 'bank-test-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return new BankStore(dir); }
test('transfer preserves total funds and persists exact cents', t => {
  const store = fixture(t), before = store.data();
  store.transfer({ from: '1001', to: '1002', amount: '123.45', note: '测试' });
  const after = store.data();
  assert.equal(after.accounts[0].balance, before.accounts[0].balance - 12345);
  assert.equal(after.accounts[1].balance, before.accounts[1].balance + 12345);
  assert.equal(after.transactions[0].amount, 12345);
});
test('invalid transfers do not change disk data', t => {
  const store = fixture(t), original = readFileSync(store.file, 'utf8');
  for (const amount of ['0', '-1', '0.001', '999999999', 'NaN', '1e2', 100]) assert.throws(() => store.transfer({ from: '1001', to: '1002', amount }));
  assert.throws(() => store.transfer({ from: '1001', to: '1001', amount: '1' }));
  assert.equal(readFileSync(store.file, 'utf8'), original);
});
test('encryption hides only balances, preserves other fields and survives reopening', t => {
  const store = fixture(t), before = store.data();
  store.encrypt('demo-password');
  const encrypted = readFileSync(store.file, 'utf8');
  const saved = store.read();
  assert.equal(saved.accounts[0].name, before.accounts[0].name);
  assert.deepEqual(saved.transactions, before.transactions);
  for (let i = 0; i < saved.accounts.length; i++) {
    assert.equal(typeof saved.accounts[i].balance, 'object');
    assert.deepEqual({ ...saved.accounts[i], balance: 0 }, { ...before.accounts[i], balance: 0 });
  }
  assert.equal(new Set(saved.accounts.map(a => a.balance.iv)).size, saved.accounts.length);
  assert.throws(() => store.transfer({ from: '1001', to: '1002', amount: '1' }));
  assert.throws(() => store.decrypt('wrong-password'));
  assert.equal(readFileSync(store.file, 'utf8'), encrypted);
  new BankStore(path.dirname(store.file)).decrypt('demo-password');
  assert.deepEqual(store.data(), before);
});
test('authentication rejects tampered ciphertext without overwriting it', t => {
  const store = fixture(t); store.encrypt('demo-password');
  const data = store.read(), bytes = Buffer.from(data.accounts[2].balance.ciphertext, 'base64'); bytes[0] ^= 1;
  data.accounts[2].balance.ciphertext = bytes.toString('base64'); store.save(data);
  assert.throws(() => store.decrypt('demo-password'));
  assert.deepEqual(store.read(), data);
});
test('random salt and nonce produce different ciphertext; reset unlocks', t => {
  const store = fixture(t);
  assert.throws(() => store.encrypt('short'));
  store.encrypt('demo-password'); const first = store.read(); store.decrypt('demo-password'); store.encrypt('demo-password');
  assert.notEqual(store.read().accounts[0].balance.ciphertext, first.accounts[0].balance.ciphertext);
  store.reset(); assert.equal(store.data().accounts.length, 3);
});

test('balance ciphertext cannot be moved between accounts', t => {
  const store = fixture(t); store.encrypt('demo-password');
  const data = store.read();
  [data.accounts[0].balance, data.accounts[1].balance] = [data.accounts[1].balance, data.accounts[0].balance];
  store.save(data);
  assert.throws(() => store.decrypt('demo-password'));
  assert.deepEqual(store.read(), data);
});
test('previous whole-file format can still be decrypted without data loss', t => {
  const store = fixture(t), before = store.data();
  const salt = randomBytes(16), iv = randomBytes(12), key = scryptSync('old-password', salt, 32);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(before)), cipher.final()]);
  store.save({ version: 1, encrypted: true, salt: salt.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') });
  store.decrypt('old-password');
  assert.deepEqual(store.data(), before);
});
