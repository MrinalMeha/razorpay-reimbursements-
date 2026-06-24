const express = require('express');
const router = express.Router();
const reimbursementController = require('../controllers/reimbursementController');
const { authenticate } = require('../middleware/auth');

router.post('/', authenticate, reimbursementController.createReimbursement);
router.patch('/', authenticate, reimbursementController.updateReimbursementStatus);
router.get('/', authenticate, reimbursementController.getReimbursements);
router.get('/:userId', authenticate, reimbursementController.getSubordinateReimbursements);

module.exports = router;
