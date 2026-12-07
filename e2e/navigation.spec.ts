import { platform } from 'node:process';

import { expect } from '@playwright/test';

import { publicSnapshot } from '../src/test/fixtures/orders/order-streams';
import { baseURL } from './fixtures/api';
import { test as guestTest } from './fixtures/auth';
import { bun } from './fixtures/burger';
import { test as feedTest } from './fixtures/feed';
import { test as profileTest } from './fixtures/profile';
import { card } from './helpers/constructor';
import { ProfileForm } from './page-objects/profile-form';

import type { Locator, Page, Request, WebSocketRoute } from '@playwright/test';

const notFoundTest = guestTest.extend({
  recoveredImageUrl: `${baseURL}/src/assets/images/404.svg`,
});

const headerLinks = {
  constructor: 'Конструктор',
  feed: 'Лента заказов',
  profile: 'Личный кабинет',
} as const;
type TSection = keyof typeof headerLinks;

const navigation = (page: Page): Locator =>
  page.getByRole('banner').getByRole('navigation');
const headerLink = (page: Page, name: string): Locator =>
  navigation(page).getByRole('link', { name, exact: true });
const main = (page: Page): Locator => page.getByRole('main');

const expectLoadedImages = async (container: Locator): Promise<void> => {
  // Дожидаемся ресурсов перед уходом со страницы и снятием сетевых перехватов.
  await expect
    .poll(() =>
      container
        .locator('img')
        .evaluateAll((images: HTMLImageElement[]) =>
          images.every((image) => image.complete && image.naturalWidth > 0)
        )
    )
    .toBe(true);
};

