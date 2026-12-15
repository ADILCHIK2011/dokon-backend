const Expense = require('../models/Expense');

// A bare "YYYY-MM-DD" parses as midnight UTC — push "to" to the end of that
// day so a single-day filter (from === to) doesn't collapse to an instant.
function dateRangeFilter(query) {
  const range = {};
  if (query.from) range.$gte = new Date(query.from);
  if (query.to) {
    const to = new Date(query.to);
    to.setUTCHours(23, 59, 59, 999);
    range.$lte = to;
  }
  return Object.keys(range).length ? range : null;
}

async function list(req, res) {
  const filter = { market: req.user.market };
  const range = dateRangeFilter(req.query);
  if (range) filter.spentAt = range;
  const category = String(req.query.category || '').trim();
  if (category) filter.category = category;

  const expenses = await Expense.find(filter).sort({ spentAt: -1 });
  const total = expenses.reduce((sum, e) => sum + e.amount, 0);
  res.json({ expenses, total });
}

async function create(req, res) {
  const { amount, category, note, spentAt } = req.body || {};
  const amountNum = Number(amount);
  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    return res.status(400).json({ message: "Summa noto'g'ri" });
  }
  if (!category || !category.trim()) {
    return res.status(400).json({ message: 'Kategoriya kerak' });
  }

  const expense = await Expense.create({
    market: req.user.market,
    amount: amountNum,
    category: category.trim(),
    note: note?.trim(),
    spentAt: spentAt ? new Date(spentAt) : undefined,
    createdBy: req.user.id,
  });
  res.status(201).json({ expense });
}

async function remove(req, res) {
  const expense = await Expense.findOneAndDelete({ _id: req.params.id, market: req.user.market });
  if (!expense) {
    return res.status(404).json({ message: 'Xarajat topilmadi' });
  }
  res.json({ expense });
}

module.exports = { list, create, remove };
