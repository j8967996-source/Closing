/**
 * Monthly Closing — step-by-step workflow.
 * idle → [Process] → draft (editable) → [Post] → posted → [Reverse] → draft
 */
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { apiClient } from '../config/api.js';
import s from './Allocation.module.css';

// ── Module-level helpers ──────────────────────────────────────
const r2  = n => Math.round(n * 100) / 100;
const fmt = n => n == null ? '—' :
    Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = n => n == null ? '—' : `${(n * 100).toFixed(1)}%`;

// GL header helpers
const lastDayOfPeriod = p => {
    const y = parseInt(p.slice(0, 4)), m = parseInt(p.slice(4, 6));
    const d = new Date(y, m, 0).getDate();
    return `${y}/${String(m).padStart(2,'0')}/${String(d).padStart(2,'0')}`;
};
const postPeriod = p => `${p.slice(4,6)}-${p.slice(0,4)}`;

const STEPS = [
    { id: '1', label: 'Operator Profit Sharing', sub: 'Entry 1 + Entry 2' },
    { id: '2', label: 'Mgmt Fee & CSF',           sub: 'AR / AP' },
    { id: '3', label: 'Income Tax — Hotels',      sub: 'Entry 3' },
    { id: '4', label: 'Profit Allocation',        sub: 'Entry 4' },
    { id: '5', label: 'Income Tax — HHG',         sub: 'Entry 5' },
];

// ── NumInput — editable number with thousand separators ───────
function NumInput({ value, onChange, className, style, placeholder }) {
    const [focused, setFocused] = useState(false);
    const [raw,     setRaw]     = useState('');

    const display = (value == null || value === '')
        ? ''
        : Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    return (
        <input
            type="text"
            inputMode="decimal"
            className={className}
            style={style}
            placeholder={placeholder}
            value={focused ? raw : display}
            onFocus={() => { setFocused(true); setRaw(value == null ? '' : String(value)); }}
            onChange={e => setRaw(e.target.value)}
            onBlur={() => {
                setFocused(false);
                const n = parseFloat(String(raw).replace(/,/g, ''));
                onChange(isNaN(n) ? 0 : n);
            }}
        />
    );
}

// ── StatusBadge ───────────────────────────────────────────────
function StatusBadge({ status }) {
    const cls = status === 'posted' ? s.badgePosted : status === 'draft' ? s.badgeDraft : s.badgeIdle;
    const lbl = status === 'posted' ? 'Posted' : status === 'draft' ? 'Draft' : 'Idle';
    return <span className={`${s.badge} ${cls}`}>{lbl}</span>;
}

// ── JeTable — read / editable ─────────────────────────────────
function JeTable({ label, rows, editable = false, onRowsChange, glHeader }) {
    const safeRows = rows || [];
    const totalDr  = safeRows.reduce((sum, r) => sum + (Number(r.debit)  || 0), 0);
    const totalCr  = safeRows.reduce((sum, r) => sum + (Number(r.credit) || 0), 0);
    const balanced = Math.abs(totalDr - totalCr) < 0.01;

    const upd  = (i, f, v) => onRowsChange?.(safeRows.map((r, j) => j === i ? { ...r, [f]: v } : r));
    const del  = (i)       => onRowsChange?.(safeRows.filter((_, j) => j !== i));
    const nextId = () => {
        const ids = safeRows.map(r => Number(r._id || 0)).filter(n => !isNaN(n));
        return ids.length ? Math.max(...ids) + 1 : safeRows.length + 1;
    };
    const add  = () => onRowsChange?.([...safeRows,
        { _id: nextId(), _custom: true, branch: '', account: '', sub_account: '', proj: 'X', desc: '', debit: 0, credit: 0 }]);

    if (!safeRows.length && !editable) return null;

    return (
        <div className={s.jeBlock}>
            <div className={s.jeLabel}>{label}</div>
            {glHeader && <div style={{ padding: '6px 12px', borderBottom: '1px solid #e2e8f0' }}>{glHeader}</div>}
            <div style={{ padding: '4px 12px 2px', fontSize: 11, fontWeight: 600, color: '#64748b',
                textTransform: 'uppercase', letterSpacing: '0.05em', background: '#f8fafc',
                borderBottom: '1px solid #f1f5f9' }}>Detail</div>
            <table className={s.table}>
                <thead>
                    <tr>
                        {editable && <th style={{ width: 28 }}></th>}
                        <th>Branch</th><th>Account</th><th>Sub Account</th>
                        <th>Project</th><th>Transaction Description</th>
                        <th className={`${s.num} ${s.dr}`}>Debit</th>
                        <th className={`${s.num} ${s.cr}`}>Credit</th>
                    </tr>
                </thead>
                <tbody>
                    {safeRows.map((r, i) => (
                        <tr key={i}>
                            {editable && <td><button className={s.btnDel} onClick={() => del(i)}>×</button></td>}
                            <td>{editable ? <input className={s.cellInput} style={{ width: 58 }} value={r.branch ?? ''} onChange={e => upd(i, 'branch', e.target.value)} /> : r.branch}</td>
                            <td>{editable ? <input className={s.cellInput} style={{ width: 58 }} value={r.account ?? ''} onChange={e => upd(i, 'account', e.target.value)} /> : r.account}</td>
                            <td>{editable ? <input className={s.cellInput} style={{ width: 100 }} value={r.sub_account ?? ''} onChange={e => upd(i, 'sub_account', e.target.value)} /> : r.sub_account}</td>
                            <td>{editable ? <input className={s.cellInput} style={{ width: 34 }} value={r.proj ?? ''} onChange={e => upd(i, 'proj', e.target.value)} /> : r.proj}</td>
                            <td>{editable ? <input className={s.cellInputWide} value={r.desc ?? ''} onChange={e => upd(i, 'desc', e.target.value)} /> : r.desc}</td>
                            <td className={`${s.num} ${r.debit ? s.dr : ''}`}>
                                {editable
                                    ? <NumInput className={s.cellNumInput} value={r.debit ?? 0} onChange={v => upd(i, 'debit', v)} />
                                    : (r.debit ? fmt(r.debit) : '—')}
                            </td>
                            <td className={`${s.num} ${r.credit ? s.cr : ''}`}>
                                {editable
                                    ? <NumInput className={s.cellNumInput} value={r.credit ?? 0} onChange={v => upd(i, 'credit', v)} />
                                    : (r.credit ? fmt(r.credit) : '—')}
                            </td>
                        </tr>
                    ))}
                    <tr className={s.totalRow}>
                        {editable && <td></td>}
                        <td colSpan={5} style={{ textAlign: 'right', paddingRight: 10 }}>Total</td>
                        <td className={s.num} style={{ minWidth: 110 }}>{fmt(totalDr)}</td>
                        <td className={s.num} style={{ minWidth: 110 }}>{fmt(totalCr)}</td>
                    </tr>
                </tbody>
            </table>
            {editable && (
                <div style={{ padding: '4px 10px' }}>
                    <button className={s.btnAddRow} onClick={add}>+ Add Row</button>
                </div>
            )}
            <div className={s.balanceLine}>
                {balanced
                    ? <span className={s.ok}>✓ Balanced</span>
                    : <span className={s.err}>✗ Out of balance by {fmt(Math.abs(totalDr - totalCr))}</span>}
            </div>
        </div>
    );
}

