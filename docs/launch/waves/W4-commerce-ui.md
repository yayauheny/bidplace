# W4 — Продажи: интерфейс — план реализации

> Исторический план прежней модели (до 2026-12-28). Не выполнять как актуальное поручение: [новый MVP baseline](../MVP-BASELINE.md), [текущие этапы](../README.md). Старые пути/DDL/результаты сохранены как evidence.

> **Для агентов:** выполнять через superpowers `subagent-driven-development`
> (рекомендуется). Шаги — чекбоксы. Общие правила — [AGENT-RULES.md](../AGENT-RULES.md).

**Goal:** в `apps/mobile` покупатель может купить работу или сделать ставку,
автор — выставить и снять лот, оба — вести заказ до конца, пожаловаться и
найти поддержку; есть настройки контактов и уведомлений, избранное, точка
«требует внимания», анимации шапки работы и автора.

**Architecture:** новая папка `src/features/commerce/` (экраны и хуки продаж);
данные — React Query через одну фабрику ключей и `api.commerce` (W3, Task 12);
действия — `useMutation` с инвалидацией по фабрике; тексты ошибок — одна таблица
`src/lib/api-error-messages.ts` (W1); деньги — одна функция форматирования.
Экраны тонкие: разметка + хук. Общие элементы — существующие `ui/` и `figma/`;
новые общие компоненты — только перечисленные в **Files: Create** в `components/`.

**Spec:** [COMMERCE.md](../COMMERCE.md), [DESIGN-BRIEF.md](../DESIGN-BRIEF.md) (по
разделу на экран), Figma узлы из брифа.

**Ветка:** `feature/commerce-ui` от `main`. Факты проверены на `6720b7af`.
Зависит от: W3 (API и клиент). Экран без узла в Figma не собирается молча:
исполнитель пишет основателю «Пришлите экран <название> (Figma или скрин) или
скажите собирать без него» и ждёт ответа по этому экрану, продолжая остальные
(AGENT-RULES §3). До Task 3 сверить F1–F10 из DESIGN-BRIEF §13 с Figma (только
чтение) и запросить все недостающие экраны одним сообщением.

## Global Constraints

- Скиллы `bidplace-ui`, затем `bidplace-ui-review`; перед экраном — Figma узел
  из брифа (только чтение) и `03-DESIGN-SYSTEM.md`.
- Цвета, отступы, радиусы, типографика — токены `packages/design-tokens`; inline
  `style={{` только для уникальной геометрии.
- Цвет — только `useAppTheme()`: ни hex, ни `rgba(` в фичах; новый компонент
  проверяется и в теме `black` (`theme.spec.ts`), чтобы тёмная тема потом
  включалась заменой палитры ([TECH-DEBT](../TECH-DEBT.md) §4).
- Кнопки — `PrimaryButton`/`SecondaryButton`/`TextButton`; `FigmaButton`
  напрямую — только когда нужного варианта у обёртки нет.
- Ключи React Query — только из `src/lib/query-cache.ts` (фабрики); строковых
  массивов ключей в фичах нет.
- Приватные данные продаж (заказы, «требует внимания», избранное, контакты,
  настройки) — под корнями auth-scoped ключей, чтобы `clearAuthenticatedSession`
  их чистил.
- Опрос вместо realtime (COMMERCE §12): `refetchInterval` только когда лот `LIVE`
  и экран в фокусе; на вебе — только при видимой вкладке.
- Таймер — одно значение времени на экран (хук `useNow(intervalMs)`), не таймер
  на каждую карточку. Серверное время: смещение из заголовка `Date` ответа или
  поля `serverNow` в ответе лота (выбрать одно — `Ruling:`).
- Каждый экран: загрузка, пусто, ошибка (`PageState` / `InfrastructurePageStatus`),
  ошибка действия на месте; доступность — роли и подписи кнопок, фокус в листах.
- Списки сделок и избранного — существующая сетка/список с пагинацией; без
  новой библиотеки списков.
- Не делать: корзину, оплату, чат, ленту уведомлений, пуши, ПК-пиксель-перфект.

## Review Focus

1. Время вышло, а кнопка «Сделать ставку» ещё активна и ставка «уходит» — блок
   сам переключается в «подводим итоги», ошибка сервера показывается понятно. → Task 3.
