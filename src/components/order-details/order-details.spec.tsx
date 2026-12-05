import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useOrderSubmission } from '@hooks/use-order-submission';

import { OrderDetails } from './order-details';

vi.mock('@hooks/use-order-submission', () => ({ useOrderSubmission: vi.fn() }));

const mockedUseOrderSubmission = vi.mocked(useOrderSubmission);
const stopWaiting = vi.fn();
const longWaitMessage = 'Оформление занимает больше времени, чем обычно';
const stopWaitingButton = { name: 'Прекратить ожидание' };

describe('таймер долгого ожидания OrderDetails', () => {
  beforeEach(() => {
    // Подменяем часы: тест сам управляет временем без реального ожидания.
    vi.useFakeTimers();
    stopWaiting.mockReset();
    mockedUseOrderSubmission.mockReset();
    mockedUseOrderSubmission.mockReturnValue({
      submitOrder: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
      stopWaiting,
    });
  });

  afterEach(() => {
    // Сначала размонтируем компонент с fake timers, затем вернём настоящие часы.
    cleanup();
    vi.useRealTimers();
  });

  it('показывает предупреждение и кнопку ровно через 10 секунд', () => {
    render(<OrderDetails order={{ status: 'submitting' }} />);

    expect(screen.getByText('Оформление заказа…')).toBeInTheDocument();
    expect(screen.queryByText(longWaitMessage)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', stopWaitingButton)).not.toBeInTheDocument();

    // Таймер обновляет state: act применяет обновление React до проверки DOM.
    act(() => {
      vi.advanceTimersByTime(9_999);
    });
    expect(screen.queryByText(longWaitMessage)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', stopWaitingButton)).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByText(longWaitMessage)).toBeInTheDocument();
    expect(screen.getByRole('button', stopWaitingButton)).toBeInTheDocument();
  });

  it('передаёт нажатие появившейся кнопки в stopWaiting', () => {
    render(<OrderDetails order={{ status: 'submitting' }} />);

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(stopWaiting).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', stopWaitingButton));

    expect(stopWaiting).toHaveBeenCalledTimes(1);
  });

  it('отменяет ожидающий таймер при размонтировании', () => {
    const { unmount } = render(<OrderDetails order={{ status: 'submitting' }} />);
    expect(vi.getTimerCount()).toBe(1);

    unmount();

    // Проверяем до ручной очистки: иначе тест скроет утечку таймера компонента.
    expect(vi.getTimerCount()).toBe(0);
  });

  it('отменяет таймер при успехе и не показывает позднее предупреждение', () => {
    const { rerender } = render(<OrderDetails order={{ status: 'submitting' }} />);
    expect(vi.getTimerCount()).toBe(1);

    rerender(
      <OrderDetails
        order={{
          status: 'success',
          orderResult: { orderNumber: 123, name: 'Тестовый бургер' },
        }}
      />
    );
    expect(vi.getTimerCount()).toBe(0);

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByText('123')).toBeInTheDocument();
    expect(screen.getByText('Тестовый бургер')).toBeInTheDocument();
    expect(screen.queryByText(longWaitMessage)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', stopWaitingButton)).not.toBeInTheDocument();
  });
});
