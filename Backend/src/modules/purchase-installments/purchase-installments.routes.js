const { Router }   = require('express');
const authenticate = require('../../middleware/authenticate');
const authorize    = require('../../middleware/authorize');
const { getInstallment, updateInstallment } = require('./purchase-installments.controller');
const { getModes, saveModes } = require('../installments/modes.controller').makeModes('purchase');
const { getPartials, addPartial, updatePartial, deletePartial } = require('./partial.controller');

const router = Router({ mergeParams: true });
router.use(authenticate);

router.get('/',  authorize('PURCHASE_VIEW'), getInstallment);
router.put('/',  authorize('PURCHASE_EDIT'), updateInstallment);

// Bank / Cash / Adjustment split per instalment
router.get('/modes',    authorize('PURCHASE_VIEW'), getModes);
router.put('/modes/:n', authorize('PURCHASE_EDIT'), saveModes);

// Part payments of an instalment
router.get('/:n/partial',        authorize('PURCHASE_VIEW'), getPartials);
router.post('/:n/partial',       authorize('PURCHASE_EDIT'), addPartial);
router.patch('/:n/partial/:id',  authorize('PURCHASE_EDIT'), updatePartial);
router.delete('/:n/partial/:id', authorize('PURCHASE_EDIT'), deletePartial);

module.exports = router;
