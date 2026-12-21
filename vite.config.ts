import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/[/\\]node_modules[/\\](react|react-dom|scheduler)[/\\]/.test(id)) {
            return 'vendor-react';
          }
          if (
            /[/\\]node_modules[/\\](recharts|d3-[^/\\]+|victory-vendor|lodash|internmap|decimal\.js-light)[/\\]/.test(
              id
            )
          ) {
            return 'vendor-charts';
          }
          if (/[/\\]node_modules[/\\]lucide-react[/\\]/.test(id)) {
            return 'vendor-icons';
          }
          return undefined;
        },
      },
    },
  },
});
