import { OrderCard } from './order-card';
import { OrderList } from './order-list';

import type { Locator, Page } from '@playwright/test';

export class OrderHistoryPage {
  readonly root: Locator;
  readonly orders: OrderList;
  private readonly backgroundList: Locator;

  constructor(page: Page) {
    this.root = page.getByRole('region', { name: 'История заказов', exact: true });
    this.orders = new OrderList(page, 'Заказы пользователя', 'У вас пока нет заказов');
    // Пока диалог открыт, inert исключает фоновый список из дерева доступности.
    this.backgroundList = page.locator('[aria-label="Заказы пользователя"]');
  }

  card(href: string): OrderCard {
    return new OrderCard(this.orders.root.locator(`a[href="${href}"]`));
  }

  backgroundCard(href: string): OrderCard {
    return new OrderCard(this.backgroundList.locator(`a[href="${href}"]`));
  }
}
