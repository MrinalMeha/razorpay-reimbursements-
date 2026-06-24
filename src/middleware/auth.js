const jwt = require('jsonwebtoken');
const db = require('../config/db');

const authenticate = async (req, res, next) => {
  try {
    // Check for cookie
    const token = req.cookies && (req.cookies.token || req.cookies.auth_token);

    if (!token) {
      return res.status(401).json({
        status: 'error',
        message: 'Unauthorized: Authentication token missing'
      });
    }

    // Verify token
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'supersecretkey12345');

    // Get fresh user from DB
    const userId = decoded.userId || decoded.id;
    const userResult = await db.query(
      'SELECT id, name, email, role FROM users WHERE id = $1',
      [userId]
    );

    if (userResult.rows.length === 0) {
      return res.status(401).json({
        status: 'error',
        message: 'Unauthorized: User does not exist'
      });
    }

    req.user = userResult.rows[0];
    next();
  } catch (error) {
    return res.status(401).json({
      status: 'error',
      message: 'Unauthorized: Invalid or expired token'
    });
  }
};

const authorize = (roles = []) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        status: 'error',
        message: 'Unauthorized'
      });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        status: 'error',
        message: 'Forbidden: Access denied'
      });
    }

    next();
  };
};

module.exports = {
  authenticate,
  authorize
};
