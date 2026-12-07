import { expect } from '@playwright/test';

import type { Locator, Page } from '@playwright/test';

const sectionLabels = {
  constructor: 'Конструктор',
  feed: 'Лента заказов',
  profile: 'Личный кабинет',
} as const;

export class AppHeader {
  readonly logo: Locator;
  readonly constructorLink: Locator;
  readonly feedLink: Locator;
  readonly profileLink: Locator;
  private readonly navigation: Locator;

  constructor(page: Page) {
    this.navigation = page.getByRole('banner').getByRole('navigation');
    this.logo = this.link('На главную');
    this.constructorLink = this.link(sectionLabels.constructor);
    this.feedLink = this.link(sectionLabels.feed);
    this.profileLink = this.link(sectionLabels.profile);
  }

  private link(name: string): Locator {
    return this.navigation.getByRole('link', { name, exact: true });
  }

  async expectActiveSection(active?: keyof typeof sectionLabels): Promise<void> {
    // Браузер приводит цвета темы к формату вычисленного цвета подписи.
    const colors = await this.navigation.evaluate((nav) => {
      const sample = nav.appendChild(document.createElement('span'));
      try {
        sample.style.color = 'var(--text-primary-color)';
        const current = getComputedStyle(sample).color;
        sample.style.color = 'var(--text-inactive-color)';
        return { current, inactive: getComputedStyle(sample).color };
      } finally {
        sample.remove();
      }
    });
    expect(colors.current).not.toBe(colors.inactive);

    for (const [section, name] of Object.entries(sectionLabels)) {
      const link = this.link(name);
      const label = link.getByText(name, { exact: true });
      if (section === active) await expect(link).toHaveAttribute('aria-current', 'page');
      else await expect(link).not.toHaveAttribute('aria-current');
      await expect(label).toBeVisible();
      await expect(label).toHaveCSS(
        'color',
        section === active ? colors.current : colors.inactive
      );
    }
  }
}
