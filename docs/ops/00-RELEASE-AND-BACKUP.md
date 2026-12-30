# Release, deploy, backup, and restore

Operational runbook for the pilot single-replica stack. Product contracts remain in
[`docs/product/05-MVP-RFC.md`](../product/05-MVP-RFC.md); architecture constraints in
[`docs/product/10-CODE-ARCHITECTURE.md`](../product/10-CODE-ARCHITECTURE.md).

## Pilot constraints

- One API replica and one PostgreSQL instance.
- One scheduler/container for the pilot; auth/rate limits use durable PostgreSQL counters and sessions, and jobs use database-backed leases. Do not assume multi-replica production readiness without its own verification.
- Product image metadata, checksums and object keys live in PostgreSQL; production
  image bytes live in S3-compatible object storage. A database dump alone does
  not restore media bytes.
- Mobile web is built and hosted separately (`expo export` or static host). The historical Compose `app` override ships API + Postgres only.

## Toolchain and clean checkout gate

Requirements:

- Node.js `22` (see [`.nvmrc`](../../.nvmrc))
- pnpm `11.7.0` (`packageManager` in root `package.json`)
- Docker for local PostgreSQL and integration tests

From a fresh clone:

```bash
pnpm install
cp .env.example .env
pnpm docker:up
pnpm verify
```

`pnpm verify` runs, in order: `typecheck` (Turbo runs `database#generate` first), `lint`, all unit suites
(including mobile), the ops-script unit suite, the disposable E2E database
fence, `test:integration`, and `build`. Maintained browser tests remain separate
because they create a disposable database and start local services.

[Verify](../../.github/workflows/verify.yml) runs on main pushes and pull requests; draft and build-only checks are intentionally narrower. Before releasing, run the manual [Portfolio Release Gate](../../.github/workflows/portfolio-release-gate.yml) on the candidate and record the successful run URL and full commit SHA. It requires root verification, the existing sharded Chromium/WebKit matrix, **and** the current live journeys (`pnpm test:browser:current`). The matrix alone omits the dedicated identity, portfolio, auction and admin specs. Both the release gate and standalone [Browser E2E](../../.github/workflows/browser-e2e.yml) reuse [the same job](../../.github/workflows/current-journeys.yml): checkout the caller SHA, isolated PostgreSQL 16, synthetic users, Chromium and WebKit. The same job also runs both engines on the photo harness’s own Expo root: its EXIF/crop fixtures are not application routes. If main moves, rerun the gate on the new candidate. Manual production deploy is separate: the operator must compare its SHA to that green run before proceeding; a green push or another SHA is not sufficient.

## Public portfolio packaging (Cloudflare target)

`make build` produces the workspace and `make build-web` produces web assets in
`apps/mobile/dist`; serve SPA fallback for direct author/work/auth links.
`apps/api/Dockerfile` packages the existing NestJS runtime. Frozen install includes
all copied workspace manifests and the Expo patch; API-only deploy allows its
unused mobile patch. Production build and native Argon2/Sharp/Prisma plus HTTP
startup were checked on Linux arm64 with synthetic settings in the earlier pass.
The Cloudflare package additionally verifies linux/amd64 with a disposable DB.
Real Neon TLS, SMTP, R2 and CDN still require provider acceptance.

The public runtime uses external Neon PostgreSQL and the confirmed private/public
R2 + native CDN design. The selected application target is a thin Cloudflare
Worker, Expo Static Assets and one private Nest Container under `bid.place`
(`DEC-098`). The prepared scripts, runtime secret contract, separate migrations
and provider smoke are owned by the
[Cloudflare deployment runbook](CLOUDFLARE-DEPLOYMENT.md); exact local results and
manual blockers are in the
[deployment verification](../audits/current/14-CLOUDFLARE-DEPLOYMENT-VERIFICATION.md).
Prepared code is not evidence of an actual cloud deployment. `DEC-102` retains
one production contour only; the staging deployment path was retired. Arrange
an isolated provider-test contour separately before any live provider rehearsal.
Do not use production for synthetic accounts, auctions, or media tests.

## Historical pilot (single-replica Compose)

This is the existing pilot configuration, not the selected public release target.
The public portfolio release targets Cloudflare Containers/Static Assets,
external Neon PostgreSQL and Cloudflare R2/CDN. Default `docker-compose.yml` is local PostgreSQL only.
The existing API profile is in `docker-compose.app.yml`, so local dev no longer
requires production SMTP variables. Do not use its exposed local DB, localhost
CORS default or unconditional proxy trust as a public deployment configuration.

