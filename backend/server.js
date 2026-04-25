const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const allocationRoutes = require('./routes/allocation');
const closingRoutes    = require('./routes/closing');

const app = express();
const PORT = 5000;

app.use(cors({ origin: 'http://localhost:5173', credentials: true }));
app.use(express.json({ limit: '20mb' }));

const outputDir = path.join(__dirname, 'output');
if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir);

app.use('/api/allocation', allocationRoutes);
app.use('/api/closing',    closingRoutes);

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ error: err.message || 'server error' });
});

app.listen(PORT, () => {
    console.log(`Allocation backend on http://localhost:${PORT}`);
});
