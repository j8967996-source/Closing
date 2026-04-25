/**
 * Allocation API routes.
 *
 * ★ 重要：此檔案只呼叫 data/allocation.js，不可以直接碰 xlsx / fs。
 */
const express = require('express');
const fs = require('fs');
const router = express.Router();
const data = require('../data/allocation');

// ── 1. Source data readers ──────────────────────────────────
router.get('/source/gl-detail', async (req, res, next) => {
    try {
        const rows = await data.getGlDetail(req.query);
        res.json({ rows, count: rows.length });
    } catch (e) { next(e); }
});

router.get('/source/monthly-close', async (req, res, next) => {
    try {
        const rows = await data.getMonthlyClose(req.query);
        res.json({ rows, count: rows.length });
    } catch (e) { next(e); }
});

router.get('/source/report-snapshot', async (req, res, next) => {
    try {
        const rows = await data.getReportSnapshot(req.query);
        res.json({ rows, count: rows.length });
    } catch (e) { next(e); }
});

// ── 2. Rules CRUD ───────────────────────────────────────────
router.get('/rules', async (req, res, next) => {
    try { res.json({ rules: await data.listRules(req.query) }); }
    catch (e) { next(e); }
});

router.post('/rules', async (req, res, next) => {
    try { res.json(await data.createRule(req.body)); }
    catch (e) { next(e); }
});

router.put('/rules/:id', async (req, res, next) => {
    try { res.json(await data.updateRule(req.params.id, req.body)); }
    catch (e) { next(e); }
});

router.delete('/rules/:id', async (req, res, next) => {
    try { res.json(await data.deleteRule(req.params.id)); }
    catch (e) { next(e); }
});

// ── 3. Run allocation ───────────────────────────────────────
// TODO: 你的 allocation 計算邏輯寫在這裡（或抽到另一個 service 檔都可以，
//       只要不碰 xlsx）。目前是 stub，只示範 I/O 流程。
router.post('/run', async (req, res, next) => {
    try {
        const { period, dry_run = false } = req.body || {};
        if (!period) return res.status(400).json({ error: 'period required' });

        const rules   = await data.listRules({ period });
        const monthly = await data.getMonthlyClose({ period });

        // ─────────────────────────────────────────────────────
        // ★ 你的分攤演算法寫在這裡。下面是最簡單的 stub：
        //    把每條 rule 的 driver_value 當成分攤金額直接產一筆。
        //    實際上你應該：
        //      1. 依 rule 找出 source_branch_cd + source_account_cd 的總額
        //      2. 依 driver_type 計算分攤比例
        //      3. 分配到 receiver_branch_cd
        // ─────────────────────────────────────────────────────
        const resultRows = rules.map(rule => ({
            source_branch_cd:    rule.source_branch_cd,
            source_account_cd:   rule.source_account_cd,
            receiver_branch_cd:  rule.receiver_branch_cd,
            receiver_account_cd: rule.source_account_cd,
            amount:              Number(rule.driver_value) || 0,
            driver_type:         rule.driver_type,
            driver_value:        rule.driver_value,
            rule_id:             rule.id,
            remark:              rule.remark || '',
        }));

        const batch_id = `AL-${new Date().toISOString().slice(0,10).replace(/-/g,'')}-${String(Date.now()).slice(-4)}`;

        if (dry_run) {
            return res.json({ batch_id, result_count: resultRows.length, rows: resultRows, dry_run: true });
        }

        await data.saveAllocResult({ batch_id, period, rows: resultRows });
        res.json({
            batch_id,
            result_count: resultRows.length,
            download_url: `/api/allocation/result/${batch_id}/download`,
        });
    } catch (e) { next(e); }
});

// ── 4. Download result ──────────────────────────────────────
router.get('/result/:batch_id/download', async (req, res, next) => {
    try {
        const p = data._resultPath(req.params.batch_id);
        if (!fs.existsSync(p)) return res.status(404).json({ error: 'not found' });
        res.download(p);
    } catch (e) { next(e); }
});

router.get('/result/:batch_id', async (req, res, next) => {
    try { res.json(await data.getAllocResult({ batch_id: req.params.batch_id })); }
    catch (e) { next(e); }
});

// ── 5. Batches ──────────────────────────────────────────────
router.get('/batches', async (req, res, next) => {
    try { res.json({ batches: await data.listBatches() }); }
    catch (e) { next(e); }
});

module.exports = router;
