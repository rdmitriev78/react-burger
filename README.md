# Стартер на TypeScript для проекта Stellar Burger

## Сайт приложения
https://153.51.166.109/

## Размещение приложения с маршрутизацией

`base: '/'` в Vite рассчитан на размещение в корне сайта. Относительный базовый путь приводит к неверным адресам ресурсов при прямом входе на `/ingredients/:id`. Сервер размещения должен возвращать `index.html` для маршрутов приложения.

При публикации в подпапке необходимо согласовать `base` в Vite, `basename` роутера и обработку маршрутов сервером. Команда `deploy` публикует `dist` через `gh-pages`, но сама не настраивает возврат `index.html` для маршрутов приложения. 
Production preview проверяет локальную сборку; конфигурацию фактического хостинга нужно проверять отдельно.

## Процедура создания коммита с проверками

При создании коммита автоматически запускаются проверка линтерами `stylelint`, `eslint` и форматирование `prettier`.

Если линтер обнаружит ошибки:

- Коммит создан не будет
- Необходимо исправить все выявленные проблемы
- Добавить исправленные файлы в индекс: `git add .`
- Повторить коммит

**Рекомендация:**  
Для предотвращения ошибок на этапе коммита предварительно выполните:  
`npm run lint`. Это позволит выявить и исправить проблемы до создания коммита.

Есть также команды для запуска проверок по отдельности:

- `npm run eslint` - запускает проверку линтера и исправляет проблемы, которые можно исправить автоматически,
- `npm run stylelint` - запускает проверку литера для файлов стилей и исправляет проблемы, которые можно исправить автоматически,
- `npm run prettier` - исправляет ошибки форматирования кода.

Можно добавить автозапуск этих команд при сохранении файла в вашей IDE.

