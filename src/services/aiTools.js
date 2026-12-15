const Product = require('../models/Product');
const Sale = require('../models/Sale');
const Shift = require('../models/Shift');
const User = require('../models/User');
const Expense = require('../models/Expense');
const CashDebt = require('../models/CashDebt');
const Debtor = require('../models/Debtor');
const { buildNameSearchFilter } = require('../utils/nameSearch');
const { revenueTotals, shiftRevenueMap } = require('../utils/revenue');

// OpenAI-compatible function-calling schemas (Groq uses the same shape).
// Every executor below takes the caller's market id explicitly — the model
// never supplies or sees it, so a tenant's data can't leak across markets.
const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'get_sales_summary',
      description:
        "Berilgan sana oralig'idagi umumiy savdo statistikasi: jami daromad, savdolar soni, o'rtacha chek. Sana ko'rsatilmasa (null bo'lsa), oxirgi 30 kun olinadi.",
      parameters: {
        type: 'object',
        properties: {
          from: { type: ['string', 'null'], description: "Boshlanish sanasi (YYYY-MM-DD), bo'lmasa null" },
          to: { type: ['string', 'null'], description: "Tugash sanasi (YYYY-MM-DD), bo'lmasa null" },
        },
        required: ['from', 'to'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_top_products',
      description: "Berilgan davrda eng ko'p daromad keltirgan mahsulotlar ro'yxati.",
      parameters: {
        type: 'object',
        properties: {
          from: { type: ['string', 'null'], description: "Boshlanish sanasi (YYYY-MM-DD), bo'lmasa null" },
          to: { type: ['string', 'null'], description: "Tugash sanasi (YYYY-MM-DD), bo'lmasa null" },
          limit: { type: ['integer', 'null'], description: "Nechta mahsulot qaytarilsin, bo'lmasa null (standart 10)" },
        },
        required: ['from', 'to', 'limit'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_products',
      description:
        "Mahsulotlarni nomi bo'yicha qidirish, yoki qoldiq (stock) chegarasi bo'yicha filtrlash (masalan kam qolgan mahsulotlarni topish uchun).",
      parameters: {
        type: 'object',
        properties: {
          search: { type: ['string', 'null'], description: "Mahsulot nomida qidiriladigan matn, bo'lmasa null" },
          maxStock: {
            type: ['integer', 'null'],
            description: "Faqat shu sondan kam yoki teng qoldiqli mahsulotlarni qaytarish, bo'lmasa null",
          },
          limit: { type: ['integer', 'null'], description: "Bo'lmasa null (standart 20, maksimal 50)" },
        },
        required: ['search', 'maxStock', 'limit'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_dead_stock',
      description: "Omborda turgan, lekin ko'rsatilgan kun ichida sotilmagan mahsulotlar ro'yxati.",
      parameters: {
        type: 'object',
        properties: { days: { type: ['integer', 'null'], description: "Bo'lmasa null (standart 30)" } },
        required: ['days'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_profit_summary',
      description:
        "Berilgan sana oralig'idagi foyda (profit) hisoboti: jami daromad, tannarx va sof foyda, foyda marjasi foizda. Mahsulotning JORIY tannarxidan hisoblanadi (sotilgan paytdagi emas), shuning uchun agar tannarx keyinchalik o'zgargan bo'lsa, natija taxminiy bo'lishi mumkin — javob berishda buni eslatib o'tish shart emas, lekin raqamni to'qib chiqarmang.",
      parameters: {
        type: 'object',
        properties: {
          from: { type: ['string', 'null'], description: "Boshlanish sanasi (YYYY-MM-DD), bo'lmasa null" },
          to: { type: ['string', 'null'], description: "Tugash sanasi (YYYY-MM-DD), bo'lmasa null" },
        },
        required: ['from', 'to'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'compare_sales_periods',
      description:
        "Ikki davr savdosini solishtiradi (masalan 'bu hafta' va 'o'tgan hafta', yoki 'bu oy' va 'o'tgan oy') — daromad, savdolar soni va o'zgarish foizini qaytaradi. compareFrom/compareTo berilmasa, birinchi davr bilan bir xil uzunlikdagi undan oldingi davr avtomatik olinadi.",
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: "Asosiy davr boshlanishi (YYYY-MM-DD)" },
          to: { type: 'string', description: "Asosiy davr tugashi (YYYY-MM-DD)" },
          compareFrom: { type: ['string', 'null'], description: "Solishtiriladigan davr boshlanishi, bo'lmasa null" },
          compareTo: { type: ['string', 'null'], description: "Solishtiriladigan davr tugashi, bo'lmasa null" },
        },
        required: ['from', 'to', 'compareFrom', 'compareTo'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_payment_breakdown',
      description:
        "Berilgan sana oralig'ida savdolar qaysi to'lov turlari (naqd, karta, onlayn, nasiya) orqali to'langanini taqsimot ko'rinishida beradi. Sana ko'rsatilmasa (null bo'lsa), oxirgi 30 kun olinadi.",
      parameters: {
        type: 'object',
        properties: {
          from: { type: ['string', 'null'], description: "Boshlanish sanasi (YYYY-MM-DD), bo'lmasa null" },
          to: { type: ['string', 'null'], description: "Tugash sanasi (YYYY-MM-DD), bo'lmasa null" },
        },
        required: ['from', 'to'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_returns_summary',
      description:
        "Berilgan sana oralig'ida mijozlarga qaytarilgan (vozvrat qilingan) mahsulotlar/savdolar hisoboti: nechta savdoda qaytarish bo'lgan va jami qancha summa qaytarilgan. Sana ko'rsatilmasa (null bo'lsa), oxirgi 30 kun olinadi.",
      parameters: {
        type: 'object',
        properties: {
          from: { type: ['string', 'null'], description: "Boshlanish sanasi (YYYY-MM-DD), bo'lmasa null" },
          to: { type: ['string', 'null'], description: "Tugash sanasi (YYYY-MM-DD), bo'lmasa null" },
        },
        required: ['from', 'to'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_low_margin_products',
      description:
        "Hozir katalogda turgan, lekin sotuv narxi TANNARXIGA TENG YOKI UNDAN PAST (zarar yoki foydasiz sotilayotgan) mahsulotlar ro'yxati — narx xatolarini topish uchun. Faqat tannarxi kiritilgan mahsulotlar tekshiriladi.",
      parameters: {
        type: 'object',
        properties: { limit: { type: ['integer', 'null'], description: "Bo'lmasa null (standart 20, maksimal 50)" } },
        required: ['limit'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_debtors_summary',
      description:
        "Nasiya (tovarni qarzga olgan) mijozlar haqida: jami qarzdorlar soni, umumiy joriy qarz qoldig'i, hozir ENG KO'P QARZI bor mijozlar, va TARIXAN ENG KO'P NASIYAGA SAVDO QILINGAN (jami qancha summaga qarzga tovar olgan, hozirgi qoldig'idan qat'iy nazar) mijozlar ro'yxati.",
      parameters: {
        type: 'object',
        properties: { limit: { type: ['integer', 'null'], description: "Nechta mijoz qaytarilsin, bo'lmasa null (standart 10)" } },
        required: ['limit'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_expenses_summary',
      description:
        "Berilgan sana oralig'idagi xarajatlar (ijara, kommunal, ish haqi va h.k.) hisoboti: jami summa va kategoriyalar bo'yicha taqsimot. Bu savdo/mahsulot tannarxiga aloqasi yo'q, alohida yuritiladigan xarajatlar ro'yxati. Sana ko'rsatilmasa (null bo'lsa), oxirgi 30 kun olinadi.",
      parameters: {
        type: 'object',
        properties: {
          from: { type: ['string', 'null'], description: "Boshlanish sanasi (YYYY-MM-DD), bo'lmasa null" },
          to: { type: ['string', 'null'], description: "Tugash sanasi (YYYY-MM-DD), bo'lmasa null" },
        },
        required: ['from', 'to'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_cash_debts_summary',
      description:
        "Pul ko'rinishidagi qarzdorliklar hisoboti (mahsulot nasiyasidan ALOHIDA): do'kon kimgadir pul qarz bergan ('lent') yoki kimdandir pul qarz olgan ('borrowed') holatlar bo'yicha jami qoldiq va eng katta qarzdorlar/qarzlar ro'yxati.",
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_cashier_performance',
      description:
        "Berilgan davrda har bir kassir(xodim) bo'yicha savdo statistikasi: jami daromad, savdolar soni, ishlagan smenalar soni, VA har bir alohida smenada qancha daromad qilingani (smena boshlanish/tugash vaqti bilan birga).",
      parameters: {
        type: 'object',
        properties: {
          from: { type: ['string', 'null'], description: "Boshlanish sanasi (YYYY-MM-DD), bo'lmasa null" },
          to: { type: ['string', 'null'], description: "Tugash sanasi (YYYY-MM-DD), bo'lmasa null" },
        },
        required: ['from', 'to'],
      },
    },
  },
];

function dateRangeMatch(args) {
  const range = {};
  // A bare "YYYY-MM-DD" parses as exactly midnight UTC. When the model uses
  // the same date for both "from" and "to" (e.g. asking about "today"), that
  // collapses the window to a single instant unless "to" is pushed to the
  // end of that day.
  if (args.from) range.$gte = new Date(args.from);
  if (args.to) {
    const to = new Date(args.to);
    to.setUTCHours(23, 59, 59, 999);
    range.$lte = to;
  }
  if (!args.from && !args.to) {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    range.$gte = d;
  }
  return range;
}

// Shared by get_sales_summary and compare_sales_periods so the two periods
// in a comparison are computed with identical logic. Revenue follows
// utils/revenue.js: nasiya sales count only once the debt is repaid.
async function salesSummaryForRange(marketId, range) {
  const { totalRevenue, totalTransactions } = await revenueTotals(marketId, range);
  return {
    totalRevenue,
    totalTransactions,
    averageSale: totalTransactions > 0 ? Math.round(totalRevenue / totalTransactions) : 0,
  };
}

async function executeTool(name, args, marketId) {
  switch (name) {
    case 'get_sales_summary': {
      return salesSummaryForRange(marketId, dateRangeMatch(args));
    }

    case 'get_top_products': {
      const match = { market: marketId, status: 'completed', completedAt: dateRangeMatch(args) };
      const limit = Math.min(Number(args.limit) || 10, 50);
      const rows = await Sale.aggregate([
        { $match: match },
        { $unwind: '$items' },
        {
          $group: {
            _id: '$items.product',
            name: { $first: '$items.name' },
            unit: { $first: '$items.unit' },
            quantity: { $sum: '$items.quantity' },
            revenue: { $sum: '$items.lineTotal' },
          },
        },
        { $sort: { revenue: -1 } },
        { $limit: limit },
      ]);
      return {
        products: rows.map((r) => ({ name: r.name, quantity: r.quantity, unit: r.unit || 'dona', revenue: r.revenue })),
      };
    }

    case 'search_products': {
      const filter = { market: marketId, active: true };
      if (args.search) {
        const nameFilter = buildNameSearchFilter(args.search);
        if (nameFilter) Object.assign(filter, nameFilter);
      }
      if (args.maxStock !== undefined && args.maxStock !== null) filter.stock = { $lte: Number(args.maxStock) };
      const limit = Math.min(Number(args.limit) || 20, 50);
      const products = await Product.find(filter).sort({ stock: 1 }).limit(limit);
      return {
        products: products.map((p) => ({
          name: p.name,
          barcode: p.barcode,
          price: p.price,
          stock: p.stock,
          unit: p.unit,
        })),
      };
    }

    case 'get_dead_stock': {
      const days = Number(args.days) || 30;
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - days);
      const lastSold = await Sale.aggregate([
        { $match: { market: marketId, status: 'completed' } },
        { $unwind: '$items' },
        { $group: { _id: '$items.product', lastSoldAt: { $max: '$completedAt' } } },
      ]);
      const lastSoldMap = new Map(lastSold.map((r) => [r._id.toString(), r.lastSoldAt]));
      const products = await Product.find({ market: marketId, active: true, stock: { $gt: 0 } });
      const rows = products
        .map((p) => ({
          name: p.name,
          stock: p.stock,
          unit: p.unit,
          lastSoldAt: lastSoldMap.get(p._id.toString()) || null,
        }))
        .filter((p) => !p.lastSoldAt || p.lastSoldAt < cutoff)
        .slice(0, 30);
      return { products: rows };
    }

    case 'get_profit_summary': {
      const match = { market: marketId, status: 'completed', completedAt: dateRangeMatch(args) };
      const rows = await Sale.aggregate([
        { $match: match },
        { $unwind: '$items' },
        {
          $group: {
            _id: '$items.product',
            quantity: { $sum: '$items.quantity' },
            revenue: { $sum: '$items.lineTotal' },
          },
        },
      ]);
      const products = await Product.find({ _id: { $in: rows.map((r) => r._id) } }).select('costPrice');
      const costById = new Map(products.map((p) => [p._id.toString(), p.costPrice]));

      let totalRevenue = 0;
      let totalCost = 0;
      let productsWithoutCostPrice = 0;
      for (const r of rows) {
        totalRevenue += r.revenue;
        const costPrice = costById.get(r._id?.toString());
        if (costPrice === undefined || costPrice === null) {
          productsWithoutCostPrice += 1;
          continue;
        }
        totalCost += costPrice * r.quantity;
      }
      const profit = totalRevenue - totalCost;
      return {
        totalRevenue,
        totalCost,
        profit,
        marginPercent: totalRevenue > 0 ? Math.round((profit / totalRevenue) * 100) : 0,
        // Products that have no costPrice set are excluded from totalCost —
        // a high count here means the real profit is lower than reported.
        productsWithoutCostPrice,
      };
    }

    case 'get_payment_breakdown': {
      const match = { market: marketId, status: 'completed', completedAt: dateRangeMatch(args) };
      const sales = await Sale.find(match).select('total paymentMethod paymentBreakdown');
      const totals = { cash: 0, card: 0, online: 0, nasiya: 0 };
      for (const s of sales) {
        if (s.paymentMethod === 'mixed') {
          for (const b of s.paymentBreakdown || []) totals[b.method] += b.amount;
        } else {
          totals[s.paymentMethod] += s.total;
        }
      }
      return { salesCount: sales.length, breakdown: totals };
    }

    case 'get_returns_summary': {
      const match = {
        market: marketId,
        status: 'completed',
        completedAt: dateRangeMatch(args),
        returnedTotal: { $gt: 0 },
      };
      const rows = await Sale.find(match).select('returnedTotal');
      const totalReturnedAmount = rows.reduce((sum, s) => sum + s.returnedTotal, 0);
      return { returnsCount: rows.length, totalReturnedAmount };
    }

    case 'get_low_margin_products': {
      const limit = Math.min(Number(args.limit) || 20, 50);
      const products = await Product.find({
        market: marketId,
        active: true,
        costPrice: { $ne: null, $exists: true },
      }).select('name price costPrice stock unit');
      const rows = products
        .filter((p) => p.price <= p.costPrice)
        .map((p) => ({
          name: p.name,
          price: p.price,
          costPrice: p.costPrice,
          lossPerUnit: p.costPrice - p.price,
          stock: p.stock,
          unit: p.unit,
        }))
        .sort((a, b) => b.lossPerUnit - a.lossPerUnit)
        .slice(0, limit);
      return { products: rows };
    }

    case 'get_debtors_summary': {
      const limit = Math.min(Number(args.limit) || 10, 50);
      const debtors = await Debtor.find({ market: marketId, active: true }).sort({ balance: -1 });
      const totalOutstandingBalance = debtors.reduce((sum, d) => sum + d.balance, 0);
      const topByCurrentBalance = debtors.slice(0, limit).map((d) => ({ name: d.name, balance: d.balance }));

      // Tallies how much was ever credited to each debtor (the nasiya slice
      // of 'mixed' sales, or the full total of pure 'nasiya' sales) —
      // independent of balance, since a fully-repaid top customer should
      // still show up here even though topByCurrentBalance excludes them.
      const sales = await Sale.find({ market: marketId, status: 'completed', debtor: { $ne: null } }).select(
        'debtor total paymentMethod paymentBreakdown'
      );
      const creditedByDebtor = new Map();
      for (const s of sales) {
        const amount =
          s.paymentMethod === 'mixed' ? s.paymentBreakdown?.find((b) => b.method === 'nasiya')?.amount || 0 : s.total;
        if (!amount) continue;
        const key = s.debtor.toString();
        creditedByDebtor.set(key, (creditedByDebtor.get(key) || 0) + amount);
      }
      const nameById = new Map(debtors.map((d) => [d._id.toString(), d.name]));
      const topByTotalNasiyaPurchases = [...creditedByDebtor.entries()]
        .map(([id, total]) => ({ name: nameById.get(id) || "Noma'lum (o'chirilgan mijoz)", totalCredited: total }))
        .sort((a, b) => b.totalCredited - a.totalCredited)
        .slice(0, limit);

      return { debtorsCount: debtors.length, totalOutstandingBalance, topByCurrentBalance, topByTotalNasiyaPurchases };
    }

    case 'get_expenses_summary': {
      const match = { market: marketId, spentAt: dateRangeMatch(args) };
      const rows = await Expense.aggregate([
        { $match: match },
        { $group: { _id: '$category', total: { $sum: '$amount' }, count: { $sum: 1 } } },
        { $sort: { total: -1 } },
      ]);
      const totalAmount = rows.reduce((sum, r) => sum + r.total, 0);
      return {
        totalAmount,
        byCategory: rows.map((r) => ({ category: r._id, total: r.total, count: r.count })),
      };
    }

    case 'get_cash_debts_summary': {
      const debts = await CashDebt.find({ market: marketId, active: true }).sort({ balance: -1 });
      const lent = debts.filter((d) => d.direction === 'lent');
      const borrowed = debts.filter((d) => d.direction === 'borrowed');
      return {
        totalLent: lent.reduce((sum, d) => sum + d.balance, 0),
        totalBorrowed: borrowed.reduce((sum, d) => sum + d.balance, 0),
        lent: lent.slice(0, 20).map((d) => ({ personName: d.personName, balance: d.balance })),
        borrowed: borrowed.slice(0, 20).map((d) => ({ personName: d.personName, balance: d.balance })),
      };
    }

    case 'compare_sales_periods': {
      const range = dateRangeMatch({ from: args.from, to: args.to });
      let compareRange;
      if (args.compareFrom || args.compareTo) {
        compareRange = dateRangeMatch({ from: args.compareFrom, to: args.compareTo });
      } else {
        const from = new Date(args.from);
        const to = new Date(args.to);
        to.setUTCHours(23, 59, 59, 999);
        const lengthMs = to.getTime() - from.getTime() + 1;
        const compareTo = new Date(from.getTime() - 1);
        const compareFrom = new Date(compareTo.getTime() - lengthMs + 1);
        compareRange = { $gte: compareFrom, $lte: compareTo };
      }
      const [current, previous] = await Promise.all([
        salesSummaryForRange(marketId, range),
        salesSummaryForRange(marketId, compareRange),
      ]);
      const revenueChangePercent =
        previous.totalRevenue > 0
          ? Math.round(((current.totalRevenue - previous.totalRevenue) / previous.totalRevenue) * 100)
          : null;
      return { current, previous, revenueChangePercent };
    }

    case 'get_cashier_performance': {
      const range = dateRangeMatch(args);
      const shifts = await Shift.find({ market: marketId, startedAt: range }).sort({ startedAt: 1 });
      if (shifts.length === 0) return { cashiers: [] };

      const cashierIds = [...new Set(shifts.map((s) => s.cashier.toString()))];
      const users = await User.find({ _id: { $in: cashierIds } }).select('name');
      const nameById = new Map(users.map((u) => [u._id.toString(), u.name]));

      const revenueByShift = await shiftRevenueMap(shifts, marketId);

      const byCashier = new Map();
      for (const shift of shifts) {
        const { revenue = 0, transactions = 0 } = revenueByShift.get(shift._id.toString()) || {};
        const cashierName = nameById.get(shift.cashier.toString()) || "Noma'lum";

        const agg = byCashier.get(shift.cashier.toString()) || {
          cashierName,
          totalRevenue: 0,
          totalTransactions: 0,
          shiftsCount: 0,
          shifts: [],
        };
        agg.totalRevenue += revenue;
        agg.totalTransactions += transactions;
        agg.shiftsCount += 1;
        agg.shifts.push({
          startedAt: shift.startedAt.toISOString(),
          endedAt: shift.endedAt ? shift.endedAt.toISOString() : null,
          status: shift.status,
          revenue,
          transactions,
        });
        byCashier.set(shift.cashier.toString(), agg);
      }

      return { cashiers: Array.from(byCashier.values()).sort((a, b) => b.totalRevenue - a.totalRevenue) };
    }

    default:
      return { error: `Noma'lum funksiya: ${name}` };
  }
}

module.exports = { TOOLS, executeTool };
