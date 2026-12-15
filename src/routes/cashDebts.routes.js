const express = require('express');
const { verifyToken, requireRole, loadMarket, requirePlan, requirePermission } = require('../middleware/auth.middleware');
const { list, create, getOne, recordPayment, remove } = require('../controllers/cashDebts.controller');

const router = express.Router();

router.use(verifyToken, requireRole('owner', 'cashier'), loadMarket(), requirePlan('pro'), requirePermission('cash-debts'));

router.get('/', list);
router.post('/', create);
router.get('/:id', getOne);
router.delete('/:id', remove);
router.post('/:id/payments', recordPayment);

module.exports = router;