2. Пользователь вышел из аккаунта на общем устройстве — чужие заказы и контакты
   не остаются в кэше. → Task 1, шаг 1.
3. Две быстрые нажатия «Поставить» — одна ставка (один idempotency-ключ на попытку). → Task 4.
4. Автор случайно нажимает «Не состоялась» — подтверждение с последствием; после — заказ обновлён в хабе без перезагрузки. → Task 6.
5. Страница работы с аукционом открыта 10 минут — не растёт число запросов
   сверх опроса, нет лишних перерисовок всей страницы каждую секунду. → Task 3, шаг 4.

## Facts

Checked on `6720b7af`. Later corrections stay here; the bullets below are the
snapshot from that check.

### Correction 2026-11-02 — Task 4 on `c3adf4f4`

- Buyer «Купить» and «Сделать ставку» open `PurchaseDialog` and `BidSheet`.
  «История ставок» opens `BidHistorySheet`. Sign-in and email verification use
  the existing routes and return to `/product/:publicId`.
- Not mounted: author cancel (Task 5), contacts (Task 7), and the order card
  (Task 6). A purchase shows the deal code and does not navigate. A contacts
  block stays text.
- Idempotency: one key per request body until success. A lost response
  (`network`, `server`, `unexpected_response`) keeps the key. A body change
  or success replaces it. A second press while the first is in flight does
  not send another request. A late success for another user or work is not
  written into that cache.
- `BID_TOO_LOW`, `LISTING_NOT_OPEN`, and `LISTING_CHANGED` refresh the lot
  through `invalidateWorkSurfaces`. The client does not invent the new minimum.
- A bid above twice `minimumBidMinor` asks «Подтвердите ставку N» before send.
  The step is `bidStepMinor`. There is no buyout, no «Предложить цену», and
  no `+10/+50/+100` row.
- Appearance follows `597:18789`, `7464:3174`, and `7464:3293`. The auction
  timer is «Закончится через …». Desktop lot frames are still absent, so
  1024/1440 is the existing page pattern, not a pixel match. `7454:2765` is
  not a source.

### Correction 2026-11-01 — Task 3 on `cdd81fcb`

- `SettingsRow` has a `toggle`. `StatusBadge` exists. Off, disabled, and black
  switch colors, and the badge frame, stay NEEDS-FIGMA.
- `payment-delivery-stub.ts` is deleted. The sale tab keeps the `delivery`
  param and is labelled «Как проходит сделка». It is added only when the lot
  presentation is an open sale.
- `useLot` reads `GET /api/works/:publicId/lot` with
  `commerceKeys.lot(publicId, viewerId)`. It does not return `effectiveState`
  or `remainingMs`. The work query stays separate.
- Ruling: clock — the countdown is `serverNow` plus device time since
  `dataUpdatedAt`. The response `Date` header is not a second clock. Reading
  a cached payload does not restart the full term. Cost of being wrong: the
  timer shows a new full term after every refetch.
- Ruling: poll — one `refetchInterval`, no fetch loop. No poll when the screen
  is inactive or the lot is `RESERVED`, `SOLD`, `CANCELLED`, or `ENDED`.
  `LIVE` is 10s; a live auction in the last 120s, including a locally passed
  `endsAt`, is 3s. `SCHEDULED` waits until `startsAt` (at least 1s, and no
  longer than 2_147_483_647 ms). A longer lead is split: after that wake the
  remainder is calculated again. Once `startsAt` has passed, it polls every
  10s while the server is still scheduled. `AWAITING_CLOSE` polls
  every 3s until a terminal result. Focus return refetches once if no request
  is in flight. Cost of being wrong: the screen stays on «скоро» or «подводим
  итоги», or it keeps polling after the sale is finished.
- Ruling: actions — buy, bid, bid history, sign-in, email confirmation,
  contacts, list, and unlist are not mounted. The view model names the owner
  task. Retry is a real control. A blocked buyer and a locked unlist are text.
  Cost of being wrong: a press with no handler looks like a completed purchase
  or bid. An author `cancel-lot` stays in the model for `SCHEDULED`, `LIVE`,
  and `AWAITING_CLOSE` when `canAuthorCancel` would allow it (open stored
  status, and no auction bids). Buyers stay blocked by `LISTING_NOT_OPEN`.
