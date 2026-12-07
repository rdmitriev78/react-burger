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
| `vi.fn()` | Заглушка `onClose` в тестах фокуса модального окна | [modal.spec.tsx](src/components/modal/modal.spec.tsx) |
| Testing Library и Vitest: `render()`, `asFragment()` и `toMatchSnapshot()` | Снимки DOM: изображение и пищевая ценность ингредиента, сообщение ошибки и кнопка | [ingredient-details.spec.tsx](src/components/ingredient-details/ingredient-details.spec.tsx), [error-view.spec.tsx](src/components/error-view/error-view.spec.tsx) |
| `userEvent.setup()` и `user.click()` | Пользовательский клик вызывает обработчик кнопки ошибки один раз | [error-view.spec.tsx](src/components/error-view/error-view.spec.tsx) |
| `vi.spyOn()` | Имитация ошибок чтения, записи и удаления в `localStorage` | [password-recovery-storage.spec.ts](src/services/password-recovery/password-recovery-storage.spec.ts) |
| `vi.stubGlobal()` | Подмена WebSocket тестовой реализацией | [order-stream.spec.ts](src/services/orders/order-stream.spec.ts) |
| `vi.stubGlobal()` | Подмена localStorage отдельным хранилищем для каждого теста | [password-recovery-storage.spec.ts](src/services/password-recovery/password-recovery-storage.spec.ts) |
| `vi.mock()` и `vi.mocked()` | Подмена модуля useOrderStream и типизированная настройка результата для проверки состояний FeedPage | [feed.spec.tsx](src/pages/feed/feed.spec.tsx) |
| `vi.useFakeTimers()`, `vi.advanceTimersByTime()` и `act` | Предупреждение и кнопка «Прекратить ожидание» через 10 секунд, очистка таймера | [order-details.spec.tsx](src/components/order-details/order-details.spec.tsx) |
| `vi.useFakeTimers()` и `vi.advanceTimersByTimeAsync()` | Задержки переподключения потока заказов и отмена ожидающего повтора | [order-stream.spec.ts](src/services/orders/order-stream.spec.ts) |
| `vi.stubGlobal()` и `vi.fn()` | Ручная подмена fetch для проверки HTTP-контрактов API | [burger-api.spec.ts](src/services/api/burger-api.spec.ts) |
| MSW: `setupServer()`, `http` и `server.use()` | Перехват HTTP-запросов каталога, профиля и выхода с настоящими store и RTK Query | [burger-api.msw.spec.ts](src/services/api/burger-api.msw.spec.ts) |
| MSW и управляемый Promise | Два параллельных запроса получают 401, используют один общий refresh и повторяются с новым токеном | [base-query-with-reauth.msw.spec.ts](src/services/api/base-query-with-reauth.msw.spec.ts) |
| MSW, Testing Library и `createMemoryRouter()` | Пользователь входит и возвращается в профиль, исправляет ошибочный пароль и восстанавливает сохранённую сессию | [auth-flow.msw.spec.tsx](src/pages/auth-flow.msw.spec.tsx) |
| `rootReducer` и `it.each()` | Цена и количества ингредиентов, сохранение ссылки Map при перестановке, готовность состава к оформлению | [constructor-slice.spec.ts](src/services/constructor/constructor-slice.spec.ts) |
| `burgerApi.util.upsertQueryData()` | Наполнение настоящего кеша без HTTP для проверки поиска, группировки и обновления каталога | [ingredients-selectors.spec.ts](src/services/ingredients/ingredients-selectors.spec.ts) |
| MSW, управляемый Promise, `vi.useFakeTimers()` и `vi.spyOn()` | Отправка заказа через настоящий store: блокировка дублей, ошибки, повтор, отмена HTTP и очистка таймера | [order-thunks.spec.ts](src/services/order/order-thunks.spec.ts) |
| Playwright `routeFromHAR()` | Воспроизведение HTTP-ответов из HAR в браузерных тестах | [constructor.spec.ts](e2e/constructor.spec.ts), [ingredient-modal.spec.ts](e2e/ingredient-modal.spec.ts), [order-submission.spec.ts](e2e/order-submission.spec.ts) |
| Playwright Page Object Model (POM) | Объекты компонентов и страниц объединяют локаторы, действия и повторяющиеся проверки | [Примеры POM в E2E](#page-object-model-в-playwright) |

### Page Object Model в Playwright

Объекты в [`e2e/page-objects/`](e2e/page-objects/) используют `Page` из текущей фикстуры Playwright. Сценарии задают ожидаемые данные и проверяют переходы, сетевые запросы и хранилище.

| Что проверяют | Объекты | Сценарии |
| --- | --- | --- |
| Каталог, сборка бургера и оформление | [BurgerCatalog](e2e/page-objects/burger-catalog.ts), [BurgerConstructor](e2e/page-objects/burger-constructor.ts), [IngredientModal](e2e/page-objects/ingredient-modal.ts), [OrderSubmissionModal](e2e/page-objects/order-submission-modal.ts) | [constructor.spec.ts](e2e/constructor.spec.ts), [ingredient-modal.spec.ts](e2e/ingredient-modal.spec.ts), [order-submission.spec.ts](e2e/order-submission.spec.ts) |
| Вход, регистрация, восстановление пароля и проверка сессии | [AuthForm](e2e/page-objects/auth-form.ts), [PasswordRecoveryForm](e2e/page-objects/password-recovery-form.ts), [SessionCheck](e2e/page-objects/session-check.ts) | [auth.spec.ts](e2e/auth.spec.ts), [password-recovery.spec.ts](e2e/password-recovery.spec.ts), [session-routing.spec.ts](e2e/session-routing.spec.ts) |
| Шапка, личный кабинет и страница 404 | [AppHeader](e2e/page-objects/app-header.ts), [ProfileMenu](e2e/page-objects/profile-menu.ts), [ProfileForm](e2e/page-objects/profile-form.ts), [NotFoundPage](e2e/page-objects/not-found-page.ts) | [navigation.spec.ts](e2e/navigation.spec.ts), [profile.spec.ts](e2e/profile.spec.ts), [order-history.spec.ts](e2e/order-history.spec.ts) |
| Лента, история, карточки и детали заказов | [FeedPage](e2e/page-objects/feed-page.ts), [OrderHistoryPage](e2e/page-objects/order-history-page.ts), [OrderList](e2e/page-objects/order-list.ts), [OrderCard](e2e/page-objects/order-card.ts), [OrderInfoModal](e2e/page-objects/order-info-modal.ts) | [feed.spec.ts](e2e/feed.spec.ts), [order-history.spec.ts](e2e/order-history.spec.ts) |

### Снимки DOM и пользовательские взаимодействия

В `ingredient-details.spec.tsx` и `error-view.spec.tsx` функция `render()` из `@testing-library/react` выводит компонент в jsdom, а `asFragment()` возвращает фрагмент DOM. Проверка `expect(asFragment()).toMatchSnapshot()` из Vitest сравнивает разметку с эталоном в соседней папке `__snapshots__/`. Фиксированные props делают результат воспроизводимым. Разные значения пищевых показателей помогают заметить их перестановку.

В отдельном тесте `ErrorView` библиотека `@testing-library/user-event` проверяет взаимодействие: `userEvent.setup()` создаёт пользователя, а `await user.click(...)` выполняет клик по кнопке, найденной по роли и доступному имени. Тест подтверждает, что callback не вызван до клика и вызван один раз после него. Сам snapshot работу обработчика не проверяет.

Это снимки структуры DOM, текстов и атрибутов, а не скриншоты: они не проверяют оформление через CSS и расположение элементов на экране.

Запуск двух файлов из корня приложения в PowerShell:

```powershell
npm.cmd test -- --run src/components/ingredient-details/ingredient-details.spec.tsx src/components/error-view/error-view.spec.tsx
```

При локальном запуске Vitest создаёт отсутствующие эталоны. Проверьте их соответствие ожидаемой разметке и сохраните `.snap` в репозитории вместе с тестами. Если разметка изменилась намеренно, обновите эталоны этих двух файлов.

```powershell
npm.cmd test -- --run src/components/ingredient-details/ingredient-details.spec.tsx src/components/error-view/error-view.spec.tsx --update
```

Перед обновлением убедитесь, что изменение поведения ожидаемо; после обновления проверьте diff файлов `.snap` и повторите запуск без `--update`. Не обновляйте снимки только ради устранения падения теста.

### Селекторы и оформление заказа

В `constructor-slice.spec.ts` отдельная группа `constructor selectors` проверяет экспортируемые селекторы на корневом состоянии: двойную булку, повторные начинки, удаление экземпляра и четыре сочетания наличия булки и начинок. При перестановке дополнительно проверяется сохранение ссылки на Map количеств.

В `ingredients-selectors.spec.ts` тесты проверяют отсутствие данных, поиск по ID, порядок внутри групп и замену каталога. `upsertQueryData` позволяет положить в кеш пустой массив и проверить селекторы на этих данных. Клиентский endpoint `getIngredients` отклоняет HTTP 200 с пустым массивом `data`.

В `order-thunks.spec.ts` тесты вызывают `submitOrder` и `stopWaiting` через store с RTK Query. MSW перехватывает POST заказа, а управляемый Promise удерживает ответ для проверки блокировки дублей, ручной остановки и тайм-аута. Поддельные таймеры позволяют проверить границу 60 секунд. Тесты подтверждают отмену по `request.signal.aborted` и проверяют вызов `clearTimeout` для таймера заказа до общей очистки.

Запуск этих трёх файлов из корня приложения в PowerShell:

```powershell
npm.cmd test -- --run src/services/constructor/constructor-slice.spec.ts src/services/ingredients/ingredients-selectors.spec.ts src/services/order/order-thunks.spec.ts
```

### Сравнение ручной подмены fetch и MSW

Часть сценариев намеренно дублируется исключительно в образовательных целях, чтобы сравнить два подхода. В исходных API- и auth-flow-тестах fetch подменяется средствами Vitest; в MSW-примерах ответы задаются обработчиками конкретных HTTP-маршрутов. Для перехвата используется `setupServer()`: API-примеры работают в окружении Node, а auth-flow — в jsdom.

Для сравнения HTTP-контрактов откройте [burger-api.spec.ts](src/services/api/burger-api.spec.ts) и [burger-api.msw.spec.ts](src/services/api/burger-api.msw.spec.ts). Оба набора проверяют передачу полей и токена в `PATCH` профиля, сохранение запроса каталога при смене сессии и сетевую ошибку выхода. В MSW-наборе есть отдельные проверки успешного ответа каталога, HTTP 500 и некорректных данных при HTTP 200. Команда запускается из корня приложения в PowerShell.

```powershell
npm.cmd test -- --run src/services/api/burger-api.spec.ts src/services/api/burger-api.msw.spec.ts
```

Для сравнения общего refresh откройте [base-query-with-reauth.spec.ts](src/services/api/base-query-with-reauth.spec.ts) и [base-query-with-reauth.msw.spec.ts](src/services/api/base-query-with-reauth.msw.spec.ts). В MSW-примере `PATCH /auth/user` и `GET /auth/user` используют один запрос обновления токенов. В наборе с подменой `fetch` есть сценарий, в котором к общему refresh также подключается `POST /orders`, и проверки отмены, тайм-аута и смены сессии.

```powershell
npm.cmd test -- --run src/services/api/base-query-with-reauth.spec.ts src/services/api/base-query-with-reauth.msw.spec.ts
```

Для сравнения пользовательских потоков откройте [auth-flow.spec.tsx](src/pages/auth-flow.spec.tsx) и [auth-flow.msw.spec.tsx](src/pages/auth-flow.msw.spec.tsx). MSW-набор проверяет вход с возвратом на защищённый адрес, ошибку пароля с успешным повтором и восстановление сохранённой сессии с показом профиля. Testing Library проверяет интерфейс, а роутер из `createMemoryRouter()` позволяет проверить переходы между страницами. Тесты используют компоненты приложения, store и RTK Query.

```powershell
npm.cmd test -- --run src/pages/auth-flow.spec.tsx src/pages/auth-flow.msw.spec.tsx
```

В обоих наборах тестовый адаптер `Request` убирает `AbortSignal` из jsdom при создании запроса Node.

### HAR в Playwright-тестах конструктора

HAR (HTTP Archive) хранит HTTP-запросы и ответы. Такой файл можно получить, записав сетевой трафик приложения при работе с API. В этом проекте HAR генерируются из синтетических данных. Это позволяет задавать точные ответы для нужных сценариев и воспроизводить их при каждом запуске без доступа к backend.

Фикстура [burger.ts](e2e/fixtures/burger.ts) подключает `.har` из папки [constructor-har](e2e/fixtures/constructor-har) через `context.routeFromHAR()`. Playwright отдаёт из файлов ответы на `GET /ingredients`, `GET /auth/user`, `POST /orders` и запросы тестовых изображений. Локальный сервер Vite обслуживает приложение. Если для запроса, переданного в HAR, нет подходящей записи, фикстура прерывает запрос и сообщает об ошибке с его методом и URL.

В сценарии ручного повтора первая загрузка каталога получает HTTP 500. Затем `api.setCatalog('standard')` подключает HAR с успешным ответом, и после нажатия «Повторить загрузку» приложение получает заранее подготовленный каталог. Для проверки ожидания фикстура удерживает POST заказа. Тест может выбрать ответ через `api.respond()` или проверить, что приложение прерывает удерживаемый запрос.

Для пересборки HAR запустите команду из корня `react-burger` на Node.js 26 с установленными зависимостями проекта.

```powershell
npm run e2e:har:update
```

Генератор [generate.ts](e2e/fixtures/constructor-har/generate.ts) пересобирает `.har` из тестовых данных проекта. Варианты каталога и заказов описаны в [data.ts](e2e/fixtures/constructor-har/data.ts). Сохраняйте изменения данных и соответствующих HAR вместе. Обычный прогон тестов читает готовые записи.
