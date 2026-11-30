# Smart Attendance System

A modern, AI-powered attendance management system featuring **face recognition** technology. Built with React, Node.js, and Python — run the entire project with a **single command**.

## Status

**Working locally — not deployed by design.** This project is intentionally never deployed (face-recognition data of real students must not sit on a public server). Run it locally only. There is no live demo, and none is planned.

Verified 30 Nov 2026: **61/61 server tests passing** and the client build passes.

## Quick start

```bash
# 1. Install all dependencies (Node.js + Python)
npm run setup

# 2. Start everything with one command
npm run dev
```

Three services start automatically:

| Service | URL |
|---------|-----|
| Face Recognition API (Python) | http://localhost:5001 |
| Node.js API | http://localhost:5000 |
| React Frontend | http://localhost:5173 |

## How it works

The React client calls the Express API with a JWT (issued at login). For face attendance, the API forwards the camera frame to the Python service, which detects faces with InsightFace `buffalo_l`, extracts 512-dimensional embeddings, and matches them against enrolled students by cosine similarity. Matches above the 0.5 threshold are written to MongoDB as attendance records.

```text
Teacher / webcam → React client (:5173) → Express API (:5000, JWT + bcrypt)
  → MongoDB (teachers, students, attendance)
  → Python Face API (:5001, InsightFace buffalo_l, 512-dim embeddings)
  → attendance record in MongoDB
```

## Features

### Face recognition (AI-powered)

- InsightFace `buffalo_l` model — face detection + 512-dimensional embeddings
- Real-time webcam capture with live preview
- Cosine-similarity matching against enrolled students (0.5 threshold)
- Single-face and multi-face recognition flows
- Face enrolment during student registration

### Attendance management

- Mark attendance by face recognition or manually
- Attendance history, filtering, and CSV export
- Per-student attendance records

### User management

- Teacher registration and login (JWT auth, bcrypt-hashed passwords)
- Student management — add, list, edit, and register faces
- Change-password and profile management

## Prerequisites

| Requirement | Version | Notes |
|-------------|---------|-------|
| Node.js | ≥ 14.0.0 | For server and client |
| Python | ≥ 3.8 | For face recognition API |
| MongoDB | Atlas or local | Connection string in `.env` |
| Webcam | — | Required for live face recognition |

## Installation

### 1. Clone the repository

```bash
git clone https://github.com/yadavshruti6/Smart-Attendance-AI.git
cd Smart-Attendance-AI
```

### 2. Install all dependencies at once

```bash
npm run setup
```

This installs Node.js packages for root, server, and client, then runs `pip install` for Python.

### 3. Configure environment variables

Edit `student-attendance-system/server/.env`:

```env
PORT=5000
MONGODB_URI=mongodb+srv://<user>:<pass>@cluster.mongodb.net/attendance_system
JWT_SECRET=your-secret-key
JWT_EXPIRES_IN=7d
FACE_API_URL=http://localhost:5001/api
```

Edit `student-attendance-system/client/.env`:

```env
VITE_API_URL=http://localhost:5000/api
VITE_API_BASE_URL=http://localhost:5000
```

### 4. Run the project

```bash
npm run dev
```

## Available scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start all 3 services (Python + Node + React) |
| `npm run setup` | Install all dependencies (Node + Python) |
| `npm run install:all` | Install Node.js dependencies only |
| `npm run install:python` | Install Python dependencies only |

## Project structure

```text
├── package.json                          # Root orchestrator (run all commands here)
├── README.md
└── student-attendance-system/
    ├── client/                           # React + Vite frontend
    │   └── src/
    │       ├── components/Auth/          # Login, Register, ChangePassword
    │       ├── components/Dashboard/     # Stats overview
    │       ├── components/Students/      # Student list, add, face register
    │       └── components/Attendance/    # Face recognition camera
    ├── server/                           # Express API + MongoDB
    │   └── src/
    │       ├── routes/                   # auth, teacher, students, attendance
    │       ├── models/                   # Teacher, Student, Attendance
    │       └── middleware/               # JWT auth
    └── face-api/                         # Python Flask face-recognition service
        └── InsightFace buffalo_l
```

## Face recognition model

- **Model:** InsightFace `buffalo_l` (detection + recognition sub-models)
- **Embeddings:** 512-dimensional, compared by cosine similarity
- **Match threshold:** 0.5
- **Enrolment:** a face photo is captured at student registration and its embedding is stored in MongoDB
- **Recognition:** a webcam frame is embedded and matched against all enrolled students

## Tech stack

| Layer | Technologies |
|---|---|
| Frontend | React, Vite, JavaScript |
| Backend | Node.js, Express, MongoDB (Mongoose), JWT, bcrypt |
| Face recognition | Python, Flask, InsightFace (`buffalo_l`), OpenCV |
| Auth | JWT (7-day expiry), bcrypt password hashing |

## API reference

All server routes except auth require a JWT (`Authorization: Bearer <token>`).

- **Auth** (`/api/auth`) — register, login, change password
- **Teacher** (`/api/teacher`) — teacher profile (JWT required)
- **Students** (`/api/students`) — CRUD + face enrolment (JWT required)
- **Attendance** (`/api/attendance`) — mark, list, export CSV (JWT required)
- **Face Recognition API** (Python, port 5001) — detect faces, extract embeddings, match against enrolled students

## Testing

Verified 30 Nov 2026:

```bash
# Server tests (51 API + 10 service tests)
cd student-attendance-system/server
npm test        # 61/61 passing

# Client build
cd student-attendance-system/client
npm run build   # passes
```

## Known limitations

- **Not deployed by design** — face data of real students must not be hosted publicly. Local use only.
- Requires a webcam for face recognition and a MongoDB connection (Atlas or local).
- Face matching depends on enrolment-photo quality and lighting.

## License

MIT License

---

## Author

Built by **Shruti Yadav** — B.Tech ECE, IIIT Kota (Class of 2027). [GitHub](https://github.com/yadavshruti6) · [LinkedIn](https://www.linkedin.com/in/shruti-yadav-57108a2a3/)
