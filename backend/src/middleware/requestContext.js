import crypto from 'node:crypto';
import { logger } from '../utils/logger.js';

export function requestContext(req, res, next) {
  const incoming = req.headers['x-request-id'];
  const requestId =
    typeof incoming === 'string' && incoming.trim().length > 0 && incoming.length <= 64
      ? incoming.trim()
      : `req_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const start = Date.now();
  res.on('finish', () => {
    logger.info('http.request', `${req.method} ${req.originalUrl}`, {
      request_id: requestId,
      method: req.method,
      path: req.originalUrl,
      status_code: res.statusCode,
      duration_ms: Date.now() - start,
      merchant_id: req.merchantId || undefined,
    });
  });

  next();
}
