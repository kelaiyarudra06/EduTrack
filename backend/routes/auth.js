/**
 * routes/auth.js — EduTrack v3
 * POST /api/auth/login  (admin | teacher | student)
 */
const express  = require('express');
const router   = express.Router();
const bcrypt   = require('bcryptjs');
const jwt      = require('jsonwebtoken');
const { pool } = require('../db');
require('dotenv').config();

router.post('/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password)
    return res.status(400).json({ error: 'Username and password are required.' });

  try {
    const result = await pool.query('SELECT * FROM users WHERE username=$1', [username.trim()]);
    if (!result.rows.length)
      return res.status(401).json({ error: 'Invalid credentials.' });

    const user  = result.rows[0];
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ error: 'Invalid credentials.' });

    let studentId = null, standard = null, teacherProfileId = null;

    if (user.role === 'student') {
      const s = await pool.query('SELECT id, standard FROM students WHERE user_id=$1', [user.id]);
      if (s.rows.length) { studentId = s.rows[0].id; standard = s.rows[0].standard; }
    }

    if (user.role === 'teacher') {
      const tp = await pool.query('SELECT id FROM teacher_profiles WHERE user_id=$1', [user.id]);
      if (tp.rows.length) teacherProfileId = tp.rows[0].id;
    }

    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role,
        studentId, standard, teacherProfileId },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN }
    );

    res.json({ token, role: user.role, username: user.username,
               studentId, standard, teacherProfileId });
  } catch (err) {
    console.error('POST /auth/login:', err);
    res.status(500).json({ error: 'Server error.' });
  }
});

module.exports = router;
