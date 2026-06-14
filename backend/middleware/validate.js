/**
 * middleware/validate.js — EduTrack v4
 * Centralised, reusable validation helpers.
 * Used by both teachers.js and students.js routes.
 */

/* ── Primitives ──────────────────────────────────────────────────────── */

/** Trim a string; return '' when falsy */
const str = v => (v ?? '').toString().trim();

/** Parse integer; return NaN when invalid */
const int = v => parseInt(v, 10);

/** True when s is a non-empty string after trim */
const present = s => str(s).length > 0;

/** True for valid email */
const isEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str(s));

/**
 * Validate a phone number:
 *   – digits only (spaces / dashes stripped for check)
 *   – 10 digits exactly  (Indian mobile standard)
 *   – optional leading +91 or 0 is allowed, still must resolve to 10 core digits
 */
const isPhone = s => {
  const digits = str(s).replace(/[\s\-().+]/g, '');
  // Allow optional country code prefix (91 for India)
  const core = digits.startsWith('91') && digits.length === 12
    ? digits.slice(2)
    : digits.startsWith('0') && digits.length === 11
      ? digits.slice(1)
      : digits;
  return /^\d{10}$/.test(core);
};

/** True when password meets minimum security: 6+ chars, at least 1 letter + 1 digit */
const isStrongPassword = p => {
  const s = str(p);
  return s.length >= 6 && /[a-zA-Z]/.test(s) && /\d/.test(s);
};

/** Sanitise a plain-text string (strip dangerous characters) */
const sanitise = s => str(s).replace(/[<>"'`]/g, '');

/* ── Teacher validation ──────────────────────────────────────────────── */
const validateTeacher = (body, isCreate = true) => {
  const errors = [];

  const fullName     = str(body.full_name);
  const employeeId   = str(body.employee_id);
  const email        = str(body.email);
  const phone        = str(body.phone);
  const department   = str(body.department);
  const qualification= str(body.qualification);
  const username     = str(body.username);
  const password     = str(body.password);

  /* Full name */
  if (!present(fullName))
    errors.push('Full name is required.');
  else if (fullName.length < 2)
    errors.push('Full name must be at least 2 characters.');
  else if (fullName.length > 150)
    errors.push('Full name must not exceed 150 characters.');
  else if (!/^[a-zA-Z\s.'-]+$/.test(fullName))
    errors.push('Full name may only contain letters, spaces, dots, hyphens and apostrophes.');

  /* Employee ID */
  if (!present(employeeId))
    errors.push('Employee ID is required.');
  else if (!/^[A-Za-z0-9\-_]{2,20}$/.test(employeeId))
    errors.push('Employee ID must be 2–20 alphanumeric characters (hyphens/underscores allowed).');

  /* Email */
  if (!present(email))
    errors.push('Email address is required.');
  else if (!isEmail(email))
    errors.push('Please enter a valid email address (e.g. teacher@school.edu).');
  else if (email.length > 150)
    errors.push('Email must not exceed 150 characters.');

  /* Phone (optional but validated when provided) */
  if (present(phone) && !isPhone(phone))
    errors.push('Phone number must be exactly 10 digits (e.g. 9876543210).');

  /* Department (optional) */
  if (present(department) && department.length > 100)
    errors.push('Department must not exceed 100 characters.');

  /* Qualification (optional) */
  if (present(qualification) && qualification.length > 150)
    errors.push('Qualification must not exceed 150 characters.');

  /* Username */
  if (!present(username))
    errors.push('Username is required.');
  else if (username.length < 3)
    errors.push('Username must be at least 3 characters.');
  else if (username.length > 100)
    errors.push('Username must not exceed 100 characters.');
  else if (!/^[a-zA-Z0-9._\-]+$/.test(username))
    errors.push('Username may only contain letters, digits, dots, hyphens and underscores.');

  /* Password — required on create, optional on update */
  if (isCreate) {
    if (!present(password))
      errors.push('Password is required.');
    else if (!isStrongPassword(password))
      errors.push('Password must be at least 6 characters and contain at least one letter and one digit.');
  } else if (present(password)) {
    if (!isStrongPassword(password))
      errors.push('New password must be at least 6 characters and contain at least one letter and one digit.');
  }

  return errors;
};

/* ── Student validation ──────────────────────────────────────────────── */
const validateStudent = (body, isCreate = true) => {
  const errors = [];

  const name     = str(body.name);
  const username = str(body.username);
  const password = str(body.password);
  const stdRaw   = body.standard;
  const subjects = body.subjects;

  /* Name */
  if (!present(name))
    errors.push('Student name is required.');
  else if (name.length < 2)
    errors.push('Student name must be at least 2 characters.');
  else if (name.length > 150)
    errors.push('Student name must not exceed 150 characters.');
  else if (!/^[a-zA-Z\s.'-]+$/.test(name))
    errors.push('Student name may only contain letters, spaces, dots, hyphens and apostrophes.');

  /* Standard */
  const std = int(stdRaw);
  if (isNaN(std) || std < 1 || std > 12)
    errors.push('Standard must be a number between 1 and 12.');

  /* Username (required on create; optional edit handled separately) */
  if (!present(username))
    errors.push('Username is required.');
  else if (username.length < 3)
    errors.push('Username must be at least 3 characters.');
  else if (username.length > 100)
    errors.push('Username must not exceed 100 characters.');
  else if (!/^[a-zA-Z0-9._\-]+$/.test(username))
    errors.push('Username may only contain letters, digits, dots, hyphens and underscores.');

  /* Password */
  if (isCreate) {
    if (!present(password))
      errors.push('Password is required.');
    else if (!isStrongPassword(password))
      errors.push('Password must be at least 6 characters and contain at least one letter and one digit.');
  } else if (present(password)) {
    if (!isStrongPassword(password))
      errors.push('New password must be at least 6 characters with at least one letter and one digit.');
  }

  /* Subjects (optional) */
  if (subjects && Array.isArray(subjects)) {
    subjects.forEach((sub, i) => {
      if (!str(sub.subject_name))
        errors.push(`Subject #${i + 1}: name is required.`);
      else if (str(sub.subject_name).length > 100)
        errors.push(`Subject #${i + 1}: name must not exceed 100 characters.`);

      const marks = int(sub.marks);
      if (isNaN(marks) || marks < 0 || marks > 100)
        errors.push(`Subject #${i + 1}: marks must be between 0 and 100.`);
    });

    const names = subjects.map(s => str(s.subject_name).toLowerCase()).filter(Boolean);
    if (new Set(names).size !== names.length)
      errors.push('Duplicate subject names are not allowed.');
  }

  return errors;
};

/* ── Student name-only (student self-edit) ───────────────────────────── */
const validateStudentName = body => {
  const errors = [];
  const name = str(body.name);
  if (!present(name))         errors.push('Name is required.');
  else if (name.length < 2)   errors.push('Name must be at least 2 characters.');
  else if (name.length > 150) errors.push('Name must not exceed 150 characters.');
  else if (!/^[a-zA-Z\s.'-]+$/.test(name))
    errors.push('Name may only contain letters, spaces, dots, hyphens and apostrophes.');
  return errors;
};

module.exports = {
  str, int, present, isEmail, isPhone, isStrongPassword, sanitise,
  validateTeacher, validateStudent, validateStudentName,
};
