# Server tests — Smart Attendance AI

Real tests for the Express server. Zero new dependencies: the runner is
Node's built-in `node:test` and HTTP calls use the built-in `fetch`
(Node 18+ required; the repo's `engines` field still says >=14, which
predates `node:test` — run CI on Node 20).

## Run

```bash
cd student-attendance-system/server
npm install   # once, installs the server's existing dependencies
npm test      # node --test test/api.test.js test/services.test.js
              # (files listed explicitly: plain `node --test` would also
              # execute the helper modules fakes.js/setup.js as vacuous tests)
```

## What is tested

| File | Coverage |
|---|---|
| `api.test.js` (51 tests) | Real Express app in-process on an ephemeral port: `/api/health`, unknown-route 404, auth middleware (missing / malformed / non-Bearer / unknown-teacher tokens → 401), register + login (happy path, duplicate email, missing fields, wrong password), students CRUD + CSV download + face registration, manual attendance (mark, update-same-day, today/list/by-date, CSV, reset), face attendance (mocked recognition: mark, already-marked, no-face, unknown student, multi-face, face-status), teacher profile + change password. |
| `services.test.js` (10 tests) | `jwtService` (sign/verify round-trip, garbage → null, foreign secret → null, decode, distinct tokens) and `csvService` (student list, full attendance Present/Absent, attendance CSV capitalisation). |

## What is mocked — and why

- **MongoDB** → in-memory fakes (`fakes.js`). `src/app.js` calls
  `connectDB()` at import time and `process.exit(1)`s when the connection
  fails, so `src/config/db.js` is stubbed to a no-op and the three Mongoose
  models are swapped for fake models with the same query-chaining surface
  (`.select()/.sort()/.populate()`). Passwords are still hashed with the
  real `bcryptjs`, exactly like the real `Teacher` `pre('save')` hook.
- **Python face API (InsightFace)** → scripted `axios` responses
  (`fakes.faceApi`). The face service, its models and any webcam are never
  started. Tests cover the Node side of the boundary only: missing image
  → 400, recognition failure → 400, API down → student still created with
  a `faceWarning` (the non-blocking design in `addStudent`).
- **No MongoDB, no Python, no webcam, no network** is needed to run these.

## Known real bugs found by this suite (failing tests, not test bugs)

These four tests assert the correct behaviour (400) and currently fail
against the live code (500). Fix the handlers; do not weaken the tests.

1. `POST /api/auth/register` with a missing required field → 500, should
   be 400. No input validation; `src/controllers/authController.js`
   `register` lets Mongoose throw a ValidationError.
2. `POST /api/students` with a missing required field → 500, should be
   400. Same cause; `src/controllers/studentController.js` `addStudent`.
3. `POST /api/attendance` with no `records` array → 500, should be 400.
   `for...of` over `undefined` throws a TypeError;
   `src/controllers/attendanceController.js` `takeAttendance`.
4. `POST /api/attendance/face` when the face API answers `success: true`
   but with no `students` array → 500, should be 400.
   `faceResult.students[0]` on `undefined`;
   `src/controllers/attendanceController.js` `takeFaceAttendance`.

## Related findings (not covered by tests)

- `src/utils/validators.js` requires `express-validator`, which is **not**
  in `server/package.json`, and nothing in `src/` requires `validators.js`
  — it is dead code that cannot even be loaded. Either add
  `express-validator` and wire the validators into the routes (which
  would also fix bugs 1–2 above), or delete the file.
- `src/utils/helpers.js` requires `bcrypt` (not `bcryptjs`), which is also
  not in `package.json` — same situation: dead code, nothing requires it.
- `src/services/uploadService.js` is not required by any route or
  controller either.
- No hardcoded secrets were found in `server/src` (JWT secret comes from
  `process.env.JWT_SECRET` with no fallback).
