/**
 * Closing API routes — per-step workflow.
 * Never touches xlsx/fs directly; all I/O via data/closing.js.
 *
 * Step workflow:  idle → [Process] → draft → [Post] → posted → [Reverse] → draft
 * Sequential:    step N requires step N-1 to be posted (except step 1)
 */
const express = require('express');
const router  = express.Router();
const XLSX    = require('xlsx');
const data    = require('../data/closing');

const ALL_STEPS = ['1', '2', '3', '4', '5'];

// ── Status & YTD-1M ─────────────────────────────────────────

router.get('/status/:period', async (req, res, next) => {
    try { res.json(await data.getStepStatus(req.params.period)); }
    catch (e) { next(e); }
});

router.get('/ytd1m/:period', async (req, res, next) => {
    try { res.json(await data.getYtd1m(req.params.period)); }
    catch (e) { next(e); }
});

// ── Master Data ──────────────────────────────────────────────

router.get('/master-data', async (req, res, next) => {
    try { res.json(await data.getMasterData()); }
    catch (e) { next(e); }
});

// ── Get step data (for page load) ───────────────────────────
// Returns { status, data, inputs } for a single step.
// If posted → returns saved posted result.
// If draft  → returns saved draft_data (or recalculates if no draft_data).
// If idle   → returns { status:'idle', data:null, inputs:{} }

router.get('/step/:period/:step', async (req, res, next) => {
    try {
        const { period, step } = req.params;
        const [statusObj, inputs, ytd1m] = await Promise.all([
            data.getStepStatus(period),
            data.getStepInputs(period, step),
            data.getYtd1m(period),
        ]);
        const status = statusObj.steps[step] || 'idle';

        if (status === 'idle') {
            return res.json({ status: 'idle', data: null, inputs: {} });
        }
        if (status === 'posted') {
            const posted = await data.getStepPosted(period, step);
            return res.json({ status: 'posted', data: posted, inputs });
        }
        // draft — return stored draft_data if available, else recalculate
        const draftData = await data.getStepDraftData(period, step);
        if (draftData) {
            return res.json({ status: 'draft', data: draftData, inputs });
        }
        const [snapshot, snapshotYtd2, master2] = await Promise.all([
            data.getSnapshot({ period }),
            data.getSnapshotYtd({ period }),
            data.getMasterData(),
        ]);
        const stepData = calcStep(step, snapshot, master2, inputs, ytd1m, period, {}, snapshotYtd2);
        res.json({ status: 'draft', data: stepData, inputs });
    } catch (e) { next(e); }
});

// ── Process (idle → draft) ───────────────────────────────────

router.post('/process', async (req, res, next) => {
    try {
        const { period, step } = req.body;
        if (!period || !step) return res.status(400).json({ error: 'period and step required' });

        const stepNum = parseInt(step);
        if (stepNum > 1) {
            const statusObj = await data.getStepStatus(period);
            if (statusObj.steps[String(stepNum - 1)] !== 'posted') {
                return res.status(400).json({ error: `Step ${stepNum - 1} must be posted first` });
            }
        }

        const [snapshot, snapshotYtd, master, inputs, ytd1m, prevCustom] = await Promise.all([
            data.getSnapshot({ period }),
            data.getSnapshotYtd({ period }),
            data.getMasterData(),
            data.getStepInputs(period, step),
            data.getYtd1m(period),
            getPrevCustomRows(period, step),
        ]);

        const stepData = calcStep(step, snapshot, master, inputs, ytd1m, period, prevCustom, snapshotYtd);
        await data.updateStepStatus(period, step, 'draft');
        await data.saveStepDraftData(period, step, stepData);
        res.json({ status: 'draft', data: stepData, inputs });
    } catch (e) { next(e); }
});

// ── Save Draft (update structured inputs → recalculate) ──────

