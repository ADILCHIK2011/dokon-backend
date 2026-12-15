const mongoose = require('mongoose');

// A one-off operating cost the owner logs (rent, utilities, wages, ...) —
// a flat ledger, not wired into Sale/profit math (see get_profit_summary in
// aiTools.js, which intentionally stays product-cost-only).
const expenseSchema = new mongoose.Schema({
  market: { type: mongoose.Schema.Types.ObjectId, ref: 'Market', required: true },
  amount: { type: Number, required: true },
  category: { type: String, trim: true, required: true },
  note: { type: String, trim: true },
  spentAt: { type: Date, default: Date.now },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, default: Date.now },
});

expenseSchema.index({ market: 1, spentAt: -1 });

module.exports = mongoose.model('Expense', expenseSchema);
