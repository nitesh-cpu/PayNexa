import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './utils/logger.js';

const app = createApp();

app.listen(env.port, () => {
  logger.info('server', `PayNexa API listening on port ${env.port} (SIMULATED MODE)`, {
    port: env.port,
    node_env: env.nodeEnv,
  });
});
