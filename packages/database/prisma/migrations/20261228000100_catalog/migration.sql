BEGIN;

-- Расширение общее для БД, а тестовые схемы создаются/удаляются параллельно.
-- Устанавливаем в стабильную public; отдельный lock защищает IF NOT EXISTS от гонки.
SELECT pg_advisory_xact_lock(hashtext('bidplace:baseline:pg_trgm:v1'));
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname = 'pg_trgm' AND n.nspname = 'public'
  ) THEN
    RAISE EXCEPTION 'Bidplace baseline requires pg_trgm in public schema';
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "AuthorStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "WorkStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'ARCHIVED');

-- CreateTable
CREATE TABLE "authors" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "full_name" VARCHAR(160),
    "country" VARCHAR(80),
    "city" VARCHAR(160),
    "bio" TEXT,
    "discipline" VARCHAR(160),
    "website_url" VARCHAR(255),
    "telegram_url" VARCHAR(255),
    "instagram_url" VARCHAR(255),
    "public_email" VARCHAR(254),
    "show_contacts_to_buyer" BOOLEAN NOT NULL DEFAULT true,
    "status" "AuthorStatus" NOT NULL DEFAULT 'DRAFT',
    "content_version" INTEGER NOT NULL DEFAULT 0,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "authors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "slug" VARCHAR(120) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "works" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "public_id" VARCHAR(16) NOT NULL,
    "author_id" UUID NOT NULL,
    "category_id" UUID,
    "title" VARCHAR(200),
    "description" TEXT,
    "provenance" TEXT,
    "condition" VARCHAR(120),
    "materials" TEXT,
    "technique" TEXT,
    "dimensions" VARCHAR(240),
    "edition_note" VARCHAR(240),
    "year" INTEGER,
    "transfer_info" TEXT,
    "status" "WorkStatus" NOT NULL DEFAULT 'DRAFT',
    "content_version" INTEGER NOT NULL DEFAULT 0,
    "published_at" TIMESTAMPTZ(3),
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "works_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "authors_user_id_key" ON "authors"("user_id");

