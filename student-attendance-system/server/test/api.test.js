/**
 * HTTP tests for the Smart Attendance AI Express server.
 *
 * Runs the REAL Express app (`src/app.js`) in-process on an ephemeral port
 * with `node:test` and the built-in `fetch` — no extra test dependencies.
 * MongoDB is replaced by the in-memory fakes in fakes.js and the Python
 * face API is replaced by scripted axios responses (see setup.js).
 *
 * Run: `npm test` (from student-attendance-system/server)
 *
 * NOTE — known real bugs documented by failing tests in this file:
 *  - POST /api/auth/register with a missing required field returns 500
 *    instead of 400 (no input validation; src/controllers/authController.js
 *    `register` relies on Mongoose to throw).
 *  - POST /api/students with a missing required field returns 500 instead
 *    of 400 (same cause; src/controllers/studentController.js `addStudent`).
 *  - POST /api/attendance with no `records` array returns 500 instead of
 *    400 (`for...of` over undefined; src/controllers/attendanceController.js
 *    `takeAttendance`).
 *  - POST /api/attendance/face when the face API answers success:true but
 *    with no `students` array returns 500 instead of 400
 *    (`faceResult.students[0]` on undefined; same file, `takeFaceAttendance`).
 *  These tests assert the correct behaviour (400) and currently fail
 *  against the live code. Fix the handlers; do not weaken the tests.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const setup = require('./setup');
const { generateToken } = require('../src/services/jwtService');

const { req, reset, makeTeacher, fakes } = setup;

test.before(async () => {
    await setup.start();
});

test.after(async () => {
    await setup.stop();
});

test.beforeEach(() => {
    reset();
});

const todayStr = () => new Date().toISOString().split('T')[0];

async function authedTeacher() {
    return makeTeacher();
}

async function addStudentViaApi(token, overrides = {}) {
    const res = await req('POST', '/api/students', {
        token,
        body: {
            studentId: 'STU001',
            name: 'Asha Verma',
            email: 'asha@test.local',
            class: '10',
            section: 'A',
            ...overrides,
        },
    });
    assert.equal(res.status, 201, `addStudent failed: ${res.text}`);
    return res.json.student;
}

// ── Health + routing ─────────────────────────────────────────────────────────

test('GET /api/health returns 200 with a running message', async () => {
    const res = await req('GET', '/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
    assert.equal(res.json.message, 'Server is running');
});

test('unknown route returns 404 JSON, not an HTML page', async () => {
    const res = await req('GET', '/api/no-such-route');
    assert.equal(res.status, 404);
    assert.equal(res.json.success, false);
    assert.equal(res.json.message, 'Route not found');
});

// ── Auth middleware ──────────────────────────────────────────────────────────

test('GET /api/students without a token returns 401', async () => {
    const res = await req('GET', '/api/students');
    assert.equal(res.status, 401);
    assert.equal(res.json.success, false);
    assert.match(res.json.message, /No token provided/);
});

test('GET /api/auth/me without a token returns 401', async () => {
    const res = await req('GET', '/api/auth/me');
    assert.equal(res.status, 401);
    assert.equal(res.json.success, false);
});

test('GET /api/attendance without a token returns 401', async () => {
    const res = await req('GET', '/api/attendance');
    assert.equal(res.status, 401);
    assert.equal(res.json.success, false);
});

test('GET /api/teacher/profile without a token returns 401', async () => {
    const res = await req('GET', '/api/teacher/profile');
    assert.equal(res.status, 401);
    assert.equal(res.json.success, false);
});

test('a malformed token returns 401 "not valid or expired"', async () => {
    const res = await req('GET', '/api/students', {
        headers: { Authorization: 'Bearer this.is.not.a.jwt' },
    });
    assert.equal(res.status, 401);
    assert.match(res.json.message, /not valid or expired/);
});

test('a non-Bearer Authorization header is treated as no token (401)', async () => {
    const res = await req('GET', '/api/students', {
        headers: { Authorization: 'Token abc123' },
    });
    assert.equal(res.status, 401);
    assert.match(res.json.message, /No token provided/);
});

test('a valid token for a teacher that does not exist returns 401', async () => {
    const token = generateToken('testid999999');
    const res = await req('GET', '/api/students', { token });
    assert.equal(res.status, 401);
    assert.match(res.json.message, /Teacher not found/);
});

// ── Auth endpoints ───────────────────────────────────────────────────────────

test('POST /api/auth/register creates a teacher and returns a usable token', async () => {
    const res = await req('POST', '/api/auth/register', {
        body: { name: 'Neha Singh', email: 'neha@test.local', password: 'password123', subject: 'Physics' },
    });
    assert.equal(res.status, 201);
    assert.equal(res.json.success, true);
    assert.equal(typeof res.json.token, 'string');
    assert.equal(res.json.teacher.email, 'neha@test.local');

    const me = await req('GET', '/api/auth/me', { token: res.json.token });
    assert.equal(me.status, 200);
    assert.equal(me.json.teacher.email, 'neha@test.local');
});

test('POST /api/auth/register with an existing email returns 400', async () => {
    await makeTeacher({ email: 'dup@test.local' });
    const res = await req('POST', '/api/auth/register', {
        body: { name: 'Someone Else', email: 'dup@test.local', password: 'password123' },
    });
    assert.equal(res.status, 400);
    assert.match(res.json.message, /already registered/);
});

test('POST /api/auth/register with a missing password returns 400 (REAL BUG: currently 500)', async () => {
    const res = await req('POST', '/api/auth/register', {
        body: { name: 'No Password', email: 'nopass@test.local' },
    });
    assert.equal(res.status, 400);
});

test('POST /api/auth/login with missing fields returns 400', async () => {
    const res = await req('POST', '/api/auth/login', { body: { email: 'x@test.local' } });
    assert.equal(res.status, 400);
    assert.match(res.json.message, /provide email and password/);
});

test('POST /api/auth/login with an unknown email returns 401', async () => {
    const res = await req('POST', '/api/auth/login', {
        body: { email: 'ghost@test.local', password: 'password123' },
    });
    assert.equal(res.status, 401);
    assert.equal(res.json.message, 'Invalid credentials');
});

test('POST /api/auth/login with a wrong password returns 401', async () => {
    await makeTeacher({ email: 'login@test.local', password: 'password123' });
    const res = await req('POST', '/api/auth/login', {
        body: { email: 'login@test.local', password: 'wrongpassword' },
    });
    assert.equal(res.status, 401);
    assert.equal(res.json.message, 'Invalid credentials');
});

test('POST /api/auth/login with correct credentials returns 200 and a working token', async () => {
    await makeTeacher({ email: 'login2@test.local', password: 'password123' });
    const res = await req('POST', '/api/auth/login', {
        body: { email: 'login2@test.local', password: 'password123' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
    assert.equal(typeof res.json.token, 'string');

    const me = await req('GET', '/api/auth/me', { token: res.json.token });
    assert.equal(me.status, 200);
    assert.equal(me.json.teacher.email, 'login2@test.local');
});

// ── Students ─────────────────────────────────────────────────────────────────

test('GET /api/students returns an empty list when no students exist', async () => {
    const { token } = await authedTeacher();
    const res = await req('GET', '/api/students', { token });
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
    assert.equal(res.json.count, 0);
    assert.deepEqual(res.json.students, []);
});

test('POST /api/students creates a student (201)', async () => {
    const { token } = await authedTeacher();
    const student = await addStudentViaApi(token);
    assert.equal(student.studentId, 'STU001');
    assert.equal(student.name, 'Asha Verma');
});

test('POST /api/students with a duplicate studentId returns 400', async () => {
    const { token } = await authedTeacher();
    await addStudentViaApi(token);
    const res = await req('POST', '/api/students', {
        token,
        body: { studentId: 'STU001', name: 'Duplicate', email: 'dup2@test.local' },
    });
    assert.equal(res.status, 400);
    assert.match(res.json.message, /already exists/);
});

test('POST /api/students with a missing name returns 400 (REAL BUG: currently 500)', async () => {
    const { token } = await authedTeacher();
    const res = await req('POST', '/api/students', {
        token,
        body: { studentId: 'STU002', email: 'noname@test.local' },
    });
    assert.equal(res.status, 400);
});

test('GET /api/students/:id returns the student; unknown id returns 404', async () => {
    const { token } = await authedTeacher();
    const student = await addStudentViaApi(token);

    const found = await req('GET', `/api/students/${student._id}`, { token });
    assert.equal(found.status, 200);
    assert.equal(found.json.student.studentId, 'STU001');

    const missing = await req('GET', '/api/students/testid999999', { token });
    assert.equal(missing.status, 404);
    assert.match(missing.json.message, /Student not found/);
});

test('PUT /api/students/:id updates the student', async () => {
    const { token } = await authedTeacher();
    const student = await addStudentViaApi(token);
    const res = await req('PUT', `/api/students/${student._id}`, {
        token,
        body: { name: 'Asha Sharma', section: 'B' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.student.name, 'Asha Sharma');
    assert.equal(res.json.student.section, 'B');
});

test('GET /api/students/download/csv returns a CSV with header + student row', async () => {
    const { token } = await authedTeacher();
    await addStudentViaApi(token);
    const res = await req('GET', '/api/students/download/csv', { token });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/csv/);
    assert.match(res.text, /Student ID/);
    assert.match(res.text, /STU001/);
    assert.match(res.text, /Asha Verma/);
});

test('GET /api/students/download/csv with no students still returns a header-only CSV', async () => {
    const { token } = await authedTeacher();
    const res = await req('GET', '/api/students/download/csv', { token });
    assert.equal(res.status, 200);
    assert.match(res.text, /Student ID/);
    assert.doesNotMatch(res.text, /STU001/);
});

test('POST /api/students/:id/register-face without an image returns 400', async () => {
    const { token } = await authedTeacher();
    const student = await addStudentViaApi(token);
    const res = await req('POST', `/api/students/${student._id}/register-face`, {
        token,
        body: {},
    });
    assert.equal(res.status, 400);
    assert.match(res.json.message, /Face image is required/);
});

test('POST /api/students/:id/register-face with an image registers the face (mocked API)', async () => {
    const { token } = await authedTeacher();
    const student = await addStudentViaApi(token);
    const res = await req('POST', `/api/students/${student._id}/register-face`, {
        token,
        body: { faceImage: 'data:image/jpeg;base64,/9j/4AAQ==' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
    assert.deepEqual(res.json.student.faceEmbedding, [0.1, 0.2, 0.3]);
});

test('POST /api/students/:id/register-face for an unknown student returns 404', async () => {
    const { token } = await authedTeacher();
    const res = await req('POST', '/api/students/testid999999/register-face', {
        token,
        body: { faceImage: 'data:image/jpeg;base64,/9j/4AAQ==' },
    });
    assert.equal(res.status, 404);
    assert.match(res.json.message, /Student not found/);
});

test('POST /api/students with a face image still creates the student when the face API is down', async () => {
    const { token } = await authedTeacher();
    fakes.faceApi.failNext = '/add-student';
    const res = await req('POST', '/api/students', {
        token,
        body: {
            studentId: 'STU009',
            name: 'Face Down',
            email: 'facedown@test.local',
            faceImage: 'data:image/jpeg;base64,/9j/4AAQ==',
        },
    });
    assert.equal(res.status, 201);
    assert.equal(res.json.success, true);
    assert.match(res.json.faceWarning, /unavailable/i);
});

test('DELETE /api/students/:id deletes the student', async () => {
    const { token } = await authedTeacher();
    const student = await addStudentViaApi(token);
    const res = await req('DELETE', `/api/students/${student._id}`, { token });
    assert.equal(res.status, 200);
    assert.match(res.json.message, /deleted successfully/);

    const gone = await req('GET', `/api/students/${student._id}`, { token });
    assert.equal(gone.status, 404);
});

// ── Attendance (manual) ──────────────────────────────────────────────────────

test('POST /api/attendance marks attendance for a student (201)', async () => {
    const { token } = await authedTeacher();
    const student = await addStudentViaApi(token);
    const res = await req('POST', '/api/attendance', {
        token,
        body: {
            records: [{ studentId: student._id, status: 'present' }],
            subject: 'Mathematics',
            class: '10',
            section: 'A',
        },
    });
    assert.equal(res.status, 201);
    assert.equal(res.json.success, true);
    assert.equal(res.json.attendance.records.length, 1);
    assert.equal(res.json.attendance.records[0].studentName, 'Asha Verma');
    assert.equal(res.json.attendance.records[0].status, 'present');
});

test('POST /api/attendance with no records array returns 400 (REAL BUG: currently 500)', async () => {
    const { token } = await authedTeacher();
    const res = await req('POST', '/api/attendance', {
        token,
        body: { subject: 'Mathematics', class: '10', section: 'A' },
    });
    assert.equal(res.status, 400);
});

test('POST /api/attendance a second time updates the same day record instead of duplicating', async () => {
    const { token } = await authedTeacher();
    const student = await addStudentViaApi(token);
    const body = {
        records: [{ studentId: student._id, status: 'present' }],
        subject: 'Mathematics',
        class: '10',
        section: 'A',
    };
    assert.equal((await req('POST', '/api/attendance', { token, body })).status, 201);
    const second = await req('POST', '/api/attendance', {
        token,
        body: { ...body, records: [{ studentId: student._id, status: 'absent' }] },
    });
    assert.equal(second.status, 201);
    assert.equal(second.json.attendance.records.length, 1);
    assert.equal(second.json.attendance.records[0].status, 'absent');

    const today = await req('GET', '/api/attendance/today', { token });
    assert.equal(today.json.count, 1);
});

test('GET /api/attendance/today and GET /api/attendance list the marked day', async () => {
    const { token } = await authedTeacher();
    const student = await addStudentViaApi(token);
    await req('POST', '/api/attendance', {
        token,
        body: { records: [{ studentId: student._id, status: 'present' }], class: '10', section: 'A' },
    });

    const today = await req('GET', '/api/attendance/today', { token });
    assert.equal(today.status, 200);
    assert.equal(today.json.count, 1);

    const all = await req('GET', '/api/attendance', { token });
    assert.equal(all.status, 200);
    assert.equal(all.json.count, 1);
});

test('GET /api/attendance/date/:date returns the day record', async () => {
    const { token } = await authedTeacher();
    const student = await addStudentViaApi(token);
    await req('POST', '/api/attendance', {
        token,
        body: { records: [{ studentId: student._id, status: 'present' }], class: '10', section: 'A' },
    });
    const res = await req('GET', `/api/attendance/date/${todayStr()}`, { token });
    assert.equal(res.status, 200);
    assert.equal(res.json.count, 1);
});

test('GET /api/attendance/download/today with no students returns 404', async () => {
    const { token } = await authedTeacher();
    const res = await req('GET', '/api/attendance/download/today', { token });
    assert.equal(res.status, 404);
    assert.match(res.json.message, /No students found/);
});

test('GET /api/attendance/download/today returns a CSV with the student marked Present', async () => {
    const { token } = await authedTeacher();
    const student = await addStudentViaApi(token);
    await req('POST', '/api/attendance', {
        token,
        body: { records: [{ studentId: student._id, status: 'present' }], class: '10', section: 'A' },
    });
    const res = await req('GET', '/api/attendance/download/today', { token });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/csv/);
    assert.match(res.text, /STU001/);
    assert.match(res.text, /Present/);
});

test('DELETE /api/attendance/today resets the day', async () => {
    const { token } = await authedTeacher();
    const student = await addStudentViaApi(token);
    await req('POST', '/api/attendance', {
        token,
        body: { records: [{ studentId: student._id, status: 'present' }], class: '10', section: 'A' },
    });
    const res = await req('DELETE', '/api/attendance/today', { token });
    assert.equal(res.status, 200);
    assert.equal(res.json.deletedCount, 1);

    const today = await req('GET', '/api/attendance/today', { token });
    assert.equal(today.json.count, 0);
});

// ── Attendance (face recognition — API boundary mocked) ──────────────────────

test('POST /api/attendance/face without an image returns 400', async () => {
    const { token } = await authedTeacher();
    const res = await req('POST', '/api/attendance/face', { token, body: {} });
    assert.equal(res.status, 400);
    assert.match(res.json.message, /Image is required/);
});

test('POST /api/attendance/face marks the recognised student present (201)', async () => {
    const { token } = await authedTeacher();
    await addStudentViaApi(token); // STU001 — matches the mocked recognition
    const res = await req('POST', '/api/attendance/face', {
        token,
        body: { image: 'data:image/jpeg;base64,/9j/4AAQ==', subject: 'Mathematics', class: '10', section: 'A' },
    });
    assert.equal(res.status, 201);
    assert.equal(res.json.success, true);
    assert.equal(res.json.student.name, 'Asha Verma');
    assert.equal(res.json.student.studentId, 'STU001');
    assert.equal(res.json.student.confidence, 0.97);
});

test('POST /api/attendance/face twice for the same student reports alreadyMarked (200)', async () => {
    const { token } = await authedTeacher();
    await addStudentViaApi(token);
    const body = { image: 'data:image/jpeg;base64,/9j/4AAQ==', class: '10', section: 'A' };
    assert.equal((await req('POST', '/api/attendance/face', { token, body })).status, 201);
    const second = await req('POST', '/api/attendance/face', { token, body });
    assert.equal(second.status, 200);
    assert.equal(second.json.alreadyMarked, true);
    assert.match(second.json.message, /already marked present/);
});

test('POST /api/attendance/face when the face API finds no face returns 400', async () => {
    const { token } = await authedTeacher();
    await addStudentViaApi(token);
    fakes.faceApi.recognize = { success: false, message: 'No face detected in image' };
    const res = await req('POST', '/api/attendance/face', {
        token,
        body: { image: 'data:image/jpeg;base64,/9j/4AAQ==' },
    });
    assert.equal(res.status, 400);
    assert.match(res.json.message, /No face detected/);
});

test('POST /api/attendance/face when the face API succeeds but returns no students returns 400 (REAL BUG: currently 500)', async () => {
    const { token } = await authedTeacher();
    await addStudentViaApi(token);
    fakes.faceApi.recognize = { success: true };
    const res = await req('POST', '/api/attendance/face', {
        token,
        body: { image: 'data:image/jpeg;base64,/9j/4AAQ==' },
    });
    assert.equal(res.status, 400);
});

test('POST /api/attendance/face for a recognised student missing from the DB returns 404', async () => {
    const { token } = await authedTeacher();
    // No student created: STU001 is recognised by the mock but not in the DB.
    const res = await req('POST', '/api/attendance/face', {
        token,
        body: { image: 'data:image/jpeg;base64,/9j/4AAQ==' },
    });
    assert.equal(res.status, 404);
    assert.match(res.json.message, /Student not found in database/);
});

test('POST /api/attendance/face-multiple marks recognised students (mocked API)', async () => {
    const { token } = await authedTeacher();
    await addStudentViaApi(token);
    const res = await req('POST', '/api/attendance/face-multiple', {
        token,
        body: { image: 'data:image/jpeg;base64,/9j/4AAQ==', class: '10', section: 'A' },
    });
    assert.equal(res.status, 201);
    assert.equal(res.json.success, true);
    assert.equal(res.json.markedStudents.length, 1);
    assert.equal(res.json.markedStudents[0].studentId, 'STU001');
});

test('GET /api/attendance/face-status reports the mocked face API as running', async () => {
    const { token } = await authedTeacher();
    const res = await req('GET', '/api/attendance/face-status', { token });
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
});

// ── Teacher profile ──────────────────────────────────────────────────────────

test('GET /api/teacher/profile returns the logged-in teacher', async () => {
    const { token, teacher } = await authedTeacher();
    const res = await req('GET', '/api/teacher/profile', { token });
    assert.equal(res.status, 200);
    assert.equal(res.json.teacher.email, 'teacher@test.local');
    assert.equal(res.json.teacher.id, teacher._id);
});

test('PUT /api/teacher/profile updates name and subject', async () => {
    const { token } = await authedTeacher();
    const res = await req('PUT', '/api/teacher/profile', {
        token,
        body: { name: 'Renamed Teacher', subject: 'Physics' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.teacher.name, 'Renamed Teacher');
    assert.equal(res.json.teacher.subject, 'Physics');
});

test('PUT /api/teacher/change-password with missing fields returns 400', async () => {
    const { token } = await authedTeacher();
    const res = await req('PUT', '/api/teacher/change-password', {
        token,
        body: { currentPassword: 'password123' },
    });
    assert.equal(res.status, 400);
    assert.match(res.json.message, /provide current and new password/);
});

test('PUT /api/teacher/change-password with a short new password returns 400', async () => {
    const { token } = await authedTeacher();
    const res = await req('PUT', '/api/teacher/change-password', {
        token,
        body: { currentPassword: 'password123', newPassword: 'abc' },
    });
    assert.equal(res.status, 400);
    assert.match(res.json.message, /at least 6 characters/);
});

test('PUT /api/teacher/change-password with a wrong current password returns 401', async () => {
    const { token } = await authedTeacher();
    const res = await req('PUT', '/api/teacher/change-password', {
        token,
        body: { currentPassword: 'nottherightone', newPassword: 'newpass456' },
    });
    assert.equal(res.status, 401);
    assert.match(res.json.message, /Current password is incorrect/);
});

test('PUT /api/teacher/change-password with the right password works and the new password logs in', async () => {
    const { token } = await authedTeacher();
    const res = await req('PUT', '/api/teacher/change-password', {
        token,
        body: { currentPassword: 'password123', newPassword: 'newpass456' },
    });
    assert.equal(res.status, 200);
    assert.match(res.json.message, /Password changed successfully/);

    const login = await req('POST', '/api/auth/login', {
        body: { email: 'teacher@test.local', password: 'newpass456' },
    });
    assert.equal(login.status, 200);

    const oldLogin = await req('POST', '/api/auth/login', {
        body: { email: 'teacher@test.local', password: 'password123' },
    });
    assert.equal(oldLogin.status, 401);
});
