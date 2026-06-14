-- ═══════════════════════════════════════════════════════════════════════════
--  EduTrack v3 — Database Migration Script
--  Safe to run on v1 or v2 databases. The server also runs this on startup.
--  Run manually in pgAdmin Query Tool if needed.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. Extend users.role CHECK to include 'admin' ──────────────────────────
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE  constraint_name = 'users_role_check'
      AND  table_name = 'users'
  ) THEN
    ALTER TABLE users DROP CONSTRAINT users_role_check;
    ALTER TABLE users ADD CONSTRAINT users_role_check
      CHECK (role IN ('admin','teacher','student'));
    RAISE NOTICE 'Updated users_role_check constraint to include admin.';
  ELSE
    RAISE NOTICE 'users_role_check not found — skipping (table may be new).';
  END IF;
END $$;

-- ── 2. Create teacher_profiles table ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS teacher_profiles (
  id            SERIAL PRIMARY KEY,
  user_id       INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  full_name     VARCHAR(150) NOT NULL,
  employee_id   VARCHAR(50)  UNIQUE NOT NULL,
  email         VARCHAR(150) UNIQUE NOT NULL,
  phone         VARCHAR(20),
  department    VARCHAR(100),
  qualification VARCHAR(150),
  created_at    TIMESTAMP DEFAULT NOW(),
  updated_at    TIMESTAMP DEFAULT NOW()
);

-- ── 3. Add standard column to students if missing ──────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE  table_name = 'students' AND column_name = 'standard'
  ) THEN
    ALTER TABLE students ADD COLUMN standard SMALLINT NOT NULL DEFAULT 1
      CHECK (standard BETWEEN 1 AND 12);
    RAISE NOTICE 'Added students.standard column.';
  ELSE
    RAISE NOTICE 'students.standard already exists — skipped.';
  END IF;
END $$;

-- ── 4. Create enrollment_sequences table ───────────────────────────────────
CREATE TABLE IF NOT EXISTS enrollment_sequences (
  standard  SMALLINT PRIMARY KEY CHECK (standard BETWEEN 1 AND 12),
  last_seq  INTEGER  NOT NULL DEFAULT 0
);

INSERT INTO enrollment_sequences (standard, last_seq)
  SELECT s, 0 FROM generate_series(1, 12) AS s
  ON CONFLICT DO NOTHING;

-- ── 5. Sync sequences from existing enrollment numbers ─────────────────────
UPDATE enrollment_sequences es
SET    last_seq = sub.max_seq
FROM (
  SELECT standard,
    COALESCE(MAX(
      CASE WHEN enrollment_no ~ ('^STD' || standard::text || '\d{3,}$')
      THEN CAST(SUBSTRING(enrollment_no FROM (LENGTH('STD'||standard::text)+1)) AS INTEGER)
      ELSE 0 END
    ), 0) AS max_seq
  FROM   students
  GROUP  BY standard
) sub
WHERE  es.standard = sub.standard
  AND  sub.max_seq > es.last_seq;

-- ── 6. Create default admin account (password: admin123) ───────────────────
-- Note: bcrypt hash for 'admin123' with 10 rounds
-- Generate fresh hash via: node -e "const b=require('bcryptjs');b.hash('admin123',10).then(console.log)"
DO $$
DECLARE v_hash TEXT := '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lihK';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users WHERE username = 'admin') THEN
    -- Try inserting with a placeholder (server will seed properly on start)
    INSERT INTO users (username, password_hash, role)
    VALUES ('admin', v_hash, 'admin')
    ON CONFLICT (username) DO NOTHING;
    RAISE NOTICE 'Admin account created. Run server to ensure correct password hash.';
  ELSE
    RAISE NOTICE 'Admin account already exists.';
  END IF;
END $$;

-- ── 7. Verification query ───────────────────────────────────────────────────
SELECT 'users'              AS tbl, COUNT(*)::TEXT AS rows FROM users
UNION ALL
SELECT 'teacher_profiles',            COUNT(*)::TEXT FROM teacher_profiles
UNION ALL
SELECT 'students',                    COUNT(*)::TEXT FROM students
UNION ALL
SELECT 'subjects',                    COUNT(*)::TEXT FROM subjects
UNION ALL
SELECT 'enrollment_sequences',        COUNT(*)::TEXT FROM enrollment_sequences
ORDER BY tbl;
