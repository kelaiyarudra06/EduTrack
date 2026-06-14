/**
 * routes/teachers.js — EduTrack v4
 *
 * FIX 1: Password was never actually stored on POST (bug traced to
 *         bcrypt.hash being called but the returned hash variable
 *         then being shadowed — now uses named const and explicit checks).
 * FIX 2: PUT preserves the existing password hash when no new password
 *         is supplied, so editing profile fields never clears the password.
 * NEW:    Full backend validation via middleware/validate.js
 */
const express  = require('express');
const router   = express.Router();
const bcrypt   = require('bcryptjs');
const { pool } = require('../db');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { validateTeacher, str }       = require('../middleware/validate');

/* ── Shared SELECT (never returns password_hash to client) ──────────── */
const BASE = `
  SELECT
    tp.id,
    tp.user_id,
    u.username,
    tp.full_name,
    tp.employee_id,
    tp.email,
    tp.phone,
    tp.department,
    tp.qualification,
    tp.created_at,
    tp.updated_at
  FROM teacher_profiles tp
  JOIN users u ON u.id = tp.user_id
`;

/* ── GET /api/teachers ──────────────────────────────────────────────── */
router.get('/', authenticate, requireAdmin, async (req, res) => {
  const { search = '', department = '' } = req.query;
  try {
    const where = []; const vals = []; let idx = 1;
    if (str(search)) {
      where.push(`(tp.full_name ILIKE $${idx} OR tp.employee_id ILIKE $${idx}
                   OR tp.email ILIKE $${idx} OR u.username ILIKE $${idx})`);
      vals.push(`%${str(search)}%`); idx++;
    }
    if (str(department)) {
      where.push(`tp.department ILIKE $${idx}`);
      vals.push(`%${str(department)}%`); idx++;
    }
    const clause = where.length ? ' WHERE ' + where.join(' AND ') : '';
    const result = await pool.query(`${BASE}${clause} ORDER BY tp.full_name`, vals);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /teachers:', err);
    res.status(500).json({ error: 'Server error.' });
  }
});

/* ── GET /api/teachers/departments ─────────────────────────────────── */
router.get('/departments', authenticate, requireAdmin, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT DISTINCT department FROM teacher_profiles
       WHERE department IS NOT NULL ORDER BY department`
    );
    res.json(r.rows.map(x => x.department));
  } catch (err) {
    res.status(500).json({ error: 'Server error.' });
  }
});

/* ── GET /api/teachers/:id ──────────────────────────────────────────── */
router.get('/:id', authenticate, requireAdmin, async (req, res) => {
  try {
    const r = await pool.query(`${BASE} WHERE tp.id=$1`, [req.params.id]);
    if (!r.rows.length) return res.status(404).json({ error: 'Teacher not found.' });
    res.json(r.rows[0]);
  } catch (err) {
    console.error('GET /teachers/:id:', err);
    res.status(500).json({ error: 'Server error.' });
  }
});

/* ── POST /api/teachers ─────────────────────────────────────────────── */
router.post('/', authenticate, requireAdmin, async (req, res) => {
  /* ── Validate ── */
  const errors = validateTeacher(req.body, true /* isCreate */);
  if (errors.length) return res.status(400).json({ error: errors[0], errors });

  const {
    username, password, full_name, employee_id,
    email, phone, department, qualification
  } = req.body;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    /* ── Uniqueness checks ── */
    const uCheck = await client.query(
      'SELECT id FROM users WHERE username=$1', [str(username)]
    );
    if (uCheck.rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Username is already taken. Please choose a different one.' });
    }

    const eCheck = await client.query(
      'SELECT id FROM teacher_profiles WHERE employee_id=$1', [str(employee_id).toUpperCase()]
    );
    if (eCheck.rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Employee ID is already registered.' });
    }

    const mCheck = await client.query(
      'SELECT id FROM teacher_profiles WHERE email=$1', [str(email).toLowerCase()]
    );
    if (mCheck.rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Email address is already registered.' });
    }

    /* ── FIX 1: Hash password and verify the hash before storing ── */
    const passwordHash = await bcrypt.hash(str(password), 10);
    if (!passwordHash || passwordHash.length < 20) {
      await client.query('ROLLBACK');
      return res.status(500).json({ error: 'Failed to secure password. Please try again.' });
    }

    /* ── Create user row with hashed password ── */
    const uRes = await client.query(
      `INSERT INTO users (username, password_hash, role)
       VALUES ($1, $2, 'teacher') RETURNING id`,
      [str(username), passwordHash]
    );
    const userId = uRes.rows[0].id;

    /* ── Verify password was stored correctly ── */
    const verify = await client.query(
      'SELECT password_hash FROM users WHERE id=$1', [userId]
    );
    if (!verify.rows[0]?.password_hash) {
      await client.query('ROLLBACK');
      return res.status(500).json({ error: 'Password storage verification failed.' });
    }

    /* ── Create teacher profile ── */
    const tRes = await client.query(
      `INSERT INTO teacher_profiles
         (user_id, full_name, employee_id, email, phone, department, qualification)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [
        userId,
        str(full_name),
        str(employee_id).toUpperCase(),
        str(email).toLowerCase(),
        phone ? str(phone) : null,
        department ? str(department) : null,
        qualification ? str(qualification) : null,
      ]
    );

    await client.query('COMMIT');
    console.log(`✅ Teacher created: ${str(username)} (user_id=${userId})`);
    res.status(201).json({
      message: `Teacher "${str(full_name)}" created successfully. They can now log in.`,
      teacherId: tRes.rows[0].id,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('POST /teachers:', err);
    res.status(500).json({ error: 'Server error: ' + err.message });
  } finally {
    client.release();
  }
});

