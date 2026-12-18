const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');

const router = express.Router();
const file = path.join(__dirname, 'data', 'payment-requests.json');
const receiptDir = path.join(__dirname, 'data', 'payment-receipts');
const minimum = Math.max(100, Number(process.env.PAYMENT_MINIMUM || 100));

fs.mkdirSync(receiptDir, { recursive: true });

function readDB() {
  try {
    const db = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(db.requests)) db.requests = [];
    return db;
  } catch {
    return { requests: [] };
  }
}

function saveDB(db) {
  const temp = file + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(db, null, 2));
  fs.renameSync(temp, file);
}

function admin(req, res, next) {
  const a = process.env.PAYMENT_ADMIN_KEY || '';
  const b = req.get('x-admin-key') || '';
  if (!a || !b || a.length !== b.length ||
      !crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, receiptDir),
  filename: (req, file, cb) => {
    const ext = {
      'image/jpeg': '.jpg',
      'image/png': '.png',
      'image/webp': '.webp',
      'application/pdf': '.pdf'
    }[file.mimetype];
    cb(null, crypto.randomUUID() + ext);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const allowed = [
      'image/jpeg', 'image/png', 'image/webp', 'application/pdf'
    ];
    cb(null, allowed.includes(file.mimetype));
  }
});

router.get('/config', (req, res) => {
  res.json({
    minimum,
    maximum: 50000,
    methods: { gcash: true, maya: true },
    receiptRequired: true,
    mode: 'MANUAL REVIEW - NO AUTOMATIC WALLET CREDIT'
  });
});

router.post('/requests', upload.single('receipt'), (req, res) => {
  const body = req.body || {};
  const amount = Number(body.amount);
  const method = String(body.method || '').toLowerCase();
  const userId = String(body.userId || '').trim();
  const reference = String(body.reference || '').trim();
  const senderName = String(body.senderName || '').trim();
  const senderMobile = String(body.senderMobile || '').trim();
  const transactionAt = String(body.transactionAt || '').trim();

  function fail(status, message) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(status).json({ error: message });
  }

  if (!Number.isSafeInteger(amount) || amount < minimum || amount > 50000)
    return fail(400, `Deposit must be PHP ${minimum} to PHP 50000.`);
  if (!['gcash', 'maya'].includes(method))
    return fail(400, 'Invalid payment method.');
  if (!userId || userId.length > 100)
    return fail(400, 'Valid user ID is required.');
  if (!senderName || senderName.length > 100)
    return fail(400, 'Sender name is required.');
  if (!senderMobile || senderMobile.length > 30)
    return fail(400, 'Sender mobile number is required.');
  if (!reference || reference.length > 100)
    return fail(400, 'Reference number is required.');
  if (!transactionAt || !Number.isFinite(Date.parse(transactionAt)))
    return fail(400, 'Valid transaction date and time are required.');
  if (!req.file)
    return fail(400, 'Receipt image or PDF is required.');

  const db = readDB();
  if (db.requests.some(x =>
    String(x.reference).toLowerCase() === reference.toLowerCase()
  )) return fail(409, 'Duplicate payment reference.');

  const item = {
    id: crypto.randomUUID(),
    userId,
    amount,
    method,
    senderName,
    senderMobile,
    reference,
    transactionAt,
    receipt: req.file.filename,
    status: 'pending',
    createdAt: new Date().toISOString()
  };

  db.requests.push(item);
  saveDB(db);

  res.status(201).json({
    message: 'Deposit request submitted for manual verification.',
    request: item
  });
});

router.get('/admin/requests', admin, (req, res) => {
  res.json(readDB().requests.slice().reverse());
});

router.get('/admin/receipts/:filename', admin, (req, res) => {
  const name = String(req.params.filename || '');
  if (!/^[a-f0-9-]+\.(jpg|png|webp|pdf)$/i.test(name))
    return res.status(400).json({ error: 'Invalid receipt filename.' });

  const db = readDB();
  if (!db.requests.some(x => x.receipt === name))
    return res.status(404).json({ error: 'Receipt not found.' });

  res.sendFile(path.join(receiptDir, name));
});

router.post('/admin/requests/:id/review', admin, (req, res) => {
  const status = String(req.body.status || '');
  if (!['approved', 'rejected'].includes(status))
    return res.status(400).json({ error: 'Invalid status.' });

  const db = readDB();
  const item = db.requests.find(x => x.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Request not found.' });
  if (item.status !== 'pending')
    return res.status(409).json({ error: 'Already reviewed.' });

  item.status = status;
  item.reviewedAt = new Date().toISOString();
  saveDB(db);

  res.json({
    message: 'Status updated. No wallet credit was made.',
    request: item
  });
});

module.exports = router;
