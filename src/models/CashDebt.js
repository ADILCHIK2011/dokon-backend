const mongoose = require('mongoose');

// A money loan the market owner tracks outside of goods-on-credit (compare
// Debtor, which is strictly "customer owes us for products"). `direction`
// says which way the cash moved: 'lent' = market gave money to someone (they
// owe it back), 'borrowed' = market took money from someone (it owes it
// back). `balance` is what's still outstanding in that direction, kept in
// sync via $inc the same way Debtor.balance is — see recordPayment below.
const cashDebtSchema = new mongoose.Schema({
  market: { type: mongoose.Schema.Types.ObjectId, ref: 'Market', required: true },
  direction: { type: String, enum: ['lent', 'borrowed'], required: true },
  personName: { type: String, required: true, trim: true },
  phone: { type: String, trim: true },
  note: { type: String, trim: true },
  amount: { type: Number, required: true },
  balance: { type: Number, required: true },
  active: { type: Boolean, default: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, default: Date.now },
});

cashDebtSchema.index({ market: 1, active: 1, direction: 1, personName: 1 });

module.exports = mongoose.model('CashDebt', cashDebtSchema);