-- CreateIndex
CREATE INDEX "authors_status_published_idx" ON "authors"("status", "published_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "authors_full_name_trgm_idx" ON "authors" USING GIN ("full_name" public.gin_trgm_ops);

-- CreateIndex
CREATE UNIQUE INDEX "categories_slug_key" ON "categories"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "works_public_id_key" ON "works"("public_id");

-- CreateIndex
CREATE INDEX "works_author_status_published_idx" ON "works"("author_id", "status", "published_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "works_category_status_published_idx" ON "works"("category_id", "status", "published_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "works_status_published_idx" ON "works"("status", "published_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "works_title_trgm_idx" ON "works" USING GIN ("title" public.gin_trgm_ops);

-- CreateIndex
CREATE UNIQUE INDEX "works_id_author_id_key" ON "works"("id", "author_id");

-- AddForeignKey
ALTER TABLE "authors" ADD CONSTRAINT "authors_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "works" ADD CONSTRAINT "works_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "authors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "works" ADD CONSTRAINT "works_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Публикация требует минимального содержания; права, фото и модерация проверяются транзакционно.
ALTER TABLE "authors"
  ADD CONSTRAINT "authors_content_version_check" CHECK ("content_version" >= 0),
  ADD CONSTRAINT "authors_approved_fields_check" CHECK (
    "status" <> 'APPROVED'
    OR ("published_at" IS NOT NULL AND COALESCE(btrim("full_name"), '') <> ''
        AND COALESCE(btrim("country"), '') <> '')
  );

ALTER TABLE "categories"
  ADD CONSTRAINT "categories_nonempty_check" CHECK (
    btrim("slug") <> '' AND btrim("name") <> ''
  );

ALTER TABLE "works"
  ADD CONSTRAINT "works_content_version_check" CHECK ("content_version" >= 0),
  ADD CONSTRAINT "works_approved_fields_check" CHECK (
    "status" <> 'APPROVED'
    OR ("published_at" IS NOT NULL AND "category_id" IS NOT NULL
        AND COALESCE(btrim("title"), '') <> '')
  ),
  ADD CONSTRAINT "works_deleted_visibility_check" CHECK (
    "deleted_at" IS NULL OR "status" = 'ARCHIVED'
  );

-- Единственный плоский каталог из существующего STARTER_CATEGORIES.
-- Другие значения могут появляться только осознанной небольшой seed-миграцией.
INSERT INTO "categories" ("slug", "name") VALUES
  ('painting', 'Живопись'),
  ('drawing', 'Графика и рисунок'),
  ('printmaking', 'Печатная графика'),
  ('photography', 'Фотография'),
  ('sculpture', 'Скульптура'),
  ('installation', 'Арт-объекты и инсталляции'),
  ('collage', 'Коллаж и смешанная техника'),
  ('ceramics', 'Керамика'),
  ('textile', 'Текстильное искусство'),
  ('jewelry', 'Украшения и бижутерия'),
  ('clothing', 'Одежда'),
  ('bags', 'Сумки и аксессуары'),
  ('toys', 'Игрушки и куклы'),
  ('furniture', 'Мебель'),
  ('interior', 'Предметы интерьера'),
  ('tableware', 'Посуда и сервировка'),
  ('decorative', 'Декоративно-прикладное искусство'),
  ('other', 'Другое');

-- Документация физических объектов базы.
COMMENT ON TYPE "AuthorStatus" IS 'Единственное состояние анкеты автора; причина решения хранится в аудите. DRAFT — Не опубликованный черновик.; PENDING_REVIEW — Ожидает ручной модерации.; APPROVED — Профиль одобрен.; SUSPENDED — Право автора на публикацию и продажу приостановлено.';
COMMENT ON TYPE "WorkStatus" IS 'Публикация работы без параллельных редакций. DRAFT — Черновик.; PENDING_REVIEW — Ожидает модерации.; APPROVED — Одобрена для публичного показа.; ARCHIVED — Скрыта или снята с публикации.';
COMMENT ON TABLE "authors" IS 'Публичный профиль одобренного или будущего автора: один на пользователя.';
COMMENT ON COLUMN "authors"."id" IS 'Идентификатор авторского профиля.';
COMMENT ON COLUMN "authors"."user_id" IS 'Аккаунт, владеющий профилем.';
COMMENT ON COLUMN "authors"."full_name" IS 'Полное имя автора; обязательно для одобрения.';
COMMENT ON COLUMN "authors"."country" IS 'Страна автора; обязательна для одобрения.';
COMMENT ON COLUMN "authors"."city" IS 'Город автора.';
COMMENT ON COLUMN "authors"."bio" IS 'Краткое публичное описание автора.';
COMMENT ON COLUMN "authors"."discipline" IS 'Направление творчества в свободной форме.';
COMMENT ON COLUMN "authors"."website_url" IS 'Публичный сайт автора.';
COMMENT ON COLUMN "authors"."telegram_url" IS 'Опубликованная автором ссылка на Telegram.';
COMMENT ON COLUMN "authors"."instagram_url" IS 'Опубликованная автором ссылка на Instagram.';
COMMENT ON COLUMN "authors"."public_email" IS 'Явно опубликованный контактный email.';
COMMENT ON COLUMN "authors"."show_contacts_to_buyer" IS 'Показывать ли приватные контакты покупателю после образования сделки.';
COMMENT ON COLUMN "authors"."status" IS 'Состояние модерации профиля.';
COMMENT ON COLUMN "authors"."content_version" IS 'Монотонная версия содержимого и модерации для optimistic CAS.';
COMMENT ON COLUMN "authors"."published_at" IS 'Момент последнего одобрения публикации.';
COMMENT ON COLUMN "authors"."created_at" IS 'Момент создания анкеты.';
COMMENT ON COLUMN "authors"."updated_at" IS 'Момент последнего изменения через Prisma.';
COMMENT ON TABLE "categories" IS 'Плоский каталог фиксированных категорий работ без предложений и терминов.';
COMMENT ON COLUMN "categories"."id" IS 'Идентификатор категории.';
COMMENT ON COLUMN "categories"."slug" IS 'Стабильный уникальный код категории.';
COMMENT ON COLUMN "categories"."name" IS 'Название для отображения.';
COMMENT ON COLUMN "categories"."active" IS 'Разрешено ли выбирать категорию для новых работ.';
COMMENT ON TABLE "works" IS 'Работа автора с одной текущей версией содержания, независимая от продажи.';
COMMENT ON COLUMN "works"."id" IS 'Устойчивый внутренний идентификатор работы.';
COMMENT ON COLUMN "works"."public_id" IS 'Стабильный идентификатор публичной страницы.';
COMMENT ON COLUMN "works"."author_id" IS 'Автор, которому принадлежит работа.';
COMMENT ON COLUMN "works"."category_id" IS 'Категория; может отсутствовать в черновике.';
COMMENT ON COLUMN "works"."title" IS 'Заголовок работы; обязательно для одобрения.';
COMMENT ON COLUMN "works"."description" IS 'Описание работы в свободной форме.';
COMMENT ON COLUMN "works"."provenance" IS 'Происхождение и авторство работы.';
COMMENT ON COLUMN "works"."condition" IS 'Состояние предмета.';
COMMENT ON COLUMN "works"."materials" IS 'Материалы без отдельного справочника.';
COMMENT ON COLUMN "works"."technique" IS 'Техника без отдельного справочника.';
COMMENT ON COLUMN "works"."dimensions" IS 'Размеры в форме описания.';
COMMENT ON COLUMN "works"."edition_note" IS 'Уникальность или тираж предмета как факт авторской работы, без модели остатков.';
COMMENT ON COLUMN "works"."year" IS 'Год создания, если известен.';
COMMENT ON COLUMN "works"."transfer_info" IS 'Условия передачи или доставки предмета.';
COMMENT ON COLUMN "works"."status" IS 'Состояние публикации и модерации.';
COMMENT ON COLUMN "works"."content_version" IS 'Монотонная версия содержимого, истории, галереи и модерации для optimistic CAS.';
COMMENT ON COLUMN "works"."published_at" IS 'Момент последнего одобрения публикации.';
COMMENT ON COLUMN "works"."deleted_at" IS 'Момент мягкого удаления; исторические связи сохраняются.';
COMMENT ON COLUMN "works"."created_at" IS 'Момент создания.';
COMMENT ON COLUMN "works"."updated_at" IS 'Момент последнего изменения через Prisma.';

COMMIT;
