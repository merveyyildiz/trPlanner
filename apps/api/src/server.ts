import 'dotenv/config';

async function main(): Promise<void> {
  // Imported after dotenv so config validation sees values from .env.
  const { config } = await import('./config.js');
  const { buildApp } = await import('./app.js');
  const app = await buildApp();

  await app.listen({ port: config.port, host: config.host });
}

main().catch((err: unknown) => {
  process.stderr.write(`Failed to start server: ${String(err)}\n`);
  process.exit(1);
});
