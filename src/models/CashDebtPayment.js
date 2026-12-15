const mongoose = require('mongoose');

// A repayment made against a CashDebt's balance — kept as its own append-only
// record (mirrors DebtPayment) so the Qarzlar page can show full history, not
// just the current total.
const cashDebtPaymentSchema = new mongoose.Schema({
  market: { type: mongoose.Schema.Types.ObjectId, ref: 'Market', required: true },
  cashDebt: { type: mongoose.Schema.Types.ObjectId, ref: 'CashDebt', required: true },
  amount: { type: Number, required: true },
  note: { type: String, trim: true },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, default: Date.now },
});

cashDebtPaymentSchema.index({ market: 1, cashDebt: 1, createdAt: -1 });

module.exports = mongoose.model('CashDebtPayment', cashDebtPaymentSchema);