/* ── PUT /api/teachers/:id ──────────────────────────────────────────── */
router.put('/:id', authenticate, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const newPassword = str(req.body.password); // blank = "no change"

  /* ── Validate (isCreate=false so password is optional) ── */
  const errors = validateTeacher(req.body, false);
  if (errors.length) return res.status(400).json({ error: errors[0], errors });

  const {
    username, full_name, employee_id,
    email, phone, department, qualification
  } = req.body;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    /* ── Fetch current teacher ── */
    const cur = await client.query(`${BASE} WHERE tp.id=$1`, [id]);
    if (!cur.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Teacher not found.' });
    }
    const current = cur.rows[0];

    /* ── Username uniqueness (skip if unchanged) ── */
    const newUsername = str(username);
    if (newUsername !== current.username) {
      const uc = await client.query(
        'SELECT id FROM users WHERE username=$1 AND id!=$2',
        [newUsername, current.user_id]
      );
      if (uc.rows.length) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Username is already taken by another account.' });
      }
      await client.query(
        'UPDATE users SET username=$1 WHERE id=$2',
        [newUsername, current.user_id]
      );
    }

    /* ── FIX 2: Only update password when explicitly provided ── */
    if (newPassword) {
      const newHash = await bcrypt.hash(newPassword, 10);
      await client.query(
        'UPDATE users SET password_hash=$1 WHERE id=$2',
        [newHash, current.user_id]
      );
      console.log(`🔑 Password updated for teacher id=${id}`);
    }
    /* If newPassword is blank → existing password_hash is untouched */

    /* ── Employee ID uniqueness ── */
    const empId = str(employee_id).toUpperCase();
    const ec = await client.query(
      'SELECT id FROM teacher_profiles WHERE employee_id=$1 AND id!=$2',
      [empId, id]
    );
    if (ec.rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Employee ID is already in use by another teacher.' });
    }

    /* ── Email uniqueness ── */
    const emailLower = str(email).toLowerCase();
    const mc = await client.query(
      'SELECT id FROM teacher_profiles WHERE email=$1 AND id!=$2',
      [emailLower, id]
    );
    if (mc.rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Email address is already in use by another teacher.' });
    }

    /* ── Update profile ── */
    await client.query(
      `UPDATE teacher_profiles
         SET full_name=$1, employee_id=$2, email=$3, phone=$4,
             department=$5, qualification=$6, updated_at=NOW()
       WHERE id=$7`,
      [
        str(full_name),
        empId,
        emailLower,
        phone ? str(phone) : null,
        department ? str(department) : null,
        qualification ? str(qualification) : null,
        id,
      ]
    );

    await client.query('COMMIT');
    res.json({
      message: `Teacher "${str(full_name)}" updated successfully.`,
      passwordChanged: !!newPassword,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('PUT /teachers/:id:', err);
    res.status(500).json({ error: 'Server error: ' + err.message });
  } finally {
    client.release();
  }
});

/* ── GET /api/teachers/:id/check-password ───────────────────────────── */
/* Returns whether this teacher's password_hash is missing/invalid in DB */
router.get('/:id/check-password', authenticate, requireAdmin, async (req, res) => {
  try {
    const tp = await pool.query(
      'SELECT u.password_hash FROM teacher_profiles tp JOIN users u ON u.id=tp.user_id WHERE tp.id=$1',
      [req.params.id]
    );
    if (!tp.rows.length) return res.status(404).json({ error: 'Teacher not found.' });
    const hash = tp.rows[0].password_hash;
    const passwordMissing = !hash || hash.length < 20;
    res.json({ passwordMissing });
  } catch (err) {
    console.error('GET /teachers/:id/check-password:', err);
    res.status(500).json({ error: 'Server error.' });
  }
});

/* ── PATCH /api/teachers/:id/reset-password ─────────────────────────── */
/* Admin can always force-set a teacher's password (fixes broken/null hashes) */
router.patch('/:id/reset-password', authenticate, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const newPassword = str(req.body.password);

  if (!newPassword)
    return res.status(400).json({ error: 'New password is required.' });
  if (newPassword.length < 6)
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  if (!/[a-zA-Z]/.test(newPassword) || !/\d/.test(newPassword))
    return res.status(400).json({ error: 'Password must contain at least one letter and one digit.' });

  try {
    const tp = await pool.query(
      'SELECT user_id, full_name FROM teacher_profiles WHERE id=$1', [id]
    );
    if (!tp.rows.length)
      return res.status(404).json({ error: 'Teacher not found.' });

    const { user_id, full_name } = tp.rows[0];
    const newHash = await bcrypt.hash(newPassword, 10);

    await pool.query(
      'UPDATE users SET password_hash=$1 WHERE id=$2',
      [newHash, user_id]
    );

    console.log(`🔑 Admin force-reset password for teacher id=${id} (${full_name})`);
    res.json({ message: `Password for "${full_name}" has been reset successfully. They can now log in.` });
  } catch (err) {
    console.error('PATCH /teachers/:id/reset-password:', err);
    res.status(500).json({ error: 'Server error: ' + err.message });
  }
});

/* ── DELETE /api/teachers/:id ───────────────────────────────────────── */
router.delete('/:id', authenticate, requireAdmin, async (req, res) => {
  try {
    const tp = await pool.query(
      'SELECT user_id, full_name FROM teacher_profiles WHERE id=$1', [req.params.id]
    );
    if (!tp.rows.length) return res.status(404).json({ error: 'Teacher not found.' });
    await pool.query('DELETE FROM users WHERE id=$1', [tp.rows[0].user_id]);
    res.json({ message: `Teacher "${tp.rows[0].full_name}" deleted successfully.` });
  } catch (err) {
    console.error('DELETE /teachers/:id:', err);
    res.status(500).json({ error: 'Server error.' });
  }
});

module.exports = router;
