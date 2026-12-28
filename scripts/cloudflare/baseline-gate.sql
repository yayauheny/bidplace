DO $$
DECLARE
  mismatches integer;
  completed integer;
BEGIN
  SELECT count(DISTINCT migration_name) INTO completed
  FROM _prisma_migrations
  WHERE migration_name IN (
    '20261228000000_identity',
    '20261228000100_catalog',
    '20261228000200_media',
    '20261228000300_commerce'
  )
    AND finished_at IS NOT NULL
    AND rolled_back_at IS NULL;
  IF completed <> 4 THEN
    RAISE EXCEPTION 'baseline_migration_missing';
  END IF;
  SELECT count(*) INTO mismatches
  FROM authors AS author
  JOIN users AS account ON account.id = author.user_id
  WHERE author.status = 'APPROVED' AND account.slug IS NULL;
  IF mismatches <> 0 THEN
    RAISE EXCEPTION 'approved_author_slug_missing:%', mismatches;
  END IF;
END $$;