// ── GL Header Block ───────────────────────────────────────────
function GlHeaderBlock({ entryKey, defaults, shown, onToggle, values, onChange }) {
    const h = { ...defaults, ...values };
    const fields = [
        { key: 'module',        label: 'Module' },
        { key: 'branch',        label: 'Branch' },
        { key: 'ledger',        label: 'Ledger' },
        { key: 'currency',      label: 'Currency' },
        { key: 'txn_date',      label: 'Transaction Date' },
        { key: 'post_period',   label: 'Post Period' },
        { key: 'approval_type', label: 'Approval Type' },
        { key: 'description',   label: 'Description', wide: true },
    ];
    return (
        <div style={{ marginTop: 6 }}>
            <button className={s.btnGhost} style={{ fontSize: 11 }} onClick={onToggle}>
                {shown ? '▲ Hide GL Header' : '▼ GL Header'}
            </button>
            {shown && (
                <div style={{ marginTop: 6, background: '#f0f9ff', border: '1px solid #bae6fd',
                    borderRadius: 6, padding: '10px 14px', display: 'flex', flexWrap: 'wrap', gap: '10px 20px' }}>
                    {fields.map(f => (
                        <div key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: 2,
                            minWidth: f.wide ? 320 : 130 }}>
                            <span style={{ fontSize: 10, fontWeight: 600, color: '#0369a1',
                                textTransform: 'uppercase', letterSpacing: '0.04em' }}>{f.label}</span>
                            <input
                                className={s.cellInput}
                                style={{ width: f.wide ? 310 : 120, fontSize: 12 }}
                                value={h[f.key] ?? ''}
                                onChange={e => onChange(f.key, e.target.value)}
                            />
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

// ════════════════════════════════════════════════════════════
export default function Allocation() {
    const [period,     setPeriod]     = useState('202601');
    const [activeStep, setActiveStep] = useState('1');
    const [stepStatus, setStepStatus] = useState({ '1':'idle','2':'idle','3':'idle','4':'idle','5':'idle' });
    const [stepData,   setStepData]   = useState({});
    const [stepInputs, setStepInputs] = useState({});
    const [ytd1m,      setYtd1m]      = useState({ hotels: {}, hhg: 0, prev_period: null });
    const [showFormula,  setShowFormula]  = useState(false);
    const [glHeaders,    setGlHeaders]    = useState({});
    const [showGlHeader, setShowGlHeader] = useState({});
    const [processing, setProcessing] = useState(false);
    const [saving,     setSaving]     = useState(false);
    const [posting,    setPosting]    = useState(false);
    const [reversing,  setReversing]  = useState(false);
    const [error,      setError]      = useState('');

    const periodTimer   = useRef(null);
    const autoSaveTimer = useRef(null);
    const autoDataTimer = useRef(null);
    const fileInputRef  = useRef(null);

    // ── Load period state ─────────────────────────────────────
    const loadPeriodState = useCallback(async (p) => {
        setError('');
        try {
            const [statusRes, ytdRes] = await Promise.all([
                apiClient.get(`/api/closing/status/${p}`),
                apiClient.get(`/api/closing/ytd1m/${p}`),
            ]);
            const statuses = statusRes.data.steps || {};
            setStepStatus(statuses);
            setYtd1m(ytdRes.data);
            const toLoad = STEPS.map(st => st.id).filter(id => statuses[id] !== 'idle');
            const loaded = {}, inputs = {};
            await Promise.all(toLoad.map(async (id) => {
                const { data } = await apiClient.get(`/api/closing/step/${p}/${id}`);
                loaded[id] = data.data;
                inputs[id] = data.inputs || {};
            }));
            setStepData(loaded);
            setStepInputs(inputs);
        } catch (e) { setError(e.response?.data?.error || e.message); }
    }, []);

    useEffect(() => {
        if (!/^\d{6}$/.test(period)) return;
        clearTimeout(periodTimer.current);
        periodTimer.current = setTimeout(() => loadPeriodState(period), 400);
        return () => clearTimeout(periodTimer.current);
    }, [period, loadPeriodState]);

    // ── Queue save of draft data ──────────────────────────────
    function queueDataSave(step, newData) {
        clearTimeout(autoDataTimer.current);
        autoDataTimer.current = setTimeout(() => {
            apiClient.post('/api/closing/save-draft-data', { period, step, data: newData }).catch(() => {});
        }, 600);
    }

    // ── Immutable deep setter ─────────────────────────────────
    function setNested(obj, path, value) {
        if (!path.length) return value;
        const [h, ...rest] = path;
        return { ...obj, [h]: setNested(obj[h] || {}, rest, value) };
    }

    // ── JE calculation helpers (frontend mirrors backend) ─────
    function calcJe1a(items) {
        const je = [];
        for (const item of items.filter(i => i.share != null && Math.abs(Number(i.share)) >= 0.01)) {
            const abs  = Math.abs(Number(item.share));
            const desc = `${period} Investment Revenue - ${item.label || item.from_branch}`;

            let crBranch, crAccount, drBranch, drAccount;
            if (item.source === 'ERP') {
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

            if (Number(item.share) >= 0) {
                je.push({ branch: crBranch, account: crAccount, sub_account: item.sub_account || '', proj: 'X', desc, debit: 0,   credit: abs });
                je.push({ branch: drBranch, account: drAccount, sub_account: '000-000-000',          proj: 'X', desc, debit: abs, credit: 0   });
            } else {
                je.push({ branch: crBranch, account: crAccount, sub_account: item.sub_account || '', proj: 'X', desc, debit: abs, credit: 0   });
                je.push({ branch: drBranch, account: drAccount, sub_account: '000-000-000',          proj: 'X', desc, debit: 0,   credit: abs });
            }
        }
        return je;
    }

    function calcJe1b(items) {
        const je = [];
        for (const item of items) {
            const share = Number(item.share) || 0;
            if (share === 0) continue;
            const shPct = item.shareholding ? `${(item.shareholding * 100).toFixed(1)}%` : '';
            const desc = `${period} Operator's Profit Shares - ${item.from_branch}${shPct ? ` (${shPct})` : ''}`;
            je.push({ branch: item.to_branch, account: '61100', sub_account: item.sub_account || '', proj: 'X', desc, debit: 0, credit: share });
        }
        return recalcJe1bBalance(je);
    }

    // ── Recalculate Entry 2 balancing entry (VIP) ─────────────
    function recalcJe1bBalance(rows) {
        const nonBal = rows.filter(r => !r._balancing);
        const totCr  = r2(nonBal.reduce((s, r) => s + (Number(r.credit) || 0), 0));
        const totDr  = r2(nonBal.reduce((s, r) => s + (Number(r.debit)  || 0), 0));
        const diff   = r2(totCr - totDr);
        const existing = rows.find(r => r._balancing);
        const balRow = {
            ...(existing || {}),
            _balancing: true,
            branch:      existing?.branch      || 'VIP',
            account:     existing?.account     || '20590',
            sub_account: existing?.sub_account || '000-000-000',
            proj:        existing?.proj        || 'X',
            desc:        existing?.desc        || `${period} Operator's Profit Shares — balancing entry`,
            debit:  diff > 0 ? diff : 0,
            credit: diff < 0 ? r2(Math.abs(diff)) : 0,
        };
        return [...nonBal, balRow];
    }

    function calcJe3(hotels) {
        const je = [];
        for (const h of hotels) {
            const desc = `${period} Accrual Income Tax`;
            je.push({ branch: h.branch, account: '64000', sub_account: '000-000-000', proj: 'X', desc, debit: h.tax_curr || 0, credit: 0 });
            je.push({ branch: h.branch, account: '20306', sub_account: '000-000-000', proj: 'X', desc, debit: 0, credit: h.tax_curr || 0 });
        }
        return je;
    }

    // ── Step 2 AR/AP recalculation (mirrors backend _step2) ──
    function calcArAp2(hotels) {
        const ar_entries = [
            ...hotels.map(h => ({ branch: 'HHG', account: '61200', sub_account: h.sub_account || `${h.branch}-000-000`, desc: `${period} Management Expense-${h.branch}`,    amount: h.mgmt_fee_diff || 0 })),
            ...hotels.map(h => ({ branch: 'HHG', account: '61300', sub_account: h.sub_account || `${h.branch}-000-000`, desc: `${period} Corporate Service Fee-${h.branch}`, amount: h.csf_diff || 0 })),
        ];
        const ap_entries = [
            ...hotels.map(h => ({ branch: h.branch, account: '62200', sub_account: 'HHG-000-000', desc: `${period} Management Expense`,    amount: h.mgmt_fee_diff || 0 })),
            ...hotels.map(h => ({ branch: h.branch, account: '62300', sub_account: 'HHG-000-000', desc: `${period} Corporate Service Fee`, amount: h.csf_diff || 0 })),
        ];
        return { ar_entries, ap_entries };
    }

    function calcJe4(items) {
        const je = [];
        for (const item of items) {
            const abs = Math.abs(Number(item.share) || 0);
            if (abs === 0) continue;
            const shPct = item.shareholding ? Math.round(item.shareholding * 100) : 0;
            if (item.to_branch === 'NA') {
                const desc = `${period} Shares allocation — Building Investor ${shPct}%`;
                je.push({ branch: item.from_branch, account: '30230', sub_account: item.sub_account || '000-000-000', proj: 'X', desc, debit: 0,   credit: abs });
                je.push({ branch: item.from_branch, account: '30200', sub_account: '000-000-000',                     proj: 'X', desc, debit: abs, credit: 0   });
            } else {
                const sub  = item.sub_account || `${item.from_branch}-000-000`;
                const desc = `${period} Investment Revenue - ${item.from_branch} (${shPct}%)`;
                je.push({ branch: item.to_branch,   account: '61100', sub_account: sub,            proj: 'X', desc, debit: 0,   credit: abs });
                je.push({ branch: item.from_branch, account: '30200', sub_account: '000-000-000',  proj: 'X', desc, debit: abs, credit: 0   });
            }
        }
        return je;
    }

    function calcJe5(d) {
        const desc = `${period} Accrual Income Tax`;
        return [
            { branch: 'HHG', account: '64000', sub_account: '000-000-000', proj: 'X', desc, debit: d.tax_curr || 0, credit: 0 },
            { branch: 'HHG', account: '20306', sub_account: '000-000-000', proj: 'X', desc, debit: 0, credit: d.tax_curr || 0 },
        ];
    }

    // ── Step-specific update functions with formula calc ──────
    function update1aItem(idx, field, value) {
        const d = stepData['1'];
        if (!d) return;
        const items = d.step1a.items.map((item, i) => {
            if (i !== idx) return item;
            const upd = { ...item, [field]: value };
            // Re-calc share for all rows when ni or shareholding changes
            if (field === 'ni' || field === 'shareholding') {
                if (upd.shareholding != null) {
                    upd.share = r2((upd.ni || 0) * upd.shareholding);
                } else if (upd.source !== 'ERP') {
                    // Manual rows without shareholding: share = ni directly
                    upd.share = upd.ni ?? null;
                } else {
                    upd.share = r2((upd.ni || 0) * (upd.shareholding || 0));
                }
            }
            return upd;
        });
        const je = calcJe1a(items);
        const newD = { ...d, step1a: { ...d.step1a, items, je } };
        setStepData(prev => ({ ...prev, '1': newD }));
        queueDataSave('1', newD);
    }

    function update1bItem(idx, field, value) {
        const d = stepData['1'];
        if (!d) return;
        const items = d.step1b.items.map((item, i) => {
            if (i !== idx) return item;
            const upd = { ...item, [field]: value };
            if (field === 'email_amount' || field === 'shareholding') {
                upd.share = r2((upd.email_amount || 0) * (upd.shareholding || 0));
            }
            return upd;
        });
        const je = calcJe1b(items);
        const newD = { ...d, step1b: { ...d.step1b, items, je } };
        setStepData(prev => ({ ...prev, '1': newD }));
        queueDataSave('1', newD);
    }

    function update2Hotel(idx, field, value) {
        const d = stepData['2'];
        if (!d) return;
        const hotels = d.hotels.map((h, i) => {
            if (i !== idx) return h;
            const u = { ...h, [field]: value };
            // Derive sub_account from branch if missing
            if (!u.sub_account && u.branch) u.sub_account = `${u.branch}-000-000`;
            if (field === 'branch' && value) u.sub_account = `${value}-000-000`;
            // Recalculate formula chain
            if (field === 'r_tot' || field === 'a_sum') u.revenue = r2((u.r_tot || 0) + (u.a_sum || 0));
            // Always recalc csf/diff when revenue or csf_booked changes
            u.csf      = r2((u.revenue || 0) * 0.05);
            u.csf_diff = r2(u.csf - (u.csf_booked || 0));
            if (field !== 'mgmt_fee') {
                u.mgmt_fee      = r2(((u.op_inc || 0) - u.csf) * 0.20);
                u.mgmt_fee_diff = r2(u.mgmt_fee - (u.mgmt_fee_booked || 0));
            }
            return u;
        });
        // Don't regenerate AR/AP on cell edits — preserve manual additions
        const newD = { ...d, hotels };
        setStepData(prev => ({ ...prev, '2': newD }));
        queueDataSave('2', newD);
    }

    function update3Hotel(idx, field, value) {
        const d = stepData['3'];
        if (!d) return;
        const hotels = d.hotels.map((h, i) => {
            if (i !== idx) return h;
            const u = { ...h, [field]: value };
            if (field === 'ebt' || field === 'rate') u.tax_ytd = r2((u.ebt || 0) * (u.rate || 0.20));
            u.tax_curr = r2(u.tax_ytd - (u.tax_booked ?? u.ytd_1m ?? 0));
            return u;
        });
        const je    = calcJe3(hotels);
        const total = r2(hotels.reduce((s, h) => s + (h.tax_curr || 0), 0));
        const newD  = { ...d, hotels, je, total };
        setStepData(prev => ({ ...prev, '3': newD }));
        queueDataSave('3', newD);
    }

    function update4Item(idx, field, value) {
        const d = stepData['4'];
        if (!d) return;
        const items = d.items.map((item, i) => {
            if (i !== idx) return item;
            const u = { ...item, [field]: value };
            if (field === 'ni' || field === 'shareholding') {
                u.share_ytd = r2((u.ni || 0) * (u.shareholding || 0));
                u.share     = r2(u.share_ytd - (u.share_booked || 0));
            }
            return u;
        });
        const je    = calcJe4(items);
        const total = r2(items.reduce((s, i) => s + Math.abs(Number(i.share) || 0), 0));
        const newD  = { ...d, items, je, total };
        setStepData(prev => ({ ...prev, '4': newD }));
        queueDataSave('4', newD);
    }

    function update5Field(field, value) {
        const d = stepData['5'];
        if (!d) return;
        const u = { ...d, [field]: value };
        if (field === 'ibt' || field === 'rate') u.tax_ytd = r2((u.ibt || 0) * (u.rate || 0.20));
        u.tax_curr = r2(u.tax_ytd - (u.tax_booked || 0));
        u.je = calcJe5(u);
        setStepData(prev => ({ ...prev, '5': u }));
        queueDataSave('5', u);
    }

    // Generic row operations (for non-formula rows like AR/AP, JE)
    function updateRow(step, path, idx, field, value) {
        const d = stepData[step];
        if (!d) return;
        const arr = path.reduce((x, k) => x?.[k], d);
        if (!Array.isArray(arr)) return;
        const newArr = arr.map((r, i) => i === idx ? { ...r, [field]: value } : r);
        const newD = setNested(d, path, newArr);
        setStepData(prev => ({ ...prev, [step]: newD }));
        queueDataSave(step, newD);
    }

    function addRow(step, path, blank) {
        const d = stepData[step];
        if (!d) return;
        const arr = path.reduce((x, k) => x?.[k], d);
        if (!Array.isArray(arr)) return;
        const ids = arr.map(r => Number(r.id || r._id || 0)).filter(n => !isNaN(n) && n > 0);
        const nextId = ids.length ? Math.max(...ids) + 1 : arr.length + 1;
        const newD = setNested(d, path, [...arr, { ...blank, id: nextId }]);
        setStepData(prev => ({ ...prev, [step]: newD }));
        queueDataSave(step, newD);
    }

    function deleteRow(step, path, idx) {
        const d = stepData[step];
        if (!d) return;
        const arr = path.reduce((x, k) => x?.[k], d);
        if (!Array.isArray(arr)) return;
        const newD = setNested(d, path, arr.filter((_, i) => i !== idx));
        setStepData(prev => ({ ...prev, [step]: newD }));
        queueDataSave(step, newD);
    }

    function jeChange(step, path, rows) {
        const d = stepData[step];
        if (!d) return;
        const newD = setNested(d, path, rows);
        setStepData(prev => ({ ...prev, [step]: newD }));
        queueDataSave(step, newD);
    }

    // ── Validation before Post ────────────────────────────────
    function validateBeforePost(step) {
        const d = stepData[step];
        if (!d) return 'No data to post.';

        const checkJeFields = (rows, label) => {
            if (!rows?.length) return null;
            for (let i = 0; i < rows.length; i++) {
                const r = rows[i];
                if (!String(r.account   || '').trim()) return `${label} Row ${i + 1}: Account cannot be empty.`;
                if (!String(r.sub_account || '').trim()) return `${label} Row ${i + 1}: Sub Account cannot be empty.`;
                if (!String(r.proj      || '').trim()) return `${label} Row ${i + 1}: Project cannot be empty.`;
            }
            return null;
        };

        const checkJe = (rows, label) => {
            const fieldErr = checkJeFields(rows, label);
            if (fieldErr) return fieldErr;
            if (!rows?.length) return null;
            const dr = rows.reduce((s, r) => s + (Number(r.debit)  || 0), 0);
            const cr = rows.reduce((s, r) => s + (Number(r.credit) || 0), 0);
            return Math.abs(dr - cr) > 0.01
                ? `${label} out of balance — Debit ${fmt(dr)} ≠ Credit ${fmt(cr)}`
                : null;
        };

        if (step === '1') return checkJe(d.step1a?.je, 'Entry 1') || checkJe(d.step1b?.je, 'Entry 2');
        if (step === '2') {
            const ar = (d.ar_entries || []).reduce((s, r) => s + (Number(r.amount) || 0), 0);
            const ap = (d.ap_entries || []).reduce((s, r) => s + (Number(r.amount) || 0), 0);
            return Math.abs(ar - ap) > 0.01 ? `AR ${fmt(ar)} ≠ AP ${fmt(ap)}` : null;
        }
        if (step === '3') return checkJe(d.je, 'Entry 3');
        if (step === '4') return checkJe(d.je, 'Entry 4');
        if (step === '5') return checkJe(d.je, 'Entry 5');
        return null;
    }

    // ── Process ───────────────────────────────────────────────
    async function handleProcess(step) {
        setProcessing(true); setError('');
        try {
            const { data } = await apiClient.post('/api/closing/process', { period, step });
            setStepStatus(prev => ({ ...prev, [step]: 'draft' }));
            setStepData(prev => ({ ...prev, [step]: data.data }));
            setStepInputs(prev => ({ ...prev, [step]: data.inputs || {} }));
        } catch (e) {
            setError(e.response?.data?.error || e.message);
        } finally { setProcessing(false); }
    }

    // ── Structured inputs + recalculate ──────────────────────
    function updateInputs(step, newInputs) {
        setStepInputs(prev => ({ ...prev, [step]: newInputs }));
        clearTimeout(autoSaveTimer.current);
        autoSaveTimer.current = setTimeout(async () => {
            setSaving(true);
            try {
                const { data } = await apiClient.post('/api/closing/save-draft', { period, step, inputs: newInputs });
                setStepData(prev => ({ ...prev, [step]: data.data }));
            } catch (e) { setError(e.response?.data?.error || e.message); }
            finally { setSaving(false); }
        }, 600);
    }

    // ── Post ──────────────────────────────────────────────────
    async function handlePost(step) {
        const validErr = validateBeforePost(step);
        if (validErr) { setError(validErr); return; }
        setPosting(true); setError('');
        try {
            const { data } = await apiClient.post('/api/closing/post-step', { period, step });
            setStepStatus(prev => ({ ...prev, [step]: 'posted' }));
            setStepData(prev => ({ ...prev, [step]: data.data }));
            // Auto-navigate to next step
            const nextStep = String(parseInt(step) + 1);
            if (STEPS.find(st => st.id === nextStep)) setActiveStep(nextStep);
        } catch (e) {
            setError(e.response?.data?.error || e.message);
        } finally { setPosting(false); }
    }

    // ── Reverse (sequential lock: must reverse from highest step down) ──
    async function handleReverse(step) {
        const stepNum = parseInt(step);
        // Check if any downstream step is still posted
        const blockedBy = [];
        for (let n = stepNum + 1; n <= 5; n++) {
            if (stepStatus[String(n)] === 'posted') blockedBy.push(n);
        }
        if (blockedBy.length > 0) {
            setError(`Cannot reverse Step ${step}. Please reverse Step ${blockedBy.join(', ')} first.`);
            return;
        }
        if (!window.confirm(
            `Reverse Step ${step}?\n\nThis will reverse the posted entries back to ERP and return Step ${step} to draft state.\n\nContinue?`
        )) return;
        setReversing(true); setError('');
        try {
            const { data } = await apiClient.post('/api/closing/reverse-step', { period, step });
            setStepStatus(data.steps);
            // Navigate to previous step (or stay on 1)
            const prevStep = String(Math.max(1, stepNum - 1));
            setActiveStep(prevStep);
        } catch (e) {
            setError(e.response?.data?.error || e.message);
        } finally { setReversing(false); }
    }

    // ── Branch data lookup for Step 2 (auto-fill from ERP snapshot) ─
    async function lookupBranchData2(idx, branch) {
        if (!branch) return;
        try {
            const { data: result } = await apiClient.get(
                `/api/closing/branch-lookup/${period}/${encodeURIComponent(branch)}`
            );
            const d = stepData['2'];
            if (!d) return;
            const hotels = d.hotels.map((h, i) => {
                if (i !== idx) return h;
                const revenue = r2((result.r_tot || 0) + (result.a_sum || 0));
                const csf     = r2(revenue * 0.05);
                const mgmt_fee = r2(((result.op_inc || 0) - csf) * 0.20);
                return {
                    ...h,
                    branch,
                    r_tot:            result.r_tot || 0,
                    a_codes:          result.a_codes || [],
                    a_sum:            result.a_sum || 0,
                    revenue,
                    op_inc:           result.op_inc || 0,
                    csf,
                    csf_booked:       result.csf_booked || 0,
                    csf_diff:         r2(csf - (result.csf_booked || 0)),
                    mgmt_fee,
                    mgmt_fee_booked:  result.mgmt_fee_booked || 0,
                    mgmt_fee_diff:    r2(mgmt_fee - (result.mgmt_fee_booked || 0)),
                    sub_account:      result.sub_account || `${branch}-000-000`,
                };
            });
            // Regenerate AR/AP with updated hotel values
            const { ar_entries, ap_entries } = calcArAp2(hotels);
            const newD = { ...d, hotels, ar_entries, ap_entries };
            setStepData(prev => ({ ...prev, '2': newD }));
            queueDataSave('2', newD);
        } catch (e) { /* silently ignore lookup errors */ }
    }

    // ── Branch data lookup for Step 4 (auto-fill NI → share) ─
    async function lookupBranchData4(idx, branch) {
        if (!branch) return;
        try {
            const { data: result } = await apiClient.get(
                `/api/closing/branch-lookup/${period}/${encodeURIComponent(branch)}`
            );
            const d = stepData['4'];
            if (!d) return;
            const items = d.items.map((item, i) => {
                if (i !== idx) return item;
                const ni           = result.ni || 0;
                const share_ytd    = r2(ni * (item.shareholding || 0));
                const share_booked = item.share_booked || 0;
                const share        = r2(share_ytd - share_booked);
                return { ...item, from_branch: branch, ni, share_ytd, share_booked, share, sub_account: result.sub_account || `${branch}-000-000` };
            });
            const je    = calcJe4(items);
            const total = r2(items.reduce((s, i) => s + Math.abs(Number(i.share) || 0), 0));
            const newD  = { ...d, items, je, total };
            setStepData(prev => ({ ...prev, '4': newD }));
            queueDataSave('4', newD);
        } catch (e) { /* silently ignore */ }
    }

    // ── Branch data lookup for Step 3 (auto-fill EBT + T_INC) ─
    async function lookupBranchData3(idx, branch) {
        if (!branch) return;
        try {
            const { data: result } = await apiClient.get(
                `/api/closing/branch-lookup/${period}/${encodeURIComponent(branch)}`
            );
            const d = stepData['3'];
            if (!d) return;
            const hotels = d.hotels.map((h, i) => {
                if (i !== idx) return h;
                const u = { ...h, ebt: result.ebt, tax_booked: result.tax_booked };
                u.tax_ytd  = r2(u.ebt * (u.rate || 0.20));
                u.tax_curr = r2(u.tax_ytd - u.tax_booked);
                return u;
            });
            const je    = calcJe3(hotels);
            const total = r2(hotels.reduce((s, h) => s + (h.tax_curr || 0), 0));
            const newD  = { ...d, hotels, je, total };
            setStepData(prev => ({ ...prev, '3': newD }));
            queueDataSave('3', newD);
        } catch (e) { /* silently ignore lookup errors */ }
    }

    // ── File upload for Step 1B (image / PDF reference) ───────
    async function handleFileUpload1b(e) {
        const file = e.target.files?.[0];
        if (!file) return;
        // Just show filename as confirmation — amounts entered manually
        alert(`File "${file.name}" attached as reference.\nPlease enter the revenue amounts manually in the table.`);
        if (fileInputRef.current) fileInputRef.current.value = '';
    }

    // ── Structured input helpers ──────────────────────────────
    function setManual1a(id, value) {
        const inp = stepInputs['1'] || {};
        updateInputs('1', { ...inp, step1a_manual: { ...(inp.step1a_manual || {}), [id]: value === '' ? null : Number(value) } });
        // Also update ni locally so share recalculates immediately
        const items = stepData['1']?.step1a?.items;
        if (items) {
            const idx = items.findIndex(it => it.id === id);
            if (idx >= 0) update1aItem(idx, 'ni', value === '' ? null : Number(value));
        }
    }
    function setEmail1b(id, value) {
        const inp = stepInputs['1'] || {};
        updateInputs('1', { ...inp, step1b_email: { ...(inp.step1b_email || {}), [id]: value === '' ? null : Number(value) } });
        // Also trigger local formula update
        const items = stepData['1']?.step1b?.items;
        if (items) {
            const idx = items.findIndex(it => it.id === id);
            if (idx >= 0) update1bItem(idx, 'email_amount', value === '' ? 0 : Number(value));
        }
    }
    function setYtd1mHotel(branch, value) {
        const inp = stepInputs['3'] || {};
        updateInputs('3', { ...inp, ytd_1m_overrides: { ...(inp.ytd_1m_overrides || {}), [branch]: value === '' ? null : Number(value) } });
        const d = stepData['3'];
        if (d) {
            const idx = d.hotels.findIndex(h => h.branch === branch);
            if (idx >= 0) update3Hotel(idx, 'ytd_1m', value === '' ? 0 : Number(value));
        }
    }
    function setYtd1mHhg(value) {
        const inp = stepInputs['5'] || {};
        updateInputs('5', { ...inp, ytd_1m_override: value === '' ? null : Number(value) });
        update5Field('ytd_1m', value === '' ? 0 : Number(value));
    }
    function getHotelYtd(branch) {
        const o = stepInputs['3']?.ytd_1m_overrides?.[branch];
        return o != null ? o : (ytd1m.hotels[branch] || 0);
    }
    function getHhgYtd() {
        const o = stepInputs['5']?.ytd_1m_override;
        return o != null ? o : (ytd1m.hhg || 0);
    }

    // ── GL Header helpers ─────────────────────────────────────
    function glDefaults(key) {
        const map = {
            e1a: { branch: 'HHG', description: `${period} Operator Profit Sharing` },
            e1b: { branch: 'HHO', description: `${period} Operator Profit Sharing from Zac` },
            e3:  { branch: 'HHO', description: `${period} Accrual Income Tax — Hotels` },
            e4:  { branch: 'HHG', description: `${period} Profit Allocation` },
            e5:  { branch: 'HHG', description: `${period} Accrual Income Tax — HHG` },
        };
        const specific = map[key] || {};
        return {
            module: 'GL', ledger: 'MGMT', currency: 'PHP',
            txn_date: lastDayOfPeriod(period), post_period: postPeriod(period),
            approval_type: 'General',
            branch: 'HHG', description: '',
            ...specific,
        };
    }
    function setGlField(key, field, value) {
        setGlHeaders(prev => ({ ...prev, [key]: { ...(prev[key] || {}), [field]: value } }));
    }
    function toggleGl(key) {
        setShowGlHeader(prev => ({ ...prev, [key]: !prev[key] }));
    }

    // ── Step Actions ──────────────────────────────────────────
    function StepActions({ step }) {
        const status  = stepStatus[step] || 'idle';
        const stepNum = parseInt(step);
        const prevOk  = stepNum === 1 || stepStatus[String(stepNum - 1)] === 'posted';

        if (status === 'posted') {
            const downstreamPosted = [];
            for (let n = stepNum + 1; n <= 5; n++) {
                if (stepStatus[String(n)] === 'posted') downstreamPosted.push(n);
            }
            const canRev = downstreamPosted.length === 0;
            return (
                <div className={s.actionBar}>
                    <StatusBadge status="posted" />
                    <span className={s.muted}>This step has been posted to ERP.</span>
                    <button className={`${s.btn} ${s.btnPost}`} onClick={() => handleReverse(step)}
                        disabled={reversing || !canRev}
                        title={!canRev ? `Reverse Step ${downstreamPosted.join(', ')} first` : ''}>
                        {reversing ? 'Reversing…' : 'Reverse'}
                    </button>
                    {!canRev && <span className={s.warn}>Reverse Step {downstreamPosted.join(', ')} first</span>}
                </div>
            );
        }
        if (status === 'draft') {
            return (
                <div className={s.actionBar}>
                    <StatusBadge status="draft" />
                    {saving && <span className={s.savingLabel}>Saving…</span>}
                    <button className={`${s.btn} ${s.btnPost}`} onClick={() => handlePost(step)} disabled={posting}>
                        {posting ? 'Posting…' : 'Post'}
                    </button>
                    <button className={s.btnGhost} onClick={() => handleProcess(step)} disabled={processing} title="Reset to system-calculated values">
                        Default
                    </button>
                    <span className={s.muted}>Edit cells to override. "Default" resets to calculated values.</span>
                </div>
            );
        }
        return (
            <div className={s.actionBar}>
                <StatusBadge status="idle" />
                {!prevOk && <span className={s.warn}>Complete Step {stepNum - 1} first.</span>}
                <button className={s.btn} onClick={() => handleProcess(step)} disabled={processing || !prevOk}>
                    {processing ? 'Processing…' : 'Process'}
                </button>
            </div>
        );
    }

    // ══════════════════════════════════════════════════════════
    // Step renderers
    // ══════════════════════════════════════════════════════════

    function renderStep1() {
        const d        = stepData['1'];
        const editable = stepStatus['1'] === 'draft';
        const inp      = stepInputs['1'] || {};

        return (
            <>
                <StepActions step="1" />
                {!d ? <div className={s.emptyStep}>Click <b>Process</b> to fetch data and calculate.</div> : (<>
                    {/* Part A */}
                    <div className={s.subLabel}>Part A — ERP Sources + Manual Input</div>
                    <div className={s.formulaBox}>
                        <b>ERP rows:</b> NI fetched from snapshot → Share = NI × Share% (auto-calculated). &nbsp;
                        <b>Manual rows:</b> enter Share amount directly.
                    </div>
                    <table className={s.table} style={{ width: 'auto', minWidth: 580 }}>
                        <thead><tr>
                            {editable && <th style={{ width: 28, minWidth: 28 }}></th>}
                            <th style={{ width: 28, minWidth: 28, textAlign: 'center' }}>#</th>
                            <th style={{ width: 65 }}>Source</th>
                            <th style={{ width: 130 }}>From</th>
                            <th style={{ width: 60 }}>To</th>
                            <th style={{ width: 60 }}>Share%</th>
                            <th style={{ width: 110 }}>Type</th>
                            <th className={s.num} style={{ width: 150 }}>NI / Amount</th>
                            <th className={s.num} style={{ width: 130 }}>Share</th>
                        </tr></thead>
                        <tbody>
                            {d.step1a.items.map((item, idx) => {
                                const isERP = item.source === 'ERP';
                                return (
                                    <tr key={item.id ?? idx} className={isERP ? '' : s.manualRow}>
                                        {editable && <td><button className={s.btnDel} onClick={() => deleteRow('1', ['step1a', 'items'], idx)}>×</button></td>}
                                        <td>{item.id}</td>
                                        <td>{editable
                                            ? <input className={s.cellInput} style={{ width: 58 }} value={item.source ?? ''} onChange={e => update1aItem(idx, 'source', e.target.value)} />
                                            : (isERP ? 'ERP' : 'Manual')}
                                        </td>
                                        <td>{editable
                                            ? <input className={s.cellInput} style={{ width: 118 }} value={item.from_branch ?? ''} onChange={e => update1aItem(idx, 'from_branch', e.target.value)} />
                                            : item.from_branch}
                                        </td>
                                        <td>{editable
                                            ? <input className={s.cellInput} style={{ width: 55 }} value={item.to_branch ?? ''} onChange={e => update1aItem(idx, 'to_branch', e.target.value)} />
                                            : item.to_branch}
                                        </td>
                                        <td>
                                            {editable
                                                ? <input className={s.cellInput} style={{ width: 55 }} type="number" step="0.1"
                                                    value={item.shareholding != null ? +(item.shareholding * 100).toFixed(4) : ''}
                                                    onChange={e => update1aItem(idx, 'shareholding', e.target.value === '' ? null : Number(e.target.value) / 100)}
                                                    placeholder="%" />
                                                : (item.shareholding != null ? pct(item.shareholding) : 'NA')}
                                        </td>
                                        <td>{editable
                                            ? <input className={s.cellInput} style={{ width: 98 }} value={item.type ?? ''} onChange={e => update1aItem(idx, 'type', e.target.value)} />
                                            : item.type}
                                        </td>
                                        {/* NI / Amount */}
                                        <td className={s.num}>
                                            {isERP ? (
                                                editable
                                                    ? <NumInput className={s.cellNumInput} style={{ width: 130 }} value={item.ni ?? 0} onChange={v => update1aItem(idx, 'ni', v)} />
                                                    : <span className={(item.ni || 0) < 0 ? s.neg : ''}>{fmt(item.ni)}</span>
                                            ) : (
                                                editable
                                                    ? <NumInput className={s.cellNumInput} style={{ width: 130 }}
                                                        value={item._custom ? (item.ni ?? item.share ?? '') : (inp.step1a_manual?.[item.id] ?? item.ni ?? '')}
                                                        placeholder="Enter amount"
                                                        onChange={v => item._custom
                                                            ? update1aItem(idx, 'ni', v)       // custom rows: save ni directly
                                                            : setManual1a(item.id, v)          // master rows: save as input override + local ni
                                                        } />
                                                    : <span className={item.ni == null ? s.muted : ''}>{item.ni != null ? fmt(item.ni) : '—'}</span>
                                            )}
                                        </td>
                                        {/* Share — formula for ERP, same as amount for Manual */}
                                        <td className={s.num}>
                                            {item.share != null
                                                ? <span className={(item.share || 0) < 0 ? s.neg : ''}>{fmt(item.share)}</span>
                                                : <span className={s.muted}>[待輸入]</span>}
                                        </td>
                                    </tr>
                                );
                            })}
                            <tr className={s.totalRow}>
                                {editable && <td></td>}
                                <td colSpan={7} style={{ textAlign: 'right', paddingRight: 10 }}>Total</td>
                                <td className={s.num} style={{ minWidth: 110 }}>{fmt(d.step1a.items.reduce((a, i) => a + (Number(i.share) || 0), 0))}</td>
                            </tr>
                        </tbody>
                    </table>
                    {editable && (
                        <button className={s.btnAddRow} style={{ marginBottom: 6 }} onClick={() => addRow('1', ['step1a', 'items'], {
                            _custom: true, source: 'Manual', from_branch: '', to_branch: '', shareholding: null,
                            type: 'profit share', sub_account: '', label: '', account: '', ni: null, share: null
                        })}>+ Add Row</button>
                    )}
                    <p className={s.note}>⚠ HPOS NI 為負值（虧損），分錄方向相反（Dr 61100 / Cr 30220）。</p>
                    <JeTable
                        label={`Entry 1 | ${period} Operator Profit Shares`}
                        rows={d.step1a.je}
                        editable={editable}
                        onRowsChange={rows => jeChange('1', ['step1a', 'je'], rows)}
                        glHeader={<GlHeaderBlock entryKey="e1a" defaults={glDefaults('e1a')} shown={!!showGlHeader['e1a']} onToggle={() => toggleGl('e1a')} values={glHeaders['e1a'] || {}} onChange={(field, val) => setGlField('e1a', field, val)} />}
                    />

                    {/* Part B */}
                    <div className={s.subLabel} style={{ marginTop: 20 }}>Part B — Manual Upload (Associate Revenue Share)</div>
                    <div className={s.formulaBox} style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                        <span>Revenue from Zac's email. Enter Email Amount → Share = Email Amount × Share% (auto-calculated).</span>
                        {editable && (
                            <>
                                <button className={s.btnGhost} onClick={() => fileInputRef.current?.click()}>⬆ Attach File</button>
                                <input ref={fileInputRef} type="file" accept="image/*,.pdf" style={{ display: 'none' }} onChange={handleFileUpload1b} />
                            </>
                        )}
                    </div>
                    <table className={s.table} style={{ width: 'auto', minWidth: 560 }}>
                        <thead><tr>
                            {editable && <th style={{ width: 28, minWidth: 28 }}></th>}
                            <th style={{ width: 28, minWidth: 28, textAlign: 'center' }}>#</th>
                            <th style={{ width: 90 }}>From</th>
                            <th style={{ width: 60 }}>To</th>
                            <th style={{ width: 60 }}>Share%</th>
                            <th className={s.num} style={{ width: 130 }}>Email Amount</th>
                            <th className={s.num} style={{ width: 110 }}>Share (auto)</th>
                        </tr></thead>
                        <tbody>
                            {d.step1b.items.map((item, idx) => (
                                <tr key={item.id ?? idx}>
                                    {editable && <td><button className={s.btnDel} onClick={() => deleteRow('1', ['step1b', 'items'], idx)}>×</button></td>}
                                    <td>{item.id}</td>
                                    <td>{editable
                                        ? <input className={s.cellInput} style={{ width: 80 }} value={item.from_branch ?? ''} onChange={e => update1bItem(idx, 'from_branch', e.target.value)} />
                                        : item.from_branch}
                                    </td>
                                    <td>{editable
                                        ? <input className={s.cellInput} style={{ width: 55 }} value={item.to_branch ?? ''} onChange={e => update1bItem(idx, 'to_branch', e.target.value)} />
                                        : item.to_branch}
                                    </td>
                                    <td>
                                        {editable
                                            ? <input className={s.cellInput} style={{ width: 55 }} type="number" step="0.1"
                                                value={item.shareholding != null ? +(item.shareholding * 100).toFixed(4) : ''}
                                                onChange={e => update1bItem(idx, 'shareholding', e.target.value === '' ? 0 : Number(e.target.value) / 100)}
                                                placeholder="%" />
                                            : pct(item.shareholding)}
                                    </td>

                                    <td className={s.num}>
                                        {editable
                                            ? <NumInput className={s.numInput}
                                                value={item._custom ? (item.email_amount ?? '') : (inp.step1b_email?.[item.id] ?? item.email_amount ?? '')}
                                                onChange={v => item._custom
                                                    ? update1bItem(idx, 'email_amount', v)   // custom rows: save direct to draft
                                                    : setEmail1b(item.id, v)                 // master rows: save as input override
                                                } />
                                            : fmt(item.email_amount)}
                                    </td>
                                    {/* Share is auto-calculated */}
                                    <td className={s.num}><span className={s.autoCalc}>{fmt(item.share)}</span></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    {editable && (
                        <button className={s.btnAddRow} style={{ marginBottom: 6 }} onClick={() => addRow('1', ['step1b', 'items'], {
                            _custom: true, from_branch: '', to_branch: '', shareholding: 0,
                            type: 'profit share', sub_account: '', snapshot_code: '', ref_amount: 0, email_amount: 0, share: 0
                        })}>+ Add Row</button>
                    )}
                    <JeTable
                        label={`Entry 2 | ${period} Operator Profit Shares from Zac`}
                        rows={d.step1b.je}
                        editable={editable}
                        onRowsChange={rows => jeChange('1', ['step1b', 'je'], recalcJe1bBalance(rows))}
                        glHeader={<GlHeaderBlock entryKey="e1b" defaults={glDefaults('e1b')} shown={!!showGlHeader['e1b']} onToggle={() => toggleGl('e1b')} values={glHeaders['e1b'] || {}} onChange={(field, val) => setGlField('e1b', field, val)} />}
                    />
                </>)}
            </>
        );
    }

    function renderStep2() {
        const d        = stepData['2'];
        const editable = stepStatus['2'] === 'draft';

        return (
            <>
                <StepActions step="2" />
                {!d ? <div className={s.emptyStep}>Click <b>Process</b> to calculate.</div> : (<>
                    <div style={{ marginBottom: 8 }}>
                        <button className={s.btnGhost} onClick={() => setShowFormula(v => !v)} style={{ fontSize: 11 }}>
                            {showFormula ? '▲ Hide formula' : '▼ Show formula'}
                        </button>
                    </div>
                    {showFormula && (
                        <div className={s.formulaBox} style={{ marginBottom: 10 }}>
                            <b>Total Revenue = Hotel Revenue + Ancillary Revenue</b> &nbsp;|&nbsp;
                            <b>CSF-YTD = Total Revenue × 5%</b> &nbsp;|&nbsp;
                            <b>Mgmt-YTD = (Total Operating Income − CSF-YTD) × 20%</b>
                            <br />
                            <b>CSF-Booked</b> = ERP M_CORP &nbsp;|&nbsp; <b>Mgmt Fee-Booked</b> = ERP M_HOTEL &nbsp;|&nbsp;
                            <em>CSF / Mgmt Fee (net) = YTD − Booked — these amounts are posted.</em>
                        </div>
                    )}

                    {/* Hotels calculation table */}
                    <div className={s.tableScroll}>
                    <table className={s.table}>
                        <thead><tr>
                            {editable && <th style={{ width: 28, minWidth: 28, padding: '6px 4px' }}></th>}
                            <th style={{ width: 28, minWidth: 28, textAlign: 'center', padding: '6px 4px' }}>#</th>
                            <th style={{ minWidth: 55, width: 55 }}>Branch</th>
                            <th className={s.num} style={{ minWidth: 105, width: 105 }}>Hotel Revenue</th>
                            <th className={s.num} style={{ minWidth: 105, width: 105 }}>Ancillary Revenue</th>
                            <th className={s.num} style={{ minWidth: 105, width: 105 }}>Total Revenue <span className={s.autoCalc}>●</span></th>
                            <th className={s.num} style={{ minWidth: 110, width: 110 }}>Op. Income</th>
                            {showFormula && <th className={s.num} style={{ minWidth: 95, width: 95 }}>CSF-YTD <span className={s.autoCalc}>●</span></th>}
                            {showFormula && <th className={s.num} style={{ minWidth: 95, width: 95 }}>Mgmt-YTD <span className={s.autoCalc}>●</span></th>}
                            <th className={s.num} style={{ minWidth: 95, width: 95 }}>CSF Booked</th>
                            <th className={s.num} style={{ minWidth: 95, width: 95 }}>Mgmt Booked</th>
                            <th className={s.num} style={{ minWidth: 90, width: 90 }}>CSF (Net) <span className={s.autoCalc}>●</span></th>
                            <th className={s.num} style={{ minWidth: 90, width: 90 }}>Mgmt (Net) <span className={s.autoCalc}>●</span></th>
                        </tr></thead>
                        <tbody>
                            {d.hotels.map((h, idx) => (
                                <tr key={h.id ?? idx}>
                                    {editable && <td><button className={s.btnDel} onClick={() => {
                                        const d2 = stepData['2'];
                                        if (!d2) return;
                                        const hotels = d2.hotels.filter((_, i) => i !== idx);
                                        const { ar_entries, ap_entries } = calcArAp2(hotels);
                                        const newD = { ...d2, hotels, ar_entries, ap_entries };
                                        setStepData(prev => ({ ...prev, '2': newD }));
                                        queueDataSave('2', newD);
                                    }}>×</button></td>}
                                    <td style={{ width: 28, textAlign: 'center' }}>{idx + 1}</td>
                                    <td>{editable
                                        ? <input className={s.cellInput} style={{ width: 58 }} value={h.branch ?? ''}
                                            onChange={e => update2Hotel(idx, 'branch', e.target.value)}
                                            onBlur={e => lookupBranchData2(idx, e.target.value)} />
                                        : h.branch}
                                    </td>
                                    <td className={s.num}>{editable
                                        ? <NumInput className={s.cellNumInput} value={h.r_tot ?? 0} onChange={v => update2Hotel(idx, 'r_tot', v)} />
                                        : fmt(h.r_tot)}
                                    </td>
                                    <td className={s.num}>
                                        {fmt(h.a_sum)}
                                        {showFormula && !editable && h.a_codes?.length > 0 && (
                                            <div className={s.tinyNote}>{h.a_codes.map(c => `${c.line_code.replace(/^A_/, '').replace(/_R$/, '')}:${c.amount >= 0 ? '+' : ''}${fmt(c.amount)}`).join(', ')}</div>
                                        )}
                                    </td>
                                    <td className={s.num}><span className={s.autoCalc}>{fmt(h.revenue)}</span></td>
                                    <td className={s.num}>{editable
                                        ? <NumInput className={s.cellNumInput} value={h.op_inc ?? 0} onChange={v => update2Hotel(idx, 'op_inc', v)} />
                                        : fmt(h.op_inc)}
                                    </td>
                                    {showFormula && <td className={s.num}><span className={s.autoCalc}>{fmt(h.csf)}</span></td>}
                                    {showFormula && <td className={s.num}><span className={s.autoCalc}>{fmt(h.mgmt_fee)}</span></td>}
                                    {/* CSF-Booked — from ERP, read-only */}
                                    <td className={s.num}>{fmt(h.csf_booked)}</td>
                                    {/* Mgmt Fee-Booked — from ERP, read-only */}
                                    <td className={s.num}>{fmt(h.mgmt_fee_booked)}</td>
                                    {/* CSF net (diff) — auto-calc */}
                                    <td className={s.num}><span className={s.autoCalc}>{fmt(h.csf_diff)}</span></td>
                                    {/* Mgmt Fee net (diff) — auto-calc */}
                                    <td className={s.num}><span className={s.autoCalc}>{fmt(h.mgmt_fee_diff)}</span></td>
                                </tr>
                            ))}
                            <tr className={s.totalRow}>
                                {editable && <td></td>}
                                <td style={{ width: 28 }}></td><td>Total</td>
                                <td className={s.num}>{fmt(d.hotels.reduce((a, h) => a + (h.r_tot || 0), 0))}</td>
                                <td className={s.num}>{fmt(d.hotels.reduce((a, h) => a + (h.a_sum || 0), 0))}</td>
                                <td className={s.num}>{fmt(d.hotels.reduce((a, h) => a + (h.revenue || 0), 0))}</td>
                                <td className={s.num}>{fmt(d.hotels.reduce((a, h) => a + (h.op_inc || 0), 0))}</td>
                                {showFormula && <td className={s.num}>{fmt(d.hotels.reduce((a, h) => a + (h.csf || 0), 0))}</td>}
                                {showFormula && <td className={s.num}>{fmt(d.hotels.reduce((a, h) => a + (h.mgmt_fee || 0), 0))}</td>}
                                <td className={s.num}>{fmt(d.hotels.reduce((a, h) => a + (h.csf_booked || 0), 0))}</td>
                                <td className={s.num}>{fmt(d.hotels.reduce((a, h) => a + (h.mgmt_fee_booked || 0), 0))}</td>
                                <td className={s.num}>{fmt(d.hotels.reduce((a, h) => a + (h.csf_diff || 0), 0))}</td>
                                <td className={s.num}>{fmt(d.hotels.reduce((a, h) => a + (h.mgmt_fee_diff || 0), 0))}</td>
                            </tr>
                        </tbody>
                    </table>
                    </div>{/* end tableScroll */}
                    {editable && (
                        <button className={s.btnAddRow} style={{ marginBottom: 8 }} onClick={() => {
                            const d2 = stepData['2'];
                            if (!d2) return;
                            const ids = d2.hotels.map(r => Number(r.id || 0)).filter(n => !isNaN(n) && n > 0);
                            const nextId = ids.length ? Math.max(...ids) + 1 : d2.hotels.length + 1;
                            const blank = { _custom: true, id: nextId, branch: '', r_tot: 0, a_codes: [], a_sum: 0, revenue: 0, op_inc: 0,
                                csf: 0, csf_booked: 0, csf_diff: 0,
                                mgmt_fee: 0, mgmt_fee_booked: 0, mgmt_fee_diff: 0, sub_account: '' };
                            const hotels = [...d2.hotels, blank];
                            const { ar_entries, ap_entries } = calcArAp2(hotels);
                            const newD = { ...d2, hotels, ar_entries, ap_entries };
                            setStepData(prev => ({ ...prev, '2': newD }));
                            queueDataSave('2', newD);
                        }}>+ Add Row</button>
                    )}

                    {/* AR */}
                    <div className={s.subLabel} style={{ marginTop: 14 }}>AR — HHG Invoice</div>
                    <table className={s.table} style={{ width: 'auto', minWidth: 640 }}>
                        <thead><tr>
                            {editable && <th style={{ width: 28, minWidth: 28 }}></th>}
                            <th style={{ width: 28, minWidth: 28, textAlign: 'center' }}>#</th>
                            <th style={{ width: 58 }}>Branch</th>
                            <th style={{ width: 60 }}>Account</th>
                            <th style={{ width: 110 }}>Sub Account</th>
                            <th style={{ width: 280 }}>Transaction Description</th>
                            <th className={s.num} style={{ width: 110 }}>Amount</th>
                        </tr></thead>
                        <tbody>
                            {(d.ar_entries || []).map((r, i) => (
                                <tr key={i}>
                                    {editable && <td><button className={s.btnDel} onClick={() => deleteRow('2', ['ar_entries'], i)}>×</button></td>}
                                    <td style={{ width: 28, textAlign: 'center' }}>{i + 1}</td>
                                    <td>{editable ? <input className={s.cellInput} style={{ width: 58 }} value={r.branch ?? ''} onChange={e => updateRow('2', ['ar_entries'], i, 'branch', e.target.value)} /> : r.branch}</td>
                                    <td>{editable ? <input className={s.cellInput} style={{ width: 58 }} value={r.account ?? ''} onChange={e => updateRow('2', ['ar_entries'], i, 'account', e.target.value)} /> : r.account}</td>
                                    <td>{editable ? <input className={s.cellInput} style={{ width: 100 }} value={r.sub_account ?? ''} onChange={e => updateRow('2', ['ar_entries'], i, 'sub_account', e.target.value)} /> : r.sub_account}</td>
                                    <td>{editable ? <input className={s.cellInputWide} value={r.desc ?? ''} onChange={e => updateRow('2', ['ar_entries'], i, 'desc', e.target.value)} /> : r.desc}</td>
                                    <td className={s.num}>{editable ? <NumInput className={s.cellNumInput} value={r.amount ?? 0} onChange={v => updateRow('2', ['ar_entries'], i, 'amount', v)} /> : fmt(r.amount)}</td>
                                </tr>
                            ))}
                            <tr className={s.totalRow}>
                                {editable && <td></td>}
                                <td></td><td colSpan={4} style={{ textAlign: 'right' }}>Total</td>
                                <td className={s.num}>{fmt((d.ar_entries || []).reduce((a, r) => a + (r.amount || 0), 0))}</td>
                            </tr>
                        </tbody>
                    </table>
                    {editable && <button className={s.btnAddRow} style={{ marginBottom: 8 }} onClick={() => addRow('2', ['ar_entries'], { branch: '', account: '', sub_account: '', desc: '', amount: 0 })}>+ Add Row</button>}

                    {/* AP — Tax column hidden */}
                    <div className={s.subLabel} style={{ marginTop: 14 }}>AP — Hotel Bills</div>
                    <table className={s.table} style={{ width: 'auto', minWidth: 640 }}>
                        <thead><tr>
                            {editable && <th style={{ width: 28, minWidth: 28 }}></th>}
                            <th style={{ width: 28, minWidth: 28, textAlign: 'center' }}>#</th>
                            <th style={{ width: 58 }}>Branch</th>
                            <th style={{ width: 60 }}>Account</th>
                            <th style={{ width: 110 }}>Sub Account</th>
                            <th style={{ width: 280 }}>Transaction Description</th>
                            <th className={s.num} style={{ width: 110 }}>Amount</th>
                        </tr></thead>
                        <tbody>
                            {(d.ap_entries || []).map((r, i) => (
                                <tr key={i}>
                                    {editable && <td><button className={s.btnDel} onClick={() => deleteRow('2', ['ap_entries'], i)}>×</button></td>}
                                    <td style={{ width: 28, textAlign: 'center' }}>{i + 1}</td>
                                    <td>{editable ? <input className={s.cellInput} style={{ width: 58 }} value={r.branch ?? ''} onChange={e => updateRow('2', ['ap_entries'], i, 'branch', e.target.value)} /> : r.branch}</td>
                                    <td>{editable ? <input className={s.cellInput} style={{ width: 58 }} value={r.account ?? ''} onChange={e => updateRow('2', ['ap_entries'], i, 'account', e.target.value)} /> : r.account}</td>
                                    <td>{editable ? <input className={s.cellInput} style={{ width: 100 }} value={r.sub_account ?? ''} onChange={e => updateRow('2', ['ap_entries'], i, 'sub_account', e.target.value)} /> : r.sub_account}</td>
                                    <td>{editable ? <input className={s.cellInputWide} value={r.desc ?? ''} onChange={e => updateRow('2', ['ap_entries'], i, 'desc', e.target.value)} /> : r.desc}</td>
                                    <td className={s.num}>{editable ? <NumInput className={s.cellNumInput} value={r.amount ?? 0} onChange={v => updateRow('2', ['ap_entries'], i, 'amount', v)} /> : fmt(r.amount)}</td>
                                </tr>
                            ))}
                            <tr className={s.totalRow}>
                                {editable && <td></td>}
                                <td></td><td colSpan={4} style={{ textAlign: 'right' }}>Total</td>
                                <td className={s.num}>{fmt((d.ap_entries || []).reduce((a, r) => a + (r.amount || 0), 0))}</td>
                            </tr>
                        </tbody>
                    </table>
                    {editable && <button className={s.btnAddRow} style={{ marginBottom: 8 }} onClick={() => addRow('2', ['ap_entries'], { branch: '', account: '', sub_account: '', desc: '', amount: 0 })}>+ Add Row</button>}

                    <div className={s.balanceLine}>
                        {Math.abs((d.ar_entries||[]).reduce((a,r)=>a+(r.amount||0),0) - (d.ap_entries||[]).reduce((a,r)=>a+(r.amount||0),0)) < 0.01
                            ? <span className={s.ok}>✓ AR = AP</span>
                            : <span className={s.err}>✗ AR ≠ AP</span>}
                    </div>
                </>)}
            </>
        );
    }

    function renderStep3() {
        const d        = stepData['3'];
        const editable = stepStatus['3'] === 'draft';

        return (
            <>
                <StepActions step="3" />
                {!d ? <div className={s.emptyStep}>Click <b>Process</b> to calculate.</div> : (<>
                    <div className={s.formulaBox}>
                        <b>Income Tax YTD = EBT × 20%</b> &nbsp;|&nbsp; <b>Income Tax = Income Tax YTD − Income Tax‑Booked</b>
                        &nbsp;— <em>Income Tax YTD and Income Tax are auto-calculated.</em>
                        <span className={s.autoLabel}> Income Tax‑Booked from ERP (T_INC). Enter branch name to auto-fill.</span>
                    </div>
                    <table className={s.table} style={{ width: 'auto', minWidth: 520 }}>
                        <thead><tr>
                            {editable && <th style={{ width: 28 }}></th>}
                            <th style={{ width: 70 }}>Branch</th>
                            <th className={s.num} style={{ width: 140 }}>EBT</th>
                            <th className={s.num} style={{ width: 60 }}>Rate</th>
                            <th className={`${s.num} ${s.hi}`} style={{ width: 140 }}>Income Tax YTD <span className={s.autoCalc}>●</span></th>
                            <th className={s.num} style={{ width: 140 }}>Income Tax‑Booked</th>
                            <th className={`${s.num} ${s.hi}`} style={{ width: 140 }}>Income Tax <span className={s.autoCalc}>●</span></th>
                        </tr></thead>
                        <tbody>
                            {d.hotels.map((h, idx) => (
                                <tr key={idx}>
                                    {editable && <td><button className={s.btnDel} onClick={() => {
                                        const d3 = stepData['3'];
                                        if (!d3) return;
                                        const hotels = d3.hotels.filter((_, i) => i !== idx);
                                        const je    = calcJe3(hotels);
                                        const total = r2(hotels.reduce((s, h) => s + (h.tax_curr || 0), 0));
                                        const newD  = { ...d3, hotels, je, total };
                                        setStepData(prev => ({ ...prev, '3': newD }));
                                        queueDataSave('3', newD);
                                    }}>×</button></td>}
                                    <td>{editable
                                        ? <input className={s.cellInput} style={{ width: 58 }} value={h.branch ?? ''}
                                            onChange={e => update3Hotel(idx, 'branch', e.target.value)}
                                            onBlur={e => lookupBranchData3(idx, e.target.value)} />
                                        : h.branch}
                                    </td>
                                    <td className={s.num}>{editable
                                        ? <NumInput className={s.cellNumInput} value={h.ebt ?? 0} onChange={v => update3Hotel(idx, 'ebt', v)} />
                                        : fmt(h.ebt)}
                                    </td>
                                    <td className={s.num}>{pct(h.rate)}</td>
                                    <td className={`${s.num} ${s.hi}`}><span className={s.autoCalc}>{fmt(h.tax_ytd)}</span></td>
                                    {/* Income Tax-Booked — ERP T_INC, read-only */}
                                    <td className={s.num}>{fmt(h.tax_booked ?? h.ytd_1m ?? 0)}</td>
                                    <td className={`${s.num} ${s.hi}`}><span className={s.autoCalc}>{fmt(h.tax_curr)}</span></td>
                                </tr>
                            ))}
                            <tr className={s.totalRow}>
                                {editable && <td></td>}
                                <td>Total</td>
                                <td className={s.num}>{fmt(d.hotels.reduce((a, h) => a + (h.ebt || 0), 0))}</td>
                                <td></td>
                                <td className={`${s.num} ${s.hi}`}>{fmt(d.hotels.reduce((a, h) => a + (h.tax_ytd || 0), 0))}</td>
                                <td className={s.num}>{fmt(d.hotels.reduce((a, h) => a + (h.tax_booked ?? h.ytd_1m ?? 0), 0))}</td>
                                <td className={`${s.num} ${s.hi}`}>{fmt(d.total)}</td>
                            </tr>
                        </tbody>
                    </table>
                    {editable && <button className={s.btnAddRow} style={{ marginBottom: 6 }} onClick={() => {
                        const d3 = stepData['3'];
                        if (!d3) return;
                        const blank = { _custom: true, branch: '', ebt: 0, rate: 0.20, tax_ytd: 0, tax_booked: 0, tax_curr: 0 };
                        const hotels = [...d3.hotels, blank];
                        const je    = calcJe3(hotels);
                        const total = r2(hotels.reduce((s, h) => s + (h.tax_curr || 0), 0));
                        const newD  = { ...d3, hotels, je, total };
                        setStepData(prev => ({ ...prev, '3': newD }));
                        queueDataSave('3', newD);
                    }}>+ Add Row</button>}
                    <JeTable label={`Entry 3 | ${period} Accrual Income Tax — Hotels`} rows={d.je} editable={editable} onRowsChange={rows => jeChange('3', ['je'], rows)}
                        glHeader={<GlHeaderBlock entryKey="e3" defaults={glDefaults('e3')} shown={!!showGlHeader['e3']} onToggle={() => toggleGl('e3')} values={glHeaders['e3'] || {}} onChange={(field, val) => setGlField('e3', field, val)} />}
                    />
                </>)}
            </>
        );
    }

    function renderStep4() {
        const d        = stepData['4'];
        const editable = stepStatus['4'] === 'draft';

        return (
            <>
                <StepActions step="4" />
                {!d ? <div className={s.emptyStep}>Click <b>Process</b> to calculate.</div> : (<>
                    <div className={s.formulaBox}><b>Net Income-YTD = YTD NI from ERP</b> &nbsp;|&nbsp; <b>Share-YTD = Net Income-YTD × Share%</b> &nbsp;|&nbsp; <b>Share = Share-YTD − Share-Booked</b> — auto-calculated.</div>
                    <table className={s.table} style={{ width: 'auto', minWidth: 760 }}>
                        <thead><tr>
                            {editable && <th style={{ width: 28, minWidth: 28 }}></th>}
                            <th style={{ width: 28, minWidth: 28, textAlign: 'center' }}>#</th>
                            <th style={{ width: 65 }}>Source</th>
                            <th style={{ width: 80 }}>From</th>
                            <th style={{ width: 80 }}>To</th>
                            <th style={{ width: 60 }}>Share%</th>
                            <th style={{ width: 90 }}>Type</th>
                            <th className={s.num} style={{ width: 140 }}>Net Income-YTD</th>
                            <th className={`${s.num} ${s.hi}`} style={{ width: 120 }}>Share-YTD <span className={s.autoCalc}>●</span></th>
                            <th className={s.num} style={{ width: 120 }}>Share-Booked</th>
                            <th className={`${s.num} ${s.hi}`} style={{ width: 120 }}>Share <span className={s.autoCalc}>●</span></th>
                        </tr></thead>
                        <tbody>
                            {d.items.map((item, idx) => (
                                <tr key={item.id ?? idx}>
                                    {editable && <td><button className={s.btnDel} onClick={() => {
                                        const d4 = stepData['4'];
                                        if (!d4) return;
                                        const items = d4.items.filter((_, i) => i !== idx);
                                        const je    = calcJe4(items);
                                        const total = r2(items.reduce((s, i) => s + Math.abs(Number(i.share) || 0), 0));
                                        const newD  = { ...d4, items, je, total };
                                        setStepData(prev => ({ ...prev, '4': newD }));
                                        queueDataSave('4', newD);
                                    }}>×</button></td>}
                                    <td>{item.id}</td>
                                    <td>{editable
                                        ? <input className={s.cellInput} style={{ width: 55 }} value={item.source ?? ''} onChange={e => update4Item(idx, 'source', e.target.value)} />
                                        : item.source}
                                    </td>
                                    <td>{editable
                                        ? <input className={s.cellInput} style={{ width: 68 }} value={item.from_branch ?? ''}
                                            onChange={e => update4Item(idx, 'from_branch', e.target.value)}
                                            onBlur={e => lookupBranchData4(idx, e.target.value)} />
                                        : item.from_branch}
                                    </td>
                                    <td>{editable
                                        ? <input className={s.cellInput} style={{ width: 68 }} value={item.to_branch ?? ''} onChange={e => update4Item(idx, 'to_branch', e.target.value)} />
                                        : (item.to_branch === 'NA' ? 'NA (Building Investor)' : item.to_branch)}
                                    </td>
                                    <td>
                                        {editable
                                            ? <input className={s.cellInput} style={{ width: 55 }} type="number" step="0.1"
                                                value={item.shareholding != null ? +(item.shareholding * 100).toFixed(4) : ''}
                                                onChange={e => update4Item(idx, 'shareholding', e.target.value === '' ? 0 : Number(e.target.value) / 100)}
                                                placeholder="%" />
                                            : pct(item.shareholding)}
                                    </td>
                                    <td>{editable
                                        ? <input className={s.cellInput} style={{ width: 80 }} value={item.type ?? ''} onChange={e => update4Item(idx, 'type', e.target.value)} />
                                        : item.type}
                                    </td>
                                    <td className={s.num}>{editable
                                        ? <NumInput className={s.cellNumInput} value={item.ni ?? 0} onChange={v => update4Item(idx, 'ni', v)} />
                                        : fmt(item.ni)}
                                    </td>
                                    <td className={`${s.num} ${s.hi}`}><span className={s.autoCalc}>{fmt(item.share_ytd)}</span></td>
                                    <td className={s.num}><span className={s.muted}>{fmt(item.share_booked)}</span></td>
                                    <td className={`${s.num} ${s.hi}`}><span className={s.autoCalc}>{fmt(item.share)}</span></td>
                                </tr>
                            ))}
                        </tbody>
                        <tfoot>
                            <tr style={{ borderTop: '2px solid #cbd5e1', fontWeight: 700 }}>
                                {editable && <td />}
                                <td colSpan={7} className={s.num} style={{ paddingRight: 8, color: '#475569', fontSize: 12 }}>Total</td>
                                <td className={`${s.num} ${s.hi}`} style={{ fontWeight: 700 }}>{fmt(d.items.reduce((sum, i) => sum + (Number(i.share_ytd) || 0), 0))}</td>
                                <td className={s.num} style={{ fontWeight: 700 }}>{fmt(d.items.reduce((sum, i) => sum + (Number(i.share_booked) || 0), 0))}</td>
                                <td className={`${s.num} ${s.hi}`} style={{ fontWeight: 700 }}>{fmt(d.items.reduce((sum, i) => sum + (Number(i.share) || 0), 0))}</td>
                            </tr>
                        </tfoot>
                    </table>
                    {editable && <button className={s.btnAddRow} style={{ marginBottom: 6 }} onClick={() => {
                        const d4 = stepData['4'];
                        if (!d4) return;
                        const ids = d4.items.map(r => Number(r.id || 0)).filter(n => !isNaN(n) && n > 0);
                        const nextId = ids.length ? Math.max(...ids) + 1 : d4.items.length + 1;
                        const blank = { _custom: true, id: nextId, source: 'ERP', from_branch: '', to_branch: '', shareholding: 0, type: 'profit share', sub_account: '', ni: 0, share_ytd: 0, share_booked: 0, share: 0 };
                        const items = [...d4.items, blank];
                        const je    = calcJe4(items);
                        const total = r2(items.reduce((s, i) => s + Math.abs(Number(i.share) || 0), 0));
                        const newD  = { ...d4, items, je, total };
                        setStepData(prev => ({ ...prev, '4': newD }));
                        queueDataSave('4', newD);
                    }}>+ Add Row</button>}
                    <JeTable label={`Entry 4 | ${period} Profit Allocation`} rows={d.je} editable={editable} onRowsChange={rows => jeChange('4', ['je'], rows)}
                        glHeader={<GlHeaderBlock entryKey="e4" defaults={glDefaults('e4')} shown={!!showGlHeader['e4']} onToggle={() => toggleGl('e4')} values={glHeaders['e4'] || {}} onChange={(field, val) => setGlField('e4', field, val)} />}
                    />
                </>)}
            </>
        );
    }

    function renderStep5() {
        const d        = stepData['5'];
        const editable = stepStatus['5'] === 'draft';

        return (
            <>
                <StepActions step="5" />
                {!d ? <div className={s.emptyStep}>Click <b>Process</b> to calculate.</div> : (<>
                    <div className={s.formulaBox}>
                        <b>Income Tax YTD = IBT × 20%</b> &nbsp;|&nbsp; <b>Income Tax = Income Tax YTD − Income Tax‑Booked</b>
                        &nbsp;— <em>auto-calculated.</em>
                        <span className={s.autoLabel}> Income Tax‑Booked from ERP (TAX).</span>
                    </div>
                    <table className={s.table} style={{ width: 'auto', minWidth: 480 }}>
                        <thead><tr>
                            <th style={{ width: 60 }}>Branch</th>
                            <th className={s.num} style={{ width: 140 }}>IBT</th>
                            <th className={s.num} style={{ width: 60 }}>Rate</th>
                            <th className={`${s.num} ${s.hi}`} style={{ width: 140 }}>Income Tax YTD <span className={s.autoCalc}>●</span></th>
                            <th className={s.num} style={{ width: 140 }}>Income Tax‑Booked</th>
                            <th className={`${s.num} ${s.hi}`} style={{ width: 140 }}>Income Tax <span className={s.autoCalc}>●</span></th>
                        </tr></thead>
                        <tbody>
                            <tr>
                                <td>HHG</td>
                                <td className={s.num}>{editable
                                    ? <NumInput className={s.cellNumInput} value={d.ibt ?? 0} onChange={v => update5Field('ibt', v)} />
                                    : fmt(d.ibt)}
                                </td>
                                <td className={s.num}>{pct(d.rate)}</td>
                                <td className={`${s.num} ${s.hi}`}><span className={s.autoCalc}>{fmt(d.tax_ytd)}</span></td>
                                <td className={s.num}>{fmt(d.tax_booked ?? 0)}</td>
                                <td className={`${s.num} ${s.hi}`}><span className={s.autoCalc}>{fmt(d.tax_curr)}</span></td>
                            </tr>
                        </tbody>
                    </table>
                    <JeTable label={`Entry 5 | ${period} Accrual Income Tax — HHG`} rows={d.je} editable={editable} onRowsChange={rows => jeChange('5', ['je'], rows)}
                        glHeader={<GlHeaderBlock entryKey="e5" defaults={glDefaults('e5')} shown={!!showGlHeader['e5']} onToggle={() => toggleGl('e5')} values={glHeaders['e5'] || {}} onChange={(field, val) => setGlField('e5', field, val)} />}
                    />
                </>)}
            </>
        );
    }

    const renderers = { '1': renderStep1, '2': renderStep2, '3': renderStep3, '4': renderStep4, '5': renderStep5 };

    // ── Layout ────────────────────────────────────────────────
    return (
        <div className={s.layout}>
            <nav className={s.sidebar}>
                <div className={s.sidebarHeader}>
                    <input className={s.periodInput} value={period} onChange={e => setPeriod(e.target.value)} placeholder="YYYYMM" />
                    <div className={s.sidebarLabel}>Monthly Closing</div>
                </div>
                {STEPS.map(st => {
                    const status  = stepStatus[st.id] || 'idle';
                    const stepNum = parseInt(st.id);
                    const locked  = stepNum > 1 && stepStatus[String(stepNum - 1)] !== 'posted';
                    return (
                        <div key={st.id}
                            className={`${s.navItem} ${activeStep === st.id ? s.navActive : ''} ${locked ? s.navLocked : ''}`}
                            onClick={() => !locked && setActiveStep(st.id)}>
                            <span className={s.navNum}>{st.id}</span>
                            <span style={{ flex: 1 }}>
                                <div className={s.navText}>{st.label}</div>
                                <div className={s.navSub}>{st.sub}</div>
                            </span>
                            <StatusBadge status={status} />
                        </div>
                    );
                })}
                <div className={s.sidebarFooter}>
                    <div className={s.muted} style={{ fontSize: 10, textAlign: 'center' }}>Data: fact_report_snapshot</div>
                </div>
            </nav>
            <div className={s.main}>
                {(() => {
                    const st = STEPS.find(x => x.id === activeStep);
                    return (
                        <>
                            <div className={s.stepPageHeader}>
                                <div>
                                    <div className={s.pageTitle}>Step {activeStep} — {st?.label}</div>
                                    <div className={s.subtitle}>Period: <b>{period}</b></div>
                                </div>
                            </div>
                            {error && <div className={s.errorBox}>{error}</div>}
                            <div className={s.section}>
                                <div className={s.sectionBody}>{renderers[activeStep]?.()}</div>
                            </div>
                        </>
                    );
                })()}
            </div>
        </div>
    );
}
