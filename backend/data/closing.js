/**
 * Closing Data Access Layer
 * All xlsx/fs operations. routes/closing.js never touches files directly.
 */
const path = require('path');
const fs   = require('fs');
const XLSX = require('xlsx');

const SAMPLE_DIR = path.join(__dirname, '..', 'sample');
const OUTPUT_DIR = path.join(__dirname, '..', 'output');

const FILE_SNAPSHOT = path.join(SAMPLE_DIR, 'fact_report_snapshot.xlsx');
const FILE_MASTER   = path.join(SAMPLE_DIR, 'master_data.json');

function ensureOutputDir() {
    if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

function readSheet(filePath) {
    if (!fs.existsSync(filePath)) return [];
    const wb = XLSX.readFile(filePath);
    const ws = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json(ws, { defval: null });
}

// ── Snapshot ─────────────────────────────────────────────────
async function getSnapshot({ period } = {}) {
    const rows = readSheet(FILE_SNAPSHOT);
    if (!period) return rows;
    return rows.filter(r => String(r.period) === String(period));
}

// Returns all snapshot rows from the fiscal year start (YY01) up to and including the given period.
async function getSnapshotYtd({ period } = {}) {
    const rows = readSheet(FILE_SNAPSHOT);
    if (!period) return rows;
    const year  = String(period).slice(0, 4);
    const month = parseInt(String(period).slice(4, 6));
    return rows.filter(r => {
        const p = String(r.period);
        return p.slice(0, 4) === year && parseInt(p.slice(4, 6)) <= month;
    });
}

// ── Master Data ──────────────────────────────────────────────
async function getMasterData() {
    if (!fs.existsSync(FILE_MASTER)) throw new Error('master_data.json not found');
    return JSON.parse(fs.readFileSync(FILE_MASTER, 'utf8'));
}

async function saveMasterData(data) {
    fs.writeFileSync(FILE_MASTER, JSON.stringify(data, null, 2));
    return { ok: true };
}

// ── Step Status ───────────────────────────────────────────────
// Status values: 'idle' | 'draft' | 'posted'
const STEPS = ['1', '2', '3', '4', '5'];

function stepStatusPath(period) {
    return path.join(OUTPUT_DIR, `closing_status_${period}.json`);
}

async function getStepStatus(period) {
    ensureOutputDir();
    const p = stepStatusPath(period);
    if (!fs.existsSync(p)) {
        return { period, steps: Object.fromEntries(STEPS.map(s => [s, 'idle'])) };
    }
    return JSON.parse(fs.readFileSync(p, 'utf8'));
}

async function updateStepStatus(period, step, status) {
    ensureOutputDir();
    const current = await getStepStatus(period);
    current.steps[String(step)] = status;
    if (status === 'posted') {
        current[`step${step}_posted_at`] = new Date().toISOString();
    }
    fs.writeFileSync(stepStatusPath(period), JSON.stringify(current, null, 2));
    return current;
}

// ── Step Inputs (user-editable overrides) ────────────────────
function stepInputsPath(period, step) {
    return path.join(OUTPUT_DIR, `closing_inputs_${period}_${step}.json`);
}

async function getStepInputs(period, step) {
    const p = stepInputsPath(period, step);
    if (!fs.existsSync(p)) return {};
    return JSON.parse(fs.readFileSync(p, 'utf8'));
}

async function saveStepInputs(period, step, inputs) {
    ensureOutputDir();
    fs.writeFileSync(stepInputsPath(period, step), JSON.stringify(inputs, null, 2));
    return { ok: true };
}

// ── Step Posted Results ───────────────────────────────────────
function stepPostedPath(period, step) {
    return path.join(OUTPUT_DIR, `closing_posted_${period}_${step}.json`);
}

async function getStepPosted(period, step) {
    const p = stepPostedPath(period, step);
    if (!fs.existsSync(p)) return null;
    return JSON.parse(fs.readFileSync(p, 'utf8'));
}

async function saveStepPosted(period, step, data) {
    ensureOutputDir();
    const payload = { period, step, posted_at: new Date().toISOString(), ...data };
    fs.writeFileSync(stepPostedPath(period, step), JSON.stringify(payload, null, 2));
    return { ok: true };
}

// ── YTD-1M auto-fetch ─────────────────────────────────────────
// For Step 3: hotels tax YTD from prev period's step 3 posted result
// For Step 5: HHG tax YTD from prev period's step 5 posted result
// January (MM=01) always returns 0 (first month of fiscal year)
async function getYtd1m(period) {
    const y = parseInt(period.slice(0, 4));
    const m = parseInt(period.slice(4, 6));

    if (m === 1) {
        return { prev_period: null, hotels: {}, hhg: 0 };
    }

    const prevPeriod = `${y}${String(m - 1).padStart(2, '0')}`;

    const [step3, step5] = await Promise.all([
        getStepPosted(prevPeriod, '3'),
        getStepPosted(prevPeriod, '5'),
    ]);

    const hotels = {};
    if (step3 && Array.isArray(step3.hotels)) {
        for (const h of step3.hotels) {
            hotels[h.branch] = h.tax_ytd || 0;
        }
    }

    const hhg = (step5 && step5.tax_ytd != null) ? Number(step5.tax_ytd) : 0;

    return { prev_period: prevPeriod, hotels, hhg };
}

// ── Step Draft Data (direct cell edits) ──────────────────────
function stepDraftDataPath(period, step) {
    return path.join(OUTPUT_DIR, `closing_draft_${period}_${step}.json`);
}

async function getStepDraftData(period, step) {
    const p = stepDraftDataPath(period, step);
    if (!fs.existsSync(p)) return null;
    return JSON.parse(fs.readFileSync(p, 'utf8'));
}

async function saveStepDraftData(period, step, stepData) {
    ensureOutputDir();
    fs.writeFileSync(stepDraftDataPath(period, step), JSON.stringify(stepData, null, 2));
    return { ok: true };
}

// ── Batch listing (for history view) ─────────────────────────
async function listClosingBatches() {
    ensureOutputDir();
    const periods = new Set();
    fs.readdirSync(OUTPUT_DIR)
        .filter(f => f.startsWith('closing_status_') && f.endsWith('.json'))
        .forEach(f => {
            const p = f.replace('closing_status_', '').replace('.json', '');
            periods.add(p);
        });

    const result = [];
    for (const period of [...periods].sort().reverse()) {
        const status = await getStepStatus(period);
        result.push({ period, steps: status.steps });
    }
    return result;
}

module.exports = {
    getSnapshot,
    getSnapshotYtd,
    getMasterData,
    saveMasterData,
    getStepStatus,
    updateStepStatus,
    getStepInputs,
    saveStepInputs,
    getStepPosted,
    saveStepPosted,
    getStepDraftData,
    saveStepDraftData,
    getYtd1m,
    listClosingBatches,
};
