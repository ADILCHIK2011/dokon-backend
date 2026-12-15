const express = require('express');
const { verifyToken, requireRole, loadMarket, requirePlan, requirePermission } = require('../middleware/auth.middleware');
const { list, create, remove } = require('../controllers/expenses.controller');

const router = express.Router();

router.use(verifyToken, requireRole('owner', 'cashier'), loadMarket(), requirePlan('pro'), requirePermission('expenses'));

router.get('/', list);
router.post('/', create);
router.delete('/:id', remove);

module.exports = router;
