import type { TIngredient } from '../../src/types/ingredient';
import type { Locator, Page } from '@playwright/test';

export class BurgerConstructor {
  readonly dropZone: Locator;
  readonly rows: Locator;
  readonly price: Locator;
  readonly orderButton: Locator;
  readonly position: Locator;
  private readonly page: Page;

  constructor(page: Page) {
    this.page = page;
    this.dropZone = page.getByTestId('constructor-drop-zone');
    this.rows = this.dropZone.locator('.constructor-element__text');
    this.price = page.getByTestId('constructor-price');
    this.orderButton = page.getByRole('button', { name: 'Оформить заказ', exact: true });
    this.position = page.getByRole('status');
  }

  handle(ingredient: TIngredient): Locator {
    return this.page.getByRole('button', {
      name: `Переместить ${ingredient.name}`,
      exact: true,
    });
  }

  row(handle: Locator): Locator {
    return handle.locator('..');
  }

  remove(handle: Locator): Promise<void> {
    return this.row(handle).locator('.constructor-element__action svg').click();
  }

  placeholder(text: string): Locator {
    return this.dropZone.getByText(text, { exact: true });
  }
}
