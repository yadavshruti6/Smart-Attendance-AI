/**
 * Test setup for the Smart Attendance AI server suite.
 *
 * Installs the in-memory fakes (see fakes.js) into Node's require cache
 * BEFORE the real app is loaded, then boots the real Express app on an
 * ephemeral port. No MongoDB, no Python face API, no webcam, no network.
 *
 * Env vars are test-only dummy values. JWT_SECRET here is a throwaway
 * string used only inside this test process — it is not a real secret.
 */

const path = require('path');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-jwt-secret-not-a-real-secret';
process.env.JWT_EXPIRES_IN = '7d';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/smart-attendance-test-unused';
process.env.FACE_API_URL = 'http://127.0.0.1:9/api';
process.env.PORT = '0';

const serverDir = path.join(__dirname, '..');
const fakes = require('./fakes');

/** Install a fake module in require.cache so later require() calls get it. */
function stubModule(resolvedPath, exportsValue) {
    require.cache[resolvedPath] = {
        id: resolvedPath,
        filename: resolvedPath,
        loaded: true,
        exports: exportsValue,
    };
}

// src/app.js calls connectDB() at import time and process.exit(1)s when the
// connection fails. Stub it to a no-op: tests must never touch MongoDB.
stubModule(path.join(serverDir, 'src/config/db.js'), async () => {});

// Swap the three Mongoose models for in-memory fakes.
stubModule(path.join(serverDir, 'src/models/Teacher.js'), fakes.Teacher);
stubModule(path.join(serverDir, 'src/models/Student.js'), fakes.Student);
stubModule(path.join(serverDir, 'src/models/Attendance.js'), fakes.Attendance);

// Stub the HTTP boundary to the Python face API (axios) — the face service
// itself is never started; see fakes.faceApi for the scripted responses.
stubModule(require.resolve('axios'), fakes.axiosStub);

const app = require('../src/app');
const { generateToken } = require('../src/services/jwtService');

let server;
let baseUrl;

async function start() {
    if (server) return baseUrl;
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    return baseUrl;
}

async function stop() {
    if (server) {
        await new Promise((resolve) => server.close(resolve));
        server = null;
        baseUrl = null;
    }
}

/** Reset the fake DB + scripted face-API responses between tests. */
function reset() {
    fakes.resetAll();
}

/**
 * Create a teacher directly in the fake DB and return an auth token for them.
 * Used by tests that need an authenticated request without going through
 * the register endpoint first.
 */
async function makeTeacher(overrides = {}) {
    const teacher = await fakes.Teacher.create({
        name: 'Test Teacher',
        email: 'teacher@test.local',
        password: 'password123',
        subject: 'Mathematics',
        ...overrides,
    });
    return { teacher, token: generateToken(teacher._id) };
}

/** Minimal fetch wrapper for the API under test. */
async function req(method, urlPath, { token, body, headers = {} } = {}) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers: {
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
        json = JSON.parse(text);
    } catch {
        json = null;
    }
    return { status: res.status, headers: res.headers, text, json };
}

module.exports = {
    start,
    stop,
    reset,
    makeTeacher,
    req,
    get baseUrl() {
        return baseUrl;
    },
    fakes,
    models: {
        Teacher: fakes.Teacher,
        Student: fakes.Student,
        Attendance: fakes.Attendance,
    },
};