router.post('/save-draft', async (req, res, next) => {
    try {
        const { period, step, inputs } = req.body;
        if (!period || !step) return res.status(400).json({ error: 'period and step required' });

        const mergedInputs = inputs || {};
        await data.saveStepInputs(period, step, mergedInputs);

        const [snapshot, snapshotYtd, master, ytd1m] = await Promise.all([
            data.getSnapshot({ period }),
            data.getSnapshotYtd({ period }),
            data.getMasterData(),
            data.getYtd1m(period),
        ]);

        const stepData = calcStep(step, snapshot, master, mergedInputs, ytd1m, period, {}, snapshotYtd);
        await data.saveStepDraftData(period, step, stepData);
        res.json({ status: 'draft', data: stepData, inputs: mergedInputs });
    } catch (e) { next(e); }
});

// ── Save Draft Data (direct cell edits) ─────────────────────

router.post('/save-draft-data', async (req, res, next) => {
    try {
        const { period, step, data: draftData } = req.body;
        if (!period || !step) return res.status(400).json({ error: 'period and step required' });
        await data.saveStepDraftData(period, step, draftData);
        res.json({ ok: true });
    } catch (e) { next(e); }
});

// ── Post Step (draft → posted) ───────────────────────────────

router.post('/post-step', async (req, res, next) => {
    try {
        const { period, step } = req.body;
        if (!period || !step) return res.status(400).json({ error: 'period and step required' });

        const statusObj = await data.getStepStatus(period);
        if (statusObj.steps[step] !== 'draft') {
            return res.status(400).json({ error: `Step ${step} must be in draft state to post` });
        }

        // Use stored draft_data if available (respects manual edits), else recalculate
        let stepData = await data.getStepDraftData(period, step);
        if (!stepData) {
            const [snapshot, snapshotYtd, master, inputs, ytd1m] = await Promise.all([
                data.getSnapshot({ period }),
                data.getSnapshotYtd({ period }),
                data.getMasterData(),
                data.getStepInputs(period, step),
                data.getYtd1m(period),
            ]);
            stepData = calcStep(step, snapshot, master, inputs, ytd1m, period, {}, snapshotYtd);
        }

        await data.saveStepPosted(period, step, stepData);
        await data.updateStepStatus(period, step, 'posted');
        res.json({ status: 'posted', data: stepData });
    } catch (e) { next(e); }
});

// ── Reverse Step (posted → draft, sequential only) ───────────

router.post('/reverse-step', async (req, res, next) => {
    try {
        const { period, step } = req.body;
        if (!period || !step) return res.status(400).json({ error: 'period and step required' });

        const statusObj = await data.getStepStatus(period);
        if (statusObj.steps[step] !== 'posted') {
            return res.status(400).json({ error: `Step ${step} must be posted to reverse` });
        }

        // Block if any downstream step is still posted (must reverse in order)
        const stepNum = parseInt(step);
        for (let n = stepNum + 1; n <= 5; n++) {
            if (statusObj.steps[String(n)] === 'posted') {
                return res.status(400).json({
                    error: `Step ${n} must be reversed before reversing Step ${step}`
                });
            }
        }

        // Reverse only this step back to draft (no cascade)
        await data.updateStepStatus(period, step, 'draft');

        const newStatus = await data.getStepStatus(period);
        res.json({ ok: true, steps: newStatus.steps });
    } catch (e) { next(e); }
});

// ── Upload Step 1B file (xlsx / csv → rows) ─────────────────

router.post('/upload-step1b', async (req, res, next) => {
    try {
        const { file_content } = req.body;
        if (!file_content) return res.status(400).json({ error: 'file_content required' });

        const buf = Buffer.from(file_content, 'base64');
        const wb  = XLSX.read(buf, { type: 'buffer' });
        const ws  = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(ws, { defval: null, raw: true });
        res.json({ rows });
    } catch (e) { next(e); }
});

// ── Batch History ────────────────────────────────────────────

router.get('/batches', async (req, res, next) => {
    try { res.json({ batches: await data.listClosingBatches() }); }
    catch (e) { next(e); }
});

