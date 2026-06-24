const jwt = require('jsonwebtoken');
const db = require('../db/index');

const authenticate = async (req, res, next) => {
  try {
    const token = req.cookies && (req.cookies.token || req.cookies.auth_token);

    if (!token) {
      return res.status(401).json({
        status: 'error',
        message: 'Unauthorized: Authentication token missing'
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'supersecretkey12345');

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

module.exports = authenticate;
