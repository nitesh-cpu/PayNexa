import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertValidOrderTransition,
  assertValidAttemptTransition,
} from '../src/modules/payments/paymentEngine.js';

test('order state machine allows valid transitions and blocks paid -> failed', () => {
  assert.doesNotThrow(() => assertValidOrderTransition('created', 'checkout_open'));
  assert.doesNotThrow(() => assertValidOrderTransition('processing', 'paid'));
  assert.throws(
    () => assertValidOrderTransition('paid', 'failed'),
    (err) => err.code === 'INVALID_ORDER_STATE'
  );
});

test('attempt state machine allows unknown -> succeeded (recovery) and blocks succeeded -> failed', () => {
  assert.doesNotThrow(() => assertValidAttemptTransition('unknown', 'succeeded'));
  assert.throws(
    () => assertValidAttemptTransition('succeeded', 'failed'),
    (err) => err.code === 'INVALID_ATTEMPT_STATE'
  );
});
