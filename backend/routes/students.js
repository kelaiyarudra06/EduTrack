/**
 * routes/students.js — EduTrack v4
 * Full backend validation via middleware/validate.js on all write operations.
 */
const express  = require('express');
const router   = express.Router();
const bcrypt   = require('bcryptjs');
const { pool, generateEnrollmentNo } = require('../db');
const { authenticate, requireTeacher } = require('../middleware/auth');
const { validateStudent, validateStudentName, str, int } = require('../middleware/validate');

/* ── Helpers ─────────────────────────────────────────────────────────── */
const computeGrade = avg => {
  if (avg >= 90) return 'A+';
  if (avg >= 80) return 'A';
  if (avg >= 70) return 'B+';
  if (avg >= 60) return 'B';
  if (avg >= 50) return 'C';
  if (avg >= 40) return 'D';
  return 'F';
};

const validateStd = s => {
  const n = int(s);
  return !isNaN(n) && n >= 1 && n <= 12 ? n : null;
};

const BASE_SELECT = `
  SELECT
    s.id, s.name, s.enrollment_no, s.standard, s.grade, s.updated_at,
    u.id AS user_id, u.username,
    COALESCE(
      json_agg(
        json_build_object('id', sub.id, 'subject_name', sub.subject_name, 'marks', sub.marks)
        ORDER BY sub.subject_name
      ) FILTER (WHERE sub.id IS NOT NULL), '[]'
    ) AS subjects,
    COALESCE(AVG(sub.marks), 0)::NUMERIC(5,1) AS avg_marks
  FROM students s
  JOIN users u ON s.user_id = u.id
  LEFT JOIN subjects sub ON sub.student_id = s.id
`;

/* ── GET /api/students ──────────────────────────────────────────────── */
router.get('/', authenticate, async (req, res) => {
  const { sortBy = 'name', order = 'ASC', standard, search = '' } = req.query;
  const SORTABLE  = ['name','enrollment_no','grade','avg_marks','standard'];
  const safeSort  = SORTABLE.includes(sortBy) ? sortBy : 'name';
  const safeOrder = order.toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
  const orderExpr = safeSort === 'avg_marks' ? `avg_marks ${safeOrder}`
                  : safeSort === 'standard'  ? `s.standard ${safeOrder}`
                  : `s.${safeSort} ${safeOrder}`;
  try {
    if (req.user.role === 'student') {
      const r = await pool.query(
        `${BASE_SELECT} WHERE s.user_id=$1 GROUP BY s.id, u.id`, [req.user.id]
      );
      return res.json(r.rows);
    }
    const where = []; const vals = []; let idx = 1;
    if (standard) {
      const std = validateStd(standard);
      if (std) { where.push(`s.standard=$${idx++}`); vals.push(std); }
    }
    if (str(search)) {
      where.push(`(s.name ILIKE $${idx} OR s.enrollment_no ILIKE $${idx} OR u.username ILIKE $${idx})`);
      vals.push(`%${str(search)}%`); idx++;
    }
    const clause = where.length ? ' WHERE ' + where.join(' AND ') : '';
    const result = await pool.query(
      `${BASE_SELECT}${clause} GROUP BY s.id, u.id ORDER BY ${orderExpr}`, vals
    );
    res.json(result.rows);
  } catch (err) {
    console.error('GET /students:', err);
    res.status(500).json({ error: 'Server error.' });
  }
});

/* ── GET /api/students/counts ───────────────────────────────────────── */
router.get('/counts', authenticate, requireTeacher, async (req, res) => {
  try {
    const r = await pool.query(
      'SELECT standard, COUNT(*)::INTEGER AS count FROM students GROUP BY standard ORDER BY standard'
    );
    const counts = {};
    r.rows.forEach(row => { counts[row.standard] = row.count; });
    res.json(counts);
  } catch (err) {
    res.status(500).json({ error: 'Server error.' });
  }
});

/* ── GET /api/students/next-enrollment?standard=N ───────────────────── */
router.get('/next-enrollment', authenticate, requireTeacher, async (req, res) => {
  const std = validateStd(req.query.standard);
  if (!std) return res.status(400).json({ error: 'standard must be 1–12.' });
  try {
    const r = await pool.query(
      'SELECT last_seq FROM enrollment_sequences WHERE standard=$1', [std]
    );
    const next = (r.rows[0]?.last_seq ?? 0) + 1;
    res.json({ enrollment_no: `STD${std}${String(next).padStart(3,'0')}`, standard: std });
  } catch (err) {
    res.status(500).json({ error: 'Server error.' });
  }
});

