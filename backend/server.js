/**
 * server.js — EduTrack v3
 */
const express = require('express');
const cors    = require('cors');
const path    = require('path');
require('dotenv').config();

const { initDB }       = require('./db');
const authRoutes       = require('./routes/auth');
const studentRoutes    = require('./routes/students');
const teacherRoutes    = require('./routes/teachers');

const app = express();
app.use(cors());
app.use(express.json());

/* Static frontend */
app.use(express.static(path.join(__dirname, '../frontend')));

/* API */
app.use('/api/auth',     authRoutes);
app.use('/api/students', studentRoutes);
app.use('/api/teachers', teacherRoutes);

app.get('/api/health', (_req, res) => res.json({ status: 'ok', time: new Date() }));

/* SPA fallback */
app.get('*', (_req, res) =>
  res.sendFile(path.join(__dirname, '../frontend/index.html'))
);

const PORT = process.env.PORT || 5000;
initDB().then(() => {
  app.listen(PORT, () => {
    console.log(`🚀  http://localhost:${PORT}`);
    console.log('👑  Admin  : admin / admin123');
    console.log('👩‍🏫  Teacher : teacher01 / teacher123');
  });
}).catch(err => { console.error(err); process.exit(1); });
