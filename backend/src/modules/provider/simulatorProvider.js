import crypto from 'node:crypto';
import { pool } from '../../db/pool.js';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Deterministic Payment Simulator (Release 1)
 * Simulates UPI, Card, Net Banking, and Wallet flows without real money movement.
 */
export class SimulatorProvider {
  constructor() {
    this.name = 'simulator';
  }

  async getConfig(merchantId) {
    const { rows } = await pool.query(
      `SELECT default_scenario, latency_ms FROM simulator_configs WHERE merchant_id = $1
       UNION ALL
       SELECT default_scenario, latency_ms FROM simulator_configs WHERE merchant_id IS NULL
       LIMIT 1`,
      [merchantId]
    );
    return rows[0] || { default_scenario: 'auto', latency_ms: 80 };
  }

  async createPayment({ merchantId, orderId, attemptId, amountMinor, currency, paymentMethod, scenario = 'auto' }) {
    const config = await this.getConfig(merchantId);
    const effectiveScenario = scenario === 'auto'
      ? (config.default_scenario === 'auto' ? 'success' : config.default_scenario)
      : scenario;

    if (config.latency_ms > 0) {
      await sleep(Math.min(config.latency_ms, 1500));
    }

    const providerReference = `sim_pay_${crypto.randomBytes(8).toString('hex')}`;

    switch (effectiveScenario) {
      case 'success': {
        await pool.query(
          `INSERT INTO simulator_provider_records (merchant_id, provider_reference, order_id, record_type, amount_minor, currency, status)
           VALUES ($1, $2, $3, 'payment', $4, $5, 'succeeded')
           ON CONFLICT (provider_reference) DO NOTHING`,
          [merchantId, providerReference, orderId, amountMinor, currency]
        );
        return {
          outcome: 'succeeded',
          providerReference,
          failureCode: null,
          failureReason: null,
          metadata: { simulated: true, method: paymentMethod, scenario: effectiveScenario, attemptId },
        };
      }

      case 'decline': {
        return {
          outcome: 'failed',
          providerReference,
          failureCode: 'SIM_CARD_OR_UPI_DECLINED',
          failureReason: 'Simulated payment declined by issuer/bank.',
          metadata: { simulated: true, method: paymentMethod, scenario: effectiveScenario },
        };
      }

      case 'pending': {
        await pool.query(
          `INSERT INTO simulator_provider_records (merchant_id, provider_reference, order_id, record_type, amount_minor, currency, status)
           VALUES ($1, $2, $3, 'payment', $4, $5, 'pending')
           ON CONFLICT (provider_reference) DO NOTHING`,
          [merchantId, providerReference, orderId, amountMinor, currency]
        );
        return {
          outcome: 'pending',
          providerReference,
          failureCode: null,
          failureReason: 'Awaiting simulated bank confirmation.',
          metadata: { simulated: true, method: paymentMethod, scenario: effectiveScenario },
        };
      }

      case 'timeout': {
        // Simulator actually succeeded or is pending upstream, but response timed out!
        await pool.query(
          `INSERT INTO simulator_provider_records (merchant_id, provider_reference, order_id, record_type, amount_minor, currency, status)
           VALUES ($1, $2, $3, 'payment', $4, $5, 'succeeded')
           ON CONFLICT (provider_reference) DO NOTHING`,
          [merchantId, providerReference, orderId, amountMinor, currency]
        );
        return {
          outcome: 'unknown',
          providerReference,
          failureCode: 'SIM_PROVIDER_TIMEOUT',
          failureReason: 'Provider response timed out; status inquiry required before retry.',
          metadata: { simulated: true, method: paymentMethod, scenario: effectiveScenario },
        };
      }

      case 'network_error': {
        return {
          outcome: 'unknown',
          providerReference,
          failureCode: 'SIM_NETWORK_ERROR',
          failureReason: 'Transient simulated network error during provider call.',
          metadata: { simulated: true, method: paymentMethod, scenario: effectiveScenario },
        };
      }

      case 'provider_downtime': {
        return {
          outcome: 'failed',
          providerReference: null,
          failureCode: 'SIM_PROVIDER_UNAVAILABLE',
          failureReason: 'Simulated payment provider is temporarily unavailable.',
          metadata: { simulated: true, method: paymentMethod, scenario: effectiveScenario },
        };
      }

      default:
        return {
          outcome: 'failed',
          providerReference,
          failureCode: 'SIM_UNKNOWN_SCENARIO',
          failureReason: `Unsupported simulator scenario: ${effectiveScenario}`,
          metadata: { simulated: true, scenario: effectiveScenario },
        };
    }
  }

  async getPaymentStatus({ providerReference }) {
    if (!providerReference) {
      return { outcome: 'failed', failureCode: 'NO_PROVIDER_REF', failureReason: 'No provider reference recorded.' };
    }
    const { rows } = await pool.query(
      `SELECT status, amount_minor, currency FROM simulator_provider_records WHERE provider_reference = $1`,
      [providerReference]
    );
    if (rows.length === 0) {
      return {
        outcome: 'failed',
        providerReference,
        failureCode: 'SIM_NOT_FOUND',
        failureReason: 'No upstream record found on simulator.',
      };
    }
    const rec = rows[0];
    if (rec.status === 'pending') {
      // Simulate pending resolving to succeeded on status inquiry
      await pool.query(
        `UPDATE simulator_provider_records SET status = 'succeeded' WHERE provider_reference = $1`,
        [providerReference]
      );
      return { outcome: 'succeeded', providerReference, amountMinor: Number(rec.amount_minor), currency: rec.currency };
    }
    return {
      outcome: rec.status === 'succeeded' ? 'succeeded' : 'failed',
      providerReference,
      amountMinor: Number(rec.amount_minor),
      currency: rec.currency,
    };
  }

  async createRefund({ merchantId, orderId, amountMinor, currency, scenario = 'success' }) {
    const providerRefundRef = `sim_ref_${crypto.randomBytes(8).toString('hex')}`;
    if (scenario === 'failed') {
      return {
        outcome: 'failed',
        providerRefundRef,
        failureReason: 'Simulated refund rejected by provider.',
      };
    }
    if (scenario === 'pending') {
      await pool.query(
        `INSERT INTO simulator_provider_records (merchant_id, provider_reference, order_id, record_type, amount_minor, currency, status)
         VALUES ($1, $2, $3, 'refund', $4, $5, 'pending')
         ON CONFLICT (provider_reference) DO NOTHING`,
        [merchantId, providerRefundRef, orderId, amountMinor, currency]
      );
      return { outcome: 'processing', providerRefundRef, failureReason: null };
    }

    await pool.query(
      `INSERT INTO simulator_provider_records (merchant_id, provider_reference, order_id, record_type, amount_minor, currency, status)
       VALUES ($1, $2, $3, 'refund', $4, $5, 'succeeded')
       ON CONFLICT (provider_reference) DO NOTHING`,
      [merchantId, providerRefundRef, orderId, amountMinor, currency]
    );
    return { outcome: 'succeeded', providerRefundRef, failureReason: null };
  }

  async getRefundStatus({ providerRefundRef }) {
    const { rows } = await pool.query(
      `SELECT status FROM simulator_provider_records WHERE provider_reference = $1`,
      [providerRefundRef]
    );
    if (rows.length === 0) return { outcome: 'failed' };
    return { outcome: rows[0].status === 'succeeded' ? 'succeeded' : 'processing' };
  }
}