Для создания коммита рекомендуется запускать команду `npm run commit`. Она позволяет обеспечить соответствие описаний коммитов [общепринятым соглашениям](https://www.conventionalcommits.org/en/v1.0.0/).

В проекте настроены алиасы, которые можно использовать при импорте модулей:

```
	alias: {
		'@': path.resolve(__dirname, './src'),
		'@components': path.resolve(__dirname, './src/components'),
		'@services': path.resolve(__dirname, './src/utils'),
		'@pages': path.resolve(__dirname, './src/pages'),
		'@utils': path.resolve(__dirname, './src/utils'),
	},
```

## Примеры тестирования

Примеры применения инструментов в тестах проекта.
В таблице указаны файлы, с которых удобно начать знакомство.

| Инструмент | Что показывает пример | Файл |
| --- | --- | --- |
| `vi.fn()` | Подмена callback обработчика, переданного компоненту | [modal.spec.tsx](src/components/modal/modal.spec.tsx) |
| Testing Library и Vitest: `render()`, `asFragment()` и `toMatchSnapshot()` | Снимки DOM: изображение и пищевая ценность ингредиента, сообщение ошибки и кнопка | [ingredient-details.spec.tsx](src/components/ingredient-details/ingredient-details.spec.tsx), [error-view.spec.tsx](src/components/error-view/error-view.spec.tsx) |
| `userEvent.setup()` и `user.click()` | Пользовательский клик вызывает обработчик кнопки ошибки один раз | [error-view.spec.tsx](src/components/error-view/error-view.spec.tsx) |
| `vi.spyOn()` | Имитация ошибки метода localStorage | [password-recovery-storage.spec.ts](src/services/password-recovery/password-recovery-storage.spec.ts) |
| `vi.stubGlobal()` | Подмена WebSocket тестовой реализацией | [order-stream.spec.ts](src/services/orders/order-stream.spec.ts) |
| `vi.stubGlobal()` | Подмена localStorage отдельным хранилищем для каждого теста | [password-recovery-storage.spec.ts](src/services/password-recovery/password-recovery-storage.spec.ts) |
| `vi.mock()` и `vi.mocked()` | Подмена модуля useOrderStream и типизированная настройка результата для проверки состояний FeedPage | [feed.spec.tsx](src/pages/feed/feed.spec.tsx) |
| `vi.useFakeTimers()`, `vi.advanceTimersByTime()` и `act` | Появление элементов OrderDetails через 10 секунд и очистка таймера | [order-details.spec.tsx](src/components/order-details/order-details.spec.tsx) |
| `vi.useFakeTimers()` и `vi.advanceTimersByTimeAsync()` | Задержки переподключения потока заказов и отмена ожидающего повтора | [order-stream.spec.ts](src/services/orders/order-stream.spec.ts) |
| `vi.stubGlobal()` и `vi.fn()` | Ручная подмена fetch для проверки HTTP-контрактов API | [burger-api.spec.ts](src/services/api/burger-api.spec.ts) |
| MSW: `setupServer()`, `http` и `server.use()` | Перехват HTTP-запросов каталога, профиля и выхода с настоящими store и RTK Query | [burger-api.msw.spec.ts](src/services/api/burger-api.msw.spec.ts) |
| MSW и управляемый Promise | Два параллельных запроса получают 401, используют один общий refresh и повторяются с новым токеном | [base-query-with-reauth.msw.spec.ts](src/services/api/base-query-with-reauth.msw.spec.ts) |
| MSW, Testing Library и MemoryRouter | Пользователь входит и возвращается в профиль, исправляет ошибочный пароль и восстанавливает сохранённую сессию | [auth-flow.msw.spec.tsx](src/pages/auth-flow.msw.spec.tsx) |
| `rootReducer` и `it.each()` | Цена и количества ингредиентов, сохранение ссылки Map при перестановке, готовность состава к оформлению | [constructor-slice.spec.ts](src/services/constructor/constructor-slice.spec.ts) |
| `burgerApi.util.upsertQueryData()` | Наполнение настоящего кеша без HTTP для проверки поиска, группировки и обновления каталога | [ingredients-selectors.spec.ts](src/services/ingredients/ingredients-selectors.spec.ts) |
| MSW, управляемый Promise, `vi.useFakeTimers()` и `vi.spyOn()` | Отправка заказа через настоящий store: блокировка дублей, ошибки, повтор, отмена HTTP и очистка таймера | [order-thunks.spec.ts](src/services/order/order-thunks.spec.ts) |

### Снимки DOM и пользовательские взаимодействия

В `ingredient-details.spec.tsx` и `error-view.spec.tsx` функция `render()` из `@testing-library/react` выводит компонент в jsdom, а `asFragment()` возвращает снимок его DOM. Проверка `expect(asFragment()).toMatchSnapshot()` из Vitest сравнивает разметку с эталоном в соседней папке `__snapshots__/`. Фиксированные props делают результат воспроизводимым; разные значения пищевых показателей помогают заметить их перестановку.

В отдельном тесте `ErrorView` библиотека `@testing-library/user-event` проверяет взаимодействие: `userEvent.setup()` создаёт пользователя, а `await user.click(...)` выполняет клик по кнопке, найденной по роли и доступному имени. Тест подтверждает, что callback не вызван до клика и вызван один раз после него. Сам snapshot работу обработчика не проверяет.

Это снимки структуры DOM, текстов и атрибутов, а не скриншоты: они не проверяют оформление через CSS и расположение элементов на экране.

Запуск двух файлов из корня приложения в PowerShell:

```powershell
npm.cmd test -- --run src/components/ingredient-details/ingredient-details.spec.tsx src/components/error-view/error-view.spec.tsx
```

При первом запуске Vitest создаёт отсутствующие эталоны. Прочитайте их и проверьте соответствие ожидаемой разметке; сохраняйте `.snap` в репозитории вместе с тестами. Для намеренного изменения разметки обновите только эти эталоны:

```powershell
npm.cmd test -- --run src/components/ingredient-details/ingredient-details.spec.tsx src/components/error-view/error-view.spec.tsx --update
```

Перед обновлением убедитесь, что изменение поведения ожидаемо; после обновления проверьте diff файлов `.snap` и повторите запуск без `--update`. Не обновляйте снимки только ради устранения падения теста.

### Селекторы и оформление заказа

В `constructor-slice.spec.ts` отдельная группа `constructor selectors` проверяет экспортируемые селекторы на корневом состоянии: двойную булку, повторные начинки, удаление экземпляра и четыре сочетания наличия булки и начинок. При перестановке дополнительно проверяется сохранение ссылки на Map количеств.

В `ingredients-selectors.spec.ts` кеш заполняется через `upsertQueryData`: проверяются отсутствие данных, поиск по ID, порядок внутри групп и замена каталога. Пустой массив здесь проверяет поведение селекторов; HTTP-endpoint каталога такой ответ отклоняет.

В `order-thunks.spec.ts` операции `submitOrder` и `stopWaiting`, store и RTK Query остаются настоящими. MSW перехватывает POST заказа, а управляемый Promise удерживает ответ для проверки дублей и ручной остановки. Поддельные таймеры проверяют границу 60 секунд; отмена подтверждается через HTTP-сигнал, очистка таймера — до общей очистки теста.

Запуск этих трёх файлов из корня приложения в PowerShell:

```powershell
npm.cmd test -- --run src/services/constructor/constructor-slice.spec.ts src/services/ingredients/ingredients-selectors.spec.ts src/services/order/order-thunks.spec.ts
```

### Сравнение ручной подмены fetch и MSW

Часть сценариев намеренно дублируется исключительно в образовательных целях, чтобы сравнить два подхода. В исходных API- и auth-flow-тестах fetch подменяется средствами Vitest; в MSW-примерах ответы задаются обработчиками конкретных HTTP-маршрутов. Для перехвата используется `setupServer()`: API-примеры работают в окружении Node, а auth-flow — в jsdom.

Для сравнения HTTP-контрактов откройте [burger-api.spec.ts](src/services/api/burger-api.spec.ts) и [burger-api.msw.spec.ts](src/services/api/burger-api.msw.spec.ts): у соответствующих сценариев совпадают названия. Запуск из корня приложения в PowerShell:

```powershell
npm.cmd test -- --run src/services/api/burger-api.spec.ts src/services/api/burger-api.msw.spec.ts
```

Для сравнения общего refresh откройте [base-query-with-reauth.spec.ts](src/services/api/base-query-with-reauth.spec.ts) и [base-query-with-reauth.msw.spec.ts](src/services/api/base-query-with-reauth.msw.spec.ts). MSW-пример ограничен двумя потребителями, PATCH и GET пользователя; исходный файл дополнительно проверяет другие сценарии и гонки.

```powershell
npm.cmd test -- --run src/services/api/base-query-with-reauth.spec.ts src/services/api/base-query-with-reauth.msw.spec.ts
```

Для сравнения пользовательских потоков откройте [auth-flow.spec.tsx](src/pages/auth-flow.spec.tsx) и [auth-flow.msw.spec.tsx](src/pages/auth-flow.msw.spec.tsx). Новый MSW-набор содержит три сценария: вход с возвратом на защищённый адрес, ошибка пароля с успешным повтором и восстановление сохранённой сессии с показом профиля. Testing Library проверяет интерфейс, а MemoryRouter — переходы между страницами; компоненты, store и RTK Query остаются настоящими.

```powershell
npm.cmd test -- --run src/pages/auth-flow.spec.tsx src/pages/auth-flow.msw.spec.tsx
```

В этих auth-flow-примерах локальный адаптер Request обходит несовместимость AbortSignal из jsdom и Node. Отмена HTTP-запросов новым MSW-набором не проверяется.
