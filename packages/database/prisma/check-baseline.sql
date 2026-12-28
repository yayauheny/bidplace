-- Run solely on a fresh isolated database/schema after applying the baseline.
\set ON_ERROR_STOP on
DO $$
DECLARE
  expected text[] := ARRAY[
    'audit_events','auth_challenges','auth_sessions','authors','bids','categories',
    'external_identities','legal_acceptances','listings','media_assets','media_jobs',
    'media_objects','notification_outbox','order_reports','orders','rate_limit_counters',
    'system_heartbeats','users','work_story_blocks','works'
  ];
  found text[];
BEGIN
  SELECT array_agg(table_name::text ORDER BY table_name)
    INTO found
    FROM information_schema.tables
   WHERE table_schema = current_schema()
     AND table_type = 'BASE TABLE'
     AND table_name <> '_prisma_migrations';

  IF found IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'Unexpected baseline tables: %', found;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = current_schema() AND c.relname = ANY(expected)
       AND NULLIF(trim(obj_description(c.oid, 'pg_class')), '') IS NULL
  ) THEN RAISE EXCEPTION 'Missing table comment'; END IF;

  IF EXISTS (
    SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = current_schema() AND c.relname = ANY(expected)
       AND a.attnum > 0 AND NOT a.attisdropped
       AND NULLIF(trim(col_description(c.oid, a.attnum)), '') IS NULL
  ) THEN RAISE EXCEPTION 'Missing column comment'; END IF;

  IF EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
     WHERE n.nspname = current_schema() AND t.typtype = 'e'
       AND NULLIF(trim(obj_description(t.oid, 'pg_type')), '') IS NULL
  ) THEN RAISE EXCEPTION 'Missing enum comment'; END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema()
    AND table_name='works' AND column_name='edition_note' AND data_type='character varying'
    AND character_maximum_length=240 AND is_nullable='YES') THEN
    RAISE EXCEPTION 'Missing optional edition note for the established work detail UI';
  END IF;

  -- Verify the targeted search and stable newest-list indexes exist on the new schema.
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm')
     OR NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = current_schema()
       AND indexname = 'authors_full_name_trgm_idx' AND indexdef LIKE '%gin_trgm_ops%')
     OR NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = current_schema()
       AND indexname = 'works_title_trgm_idx' AND indexdef LIKE '%gin_trgm_ops%')
     OR (SELECT count(*) FROM pg_indexes WHERE schemaname = current_schema()
       AND indexname IN ('authors_status_published_idx', 'works_author_status_published_idx',
           'works_category_status_published_idx', 'works_status_published_idx')) <> 4 THEN
    RAISE EXCEPTION 'Missing targeted search or catalog list indexes';
  END IF;
END $$;

-- No demo rows may be silently inserted by the baseline.
DO $$
BEGIN
  IF (SELECT count(*) FROM categories) <> 18
     OR NOT EXISTS (SELECT 1 FROM categories WHERE slug = 'other' AND name = 'Другое')
     OR EXISTS (SELECT 1 FROM users)
     OR EXISTS (SELECT 1 FROM works)
     OR EXISTS (SELECT 1 FROM work_story_blocks)
     OR EXISTS (SELECT 1 FROM listings)
     OR EXISTS (SELECT 1 FROM bids)
     OR EXISTS (SELECT 1 FROM orders) THEN
    RAISE EXCEPTION 'Unexpected seed data; use a fresh baseline test database';
  END IF;
END $$;

BEGIN;

