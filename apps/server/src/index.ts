import { buildApp } from './app.js';
import { loadServerConfig } from './config.js';

async function main(): Promise<void> {
  const config = loadServerConfig();
  const { fastify } = buildApp(config);

  const shutdown = async () => {
    await fastify.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  try {
    await fastify.listen({
      port: config.port,
      host: config.host,
    });
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
}

void main();