- Ruling: extension hint — a later `endsAt` on the same listing shows the
  existing line for 5s of device time (`LOT_EXTENSION_HINT_MS`). The brief
  does not set a duration. A refetch with the same `endsAt` does not restart
  it. Reserved, sold, ended, cancelled, and awaiting close do not show it.
  Cost of being wrong: the line stays up for the whole live auction.
- `describeBuyer` does not put `BUYER_CONTACTS_REQUIRED` or `BUYER_ORDER_LIMIT`
  on `viewer.blockedReason`. A null lot also does not prove that the viewer
  owns the work, so «Выставить на продажу» is not shown.
- Native `AppState` has no current owner under `apps/mobile/src`. Activity is
  screen focus, plus `document.visibilityState` on web.

- Маршруты: `src/app/(public)/product/[publicId].tsx` (работа),
  `src/app/(account)/account/index.tsx`, `settings.tsx`; `(seller)/cabinet.tsx`;
  `(admin)/admin.tsx`. `ProtectedRoute` в `(account)/_layout.tsx`; `(seller)` —
  подтверждённая почта.
- Работа: `src/features/products/product-screen.tsx` — `useQuery(['portfolio-work', publicId])`,
  вкладки из `work-content.ts` (`story`, `details`, `delivery`), заглушка
  `payment-delivery-stub.ts`; `WorkHeader.tsx` / `.web.tsx` (web —
  `IntersectionObserver` + `StickyDockSurface`); `WorkActions.tsx` (назад, поделиться).
- `product-screen.spec.ts`: describe `Work page commerce stub` (нет «корзин»/«купить»)
  и `Work top chrome` (нет Like, ~257–277) — меняются намеренно: продажи и
  избранное теперь в продукте (`DEC-149`).
- Автор: `src/features/sellers/CreatorHeader.tsx` (Reanimated, `scrollY`),
  `public-seller-screen.tsx` — единственный `useAnimatedScrollHandler`.
  E2E `e2e/author-static-header.spec.ts`, `e2e/work-header-motion.spec.ts`,
  `playwright.motion.config.ts`.
- Общие: `AppDialog` (`presentation="sheet"`), `PrimaryButton`/`SecondaryButton`/`TextButton`,
  `TextField`, `DateField`, `PageState`, `FigmaTabs`, `FigmaChip`/`FigmaChoiceChip`,
  `SettingsGroup`/`SettingsRow` (`components/figma/SettingsList.tsx`; переключателя
  нет), `StickyDockSurface`/`StickyDockActionRow`, `WorkCoverCardGrid`,
  `FigmaIcon`, `MotionPressable`. Switch, Badge — нет.
- Кэш на краю: Worker кэширует анонимные `GET /api/works/:publicId` и
  `/api/authors/:slug` на 30 с (`deploy/cloudflare/src/router.ts` `publicCacheTtl`);
  лот — отдельный некэшируемый `/lot`.
- Данные: `src/lib/query-cache.ts` — `authKeys`, `categoryKeys`, auth-scoped
  корни `user`, `seller`, `admin`, `clearAuthenticatedSession`,
  `canWritePrivateCache`; `usePrivateCacheEpoch`.
- Ошибки: `classifyApiError`, `getApiErrorCode` из `@bidplace/api-client`;
  таблица текстов — `src/lib/api-error-messages.ts` (создаётся в W1).
- Библиотеки: Reanimated 4.5, gesture-handler, expo-image, React Query 5. React
  Compiler выключен. FlashList/LegendList/Zustand нет.
- Тесты: Vitest (`apps/mobile/vitest.config.ts`, `src/testing/`), Playwright
  (`playwright.config.ts`, проекты chromium/webkit, `e2e/support/`).

## Фронтенд

```text
apps/mobile/src/features/commerce/
  use-lot.ts              LotPanel.tsx            BidSheet.tsx          PurchaseDialog.tsx
  CreateLotSheet.tsx      use-lot-actions.ts
  deals-screen.tsx        use-deals.ts            OrderRow.tsx
  order-screen.tsx        use-order.ts            OrderActions.tsx      ReportSheet.tsx
  attention-dot.tsx       use-attention.ts
  favorite-button.tsx     use-favorite.ts         favorites-screen.tsx
apps/mobile/src/lib/money.ts       apps/mobile/src/lib/use-now.ts
apps/mobile/src/app/(account)/account/deals.tsx · orders/[publicId].tsx · favorites.tsx · contacts.tsx
```

