import type { Locator } from '@playwright/test';

export class OrderCard {
  readonly link: Locator;
  readonly images: Locator;
  readonly overflow: Locator;

  constructor(link: Locator) {
    this.link = link;
    this.images = link.locator('img');
    this.overflow = link.getByText(/^\+\d+$/);
  }

  text(value: string): Locator {
    return this.link.getByText(value, { exact: true });
  }

  priceIcon(price: string): Locator {
    return this.text(price).getByRole('img');
  }

  overflowOnLastImage(value: string): Locator {
    return this.images.last().locator('..').getByText(value, { exact: true });
  }
}
