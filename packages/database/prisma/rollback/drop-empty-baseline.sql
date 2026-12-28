-- Откат только НОВОГО baseline. Не восстанавливает старую схему.
-- Исполнять psql -v confirm_empty_baseline=1 только на отдельной пустой тестовой БД.
\set ON_ERROR_STOP on
\if :{?confirm_empty_baseline}
\else
  \echo 'Set -v confirm_empty_baseline=1 explicitly for an empty disposable baseline.'
  DO $$ BEGIN RAISE EXCEPTION 'Rollback not confirmed'; END $$;
\endif
\if :confirm_empty_baseline
\else
  \echo 'Rollback requires explicit true confirm_empty_baseline.'
  DO $$ BEGIN RAISE EXCEPTION 'Rollback not confirmed'; END $$;
\endif

BEGIN;
DO $$
DECLARE
  expected text[] := ARRAY['audit_events', 'auth_challenges', 'auth_sessions', 'authors', 'bids', 'categories', 'external_identities', 'legal_acceptances', 'listings', 'media_assets', 'media_jobs', 'media_objects', 'notification_outbox', 'order_reports', 'orders', 'rate_limit_counters', 'system_heartbeats', 'users', 'work_story_blocks', 'works'];
  found text[];
  table_name text;
  has_rows boolean;
BEGIN
  IF current_database() !~ '^[a-z0-9_]+$' OR current_database() !~ '(^|_)(test|integration|e2e|restore)(_|$)' THEN
    RAISE EXCEPTION 'Refusing rollback: disposable test database required';
  END IF;
  SELECT array_agg(t.table_name::text ORDER BY t.table_name) INTO found
    FROM information_schema.tables t
   WHERE t.table_schema = current_schema() AND t.table_type = 'BASE TABLE'
     AND t.table_name <> '_prisma_migrations';
  IF found IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'Refusing rollback: schema is not the complete new Bidplace baseline';
  END IF;
  -- Не позволяем новой записи появиться между проверкой и удалением.
  LOCK TABLE "audit_events", "auth_challenges", "auth_sessions", "authors", "bids",
    "categories", "external_identities", "legal_acceptances", "listings", "media_assets",
    "media_jobs", "media_objects", "notification_outbox", "order_reports", "orders",
    "rate_limit_counters", "system_heartbeats", "users", "work_story_blocks", "works" IN ACCESS EXCLUSIVE MODE;
  IF (SELECT count(*) FROM "categories") <> 18 OR EXISTS (
    SELECT 1 FROM "categories" WHERE NOT "active" OR NOT ("slug", "name") IN (
      ('painting', 'Живопись'), ('drawing', 'Графика и рисунок'),
      ('printmaking', 'Печатная графика'), ('photography', 'Фотография'),
      ('sculpture', 'Скульптура'), ('installation', 'Арт-объекты и инсталляции'),
      ('collage', 'Коллаж и смешанная техника'), ('ceramics', 'Керамика'),
      ('textile', 'Текстильное искусство'), ('jewelry', 'Украшения и бижутерия'),
      ('clothing', 'Одежда'), ('bags', 'Сумки и аксессуары'), ('toys', 'Игрушки и куклы'),
      ('furniture', 'Мебель'), ('interior', 'Предметы интерьера'),
      ('tableware', 'Посуда и сервировка'), ('decorative', 'Декоративно-прикладное искусство'),
      ('other', 'Другое')
    )
  ) THEN
    RAISE EXCEPTION 'Refusing rollback: baseline categories have been changed';
  END IF;
  FOREACH table_name IN ARRAY expected LOOP
    IF table_name <> 'categories' THEN
      EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.%I)', current_schema(), table_name)
        INTO has_rows;
      IF has_rows THEN
        RAISE EXCEPTION 'Refusing rollback: non-seed data in %', table_name;
      END IF;
    END IF;
  END LOOP;
END $$;

-- Дочерние таблицы до родительских; без CASCADE.
DROP TABLE "notification_outbox";
DROP TABLE "order_reports";
DROP TABLE "orders";
DROP TABLE "bids";
DROP TABLE "listings";
DROP TABLE "work_story_blocks";
DROP TABLE "media_jobs";
DROP TABLE "media_objects";
DROP TABLE "media_assets";
DROP TABLE "works";
DROP TABLE "categories";
DROP TABLE "authors";
DROP TABLE "audit_events";
DROP TABLE "legal_acceptances";
DROP TABLE "external_identities";
DROP TABLE "auth_challenges";
DROP TABLE "auth_sessions";
DROP TABLE "rate_limit_counters";
DROP TABLE "system_heartbeats";
DROP TABLE "users";

-- Типы создавались только этим baseline.
DROP TYPE "NotificationOutboxStatus";
DROP TYPE "OrderReportStatus";
DROP TYPE "FaultSide";
DROP TYPE "OrderFailReason";
DROP TYPE "OrderStatus";
DROP TYPE "OrderSource";
DROP TYPE "Currency";
DROP TYPE "ListingCancelReason";
DROP TYPE "ListingStatus";
DROP TYPE "ListingType";
DROP TYPE "MediaJobState";
DROP TYPE "MediaJobAction";
DROP TYPE "MediaObjectState";
DROP TYPE "MediaTier";
DROP TYPE "MediaVariant";
DROP TYPE "MediaAssetState";
DROP TYPE "WorkStoryBlockType";
DROP TYPE "MediaKind";
DROP TYPE "WorkStatus";
DROP TYPE "AuthorStatus";
DROP TYPE "AuthDeliveryStatus";
DROP TYPE "AuthChallengePurpose";
DROP TYPE "AuditTargetType";
DROP TYPE "LegalAction";
DROP TYPE "LegalDocumentKind";
DROP TYPE "UserStatus";
DROP TYPE "UserRole";

-- _prisma_migrations и установленный pg_trgm намеренно не трогаем.
-- Расширение может использоваться другими схемами; его нельзя удалять вместе с таблицами.
-- Для migrate deploy после down нужна новая пустая БД.
COMMIT;
