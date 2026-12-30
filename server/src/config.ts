import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');

function readPort(value: string | undefined): number {
  const port = Number(value || 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT is not a valid port: ${value}`);
  }
  return port;
}

export const config = {
  port: readPort(process.env.PORT),
  // Loopback by default, so a start outside Docker is never reachable from the network.
  host: process.env.HOST || '127.0.0.1',
  dataDir: path.resolve(process.env.DATA_DIR || path.join(root, 'data')),
  migrationsDir: path.join(root, 'server/migrations'),
  clientDir: path.join(root, 'client/dist'),
};
