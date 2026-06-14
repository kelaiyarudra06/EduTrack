-- ═══════════════════════════════════════════════════════════════════════════
--  EduTrack v2 — Database Migration Script
--  Run this ONLY if you have an EXISTING v1 database.
--  The Node.js server runs this automatically on startup via initDB().
--  You can also run it manually in pgAdmin Query Tool.
-- ═══════════════════════════════════════════════════════════════════════════

-- 1. Add "standard" column to existing students table (safe: does nothing if exists)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE  table_name = 'students' AND column_name = 'standard'
  ) THEN
    ALTER TABLE students
      ADD COLUMN standard SMALLINT NOT NULL DEFAULT 1
        CHECK (standard BETWEEN 1 AND 12);
    RAISE NOTICE 'Added column: students.standard';
  ELSE
    RAISE NOTICE 'Column students.standard already exists — skipped.';
  END IF;
END$$;

-- 2. Create enrollment_sequences table (tracks last used seq per standard)
CREATE TABLE IF NOT EXISTS enrollment_sequences (
  standard  SMALLINT PRIMARY KEY CHECK (standard BETWEEN 1 AND 12),
  last_seq  INTEGER  NOT NULL DEFAULT 0
);

-- 3. Pre-populate all 12 standards (safe: ON CONFLICT DO NOTHING)
INSERT INTO enrollment_sequences (standard, last_seq)
SELECT s, 0 FROM generate_series(1, 12) AS s
ON CONFLICT DO NOTHING;

-- 4. Sync sequence table with any existing STD-format enrollment numbers
--    so new numbers continue from the highest already assigned.
UPDATE enrollment_sequences es
SET    last_seq = sub.max_seq
FROM (
  SELECT standard,
         COALESCE(
           MAX(
             CASE
               WHEN enrollment_no ~ ('^STD' || standard::text || '\d{3,}$')
               THEN CAST(
                 SUBSTRING(enrollment_no FROM (LENGTH('STD' || standard::text) + 1))
               AS INTEGER)
               ELSE 0
             END
           ), 0
         ) AS max_seq
  FROM   students
  GROUP  BY standard
) sub
WHERE  es.standard = sub.standard
  AND  sub.max_seq > es.last_seq;

-- 5. Verify
SELECT
  es.standard,
  COALESCE(s.cnt, 0) AS students_in_standard,
  es.last_seq,
  ('STD' || es.standard || LPAD((es.last_seq + 1)::text, 3, '0')) AS next_enrollment_no
FROM enrollment_sequences es
LEFT JOIN (
  SELECT standard, COUNT(*) AS cnt FROM students GROUP BY standard
) s ON s.standard = es.standard
ORDER BY es.standard;
