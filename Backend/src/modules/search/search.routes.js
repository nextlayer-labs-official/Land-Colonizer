const { Router }   = require('express');
const authenticate = require('../../middleware/authenticate');
const authorize    = require('../../middleware/authorize');
const { globalSearch } = require('./search.controller');

const router = Router();

router.get('/', authenticate, authorize.any('SALE_VIEW', 'PURCHASE_VIEW'), globalSearch);

module.exports = router;