-- Synthetic fixtures only, all rolled back at the end.
CREATE FUNCTION pg_temp.expect_rejected(statement text, expected_constraint text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  actual_constraint text;
BEGIN
  BEGIN
    EXECUTE statement;
  EXCEPTION WHEN check_violation OR unique_violation OR foreign_key_violation THEN
    GET STACKED DIAGNOSTICS actual_constraint = CONSTRAINT_NAME;
    IF actual_constraint IS DISTINCT FROM expected_constraint THEN
      RAISE EXCEPTION 'Expected %, got %', expected_constraint, actual_constraint;
    END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'Expected rejection by %, but statement succeeded', expected_constraint;
END $$;

DO $$
DECLARE
  seller uuid;
  another_seller uuid;
  buyer uuid;
  another_buyer uuid;
  author uuid;
  another_author uuid;
  work uuid;
  another_work uuid;
  category uuid;
  asset uuid;
  story_asset uuid;
  unrelated_story_asset uuid;
  object uuid;
  listing uuid;
  another_listing uuid;
  bid uuid;
  another_bid uuid;
  order_id_value uuid;
BEGIN
  INSERT INTO users (email) VALUES ('seller@example.invalid') RETURNING id INTO seller;
  INSERT INTO users (email) VALUES ('second-seller@example.invalid') RETURNING id INTO another_seller;
  INSERT INTO users (email) VALUES ('buyer@example.invalid') RETURNING id INTO buyer;
  INSERT INTO users (email) VALUES ('second-buyer@example.invalid') RETURNING id INTO another_buyer;

  PERFORM pg_temp.expect_rejected(
    'INSERT INTO users (email) VALUES (''UPPER@example.invalid'')', 'users_normalized_email_check');
  PERFORM pg_temp.expect_rejected(
    format('UPDATE users SET trade_blocked_at = now() WHERE id = %L', buyer), 'users_trade_block_check');
  PERFORM pg_temp.expect_rejected(
    $sql$INSERT INTO auth_challenges (purpose, email, flow_binding_hash, proof_hash, expires_at)
      VALUES ('REGISTER_EMAIL','new@example.invalid',repeat('a',64),'123456',now()+interval '10 minutes')$sql$,
    'auth_challenges_hash_shape_check');
  PERFORM pg_temp.expect_rejected(
    $sql$INSERT INTO auth_challenges (purpose, email, proof_hash, expires_at)
      VALUES ('REGISTER_EMAIL','new@example.invalid',repeat('a',64),now()+interval '10 minutes')$sql$,
    'auth_challenges_purpose_check');
  PERFORM pg_temp.expect_rejected(
    $sql$INSERT INTO auth_challenges (purpose,email,flow_binding_hash,proof_hash,expires_at)
      VALUES ('VERIFY_EMAIL','new@example.invalid',repeat('a',64),repeat('b',64),now()+interval '10 minutes')$sql$,
    'auth_challenges_purpose_check');
  PERFORM pg_temp.expect_rejected(
    $sql$INSERT INTO auth_challenges (purpose,email,flow_binding_hash,proof_hash,expires_at,verified_at)
      VALUES ('REGISTER_EMAIL','new@example.invalid',repeat('a',64),repeat('c',64),now()+interval '10 minutes',now()-interval '1 minute')$sql$,
    'auth_challenges_lifetime_check');
  INSERT INTO auth_challenges(purpose,user_id,email,flow_binding_hash,proof_hash,expires_at,verified_at,delivery_status,last_request_key)
    VALUES ('VERIFY_EMAIL',buyer,'buyer@example.invalid',repeat('a',64),repeat('d',64),now()+interval '10 minutes',now(),'ACCEPTED','verify-once');
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO auth_challenges(purpose,user_id,email,flow_binding_hash,proof_hash,expires_at,last_request_key)
      VALUES ('VERIFY_EMAIL',%L,'buyer@example.invalid',repeat('a',64),repeat('e',64),now()+interval '10 minutes','verify-once')$sql$,buyer),
    'auth_challenges_purpose_last_request_key_key');

  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO legal_acceptances (user_id,document_kind,document_version,action,operation_key)
      VALUES (%L,'PRIVACY_NOTICE','v1','CONSENTED','same-op')$sql$, buyer),
    'legal_acceptances_document_action_check');

  INSERT INTO authors (user_id,full_name,country,status,published_at)
    VALUES (seller,'Test author','BY','APPROVED',now()) RETURNING id INTO author;
  INSERT INTO authors (user_id,full_name,country,status,published_at)
    VALUES (another_seller,'Second author','BY','APPROVED',now()) RETURNING id INTO another_author;
  SELECT id INTO category FROM categories WHERE slug = 'other';
  INSERT INTO works (public_id,author_id,category_id,title,status,published_at)
    VALUES ('work-1',author,category,'Work 1','APPROVED',now()) RETURNING id INTO work;
  INSERT INTO works (public_id,author_id,category_id,title,status,published_at)
    VALUES ('work-2',another_author,category,'Work 2','APPROVED',now()) RETURNING id INTO another_work;
  UPDATE works SET edition_note='Уникальный экземпляр' WHERE id=work;
  IF (SELECT edition_note FROM works WHERE id=work) IS DISTINCT FROM 'Уникальный экземпляр' THEN
    RAISE EXCEPTION 'Edition note was not persisted';
  END IF;


  PERFORM pg_temp.expect_rejected(
    format('UPDATE authors SET content_version = -1 WHERE id = %L',author), 'authors_content_version_check');
  PERFORM pg_temp.expect_rejected(
    format('UPDATE works SET content_version = -1 WHERE id = %L',work), 'works_content_version_check');

  INSERT INTO media_assets (author_id,work_id,kind,state)
    VALUES (author,work,'STORY_PHOTO','READY') RETURNING id INTO story_asset;
  INSERT INTO media_assets (author_id,work_id,kind,state)
    VALUES (another_author,another_work,'STORY_PHOTO','READY') RETURNING id INTO unrelated_story_asset;
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO media_assets(author_id,work_id,kind,position,state)
      VALUES (%L,%L,'STORY_PHOTO',0,'READY')$sql$, author,work),'media_assets_kind_check');

  INSERT INTO work_story_blocks(work_id,position,type,text)
    VALUES (work,0,'HEADING','The creation'), (work,2,'PARAGRAPH','The story continues');
  INSERT INTO work_story_blocks(work_id,position,type,media_asset_id,alt_text)
    VALUES (work,1,'IMAGE',story_asset,'A private sketch');
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO work_story_blocks(work_id,position,type)
      VALUES (%L,3,'PARAGRAPH')$sql$,work),'work_story_blocks_shape_check');
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO work_story_blocks(work_id,position,type,text)
      VALUES (%L,-1,'HEADING','No')$sql$,work),'work_story_blocks_position_check');
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO work_story_blocks(work_id,position,type,media_asset_id)
      VALUES (%L,3,'IMAGE',%L)$sql$,work,unrelated_story_asset),'work_story_blocks_media_asset_id_work_id_fkey');
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO work_story_blocks(work_id,position,type,text)
      VALUES (%L,1,'HEADING','Duplicate')$sql$,work),'work_story_blocks_work_id_position_key');
  IF (SELECT array_agg(type::text ORDER BY position) FROM work_story_blocks WHERE work_id=work)
     IS DISTINCT FROM ARRAY['HEADING','IMAGE','PARAGRAPH'] THEN
    RAISE EXCEPTION 'Story block order not preserved';
  END IF;

  INSERT INTO media_assets (author_id,work_id,kind,position,state)
    VALUES (author,work,'WORK_PHOTO',0,'READY') RETURNING id INTO asset;
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO media_assets(author_id,work_id,kind,state)
      VALUES (%L,%L,'WORK_PHOTO','READY')$sql$, author, work), 'media_assets_kind_check');
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO media_assets(author_id,work_id,kind,position,state)
      VALUES (%L,%L,'WORK_PHOTO',1,'STAGING')$sql$, another_author, work), 'media_assets_work_id_author_id_fkey');
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO media_assets(author_id,work_id,kind,position,state)
      VALUES (%L,%L,'WORK_PHOTO',0,'READY')$sql$, author, work), 'media_assets_ready_position_unique');
  INSERT INTO media_assets (author_id,kind,state) VALUES (author,'AVATAR','READY');
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO media_assets(author_id,kind,state) VALUES (%L,'AVATAR','READY')$sql$, author),
    'media_assets_ready_avatar_unique');

  INSERT INTO media_objects(asset_id,variant,tier,pipeline_version,object_key,mime_type,byte_length,sha256,width,height,state)
    VALUES (asset,'SOURCE','PRIVATE','source','test-source','image/png',100,repeat('a',64),1,1,'READY')
    RETURNING id INTO object;
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO media_objects(asset_id,variant,tier,pipeline_version,object_key,mime_type,byte_length,sha256,width,height,state,public_url)
      VALUES (%L,'SOURCE','PUBLIC','source','test-public-source','image/png',100,repeat('a',64),1,1,'READY','https://example.invalid/a')$sql$,asset),
    'media_objects_access_check');
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO media_jobs(object_id,action,generation,dedupe_key,state)
      VALUES (%L,'CLEANUP',0,'no-lease','RUNNING')$sql$,object), 'media_jobs_lease_check');
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO media_jobs(object_id,action,generation,dedupe_key,input_checksum)
      VALUES (%L,'CLEANUP',0,'wrong-checksum',repeat('a',64))$sql$,object), 'media_jobs_input_checksum_check');
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO media_jobs(object_id,action,generation,dedupe_key,input_checksum)
      VALUES (%L,'PREPARE',0,'short-checksum','123456')$sql$,object), 'media_jobs_input_checksum_check');
  INSERT INTO media_jobs(object_id,action,generation,dedupe_key,input_checksum)
    VALUES (object,'PREPARE',0,'prepare-source',repeat('a',64));
  PERFORM pg_temp.expect_rejected(
    format($sql$UPDATE media_objects SET publication_generation=1 WHERE id=%L$sql$,object),
    'media_objects_publication_generation_check');
  INSERT INTO media_objects(asset_id,variant,tier,pipeline_version,publication_generation,object_key,mime_type,byte_length,sha256,width,height,state,public_url)
    VALUES (asset,'PREVIEW','PUBLIC','p1',1,'test-public-generation-1','image/png',100,repeat('a',64),1,1,'READY','https://example.invalid/g1'),
      (asset,'PREVIEW','PUBLIC','p1',2,'test-public-generation-2','image/png',100,repeat('a',64),1,1,'READY','https://example.invalid/g2');
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO media_objects(asset_id,variant,tier,pipeline_version,publication_generation,object_key,mime_type,byte_length,sha256,width,height,state,public_url)
      VALUES (%L,'PREVIEW','PUBLIC','p1',2,'duplicate-generation','image/png',100,repeat('a',64),1,1,'READY','https://example.invalid/g2-copy')$sql$,asset),
    'media_objects_asset_variant_generation_key');


  INSERT INTO listings(work_id,type,status,currency,price_minor,starts_at,ends_at,original_ends_at,step_rule_version,current_price_minor)
    VALUES (work,'AUCTION','LIVE','BYN',100,now(),now()+interval '1 day',now()+interval '1 day','v1',100)
    RETURNING id INTO listing;
  INSERT INTO listings(work_id,type,status,currency,price_minor,starts_at)
    VALUES (another_work,'FIXED','LIVE','BYN',200,now()) RETURNING id INTO another_listing;

  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO listings(work_id,type,status,currency,price_minor,starts_at)
      VALUES (%L,'FIXED','LIVE','BYN',100,now())$sql$,work), 'listings_one_active_per_work');
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO listings(work_id,type,status,currency,price_minor,starts_at,current_price_minor)
      VALUES (%L,'AUCTION','LIVE','BYN',100,now(),100)$sql$,work), 'listings_type_fields_check');

  INSERT INTO bids (listing_id,bidder_user_id,amount_minor,idempotency_key)
    VALUES (listing,buyer,100,'bid-1') RETURNING id INTO bid;
  INSERT INTO bids (listing_id,bidder_user_id,amount_minor,idempotency_key)
    VALUES (listing,another_buyer,110,'bid-2') RETURNING id INTO another_bid;
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO bids(listing_id,bidder_user_id,amount_minor,idempotency_key)
      VALUES (%L,%L,100,'bid-1')$sql$,listing,buyer), 'bids_listing_id_bidder_user_id_idempotency_key_key');
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO bids(listing_id,bidder_user_id,amount_minor,idempotency_key)
      VALUES (%L,%L,0,'bid-invalid')$sql$,listing,buyer), 'bids_amount_check');

  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO orders(public_id,deal_code,listing_id,work_id,seller_user_id,buyer_user_id,
      source,source_bid_id,currency,amount_minor,contact_deadline_at,work_title_snapshot,work_public_id_snapshot,seller_name_snapshot)
      VALUES ('wrong-source','123456',%L,%L,%L,%L,'AUCTION_WIN',%L,'BYN',100,now()+interval '1 day','Work','work-1','Author')$sql$,
      listing,work,seller,another_buyer,bid), 'orders_source_bid_id_listing_id_buyer_user_id_fkey');
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO orders(public_id,deal_code,listing_id,work_id,seller_user_id,buyer_user_id,
      source,currency,amount_minor,contact_deadline_at,idempotency_key,work_title_snapshot,work_public_id_snapshot,seller_name_snapshot)
      VALUES ('wrong-work','123456',%L,%L,%L,%L,'FIXED_PURCHASE','BYN',100,now()+interval '1 day','buy-1','Work','work-1','Author')$sql$,
      another_listing,work,seller,buyer), 'orders_listing_id_work_id_fkey');
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO orders(public_id,deal_code,listing_id,work_id,seller_user_id,buyer_user_id,
      source,currency,amount_minor,contact_deadline_at,idempotency_key,work_title_snapshot,work_public_id_snapshot,seller_name_snapshot)
      VALUES ('self-order','123456',%L,%L,%L,%L,'FIXED_PURCHASE','BYN',200,now()+interval '1 day','buy-2','Work','work-2','Author')$sql$,
      another_listing,another_work,another_seller,another_seller), 'orders_distinct_parties_check');

  INSERT INTO orders(public_id,deal_code,listing_id,work_id,seller_user_id,buyer_user_id,
    source,source_bid_id,currency,amount_minor,contact_deadline_at,work_title_snapshot,
    work_public_id_snapshot,seller_name_snapshot,cover_asset_id_snapshot)
    VALUES ('order-1','123456',listing,work,seller,buyer,'AUCTION_WIN',bid,'BYN',100,
      now()+interval '1 day','Work 1','work-1','Author',asset) RETURNING id INTO order_id_value;

  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO orders(public_id,deal_code,listing_id,work_id,seller_user_id,buyer_user_id,
      source,source_bid_id,currency,amount_minor,contact_deadline_at,work_title_snapshot,work_public_id_snapshot,seller_name_snapshot)
      VALUES ('duplicate-sale','123456',%L,%L,%L,%L,'AUCTION_WIN',%L,'BYN',110,now()+interval '1 day','Work','work-1','Author')$sql$,
      listing,work,seller,another_buyer,another_bid), 'orders_one_sale_per_work');

  INSERT INTO order_reports(order_id,reporter_user_id,reason) VALUES (order_id_value,buyer,'CONTACT');
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO order_reports(order_id,reporter_user_id,reason)
      VALUES (%L,%L,'CONTACT')$sql$, order_id_value,buyer), 'order_reports_one_open_per_participant');

  UPDATE orders SET status='COMPLETED', completed_at=now() WHERE id=order_id_value;
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO orders(public_id,deal_code,listing_id,work_id,seller_user_id,buyer_user_id,
      source,source_bid_id,currency,amount_minor,contact_deadline_at,work_title_snapshot,work_public_id_snapshot,seller_name_snapshot)
      VALUES ('resell','123456',%L,%L,%L,%L,'AUCTION_WIN',%L,'BYN',110,now()+interval '1 day','Work','work-1','Author')$sql$,
      listing,work,seller,another_buyer,another_bid), 'orders_one_sale_per_work');

  INSERT INTO orders(public_id,deal_code,listing_id,work_id,seller_user_id,buyer_user_id,
    source,currency,amount_minor,contact_deadline_at,idempotency_key,work_title_snapshot,work_public_id_snapshot,seller_name_snapshot)
    VALUES ('fixed-1','123456',another_listing,another_work,another_seller,buyer,'FIXED_PURCHASE','BYN',200,
      now()+interval '1 day','buy-3','Work 2','work-2','Second author');

  -- A failed sale no longer occupies the sale slot, but the original request is still idempotent.
  UPDATE orders SET status='FAILED', failed_at=now(), fail_reason='BUYER_REFUSED'
    WHERE public_id='fixed-1';
  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO orders(public_id,deal_code,listing_id,work_id,seller_user_id,buyer_user_id,
      source,currency,amount_minor,contact_deadline_at,idempotency_key,work_title_snapshot,work_public_id_snapshot,seller_name_snapshot)
      VALUES ('fixed-retry','123456',%L,%L,%L,%L,'FIXED_PURCHASE','BYN',200,now()+interval '1 day','buy-3','Work 2','work-2','Second author')$sql$,
      another_listing,another_work,another_seller,buyer),
    'orders_listing_id_buyer_user_id_idempotency_key_key');

  PERFORM pg_temp.expect_rejected(
    format($sql$INSERT INTO order_reports(order_id,reporter_user_id,reason)
      VALUES ('00000000-0000-0000-0000-000000000001',%L,'CONTACT')$sql$,buyer),
    'order_reports_order_id_fkey');
END $$;

ROLLBACK;
\echo 'Baseline schema, comments, seed and SQL invariants passed.'
