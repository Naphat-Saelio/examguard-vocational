import { bindings, defineConfig } from 'cf/config';
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' };

export default defineConfig({
  worker: {
    name: 'examguard-vocational',
    entrypoint,
    compatibilityDate: '2026-09-21',
    compatibilityFlags: ['nodejs_compat'],
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*'],
    },
    observability: {
      enabled: true,
      logs: { enabled: true },
      traces: { enabled: true, headSamplingRate: 0.05 },
      issues: { enabled: true },
    },
    env: {
      ASSETS: bindings.assets(),
      DB: bindings.d1({
        id: 'a0297315-7658-4614-9838-569a3132f48f',
        name: 'examguard-db',
      }),
    },
  },
});
