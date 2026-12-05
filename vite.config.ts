import react from '@vitejs/plugin-react';
import { checker } from 'vite-plugin-checker';
import readableClassnames from 'vite-plugin-readable-classnames';
import sassDts from 'vite-plugin-sass-dts';
import tsconfigPaths from 'vite-tsconfig-paths';
import { coverageConfigDefaults, defineConfig } from 'vitest/config';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    checker({
      // Корневой tsconfig содержит references на проекты приложения и конфигурации.
      typescript: {
        tsconfigPath: 'tsconfig.json',
        buildMode: true,
      },
    }),
    react(),
    readableClassnames(),
    sassDts({
      enabledMode: ['development'],
      esmExport: true,
    }),
    tsconfigPaths(),
  ],
  // Относительный base ломает загрузку assets при прямом входе на /ingredients/:id.
  base: '/',
  test: {
    include: ['src/**/*.{test,spec}.?(c|m)[jt]s?(x)'],
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./vitest-setup.ts'],
    coverage: {
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        ...coverageConfigDefaults.exclude,
        'src/test/**',
        'src/**/*-test-utils.ts',
        'src/types/**',
        // Остальные *.types.ts содержат валидаторы ответов API.
        'src/services/modal/modal-slice.types.ts',
        'src/services/order/order-slice.types.ts',
      ],
    },
  },
  server: {
    open: !process.env.PLAYWRIGHT_TEST,
  },
});
