import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RouteError } from './route-error';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('RouteError', () => {
  it('показывает сообщение и кнопку перезагрузки при сбое загрузки маршрута', async () => {
    // Маршрутизатор создаёт Node Request, который не принимает AbortSignal из jsdom.
    const NativeRequest = Request;
    vi.stubGlobal(
      'Request',
      class extends NativeRequest {
        constructor(input: RequestInfo | URL, init?: RequestInit) {
          super(input, { ...init, signal: undefined });
        }
      }
    );

    const loadError = new Error('Сбой загрузки маршрута в тесте');
    const logError = console.error;
    const consoleError = vi.spyOn(console, 'error').mockImplementation((...args) => {
      if (!args.includes(loadError)) logError(...args);
    });
    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: <Outlet />,
          errorElement: <RouteError />,
          hydrateFallbackElement: <p>Загружаем страницу…</p>,
          children: [
            { path: 'broken', lazy: (): Promise<never> => Promise.reject(loadError) },
          ],
        },
      ],
      { initialEntries: ['/broken'] }
    );

    try {
      render(<RouterProvider router={router} />);

      expect(
        await screen.findByRole('heading', { name: 'Что-то пошло не так :(' })
      ).toBeVisible();
      expect(screen.getByRole('alert')).toHaveTextContent(
        'В приложении произошла ошибка. Пожалуйста, перезагрузите страницу.'
      );
      expect(
        screen.getByRole('button', { name: 'Перезагрузить страницу' })
      ).toBeEnabled();
    } finally {
      router.dispose();
      consoleError.mockRestore();
    }
  });
});
