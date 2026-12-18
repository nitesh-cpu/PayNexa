import crypto from 'node:crypto';
import { env } from '../config/env.js';

export function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function hashRequestPayload(payload) {
  const normalized = JSON.stringify(sortObjectKeys(payload ?? {}));
  return sha256(normalized);
}

function sortObjectKeys(val) {
  if (val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map(sortObjectKeys);
  return Object.keys(val)
    .sort()
    .reduce((acc, k) => {
      acc[k] = sortObjectKeys(val[k]);
      return acc;
    }, {});
}

export function generateRandomToken(prefix = 'tok', bytes = 24) {
  return `${prefix}_${crypto.randomBytes(bytes).toString('hex')}`;
}

export function generateApiKeyPair() {
  const prefix = `pnx_test_${crypto.randomBytes(6).toString('hex')}`;
  const secret = crypto.randomBytes(24).toString('hex');
  const fullKey = `${prefix}.${secret}`;
  const secretHash = sha256(`${fullKey}:${env.hmacPepper}`);
  return { prefix, fullKey, secretHash };
}

export function hashApiKey(fullKey) {
  return sha256(`${fullKey}:${env.hmacPepper}`);
}

export function signWebhookPayload(secret, timestamp, rawBody) {
  const signedContent = `${timestamp}.${rawBody}`;
  return crypto.createHmac('sha256', secret).update(signedContent).digest('hex');
}

function getEncryptionKey() {
  return crypto.createHash('sha256').update(env.sessionSecret).digest();
}

export function encryptSecret(plaintext) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(ciphertext) {
  const [ivHex, tagHex, dataHex] = ciphertext.split(':');
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getEncryptionKey(),
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}
