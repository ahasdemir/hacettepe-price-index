import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const PRECOMPUTED_REPORT_FILES = [
  'public/data/report-student_budget.json',
  'public/data/report-tuik_2026.json',
  'public/data/report-meta.json',
];

const SOURCE_DATA_FILES = [
  'data/prices.json',
  'data/webtufe_and_weights.json',
  'data/survey/weights.json',
  'data/editorial_commentary.json',
];

function devPrecomputeReportsPlugin(): Plugin {
  return {
    name: 'hutufe-dev-precompute-reports',
    apply: 'serve',
    configureServer(server) {
      if (process.env.VITEST) return;
      const root = server.config.root;
      const scriptPath = path.join(root, 'scripts', 'precompute_reports.mjs');
      const runPrecompute = () => {
        execFileSync(process.execPath, [scriptPath], { cwd: root, stdio: 'inherit' });
      };

      const missingOrStale = (() => {
        const outMtimes = PRECOMPUTED_REPORT_FILES.map((rel) => {
          const p = path.join(root, rel);
          return fs.existsSync(p) ? fs.statSync(p).mtimeMs : 0;
        });
        const oldestOut = Math.min(...outMtimes);
        if (oldestOut === 0) return true;
        return SOURCE_DATA_FILES.some((rel) => {
          const p = path.join(root, rel);
          return fs.existsSync(p) && fs.statSync(p).mtimeMs > oldestOut;
        });
      })();

      if (missingOrStale) {
        runPrecompute();
      }

      const watched = new Set(SOURCE_DATA_FILES.map((rel) => path.resolve(root, rel)));
      server.watcher.on('change', (changedPath) => {
        if (watched.has(path.resolve(changedPath))) {
          runPrecompute();
          server.ws.send({ type: 'full-reload' });
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), devPrecomputeReportsPlugin()],
  json: {
    namedExports: true,
    stringify: false,
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /[/\\]node_modules[/\\](react|react-dom|scheduler)[/\\]/,
              priority: 30,
              includeDependenciesRecursively: false,
            },
            {
              name: 'vendor-charts',
              test: /[/\\]node_modules[/\\](recharts|d3-[^/\\]+|victory-vendor|lodash|internmap|decimal\.js-light)[/\\]/,
              priority: 20,
              includeDependenciesRecursively: false,
            },
            {
              name: 'vendor-icons',
              test: /[/\\]node_modules[/\\]lucide-react[/\\]/,
              priority: 10,
              includeDependenciesRecursively: false,
            },
          ],
        },
      },
    },
  },
});
