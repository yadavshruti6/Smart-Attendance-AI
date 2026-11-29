/**
 * In-memory fakes for the Smart Attendance AI server test suite.
 *
 * Why fakes exist:
 *  - The server has no MongoDB available in tests (and must not require one).
 *  - `src/app.js` calls `connectDB()` at import time and `process.exit(1)`s
 *    when the connection fails, so the DB module is stubbed to a no-op.
 *  - The Python face-recognition API (InsightFace, webcam, models) is never
 *    started; its HTTP boundary (`axios`) is stubbed instead.
 *
 * The fakes mirror the behaviour the real code relies on:
 *  - Mongoose-style chainable queries: `.select()`, `.sort()`, `.populate()`
 *    (all identity operations here) on a thenable object.
 *  - Minimal required-field validation on `create()`, matching the
 *    `required: [...]` rules in the real schemas (missing required field
 *    throws, which the controllers turn into a 500 — see test/README.md).
 *  - `Teacher.comparePassword()` uses the real `bcryptjs`, and passwords
 *    are hashed with `bcryptjs` on create/save, exactly like the real
 *    `pre('save')` hook in `src/models/Teacher.js`.
 *
 * Nothing here talks to a network, a database, or a webcam.
 */

const bcrypt = require('bcryptjs');

let seq = 1;
function newId() {
    return `testid${String(seq++).padStart(6, '0')}`;
}

/** Match a doc against a Mongoose-style filter ({ field: value, date: { $gte, $lte } }). */
function matches(doc, filter) {
    if (!filter) return true;
    return Object.entries(filter).every(([key, cond]) => {
        const val = doc[key];
        if (cond !== null && typeof cond === 'object' && !(cond instanceof Date) && !Array.isArray(cond)) {
            if (cond.$gte !== undefined && !(val >= cond.$gte)) return false;
            if (cond.$lte !== undefined && !(val <= cond.$lte)) return false;
            if (cond.$gt !== undefined && !(val > cond.$gt)) return false;
            if (cond.$lt !== undefined && !(val < cond.$lt)) return false;
            return true;
        }
        if (val instanceof Date && cond instanceof Date) return val.getTime() === cond.getTime();
        return String(val ?? '') === String(cond ?? '');
    });
}

/** Thenable query object; .select/.sort/.populate are identity ops. */
class FakeQuery {
    constructor(executor) {
        this._executor = executor;
    }

    select() { return this; }

    sort() { return this; }

    populate() { return this; }

    lean() { return this; }

    then(resolve, reject) {
        return Promise.resolve()
            .then(() => this._executor())
            .then(resolve, reject);
    }

    catch(reject) {
        return this.then(undefined, reject);
    }
}

/**
 * Build a fake Mongoose model backed by an in-memory array.
 * @param {Object} opts
 * @param {string[]} opts.required - fields that must be present on create()
 * @param {Object} opts.defaults - default field values for new docs
 * @param {Object} opts.methods - prototype methods (e.g. comparePassword)
 * @param {Function} [opts.onCreate] - async hook run on create(doc)
 * @param {Function} [opts.onSave] - async hook run on doc.save()
 */
function createFakeModel({ required = [], defaults = {}, methods = {}, onCreate, onSave }) {
    const store = [];

    class Doc {
        constructor(data = {}) {
            Object.assign(this, defaults, data);
            if (!this._id) this._id = newId();
            if (!this.createdAt) this.createdAt = new Date();
            this.updatedAt = new Date();
        }

        async save() {
            if (onSave) await onSave(this);
            this.updatedAt = new Date();
            const i = store.findIndex((d) => d._id === this._id);
            if (i === -1) store.push(this);
            else store[i] = this;
            return this;
        }
    }
    Object.assign(Doc.prototype, methods);

    Doc.find = (filter) =>
        new FakeQuery(() => store.filter((d) => matches(d, filter)));

    Doc.findOne = (filter) =>
        new FakeQuery(() => store.find((d) => matches(d, filter)) || null);

    Doc.findById = (id) =>
        new FakeQuery(() => store.find((d) => String(d._id) === String(id)) || null);

    Doc.findByIdAndUpdate = (id, update, _options) =>
        new FakeQuery(() => {
            const doc = store.find((d) => String(d._id) === String(id));
            if (!doc) return null;
            Object.assign(doc, update);
            doc.updatedAt = new Date();
            return doc;
        });

    Doc.findByIdAndDelete = (id) =>
        new FakeQuery(() => {
            const i = store.findIndex((d) => String(d._id) === String(id));
            if (i === -1) return null;
            return store.splice(i, 1)[0];
        });

    Doc.create = async (data = {}) => {
        for (const field of required) {
            if (data[field] === undefined || data[field] === null || data[field] === '') {
                throw new Error(`${field} is required`);
            }
        }
        const doc = new Doc(data);
        if (onCreate) await onCreate(doc);
        store.push(doc);
        return doc;
    };

    Doc.deleteMany = async (filter) => {
        let deletedCount = 0;
        for (let i = store.length - 1; i >= 0; i--) {
            if (matches(store[i], filter)) {
                store.splice(i, 1);
                deletedCount++;
            }
        }
        return { deletedCount };
    };

    // Test-only helpers (never used by app code).
    Doc.__reset = () => { store.length = 0; };
    Doc.__store = store;

    return Doc;
}

