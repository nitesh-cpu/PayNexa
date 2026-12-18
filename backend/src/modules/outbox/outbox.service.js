export async function insertOutboxEvent(client, {
  merchantId,
  aggregateType,
  aggregateId,
  eventType,
  eventVersion = 1,
  payload,
}) {
  const { rows } = await client.query(
    `INSERT INTO outbox_events (merchant_id, aggregate_type, aggregate_id, event_type, event_version, payload)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [
      merchantId,
      aggregateType,
      aggregateId,
      eventType,
      eventVersion,
      JSON.stringify(payload),
    ]
  );
  return rows[0];
}