### Task 1: Основа — ключи, деньги, время, ошибки

**Files:**
- Modify: `src/lib/query-cache.ts`, `src/lib/api-error-messages.ts`
- Create: `src/lib/money.ts`, `src/lib/use-now.ts` + спеки
- Test: `src/lib/query-cache.spec.ts` (или существующий спек кэша)

**Interfaces:**

```ts
export const portfolioKeys = { work: (publicId: string) => readonly unknown[]; works: (q) => ... }
export const commerceKeys = { // все под корнем 'user' (чистится при выходе), кроме bids
  lot: (publicId: string, viewerId: string | null), // ['user', viewerId ?? 'anonymous', 'lot', publicId]: ответ содержит viewer
  bids: (listingId: string), orders: (role, state), order: (publicId), attention: (),
  favorites: (), favorite: (productId), contacts: (), notificationSettings: () }
formatMoney(minor: number, currency: 'BYN' | 'RUB'): string   // Intl.NumberFormat вынесен на уровень модуля
parseMoneyInput(text: string, currency): number | null        // в минимальные единицы
useNow(intervalMs: number, enabled: boolean): number
invalidateWorkSurfaces(queryClient, { publicId?, sellerSlug? }): Promise<void> // один список: work, lot, works, home, author, owner works
```

- [ ] **Шаг 1: падающие тесты:** после `clearAuthenticatedSession` в кэше нет
  ключей `commerceKeys.*` (кроме `bids`), закэшированный лот без `viewer`
  у следующего пользователя не показывается; `invalidateWorkSurfaces` трогает ровно
  свой список ключей (сейчас скрытие работы из кабинета, со страницы автора и
  сохранение черновика сбрасывают разные наборы — заменить все три вызова); `formatMoney` — `it.each` (125000 BYN
  → «1 250 BYN», 1250 → «12,50 BYN», RUB → «₽»); `parseMoneyInput` («12,5», «12.50»,
  «1 250», мусор → null); все коды продаж COMMERCE §12 имеют текст.
- [ ] **Шаг 2:** FAIL → реализовать → PASS.
- [ ] **Шаг 3:** заменить `['portfolio-work', …]` и `['portfolio-works', …]` в
  фичах на `portfolioKeys`; `rg "queryKey: \['" src/features` → пусто.
- [ ] **Шаг 4:** коммит `feat: commerce query keys, money and time helpers`.

### Task 2: Общие недостающие примитивы

**Files:**
- Modify: `src/components/figma/SettingsList.tsx` (вариант строки с переключателем)
- Create: `src/components/ui/StatusBadge.tsx` (метка статуса по токенам; если в
  Figma есть компонент метки — по нему)
- Test: спеки рядом, `theme.spec.ts` при новых токенах

**Interfaces:** `SettingsRow` получает `toggle?: { value: boolean; onChange(v: boolean): void; disabled?: boolean }`
(роль `switch`, подпись = `label`); `StatusBadge({ tone: 'neutral' | 'accent' | 'success' | 'danger'; label })`.

- [ ] Падающий тест (роль, состояние, нажатие; цвета из темы в `light` и `black`) → реализовать по Figma `7008:15149` → PASS → коммит `feat: settings toggle row and status badge`.

### Task 3: Блок лота на странице работы

**Files:**
- Create: `use-lot.ts`, `LotPanel.tsx`
- Modify: `product-screen.tsx`, `work-content.ts`, `WorkHeader*.tsx` (место
  кнопки), `product-screen.spec.ts`
- Delete: `src/features/products/payment-delivery-stub.ts` и его реэкспорт
- Test: `LotPanel.spec.tsx`, `product-screen.spec.ts`, e2e `e2e/commerce-lot.spec.ts`

**Interfaces:** `useLot(publicId)` — `useQuery(commerceKeys.lot(publicId))` к
`GET /api/works/:publicId/lot` → `{ lot, effectiveState, remainingMs, minimumBidMinor, viewer }`;
опрос — COMMERCE §12. Данные работы остаются в своём запросе (он кэшируется на краю).

