import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      coverage: {
        provider: 'v8',
        reporter: ['text', 'json-summary'],
        include: [
          'src/data/**',
          'src/utils/**',
          'api/**',
          'scripts/**/*.mjs',
        ],
        thresholds: {
          lines: 70,
          branches: 60,
          functions: 70,
          statements: 70,
          'src/data/**': {
            lines: 85,
            branches: 70,
          },
          'src/utils/**': {
            lines: 90,
            branches: 85,
          },
          'api/**': {
            lines: 85,
            branches: 75,
          },
          'scripts/validate_data.mjs': {
            lines: 80,
            branches: 75,
          },
        },
      },
    },
  })
);
