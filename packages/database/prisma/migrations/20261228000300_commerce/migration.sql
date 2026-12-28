BEGIN;

-- CreateEnum
CREATE TYPE "ListingType" AS ENUM ('FIXED', 'AUCTION');

-- CreateEnum
CREATE TYPE "ListingStatus" AS ENUM ('SCHEDULED', 'LIVE', 'ENDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ListingCancelReason" AS ENUM ('AUTHOR_WITHDREW', 'ADMIN_REMOVED');

-- CreateEnum
CREATE TYPE "Currency" AS ENUM ('BYN', 'RUB');

-- CreateEnum
CREATE TYPE "OrderSource" AS ENUM ('AUCTION_WIN', 'FIXED_PURCHASE');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "OrderFailReason" AS ENUM ('BUYER_REFUSED', 'BUYER_NO_CONTACT', 'BUYER_INVALID_CONTACTS', 'SELLER_REFUSED', 'ADMIN_CANCELLED');

-- CreateEnum
CREATE TYPE "FaultSide" AS ENUM ('BUYER', 'SELLER', 'NONE');

-- CreateEnum
CREATE TYPE "OrderReportStatus" AS ENUM ('OPEN', 'UPHELD', 'REJECTED');

-- CreateEnum
CREATE TYPE "NotificationOutboxStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

-- CreateTable
CREATE TABLE "listings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "work_id" UUID NOT NULL,
    "type" "ListingType" NOT NULL,
    "status" "ListingStatus" NOT NULL,
    "currency" "Currency" NOT NULL,
    "price_minor" INTEGER NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3),
    "original_ends_at" TIMESTAMPTZ(3),
    "ended_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" "ListingCancelReason",
    "contact_window_hours" INTEGER NOT NULL DEFAULT 24,
    "step_rule_version" VARCHAR(32),
    "current_price_minor" INTEGER,
    "bid_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "listings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bids" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "listing_id" UUID NOT NULL,
    "bidder_user_id" UUID NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "idempotency_key" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMPTZ(3),
    "void_reason" VARCHAR(80),

    CONSTRAINT "bids_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "public_id" VARCHAR(16) NOT NULL,
    "deal_code" CHAR(6) NOT NULL,
    "listing_id" UUID NOT NULL,
    "work_id" UUID NOT NULL,
    "seller_user_id" UUID NOT NULL,
    "buyer_user_id" UUID NOT NULL,
    "source" "OrderSource" NOT NULL,
    "source_bid_id" UUID,
    "currency" "Currency" NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'ACTIVE',
    "activated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "contact_deadline_at" TIMESTAMPTZ(3) NOT NULL,
    "completed_at" TIMESTAMPTZ(3),
    "failed_at" TIMESTAMPTZ(3),
    "fail_reason" "OrderFailReason",
    "fault_side" "FaultSide",
    "buyer_comment" VARCHAR(500),
    "seller_note" VARCHAR(1000),
    "idempotency_key" VARCHAR(100),
    "work_title_snapshot" VARCHAR(200) NOT NULL,
    "work_public_id_snapshot" VARCHAR(16) NOT NULL,
    "seller_name_snapshot" VARCHAR(160) NOT NULL,
    "cover_asset_id_snapshot" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_reports" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_id" UUID NOT NULL,
    "reporter_user_id" UUID NOT NULL,
    "reason" VARCHAR(80) NOT NULL,
    "text" VARCHAR(1000),
    "status" "OrderReportStatus" NOT NULL DEFAULT 'OPEN',
    "resolution_note" VARCHAR(2000),
    "resolved_by_id" UUID,
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_outbox" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "dedupe_key" VARCHAR(255) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "NotificationOutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "listings_work_id_idx" ON "listings"("work_id");

-- CreateIndex
CREATE INDEX "listings_status_starts_at_idx" ON "listings"("status", "starts_at");

