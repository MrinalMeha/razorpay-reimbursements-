const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db/index');

exports.registerUser = async (name, email, password) => {
  // Domain validation: only allow emails on the org.com domain
  const emailDomainRegex = /^[a-zA-Z0-9._%+-]+@org\.com$/;
  if (!emailDomainRegex.test(email)) {
    const error = new Error('Registration is restricted to org.com domain only');
    error.statusCode = 400;
    throw error;
  }

  // Check if user already exists
  const existingUser = await db.query('SELECT id FROM users WHERE email = $1', [email]);
  if (existingUser.rows.length > 0) {
    const error = new Error('User already exists with this email');
    error.statusCode = 400;
    throw error;
  }

  // Hash password
  const hashedPassword = await bcrypt.hash(password, 10);

  // Insert user (default role is EMP)
  const result = await db.query(
    'INSERT INTO users (name, email, password, role) VALUES ($1, $2, $3, $4) RETURNING id, name, email, role',
    [name, email, hashedPassword, 'EMP']
  );

  return result.rows[0];
};

exports.loginUser = async (email, password) => {
  const emailDomainRegex = /^[a-zA-Z0-9._%+-]+@org\.com$/;
  if (!emailDomainRegex.test(email)) {
    const error = new Error('Login is restricted to org.com domain only');
    error.statusCode = 400;
    throw error;
  }

  const result = await db.query('SELECT id, name, email, password, role FROM users WHERE email = $1', [email]);
  if (result.rows.length === 0) {
    const error = new Error('Invalid email or password');
    error.statusCode = 401;
    throw error;
  }

  const user = result.rows[0];

  const isPasswordValid = await bcrypt.compare(password, user.password);
  if (!isPasswordValid) {
    const error = new Error('Invalid email or password');
    error.statusCode = 401;
    throw error;
  }

  const token = jwt.sign(
    { userId: user.id, email: user.email, role: user.role },
    process.env.JWT_SECRET || 'supersecretkey12345',
    { expiresIn: '24h' }
  );

  return { token, user };
};
