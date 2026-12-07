import type { Locator, Page } from '@playwright/test';

export class ProfileMenu {
  readonly historyLink: Locator;
  readonly historyDescription: Locator;
  readonly logout: Locator;
  readonly loggingOut: Locator;
  readonly alert: Locator;

  constructor(page: Page) {
    const navigation = page.getByRole('navigation', {
      name: 'Меню профиля',
      exact: true,
    });
    this.historyLink = navigation.getByRole('link', {
      name: 'История заказов',
      exact: true,
    });
    this.historyDescription = page.getByText(
      'В этом разделе вы можете просмотреть свою историю заказов',
      { exact: true }
    );
    this.logout = navigation.getByRole('button', { name: 'Выход', exact: true });
    this.loggingOut = navigation.getByRole('button', { name: 'Выходим…' });
    this.alert = page.getByRole('alert');
  }
}
