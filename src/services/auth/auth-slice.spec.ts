// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  authSlice,
  checkingSession,
  logoutFinished,
  logoutStarted,
  profileSaveFinished,
  profileSaveStarted,
  sessionChecked,
  sessionEnded,
  sessionEstablished,
  sessionFailed,
  userUpdated,
} from './auth-slice';

type TAuthState = ReturnType<typeof authSlice.reducer>;

describe('auth reducer', () => {
  const user = { name: 'Тест', email: 'test@example.test' };
  const updatedUser = { name: 'Новое', email: 'new@example.test' };
  const initialState: TAuthState = {
    status: 'unknown',
    user: null,
    version: 0,
    message: '',
    isSavingProfile: false,
    isLoggingOut: false,
  };

  it('возвращает полное начальное состояние', () => {
    expect(authSlice.reducer(undefined, { type: 'test/unknown' })).toEqual(initialState);
  });

  it('сохраняет состояние и ссылку для неизвестного действия', () => {
    const state = authSlice.reducer(undefined, sessionEstablished(user));
    expect(authSlice.reducer(state, { type: 'test/unknown' })).toBe(state);
  });

  it('checkingSession очищает сообщение, сохраняя поколение и операции', () => {
    const state: TAuthState = {
      ...initialState,
      status: 'error',
      version: 4,
      message: 'Нет сети',
      isSavingProfile: true,
      isLoggingOut: true,
    };
    const before = structuredClone(state);
    expect(authSlice.reducer(state, checkingSession())).toEqual({
      ...before,
      status: 'checking',
      message: '',
    });
    expect(state).toEqual(before);
  });

  it('sessionChecked заменяет пользователя, сохраняя поколение и флаги', () => {
    const state: TAuthState = {
      ...initialState,
      status: 'error',
      version: 4,
      message: 'Нет сети',
      isSavingProfile: true,
      isLoggingOut: true,
    };
    const before = structuredClone(state);
    expect(authSlice.reducer(state, sessionChecked(updatedUser))).toEqual({
      ...before,
      status: 'authenticated',
      user: updatedUser,
      message: '',
    });
    expect(state).toEqual(before);
  });

  it.each([
    [sessionEstablished(updatedUser), 'authenticated', updatedUser],
    [sessionEnded(), 'anonymous', null],
  ] as const)(
    '%j очищает старое состояние и увеличивает поколение',
    (action, status, nextUser) => {
      const state: TAuthState = {
        ...initialState,
        status: 'error',
        version: 4,
        message: 'Нет сети',
        isSavingProfile: true,
        isLoggingOut: true,
      };
      const before = structuredClone(state);
      expect(authSlice.reducer(state, action)).toEqual({
        status,
        user: nextUser,
        version: 5,
        message: '',
        isSavingProfile: false,
        isLoggingOut: false,
      });
      expect(state).toEqual(before);
    }
  );

  it('userUpdated меняет только пользователя подтверждённой сессии', () => {
    const state: TAuthState = {
      ...initialState,
      status: 'authenticated',
      user,
      version: 4,
      isSavingProfile: true,
      isLoggingOut: true,
    };
    const before = structuredClone(state);
    expect(authSlice.reducer(state, userUpdated(updatedUser))).toEqual({
      ...before,
      user: updatedUser,
    });
    expect(state).toEqual(before);
  });

  it.each(['unknown', 'checking', 'anonymous', 'error'] as const)(
    'userUpdated игнорируется при статусе %s',
    (status) => {
      const state: TAuthState = { ...initialState, status, version: 4 };
      expect(authSlice.reducer(state, userUpdated(updatedUser))).toBe(state);
    }
  );

  it('sessionFailed очищает пользователя, сохраняя поколение и флаги', () => {
    const state: TAuthState = {
      ...initialState,
      status: 'authenticated',
      user,
      version: 4,
      isSavingProfile: true,
      isLoggingOut: true,
    };
    const before = structuredClone(state);
    expect(authSlice.reducer(state, sessionFailed('Нет сети'))).toEqual({
      ...before,
      status: 'error',
      user: null,
      message: 'Нет сети',
    });
    expect(state).toEqual(before);
  });

  it.each([
    [profileSaveStarted(), false, true, true, true],
    [profileSaveFinished(), true, true, false, true],
    [logoutStarted(), true, false, true, true],
    [logoutFinished(), true, true, true, false],
  ] as const)(
    '%j меняет только соответствующий флаг',
    (action, isSavingProfile, isLoggingOut, nextSaving, nextLogout) => {
      const state: TAuthState = {
        ...initialState,
        status: 'authenticated',
        user,
        version: 4,
        isSavingProfile,
        isLoggingOut,
      };
      const before = structuredClone(state);
      expect(authSlice.reducer(state, action)).toEqual({
        ...before,
        isSavingProfile: nextSaving,
        isLoggingOut: nextLogout,
      });
      expect(state).toEqual(before);
    }
  );

  it('обновляет профиль только при подтверждённой авторизации', () => {
    const user = { name: 'Тест', email: 'test@example.test' };
    const initial = authSlice.reducer(undefined, sessionEstablished(user));
    const updated = authSlice.reducer(initial, userUpdated({ ...user, name: 'Новое' }));
    expect(updated).toEqual({ ...initial, user: { ...user, name: 'Новое' } });
    const ended = authSlice.reducer(updated, sessionEnded());
    expect(authSlice.reducer(ended, userUpdated(user))).toBe(ended);
  });

  it('различает создание, подтверждение и завершение поколения сессии', () => {
    const user = { name: 'Тест', email: 'test@example.test' };
    let state = authSlice.reducer(undefined, checkingSession());
    const version = state.version;
    state = authSlice.reducer(state, sessionChecked(user));
    state = authSlice.reducer(state, userUpdated({ ...user, name: 'Новое' }));
    state = authSlice.reducer(state, sessionFailed('Нет сети'));
    state = authSlice.reducer(state, checkingSession());
    state = authSlice.reducer(state, sessionChecked(user));
    expect(state.version).toBe(version);
    state = authSlice.reducer(state, sessionEstablished(user));
    expect(state.version).toBe(version + 1);
    state = authSlice.reducer(state, sessionEnded());
    expect(state.version).toBe(version + 2);
    state = authSlice.reducer(state, sessionEstablished(user));
    expect(state.version).toBe(version + 3);
  });

  it('подтверждение пользователя сохраняет независимое ожидание операций', () => {
    const user = { name: 'Тест', email: 'test@example.test' };
    let state = authSlice.reducer(undefined, sessionEstablished(user));
    const version = state.version;
    state = authSlice.reducer(state, profileSaveStarted());
    state = authSlice.reducer(state, logoutStarted());
    state = authSlice.reducer(state, sessionChecked(user));
    expect(state).toMatchObject({ version, isSavingProfile: true, isLoggingOut: true });
    state = authSlice.reducer(state, profileSaveFinished());
    expect(state).toMatchObject({ version, isSavingProfile: false, isLoggingOut: true });
    state = authSlice.reducer(state, profileSaveStarted());
    state = authSlice.reducer(state, logoutFinished());
    expect(state).toMatchObject({ version, isSavingProfile: true, isLoggingOut: false });
  });

  it.each(['создание', 'завершение'])(
    '%s сессии сбрасывает ожидание прежних операций',
    (transition) => {
      const user = { name: 'Тест', email: 'test@example.test' };
      let state = authSlice.reducer(undefined, sessionEstablished(user));
      const version = state.version;
      state = authSlice.reducer(state, profileSaveStarted());
      state = authSlice.reducer(state, logoutStarted());
      state = authSlice.reducer(
        state,
        transition === 'создание' ? sessionEstablished(user) : sessionEnded()
      );
      expect(state).toMatchObject({
        version: version + 1,
        isSavingProfile: false,
        isLoggingOut: false,
      });
    }
  );

  it('различает ошибку проверки и гостя, повтор подтверждает пользователя', () => {
    const user = { name: 'Тест', email: 'test@example.test' };
    let state = authSlice.reducer(undefined, checkingSession());
    expect(state.status).toBe('checking');
    state = authSlice.reducer(state, sessionFailed('Нет сети'));
    expect(state).toMatchObject({
      version: 0,
      status: 'error',
      user: null,
      message: 'Нет сети',
    });
    state = authSlice.reducer(state, checkingSession());
    expect(state.message).toBe('');
    state = authSlice.reducer(state, sessionChecked(user));
    expect(state).toMatchObject({
      version: 0,
      status: 'authenticated',
      user,
      message: '',
    });
    state = authSlice.reducer(state, sessionEnded());
    expect(state).toMatchObject({
      version: 1,
      status: 'anonymous',
      user: null,
      message: '',
    });
  });
});