- [ ] **Шаг 1: падающие тесты:** `it.each` по строкам таблицы DESIGN-BRIEF §1 —
  видимый текст и доступность кнопки; таймер дошёл до 0 → «подводим итоги» без
  нового запроса; вкладка «Оплата и доставка» → «Как проходит сделка» только при лоте.
- [ ] **Шаг 2:** обновить `product-screen.spec.ts`: describe-заглушка удаляется,
  вместо неё — работа без лота не показывает кнопок продаж (тот же смысл для портфолио).
- [ ] **Шаг 3:** FAIL → реализовать → PASS.
- [ ] **Шаг 4:** e2e: страница аукциона 60 с — запросов к `/lot` ≤ 7, ответ работы
  запрошен один раз, других API-запросов нет; при скрытой вкладке опроса нет.
- [ ] **Шаг 5:** коммит `feat: lot panel on work page`.

### Task 4: Ставка и покупка

**Files:** Create: `BidSheet.tsx`, `PurchaseDialog.tsx`, `use-lot-actions.ts`. Test: спеки, e2e `commerce-lot.spec.ts`.

**Interfaces:** `usePlaceBid(listingId)`, `usePurchase(listingId)` — `useMutation`;
idempotency-ключ создаётся при открытии листа/диалога и меняется после успеха
или смены суммы.

- [ ] **Шаг 1: падающие тесты:** двойное нажатие → один запрос; `BID_TOO_LOW` →
  поле обновлено новой минимальной, текст из таблицы; подтверждение крупной
  ставки (> 2× минимальной); аноним → вход с возвратом; покупка → переход в
  карточку заказа; `LISTING_NOT_OPEN` → блок обновлён. Подтверждение показывает
  срок связи автора; `BUYER_CONTACTS_REQUIRED` (или пустые контакты заранее по
  `viewer`) → переход к форме контактов и возврат к ставке; покупка и первая
  ставка в сессии берут токен `useInvisibleTurnstile()` (W2b) без видимого
  виджета, отсутствие токена не блокирует отправку.
- [ ] **Шаг 2:** FAIL → реализовать (DESIGN-BRIEF §2–3) → PASS.
- [ ] **Шаг 3:** коммит `feat: bid sheet and purchase dialog`.

### Task 5: Выставление и снятие (автор)

**Files:** Create: `CreateLotSheet.tsx`. Modify: `LotPanel.tsx` (вид автора),
`src/features/account/owner-work-card.tsx` (действие «Выставить»). Test: спеки.

- [ ] Падающие тесты: переключение типа меняет поля; срок связи — выбор из
  1/6/24/48/72 ч, по умолчанию 24; дата окончания считается
  и показывается; валидация совпадает со схемой контрактов (та же схема,
  `createListingRequestSchema.safeParse`); снятие аукциона со ставками недоступно
  с объяснением → реализовать (DESIGN-BRIEF §4) → PASS → коммит `feat: create and cancel lots`.

### Task 6: Хаб сделок и карточка заказа

**Files:** Create: `deals-screen.tsx`, `use-deals.ts`, `OrderRow.tsx`,
`order-screen.tsx`, `use-order.ts`, `OrderActions.tsx`, `ReportSheet.tsx`,
маршруты `deals.tsx`, `orders/[publicId].tsx`. Modify: `account-screen.tsx`
(вход в сделки). Test: спеки, e2e `e2e/commerce-orders.spec.ts`.

- [ ] **Шаг 1: падающие тесты:** `it.each` по строкам таблицы DESIGN-BRIEF §6
  (роль × статус → кнопки); опасные действия требуют подтверждения; после
  действия инвалидируются `order`, `orders`, `attention`, `portfolioKeys.work`;
  «Отказаться от покупки» у покупателя — диалог «Вы получите страйк. После 2
  страйков ставки и покупки блокируются»; «Не состоялась» у автора — выбор
  причины, «не вышел на связь» и «неверные контакты» доступны после срока связи;
  у сорванного аукциона — «Предложить следующему» и «Выставить снова»;
  контакты как ссылки (`mailto:`, `tel:`, `https://t.me/…`, Instagram, VK),
  после `FAILED` остаются; если автор скрыл свои — текст «Автор свяжется с вами
  сам в течение <срок>»; кнопка «Чек» только у `COMPLETED`; жалоба 14 дней,
  повторная показывает «уже на рассмотрении».