const hashIfPlain = async (doc) => {
    if (doc.password && !doc.password.startsWith('$2')) {
        doc.password = await bcrypt.hash(doc.password, 12);
    }
};

const Teacher = createFakeModel({
    required: ['name', 'email', 'password'],
    defaults: { subject: '', description: '', profilePhoto: '' },
    methods: {
        comparePassword(candidatePassword) {
            return bcrypt.compare(candidatePassword, this.password);
        },
    },
    onCreate: hashIfPlain,
    onSave: hashIfPlain,
});

const Student = createFakeModel({
    required: ['studentId', 'name'],
    defaults: { faceEmbedding: [], profilePhoto: '', class: '', section: '' },
});

const Attendance = createFakeModel({
    required: ['teacherId', 'date'],
    defaults: { subject: '', class: '', section: '', records: [] },
});

/**
 * Scripted responses for the Python face-recognition API boundary.
 * The stubbed axios below returns these; tests mutate them per case.
 * `failNext` (a path suffix such as '/recognize') makes the next call to
 * that endpoint throw a plain network-style error (no `error.response`),
 * which is how the real service behaves when the API process is down:
 * faceRecognitionService rethrows, and callers handle it.
 */
const faceApi = {
    recognize: { success: true, students: [{ studentId: 'STU001', confidence: 0.97 }] },
    recognizeMultiple: {
        success: true,
        totalFaces: 1,
        unrecognizedCount: 0,
        recognizedStudents: [{ studentId: 'STU001', confidence: 0.97 }],
    },
    addStudent: { success: true, embedding: [0.1, 0.2, 0.3] },
    removeStudent: { success: true },
    getEmbedding: { success: true, embedding: [0.1, 0.2, 0.3] },
    health: { success: true, message: 'Face Recognition API is running' },
    failNext: null,
};

function resetFaceApi() {
    faceApi.recognize = { success: true, students: [{ studentId: 'STU001', confidence: 0.97 }] };
    faceApi.recognizeMultiple = {
        success: true,
        totalFaces: 1,
        unrecognizedCount: 0,
        recognizedStudents: [{ studentId: 'STU001', confidence: 0.97 }],
    };
    faceApi.addStudent = { success: true, embedding: [0.1, 0.2, 0.3] };
    faceApi.removeStudent = { success: true };
    faceApi.getEmbedding = { success: true, embedding: [0.1, 0.2, 0.3] };
    faceApi.health = { success: true, message: 'Face Recognition API is running' };
    faceApi.failNext = null;
}

/** Drop-in replacement for `axios`, keyed off the request URL. */
const axiosStub = {
    post: async (url) => {
        if (faceApi.failNext && url.endsWith(faceApi.failNext)) {
            faceApi.failNext = null;
            throw new Error(`connect ECONNREFUSED ${url}`);
        }
        if (url.endsWith('/add-student')) return { data: faceApi.addStudent };
        if (url.endsWith('/remove-student')) return { data: faceApi.removeStudent };
        if (url.endsWith('/recognize-multiple')) return { data: faceApi.recognizeMultiple };
        if (url.endsWith('/recognize')) return { data: faceApi.recognize };
        if (url.endsWith('/get-embedding')) return { data: faceApi.getEmbedding };
        throw new Error(`Unexpected axios.post in tests: ${url}`);
    },
    get: async (url) => {
        if (url.endsWith('/health')) return { data: faceApi.health };
        throw new Error(`Unexpected axios.get in tests: ${url}`);
    },
};

module.exports = {
    Teacher,
    Student,
    Attendance,
    faceApi,
    resetFaceApi,
    axiosStub,
    resetAll() {
        Teacher.__reset();
        Student.__reset();
        Attendance.__reset();
        resetFaceApi();
    },
};
