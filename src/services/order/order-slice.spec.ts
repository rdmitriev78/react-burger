// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  orderSlice,
  orderSubmissionFailed,
  orderSubmissionStopped,
  orderSubmissionSucceeded,
  startOrderSubmission,
} from './order-slice';

import type { TOrderState } from './order-slice.types';

const result = { orderNumber: 123, name: 'Бургер' };

describe('order reducer', () => {
  it('изначально не отправляет заказ и не хранит результат', () => {
    expect(orderSlice.reducer(undefined, { type: 'test/unknown' })).toEqual({
      status: 'idle',
    });
  });

  it('сохраняет результат и ссылку для неизвестного действия', () => {
    const state: TOrderState = { status: 'success', orderResult: result };
    expect(orderSlice.reducer(state, { type: 'test/unknown' })).toBe(state);
  });

  it.each([
    {
      action: startOrderSubmission(),
      previous: { status: 'error', message: 'Старая ошибка' },
      expected: { status: 'submitting' },
    },
    {
      action: orderSubmissionSucceeded(result),
      previous: { status: 'error', message: 'Старая ошибка' },
      expected: { status: 'success', orderResult: result },
    },
    {
      action: orderSubmissionFailed('Нет сети'),
      previous: { status: 'success', orderResult: result },
      expected: { status: 'error', message: 'Нет сети' },
    },
    {
      action: orderSubmissionStopped(),
      previous: { status: 'submitting' },
      expected: { status: 'stopped' },
    },
  ] satisfies {
    action: { type: string };
    previous: TOrderState;
    expected: TOrderState;
  }[])(
    '$action.type устанавливает полное новое состояние без мутации',
    ({ action, previous, expected }) => {
      const before = structuredClone(previous);
      expect(orderSlice.reducer(previous, action)).toEqual(expected);
      expect(previous).toEqual(before);
    }
  );

  it('после успеха новая отправка удаляет предыдущий результат', () => {
    const succeeded = orderSlice.reducer(undefined, orderSubmissionSucceeded(result));
    const before = structuredClone(succeeded);
    expect(orderSlice.reducer(succeeded, startOrderSubmission())).toEqual({
      status: 'submitting',
    });
    expect(succeeded).toEqual(before);
  });

  it('после ошибки допускает повторную отправку и сохраняет новый результат', () => {
    let state = orderSlice.reducer(undefined, startOrderSubmission());
    state = orderSlice.reducer(state, orderSubmissionFailed('Нет сети'));
    expect(state).toEqual({ status: 'error', message: 'Нет сети' });
    state = orderSlice.reducer(state, startOrderSubmission());
    expect(state).toEqual({ status: 'submitting' });
    state = orderSlice.reducer(state, orderSubmissionSucceeded(result));
    expect(state).toEqual({ status: 'success', orderResult: result });
  });

  it('останавливает ожидание отправленного заказа без результата', () => {
    const submitting = orderSlice.reducer(undefined, startOrderSubmission());
    expect(orderSlice.reducer(submitting, orderSubmissionStopped())).toEqual({
      status: 'stopped',
    });
    expect(submitting).toEqual({ status: 'submitting' });
  });
});