- [ ] **Шаг 2:** FAIL → реализовать (DESIGN-BRIEF §5–7) → PASS.
- [ ] **Шаг 3:** e2e: покупка → карточка → «Сделка состоялась» → метка «Продано»
  на странице работы (Chromium и WebKit).
- [ ] **Шаг 4:** коммит `feat: deals hub and order card`.

### Task 7: Настройки, контакты, поддержка

**Files:** Modify: `account-settings-screen.tsx`. Create: `contacts.tsx` маршрут +
форма в `src/features/account/`. Test: спеки.

- [ ] Падающие тесты: переключатель «перебили» сохраняет и откатывается при
  ошибке; форма контактов (телефон, Telegram, Instagram, VK) — валидация схемой
  контрактов, пустое = удалить, подсказка «для покупок нужен хотя бы один»;
  у автора — переключатель «Показывать мои контакты покупателю»;
  «Поддержка» открывает Telegram и почту из конфигурации → реализовать (DESIGN-BRIEF §8)
  → PASS → коммит `feat: deal contacts, notification settings and support`.

### Task 8: «Требует внимания» и избранное

**Files:** Create: `attention-dot.tsx`, `use-attention.ts`, `favorite-button.tsx`,
`use-favorite.ts`, `favorites-screen.tsx`, маршрут `favorites.tsx`. Modify:
шапка главной / `DesktopHeader` / док (место точки — по Figma), `WorkActions.tsx`,
`product-screen.spec.ts` (в шапке работы появилось сердце избранного — обновить `Work top chrome`).

- [ ] Падающие тесты: точка видна при элементах и скрыта без них; аноним точку
  не запрашивает; избранное — оптимистичное переключение с откатом; аноним → вход
  → реализовать (DESIGN-BRIEF §9–10) → PASS → коммит `feat: attention dot and favorite works`.

### Task 9: Анимации шапки

**Files:** Modify: `WorkHeader.tsx` (native), `WorkHeader.web.tsx`,
`CreatorHeader.tsx`, `public-seller-screen.tsx`, `product-screen.tsx`
(`PageScrollView animated`). Test: `e2e/work-header-motion.spec.ts`,
`e2e/author-static-header.spec.ts`.

Поведение задано основателем (DESIGN-BRIEF §11), как в App Store / Threads;
описание движения в Figma не требуется:

- **Автор:** закреплена только верхняя панель — назад, избранное, «Поделиться
  профилем», «Настройки» (только своя страница), «⋯». Аватар, имя, ряд
  «В избранное» и соцсети, вкладки — прокручиваются как обычно, без закрепления.
- **Работа:** верхняя панель закреплена; когда фото уехали, в ней — назад,
  избранное и чёрная кнопка с ценой (Figma `6WWy0IkFqsajKxErNsH3bQ`, узел
  `745:20634`). Нажатие на цену — лист ставки или подтверждение покупки; нет
  лота / продано — кнопки нет.
- Две стрелки «назад» на макетах — обычное и нажатое состояние одной кнопки.

- [ ] **Шаг 1:** снять узел `745:20634` (только чтение) и узел страницы автора из
  DESIGN-BRIEF §11; размеры и токены — по ним.
- [ ] **Шаг 2:** падающий e2e: прокрутка автора — панель кнопок на месте, вкладки
  уезжают; прокрутка работы за фото — появляется кнопка цены, нажатие открывает
  действие; reduced motion — без анимации появления; один
  `useAnimatedScrollHandler` на экран, анимируются только `transform`/`opacity`.
- [ ] **Шаг 3:** реализовать для 390, проверить 1024/1440 «не сломано»; PASS.
- [ ] **Шаг 4:** коммит `feat: work and author header motion`.

### Task 10: Админ

