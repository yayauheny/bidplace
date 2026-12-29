# Переменные окружения bidplace

Последнее обновление: 2026-12-29 (тик и контакты поддержки). Владелец списка — этот файл; схема сервера —
`apps/api/src/core/config/env.ts`, контракт деплоя —
`deploy/cloudflare/src/environment.ts`, конфиг Cloudflare —
`deploy/cloudflare/wrangler.jsonc`, сборка веба — `scripts/cloudflare/build-web.mjs`.

**Значений здесь нет и быть не должно.** Только имя, зачем, где задаётся и что
сломается. Секреты не вставлять ни в этот файл, ни в чаты, ни в отчёты.

**★** — без переменной прод не запустится или не выполнит обещание продукта
(вход, письма, фото, аукционы, поддержка, аналитика). Перед любым реальным
прод-деплоем агент проходит все ★ и первым пунктом пишет незакрытые
([AGENT-RULES.md](../launch/AGENT-RULES.md) §8). Наличие имени в этом файле не
означает, что живое значение задано. Непрочитанные ★ на 2026-11-02 перечислены
в [запуске продаж](00-RELEASE-AND-BACKUP.md#запуск-продаж).

## Где что задаётся

| Место | Что там | Как задать |
| --- | --- | --- |
| Секрет Worker | Пароли, ключи, строки подключения | `wrangler secret put <ИМЯ> --env production` или файл секретов скрипта деплоя |
| `vars` в `wrangler.jsonc` | Публичные настройки (адреса, лимиты, флаги) | Правка файла в репозитории, `env.production.vars` |
| Окружение машины деплоя | Токены деплоя и тексты, которые подставляются при выкладке | Переменные терминала при `scripts/cloudflare/deploy.mjs` |
| Сборка веба | `EXPO_PUBLIC_*` — попадают в браузер, поэтому только публичные | Поддержанные настройки выводятся `build-web.mjs` из `vars`; дополнительные публичные настройки должны иметь явный путь передачи в сборку |

Контейнер API получает только `requiredSecrets` + `containerVariables` +
заданные `optionalContainerSettings` (`deploy/cloudflare/src/environment.ts`).
Новая переменная, которую читает API, должна попасть в этот контракт, иначе в
контейнере её не будет.

## Состояние ★ по конфигурации (проверка 2026-10-29, тик и поддержка уточнены 2026-12-29)

| Переменная | Состояние |
| --- | --- |
| `SERVICE_RULES_OWNER`, `SERVICE_RULES_CONTACT`, `SERVICE_RULES_TEXT` | В production пусто в файле; подставляются скриптом деплоя из окружения машины — без них деплой падает |
| `TURNSTILE_SITE_KEY` | Пусто в файле; передаётся при сборке. Клиент уже запрашивает токен при отправке. Перед продом основатель включает Invisible у текущего виджета Cloudflare или создаёт новый и подставляет те же имена `TURNSTILE_SITE_KEY` и `TURNSTILE_SECRET_KEY` |
| `ANALYTICS_WEB_ENABLED`, `EXPO_PUBLIC_ANALYTICS_WEB_ENABLED` | Retired for the simplified MVP. Reserved legacy bindings pending removal; do not enable for launch. |
| `INTERNAL_TICK_SECRET`, `TICK_CRON` | Worker/Container контракт и workflow поддерживают; секрет обязателен, Cron по умолчанию выключен |
| `EXPO_PUBLIC_SUPPORT_TELEGRAM_URL`, `EXPO_PUBLIC_SUPPORT_EMAIL` | Читаются в карточке заказа; явная передача в production workflow и публичные контакты ещё требуют проверки/доработки |

## Секреты Worker (передаются в контейнер)

| Имя | ★ | Зачем | Что сломается без неё |
| --- | --- | --- | --- |
| `DATABASE_URL` | ★ | Подключение к Neon через pooler (`-pooler` в хосте — проверяет деплой) | API не стартует |
| `SESSION_SECRET` | ★ | Подпись сессий; в проде не короче 32 символов | API не стартует; смена — выход всех пользователей |
| `OTP_HASH_SECRET` | ★ | Хеш одноразовых кодов, не короче 32 | API не стартует; смена — недействительны выданные коды |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | ★ | Доступ к R2 (фото) | Загрузка и показ фото |
| `SMTP_USERNAME`, `SMTP_PASSWORD` | ★ | Отправка писем через Cloudflare Email | Коды входа, письма сделок |
| `CLOUDFLARE_CACHE_TOKEN` | ★ | Очистка кэша CDN при скрытии/удалении фото | Скрытое фото ещё отдаётся по старой ссылке |
| `TURNSTILE_SECRET_KEY` | ★ | Проверка Turnstile на сервере (Siteverify). Имя не менялось | Регистрация не проходит |
| `INTERNAL_TICK_SECRET` | ★ | Авторизация внутреннего тика; secret Environment `prod` → Worker → контейнер | Worker deployment и старт контейнера отклоняются |

## Секрет только Worker

| Имя | ★ | Зачем | Что сломается |
| --- | --- | --- | --- |
| `RELEASE_CONTROL` | ★ | Ключ управления выпуском (`/_release/*`), не короче 32; в контейнер не попадает | Деплой не может открыть доступ |

## Переменные контейнера (`vars`)

| Имя | ★ | Зачем | По умолчанию | Что сломается |
| --- | --- | --- | --- | --- |
| `NODE_ENV`, `APP_ENV` | ★ | Профиль; в облаке `production` + `production` | — | Деплой отказывает |
| `API_PORT` | | Порт API в контейнере | 3001 | — |
| `API_URL`, `CORS_ORIGIN`, `PASSWORD_RESET_URL_BASE` | ★ | Адрес сайта; три значения должны совпадать с доменом маршрута | — | Деплой отказывает; ссылки в письмах |
| `TRUST_PROXY` | ★ | Брать IP клиента из заголовков Cloudflare | false | Лимиты и антифрод считают всех одним IP |
| `COMMERCE_AUCTIONS_ENABLED`, `COMMERCE_FIXED_ENABLED` | | Independent server-side admission switches for new auction/fixed commitments | false / false | No new offers/bids/purchases when disabled. Existing obligations remain available for controlled settlement; both modes also require a published commerce legal pack. |
| `LOT_IMAGE_MAX_FILES`, `LOT_IMAGE_MAX_FILE_BYTES`, `LOT_IMAGE_MAX_TOTAL_BYTES` | | Лимиты загрузки фото | 8 / 5 МБ / 40 МБ | — |
| `MEDIA_AUTHOR_SOURCE_BYTES_LIMIT`, `MEDIA_TOTAL_SOURCE_BYTES_LIMIT` | | Normalized SOURCE-byte reservation budgets per author and application; positive integers, author ≤ total, maximums 4/64 GiB (GitHub Environment `prod` vars or local deploy env) | 268435456 / 2147483648 bytes (256 MiB / 2 GiB) | Uploads stop at either cap, including reserved SOURCE work until cleanup |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_AUTH_MODE`, `SMTP_FROM` | ★ | Почтовый сервер и адрес отправителя | — | Письма не уходят; API не стартует в проде |
| `SERVICE_RULES_OWNER`, `SERVICE_RULES_CONTACT`, `SERVICE_RULES_TEXT` | ★ | Operator metadata; legacy text remains a required production preflight marker under DEC-102/103, not the source of accepted commerce rules (canonical legal pack) | — | Деплой и API не стартуют |
| `TURNSTILE_HOSTNAME` | ★ | Домен, для которого принимается токен Turnstile | — | Регистрация не проходит |
| `TEST_EMAIL_BYPASS` | ★ | Должно быть `false` в облаке | false | Деплой отказывает при `true` |
| `AUTH_MAIL_DAILY_BUDGET`, `AUTH_MAIL_MONTHLY_BUDGET` | | Total SMTP attempts per UTC day/month | 200 / 3000 | Shared across auth purposes; unknown and rejected attempts count; replay never spends twice |
| `AUTH_MAIL_ADDRESS_DAILY_LIMIT`, `AUTH_MAIL_IP_HOURLY_LIMIT` | | Address / IP admission per 24h / 1h window | 10 / 20 | Rate-limit even neutral nonexistent-account requests |
| `AUTH_MAIL_RESEND_DELAYS_SECONDS` | | Resend delay sequence, seconds | 60,120,300 | Persists across new browser flows, final delay repeats |
| `AUTH_MAIL_BUDGET_ALERT_PERCENT` | | Operator warning threshold | 80 | 1–99%, safe aggregate warning only |
| `AUTH_OTP_TTL_SECONDS`, `AUTH_OTP_MAX_ATTEMPTS` | | Email code life / failure limit | 600 / 5 | TTL ≤900 seconds; attempts ≤10 |
| `AUTH_OTP_INPUT_DELAYS_SECONDS`, `AUTH_OTP_PAUSE_SECONDS` | | OTP delay sequence / hard pause, seconds | 0,2,10,30 / 300 | Retry deadlines, no server-side sleep |
| `AUTH_LOGIN_WINDOW_SECONDS`, `AUTH_LOGIN_INPUT_DELAYS_SECONDS` | | Password failure window / delay sequence, seconds | 900 / 0,0,5,15,30 | Initial zero delays allowed, sequence nondecreasing |
| `AUTH_LOGIN_TURNSTILE_AFTER`, `AUTH_LOGIN_PAUSE_AFTER`, `AUTH_LOGIN_PAUSE_SECONDS` | | CAPTCHA threshold / pair pause threshold / pause seconds | 5 / 10 / 300 | Counts at most 30; pause only email/IP pair |
| `ANALYTICS_INGEST_ENABLED` | | Reserved legacy binding; no registered analytics ingestion route in this MVP | Legacy default outside tests | — |
| `MEDIA_STORAGE_PROVIDER` | ★ | `local` for local development/tests (database-scoped temporary directory, survives a process restart but may be removed by the OS); `s3` required for staging/production | local | API refuses incompatible configuration |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_PUBLIC_BUCKET` | ★ | R2: приватный и публичный бакеты (разные) | — | Фото |
| `MEDIA_PUBLIC_BASE_URL` | ★ | Свой HTTPS-домен медиа, не `*.r2.dev`, не домен сайта | — | Фото не показываются |
| `CLOUDFLARE_ZONE_ID` | ★ | Зона для очистки кэша | — | Очистка кэша |

**Commerce activation:** both switches default to `false`; they are not a replacement
for the verified, complete published rules and current buyer/author acceptance.
Keep new admissions disabled while rolling out a different legal edition so two
instances cannot authorize different versions. Re-enable only after the whole
API deployment serves the same edition. Closing and resolving existing commitments
must continue independently of this admission switch.

## Необязательные настройки контейнера

| Имя | ★ | Зачем | По умолчанию | Что сломается |
| --- | --- | --- | --- | --- |
| `ANALYTICS_WEB_ENABLED` | | Reserved legacy binding; analytics runtime retired | false | — |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | | Вход через Google; все три или ни одной | — | Кнопки нет |
| `TELEGRAM_CLIENT_ID`, `TELEGRAM_CLIENT_SECRET`, `TELEGRAM_REDIRECT_URI` | | Вход через Telegram; все три или ни одной | — | Кнопки нет |

## Сборка веба (`EXPO_PUBLIC_*`, видны в браузере)

| Имя | ★ | Откуда | Что сломается |
| --- | --- | --- | --- |
| `TURNSTILE_SITE_KEY` → `EXPO_PUBLIC_TURNSTILE_SITE_KEY` | ★ | Окружение машины деплоя или `vars`; сборка падает без него. Публичный ключ виджета; режим Invisible задаётся в Cloudflare, не этим именем | Регистрация |
| `EXPO_PUBLIC_ANALYTICS_WEB_ENABLED`, `EXPO_PUBLIC_ANALYTICS_ENABLED` | | Reserved legacy build settings, not launch features | — |
| `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_APP_ENV` | | Выводятся из `API_URL` и цели | — |

The former analytics activation procedure is obsolete. Remove unused settings
when the remaining legacy commerce/build references are removed; changing a
flag now does not restore the retired analytics runtime.

## Машина деплоя (не попадают в Worker)

| Имя | ★ | Зачем |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | ★ | Выкладка через Wrangler |
| `NEON_DIRECT_URL` | ★ | Прямое подключение к Neon для шага открытия доступа (не логируется) |
| `DATABASE_URL_UNPOOLED` | | Миграции без pooler, если используется |
| `WORKERS_CI_BRANCH` | | Имя ветки в CI; деплой прода только с `main` |
| `EXPECTED_RELEASE_ID`, `RELEASE_HOLD`, `RELEASE_ID`, `RELEASE_IMAGE` | | Ставит сам скрипт деплоя; руками не задавать |

## Расписание тика и будущие волны

| Имя | ★ | Волна | Где | Зачем | Что сломается |
| --- | --- | --- | --- | --- | --- |
| `TICK_CRON` | ★ | W2 | Variable Environment `prod` или окружение машины деплоя → `triggers` в конфиге Worker (`scripts/cloudflare/config.mjs`) и необязательная настройка контейнера | Расписание тика. **Пусто (по умолчанию)** — Cron нет, тик идёт только таймером внутри контейнера каждые 30 с, пока контейнер не спит. До первой публичной публикации (даже без продаж) подтвердить recovery отзыва ≤5 минут при сне, холодном старте и retry; выбрать и измерить cadence по [release checklist](00-RELEASE-AND-BACKUP.md#media-storage-and-recovery). Неверная строка — ошибка деплоя. Пустая настройка при deploy также снимает ранее включённое расписание | Пусто + спящий контейнер → очередь публикации/отзыва и закрытие торгов могут ждать следующего визита; heartbeat не доказывает live CDN SLA |
| `INTERNAL_TICK_SECRET` | ★ | W2 | Секрет Worker → контейнер | См. выше | Тик по Cron отклоняется |
| `EXPO_PUBLIC_SUPPORT_TELEGRAM_URL` | ★ | Пилот | Публичное значение сборки SPA; production workflow пока не передаёт явно | Контакт в карточке заказа ([MONITORING-AND-SUPPORT.md](../launch/MONITORING-AND-SUPPORT.md)); перед допуском проверить публичный маршрут без авторизации | При отсутствии настройки ссылка не отображается |
| `EXPO_PUBLIC_SUPPORT_EMAIL` | ★ | Пилот | Так же | Почта для обращений и ответов на запросы о данных; перед допуском подтвердить публичный адрес | То же |

## Только локально и в тестах

`BIDPLACE_ENV_FILE`, `TEST_EMAIL_FILE`, `OIDC_TEST_ISSUER`, `TURNSTILE_VERIFIER`
(`test` запрещён в проде), `CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV` (скрипт
ставит `false`). `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBAPP_URL` объявлены в схеме,
но кодом не читаются — кандидаты на удаление. `RATE_LIMIT_MAX_BUCKETS` и
`RATE_LIMIT_CLEANUP_INTERVAL_MS` схема сервера и контейнер больше не читают:
счётчики частоты лежат в `rate_limit_counters`.
