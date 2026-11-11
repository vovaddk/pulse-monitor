import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// Resolve from the package root so `src/` (dev) and `dist/` (prod) behave the same.
const fromPackageRoot = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  // Loopback by default: there is no auth, so exposing the API is an explicit choice (Docker sets 0.0.0.0).
  HOST: z.string().default('127.0.0.1'),
  DB_PATH: z.string().default(fromPackageRoot('data/pulse.db')),
  WEB_DIST: z.string().default(fromPackageRoot('../web/dist')),
  // 7- and 30-day uptime and the 30-day latency chart read raw checks, so keep at least 30 days.
  RETENTION_DAYS: z.coerce.number().int().min(30).max(365).default(30),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return envSchema.parse(env);
}