### Pre-deploy

1. Take a backup (see [Backup](#backup)).
2. Record the current API image tag or git SHA.
3. Confirm migrations are reviewed; unsafe migrations need a restore plan.

### Deploy steps

Ensure root `.env` includes the production keys the API container validates when
`NODE_ENV=production` and `APP_ENV=production` (copy from [`.env.example`](../../.env.example) if needed):

- `APP_ENV=production` (Compose `app` profile sets this; `APP_ENV=local` is rejected)
- `SESSION_SECRET` (at least 32 characters; the value is never logged)
- `OTP_HASH_SECRET` (independent key, at least 32 characters)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_AUTH_MODE`, `SMTP_FROM`
- `PASSWORD_RESET_URL_BASE`
- `SERVICE_RULES_OWNER`, `SERVICE_RULES_CONTACT`, `SERVICE_RULES_TEXT`
- `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`
- optional: `CORS_ORIGIN` (defaults to `http://localhost:8081`)

When `SMTP_AUTH_MODE=login`, set `SMTP_USERNAME` and `SMTP_PASSWORD` in `.env`.
Compose forwards both; empty values normalize to absent for `SMTP_AUTH_MODE=none`.
Cloudflare Email Service uses a different profile: `smtp.mx.cloudflare.net`,
port 465, implicit TLS. That contract is in
[Cloudflare deployment](CLOUDFLARE-DEPLOYMENT.md), not in this local Compose file.

```bash
# Build and start API + Postgres
docker compose -f docker-compose.yml -f docker-compose.app.yml --profile app up -d --build

# Apply migrations against the running database
pnpm db:migrate

# Smoke checks
curl -sf http://localhost:3001/api/health
curl -sf http://localhost:3001/api/health/ready
```

`GET /api/health` is liveness only. `GET /api/health/ready` returns `503` when PostgreSQL is unreachable or the probe times out (2s).

Before serving traffic, run a media provider smoke against an isolated prefix;
it writes, reads/checksums and deletes only its own random object:

```bash
MEDIA_PREFLIGHT_PREFIX='ops/preflight/staging' pnpm ops:media-preflight
```

Compose reads the required keys from `.env` at the repo root. Default local Postgres URL inside Compose is:

`postgresql://auction:auction@postgres:5432/bidplace?schema=public`

### Rollback

1. Stop the API container: `docker compose -f docker-compose.yml -f docker-compose.app.yml --profile app stop api`
2. Run the previous API image tag.
3. If the migration was unsafe or partially applied, restore the pre-deploy dump into a fresh database or roll back schema per migration notes, then restart API.

Do not run multiple API replicas behind a load balancer in the pilot; rate limits and cron are not multi-instance safe.

## Media storage and recovery

The clean MVP baseline no longer stores image bytes in database columns. The
legacy binary-backfill CLI has been retired; use the archived pre-baseline
repository and backups for any separately approved old-data migration.

The production image uses `MEDIA_STORAGE_PROVIDER=s3` with distinct private and
public buckets. Before first release, verify owner/admin access to private
images, public derivatives only after approval, denied draft/stranger reads,
cache behavior after replacement and revocation. Test both database and object
restores. Switching or restoring the database alone never restores object bytes.

Source-byte budgets limit uploads conservatively; they are not the total storage
bill. Monitor real private/public bytes (including derivative, staged and pending
cleanup objects) and object requests before adjusting these limits.

Live R2/SMTP/CDN evidence remains a release prerequisite. Current verification
and open choices: launch audit.

**Before opening even a portfolio-only public pilot**, verify durable media work
through a cold start/restart, including a failed deletion/purge and recovery.
Known public URLs must stop serving within the agreed 5-minute bound (check the
origin/CDN and query variants), not merely disappear from catalog JSON. The
private guarded tick reports `completed`, and the media job's aggregate
`revocationHealth` (`pending`, `overdue`, `oldestAgeMs`). Overdue REVOKE work
prevents a successful heartbeat and emits a safe aggregate warning. Other
expected preparation retries are not themselves a failed heartbeat. Inspect the
trusted container logs and persistent heartbeat; public `/api/health/ready`
proves only API/DB readiness, and `/api/internal/tick` remains blocked at the edge.

`TICK_CRON` is still empty by default; a sleeping/evicted container cannot
process a pending revoke until awakened. Choose and measure the wake cadence in
a separately arranged, isolated provider-test contour before making it public; a 5-minute interval alone leaves no allowance
for cold start, retries or CDN propagation. Frequent Cron (shorter than the
10-minute container idle timeout) can keep the API and database awake and raise
the operating cost. Preserve scale-to-zero while access is held or there is no
public media; obtain the founder's cadence/cost decision and a successful
measured revoke/recovery proof before opening. Do not silently enable Cron or
claim this SLA from local harness tests.

## Backup

Script: [`scripts/ops/backup-db.sh`](../../scripts/ops/backup-db.sh)

```bash
# Uses DATABASE_URL from the environment or .env-loaded shell
pnpm ops:backup

# Or explicitly
SOURCE_DATABASE_URL='postgresql://auction:auction@127.0.0.1:5432/bidplace?schema=public' pnpm ops:backup
```

Output: `backups/bidplace-<UTC-timestamp>.dump` (custom `pg_dump -Fc` format).

When `bidplace-postgres` is running locally, backup/restore scripts use `docker exec`
so `pg_dump`/`pg_restore` versions match the server (host Postgres 17 clients against
Postgres 16 in Docker will fail).

Optional encryption when `BACKUP_GPG_RECIPIENT` is set:

```bash
BACKUP_GPG_RECIPIENT='ops@example.com' pnpm ops:backup
```

### Retention example

Daily cron (adjust host paths):

```cron
15 2 * * * cd /srv/bidplace && SOURCE_DATABASE_URL='...' pnpm ops:backup && find /srv/bidplace/backups -name 'bidplace-*.dump*' -mtime +14 -delete
```

Keep at least one pre-deploy dump until the deploy is verified.

## Restore drill (local)

Restore always targets a **separate** database name. Scripts refuse `bidplace` and require `restore`, `integration`, `_test`, or `_e2e` in the database name.

```bash
pnpm docker:up

# 1. Backup current local/dev data
SOURCE_DATABASE_URL='postgresql://auction:auction@127.0.0.1:5432/bidplace?schema=public' pnpm ops:backup

# 2. Restore into isolated database
TARGET_DATABASE_URL='postgresql://auction:auction@127.0.0.1:5432/bidplace_restore?schema=public' \
  pnpm ops:restore backups/bidplace-<timestamp>.dump

# 3. Integrity checks (database counts + READY object bytes and SHA-256)
# Explicitly configure S3_ENDPOINT, S3_REGION, restored private S3_BUCKET,
# restored public S3_PUBLIC_BUCKET and their synthetic/restore-only read credentials.
# Do not point this restore drill at the live buckets.
pnpm --filter @bidplace/database build
TARGET_DATABASE_URL='postgresql://auction:auction@127.0.0.1:5432/bidplace_restore?schema=public' \
  pnpm ops:verify-restore
```

Evidence checklist:

- [ ] `pnpm ops:backup` exits 0 and writes a dated dump under `backups/`
- [ ] `pnpm ops:restore` creates `bidplace_restore` and completes without error
- [ ] Compare known non-empty reference rows and exact object samples using the [restore checkpoint](#сверка-контрольной-точки-при-восстановлении); a blank target must not pass the drill
- [ ] `pnpm ops:verify-restore` prints table counts and verifies actual bytes, size and SHA-256 of sampled READY `media_objects` from both distinct restored tiers; empty samples do not prove an object-store restore
- [ ] The matching API image reports ready against the isolated restored database, not the original
- [ ] `MEDIA_PREFLIGHT_PREFIX='ops/preflight/restore-drill' pnpm ops:media-preflight`
      succeeds against the intended bucket and leaves no test object behind

## Staging smoke

The old staging deployment path is not available. If an isolated non-production
contour is separately arranged and has been explicitly approved for testing,
the retained host smoke utility is read-only: it checks health/readiness, public Home/Works/
Authors API reads and verifies that SPA host routes for login, Works, Authors,
profile and cabinet are not host-level 404s. It does not authenticate, create
data or invoke object storage.

```bash
STAGING_API_URL='https://api.staging.example' \
STAGING_WEB_URL='https://staging.example' \
pnpm ops:staging-smoke
```

## Запуск продаж

Постоянного staging сейчас нет ([текущий production path](CLOUDFLARE-DEPLOYMENT.md#текущий-production-path)). Для приёмки живых провайдеров отдельно согласовать изолированный тестовый контур с собственными БД, объектами, доступами, тестовыми аккаунтами и получателями почты; не проводить эти сценарии на production. До появления такого контура соответствующие блоки остаются неподтверждёнными.

Перед допуском реальных пользователей зафиксировать кандидата (Git SHA, образ API и версию схемы), владельца каждого блока и ссылку на результат проверки в той же среде. Зелёная локальная сборка не публикует документы и не проверяет провайдеров. **Новая схема несовместима со старой:** не запускать новые baseline-миграции поверх существующей БД, не сбрасывать её и не подменять старый runtime новым до отдельной репетиции переноса/переключения.

| Что проверяем | Что считать результатом |
| --- | --- |
| Код и UI | [Релизная проверка](#toolchain-and-clean-checkout-gate) зелёная на SHA, выбранном к выпуску. Отдельно пройти в изолированном тестовом контуре регистрацию, подтверждение, восстановление, публикацию/снятие работы, ставку/закрытие и разбор жалобы. Ответ 200 от хоста не доказывает отрисовку. |
| Правила и поддержка | Опубликованы согласованные базовые документы и правила прямой сделки; обе стороны принимают действующую редакцию. Проверены публичный контакт и ответственный оператор. Черновики, тестовые документы и намеренный отказ 503 не являются допуском. См. [юридический аудит](../legal/00-FINAL-LEGAL-AUDIT.md). |
| Runtime | В [реестре настроек](ENVIRONMENT.md) сверены обязательные имена без копирования значений. Одна реплика; роли, режимы, контроль доступа к внутреннему тику и монитор проверены в изолированном тестовом контуре. Публичный GET внутреннего тика должен отбрасываться Worker: не использовать успешный heartbeat как доказательство этой границы. |
| Почта и авторизация | Контролируемый почтовый ящик действительно получил код и сброс; оба сценария успешно завершились. Проверить Turnstile и доступные в интерфейсе способы входа. Принятый SMTP-запрос не доказывает получение. Итог торговли доступен сторонам в «Сделках»; автоматических писем об аукционе MVP не обещает. |
| Медиа | Источник недоступен постороннему; разрешённая производная открывается. После снятия работы проверить прежний публичный URL и варианты query напрямую: не отдают байты в согласованный срок, в том числе после сна и retry. См. [media recovery](#media-storage-and-recovery). Пустой мониторинг или успешный ответ purge недостаточны. |
| Закрытие без посетителей | В изолированном тестовом контуре с согласованным Cron выставить тестовый аукцион, принять ставку и не открывать сайт/API с фактического конца до истечения 10 минут. Проверить события Cron и время закрытия лота и создания ровно одного заказа принятой ставки; отдельно проверить отсутствие заказа при нуле ставок. Статус проверять через read-only БД, не будить API. Записать фактическую задержку и heartbeat. Это приёмочный предел, а не обещание обработки в секунду конца; heartbeat не заменяет результат заказа. |
| Восстановление | Репетиция ниже: совпадают эталон, связи и фактические байты в изолированных копиях. Проверены совместимость восстановленной БД с образом и отдельный рабочий план возврата; откат только Worker не откатывает БД или объектное хранилище. |

Для текущего DB-first кандидата живые провайдеры, юридическая публикация, расход/частота Cron, production restore и выкладка **не подтверждены** этой инструкцией. До приёмки держать реальный допуск закрытым. Остановка новых обязательств: выставить соответствующую GitHub Environment variable `COMMERCE_AUCTIONS_ENABLED` / `COMMERCE_FIXED_ENABLED` в `false` и применить конфигурацию [штатным выпуском](CLOUDFLARE-DEPLOYMENT.md#текущий-production-path). Сама правка переменной без выкладки ещё не меняет работающий контейнер. Уже принятые ставки, закрытие аукциона и существующие заказы не аннулируются. Снятие конкретного лота и пересмотр итога — отдельное мотивированное действие. `release_hold=closed` закрывает весь API, это не переключатель только новых торгов.

### Сверка контрольной точки при восстановлении

1. Сначала отрепетировать **на синтетическом непустом наборе**: автор/работа, закрытый аукцион со ставкой и заказом, фото той же работы с готовым приватным исходником и публичной производной. Сохранить ожидаемые идентификаторы и метаданные (включая тип, ключ, размер и SHA-256 обоих объектов) только в закрытом журнале. Если источник реально пуст, отметить именно это и проверить восстановление на отдельном наполненном тестовом контуре; нули не покрывают этот сценарий.
2. Эталон на исходной согласованной схеме и проверку на восстановленной копии читать одной транзакцией `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY` каждый. Для PITR отдельно доказать соответствие эталона точке T (например, согласованным окном без записей, включая фоновые задачи и незавершённые транзакции). Время запуска SQL не является привязкой к T. Восстанавливать только в **новую** БД/ветку и отдельные приватную и публичную корзины; не читать production повторно вместо эталона.
3. В psql задать `reference_order_id` и `reference_asset_id` из заранее сохранённого эталона. Выполнить один и тот же блок на источнике и на копии. Для копии старой схемы использовать соответствующий старый образ и инструкцию, а не эти запросы.

```sql
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT (SELECT count(*) FROM orders) AS orders,
       (SELECT count(*) FROM bids) AS bids,
       (SELECT count(*) FROM listings) AS listings;

SELECT count(*) AS bids_without_listing
FROM bids b LEFT JOIN listings l ON l.id = b.listing_id
WHERE l.id IS NULL;

-- Сверка владельца работы и неизменяемых условий заказа: цена лота или принятой ставки.
SELECT count(*) AS inconsistent_orders
FROM orders o
LEFT JOIN listings l ON l.id = o.listing_id
LEFT JOIN works w ON w.id = o.work_id
LEFT JOIN authors a ON a.id = w.author_id
LEFT JOIN bids b ON b.id = o.source_bid_id
WHERE l.work_id IS DISTINCT FROM o.work_id
   OR a.user_id IS DISTINCT FROM o.seller_user_id
   OR (o.source = 'AUCTION_WIN' AND
       (b.id IS NULL OR b.listing_id <> o.listing_id OR b.bidder_user_id <> o.buyer_user_id
        OR b.amount_minor IS DISTINCT FROM o.amount_minor))
   OR (o.source = 'FIXED_PURCHASE' AND
       (o.source_bid_id IS NOT NULL OR l.price_minor IS DISTINCT FROM o.amount_minor));

-- Сверка конкретной сделки и связанных объектов, а не только агрегатных чисел.
SELECT o.id AS order_id, l.id AS listing_id, w.id AS work_id, o.source_bid_id,
       a.id AS asset_id, m.id AS object_id, m.tier, m.variant, m.byte_length, m.sha256
FROM orders o
JOIN listings l ON l.id = o.listing_id AND l.work_id = o.work_id
JOIN works w ON w.id = l.work_id
JOIN media_assets a ON a.work_id = w.id
JOIN media_objects m ON m.asset_id = a.id AND m.state = 'READY'
WHERE o.id = :'reference_order_id' AND a.id = :'reference_asset_id'
ORDER BY m.tier, m.variant, m.id;
COMMIT;
```

4. Ожидание: числа и контрольные строки совпали с эталоном T, `bids_without_listing = 0` и `inconsistent_orders = 0`, у контрольной работы действительно есть обе ожидаемые строки/уровня. В восстановленных корзинах прочитать **те же** контрольные объекты по `media_objects.object_key` из закрытого эталона, сверить длину и SHA-256 с эталоном. `pnpm ops:verify-restore` проверяет ограниченную выборку READY-объектов каждого уровня, но не гарантирует выбор именно этих ID или непустой набор. Успешный код выхода, одинаковые нули или только метаданные не считаются подтверждением восстановления. Зафиксировать точку, длительность и результат без публикации ключей объектов/контактов.
5. Если набор не совпал, недоступен объект или точка T не доказана — не переключать среду. Оставить восстановленную копию для разбора. Смена образа без согласованного состояния БД и медиа — не план отката.

Исторические результаты наружных HTTP-проверок от 2026-11-02 сохранены в Git на `3d35a6e7`. Они отражают прежний runtime, а не текущую приёмку.

## Deferred (post-pilot)

- Multi-instance API and shared rate-limit state
- Full browser/device/a11y CI matrix

See also [`docs/product/13-APPLICATION-SECURITY.md`](../product/13-APPLICATION-SECURITY.md) for backup encryption and multi-instance rate-limit notes.

Google/Telegram settings and the coordinated session cutover are described in
[Web auth rollout](WEB-AUTH-ROLLOUT.md).
