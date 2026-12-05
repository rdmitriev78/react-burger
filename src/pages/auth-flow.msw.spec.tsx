// @vitest-environment jsdom
// Часть сценариев дублирует auth-flow.spec.tsx исключительно
// в образовательных целях: для сравнения MSW с ручной подменой fetch.
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { StrictMode } from 'react';
import { Provider } from 'react-redux';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { App } from '@components/app/app';
import { ProfileLayout } from '@components/profile-layout/profile-layout';
import { ProtectedRoute } from '@components/protected-route/protected-route';
import { LoginPage } from '@pages/login/login';
import { ProfilePage } from '@pages/profile/profile';
import { burgerApi } from '@services/api/burger-api';
import { createTestStorage } from '@services/auth/auth-test-utils';
import { readTokens, saveTokens } from '@services/auth/token-storage';
import { createTestStore } from '@services/store-test-utils';

const apiUrl = 'https://new-stellarburgers.education-services.ru/api';
const user = { name: 'Тест', email: 'test@example.test' };
const credentials = { email: user.email, password: 'test-password' };
const tokens = { accessToken: 'Bearer test', refreshToken: 'refresh' };
const authResponse = { success: true, user, ...tokens };
const loginReceived = vi.fn();
const userReceived = vi.fn();

const loginHandler = http.post(`${apiUrl}/auth/login`, async ({ request }) => {
  loginReceived();
  expect(request.headers.get('authorization')).toBeNull();
  expect(await request.json()).toEqual(credentials);
  return HttpResponse.json(authResponse);
});

// Ответы задаёт MSW, а компоненты, store, thunks и RTK Query остаются настоящими.
const server = setupServer(loginHandler);

