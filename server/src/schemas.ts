import { z } from 'zod';
import { HTTP_METHODS, LATENCY_RANGES, type MonitorInput } from './types.js';

const httpUrl = z.url({ protocol: /^https?$/, error: 'Must be an http(s) URL' }).max(2048);

export const monitorInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(80),
    url: httpUrl,
    method: z.enum(HTTP_METHODS).default('GET'),
    intervalSeconds: z.number().int().min(30).max(3600).default(60),
    timeoutMs: z.number().int().min(1000).max(30_000).default(10_000),
    expectedStatus: z.number().int().min(100).max(599).default(200),
    keyword: z.string().trim().max(200).nullable().default(null).transform((k) => k || null),
    failureThreshold: z.number().int().min(1).max(10).default(2),
    webhookUrl: httpUrl.nullable().default(null),
  })
  .refine((m) => m.timeoutMs < m.intervalSeconds * 1000, {
    path: ['timeoutMs'],
    message: 'Timeout must be shorter than the check interval',
    // Only compare the two fields once each is valid on its own, to avoid a misleading second error.
    when: ({ issues }) => !issues.some((i) => i.path?.[0] === 'timeoutMs' || i.path?.[0] === 'intervalSeconds'),
  })
  .refine((m) => !(m.keyword && m.method === 'HEAD'), {
    path: ['keyword'],
    message: 'HEAD responses have no body; use GET or POST for keyword checks',
  }) satisfies z.ZodType<MonitorInput, unknown>;

export const idParamSchema = z.object({ id: z.coerce.number().int().positive() });

export const checksQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(500).default(50) });

export const latencyQuerySchema = z.object({ range: z.enum(LATENCY_RANGES).default('24h') });

export const incidentsQuerySchema = z.object({
  monitorId: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
