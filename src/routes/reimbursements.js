const express = require('express');
const router = express.Router();
const authenticate = require('../middleware/auth');
const requireRole = require('../middleware/role');
const reimbursementService = require('../services/reimbursement.service');

// POST /rest/reimbursements  — EMP only
router.post('/', authenticate, requireRole('EMP'), async (req, res, next) => {
  try {
    const { title, description, amount } = req.body;
    if (!title || !amount) {
      return res.status(400).json({ status: 'error', message: 'title and amount are required' });
    }
    const reimbursement = await reimbursementService.createReimbursement(
      req.user.id, title, description, amount
    );
    res.status(201).json({ status: 'success', data: reimbursement });
  } catch (err) {
    next(err);
  }
});

// PATCH /rest/reimbursements  — RM, APE, CFO
router.patch('/', authenticate, requireRole('RM', 'APE', 'CFO'), async (req, res, next) => {
  try {
    const { userId, id: reimbursementId, status } = req.body;
    if (!status) {
      return res.status(400).json({ status: 'error', message: 'status is required (APPROVED or REJECTED)' });
    }
    const updated = await reimbursementService.updateReimbursementStatus(
      req.user,
      userId ? Number(userId) : null,
      reimbursementId ? Number(reimbursementId) : null,
      status
    );
    res.status(200).json({ status: 'success', data: updated });
  } catch (err) {
    next(err);
  }
});

// GET /rest/reimbursements  — all roles, filtered per role
router.get('/', authenticate, async (req, res, next) => {
  try {
    const reimbursements = await reimbursementService.listReimbursements(req.user);
    res.status(200).json({ status: 'success', data: { reimbursements } });
  } catch (err) {
    next(err);
  }
});

// GET /rest/reimbursements/:userId  — RM, CFO only
router.get('/:userId', authenticate, requireRole('RM', 'CFO'), async (req, res, next) => {
  try {
    const targetUserId = Number(req.params.userId);
    const reimbursements = await reimbursementService.getSubordinateReimbursements(
      req.user, targetUserId
    );
    res.status(200).json({ status: 'success', data: { reimbursements } });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