describe('формы и защищённые маршруты через MSW', () => {
  let app: ReturnType<typeof createTestStore>;
  let router: ReturnType<typeof createMemoryRouter>;

  const mount = (path: string): void => {
    router = createMemoryRouter(
      [
        {
          element: <App />,
          children: [
            { path: '/', element: <h1>Главная</h1> },
            {
              element: <ProtectedRoute />,
              children: [
                {
                  path: '/profile',
                  element: <ProfileLayout />,
                  children: [{ index: true, element: <ProfilePage /> }],
                },
              ],
            },
            {
              element: <ProtectedRoute onlyGuest />,
              children: [{ path: '/login', element: <LoginPage /> }],
            },
          ],
        },
      ],
      { initialEntries: [path] }
    );
    // StrictMode нужен сценарию восстановления сессии: повторный запуск эффекта App
    // не должен создавать второй GET auth/user. Для самого MSW он не требуется.
    render(
      <StrictMode>
        <Provider store={app}>
          <RouterProvider router={router} />
        </Provider>
      </StrictMode>
    );
  };

  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
  });
  beforeEach(() => {
    vi.stubGlobal('localStorage', createTestStorage());
    // Как в исходном auth-flow: Node Request не принимает jsdom AbortSignal.
    // Адаптер локален этому набору; отмена HTTP этими сценариями не проверяется.
    const NativeRequest = Request;
    vi.stubGlobal(
      'Request',
      class extends NativeRequest {
        constructor(input: RequestInfo | URL, init?: RequestInit) {
          super(input, { ...init, signal: undefined });
        }
      }
    );
    app = createTestStore();
    loginReceived.mockClear();
    userReceived.mockClear();
  });
  afterEach(() => {
    cleanup();
    router.dispose();
    app.dispatch(burgerApi.util.resetApiState());
    server.resetHandlers();
    vi.unstubAllGlobals();
  });
  afterAll(() => {
    server.close();
  });

  const fill = async (password = credentials.password): Promise<void> => {
    await screen.findByRole('form', { name: 'Вход' });
    await userEvent.type(screen.getByLabelText('E-mail'), credentials.email);
    await userEvent.type(screen.getByLabelText('Пароль'), password);
  };

  it('возвращает с входа на вложенный профиль с query/hash и показывает пользователя', async () => {
    mount('/profile?view=recent#fields');
    await fill();
    expect(router.state.location.pathname).toBe('/login');
    expect(screen.queryByLabelText('Имя')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Войти' }));

    expect(await screen.findByLabelText('Имя')).toHaveValue(user.name);
    expect(screen.getByLabelText('Логин')).toHaveValue(user.email);
    expect(screen.getByLabelText('Пароль')).toHaveValue('');
    expect(
      router.state.location.pathname +
        router.state.location.search +
        router.state.location.hash
    ).toBe('/profile?view=recent#fields');
    expect(readTokens()).toEqual(tokens);
    expect(app.getState().auth).toMatchObject({ status: 'authenticated', user });
    expect(loginReceived).toHaveBeenCalledOnce();
    expect(userReceived).not.toHaveBeenCalled();
  });

  it('показывает ошибку входа и позволяет повторить (401)', async () => {
    const wrongPassword = 'wrong-password';
    server.use(
      http.post(`${apiUrl}/auth/login`, async ({ request }) => {
        loginReceived();
        expect(request.headers.get('authorization')).toBeNull();
        expect(await request.json()).toEqual({
          ...credentials,
          password: wrongPassword,
        });
        return HttpResponse.json({ success: false }, { status: 401 });
      })
    );
    mount('/login');
    await fill(wrongPassword);
    await userEvent.click(screen.getByRole('button', { name: 'Войти' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Не удалось войти');
    expect(alert).not.toHaveFocus();
    expect(alert).not.toHaveAttribute('tabindex');
    expect(router.state.location.pathname).toBe('/login');
    expect(app.getState().auth.status).toBe('anonymous');
    expect(readTokens()).toBeNull();
    expect(loginReceived).toHaveBeenCalledOnce();

    // Успешный handler получает приоритет над ответом с ошибкой.
    server.use(loginHandler);
    await userEvent.clear(screen.getByLabelText('Пароль'));
    await userEvent.type(screen.getByLabelText('Пароль'), credentials.password);
    await userEvent.click(screen.getByRole('button', { name: 'Войти' }));

    await screen.findByRole('heading', { name: 'Главная' });
    expect(router.state.location.pathname).toBe('/');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(readTokens()).toEqual(tokens);
    expect(app.getState().auth).toMatchObject({ status: 'authenticated', user });
    expect(loginReceived).toHaveBeenCalledTimes(2);
    expect(userReceived).not.toHaveBeenCalled();
  });

  it('проверяет сессию из App в StrictMode без показа формы и дублирующего запроса', async () => {
    saveTokens(tokens);
    let releaseResponse!: () => void;
    const waiting = new Promise<void>((resolve) => {
      releaseResponse = resolve;
    });
    server.use(
      http.get(`${apiUrl}/auth/user`, async ({ request }) => {
        userReceived();
        expect(request.headers.get('authorization')).toBe(tokens.accessToken);
        // Удерживаем ответ, чтобы проверить UI до подтверждения сессии.
        await waiting;
        return HttpResponse.json({ success: true, user });
      })
    );
    mount('/profile');
    try {
      expect(screen.getByText('Проверяем сессию…')).toBeVisible();
      expect(screen.queryByRole('form', { name: 'Вход' })).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Имя')).not.toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/profile');
      expect(app.getState().auth.status).toBe('checking');
      await waitFor(() => expect(userReceived).toHaveBeenCalledOnce());

      releaseResponse();
      expect(await screen.findByLabelText('Имя')).toHaveValue(user.name);
      expect(screen.getByLabelText('Логин')).toHaveValue(user.email);
      expect(screen.getByLabelText('Пароль')).toHaveValue('');
      expect(screen.queryByText('Проверяем сессию…')).not.toBeInTheDocument();
      expect(screen.queryByRole('form', { name: 'Вход' })).not.toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/profile');
      expect(app.getState().auth).toMatchObject({ status: 'authenticated', user });
      expect(readTokens()).toEqual(tokens);
      expect(userReceived).toHaveBeenCalledOnce();
      expect(loginReceived).not.toHaveBeenCalled();
    } finally {
      releaseResponse();
      await Promise.all(app.dispatch(burgerApi.util.getRunningQueriesThunk()));
    }
  });
});
