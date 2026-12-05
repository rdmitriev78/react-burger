/** Собирает HAR-фикстуры из локальных данных. Запуск через npm run e2e:har:update. */
import { writeFile } from 'node:fs/promises';
import { STATUS_CODES } from 'node:http';
import { fileURLToPath } from 'node:url';

import { format, resolveConfig } from 'prettier';

import { baseURL } from '../api-addresses.ts';
import { user } from '../session.ts';
import { catalogs, harUrls, imageUrls, orderBodies, orderReplies } from './data.ts';

const jsonType = 'application/json';
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120"><rect width="240" height="120" fill="#8b5cf6"/></svg>';

type THeader = { name: string; value: string };
type THarMessage = {
  httpVersion: string;
  cookies: [];
  headers: THeader[];
  headersSize: number;
  bodySize: number;
};
type THarEntry = {
  startedDateTime: string;
  time: number;
  request: THarMessage & {
    method: string;
    url: string;
    queryString: THeader[];
    postData?: { mimeType: string; text: string };
  };
  response: THarMessage & {
    status: number;
    statusText?: string;
    content: { size: number; mimeType: string; text: string };
    redirectURL: string;
  };
  cache: Record<string, never>;
  timings: { send: number; wait: number; receive: number };
};

const entry = (
  url: string,
  status: number,
  text: string,
  mimeType: string,
  postBody?: object
): THarEntry => ({
  // Фиксируем время, чтобы повторная генерация тех же данных давала такой же файл.
  startedDateTime: '2026-01-01T00:00:00.000Z',
  time: 0,
  request: {
    method: postBody ? 'POST' : 'GET',
    url,
    httpVersion: 'HTTP/1.1',
    cookies: [],
    headers: [],
    queryString: [...new URL(url).searchParams].map(([name, value]) => ({
      name,
      value,
    })),
    headersSize: -1,
    bodySize: -1,
    // Playwright сопоставляет POST по байтам тела. Сериализация должна совпасть с запросом приложения.
    ...(postBody && {
      postData: { mimeType: jsonType, text: JSON.stringify(postBody) },
    }),
  },
  response: {
    status,
    statusText: STATUS_CODES[status],
    httpVersion: 'HTTP/1.1',
    cookies: [],
    headers: [
      { name: 'content-type', value: mimeType },
      // Приложение загружено с Vite, а URL API относятся к другому origin.
      ...(mimeType === jsonType
        ? [{ name: 'access-control-allow-origin', value: baseURL }]
        : []),
    ],
    content: { size: Buffer.byteLength(text), mimeType, text },
    redirectURL: '',
    headersSize: -1,
    bodySize: Buffer.byteLength(text),
  },
  cache: {},
  timings: { send: 0, wait: 0, receive: 0 },
});

const writeHar = async (
  name: string,
  entries: ReturnType<typeof entry>[]
): Promise<void> => {
  const path = fileURLToPath(new URL(`${name}.har`, import.meta.url));
  const document = {
    log: {
      version: '1.2',
      creator: { name: 'constructor-har', version: '1.0' },
      entries,
    },
  };
  await writeFile(
    path,
    await format(JSON.stringify(document), {
      ...(await resolveConfig(path)),
      parser: 'json',
    })
  );
};

for (const [variant, { status, body }] of Object.entries(catalogs)) {
  await writeHar(`catalog-${variant}`, [
    entry(harUrls.catalog, status, JSON.stringify(body), jsonType),
  ]);
}
await writeHar('user', [
  entry(harUrls.user, 200, JSON.stringify({ success: true, user }), jsonType),
]);
await writeHar(
  'images',
  imageUrls.map((url) => entry(url, 200, svg, 'image/svg+xml'))
);
for (const [variant, { status, body }] of Object.entries(orderReplies)) {
  // Успех нужен для обоих порядков ингредиентов. Ошибки и повтор используют обычный состав.
  // Варианты лежат в отдельных HAR, чтобы фикстура могла явно выбрать ответ на тот же POST.
  const requests =
    variant === 'success' ? Object.values(orderBodies) : [orderBodies.standard];
  await writeHar(
    `order-${variant}`,
    requests.map((request) =>
      entry(harUrls.orders, status, JSON.stringify(body), jsonType, request)
    )
  );
}
