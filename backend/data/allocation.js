/**
 * ============================================================
 *  資料存取層 (Data Access Layer)
 * ============================================================
 *  ★ 這是整個專案最關鍵的檔案。
 *
 *  所有讀寫 excel 的程式都集中在這裡。routes/allocation.js
 *  只能呼叫這裡 export 的 function，絕對不能自己碰 xlsx。
 *
 *  Merge 回主系統時，這一個檔案會被替換成讀 MSSQL 的版本，
 *  routes 和 frontend 完全不動。
 *
 *  === 介面合約（不可改函式簽名）===
 *    getGlDetail({ period, branch_cd? })    → Array
 *    getMonthlyClose({ period, branch_cd? }) → Array
 *    getReportSnapshot({ period, version_id? }) → Array
 *    listRules({ period? })                 → Array
 *    createRule(rule)                        → { id, ...rule }
 *    updateRule(id, rule)                    → { id, ...rule }
 *    deleteRule(id)                          → { ok: true }
 *    saveAllocResult({ batch_id, period, rows }) → { batch_id, path }
 *    getAllocResult({ batch_id })            → { batch_id, rows }
 *    listBatches()                           → Array
 * ============================================================
 */

const path = require('path');
const fs = require('fs');
const XLSX = require('xlsx');

const SAMPLE_DIR = path.join(__dirname, '..', 'sample');
const OUTPUT_DIR = path.join(__dirname, '..', 'output');

const FILE_GL_DETAIL        = path.join(SAMPLE_DIR, 'fact_gl_detail.xlsx');
const FILE_MONTHLY_CLOSE    = path.join(SAMPLE_DIR, 'fact_monthly_close.xlsx');
const FILE_REPORT_SNAPSHOT  = path.join(SAMPLE_DIR, 'fact_report_snapshot.xlsx');
const FILE_RULES            = path.join(SAMPLE_DIR, 'alloc_rules.xlsx');

// ── Helpers ─────────────────────────────────────────────────
function readSheet(filePath) {
    if (!fs.existsSync(filePath)) return [];
    const wb = XLSX.readFile(filePath);
    const sheet = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json(sheet, { defval: null });
}

function writeSheet(filePath, rows, sheetName = 'Sheet1') {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    XLSX.writeFile(wb, filePath);
}

function filterBy(rows, filters) {
    return rows.filter(r =>
        Object.entries(filters).every(([k, v]) =>
            v == null || v === '' ? true : String(r[k]) === String(v)
        )
    );
}

// ── Source data readers ─────────────────────────────────────
async function getGlDetail({ period, branch_cd } = {}) {
    const rows = readSheet(FILE_GL_DETAIL);
    return filterBy(rows, { fin_period_id: period, branch_cd });
}

async function getMonthlyClose({ period, branch_cd } = {}) {
    const rows = readSheet(FILE_MONTHLY_CLOSE);
    return filterBy(rows, { fin_period_id: period, branch_cd });
}

async function getReportSnapshot({ period, version_id } = {}) {
    const rows = readSheet(FILE_REPORT_SNAPSHOT);
    return filterBy(rows, { period, version_id });
}

// ── Rules CRUD ──────────────────────────────────────────────
async function listRules({ period } = {}) {
    const rows = readSheet(FILE_RULES);
    return period ? rows.filter(r => String(r.period) === String(period)) : rows;
}

async function createRule(rule) {
    const rows = readSheet(FILE_RULES);
    const id = (rows.reduce((m, r) => Math.max(m, r.id || 0), 0) || 0) + 1;
    const newRow = { id, ...rule };
    rows.push(newRow);
    writeSheet(FILE_RULES, rows, 'rules');
    return newRow;
}

async function updateRule(id, rule) {
    const rows = readSheet(FILE_RULES);
    const idx = rows.findIndex(r => Number(r.id) === Number(id));
    if (idx < 0) throw new Error(`rule ${id} not found`);
    rows[idx] = { ...rows[idx], ...rule, id: Number(id) };
    writeSheet(FILE_RULES, rows, 'rules');
    return rows[idx];
}

async function deleteRule(id) {
    const rows = readSheet(FILE_RULES);
    const next = rows.filter(r => Number(r.id) !== Number(id));
    writeSheet(FILE_RULES, next, 'rules');
    return { ok: true };
}

// ── Result I/O ──────────────────────────────────────────────
function resultPath(batch_id) {
    return path.join(OUTPUT_DIR, `fact_alloc_result_${batch_id}.xlsx`);
}

async function saveAllocResult({ batch_id, period, rows }) {
    if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });
    const out = rows.map(r => ({
        batch_id,
        period,
        source_branch_cd:    r.source_branch_cd,
        source_account_cd:   r.source_account_cd,
        receiver_branch_cd:  r.receiver_branch_cd,
        receiver_account_cd: r.receiver_account_cd,
        amount:              r.amount,
        driver_type:         r.driver_type,
        driver_value:        r.driver_value,
        rule_id:             r.rule_id,
        created_at:          new Date().toISOString(),
        remark:              r.remark || '',
    }));
    const p = resultPath(batch_id);
    writeSheet(p, out, 'alloc_result');
    fs.writeFileSync(p.replace(/\.xlsx$/, '.json'), JSON.stringify(out, null, 2));
    return { batch_id, path: p };
}

async function getAllocResult({ batch_id }) {
    const p = resultPath(batch_id);
    if (!fs.existsSync(p)) throw new Error(`batch ${batch_id} not found`);
    return { batch_id, rows: readSheet(p), path: p };
}

async function listBatches() {
    if (!fs.existsSync(OUTPUT_DIR)) return [];
    return fs.readdirSync(OUTPUT_DIR)
        .filter(f => f.startsWith('fact_alloc_result_') && f.endsWith('.xlsx'))
        .map(f => {
            const batch_id = f.replace(/^fact_alloc_result_/, '').replace(/\.xlsx$/, '');
            const stat = fs.statSync(path.join(OUTPUT_DIR, f));
            const rows = readSheet(path.join(OUTPUT_DIR, f));
            return {
                batch_id,
                period:     rows[0]?.period || null,
                row_count:  rows.length,
                created_at: stat.mtime.toISOString(),
            };
        })
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

module.exports = {
    getGlDetail,
    getMonthlyClose,
    getReportSnapshot,
    listRules,
    createRule,
    updateRule,
    deleteRule,
    saveAllocResult,
    getAllocResult,
    listBatches,
    // exposed for download route only
    _resultPath: resultPath,
};
