/**
 * Unit tests for the server's pure services: jwtService + csvService.
 *
 * These need no Express app, no DB, and no face API — they import the real
 * modules directly. JWT_SECRET is a throwaway test-only value.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'test-only-jwt-secret-not-a-real-secret';
process.env.JWT_EXPIRES_IN = '7d';

const jwtService = require('../src/services/jwtService');
const {
    generateAttendanceCSV,
    generateFullAttendanceCSV,
    generateStudentListCSV,
} = require('../src/services/csvService');

// ── jwtService ───────────────────────────────────────────────────────────────

test('jwtService: generateToken + verifyToken round-trip the teacher id', () => {
    const token = jwtService.generateToken('testid000001');
    assert.equal(typeof token, 'string');
    const decoded = jwtService.verifyToken(token);
    assert.equal(decoded.id, 'testid000001');
});

test('jwtService: verifyToken returns null for garbage input', () => {
    assert.equal(jwtService.verifyToken('not-a-token'), null);
    assert.equal(jwtService.verifyToken(''), null);
    assert.equal(jwtService.verifyToken(null), null);
});

test('jwtService: verifyToken returns null for a token signed with another secret', () => {
    const jwt = require('jsonwebtoken');
    const foreign = jwt.sign({ id: 'testid000001' }, 'a-different-secret', { expiresIn: '7d' });
    assert.equal(jwtService.verifyToken(foreign), null);
});

test('jwtService: decodeToken returns the payload without verifying', () => {
    const token = jwtService.generateToken('testid000042');
    const payload = jwtService.decodeToken(token);
    assert.equal(payload.id, 'testid000042');
    assert.equal(typeof payload.exp, 'number');
});

test('jwtService: tokens for different teachers differ', () => {
    const a = jwtService.generateToken('testid000001');
    const b = jwtService.generateToken('testid000002');
    assert.notEqual(a, b);
    assert.equal(jwtService.verifyToken(a).id, 'testid000001');
    assert.equal(jwtService.verifyToken(b).id, 'testid000002');
});

// ── csvService ───────────────────────────────────────────────────────────────

const sampleStudents = [
    { studentId: 'STU001', name: 'Asha Verma', email: 'asha@test.local', class: '10', section: 'A' },
    { studentId: 'STU002', name: 'Rohan Kumar', email: '', class: '10', section: 'B' },
];

test('csvService: generateStudentListCSV has the header and one row per student', () => {
    const csv = generateStudentListCSV(sampleStudents);
    const lines = csv.trim().split('\n');
    assert.equal(lines[0], 'S.No,Student ID,Name,Email,Class,Section');
    assert.equal(lines.length, 3);
    assert.match(lines[1], /STU001,Asha Verma,asha@test\.local,10,A/);
    // Missing email falls back to 'N/A'.
    assert.match(lines[2], /STU002,Rohan Kumar,N\/A,10,B/);
});

test('csvService: generateStudentListCSV with no students returns only the header', () => {
    const csv = generateStudentListCSV([]);
    assert.equal(csv.trim(), 'S.No,Student ID,Name,Email,Class,Section');
});

test('csvService: generateFullAttendanceCSV marks present students Present, the rest Absent', () => {
    const records = [
        { studentRollNo: 'STU001', studentName: 'Asha Verma', status: 'present', markedAt: new Date() },
    ];
    const csv = generateFullAttendanceCSV(sampleStudents, records, new Date());
    const lines = csv.trim().split('\n');
    assert.equal(lines[0], 'S.No,Student ID,Name,Class,Section,Status,Time Marked');
    assert.match(lines[1], /STU001,Asha Verma,10,A,Present,/);
    assert.match(lines[2], /STU002,Rohan Kumar,10,B,Absent,-/);
});

test('csvService: generateFullAttendanceCSV with no records marks everyone Absent', () => {
    const csv = generateFullAttendanceCSV(sampleStudents, [], new Date());
    assert.match(csv, /STU001,Asha Verma,10,A,Absent,-/);
    assert.match(csv, /STU002,Rohan Kumar,10,B,Absent,-/);
});

test('csvService: generateAttendanceCSV capitalises the status and numbers rows', () => {
    const records = [
        { studentRollNo: 'STU001', studentName: 'Asha Verma', status: 'present', markedAt: new Date('2026-11-29T09:00:00') },
        { studentRollNo: 'STU002', studentName: 'Rohan Kumar', status: 'absent', markedAt: new Date('2026-11-29T09:01:00') },
    ];
    const csv = generateAttendanceCSV(records, new Date('2026-11-29'));
    const lines = csv.trim().split('\n');
    assert.equal(lines[0], 'S.No,Student ID,Name,Status,Time');
    assert.match(lines[1], /^1,STU001,Asha Verma,Present,/);
    assert.match(lines[2], /^2,STU002,Rohan Kumar,Absent,/);
});
