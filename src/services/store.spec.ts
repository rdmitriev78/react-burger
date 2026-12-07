// @vitest-environment node
import { testIngredients } from '@/test/fixtures/ingredients/ingredients';
import { describe, expect, it } from 'vitest';

import { burgerApi } from './api/burger-api';
import { sessionEstablished } from './auth/auth-slice';
import { addIngredient, setBun } from './constructor/constructor-slice';
import { orderSubmissionSucceeded } from './order/order-slice';
import { rootReducer } from './store';

describe('rootReducer', () => {
  it('инициализирует все прикладные слайсы и подключает API', () => {
    const state = rootReducer(undefined, { type: 'test/unknown' });
    expect(Object.keys(state).sort()).toEqual(
      [
        'auth',
        'burgerConstructor',
        'modal',
        'orderSubmission',
        burgerApi.reducerPath,
      ].sort()
    );
    const { [burgerApi.reducerPath]: apiState, ...application } = state;
    expect(apiState).toBeDefined();
    expect(application).toEqual({
      auth: {
        status: 'unknown',
        user: null,
        version: 0,
        message: '',
        isSavingProfile: false,
        isLoggingOut: false,
      },
      burgerConstructor: { bun: null, ingredients: [] },
      modal: { type: 'closed' },
      orderSubmission: { status: 'idle' },
    });
  });

  it('обрабатывает действие слайса, сохраняя остальные части хранилища', () => {
    const state = rootReducer(undefined, { type: 'test/unknown' });
    const before = structuredClone(state);
    const user = { name: 'Тест', email: 'test@example.test' };
    expect(rootReducer(state, sessionEstablished(user))).toEqual({
      ...before,
      auth: {
        status: 'authenticated',
        user,
        version: 1,
        message: '',
        isSavingProfile: false,
        isLoggingOut: false,
      },
    });
    expect(state).toEqual(before);
  });

  it('сохраняет заполненную композицию и ссылку для неизвестного действия', () => {
    const state = rootReducer(
      undefined,
      sessionEstablished({ name: 'Тест', email: 'test@example.test' })
    );
    expect(rootReducer(state, { type: 'test/unknown' })).toBe(state);
  });

  it('успех заказа сохраняет результат и очищает подключённый конструктор', () => {
    let state = rootReducer(undefined, setBun({ ...testIngredients[0], type: 'bun' }));
    state = rootReducer(state, addIngredient({ ...testIngredients[1], type: 'main' }));
    const before = structuredClone(state);
    const result = { orderNumber: 123, name: 'Бургер' };
    expect(rootReducer(state, orderSubmissionSucceeded(result))).toEqual({
      ...before,
      burgerConstructor: { bun: null, ingredients: [] },
      orderSubmission: { status: 'success', orderResult: result },
    });
    expect(state).toEqual(before);
  });
});
