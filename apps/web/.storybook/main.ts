import type { StorybookConfig } from '@storybook/nextjs-vite';
import { readFile } from 'node:fs/promises';

const reviewLogoFixturePath = '/api/invoices/00000000-0000-4000-8000-000000000002/review-logo';

const config: StorybookConfig = {
  stories: ['../src/**/*.stories.@(ts|tsx)', '../../../packages/ui/src/**/*.stories.@(ts|tsx)'],
  addons: ['@storybook/addon-docs', '@storybook/addon-a11y'],
  staticDirs: ['../public'],
  framework: '@storybook/nextjs-vite',
  core: { disableTelemetry: true },
  async viteFinal(config) {
    const reviewLogo = await readFile(new URL('../public/branding/salesmora-email-logo.png', import.meta.url));
    config.plugins = [...(config.plugins ?? []), {
      name: 'invoice-review-logo-fixture',
      configureServer(server) {
        // Native image requests bypass the stories' mocked fetch.
        server.middlewares.use((request, response, next) => {
          if (new URL(request.url ?? '/', 'http://storybook.local').pathname !== reviewLogoFixturePath) return next();
          response.setHeader('Content-Type', 'image/png');
          response.end(reviewLogo);
        });
      },
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: reviewLogoFixturePath.slice(1), source: reviewLogo });
      },
    }];
    config.server = { ...config.server, proxy: { ...config.server?.proxy,
      '/api/auth/get-session': { target: 'http://127.0.0.1:3000', changeOrigin: true },
    } };
    return config;
  },
};
export default config;
