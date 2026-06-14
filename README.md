# 📚 EduTrack v3 — Student Management System

Full-stack Student Management System with **Admin**, **Teacher**, and **Student** roles,
**Teacher Management**, **Standard-segregated student views**, and **auto-generated enrollment numbers**.

---

## 🗂️ Project Structure

```
student-mgmt/
├── backend/
│   ├── db/
│   │   └── index.js              ← DB pool, full schema migration, enrollment generator
│   ├── middleware/
│   │   └── auth.js               ← JWT verify + requireTeacher + requireAdmin guards
│   ├── routes/
│   │   ├── auth.js               ← POST /api/auth/login
│   │   ├── students.js           ← Full CRUD + /counts + /next-enrollment
│   │   └── teachers.js           ← Full CRUD for teacher accounts/profiles
│   ├── server.js                 ← Express entry point
│   ├── .env                      ← DB + JWT config
│   └── package.json
├── frontend/
│   ├── css/style.css             ← Complete dark-theme design system
│   ├── js/app.js                 ← All UI logic (admin, teacher, student views)
│   └── index.html                ← Single-page app shell
├── migration_v3.sql              ← Manual migration for existing v1/v2 DBs
├── start.sh                      ← Linux/macOS one-click start
├── start.bat                     ← Windows one-click start
└── README.md
```

---

## ⚡ Quick Start

### Prerequisites
- **Node.js** v18+ → https://nodejs.org
- **PostgreSQL** 14+ (pgAdmin password: `Rudra123`)

### Step 1 — Create database
In pgAdmin or psql:
```sql
CREATE DATABASE student_management;
```

### Step 2 — Run

**Linux / macOS:**
```bash
chmod +x start.sh && ./start.sh
```

**Windows:**
```
Double-click start.bat
```

**Manual:**
```bash
cd backend
npm install
node server.js
```

### Step 3 — Open
```
http://localhost:5000
```

---

## 🔐 Login Credentials

| Role    | Username    | Password     | Access                         |
|---------|-------------|--------------|-------------------------------|
| Admin   | `admin`     | `admin123`   | Full access + Teacher management |
| Teacher | `teacher01` | `teacher123` | Manage students                |
| Student | (set by teacher) | (set by teacher) | View own profile          |

---

## 🗄️ Database Schema (v3)

```sql
users (id, username, password_hash, role[admin|teacher|student], created_at)

teacher_profiles (
  id, user_id FK, full_name, employee_id UNIQUE,
  email UNIQUE, phone, department, qualification,
  created_at, updated_at
)

students (
  id, user_id FK, name, enrollment_no UNIQUE,
  standard[1-12], grade, created_at, updated_at
)

subjects (id, student_id FK, subject_name, marks[0-100])

enrollment_sequences (standard PK[1-12], last_seq)
```

### Enrollment Number Format
```
Standard 1  → STD1001, STD1002, STD1003 …
Standard 8  → STD8001, STD8002 …
Standard 12 → STD12001, STD12002 …
```
Auto-generated using `SELECT FOR UPDATE` — race-condition safe.

### Auto Grade Computation
| Average Marks | Grade |
|---------------|-------|
| ≥ 90 | A+ |
| ≥ 80 | A  |
| ≥ 70 | B+ |
| ≥ 60 | B  |
| ≥ 50 | C  |
| ≥ 40 | D  |
| < 40 | F  |

---

## 👑 Admin Features

| Feature | Detail |
|---------|--------|
| Dashboard overview | Total students, active standards bar chart, teacher list, grade summary |
| Student management | All teacher features below |
| **Teacher management** | Add / Edit / Delete teacher accounts with full profiles |
| Teacher search | Filter by name, employee ID, email, department |
| Teacher cards | Rich card view: name, employee ID, email, phone, qualification, username |

## 👩‍🏫 Teacher Features

| Feature | Detail |
|---------|--------|
| Students by standard | 13-tab view: All + 1st–12th with live count badges |
| Add student | Standard dropdown, auto-enrollment preview, subjects & marks |
| Edit student | Name, username, password (optional), standard, subjects — all fields |
| Delete student | Confirmation modal |
| Sort & search | Sort by name/standard/enrollment/marks/grade · ASC/DESC · live search |
| Per-standard counts | Count badge on each standard tab, updated after every change |

## 🎓 Student Features

| Feature | Detail |
|---------|--------|
| Profile view | Name, enrollment, standard, grade badge |
| Stats | Average marks, subject count, highest score, grade |
| Subject cards | Per-subject progress bars with colour coding |
| Edit name | Only field students can change |

---

## 🔌 API Reference

### Auth
| Method | Endpoint | Body |
|--------|----------|------|
| POST | `/api/auth/login` | `{username, password}` |

### Students
| Method | Endpoint | Role | Notes |
|--------|----------|------|-------|
| GET | `/api/students` | All | `?sortBy&order&standard&search` |
| GET | `/api/students/counts` | Teacher/Admin | Per-standard counts |
| GET | `/api/students/next-enrollment` | Teacher/Admin | `?standard=N` preview |
| GET | `/api/students/:id` | All | Single student |
| POST | `/api/students` | Teacher/Admin | Create + auto-enrollment |
| PUT | `/api/students/:id` | Teacher/Admin | Full update |
| PUT | `/api/students/:id` | Student | Name only |
| DELETE | `/api/students/:id` | Teacher/Admin | Cascades everything |

### Teachers (Admin only)
| Method | Endpoint | Notes |
|--------|----------|-------|
| GET | `/api/teachers` | `?search&department` |
| GET | `/api/teachers/departments` | Distinct dept list for dropdown |
| GET | `/api/teachers/:id` | Single teacher |
| POST | `/api/teachers` | Create account + profile |
| PUT | `/api/teachers/:id` | Full update |
| DELETE | `/api/teachers/:id` | Cascades user + profile |

---

## 🛠️ Upgrading from v1/v2

The server **auto-migrates on startup** — just run it. For manual migration:
```
pgAdmin → Query Tool → open migration_v3.sql → Run (F5)
```

---

## ⚙️ Environment Variables (`backend/.env`)

```
PORT=5000
DB_HOST=localhost
DB_PORT=5432
DB_NAME=student_management
DB_USER=postgres
DB_PASSWORD=Rudra123
JWT_SECRET=student_mgmt_secret_key_rudra_2024
JWT_EXPIRES_IN=24h
```
