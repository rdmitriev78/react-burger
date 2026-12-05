import { testIngredients } from '@/test/fixtures/ingredients/ingredients';
import { publicSnapshot } from '@/test/fixtures/orders/order-streams';
import { cleanup, render, screen, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useOrderStream } from '@hooks/use-order-stream';
import {
  createOrderCatalog,
  initialOrderStream,
  parseOrderSnapshot,
  prepareOrder,
} from '@services/orders/order-data';
import { createTestStore } from '@services/store-test-utils';

import { FeedPage } from './feed';

import type { TOrderStreamContext } from '@hooks/use-order-stream';

// vi.mock подменяет модуль до импортов: FeedPage получит этот vi.fn вместо хука.
vi.mock('@hooks/use-order-stream', () => ({ useOrderStream: vi.fn() }));

// vi.mocked только добавляет типы методов мока; саму подмену выполняет vi.mock выше.
const mockedUseOrderStream = vi.mocked(useOrderStream);

const createReadyContext = (): TOrderStreamContext => {
  const catalog = createOrderCatalog(testIngredients);
  const snapshot = parseOrderSnapshot(publicSnapshot)!;
  return {
    scope: { kind: 'feed' },
    stream: { snapshot, status: 'connected', message: '' },
    orders: snapshot.orders.map((order) => prepareOrder(order, catalog)!),
    catalog,
    catalogStatus: 'ready',
  };
};

const mount = (): void => {
  render(
    <Provider store={createTestStore()}>
      <MemoryRouter>
        <FeedPage />
      </MemoryRouter>
    </Provider>
  );
};

beforeEach(() => {
  mockedUseOrderStream.mockReset();
});
afterEach(cleanup);

describe('отображение FeedPage', () => {
  it('показывает загрузку без пустого списка и преждевременной статистики', () => {
    mockedUseOrderStream.mockReturnValue({
      scope: { kind: 'feed' },
      stream: initialOrderStream(),
      orders: [],
      catalog: {},
      catalogStatus: 'loading',
    });

    mount();

    expect(screen.getByRole('heading', { name: 'Лента заказов' })).toBeInTheDocument();
    expect(screen.getByText('Загружаем заказы…')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Заказы' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Статистика заказов' })
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Заказов пока нет')).not.toBeInTheDocument();
  });

  it('показывает пустую ленту и нулевые счётчики полученного снимка', () => {
    const context = createReadyContext();
    mockedUseOrderStream.mockReturnValue({
      ...context,
      stream: {
        ...context.stream,
        snapshot: { orders: [], invalidOrderIds: [], total: 0, totalToday: 0 },
      },
      orders: [],
    });

    mount();

    const list = screen.getByRole('list', { name: 'Заказы' });
    expect(within(list).getByText('Заказов пока нет')).toBeInTheDocument();
    expect(within(list).queryAllByRole('link')).toHaveLength(0);
    const stats = screen.getByRole('region', { name: 'Статистика заказов' });
    expect(within(stats).getAllByText('0')).toHaveLength(2);
    expect(screen.queryByText('Загружаем заказы…')).not.toBeInTheDocument();
  });

  it('показывает карточки в порядке контекста и серверные счётчики', () => {
    const context = createReadyContext();
    mockedUseOrderStream.mockReturnValue(context);

    mount();

    const list = screen.getByRole('list', { name: 'Заказы' });
    const cards = within(list).getAllByRole('link');
    expect(cards.map((card) => card.getAttribute('href'))).toEqual([
      '/feed/100000000000000000000001',
      '/feed/100000000000000000000002',
      '/feed/100000000000000000000003',
    ]);
    context.orders.forEach((order, index) => {
      expect(
        within(cards[index]).getByRole('heading', { name: order.name })
      ).toBeInTheDocument();
    });
    const stats = screen.getByRole('region', { name: 'Статистика заказов' });
    expect(within(stats).getByText('28 752')).toBeInTheDocument();
    expect(within(stats).getByText('138')).toBeInTheDocument();
    expect(screen.queryByText('Загружаем заказы…')).not.toBeInTheDocument();
    expect(screen.queryByText('Заказов пока нет')).not.toBeInTheDocument();
    expect(mockedUseOrderStream).toHaveBeenCalledWith({ kind: 'feed' });
  });
});
