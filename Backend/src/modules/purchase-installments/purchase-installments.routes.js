const { Router }   = require('express');
const authenticate = require('../../middleware/authenticate');
const authorize    = require('../../middleware/authorize');
const { getInstallment, updateInstallment } = require('./purchase-installments.controller');
const { getModes, saveModes } = require('../installments/modes.controller').makeModes('purchase');

const router = Router({ mergeParams: true });
router.use(authenticate);

router.get('/',  authorize('PURCHASE_VIEW'), getInstallment);
router.put('/',  authorize('PURCHASE_EDIT'), updateInstallment);

// Bank / Cash / Adjustment split per instalment
router.get('/modes',    authorize('PURCHASE_VIEW'), getModes);
router.put('/modes/:n', authorize('PURCHASE_EDIT'), saveModes);

module.exports = router;
