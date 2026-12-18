import bcrypt from 'bcryptjs';
import { pool, withTransaction } from './pool.js';
import { generateApiKeyPair } from '../utils/crypto.js';

async function seed() {
  await withTransaction(async (client) => {
    const adminPass = await bcrypt.hash('AdminPass123!', 10);
    const ownerPass = await bcrypt.hash('MerchantPass123!', 10);

    const { rows: adminRows } = await client.query(
      `INSERT INTO users (email, name, password_hash, platform_role)
       VALUES ('admin@paynexa.test', 'PayNexa Platform Admin', $1, 'admin')
       ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [adminPass]
    );

    const { rows: ownerRows } = await client.query(
      `INSERT INTO users (email, name, password_hash, platform_role)
       VALUES ('owner@acme.test', 'Acme Merchant Owner', $1, 'user')
       ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [ownerPass]
    );

    const ownerId = ownerRows[0].id;
    const { rows: existingMerchants } = await client.query(
      'SELECT id FROM merchants WHERE owner_user_id = $1 LIMIT 1',
      [ownerId]
    );

    let merchantId = existingMerchants[0]?.id;
    if (!merchantId) {
      const { rows: mRows } = await client.query(
        `INSERT INTO merchants (owner_user_id, business_name, contact_email, default_currency, settlement_cycle, fee_bps)
         VALUES ($1, 'Acme Digital Pvt Ltd', 'owner@acme.test', 'INR', 'T+1', 0)
         RETURNING id`,
        [ownerId]
      );
      merchantId = mRows[0].id;

      await client.query(
        `INSERT INTO merchant_members (merchant_id, user_id, role, status)
         VALUES ($1, $2, 'owner', 'active')
         ON CONFLICT (merchant_id, user_id) DO NOTHING`,
        [merchantId, ownerId]
      );

      const { prefix, fullKey, secretHash } = generateApiKeyPair();
      await client.query(
        `INSERT INTO api_keys (merchant_id, name, key_prefix, secret_hash, mode, created_by)
         VALUES ($1, 'Seeded Demo Test Key', $2, $3, 'test', $4)`,
        [merchantId, prefix, secretHash, ownerId]
      );

      console.log(`Seeded Merchant API Key (save for API testing): ${fullKey}`);
    }

    await client.query(
      `INSERT INTO simulator_configs (merchant_id, default_scenario, latency_ms, updated_by)
       VALUES (NULL, 'auto', 80, $1)
       ON CONFLICT (merchant_id) DO NOTHING`,
      [adminRows[0].id]
    );

    console.log('Seed complete:');
    console.log('  Admin Login   : admin@paynexa.test / AdminPass123!');
    console.log('  Merchant Login: owner@acme.test / MerchantPass123!');
  });
}

seed()
  .then(async () => {
    await pool.end();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('Seed failed:', err);
    await pool.end();
    process.exit(1);
  });
