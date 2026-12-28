BEGIN;

-- CreateEnum
CREATE TYPE "MediaKind" AS ENUM ('AVATAR', 'WORK_PHOTO', 'STORY_PHOTO');

-- CreateEnum
CREATE TYPE "WorkStoryBlockType" AS ENUM ('HEADING', 'PARAGRAPH', 'IMAGE');

-- CreateEnum
CREATE TYPE "MediaAssetState" AS ENUM ('STAGING', 'READY', 'FAILED', 'RETIRED');

-- CreateEnum
CREATE TYPE "MediaVariant" AS ENUM ('SOURCE', 'PREVIEW', 'FULL');

-- CreateEnum
CREATE TYPE "MediaTier" AS ENUM ('PRIVATE', 'PUBLIC');

-- CreateEnum
CREATE TYPE "MediaObjectState" AS ENUM ('PLANNED', 'READY', 'DELETE_PENDING', 'DELETED');

-- CreateEnum
CREATE TYPE "MediaJobAction" AS ENUM ('PREPARE', 'PUBLISH', 'REVOKE', 'CLEANUP');

-- CreateEnum
CREATE TYPE "MediaJobState" AS ENUM ('PENDING', 'RUNNING', 'FAILED', 'DONE');

-- CreateTable
CREATE TABLE "media_assets" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "author_id" UUID NOT NULL,
    "work_id" UUID,
    "kind" "MediaKind" NOT NULL,
    "position" INTEGER,
    "state" "MediaAssetState" NOT NULL DEFAULT 'STAGING',
    "generation" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_story_blocks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "work_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "type" "WorkStoryBlockType" NOT NULL,
    "text" TEXT,
    "media_asset_id" UUID,
    "alt_text" VARCHAR(300),

    CONSTRAINT "work_story_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_objects" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "asset_id" UUID NOT NULL,
    "variant" "MediaVariant" NOT NULL,
    "tier" "MediaTier" NOT NULL,
    "pipeline_version" VARCHAR(16) NOT NULL,
    "publication_generation" INTEGER NOT NULL DEFAULT 0,
    "object_key" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "byte_length" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "public_url" VARCHAR(1024),
    "state" "MediaObjectState" NOT NULL DEFAULT 'PLANNED',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_objects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_jobs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "object_id" UUID NOT NULL,
    "action" "MediaJobAction" NOT NULL,
    "generation" INTEGER NOT NULL,
    "dedupe_key" VARCHAR(255) NOT NULL,
    "input_checksum" CHAR(64),
    "state" "MediaJobState" NOT NULL DEFAULT 'PENDING',
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lease_token" UUID,
    "lease_until" TIMESTAMPTZ(3),
    "error_code" VARCHAR(100),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "media_assets_author_id_kind_state_idx" ON "media_assets"("author_id", "kind", "state");

-- CreateIndex
CREATE INDEX "media_assets_work_id_state_position_idx" ON "media_assets"("work_id", "state", "position");

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_id_work_id_key" ON "media_assets"("id", "work_id");

