BEGIN;

-- Новый baseline применяется только к пустой прикладной схеме.
DO $$
DECLARE
  other_history boolean;
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), '_prisma_migrations')) IS NOT NULL THEN
    EXECUTE format(
      'SELECT EXISTS (SELECT 1 FROM %I._prisma_migrations WHERE migration_name <> %L)',
      current_schema(), '20261228000000_identity'
    ) INTO other_history;
    IF other_history THEN
      RAISE EXCEPTION 'Bidplace baseline requires fresh migration history';
    END IF;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_schema = current_schema()
       AND table_type = 'BASE TABLE'
       AND table_name <> '_prisma_migrations'
  ) THEN
    RAISE EXCEPTION 'Bidplace baseline requires a fresh schema; existing tables must not be overwritten';
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('user', 'admin');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('active', 'banned');

-- CreateEnum
CREATE TYPE "LegalDocumentKind" AS ENUM ('AGREEMENT', 'PRIVACY_NOTICE', 'DATA_CONSENT', 'AGE_CONFIRMATION', 'COMMERCE_RULES');

-- CreateEnum
CREATE TYPE "LegalAction" AS ENUM ('ACCEPTED', 'ACKNOWLEDGED', 'CONSENTED', 'CONFIRMED');

-- CreateEnum
CREATE TYPE "AuditTargetType" AS ENUM ('USER', 'AUTHOR', 'WORK', 'LISTING', 'ORDER', 'ORDER_REPORT', 'CATEGORY');

-- CreateEnum
CREATE TYPE "AuthChallengePurpose" AS ENUM ('REGISTER_EMAIL', 'LOGIN_EMAIL', 'VERIFY_EMAIL', 'RESET_PASSWORD', 'OAUTH_SIGN_IN', 'OAUTH_LINK');

-- CreateEnum
CREATE TYPE "AuthDeliveryStatus" AS ENUM ('UNKNOWN', 'ACCEPTED', 'REJECTED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" VARCHAR(255) NOT NULL,
    "password_hash" VARCHAR(255),
    "email_verified_at" TIMESTAMPTZ(3),
    "slug" VARCHAR(120),
    "display_name" VARCHAR(120),
    "role" "UserRole" NOT NULL DEFAULT 'user',
    "status" "UserStatus" NOT NULL DEFAULT 'active',
    "session_version" INTEGER NOT NULL DEFAULT 0,
    "contact_phone" VARCHAR(32),
    "contact_telegram" VARCHAR(255),
    "contact_instagram" VARCHAR(255),
    "contact_vk" VARCHAR(255),
    "trade_blocked_at" TIMESTAMPTZ(3),
    "trade_block_reason" VARCHAR(255),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_acceptances" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "document_kind" "LegalDocumentKind" NOT NULL,
    "document_version" VARCHAR(120) NOT NULL,
    "action" "LegalAction" NOT NULL,
    "operation_key" VARCHAR(100) NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "legal_acceptances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actor_user_id" UUID,
    "target_type" "AuditTargetType" NOT NULL,
    "target_id" UUID NOT NULL,
    "action" VARCHAR(64) NOT NULL,
    "old_status" VARCHAR(64),
    "new_status" VARCHAR(64),
    "reason" TEXT,
    "event_key" VARCHAR(255),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_sessions" (
    "sid" VARCHAR(255) NOT NULL,
    "sess" JSON NOT NULL,
    "expire" TIMESTAMP(6) NOT NULL,

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("sid")
);

-- CreateTable
CREATE TABLE "auth_challenges" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "purpose" "AuthChallengePurpose" NOT NULL,
    "user_id" UUID,
    "email" VARCHAR(255),
    "flow_binding_hash" CHAR(64),
    "proof_hash" CHAR(64) NOT NULL,
    "provider" VARCHAR(16),
    "nonce" VARCHAR(255),
    "pkce_verifier" TEXT,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "verified_at" TIMESTAMPTZ(3),
    "consumed_at" TIMESTAMPTZ(3),
    "delivery_status" "AuthDeliveryStatus" NOT NULL DEFAULT 'UNKNOWN',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "send_count" INTEGER NOT NULL DEFAULT 0,
    "last_sent_at" TIMESTAMPTZ(3),
    "last_request_key" VARCHAR(100),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "external_identities" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "provider" VARCHAR(16) NOT NULL,
    "issuer" VARCHAR(255) NOT NULL,
    "subject" VARCHAR(255) NOT NULL,
    "linked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "external_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_limit_counters" (
    "scope" VARCHAR(64) NOT NULL,
    "subject_key" VARCHAR(200) NOT NULL,
    "window_start" TIMESTAMPTZ(3) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "blocked_until" TIMESTAMPTZ(3),

    CONSTRAINT "rate_limit_counters_pkey" PRIMARY KEY ("scope","subject_key")
);

