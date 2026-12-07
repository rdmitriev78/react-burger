import { OrderCard } from './order-card';
import { OrderList } from './order-list';

import type { Locator, Page } from '@playwright/test';

export class FeedPage {
  readonly heading: Locator;
  readonly orders: OrderList;
  readonly stats: Locator;
  private readonly backgroundStats: Locator;
  private readonly page: Page;

  constructor(page: Page) {
    this.page = page;
    const main = page.getByRole('main');
    this.heading = main.getByRole('heading', { name: 'Лента заказов', exact: true });
    this.orders = new OrderList(main, 'Заказы', 'Заказов пока нет');
    this.stats = page.getByRole('region', { name: 'Статистика заказов' });
    // Пока открыт диалог, область фона нельзя получить по доступной роли.
    this.backgroundStats = page.locator('main [aria-label="Статистика заказов"]');
  }

  card(order: { name: string }): OrderCard {
    return new OrderCard(
      this.orders.cards.filter({
        has: this.page.getByRole('heading', { name: order.name, exact: true }),
      })
    );
  }

  total(heading: string): Locator {
    return this.stats
      .getByRole('heading', { name: heading, exact: true })
      .locator('..')
      .locator('p');
  }

  orderNumbers(group: string): Locator {
    return this.stats
      .getByRole('region', { name: group, exact: true })
      .getByRole('listitem');
  }

  backgroundTotal(value: string): Locator {
    return this.backgroundStats.getByText(value, { exact: true });
  }
}
