const REDACT_KEYS = new Set([
  'password',
  'password_hash',
  'secret',
  'secret_hash',
  'api_key',
  'token',
  'authorization',
  'pan',
  'cvv',
  'pin',
  'upi_pin',
  'banking_password',
]);

function sanitize(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(sanitize);
  const out = {};
  for (const [key, value] of Object.entries(obj)) {
    if (REDACT_KEYS.has(key.toLowerCase())) {
      out[key] = '[REDACTED]';
    } else if (value && typeof value === 'object') {
      out[key] = sanitize(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export function log(level, module, message, meta = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    severity: level,
    module,
    message,
    ...sanitize(meta),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  info: (module, message, meta) => log('info', module, message, meta),
  warn: (module, message, meta) => log('warn', module, message, meta),
  error: (module, message, meta) => log('error', module, message, meta),
};