-- CreateTable
CREATE TABLE "system_heartbeats" (
    "name" VARCHAR(100) NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "system_heartbeats_pkey" PRIMARY KEY ("name")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_slug_key" ON "users"("slug");

-- CreateIndex
CREATE INDEX "legal_acceptances_user_id_document_kind_document_version_oc_idx" ON "legal_acceptances"("user_id", "document_kind", "document_version", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "legal_acceptances_user_id_operation_key_document_kind_key" ON "legal_acceptances"("user_id", "operation_key", "document_kind");

-- CreateIndex
CREATE UNIQUE INDEX "audit_events_event_key_key" ON "audit_events"("event_key");

-- CreateIndex
CREATE INDEX "audit_events_target_type_target_id_created_at_idx" ON "audit_events"("target_type", "target_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_events_actor_user_id_created_at_idx" ON "audit_events"("actor_user_id", "created_at");

-- CreateIndex
CREATE INDEX "auth_sessions_expire_idx" ON "auth_sessions"("expire");

-- CreateIndex
CREATE INDEX "auth_challenges_user_id_purpose_created_at_idx" ON "auth_challenges"("user_id", "purpose", "created_at");

-- CreateIndex
CREATE INDEX "auth_challenges_email_purpose_last_sent_at_idx" ON "auth_challenges"("email", "purpose", "last_sent_at");

-- CreateIndex
CREATE INDEX "auth_challenges_flow_binding_hash_purpose_idx" ON "auth_challenges"("flow_binding_hash", "purpose");

-- CreateIndex
CREATE INDEX "auth_challenges_purpose_proof_hash_idx" ON "auth_challenges"("purpose", "proof_hash");

-- CreateIndex
CREATE INDEX "auth_challenges_expires_at_idx" ON "auth_challenges"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "auth_challenges_purpose_last_request_key_key" ON "auth_challenges"("purpose", "last_request_key");

-- CreateIndex
CREATE UNIQUE INDEX "external_identities_issuer_subject_key" ON "external_identities"("issuer", "subject");

-- CreateIndex
CREATE UNIQUE INDEX "external_identities_user_id_provider_key" ON "external_identities"("user_id", "provider");

-- CreateIndex
CREATE INDEX "rate_limit_counters_expires_at_idx" ON "rate_limit_counters"("expires_at");

-- AddForeignKey
ALTER TABLE "legal_acceptances" ADD CONSTRAINT "legal_acceptances_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_challenges" ADD CONSTRAINT "auth_challenges_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_identities" ADD CONSTRAINT "external_identities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Доменная и юридическая целостность аккаунтов.
ALTER TABLE "users"
  ADD CONSTRAINT "users_normalized_email_check" CHECK ("email" = lower(btrim("email")) AND "email" <> ''),
  ADD CONSTRAINT "users_session_version_check" CHECK ("session_version" >= 0),
  ADD CONSTRAINT "users_trade_block_check" CHECK (
    ("trade_blocked_at" IS NULL AND "trade_block_reason" IS NULL)
    OR ("trade_blocked_at" IS NOT NULL AND COALESCE(btrim("trade_block_reason"), '') <> '')
  );

ALTER TABLE "auth_challenges"
  ADD CONSTRAINT "auth_challenges_lifetime_check" CHECK (
    "expires_at" > "created_at"
    AND ("verified_at" IS NULL OR ("verified_at" >= "created_at" AND "verified_at" <= "expires_at"))
    AND ("consumed_at" IS NULL OR ("consumed_at" >= "created_at" AND
      ("verified_at" IS NULL OR "consumed_at" >= "verified_at")))
    AND ("last_sent_at" IS NULL OR "last_sent_at" >= "created_at")
    AND "attempts" >= 0 AND "send_count" >= 0
  ),
  ADD CONSTRAINT "auth_challenges_hash_shape_check" CHECK (
    "proof_hash" ~ '^[0-9a-f]{64}$'
    AND ("flow_binding_hash" IS NULL OR "flow_binding_hash" ~ '^[0-9a-f]{64}$')
  ),
  ADD CONSTRAINT "auth_challenges_purpose_check" CHECK (
    (
      "purpose" IN ('REGISTER_EMAIL', 'LOGIN_EMAIL', 'VERIFY_EMAIL', 'RESET_PASSWORD')
      AND "email" IS NOT NULL AND "email" = lower(btrim("email")) AND "email" <> ''
      AND "provider" IS NULL AND "nonce" IS NULL AND "pkce_verifier" IS NULL
      AND ("purpose" = 'RESET_PASSWORD' OR "flow_binding_hash" IS NOT NULL)
      AND ("purpose" <> 'VERIFY_EMAIL' OR "user_id" IS NOT NULL)
    )
    OR (
      "purpose" IN ('OAUTH_SIGN_IN', 'OAUTH_LINK')
      AND COALESCE(btrim("provider"), '') <> ''
      AND COALESCE(btrim("nonce"), '') <> ''
      AND COALESCE(btrim("pkce_verifier"), '') <> ''
      AND "flow_binding_hash" IS NOT NULL
      AND ("purpose" <> 'OAUTH_LINK' OR "user_id" IS NOT NULL)
    )
  );

-- Для коротких кодов глобальная уникальность хеша не нужна: проверяется контекст.
-- Длинный reset token или OAuth state должен однозначно находить доказательство.
CREATE UNIQUE INDEX "auth_challenges_token_hash_unique"
  ON "auth_challenges" ("purpose", "proof_hash")
  WHERE "purpose" IN ('RESET_PASSWORD', 'OAUTH_SIGN_IN', 'OAUTH_LINK');

ALTER TABLE "rate_limit_counters"
  ADD CONSTRAINT "rate_limit_counters_window_check" CHECK (
    "count" >= 0 AND "expires_at" > "window_start"
    AND ("blocked_until" IS NULL OR "blocked_until" > "window_start")
  );

ALTER TABLE "legal_acceptances"
  ADD CONSTRAINT "legal_acceptances_document_action_check" CHECK (
    ("document_kind" IN ('AGREEMENT', 'COMMERCE_RULES') AND "action" = 'ACCEPTED')
    OR ("document_kind" = 'PRIVACY_NOTICE' AND "action" = 'ACKNOWLEDGED')
    OR ("document_kind" = 'DATA_CONSENT' AND "action" = 'CONSENTED')
    OR ("document_kind" = 'AGE_CONFIRMATION' AND "action" = 'CONFIRMED')
  ),
  ADD CONSTRAINT "legal_acceptances_nonempty_check" CHECK (
    btrim("document_version") <> '' AND btrim("operation_key") <> ''
  );

-- Документация физических объектов базы.
COMMENT ON TYPE "UserRole" IS 'Роль аккаунта: покупатель или администратор; авторство задаёт отдельный профиль. user — Обычный аккаунт.; admin — Администрирование площадки.';
COMMENT ON TYPE "UserStatus" IS 'Возможность использовать аккаунт. active — Вход и действия разрешены при выполнении остальных условий.; banned — Вход и торговые действия запрещены.';
COMMENT ON TYPE "LegalDocumentKind" IS 'Документ или юридически значимое утверждение. AGREEMENT — Пользовательское соглашение.; PRIVACY_NOTICE — Уведомление о конфиденциальности.; DATA_CONSENT — Согласие на обработку данных.; AGE_CONFIRMATION — Подтверждение совершеннолетия.; COMMERCE_RULES — Правила сделок.';
COMMENT ON TYPE "LegalAction" IS 'Действие пользователя в отношении конкретной версии документа. ACCEPTED — Согласился с условиями.; ACKNOWLEDGED — Ознакомился с уведомлением.; CONSENTED — Дал согласие.; CONFIRMED — Подтвердил утверждение.';
COMMENT ON TYPE "AuditTargetType" IS 'Тип предмета административного решения; историческая ссылка не заменяет FK. USER — Аккаунт.; AUTHOR — Профиль автора.; WORK — Работа.; LISTING — Лот.; ORDER — Сделка.; ORDER_REPORT — Обращение по сделке.; CATEGORY — Категория.';
COMMENT ON TYPE "AuthChallengePurpose" IS 'Назначение одноразового доказательства при входе или регистрации. REGISTER_EMAIL — Подтверждение адреса при регистрации.; LOGIN_EMAIL — Вход по email.; VERIFY_EMAIL — Подтверждение email уже существующего аккаунта.; RESET_PASSWORD — Восстановление пароля.; OAUTH_SIGN_IN — Вход внешним провайдером.; OAUTH_LINK — Подтверждение привязки внешнего аккаунта.';
COMMENT ON TYPE "AuthDeliveryStatus" IS 'Подтверждённый результат вызова транспорта при отправке auth-доказательства. UNKNOWN — Результат ещё не установлен либо неизвестен; не повторять тот же запрос.; ACCEPTED — Транспорт принял письмо.; REJECTED — Транспорт определённо не принял письмо.';
COMMENT ON TABLE "users" IS 'Аккаунт, приватные контакты и действующие ограничения пользователя.';
COMMENT ON COLUMN "users"."id" IS 'Устойчивый внутренний идентификатор аккаунта.';
COMMENT ON COLUMN "users"."email" IS 'Нормализованный адрес входа; не публичный контакт по умолчанию.';
COMMENT ON COLUMN "users"."password_hash" IS 'Хеш пароля, если аккаунт поддерживает парольный вход.';
COMMENT ON COLUMN "users"."email_verified_at" IS 'Момент подтверждения адреса.';
COMMENT ON COLUMN "users"."slug" IS 'Канонический публичный ник; уникален при заполнении.';
COMMENT ON COLUMN "users"."display_name" IS 'Отображаемое имя пользователя.';
COMMENT ON COLUMN "users"."role" IS 'Роль учётной записи.';
COMMENT ON COLUMN "users"."status" IS 'Статус учётной записи.';
COMMENT ON COLUMN "users"."session_version" IS 'Версия сессий; увеличивается для отзыва старых сессий.';
COMMENT ON COLUMN "users"."contact_phone" IS 'Приватный телефон для контакта по сделке.';
COMMENT ON COLUMN "users"."contact_telegram" IS 'Приватный Telegram для контакта по сделке.';
COMMENT ON COLUMN "users"."contact_instagram" IS 'Приватный Instagram для контакта по сделке.';
COMMENT ON COLUMN "users"."contact_vk" IS 'Приватный VK для контакта по сделке.';
COMMENT ON COLUMN "users"."trade_blocked_at" IS 'Момент ручной блокировки торгов; null означает отсутствие ограничения.';
COMMENT ON COLUMN "users"."trade_block_reason" IS 'Причина действующей блокировки торгов.';
COMMENT ON COLUMN "users"."created_at" IS 'Момент создания аккаунта.';
COMMENT ON COLUMN "users"."updated_at" IS 'Момент последнего изменения через Prisma.';
COMMENT ON TABLE "auth_sessions" IS 'Серверные сессии библиотеки connect-pg-simple, без runtime DDL.';
COMMENT ON COLUMN "auth_sessions"."sid" IS 'Идентификатор серверной сессии.';
COMMENT ON COLUMN "auth_sessions"."sess" IS 'Сериализованное состояние сессии в формате библиотеки, не публичные данные.';
COMMENT ON COLUMN "auth_sessions"."expire" IS 'Срок сессии в штатном формате connect-pg-simple.';
COMMENT ON TABLE "auth_challenges" IS 'Короткоживущие одноразовые доказательства входа и привязки аккаунта.';
COMMENT ON COLUMN "auth_challenges"."id" IS 'Идентификатор самостоятельного доказательства.';
COMMENT ON COLUMN "auth_challenges"."purpose" IS 'Назначение, исключающее использование доказательства в другом сценарии.';
COMMENT ON COLUMN "auth_challenges"."user_id" IS 'Аккаунт, если уже известен; регистрация может начаться до его создания.';
COMMENT ON COLUMN "auth_challenges"."email" IS 'Нормализованный адрес для email-доказательства.';
COMMENT ON COLUMN "auth_challenges"."flow_binding_hash" IS 'Хеш контекста браузера/потока, когда требуется привязка.';
COMMENT ON COLUMN "auth_challenges"."proof_hash" IS 'Хеш кода, токена или OAuth state; исходное доказательство не хранится.';
COMMENT ON COLUMN "auth_challenges"."provider" IS 'Код внешнего провайдера для OAuth.';
COMMENT ON COLUMN "auth_challenges"."nonce" IS 'Временный nonce для OAuth.';
COMMENT ON COLUMN "auth_challenges"."pkce_verifier" IS 'Короткоживущий серверный OAuth verifier; не выдаётся клиенту.';
COMMENT ON COLUMN "auth_challenges"."expires_at" IS 'Момент окончания действия доказательства.';
COMMENT ON COLUMN "auth_challenges"."verified_at" IS 'Момент подтверждения доказательства до завершения действия.';
COMMENT ON COLUMN "auth_challenges"."consumed_at" IS 'Момент однократного использования доказательства.';
COMMENT ON COLUMN "auth_challenges"."delivery_status" IS 'Подтверждённый результат передачи письма транспорту; UNKNOWN для неотправленных и неизвестных.';
COMMENT ON COLUMN "auth_challenges"."attempts" IS 'Число попыток подтверждения.';
COMMENT ON COLUMN "auth_challenges"."send_count" IS 'Число запросов отправки доказательства.';
COMMENT ON COLUMN "auth_challenges"."last_sent_at" IS 'Момент последней отправки при email-сценарии.';
COMMENT ON COLUMN "auth_challenges"."last_request_key" IS 'Неизменяемый ключ запроса выдачи доказательства в рамках его назначения.';
COMMENT ON COLUMN "auth_challenges"."created_at" IS 'Момент создания доказательства.';
COMMENT ON TABLE "external_identities" IS 'Подтверждённая привязка аккаунта к внешнему удостоверяющему провайдеру.';
COMMENT ON COLUMN "external_identities"."id" IS 'Идентификатор привязки.';
COMMENT ON COLUMN "external_identities"."user_id" IS 'Аккаунт, к которому относится подтверждённая идентичность.';
COMMENT ON COLUMN "external_identities"."provider" IS 'Код внешнего провайдера.';
COMMENT ON COLUMN "external_identities"."issuer" IS 'Идентификатор проверенного издателя удостоверения.';
COMMENT ON COLUMN "external_identities"."subject" IS 'Устойчивый идентификатор субъекта у издателя.';
COMMENT ON COLUMN "external_identities"."linked_at" IS 'Момент подтверждённой привязки.';
COMMENT ON TABLE "legal_acceptances" IS 'Неизменяемые доказательства действий пользователя по конкретным версиям документов.';
COMMENT ON COLUMN "legal_acceptances"."id" IS 'Идентификатор доказательства.';
COMMENT ON COLUMN "legal_acceptances"."user_id" IS 'Аккаунт, совершивший действие.';
COMMENT ON COLUMN "legal_acceptances"."document_kind" IS 'Вид документа или подтверждения.';
COMMENT ON COLUMN "legal_acceptances"."document_version" IS 'Версия документа или текста подтверждения, действовавшая в момент действия.';
COMMENT ON COLUMN "legal_acceptances"."action" IS 'Конкретное юридически значимое действие.';
COMMENT ON COLUMN "legal_acceptances"."operation_key" IS 'Идемпотентный ключ операции; один акт на вид документа в операции.';
COMMENT ON COLUMN "legal_acceptances"."occurred_at" IS 'Момент совершения действия пользователем.';
COMMENT ON TABLE "audit_events" IS 'Минимальный журнал значимых административных решений, не поток аналитики.';
COMMENT ON COLUMN "audit_events"."id" IS 'Идентификатор записи аудита.';
COMMENT ON COLUMN "audit_events"."actor_user_id" IS 'Аккаунт исполнителя; null для системной операции.';
COMMENT ON COLUMN "audit_events"."target_type" IS 'Тип объекта решения.';
COMMENT ON COLUMN "audit_events"."target_id" IS 'Исторический идентификатор объекта решения.';
COMMENT ON COLUMN "audit_events"."action" IS 'Код административного или системного действия.';
COMMENT ON COLUMN "audit_events"."old_status" IS 'Предыдущее состояние, если действие меняет состояние.';
COMMENT ON COLUMN "audit_events"."new_status" IS 'Новое состояние, если действие меняет состояние.';
COMMENT ON COLUMN "audit_events"."reason" IS 'Обоснование решения, без токенов и чувствительных payload.';
COMMENT ON COLUMN "audit_events"."event_key" IS 'Ключ защиты от повторной записи решения, если применимо.';
COMMENT ON COLUMN "audit_events"."created_at" IS 'Момент записи аудита.';
COMMENT ON TABLE "rate_limit_counters" IS 'Атомарные счётчики частоты действий, устойчивые к рестарту приложения.';
COMMENT ON COLUMN "rate_limit_counters"."scope" IS 'Именованная политика ограничения.';
COMMENT ON COLUMN "rate_limit_counters"."subject_key" IS 'Ключ субъекта с минимизацией персональных данных.';
COMMENT ON COLUMN "rate_limit_counters"."window_start" IS 'Момент начала окна подсчёта.';
COMMENT ON COLUMN "rate_limit_counters"."expires_at" IS 'Момент истечения счётчика.';
COMMENT ON COLUMN "rate_limit_counters"."count" IS 'Число учтённых действий в окне.';
COMMENT ON COLUMN "rate_limit_counters"."blocked_until" IS 'Дополнительный срок паузы, если предусмотрен политикой.';
COMMENT ON TABLE "system_heartbeats" IS 'Отметки успешной работы фоновых задач для readiness и наблюдения.';
COMMENT ON COLUMN "system_heartbeats"."name" IS 'Стабильное имя контролируемого фонового процесса.';
COMMENT ON COLUMN "system_heartbeats"."at" IS 'Момент последнего успешного выполнения.';

COMMIT;