router.get('/snapshot', async (req, res, next) => {
    try {
        const rows = await data.getSnapshot(req.query);
        res.json({ rows, count: rows.length });
    } catch (e) { next(e); }
});

// ── Branch lookup — returns key metrics for a single branch ──

router.get('/branch-lookup/:period/:branch', async (req, res, next) => {
    try {
        const { period, branch } = req.params;
        const [snapshot, snapshotYtd, master] = await Promise.all([
            data.getSnapshot({ period }),
            data.getSnapshotYtd({ period }),
            data.getMasterData(),
        ]);
        const r2   = n => Math.round(n * 100) / 100;
        const rows = snapshot.filter(r => String(r.branch_cd) === String(branch));
        const get  = code => {
            const row = rows.find(r => String(r.line_code) === code);
            return row ? (Number(row.amount) || 0) : 0;
        };
        const getYtd = code => r2(
            snapshotYtd
                .filter(r => String(r.branch_cd) === String(branch) && String(r.line_code) === code)
                .reduce((s, r) => s + (Number(r.amount) || 0), 0)
        );

        const r_tot    = getYtd('R_TOT');
        const a_codes  = (() => {
            const map = {};
            snapshotYtd
                .filter(r => String(r.branch_cd) === String(branch) && /^A_.+_R$/.test(String(r.line_code)))
                .forEach(r => { map[r.line_code] = (map[r.line_code] || 0) + (Number(r.amount) || 0); });
            return Object.entries(map).map(([line_code, amount]) => ({ line_code, amount: r2(amount) }));
        })();
        const a_sum           = r2(a_codes.reduce((s, c) => s + c.amount, 0));
        const op_inc          = getYtd('OP_INC');
        const csf_booked      = getYtd('M_CORP');
        const mgmt_fee_booked = getYtd('M_HOTEL');
        const sub_account     = (master.hotel_sub_map || {})[branch] || `${branch}-000-000`;
        const ebt             = getYtd('EBT');
        const tax_booked      = getYtd('T_INC');
        const ni              = getYtd('NI');

        res.json({
            branch,
            r_tot, a_codes, a_sum, op_inc, csf_booked, mgmt_fee_booked, sub_account,
            ebt, tax_booked,
            ni,
        });
    } catch (e) { next(e); }
});


// ── Previous-period helper ───────────────────────────────────
function prevPeriod(period) {
    const y = parseInt(period.slice(0, 4));
    const m = parseInt(period.slice(4, 6));
    return m === 1 ? `${y - 1}12` : `${y}${String(m - 1).padStart(2, '0')}`;
}

async function getPrevCustomRows(period, step) {
    const prev = prevPeriod(period);
    try {
        const statusObj = await data.getStepStatus(prev);
        const s = (statusObj.steps || {})[step];
        if (!s || s === 'idle') return {};
        const prevData = s === 'posted'
            ? await data.getStepPosted(prev, step)
            : await data.getStepDraftData(prev, step);
        if (!prevData) return {};
        const customJe = arr => (arr || []).filter(r => r._custom);
        if (step === '1') {
            return {
                rows1a: (prevData.step1a?.items || []).filter(i => i._custom),
                rows1b: (prevData.step1b?.items || []).filter(i => i._custom),
                je1a:   customJe(prevData.step1a?.je),
                je1b:   customJe(prevData.step1b?.je),
            };
        }
        if (step === '2') return { hotels: (prevData.hotels || []).filter(i => i._custom) };
        if (step === '3') return { hotels: (prevData.hotels || []).filter(i => i._custom), je: customJe(prevData.je) };
        if (step === '4') {
            const shareBookedMap = {};
            const sameYear = prev.slice(0, 4) === period.slice(0, 4);
            if (sameYear) {
                (prevData.items || []).forEach(item => {
                    const key = `${item.from_branch}|${item.to_branch}`;
                    shareBookedMap[key] = item.share_ytd ?? item.share ?? 0;
                });
            }
            return { items: (prevData.items || []).filter(i => i._custom), je: customJe(prevData.je), shareBookedMap };
        }
        if (step === '5') return { je: customJe(prevData.je) };
        return {};
    } catch { return {}; }
}

