#!/bin/bash
# ═══════════════════════════════════════════════════
#  EduTrack v3 — Start Script (Linux / macOS)
# ═══════════════════════════════════════════════════
set -e

echo ""
echo "╔══════════════════════════════════════════════╗"
echo "║   EduTrack v3 — Student Management System    ║"
echo "╚══════════════════════════════════════════════╝"
echo ""

# ── Check Node.js ─────────────────────────────────
if ! command -v node &>/dev/null; then
  echo "❌  Node.js not found. Install from https://nodejs.org (v18+)"
  exit 1
fi
echo "✅  Node.js: $(node -v)"

# ── Check PostgreSQL ──────────────────────────────
if ! command -v psql &>/dev/null; then
  echo "❌  psql not found. Install PostgreSQL 14+ and add to PATH."
  exit 1
fi
echo "✅  PostgreSQL detected"

# ── Create database if needed ─────────────────────
echo ""
echo "📦  Setting up database…"
PGPASSWORD=Rudra123 psql -U postgres -h localhost \
  -c "CREATE DATABASE student_management;" 2>/dev/null \
  && echo "✅  Database created" \
  || echo "ℹ️   Database already exists — continuing"

# ── Install dependencies ──────────────────────────
echo ""
echo "📦  Installing backend dependencies…"
cd "$(dirname "$0")/backend"
npm install
echo "✅  Dependencies ready"

# ── Launch ────────────────────────────────────────
echo ""
echo "────────────────────────────────────────────────"
echo "  🌐  URL      : http://localhost:5000"
echo "  👑  Admin    : admin / admin123"
echo "  👩‍🏫  Teacher  : teacher01 / teacher123"
echo "  🎓  Students : created via teacher/admin panel"
echo "────────────────────────────────────────────────"
echo ""
node server.js