-- CreateIndex
CREATE INDEX "work_story_blocks_media_asset_id_idx" ON "work_story_blocks"("media_asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "work_story_blocks_work_id_position_key" ON "work_story_blocks"("work_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "media_objects_tier_object_key_key" ON "media_objects"("tier", "object_key");

-- CreateIndex
CREATE UNIQUE INDEX "media_objects_asset_variant_generation_key" ON "media_objects"("asset_id", "variant", "tier", "pipeline_version", "publication_generation");

-- CreateIndex
CREATE UNIQUE INDEX "media_jobs_dedupe_key_key" ON "media_jobs"("dedupe_key");

-- CreateIndex
CREATE INDEX "media_jobs_state_next_attempt_at_idx" ON "media_jobs"("state", "next_attempt_at");

-- CreateIndex
CREATE UNIQUE INDEX "media_jobs_object_id_action_generation_key" ON "media_jobs"("object_id", "action", "generation");

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "authors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_work_id_author_id_fkey" FOREIGN KEY ("work_id", "author_id") REFERENCES "works"("id", "author_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "work_story_blocks" ADD CONSTRAINT "work_story_blocks_work_id_fkey" FOREIGN KEY ("work_id") REFERENCES "works"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_story_blocks" ADD CONSTRAINT "work_story_blocks_media_asset_id_work_id_fkey" FOREIGN KEY ("media_asset_id", "work_id") REFERENCES "media_assets"("id", "work_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "media_objects" ADD CONSTRAINT "media_objects_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_jobs" ADD CONSTRAINT "media_jobs_object_id_fkey" FOREIGN KEY ("object_id") REFERENCES "media_objects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Один готовый аватар автора и одно готовое изображение на позицию работы.
-- STAGING может сосуществовать с READY до атомарной замены.
ALTER TABLE "media_assets"
  ADD CONSTRAINT "media_assets_kind_check" CHECK (
    ("kind" = 'AVATAR' AND "work_id" IS NULL AND "position" IS NULL)
    OR ("kind" = 'WORK_PHOTO' AND "work_id" IS NOT NULL
        AND "position" IS NOT NULL AND "position" >= 0)
    OR ("kind" = 'STORY_PHOTO' AND "work_id" IS NOT NULL AND "position" IS NULL)
  ),
  ADD CONSTRAINT "media_assets_generation_check" CHECK ("generation" >= 0);

CREATE UNIQUE INDEX "media_assets_ready_avatar_unique"
  ON "media_assets" ("author_id") WHERE "kind" = 'AVATAR' AND "state" = 'READY';
CREATE UNIQUE INDEX "media_assets_ready_position_unique"
  ON "media_assets" ("work_id", "position") WHERE "kind" = 'WORK_PHOTO' AND "state" = 'READY';

-- Приватные файлы не имеют публичного URL, SOURCE никогда не публичен.
ALTER TABLE "media_objects"
  ADD CONSTRAINT "media_objects_publication_generation_check" CHECK (
    "publication_generation" >= 0 AND ("tier" <> 'PRIVATE' OR "publication_generation" = 0)
  ),
  ADD CONSTRAINT "media_objects_access_check" CHECK (
    ("tier" = 'PRIVATE' AND "public_url" IS NULL)
    OR ("tier" = 'PUBLIC' AND "variant" <> 'SOURCE'
        AND ("state" <> 'READY' OR COALESCE(btrim("public_url"), '') <> ''))
  ),
  ADD CONSTRAINT "media_objects_source_check" CHECK ("variant" <> 'SOURCE' OR "tier" = 'PRIVATE'),
  ADD CONSTRAINT "media_objects_metadata_check" CHECK (
    "byte_length" > 0 AND "width" > 0 AND "height" > 0
    AND btrim("object_key") <> '' AND "sha256" ~ '^[0-9a-f]{64}$'
  );

ALTER TABLE "media_jobs"
  ADD CONSTRAINT "media_jobs_input_checksum_check" CHECK (
    "input_checksum" IS NULL OR ("action" = 'PREPARE' AND "input_checksum" ~ '^[0-9a-f]{64}$')
  ),
  ADD CONSTRAINT "media_jobs_attempts_check" CHECK ("attempt_count" >= 0 AND "generation" >= 0),
  ADD CONSTRAINT "media_jobs_lease_check" CHECK (
    ("state" = 'RUNNING' AND "lease_token" IS NOT NULL AND "lease_until" IS NOT NULL)
    OR ("state" <> 'RUNNING' AND "lease_token" IS NULL AND "lease_until" IS NULL)
  );

-- Единая текущая история: ровно один вид контента в позиции.
-- Готовность/вид и принадлежность фото дополнительно проверяет сервис.
ALTER TABLE "work_story_blocks"
  ADD CONSTRAINT "work_story_blocks_position_check" CHECK ("position" >= 0),
  ADD CONSTRAINT "work_story_blocks_shape_check" CHECK (
    ("type" = 'HEADING' AND "text" IS NOT NULL AND char_length(btrim("text")) BETWEEN 1 AND 200
      AND "media_asset_id" IS NULL AND "alt_text" IS NULL)
    OR ("type" = 'PARAGRAPH' AND "text" IS NOT NULL AND char_length(btrim("text")) BETWEEN 1 AND 5000
      AND "media_asset_id" IS NULL AND "alt_text" IS NULL)
    OR ("type" = 'IMAGE' AND "text" IS NULL AND "media_asset_id" IS NOT NULL
      AND ("alt_text" IS NULL OR btrim("alt_text") <> ''))
  );

-- Документация физических объектов базы.
COMMENT ON TYPE "MediaKind" IS 'Назначение изображения. AVATAR — Фото профиля автора.; WORK_PHOTO — Фото галереи работы.; STORY_PHOTO — Изображение истории создания работы; порядок задаёт блок истории.';
COMMENT ON TYPE "WorkStoryBlockType" IS 'Вид упорядоченного блока истории создания работы. HEADING — Краткий заголовок.; PARAGRAPH — Абзац текста.; IMAGE — Фото создания работы.';
COMMENT ON TYPE "MediaAssetState" IS 'Готовность логического изображения. STAGING — Подготавливается.; READY — Готово для использования.; FAILED — Подготовка завершилась ошибкой.; RETIRED — Убрано из действующей галереи; ссылки сделки могут сохраняться.';
COMMENT ON TYPE "MediaVariant" IS 'Назначение физического варианта изображения. SOURCE — Закрытый оригинал.; PREVIEW — Облегчённая производная.; FULL — Полноразмерная производная.';
COMMENT ON TYPE "MediaTier" IS 'Уровень доступа объекта хранилища. PRIVATE — Приватное хранилище.; PUBLIC — Публичная производная.';
COMMENT ON TYPE "MediaObjectState" IS 'Состояние физического объекта. PLANNED — Объект только запланирован.; READY — Объект записан и готов.; DELETE_PENDING — Требуется удаление.; DELETED — Удаление подтверждено.';
COMMENT ON TYPE "MediaJobAction" IS 'Конкретная операция над объектом хранилища. PREPARE — Подготовить объект.; PUBLISH — Опубликовать производную.; REVOKE — Отозвать публикацию.; CLEANUP — Удалить ненужный объект.';
COMMENT ON TYPE "MediaJobState" IS 'Жизненный цикл повторяемой операции над медиа. PENDING — Ожидает выполнения.; RUNNING — Исполняется с ограниченной арендой.; FAILED — Остановлена после ошибки.; DONE — Выполнена.';
COMMENT ON TABLE "media_assets" IS 'Логическое изображение автора или его работы; физические файлы отдельно.';
COMMENT ON COLUMN "media_assets"."id" IS 'Устойчивый идентификатор логического изображения.';
COMMENT ON COLUMN "media_assets"."author_id" IS 'Автор-владелец, из которого определяется аккаунт и доступ.';
COMMENT ON COLUMN "media_assets"."work_id" IS 'Работа для фото галереи или истории; null для аватара.';
COMMENT ON COLUMN "media_assets"."kind" IS 'Назначение изображения.';
COMMENT ON COLUMN "media_assets"."position" IS 'Порядок фото галереи; null для аватара и фото истории.';
COMMENT ON COLUMN "media_assets"."state" IS 'Готовность и принадлежность действующему набору изображений.';
COMMENT ON COLUMN "media_assets"."generation" IS 'Поколение желаемого состояния публикации; защищает от устаревших задач.';
COMMENT ON COLUMN "media_assets"."created_at" IS 'Момент создания логического изображения.';
COMMENT ON COLUMN "media_assets"."updated_at" IS 'Момент последнего изменения через Prisma.';
COMMENT ON TABLE "media_objects" IS 'Физический вариант логического изображения в приватном или публичном хранилище.';
COMMENT ON COLUMN "media_objects"."id" IS 'Идентификатор физического объекта.';
COMMENT ON COLUMN "media_objects"."asset_id" IS 'Логическое изображение, которому принадлежит объект.';
COMMENT ON COLUMN "media_objects"."variant" IS 'Назначение варианта.';
COMMENT ON COLUMN "media_objects"."tier" IS 'Уровень доступа хранилища.';
COMMENT ON COLUMN "media_objects"."pipeline_version" IS 'Версия обработки; различает предыдущее и новое представление.';
COMMENT ON COLUMN "media_objects"."publication_generation" IS 'Поколение публичной копии; для приватного объекта всегда 0.';
COMMENT ON COLUMN "media_objects"."object_key" IS 'Ключ объекта в соответствующем хранилище.';
COMMENT ON COLUMN "media_objects"."mime_type" IS 'MIME-тип изображения.';
COMMENT ON COLUMN "media_objects"."byte_length" IS 'Точный размер объекта в байтах.';
COMMENT ON COLUMN "media_objects"."sha256" IS 'Контрольная сумма SHA-256 в шестнадцатеричном виде.';
COMMENT ON COLUMN "media_objects"."width" IS 'Ширина изображения в пикселях.';
COMMENT ON COLUMN "media_objects"."height" IS 'Высота изображения в пикселях.';
COMMENT ON COLUMN "media_objects"."public_url" IS 'Публичный URL только для публичной производной.';
COMMENT ON COLUMN "media_objects"."state" IS 'Состояние физического объекта.';
COMMENT ON COLUMN "media_objects"."created_at" IS 'Момент создания записи.';
COMMENT ON COLUMN "media_objects"."updated_at" IS 'Момент последнего изменения через Prisma.';
COMMENT ON TABLE "media_jobs" IS 'Повторяемая операция над одним объектом хранилища, согласованная с публикацией.';
COMMENT ON COLUMN "media_jobs"."id" IS 'Идентификатор задания.';
COMMENT ON COLUMN "media_jobs"."object_id" IS 'Точный объект, над которым выполняется операция.';
COMMENT ON COLUMN "media_jobs"."action" IS 'Вид операции.';
COMMENT ON COLUMN "media_jobs"."generation" IS 'Ожидаемое поколение логического изображения.';
COMMENT ON COLUMN "media_jobs"."dedupe_key" IS 'Идемпотентный ключ конкретной операции.';
COMMENT ON COLUMN "media_jobs"."input_checksum" IS 'Хеш исходного upload для PREPARE SOURCE; защищает точный повтор запроса.';
COMMENT ON COLUMN "media_jobs"."state" IS 'Состояние выполнения.';
COMMENT ON COLUMN "media_jobs"."attempt_count" IS 'Число попыток выполнения.';
COMMENT ON COLUMN "media_jobs"."next_attempt_at" IS 'Момент, не ранее которого задача может быть взята повторно.';
COMMENT ON COLUMN "media_jobs"."lease_token" IS 'Идентификатор текущего владельца аренды задания.';
COMMENT ON COLUMN "media_jobs"."lease_until" IS 'Момент окончания аренды.';
COMMENT ON COLUMN "media_jobs"."error_code" IS 'Безопасный код последней ошибки без секретов.';
COMMENT ON COLUMN "media_jobs"."created_at" IS 'Момент постановки задания.';
COMMENT ON COLUMN "media_jobs"."updated_at" IS 'Момент последнего изменения через Prisma.';
COMMENT ON TABLE "work_story_blocks" IS 'Единственная текущая упорядоченная история создания работы без отдельных ревизий.';
COMMENT ON COLUMN "work_story_blocks"."id" IS 'Стабильный идентификатор блока.';
COMMENT ON COLUMN "work_story_blocks"."work_id" IS 'Работа, которой принадлежит блок истории.';
COMMENT ON COLUMN "work_story_blocks"."position" IS 'Порядок блока в истории.';
COMMENT ON COLUMN "work_story_blocks"."type" IS 'Вид блока: заголовок, абзац или изображение.';
COMMENT ON COLUMN "work_story_blocks"."text" IS 'Текст заголовка или абзаца; null у изображения.';
COMMENT ON COLUMN "work_story_blocks"."media_asset_id" IS 'Фото той же работы; null у текстового блока.';
COMMENT ON COLUMN "work_story_blocks"."alt_text" IS 'Альтернативный текст изображения для доступности.';

COMMIT;
