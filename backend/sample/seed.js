/**
 * 產生 3 張 sample excel + 1 張 rules excel。
 * 執行方式：node sample/seed.js
 *
 * 資料量刻意小（每張 ~50 rows），方便 debug。正式環境資料是 10萬+。
 */
const path = require('path');
const XLSX = require('xlsx');

const DIR = __dirname;
const BRANCHES = [
    { branch_cd: 'HMA', branch_name: 'Hotel Manila' },
    { branch_cd: 'HCB', branch_name: 'Hotel Cebu' },
    { branch_cd: 'HDV', branch_name: 'Hotel Davao' },
    { branch_cd: 'HQ',  branch_name: 'HQ Shared Services' },
];
const ACCOUNTS = [
    { account_cd: '510101', account_name: 'Salary - Front Office' },
    { account_cd: '510102', account_name: 'Salary - Housekeeping' },
    { account_cd: '520101', account_name: 'Utilities - Electricity' },
    { account_cd: '520201', account_name: 'Utilities - Water' },
    { account_cd: '530101', account_name: 'Shared IT Support' },
    { account_cd: '530201', account_name: 'Shared HR' },
    { account_cd: '410101', account_name: 'Room Revenue' },
    { account_cd: '410201', account_name: 'F&B Revenue' },
];
const PERIODS = ['202501', '202502', '202503', '202504'];

function rand(min, max) {
    return Math.round((min + Math.random() * (max - min)) * 100) / 100;
}

function write(file, rows, sheetName) {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    XLSX.writeFile(wb, path.join(DIR, file));
    console.log(`  ✓ ${file}  (${rows.length} rows)`);
}

// ── fact_gl_detail ──────────────────────────────────────────
const glDetail = [];
let line = 1;
for (const p of PERIODS) {
    for (const b of BRANCHES) {
        for (const a of ACCOUNTS) {
            const txCount = 2 + Math.floor(Math.random() * 3);
            for (let i = 0; i < txCount; i++) {
                const isRev = a.account_cd.startsWith('4');
                const debit  = isRev ? 0 : rand(5000, 50000);
                const credit = isRev ? rand(50000, 200000) : 0;
                glDetail.push({
                    branch_cd: b.branch_cd,
                    branch_name: b.branch_name,
                    ledger_id: 97,
                    account_cd: a.account_cd,
                    account_name: a.account_name,
                    sub_cd: '000000',
                    fin_period_id: p,
                    tran_date: `${p.slice(0,4)}-${p.slice(4,6)}-${String(5 + i*3).padStart(2,'0')}`,
                    debit_amt: debit,
                    credit_amt: credit,
                    ref_nbr: `JV-${p}-${String(line).padStart(5,'0')}`,
                    tran_desc: `${a.account_name} - ${b.branch_name}`,
                });
                line++;
            }
        }
    }
}

// ── fact_monthly_close ──────────────────────────────────────
const monthly = [];
for (const p of PERIODS) {
    for (const b of BRANCHES) {
        for (const a of ACCOUNTS) {
            const related = glDetail.filter(g =>
                g.fin_period_id === p && g.branch_cd === b.branch_cd && g.account_cd === a.account_cd
            );
            const debit  = related.reduce((s, r) => s + Number(r.debit_amt),  0);
            const credit = related.reduce((s, r) => s + Number(r.credit_amt), 0);
            monthly.push({
                fin_period_id: p,
                branch_cd: b.branch_cd,
                account_cd: a.account_cd,
                account_name: a.account_name,
                sub_cd: '000000',
                debit_amt: Math.round(debit * 100) / 100,
                credit_amt: Math.round(credit * 100) / 100,
                balance: Math.round((debit - credit) * 100) / 100,
            });
        }
    }
}

// ── fact_report_snapshot ────────────────────────────────────
const snapshot = [];
const LINES = [
    { line_code: 'REV',      line_name: 'Total Revenue',   calc_type: 'SUBTOTAL' },
    { line_code: 'PAY',      line_name: 'Total Payroll',   calc_type: 'SUBTOTAL' },
    { line_code: 'UTIL',     line_name: 'Total Utilities', calc_type: 'SUBTOTAL' },
    { line_code: 'SHARED',   line_name: 'Shared Services', calc_type: 'SUBTOTAL' },
    { line_code: 'GOP',      line_name: 'Gross Op Profit', calc_type: 'FORMULA'  },
];
for (const p of PERIODS) {
    for (const b of BRANCHES) {
        for (const L of LINES) {
            snapshot.push({
                version_id: 801,
                branch_cd: b.branch_cd,
                period: p,
                line_code: L.line_code,
                line_name: L.line_name,
                calc_type: L.calc_type,
                amount: rand(10000, 500000),
            });
        }
    }
}

// ── alloc_rules (sample: 5 rules) ───────────────────────────
const rules = [
    { id: 1, period: '202504', source_branch_cd: 'HQ', source_account_cd: '530101', receiver_branch_cd: 'HMA', driver_type: 'REVENUE',  driver_value: 0.50, remark: 'IT cost to Manila by revenue' },
    { id: 2, period: '202504', source_branch_cd: 'HQ', source_account_cd: '530101', receiver_branch_cd: 'HCB', driver_type: 'REVENUE',  driver_value: 0.30, remark: 'IT cost to Cebu by revenue' },
    { id: 3, period: '202504', source_branch_cd: 'HQ', source_account_cd: '530101', receiver_branch_cd: 'HDV', driver_type: 'REVENUE',  driver_value: 0.20, remark: 'IT cost to Davao by revenue' },
    { id: 4, period: '202504', source_branch_cd: 'HQ', source_account_cd: '530201', receiver_branch_cd: 'HMA', driver_type: 'HEADCOUNT', driver_value: 120,  remark: 'HR cost by headcount' },
    { id: 5, period: '202504', source_branch_cd: 'HQ', source_account_cd: '530201', receiver_branch_cd: 'HCB', driver_type: 'HEADCOUNT', driver_value: 80,   remark: 'HR cost by headcount' },
];

console.log('Generating sample excel files...');
write('fact_gl_detail.xlsx',       glDetail,  'gl_detail');
write('fact_monthly_close.xlsx',   monthly,   'monthly_close');
write('fact_report_snapshot.xlsx', snapshot,  'report_snapshot');
write('alloc_rules.xlsx',          rules,     'rules');
console.log('Done.');
