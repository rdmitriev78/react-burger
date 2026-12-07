import type { Locator, Page } from '@playwright/test';

export class NotFoundPage {
  readonly root: Locator;
  readonly heading: Locator;
  readonly returnLink: Locator;

  constructor(page: Page) {
    this.root = page.getByRole('main');
    this.heading = this.root.getByRole('heading', {
      name: '404 — Страница не найдена',
      exact: true,
    });
    this.returnLink = this.root.getByRole('link', {
      name: 'Вернуться на главную',
      exact: true,
    });
  }
}