const expectActiveSection = async (page: Page, active?: TSection): Promise<void> => {
  // Браузер приводит цвета темы к тому же формату, что и вычисленный цвет подписи.
  const colors = await navigation(page).evaluate((nav) => {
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

  for (const [section, name] of Object.entries(headerLinks)) {
    const link = headerLink(page, name);
    const label = link.getByText(name, { exact: true });
    if (section === active) await expect(link).toHaveAttribute('aria-current', 'page');
    else await expect(link).not.toHaveAttribute('aria-current');
    await expect(label).toBeVisible();
    await expect(label).toHaveCSS(
      'color',
      section === active ? colors.current : colors.inactive
    );
  }
};

const expectConstructor = async (page: Page): Promise<void> => {
  await expect(page).toHaveURL('/');
  await expect(
    page.getByRole('heading', { name: 'Соберите бургер', exact: true })
  ).toBeVisible();
  const content = main(page);
  await expect(card(page, bun).and(content.getByRole('button'))).toBeVisible();
  await expectLoadedImages(content);
  await expectActiveSection(page, 'constructor');
};

const openFeedFromConstructor = async (
  page: Page,
  connection: (index: number) => Promise<WebSocketRoute>
): Promise<void> => {
  // При первом рендере конструктора после прямого входа в ленту Firefox отменял дубли загрузок изображений.
  await page.goto('/');
  await expectConstructor(page);
  await headerLink(page, headerLinks.feed).click();
  const socket = await connection(0);
  socket.send(JSON.stringify({ ...publicSnapshot, orders: [] }));
  await expect(page).toHaveURL('/feed');
  await expect(
    main(page).getByRole('heading', { name: 'Лента заказов', exact: true })
  ).toBeVisible();
  await expect(main(page).getByText('Заказов пока нет', { exact: true })).toBeVisible();
};

/**
 * Проверяет возврат к конструктору в исходном документе.
 * @param page - Вкладка, в которой начнётся переход.
 * @param action - Клик по ссылке или клавишный запуск перехода.
 */
const expectHomeInSameDocument = async (
  page: Page,
  action: () => Promise<void>
): Promise<void> => {
  const originalDocument = await page.evaluateHandle(() => document);
  try {
    await action();
    await expectConstructor(page);
    expect(await page.evaluate((source) => document === source, originalDocument)).toBe(
      true
    );
  } finally {
    await originalDocument.dispose();
  }
};

const clickLogo = async (page: Page): Promise<void> => {
  const logo = headerLink(page, 'На главную');
  await expect(logo).toHaveAttribute('href', '/');
  await expectHomeInSameDocument(page, () => logo.click());
};

feedTest(
  'шапка переключает ленту заказов и конструктор вместе с активной ссылкой',
  async ({ feed, page }) => {
    await openFeedFromConstructor(page, feed.connection);
    await expectActiveSection(page, 'feed');
    await headerLink(page, headerLinks.constructor).click();
    await expectConstructor(page);
  }
);

profileTest(
  'шапка открывает личный кабинет, логотип возвращает к конструктору',
  async ({ page }) => {
    await page.goto('/');
    await expectConstructor(page);
    await headerLink(page, headerLinks.profile).click();
    await expect(page).toHaveURL('/profile');
    await expect(new ProfileForm(page).root).toBeVisible();
    await expectActiveSection(page, 'profile');
    await clickLogo(page);
  }
);

feedTest(
  'клик по логотипу в ленте открывает конструктор в том же документе',
  async ({ feed, page }) => {
    await openFeedFromConstructor(page, feed.connection);
    await clickLogo(page);
  }
);

feedTest(
  'логотип получает видимый фокус и открывает конструктор по Enter',
  async ({ browserName, feed, page }, testInfo) => {
    await openFeedFromConstructor(page, feed.connection);
    const logo = headerLink(page, 'На главную');
    await expect(logo).toBeVisible();
    await expect(logo).toHaveAttribute('href', '/');
    await expect(logo).not.toBeFocused();

    // Включаем область снаружи ссылки, где браузеры рисуют рамку фокуса.
    const bounds = await logo.boundingBox();
    if (!bounds) throw new Error('Не удалось определить область логотипа');
    const margin = 8;
    const clip = {
      x: bounds.x - margin,
      y: bounds.y - margin,
      width: bounds.width + 2 * margin,
      height: bounds.height + 2 * margin,
    };
    const unfocused = await page.screenshot({ clip, animations: 'disabled' });

    for (let step = 0; step < 6; step += 1) {
      await page.keyboard.press('Tab');
      if (await logo.evaluate((link) => link === document.activeElement)) break;
    }
    if (
      browserName === 'webkit' &&
      platform === 'win32' &&
      !(await logo.evaluate((link) => link === document.activeElement))
    ) {
      // Контрольная страница показала, что Windows WebKit пропускает обычные ссылки при Tab.
      expect(
        await logo.evaluate((link: HTMLElement) => link.tabIndex)
      ).toBeGreaterThanOrEqual(0);
      await logo.focus();
      testInfo.annotations.push({
        type: 'keyboard',
        description: 'Windows WebKit: фокус установлен программно после Tab',
      });
    }

    await expect(logo.and(page.locator(':focus-visible'))).toBeFocused();
    const focused = await page.screenshot({ clip, animations: 'disabled' });
    expect(
      focused.equals(unfocused),
      'Индикатор фокуса должен быть видим у логотипа'
    ).toBe(false);
    await expectHomeInSameDocument(page, () => page.keyboard.press('Enter'));
  }
);

guestTest(
  'личный кабинет ведёт гостя на вход, логотип возвращает на главную',
  async ({ page }) => {
    await page.goto('/');
    await expectConstructor(page);
    await headerLink(page, headerLinks.profile).click();
    await expect(page).toHaveURL('/login');
    await expect(page.getByRole('heading', { name: 'Вход', exact: true })).toBeVisible();
    await expectActiveSection(page);
    await clickLogo(page);
  }
);

guestTest(
  'клик по логотипу на главной не загружает новый документ',
  async ({ page }) => {
    await page.goto('/');
    await expectConstructor(page);
    const documentRequests: string[] = [];
    const observeNavigation = (request: Request): void => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame())
        documentRequests.push(request.url());
    };
    page.on('request', observeNavigation);
    try {
      await clickLogo(page);
      expect(documentRequests).toEqual([]);
    } finally {
      page.off('request', observeNavigation);
    }
  }
);

notFoundTest(
  'неизвестный адрес открывает 404 со ссылкой на конструктор',
  async ({ page }) => {
    const unknownAddress = '/unknown-navigation-route';
    await page.goto(unknownAddress);
    await expect(page).toHaveURL(unknownAddress);
    const notFound = main(page).getByRole('heading', {
      name: '404 — Страница не найдена',
      exact: true,
    });
    await expect(notFound).toBeVisible();
    await expectActiveSection(page);
    await expectLoadedImages(main(page));

    const returnLink = main(page).getByRole('link', {
      name: 'Вернуться на главную',
      exact: true,
    });
    await expect(returnLink).toHaveAttribute('href', '/');
    await expectHomeInSameDocument(page, () => returnLink.click());
    await expect(notFound).toHaveCount(0);
  }
);
