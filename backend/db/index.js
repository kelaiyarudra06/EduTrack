/**
 * db/index.js  —  EduTrack v3
 * PostgreSQL connection pool + full schema migration (idempotent).
 * Adds: teachers table, teacher_profiles table, admin role support.
 */
const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  host:     process.env.DB_HOST,
  port:     process.env.DB_PORT,
  database: process.env.DB_NAME,
  user:     process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

const initDB = async () => {
  const client = await pool.connect();
  try {
    /* ── 1. USERS – extend role check to include 'admin' ───────────────── */
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id            SERIAL PRIMARY KEY,
        username      VARCHAR(100) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        role          VARCHAR(20)  NOT NULL
                        CHECK (role IN ('admin','teacher','student')),
        created_at    TIMESTAMP DEFAULT NOW()
      );
    `);

    /* Migrate existing 'teacher' role rows – add 'admin' to CHECK safely */
    await client.query(`
      DO $$ BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.table_constraints
          WHERE constraint_name = 'users_role_check'
        ) THEN
          ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
          ALTER TABLE users ADD CONSTRAINT users_role_check
            CHECK (role IN ('admin','teacher','student'));
        END IF;
      END $$;
    `);

    /* ── 2. TEACHER PROFILES ────────────────────────────────────────────── */
    await client.query(`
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
    `);

    /* ── 3. STUDENTS ────────────────────────────────────────────────────── */
    await client.query(`
      CREATE TABLE IF NOT EXISTS students (
        id            SERIAL PRIMARY KEY,
        user_id       INTEGER REFERENCES users(id) ON DELETE CASCADE,
        name          VARCHAR(150) NOT NULL,
        enrollment_no VARCHAR(50)  UNIQUE NOT NULL,
        standard      SMALLINT     NOT NULL DEFAULT 1
                        CHECK (standard BETWEEN 1 AND 12),
        grade         VARCHAR(5),
        created_at    TIMESTAMP DEFAULT NOW(),
        updated_at    TIMESTAMP DEFAULT NOW()
      );
    `);

    /* add standard column to existing DBs */
    await client.query(`
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name='students' AND column_name='standard'
        ) THEN
          ALTER TABLE students ADD COLUMN standard SMALLINT NOT NULL DEFAULT 1
            CHECK (standard BETWEEN 1 AND 12);
        END IF;
      END $$;
    `);

    /* ── 4. SUBJECTS ────────────────────────────────────────────────────── */
    await client.query(`
      CREATE TABLE IF NOT EXISTS subjects (
        id           SERIAL PRIMARY KEY,
        student_id   INTEGER REFERENCES students(id) ON DELETE CASCADE,
        subject_name VARCHAR(100) NOT NULL,
        marks        INTEGER NOT NULL DEFAULT 0
                       CHECK (marks >= 0 AND marks <= 100)
      );
    `);

    /* ── 5. ENROLLMENT SEQUENCES ────────────────────────────────────────── */
    await client.query(`
      CREATE TABLE IF NOT EXISTS enrollment_sequences (
        standard  SMALLINT PRIMARY KEY CHECK (standard BETWEEN 1 AND 12),
        last_seq  INTEGER  NOT NULL DEFAULT 0
      );
      INSERT INTO enrollment_sequences (standard, last_seq)
        SELECT s, 0 FROM generate_series(1,12) AS s
        ON CONFLICT DO NOTHING;
    `);

    /* sync sequences for existing data */
    await client.query(`
      UPDATE enrollment_sequences es
      SET last_seq = sub.max_seq
      FROM (
        SELECT standard,
          COALESCE(MAX(
            CASE WHEN enrollment_no ~ ('^STD' || standard::text || '\\d{3,}$')
            THEN CAST(SUBSTRING(enrollment_no FROM (LENGTH('STD'||standard::text)+1)) AS INTEGER)
            ELSE 0 END
          ),0) AS max_seq
        FROM students GROUP BY standard
      ) sub
      WHERE es.standard = sub.standard AND sub.max_seq > es.last_seq;
    `);

    /* ── 6. SEEDS ───────────────────────────────────────────────────────── */
    const bcrypt = require('bcryptjs');

    /* Default admin account */
    const adminExists = await client.query(
      "SELECT id FROM users WHERE username = 'admin'"
    );
    if (adminExists.rows.length === 0) {
      const hash = await bcrypt.hash('admin123', 10);
      await client.query(
        "INSERT INTO users (username, password_hash, role) VALUES ($1,$2,'admin')",
        ['admin', hash]
      );
      console.log('✅ Default admin created: admin / admin123');
    }

    /* Migrate existing teacher01 → keep as teacher (no profile row needed) */
    const t01 = await client.query(
      "SELECT id FROM users WHERE username='teacher01'"
    );
    if (t01.rows.length === 0) {
      const hash = await bcrypt.hash('teacher123', 10);
      const r = await client.query(
        "INSERT INTO users (username,password_hash,role) VALUES ($1,$2,'teacher') RETURNING id",
        ['teacher01', hash]
      );
      await client.query(
        `INSERT INTO teacher_profiles
          (user_id, full_name, employee_id, email, department)
         VALUES ($1,'Demo Teacher','EMP001','teacher01@school.edu','General')
         ON CONFLICT DO NOTHING`,
        [r.rows[0].id]
      );
      console.log('✅ Default teacher created: teacher01 / teacher123');
    } else {
      /* Ensure teacher01 has a profile row */
      await client.query(`
        INSERT INTO teacher_profiles (user_id, full_name, employee_id, email, department)
        VALUES ($1,'Demo Teacher','EMP001','teacher01@school.edu','General')
        ON CONFLICT (user_id) DO NOTHING
      `, [t01.rows[0].id]);
    }

    console.log('✅ Database initialised & migrated successfully (v3)');
  } catch (err) {
    console.error('❌ DB init error:', err.message);
    throw err;
  } finally {
    client.release();
  }
};

/* Atomic enrollment-number generator (SELECT FOR UPDATE) */
const generateEnrollmentNo = async (client, standard) => {
  const res = await client.query(
    'SELECT last_seq FROM enrollment_sequences WHERE standard=$1 FOR UPDATE',
    [standard]
  );
  if (!res.rows.length) throw new Error(`No sequence row for standard ${standard}`);
  const next = res.rows[0].last_seq + 1;
  await client.query(
    'UPDATE enrollment_sequences SET last_seq=$1 WHERE standard=$2',
    [next, standard]
  );
  return `STD${standard}${String(next).padStart(3,'0')}`;
};

module.exports = { pool, initDB, generateEnrollmentNo };