// ════════════════════════════════════════════════════════════
//  Calculation Engine
// ════════════════════════════════════════════════════════════

function calcStep(step, snapshot, master, inputs, ytd1m, period, extra = {}, snapshotYtd = []) {
    const r2 = n => Math.round(n * 100) / 100;

    function snap(branch, lineCode) {
        const row = snapshot.find(r =>
            String(r.branch_cd) === String(branch) &&
            String(r.line_code) === String(lineCode)
        );
        return row ? (Number(row.amount) || 0) : 0;
    }

    // YTD sum: adds up all months in the fiscal year up to the current period
    function snapYtd(branch, lineCode) {
        return r2(snapshotYtd
            .filter(r => String(r.branch_cd) === String(branch) && String(r.line_code) === String(lineCode))
            .reduce((s, r) => s + (Number(r.amount) || 0), 0));
    }

    function aPatternCodes(branch) {
        const re = /^A_.+_R$/;
        // Group by line_code and sum YTD amounts
        const map = {};
        snapshotYtd
            .filter(r => String(r.branch_cd) === String(branch) && re.test(r.line_code))
            .forEach(r => { map[r.line_code] = (map[r.line_code] || 0) + (Number(r.amount) || 0); });
        return Object.entries(map).map(([line_code, amount]) => ({ line_code, amount: r2(amount) }));
    }

    switch (String(step)) {
        case '1': return _step1();
        case '2': return _step2();
        case '3': return _step3();
        case '4': return _step4();
        case '5': return _step5();
        default: throw new Error(`Unknown step: ${step}`);
    }

    // ── Step 1 ─────────────────────────────────────────────
    function _step1() {
        const { step1a_manual = {}, step1b_email = {} } = inputs;
        const prevRows1a = extra.rows1a || [];
        const prevRows1b = extra.rows1b || [];

        // 1A items
        const items1a = master.step1a_items.map(item => {
            if (item.source === 'ERP') {
                const ni    = snap(item.from_branch, 'NI');
                const share = r2(ni * item.shareholding);
                return { ...item, ni, share };
            }
            const amount = step1a_manual[item.id] != null ? Number(step1a_manual[item.id]) : null;
            const share  = amount == null ? null
                : (item.shareholding != null ? r2(amount * item.shareholding) : amount);
            return { ...item, ni: amount, share };
        });

        // Carry over custom rows from previous period (amounts cleared)
        const maxId1a = items1a.reduce((m, i) => Math.max(m, i.id || 0), 0);
        prevRows1a.forEach((r, i) => {
            items1a.push({ ...r, id: maxId1a + i + 1, ni: null, share: null, _custom: true });
        });

        // JE 1A — only items with non-zero share
        const je1a = [];
        for (const item of items1a.filter(i => i.share != null && Math.abs(Number(i.share)) >= 0.01)) {
            const abs  = Math.abs(item.share);
            const desc = `${period} Investment Revenue - ${item.label}`;

            let crBranch, crAccount, drBranch, drAccount;
            if (item.source === 'ERP') {
                // ERP: credit to_branch/61100, debit from_branch/30220
                crBranch  = item.to_branch;
                crAccount = item.account || '61100';
                drBranch  = item.from_branch;
                drAccount = '30220';
            } else {
                // Manual: both branches = to_branch, credit 61100, debit 20590
                crBranch  = item.to_branch;
                crAccount = item.account || '61100';
                drBranch  = item.to_branch;
                drAccount = item.dr_account || '20590';
            }

            if (item.share >= 0) {
                je1a.push({ branch: crBranch, account: crAccount, sub_account: item.sub_account, proj: 'X', desc, debit: 0,   credit: abs });
                je1a.push({ branch: drBranch, account: drAccount, sub_account: '000-000-000',    proj: 'X', desc, debit: abs, credit: 0   });
            } else {
                je1a.push({ branch: crBranch, account: crAccount, sub_account: item.sub_account, proj: 'X', desc, debit: abs, credit: 0   });
                je1a.push({ branch: drBranch, account: drAccount, sub_account: '000-000-000',    proj: 'X', desc, debit: 0,   credit: abs });
            }
        }

        const total1a_erp = r2(items1a.filter(i => i.source === 'ERP').reduce((s, i) => s + Math.abs(i.share || 0), 0));

        // 1B items
        const items1b = master.step1b_items.map(item => {
            const ref      = snap(item.to_branch, item.snapshot_code);
            const emailAmt = step1b_email[item.id] != null ? Number(step1b_email[item.id]) : ref;
            const share    = r2(emailAmt * item.shareholding);
            return { ...item, ref_amount: ref, email_amount: emailAmt, share };
        });

        // Carry over custom rows from previous period (amounts cleared)
        const maxId1b = items1b.reduce((m, i) => Math.max(m, i.id || 0), 0);
        prevRows1b.forEach((r, i) => {
            items1b.push({ ...r, id: maxId1b + i + 1, email_amount: 0, share: 0, _custom: true });
        });

        const total1b = r2(items1b.reduce((s, i) => s + (i.share || 0), 0));

        // JE 1B
        const je1b = [];
        for (const item of items1b) {
            const desc = `${period} Operator's Profit Shares - ${item.from_branch} (${Math.round(item.shareholding * 100)}%)`;
            je1b.push({ branch: item.to_branch, account: '61100', sub_account: item.sub_account, proj: 'X', desc, debit: 0, credit: item.share });
        }
        if (total1b !== 0) {
            je1b.push({ _balancing: true, branch: 'VIP', account: '20590', sub_account: '000-000-000', proj: 'X', desc: `${period} Operator's Profit Shares — balancing entry`, debit: total1b > 0 ? r2(total1b) : 0, credit: total1b < 0 ? r2(Math.abs(total1b)) : 0 });
        }

        // Carry over custom JE rows from previous period
        (extra.je1a || []).forEach(r => je1a.push({ ...r, desc: r.desc?.replace(/^\d{6}/, period) }));
        (extra.je1b || []).forEach(r => {
            const nonBal = je1b.filter(x => !x._balancing);
            nonBal.push({ ...r, desc: r.desc?.replace(/^\d{6}/, period) });
            // re-insert balancing entry at end
            const bal = je1b.find(x => x._balancing);
            je1b.length = 0;
            nonBal.forEach(x => je1b.push(x));
            if (bal) je1b.push(bal);
        });

        return {
            step1a: { items: items1a, je: je1a, total_erp: total1a_erp },
            step1b: { items: items1b, je: je1b, total: total1b },
        };
    }

    // ── Step 2 ─────────────────────────────────────────────
    function _step2() {
        const { csf_rate, mgmt_fee_rate, hotel_sub_map } = master;

        const hotels = master.managed_hotels.map(branch => {
            const r_tot           = snapYtd(branch, 'R_TOT');
            const a_codes         = aPatternCodes(branch);
            const a_sum           = r2(a_codes.reduce((s, c) => s + c.amount, 0));
            const revenue         = r2(r_tot + a_sum);
            const op_inc          = snapYtd(branch, 'OP_INC');
            const csf             = r2(revenue * csf_rate);
            const mgmt_fee        = r2((op_inc - csf) * mgmt_fee_rate);
            const csf_booked      = snapYtd(branch, 'M_CORP');
            const mgmt_fee_booked = snapYtd(branch, 'M_HOTEL');
            const csf_diff        = r2(csf - csf_booked);            // net to post
            const mgmt_fee_diff   = r2(mgmt_fee - mgmt_fee_booked);  // net to post
            const sub             = hotel_sub_map[branch] || `${branch}-000-000`;
            return { branch, r_tot, a_codes, a_sum, revenue, op_inc,
                     csf, csf_booked, csf_diff,
                     mgmt_fee, mgmt_fee_booked, mgmt_fee_diff,
                     sub_account: sub };
        });

        // Carry over custom hotels — auto-fill from new period snapshot if branch exists
        (extra.hotels || []).forEach(h => {
            const branch = h.branch;
            const r_tot           = snapYtd(branch, 'R_TOT');
            const a_codes         = aPatternCodes(branch);
            const a_sum           = r2(a_codes.reduce((s, c) => s + c.amount, 0));
            const revenue         = r2(r_tot + a_sum);
            const op_inc          = snapYtd(branch, 'OP_INC');
            const csf             = r2(revenue * csf_rate);
            const mgmt_fee        = r2((op_inc - csf) * mgmt_fee_rate);
            const csf_booked      = snapYtd(branch, 'M_CORP');
            const mgmt_fee_booked = snapYtd(branch, 'M_HOTEL');
            const csf_diff        = r2(csf - csf_booked);
            const mgmt_fee_diff   = r2(mgmt_fee - mgmt_fee_booked);
            const sub_account     = h.sub_account || hotel_sub_map[branch] || `${branch}-000-000`;
            hotels.push({ ...h, _custom: true, r_tot, a_codes, a_sum, revenue, op_inc,
                csf, csf_booked, csf_diff, mgmt_fee, mgmt_fee_booked, mgmt_fee_diff, sub_account });
        });

        const total = r2(hotels.reduce((s, h) => s + h.csf_diff + h.mgmt_fee_diff, 0));

        const ar_entries = [
            ...hotels.map(h => ({ branch: 'HHG', account: '61200', sub_account: h.sub_account, desc: `${period} Management Expense-${h.branch}`,    amount: h.mgmt_fee_diff })),
            ...hotels.map(h => ({ branch: 'HHG', account: '61300', sub_account: h.sub_account, desc: `${period} Corporate Service Fee-${h.branch}`, amount: h.csf_diff })),
        ];
        const ap_entries = [
            ...hotels.map(h => ({ branch: h.branch, account: '62200', sub_account: 'HHG-000-000', desc: `${period} Management Expense`,    amount: h.mgmt_fee_diff })),
            ...hotels.map(h => ({ branch: h.branch, account: '62300', sub_account: 'HHG-000-000', desc: `${period} Corporate Service Fee`, amount: h.csf_diff })),
        ];

        return { hotels, ar_entries, ap_entries, total };
    }

    // ── Step 3 ─────────────────────────────────────────────
    function _step3() {
        const { hotels_tax_rate } = master;

        const hotels = master.managed_hotels.map(branch => {
            const ebt        = snapYtd(branch, 'EBT');
            const tax_booked = snapYtd(branch, 'T_INC');
            const tax_ytd    = r2(ebt * hotels_tax_rate);
            const tax_curr   = r2(tax_ytd - tax_booked);
            return { branch, ebt, rate: hotels_tax_rate, tax_ytd, tax_booked, tax_curr };
        });

        // Carry over custom hotels — auto-fill from new period snapshot if branch exists
        (extra.hotels || []).forEach(h => {
            const branch     = h.branch;
            const ebt        = snapYtd(branch, 'EBT');
            const tax_booked = snapYtd(branch, 'T_INC');
            const tax_ytd    = r2(ebt * hotels_tax_rate);
            const tax_curr   = r2(tax_ytd - tax_booked);
            hotels.push({ ...h, _custom: true, ebt, tax_ytd, tax_booked, tax_curr });
        });

        const total = r2(hotels.reduce((s, h) => s + h.tax_curr, 0));

        const je = [];
        for (const h of hotels) {
            const desc = `${period} Accrual Income Tax`;
            je.push({ branch: h.branch, account: '64000', sub_account: '000-000-000', proj: 'X', desc, debit: h.tax_curr, credit: 0 });
            je.push({ branch: h.branch, account: '20306', sub_account: '000-000-000', proj: 'X', desc, debit: 0, credit: h.tax_curr });
        }

        // Carry over custom JE rows from previous period
        (extra.je || []).forEach(r => je.push({ ...r, desc: r.desc?.replace(/^\d{6}/, period) }));

        return { hotels, je, total };
    }

    // ── Step 4 ─────────────────────────────────────────────
    function _step4() {
        const { hotel_sub_map } = master;
        const shareBookedMap = extra.shareBookedMap || {};

        const items = master.step4_items.map(item => {
            const ni           = snapYtd(item.from_branch, 'NI');
            const share_ytd    = r2(ni * item.shareholding);
            const key          = `${item.from_branch}|${item.to_branch}`;
            const share_booked = shareBookedMap[key] || 0;
            const share        = r2(share_ytd - share_booked);
            return { ...item, ni, share_ytd, share_booked, share };
        });

        // Carry over custom items — auto-fill from new period YTD snapshot
        const maxId = items.reduce((m, i) => Math.max(m, i.id || 0), 0);
        (extra.items || []).forEach((item, i) => {
            const ni           = snapYtd(item.from_branch, 'NI');
            const share_ytd    = r2(ni * (item.shareholding || 0));
            const key          = `${item.from_branch}|${item.to_branch}`;
            const share_booked = shareBookedMap[key] || 0;
            const share        = r2(share_ytd - share_booked);
            items.push({ ...item, id: maxId + i + 1, _custom: true, ni, share_ytd, share_booked, share });
        });

        const total = r2(items.reduce((s, i) => s + Math.abs(i.share), 0));

        const je = [];
        for (const item of items) {
            const abs = Math.abs(item.share);
            if (item.to_branch === 'NA') {
                const desc = `${period} Shares allocation — Building Investor ${Math.round(item.shareholding * 100)}%`;
                je.push({ branch: item.from_branch, account: '30230', sub_account: item.sub_account, proj: 'X', desc, debit: 0,   credit: abs });
                je.push({ branch: item.from_branch, account: '30200', sub_account: '000-000-000',    proj: 'X', desc, debit: abs, credit: 0   });
            } else {
                const sub  = hotel_sub_map[item.from_branch] || `${item.from_branch}-000-000`;
                const desc = `${period} Investment Revenue - ${item.from_branch} (${Math.round(item.shareholding * 100)}%)`;
                je.push({ branch: item.to_branch,   account: '61100', sub_account: sub,           proj: 'X', desc, debit: 0,   credit: abs });
                je.push({ branch: item.from_branch, account: '30200', sub_account: '000-000-000', proj: 'X', desc, debit: abs, credit: 0   });
            }
        }

        // Carry over custom JE rows from previous period
        (extra.je || []).forEach(r => je.push({ ...r, desc: r.desc?.replace(/^\d{6}/, period) }));

        return { items, je, total };
    }

    // ── Step 5 ─────────────────────────────────────────────
    function _step5() {
        const { hhg_tax_rate } = master;
        const ibt        = snapYtd('HHG', 'IBT');
        const tax_booked = snapYtd('HHG', 'TAX'); // YTD in books
        const tax_ytd    = r2(ibt * hhg_tax_rate);
        const tax_curr   = r2(tax_ytd - tax_booked);

        const desc = `${period} Accrual Income Tax`;
        const je = [
            { branch: 'HHG', account: '64000', sub_account: '000-000-000', proj: 'X', desc, debit: tax_curr, credit: 0 },
            { branch: 'HHG', account: '20306', sub_account: '000-000-000', proj: 'X', desc, debit: 0, credit: tax_curr },
        ];

        // Carry over custom JE rows from previous period
        (extra.je || []).forEach(r => je.push({ ...r, desc: r.desc?.replace(/^\d{6}/, period) }));

        return { ibt, rate: hhg_tax_rate, tax_ytd, tax_booked, tax_curr, je };
    }
}

module.exports = router;
