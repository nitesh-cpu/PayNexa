import { pool } from '../../db/pool.js';
import { env } from '../../config/env.js';

/**
 * Deterministic risk rules (SRS 10.3).
 * Advisory only — never blocks payments, posts ledger entries, or issues refunds.
 */
export function evaluateDeterministicRiskRules({ amountMinor, recentAttemptCount = 0, recentDeclineCount = 0 }) {
  const alerts = [];

  if (Number(amountMinor) >= 5000000) {
    alerts.push({
      rule_id: 'HIGH_AMOUNT_THRESHOLD',
      severity: 'high',
      explanation: `Transaction amount (${amountMinor} paise) exceeded configured review threshold (50,000 INR).`,
    });
  }
  if (recentAttemptCount >= 5) {
    alerts.push({
      rule_id: 'REPEATED_ATTEMPT_VELOCITY',
      severity: 'medium',
      explanation: `High payment attempt velocity detected (${recentAttemptCount} attempts in short window).`,
    });
  }
  if (recentDeclineCount >= 3) {
    alerts.push({
      rule_id: 'REPEATED_DECLINES',
      severity: 'medium',
      explanation: `Multiple consecutive declines (${recentDeclineCount}) detected for merchant/order.`,
    });
  }

  return alerts;
}

/**
 * Optional, isolated advisory ML anomaly scorer (SRS 10.5).
 * Returns null gracefully if disabled or if scoring fails/times out.
 */
export async function evaluateAdvisoryMlScore({ amountMinor, recentAttemptCount, recentDeclineCount }) {
  if (!env.mlAdvisoryEnabled) return null;

  try {
    // Deterministic heuristic simulation of an advisory ML model score [0.0000 - 1.0000]
    const amountFactor = Math.min(Number(amountMinor) / 10000000, 0.5);
    const velocityFactor = Math.min(recentAttemptCount * 0.06, 0.3);
    const declineFactor = Math.min(recentDeclineCount * 0.08, 0.2);
    const score = Number(Math.min(0.9999, amountFactor + velocityFactor + declineFactor).toFixed(4));

    return {
      ml_score: score,
      ml_model_version: 'advisory-iso-forest-v1.0-sim',
    };
  } catch {
    return null;
  }
}

export async function runRiskEvaluation({ merchantId, transactionId = null, paymentAttemptId = null, amountMinor }) {
  const { rows: statsRows } = await pool.query(
    `SELECT
       COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '15 minutes')::int AS recent_attempts,
       COUNT(*) FILTER (WHERE status = 'failed' AND created_at >= NOW() - INTERVAL '30 minutes')::int AS recent_declines
     FROM payment_attempts
     WHERE merchant_id = $1`,
    [merchantId]
  );

  const stats = statsRows[0] || { recent_attempts: 0, recent_declines: 0 };
  const triggered = evaluateDeterministicRiskRules({
    amountMinor,
    recentAttemptCount: stats.recent_attempts,
    recentDeclineCount: stats.recent_declines,
  });

  if (triggered.length === 0) return [];

  const mlResult = await evaluateAdvisoryMlScore({
    amountMinor,
    recentAttemptCount: stats.recent_attempts,
    recentDeclineCount: stats.recent_declines,
  });

  const created = [];
  for (const alert of triggered) {
    const { rows } = await pool.query(
      `INSERT INTO risk_alerts (
         merchant_id, transaction_id, payment_attempt_id, rule_id,
         ml_score, ml_model_version, severity, explanation, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'open')
       RETURNING *`,
      [
        merchantId,
        transactionId,
        paymentAttemptId,
        alert.rule_id,
        mlResult?.ml_score ?? null,
        mlResult?.ml_model_version ?? null,
        alert.severity,
        alert.explanation,
      ]
    );
    created.push(rows[0]);
  }
  return created;
}