**Files:** Modify/Create в `src/features/admin/` и `(admin)`: список жалоб,
карточка жалобы, список «Требует внимания» (`GET /api/admin/attention`: споры с
контактами обеих сторон, заказы без отметки 72 ч, автоблоки антифрода с кнопкой
«Снять блок»), действия по заказу (снять страйк, сменить исход, заблокировать) и
лоту, блок «Здоровье» (`GET /api/admin/health`: последний тик, предупреждение
«идут аукционы, а Cron выключен», неотправленные письма с кнопкой «Повторить»,
открытые жалобы),
недельные цифры продаж на экране аналитики (SQL по `listings`, `bids`, `orders`,
`reports` — список в [OPERATIONS.md](../OPERATIONS.md) §2). Test: спеки.
Действия «Снять страйк», «Сменить исход», «Заблокировать» и «Разобрать жалобу»
без причины не отправляются. Отдельных экранов спора нет.

- [ ] Падающие тесты по действиям DESIGN-BRIEF §12 → реализовать на существующих
  примитивах админки → PASS → коммит `feat: admin reports and deal actions`.

## Бэкенд

Изменений нет. Если не хватает поля в ответе API — остановиться и описать
(изменение контракта — задача W3, не правка «по месту»).

## Документы и проверки

### Task 11

- [ ] `04-DESIGN-STATUS.md`: каждый экран со статусом и пометками `NEEDS-FIGMA`;
  `03-DESIGN-SYSTEM.md`: переключатель в `SettingsRow`, `StatusBadge`;
  `09`-флоу не трогать без решения (маршруты сделок — в `04`/flows doc, если он
  ведёт маршруты); `11-PROJECT-STATUS.md`: запись.
- [ ] Проверки: `typecheck`, `lint` `@bidplace/mobile`; mobile unit; e2e
  `commerce-lot`, `commerce-orders`, `work-header-motion`, `author-static-header`
  (Chromium и WebKit); ранний сквозной сценарий продаж создаётся здесь
  (`e2e/launch-smoke.spec.ts`) и проходит 3 раза подряд: ставка → закрытие
  аукциона тиком → заказ → подтверждение; фиксированная покупка → срыв →
  возврат лота в продажу. Чек W5 и согласие W6 проверяются позднее в W7;
  `pnpm --filter @bidplace/mobile build:web`; скриншоты 390
  для каждого экрана из брифа в отчёт; `git diff --check`; `pnpm docs:link-check`.
- [ ] Коммит `docs: record commerce ui`.

## Промпт исполнителю

```text
Работай в /Users/yayauheny/projects/bidplace, ветка feature/commerce-ui от main.
Прочитай AGENTS.md, docs/launch/AGENT-RULES.md, docs/launch/COMMERCE.md,
docs/launch/DESIGN-BRIEF.md и целиком docs/launch/waves/W4-commerce-ui.md.
Скиллы: bidplace-ui, затем bidplace-ui-review; implement; superpowers
subagent-driven-development, test-driven-development. Figma — только чтение.
Task 1 → Task 11 по порядку, один коммит на задачу. Экрана нет в Figma — явно
попроси основателя прислать экран или разрешить сборку без него; без ответа этот
экран не собирать, идти дальше. Отчёт по AGENT-RULES §6 со скриншотами 390.
```

## Промпт ревьюеру

```text
Прочитай docs/launch/AGENT-RULES.md §7, DESIGN-BRIEF.md и
docs/launch/waves/W4-commerce-ui.md. Ревью ветки feature/commerce-ui против main.
Скиллы: bidplace-ui-review, code-review-best-practices, security (кэш и контакты).
Сам прогони unit и e2e продаж, открой экраны на 390, сверь таблицы DESIGN-BRIEF
§1 и §6 с поведением. Вердикт по AGENT-RULES §7.
```

Инварианты:
- правила продаж не продублированы в клиенте: доступность кнопок — из ответа
  API (`blockedReason`, статусы, сроки), клиент только показывает;
- один источник ключей кэша, приватные ключи чистятся при выходе;
- одна функция денег, один хук времени на экран;
- новые общие компоненты — только `SettingsRow` toggle и `StatusBadge`.

Красные флаги: `setInterval` в компонентах карточек; `queryKey: ['…']` строкой в
фиче; локальные цвета/отступы вместо токенов; анимация `height`/`top`; запросы
за пределами опроса; тексты «выиграли», «оплата картой»; правки API-контрактов
в этой ветке.
