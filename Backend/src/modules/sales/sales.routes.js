const { Router }   = require('express');
const authenticate = require('../../middleware/authenticate');
const authorize    = require('../../middleware/authorize');
const { getSales, getSaleById, createSale, updateSale, archiveSale, unarchiveSale, deleteSale, updateAdvancePayment } = require('./sales.controller');
const { chargesRouter } = require('../charges/charges.controller');
const installmentsRoutes  = require('../installments/installments.routes');
const bookingsRoutes      = require('../sale-bookings/sale-bookings.routes');

const router = Router();
router.use(authenticate);

router.get('/',      authorize('SALE_VIEW'),   getSales);
router.get('/:id',   authorize('SALE_VIEW'),   getSaleById);
router.post('/',     authorize('SALE_CREATE'),  createSale);
router.put('/:id',      authorize('SALE_EDIT'),   updateSale);
router.patch('/:id/advance',   authorize('SALE_EDIT'),     updateAdvancePayment);
router.patch('/:id/archive',   authorize('SALE_ARCHIVE'),  archiveSale);
router.patch('/:id/unarchive', authorize('SALE_ARCHIVE'),  unarchiveSale);
router.delete('/:id',          authorize('SALE_DELETE'),   deleteSale);

// Additional costs / other financials as dated payment lines
router.use('/:sale_id/charges', chargesRouter('sale', 'SALE_VIEW', 'SALE_EDIT'));

router.use('/:sale_id/installments', installmentsRoutes);
router.use('/:sale_id/bookings',     bookingsRoutes);

module.exports = router;