/* ── GET /api/students/:id ──────────────────────────────────────────── */
router.get('/:id', authenticate, async (req, res) => {
  const { id } = req.params;
  try {
    if (req.user.role === 'student' && req.user.studentId !== parseInt(id, 10))
      return res.status(403).json({ error: 'Access denied.' });
    const r = await pool.query(`${BASE_SELECT} WHERE s.id=$1 GROUP BY s.id, u.id`, [id]);
    if (!r.rows.length) return res.status(404).json({ error: 'Student not found.' });
    res.json(r.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Server error.' });
  }
});

/* ── POST /api/students ─────────────────────────────────────────────── */
router.post('/', authenticate, requireTeacher, async (req, res) => {
  /* Backend validation */
  const errors = validateStudent(req.body, true);
  if (errors.length) return res.status(400).json({ error: errors[0], errors });

  const { username, password, name, standard: stdRaw, subjects } = req.body;
  const std = validateStd(stdRaw);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const uc = await client.query('SELECT id FROM users WHERE username=$1', [str(username)]);
    if (uc.rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Username is already taken. Please choose another.' });
    }

    const passwordHash = await bcrypt.hash(str(password), 10);
    const uRes = await client.query(
      "INSERT INTO users (username,password_hash,role) VALUES ($1,$2,'student') RETURNING id",
      [str(username), passwordHash]
    );
    const userId       = uRes.rows[0].id;
    const enrollmentNo = await generateEnrollmentNo(client, std);
    const subArr       = (Array.isArray(subjects) ? subjects : []).filter(s => str(s.subject_name));
    const avg          = subArr.length ? subArr.reduce((a,s)=>a+(Number(s.marks)||0),0)/subArr.length : 0;
    const grade        = computeGrade(avg);

    const sRes = await client.query(
      'INSERT INTO students (user_id,name,enrollment_no,standard,grade) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [userId, str(name), enrollmentNo, std, grade]
    );
    const studentId = sRes.rows[0].id;

    for (const sub of subArr) {
      await client.query(
        'INSERT INTO subjects (student_id,subject_name,marks) VALUES ($1,$2,$3)',
        [studentId, str(sub.subject_name), Math.min(100, Math.max(0, Number(sub.marks)||0))]
      );
    }

    await client.query('COMMIT');
    res.status(201).json({ message: 'Student added successfully.', studentId, enrollment_no: enrollmentNo });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('POST /students:', err);
    res.status(500).json({ error: 'Server error: ' + err.message });
  } finally { client.release(); }
});

/* ── PUT /api/students/:id ──────────────────────────────────────────── */
router.put('/:id', authenticate, async (req, res) => {
  const { id } = req.params;
  if (req.user.role === 'student' && req.user.studentId !== parseInt(id, 10))
    return res.status(403).json({ error: 'Access denied.' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    /* Student: name-only path */
    if (req.user.role === 'student') {
      const nameErrors = validateStudentName(req.body);
      if (nameErrors.length) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: nameErrors[0], errors: nameErrors });
      }
      await client.query(
        'UPDATE students SET name=$1, updated_at=NOW() WHERE id=$2',
        [str(req.body.name), id]
      );
      await client.query('COMMIT');
      return res.json({ message: 'Name updated successfully.' });
    }

    /* Teacher / Admin: full update */
    const errors = validateStudent(req.body, false);
    if (errors.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: errors[0], errors });
    }

    const { name, username, password, standard: stdRaw, subjects } = req.body;

    const cur = await client.query(
      'SELECT s.*, u.username AS cur_user FROM students s JOIN users u ON s.user_id=u.id WHERE s.id=$1',
      [id]
    );
    if (!cur.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Student not found.' });
    }
    const c = cur.rows[0];

    /* Username */
    if (str(username) !== c.cur_user) {
      const uc = await client.query(
        'SELECT id FROM users WHERE username=$1 AND id!=$2', [str(username), c.user_id]
      );
      if (uc.rows.length) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Username is already taken.' });
      }
      await client.query('UPDATE users SET username=$1 WHERE id=$2', [str(username), c.user_id]);
    }

    /* Password (only when provided) */
    if (str(password)) {
      const newHash = await bcrypt.hash(str(password), 10);
      await client.query('UPDATE users SET password_hash=$1 WHERE id=$2', [newHash, c.user_id]);
    }

    /* Standard + enrollment */
    let enrollmentNo = c.enrollment_no, newStd = c.standard;
    if (stdRaw) {
      const parsedStd = validateStd(stdRaw);
      if (!parsedStd) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Standard must be 1–12.' });
      }
      if (parsedStd !== c.standard) {
        enrollmentNo = await generateEnrollmentNo(client, parsedStd);
        newStd = parsedStd;
      }
    }

    /* Subjects */
    const subArr = (Array.isArray(subjects) ? subjects : []).filter(s => str(s.subject_name));
    let grade = c.grade;
    if (subArr.length) {
      const avg = subArr.reduce((a,s)=>a+(Number(s.marks)||0),0)/subArr.length;
      grade = computeGrade(avg);
      await client.query('DELETE FROM subjects WHERE student_id=$1', [id]);
      for (const sub of subArr) {
        await client.query(
          'INSERT INTO subjects (student_id,subject_name,marks) VALUES ($1,$2,$3)',
          [id, str(sub.subject_name), Math.min(100,Math.max(0,Number(sub.marks)||0))]
        );
      }
    } else {
      const es = await client.query('SELECT marks FROM subjects WHERE student_id=$1', [id]);
      if (es.rows.length) {
        const avg = es.rows.reduce((a,r)=>a+r.marks,0)/es.rows.length;
        grade = computeGrade(avg);
      }
    }

    await client.query(
      'UPDATE students SET name=$1, enrollment_no=$2, standard=$3, grade=$4, updated_at=NOW() WHERE id=$5',
      [str(name), enrollmentNo, newStd, grade, id]
    );
    await client.query('COMMIT');
    res.json({ message: 'Student updated successfully.', enrollment_no: enrollmentNo });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('PUT /students/:id:', err);
    res.status(500).json({ error: 'Server error: ' + err.message });
  } finally { client.release(); }
});

/* ── DELETE /api/students/:id ───────────────────────────────────────── */
router.delete('/:id', authenticate, requireTeacher, async (req, res) => {
  try {
    const s = await pool.query(
      'SELECT user_id, name FROM students WHERE id=$1', [req.params.id]
    );
    if (!s.rows.length) return res.status(404).json({ error: 'Student not found.' });
    await pool.query('DELETE FROM users WHERE id=$1', [s.rows[0].user_id]);
    res.json({ message: `Student "${s.rows[0].name}" deleted successfully.` });
  } catch (err) {
    console.error('DELETE /students/:id:', err);
    res.status(500).json({ error: 'Server error.' });
  }
});

module.exports = router;
