// @vitest-environment node
import { testIngredients } from '@/test/fixtures/ingredients/ingredients';
import { describe, expect, it } from 'vitest';

import {
  closeModal,
  closeRouteModal,
  modalSlice,
  openErrorModal,
  openIngredientModal,
  openOrderInfoModal,
  openOrderModal,
} from './modal-slice';

import type { TModalState, TOrderInfoView } from './modal-slice.types';
import type { TOrderScope } from '@app-types/order';

const ingredient = testIngredients[0];
const error = { title: 'Ошибка', message: 'Нет сети', buttonText: 'Закрыть' };
const views: TOrderInfoView[] = [
  { status: 'loading', message: 'Загрузка заказа' },
  {
    status: 'ready',
    order: {
      id: 'order-id',
      number: 123,
      name: 'Бургер',
      status: 'done',
      createdAt: '2026-11-24T12:00:00.000Z',
      ingredients: [ingredient._id, ingredient._id],
      summary: { items: [{ ingredient, quantity: 2 }], total: ingredient.price * 2 },
    },
  },
  { status: 'error', title: 'Ошибка', message: 'Нет сети', retry: 'order' },
];
const scopes: TOrderScope[] = [{ kind: 'feed' }, { kind: 'user', version: 3 }];
const routeStates: TModalState[] = [
  { type: 'ingredient', source: 'route', ingredient },
  { type: 'error', source: 'route', ...error },
  {
    type: 'order-info',
    source: 'route',
    scope: scopes[0],
    id: 'order-id',
    view: views[0],
  },
];
const applicationStates: TModalState[] = [
  { type: 'order', source: 'application' },
  { type: 'error', source: 'application', ...error },
];

describe('modal reducer', () => {
  it('изначально закрывает окно', () => {
    expect(modalSlice.reducer(undefined, { type: 'test/unknown' })).toEqual({
      type: 'closed',
    });
  });

  it('сохраняет открытое окно и ссылку для неизвестного действия', () => {
    const state = modalSlice.reducer(undefined, openIngredientModal(ingredient));
    expect(modalSlice.reducer(state, { type: 'test/unknown' })).toBe(state);
  });

  it('openIngredientModal заменяет прошлое окно маршрутным ингредиентом', () => {
    const state: TModalState = { type: 'error', source: 'application', ...error };
    const before = structuredClone(state);
    expect(modalSlice.reducer(state, openIngredientModal(ingredient))).toEqual({
      type: 'ingredient',
      source: 'route',
      ingredient,
    });
    expect(state).toEqual(before);
  });

  it('openOrderModal заменяет маршрутное окно окном оформления', () => {
    const state: TModalState = { type: 'ingredient', source: 'route', ingredient };
    const before = structuredClone(state);
    expect(modalSlice.reducer(state, openOrderModal())).toEqual({
      type: 'order',
      source: 'application',
    });
    expect(state).toEqual(before);
  });

  it.each(['route', 'application'] as const)(
    'openErrorModal передаёт все поля ошибки с источником %s',
    (source) => {
      const state: TModalState = { type: 'ingredient', source: 'route', ingredient };
      const before = structuredClone(state);
      expect(modalSlice.reducer(state, openErrorModal({ source, ...error }))).toEqual({
        type: 'error',
        source,
        ...error,
      });
      expect(state).toEqual(before);
    }
  );

  describe.each(scopes)('openOrderInfoModal для $kind', (scope) => {
    it.each(views)('сохраняет id, scope и представление $status', (view) => {
      const state: TModalState = { type: 'error', source: 'application', ...error };
      const before = structuredClone(state);
      expect(
        modalSlice.reducer(state, openOrderInfoModal({ scope, id: 'order-id', view }))
      ).toEqual({
        type: 'order-info',
        source: 'route',
        scope,
        id: 'order-id',
        view,
      });
      expect(state).toEqual(before);
    });
  });

  it.each(routeStates)('closeRouteModal закрывает маршрутное окно %j', (state) => {
    const before = structuredClone(state);
    expect(modalSlice.reducer(state, closeRouteModal())).toEqual({ type: 'closed' });
    expect(state).toEqual(before);
  });

  it.each(applicationStates)('closeRouteModal сохраняет окно приложения %j', (state) => {
    expect(modalSlice.reducer(state, closeRouteModal())).toBe(state);
  });

  it('closeRouteModal оставляет закрытое окно закрытым', () => {
    const state: TModalState = { type: 'closed' };
    expect(modalSlice.reducer(state, closeRouteModal())).toBe(state);
  });

  it.each([...routeStates, ...applicationStates])(
    'closeModal закрывает окно %j без остаточных данных',
    (state) => {
      const before = structuredClone(state);
      expect(modalSlice.reducer(state, closeModal())).toEqual({ type: 'closed' });
      expect(state).toEqual(before);
    }
  );

  it('closeModal допускает повторное закрытие', () => {
    expect(modalSlice.reducer({ type: 'closed' }, closeModal())).toEqual({
      type: 'closed',
    });
  });
});
