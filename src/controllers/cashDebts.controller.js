const CashDebt = require('../models/CashDebt');
const CashDebtPayment = require('../models/CashDebtPayment');
const { buildNameSearchFilter } = require('../utils/nameSearch');

async function list(req, res) {
  const filter = { market: req.user.market, active: true };
  const direction = String(req.query.direction || '').trim();
  if (direction === 'lent' || direction === 'borrowed') filter.direction = direction;
  const q = String(req.query.q || '').trim();
  if (q) {
    Object.assign(filter, buildNameSearchFilter(q, 'personName'));
  }

  const debts = await CashDebt.find(filter).sort({ balance: -1, personName: 1 });
  const totals = debts.reduce(
    (acc, d) => {
      if (d.direction === 'lent') acc.totalLent += d.balance;
      else acc.totalBorrowed += d.balance;
      return acc;
    },
    { totalLent: 0, totalBorrowed: 0 }
  );
  res.json({ debts, ...totals });
}

async function create(req, res) {
  const { direction, personName, phone, note, amount } = req.body || {};
  if (direction !== 'lent' && direction !== 'borrowed') {
    return res.status(400).json({ message: "Yo'nalish noto'g'ri" });
  }
  if (!personName || !personName.trim()) {
    return res.status(400).json({ message: 'Ism kerak' });
  }
  const amountNum = Number(amount);
  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    return res.status(400).json({ message: "Summa noto'g'ri" });
  }

  const debt = await CashDebt.create({
    market: req.user.market,
    direction,
    personName: personName.trim(),
    phone: phone?.trim(),
    note: note?.trim(),
    amount: amountNum,
    balance: amountNum,
    createdBy: req.user.id,
  });
  res.status(201).json({ debt });
}

async function getOne(req, res) {
  const debt = await CashDebt.findOne({ _id: req.params.id, market: req.user.market });
  if (!debt) {
    return res.status(404).json({ message: 'Qarz topilmadi' });
  }
  const payments = await CashDebtPayment.find({ market: req.user.market, cashDebt: debt._id })
    .sort({ createdAt: -1 })
    .populate('recordedBy', 'name');
  res.json({ debt, payments });
}

async function recordPayment(req, res) {
  const amount = Number(req.body?.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ message: "To'lov summasi noto'g'ri" });
  }

  const debt = await CashDebt.findOneAndUpdate(
    { _id: req.params.id, market: req.user.market, balance: { $gte: amount } },
    { $inc: { balance: -amount } },
    { new: true }
  );
  if (!debt) {
    return res.status(409).json({ message: 'Qarz summasi yetarli emas yoki topilmadi' });
  }

  const payment = await CashDebtPayment.create({
    market: req.user.market,
    cashDebt: debt._id,
    amount,
    note: req.body?.note?.trim(),
    recordedBy: req.user.id,
  });

  res.status(201).json({ debt, payment });
}

async function remove(req, res) {
  const debt = await CashDebt.findOne({ _id: req.params.id, market: req.user.market });
  if (!debt) {
    return res.status(404).json({ message: 'Qarz topilmadi' });
  }
  if (debt.balance > 0) {
    return res.status(409).json({ message: "Qarzi tugamagan yozuvni o'chirib bo'lmaydi" });
  }
  debt.active = false;
  await debt.save();
  res.json({ debt });
}

module.exports = { list, create, getOne, recordPayment, remove };