-- CreateIndex
CREATE INDEX "listings_status_ends_at_idx" ON "listings"("status", "ends_at");

-- CreateIndex
CREATE UNIQUE INDEX "listings_id_work_id_key" ON "listings"("id", "work_id");

-- CreateIndex
CREATE INDEX "bids_listing_id_amount_minor_created_at_idx" ON "bids"("listing_id", "amount_minor" DESC, "created_at");

-- CreateIndex
CREATE INDEX "bids_bidder_user_id_created_at_idx" ON "bids"("bidder_user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "bids_listing_id_bidder_user_id_idempotency_key_key" ON "bids"("listing_id", "bidder_user_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "bids_id_listing_id_bidder_user_id_key" ON "bids"("id", "listing_id", "bidder_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_public_id_key" ON "orders"("public_id");

-- CreateIndex
CREATE INDEX "orders_buyer_user_id_status_idx" ON "orders"("buyer_user_id", "status");

-- CreateIndex
CREATE INDEX "orders_seller_user_id_status_idx" ON "orders"("seller_user_id", "status");

-- CreateIndex
CREATE INDEX "orders_status_contact_deadline_at_idx" ON "orders"("status", "contact_deadline_at");

-- CreateIndex
CREATE INDEX "orders_work_id_idx" ON "orders"("work_id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_source_bid_id_listing_id_buyer_user_id_key" ON "orders"("source_bid_id", "listing_id", "buyer_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_listing_id_buyer_user_id_idempotency_key_key" ON "orders"("listing_id", "buyer_user_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "order_reports_status_created_at_idx" ON "order_reports"("status", "created_at");

-- CreateIndex
CREATE INDEX "order_reports_order_id_idx" ON "order_reports"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "notification_outbox_dedupe_key_key" ON "notification_outbox"("dedupe_key");

-- CreateIndex
CREATE INDEX "notification_outbox_status_next_attempt_at_idx" ON "notification_outbox"("status", "next_attempt_at");

-- AddForeignKey
ALTER TABLE "listings" ADD CONSTRAINT "listings_work_id_fkey" FOREIGN KEY ("work_id") REFERENCES "works"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bids" ADD CONSTRAINT "bids_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bids" ADD CONSTRAINT "bids_bidder_user_id_fkey" FOREIGN KEY ("bidder_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_listing_id_work_id_fkey" FOREIGN KEY ("listing_id", "work_id") REFERENCES "listings"("id", "work_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_work_id_fkey" FOREIGN KEY ("work_id") REFERENCES "works"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_seller_user_id_fkey" FOREIGN KEY ("seller_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_buyer_user_id_fkey" FOREIGN KEY ("buyer_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_source_bid_id_listing_id_buyer_user_id_fkey" FOREIGN KEY ("source_bid_id", "listing_id", "buyer_user_id") REFERENCES "bids"("id", "listing_id", "bidder_user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_cover_asset_id_snapshot_work_id_fkey" FOREIGN KEY ("cover_asset_id_snapshot", "work_id") REFERENCES "media_assets"("id", "work_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "order_reports" ADD CONSTRAINT "order_reports_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_reports" ADD CONSTRAINT "order_reports_reporter_user_id_fkey" FOREIGN KEY ("reporter_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_reports" ADD CONSTRAINT "order_reports_resolved_by_id_fkey" FOREIGN KEY ("resolved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Одна активная продажа конкретной работы, независимо от типа лота.
CREATE UNIQUE INDEX "listings_one_active_per_work"
  ON "listings" ("work_id") WHERE "status" IN ('SCHEDULED', 'LIVE');

ALTER TABLE "listings"
  ADD CONSTRAINT "listings_amount_check" CHECK (
    "price_minor" BETWEEN 1 AND 100000000
    AND ("current_price_minor" IS NULL OR "current_price_minor" BETWEEN "price_minor" AND 100000000)
    AND "bid_count" >= 0
  ),
  ADD CONSTRAINT "listings_type_fields_check" CHECK (
    ("type" = 'FIXED' AND "ends_at" IS NULL AND "original_ends_at" IS NULL
        AND "step_rule_version" IS NULL AND "current_price_minor" IS NULL AND "bid_count" = 0)
    OR ("type" = 'AUCTION' AND "ends_at" IS NOT NULL AND "original_ends_at" IS NOT NULL
        AND "original_ends_at" > "starts_at" AND "ends_at" >= "original_ends_at"
        AND COALESCE(btrim("step_rule_version"), '') <> '' AND "current_price_minor" IS NOT NULL)
  ),
  ADD CONSTRAINT "listings_contact_window_check" CHECK ("contact_window_hours" IN (1, 6, 24, 48, 72)),
  ADD CONSTRAINT "listings_outcome_check" CHECK (
    ("status" = 'ENDED') = ("ended_at" IS NOT NULL)
    AND (
      ("status" = 'CANCELLED' AND "cancelled_at" IS NOT NULL AND "cancel_reason" IS NOT NULL)
      OR ("status" <> 'CANCELLED' AND "cancelled_at" IS NULL AND "cancel_reason" IS NULL)
    )
  );

ALTER TABLE "bids"
  ADD CONSTRAINT "bids_amount_check" CHECK ("amount_minor" BETWEEN 1 AND 100000000),
  ADD CONSTRAINT "bids_idempotency_key_check" CHECK (btrim("idempotency_key") <> ''),
  ADD CONSTRAINT "bids_void_check" CHECK (
    ("voided_at" IS NULL AND "void_reason" IS NULL)
    OR ("voided_at" IS NOT NULL AND "voided_at" >= "created_at"
        AND COALESCE(btrim("void_reason"), '') <> '')
  );

-- Защитить от двойной брони или повторной завершённой продажи одной работы.
CREATE UNIQUE INDEX "orders_one_sale_per_work"
  ON "orders" ("work_id") WHERE "status" IN ('ACTIVE', 'COMPLETED');

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_amount_check" CHECK ("amount_minor" BETWEEN 1 AND 100000000),
  ADD CONSTRAINT "orders_distinct_parties_check" CHECK ("buyer_user_id" <> "seller_user_id"),
  ADD CONSTRAINT "orders_contact_deadline_check" CHECK ("contact_deadline_at" > "activated_at"),
  ADD CONSTRAINT "orders_source_check" CHECK (
    ("source" = 'AUCTION_WIN' AND "source_bid_id" IS NOT NULL AND "idempotency_key" IS NULL)
    OR ("source" = 'FIXED_PURCHASE' AND "source_bid_id" IS NULL
        AND COALESCE(btrim("idempotency_key"), '') <> '')
  ),
  ADD CONSTRAINT "orders_outcome_check" CHECK (
    ("status" = 'ACTIVE' AND "completed_at" IS NULL AND "failed_at" IS NULL
        AND "fail_reason" IS NULL AND "fault_side" IS NULL)
    OR ("status" = 'COMPLETED' AND "completed_at" IS NOT NULL AND "completed_at" >= "activated_at"
        AND "failed_at" IS NULL AND "fail_reason" IS NULL AND "fault_side" IS NULL)
    OR ("status" = 'FAILED' AND "completed_at" IS NULL AND "failed_at" IS NOT NULL
        AND "failed_at" >= "activated_at" AND "fail_reason" IS NOT NULL)
  );

-- Один открытый спор по сделке от каждого участника.
CREATE UNIQUE INDEX "order_reports_one_open_per_participant"
  ON "order_reports" ("order_id", "reporter_user_id") WHERE "status" = 'OPEN';

ALTER TABLE "order_reports"
  ADD CONSTRAINT "order_reports_resolution_check" CHECK (
    ("status" = 'OPEN' AND "resolved_at" IS NULL AND "resolved_by_id" IS NULL AND "resolution_note" IS NULL)
    OR ("status" <> 'OPEN' AND "resolved_at" IS NOT NULL AND "resolved_by_id" IS NOT NULL
        AND "resolved_at" >= "created_at" AND COALESCE(btrim("resolution_note"), '') <> '')
  ),
  ADD CONSTRAINT "order_reports_reason_check" CHECK (btrim("reason") <> '');

ALTER TABLE "notification_outbox"
  ADD CONSTRAINT "notification_outbox_delivery_check" CHECK (
    "attempt_count" >= 0 AND ("status" = 'SENT') = ("sent_at" IS NOT NULL)
    AND jsonb_typeof("payload") = 'object'
  );

-- Документация физических объектов базы.
COMMENT ON TYPE "ListingType" IS 'Способ продажи работы. FIXED — Продажа по фиксированной цене.; AUCTION — Продажа через ставки.';
COMMENT ON TYPE "ListingStatus" IS 'Состояние торгового лота. SCHEDULED — Запланирован.; LIVE — Активен.; ENDED — Завершён.; CANCELLED — Отменён.';
COMMENT ON TYPE "ListingCancelReason" IS 'Причина досрочного снятия лота. AUTHOR_WITHDREW — Снят автором.; ADMIN_REMOVED — Снят администратором.';
COMMENT ON TYPE "Currency" IS 'Валюты прямой сделки; суммы в целых минимальных единицах. BYN — Белорусский рубль.; RUB — Российский рубль.';
COMMENT ON TYPE "OrderSource" IS 'Основание образования сделки. AUCTION_WIN — Победившая ставка.; FIXED_PURCHASE — Покупка по фиксированной цене.';
COMMENT ON TYPE "OrderStatus" IS 'Состояние прямой сделки без платежей площадки. ACTIVE — Бронь и передача контактов.; COMPLETED — Стороны завершили сделку.; FAILED — Сделка не состоялась.';
COMMENT ON TYPE "OrderFailReason" IS 'Причина, по которой сделка не состоялась. BUYER_REFUSED — Покупатель отказался.; BUYER_NO_CONTACT — Покупатель не вышел на связь.; BUYER_INVALID_CONTACTS — Контакты покупателя некорректны.; SELLER_REFUSED — Автор отказался.; ADMIN_CANCELLED — Отмена администратором.';
COMMENT ON TYPE "FaultSide" IS 'Результат ручного разбора ответственности. BUYER — Ответственность покупателя.; SELLER — Ответственность автора.; NONE — Ответственность стороны не назначена.';
COMMENT ON TYPE "OrderReportStatus" IS 'Состояние ручного обращения по сделке. OPEN — Ожидает разбора.; UPHELD — Обращение признано обоснованным.; REJECTED — Обращение отклонено.';
COMMENT ON TYPE "NotificationOutboxStatus" IS 'Состояние зарезервированной очереди писем. PENDING — Ожидает доставки.; SENT — Доставлено транспортом.; FAILED — Доставка не выполнена.';
COMMENT ON TABLE "listings" IS 'Выставление работы на прямую продажу или аукцион с фиксированными условиями.';
COMMENT ON COLUMN "listings"."id" IS 'Идентификатор лота.';
COMMENT ON COLUMN "listings"."work_id" IS 'Работа, выставленная на продажу.';
COMMENT ON COLUMN "listings"."type" IS 'Способ продажи.';
COMMENT ON COLUMN "listings"."status" IS 'Состояние лота.';
COMMENT ON COLUMN "listings"."currency" IS 'Валюта лота.';
COMMENT ON COLUMN "listings"."price_minor" IS 'Фиксированная цена или начальная цена аукциона в минимальных единицах.';
COMMENT ON COLUMN "listings"."starts_at" IS 'Фактическое начало продажи или аукциона.';
COMMENT ON COLUMN "listings"."ends_at" IS 'Текущий срок закрытия аукциона; null для фиксированной продажи.';
COMMENT ON COLUMN "listings"."original_ends_at" IS 'Исходный срок закрытия до продлений; null для фиксированной продажи.';
COMMENT ON COLUMN "listings"."ended_at" IS 'Момент фактического завершения лота.';
COMMENT ON COLUMN "listings"."cancelled_at" IS 'Момент отмены лота.';
COMMENT ON COLUMN "listings"."cancel_reason" IS 'Причина отмены лота.';
COMMENT ON COLUMN "listings"."contact_window_hours" IS 'Сколько часов даётся сторонам на контакт после образования сделки.';
COMMENT ON COLUMN "listings"."step_rule_version" IS 'Код неизменяемой версии правил шага и завершения аукциона.';
COMMENT ON COLUMN "listings"."current_price_minor" IS 'Проекция текущей цены аукциона; исходная цена до первой действующей ставки.';
COMMENT ON COLUMN "listings"."bid_count" IS 'Проекция количества действующих ставок; меняется транзакционно со ставками.';
COMMENT ON COLUMN "listings"."created_at" IS 'Момент создания лота.';
COMMENT ON TABLE "bids" IS 'Неизменяемый факт ставки, включая последующее аннулирование.';
COMMENT ON COLUMN "bids"."id" IS 'Идентификатор ставки.';
COMMENT ON COLUMN "bids"."listing_id" IS 'Аукционный лот, к которому относится ставка.';
COMMENT ON COLUMN "bids"."bidder_user_id" IS 'Аккаунт участника аукциона.';
COMMENT ON COLUMN "bids"."amount_minor" IS 'Сумма ставки в минимальных единицах валюты лота.';
COMMENT ON COLUMN "bids"."idempotency_key" IS 'Идемпотентный ключ запроса участника.';
COMMENT ON COLUMN "bids"."created_at" IS 'Момент приёма ставки по времени базы.';
COMMENT ON COLUMN "bids"."voided_at" IS 'Момент аннулирования без удаления первоначальной ставки.';
COMMENT ON COLUMN "bids"."void_reason" IS 'Причина аннулирования ставки.';
COMMENT ON TABLE "orders" IS 'Результат торговли: бронь и неизменяемый снимок условий прямой сделки.';
COMMENT ON COLUMN "orders"."id" IS 'Идентификатор сделки.';
COMMENT ON COLUMN "orders"."public_id" IS 'Публичный идентификатор карточки сделки; доступ требует авторизации.';
COMMENT ON COLUMN "orders"."deal_code" IS 'Код подтверждения сделки для сторон, не секрет входа.';
COMMENT ON COLUMN "orders"."listing_id" IS 'Лот, из которого возникла сделка.';
COMMENT ON COLUMN "orders"."work_id" IS 'Работа лота; используется также для защиты от повторной продажи.';
COMMENT ON COLUMN "orders"."seller_user_id" IS 'Аккаунт автора на момент образования сделки.';
COMMENT ON COLUMN "orders"."buyer_user_id" IS 'Аккаунт победителя или покупателя.';
COMMENT ON COLUMN "orders"."source" IS 'Основание образования сделки.';
COMMENT ON COLUMN "orders"."source_bid_id" IS 'Победившая ставка; null для фиксированной покупки.';
COMMENT ON COLUMN "orders"."currency" IS 'Валюта сделки на момент образования.';
COMMENT ON COLUMN "orders"."amount_minor" IS 'Зафиксированная сумма сделки в минимальных единицах.';
COMMENT ON COLUMN "orders"."status" IS 'Состояние прямой сделки.';
COMMENT ON COLUMN "orders"."activated_at" IS 'Момент брони и открытия разрешённого контакта.';
COMMENT ON COLUMN "orders"."contact_deadline_at" IS 'До какого момента стороны должны связаться по правилам лота.';
COMMENT ON COLUMN "orders"."completed_at" IS 'Момент подтверждения завершения сделки.';
COMMENT ON COLUMN "orders"."failed_at" IS 'Момент признания сделки несостоявшейся.';
COMMENT ON COLUMN "orders"."fail_reason" IS 'Причина несостоявшейся сделки.';
COMMENT ON COLUMN "orders"."fault_side" IS 'Определённая вручную сторона ответственности.';
COMMENT ON COLUMN "orders"."buyer_comment" IS 'Комментарий покупателя при образовании сделки.';
COMMENT ON COLUMN "orders"."seller_note" IS 'Приватная заметка автора.';
COMMENT ON COLUMN "orders"."idempotency_key" IS 'Идемпотентный ключ фиксированной покупки; для аукциона достаточно sourceBidId.';
COMMENT ON COLUMN "orders"."work_title_snapshot" IS 'Заголовок работы на момент образования сделки.';
COMMENT ON COLUMN "orders"."work_public_id_snapshot" IS 'Публичный идентификатор работы на момент сделки.';
COMMENT ON COLUMN "orders"."seller_name_snapshot" IS 'Имя автора на момент образования сделки.';
COMMENT ON COLUMN "orders"."cover_asset_id_snapshot" IS 'Зафиксированная обложка именно этой работы.';
COMMENT ON COLUMN "orders"."created_at" IS 'Момент создания сделки.';
COMMENT ON COLUMN "orders"."updated_at" IS 'Момент последнего изменения через Prisma.';
COMMENT ON TABLE "order_reports" IS 'Приватное обращение участника по прямой сделке для ручного разбора.';
COMMENT ON COLUMN "order_reports"."id" IS 'Идентификатор обращения.';
COMMENT ON COLUMN "order_reports"."order_id" IS 'Сделка, по которой подано обращение.';
COMMENT ON COLUMN "order_reports"."reporter_user_id" IS 'Пользователь, подавший обращение.';
COMMENT ON COLUMN "order_reports"."reason" IS 'Код или краткая причина обращения.';
COMMENT ON COLUMN "order_reports"."text" IS 'Приватный текст обращения.';
COMMENT ON COLUMN "order_reports"."status" IS 'Состояние ручного рассмотрения обращения.';
COMMENT ON COLUMN "order_reports"."resolution_note" IS 'Обоснование принятого решения.';
COMMENT ON COLUMN "order_reports"."resolved_by_id" IS 'Пользователь, принявший решение.';
COMMENT ON COLUMN "order_reports"."resolved_at" IS 'Момент разрешения обращения.';
COMMENT ON COLUMN "order_reports"."created_at" IS 'Момент подачи обращения.';
COMMENT ON TABLE "notification_outbox" IS 'Резерв для надёжной доставки торговых писем; не запускает рассылку сам по себе.';
COMMENT ON COLUMN "notification_outbox"."id" IS 'Идентификатор сообщения.';
COMMENT ON COLUMN "notification_outbox"."user_id" IS 'Аккаунт получателя.';
COMMENT ON COLUMN "notification_outbox"."kind" IS 'Код разрешённого вида сообщения.';
COMMENT ON COLUMN "notification_outbox"."dedupe_key" IS 'Стабильный ключ идемпотентности постановки сообщения.';
COMMENT ON COLUMN "notification_outbox"."payload" IS 'Минимальные данные конкретного события, валидируемые контрактом доставки.';
COMMENT ON COLUMN "notification_outbox"."status" IS 'Состояние доставки.';
COMMENT ON COLUMN "notification_outbox"."attempt_count" IS 'Число фактических попыток доставки.';
COMMENT ON COLUMN "notification_outbox"."next_attempt_at" IS 'Момент возможной следующей попытки доставки.';
COMMENT ON COLUMN "notification_outbox"."sent_at" IS 'Момент подтверждённой доставки транспортом.';
COMMENT ON COLUMN "notification_outbox"."created_at" IS 'Момент постановки сообщения.';

COMMIT;
