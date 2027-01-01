import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      setupFiles: ['./tests/setup.ts'],
      coverage: {
        provider: 'v8',
        reporter: ['text', 'json-summary'],
        include: [
          'src/App.tsx',
          'src/components/**',
          'src/data/**',
          'src/utils/**',
          'shared/**/*.{ts,js,mjs}',
          'api/**',
          'scripts/**/*.mjs',
        ],
        exclude: ['**/*.d.ts'],
        thresholds: {
          lines: 70,
          branches: 60,
          functions: 70,
          statements: 70,
          'src/App.tsx': {
            lines: 50,
            branches: 40,
          },
          'src/components/**': {
            lines: 40,
            branches: 30,
          },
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
