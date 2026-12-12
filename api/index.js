import { readConfig } from '../server/config.js';
import { createApp } from '../server/index.js';

const config = readConfig({
  ...process.env,
  ACCOUNTS: process.env.ACCOUNTS ?? 'off',
  TRUST_PROXY: process.env.TRUST_PROXY ?? '1',
});

const app = createApp(config, { accounts: null });

export default app;
