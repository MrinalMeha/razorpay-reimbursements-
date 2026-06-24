const { pool } = require('./src/config/db');

const migrate = async () => {
  const client = await pool.connect();
  try {
    console.log('Starting migrations...');

    // Drop tables if we want clean migrations (optional, but let's use IF NOT EXISTS for safety)
    // Create users table
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        email VARCHAR(255) UNIQUE NOT NULL,
        password VARCHAR(255) NOT NULL,
        role VARCHAR(50) NOT NULL DEFAULT 'EMP',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log('Users table ready.');

    // Create employee_assignments table
    await client.query(`
      CREATE TABLE IF NOT EXISTS employee_assignments (
        employee_id INT UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        manager_id INT REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY (employee_id, manager_id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log('Employee assignments table ready.');

    // Create reimbursements table
    await client.query(`
      CREATE TABLE IF NOT EXISTS reimbursements (
        id SERIAL PRIMARY KEY,
        employee_id INT REFERENCES users(id) ON DELETE CASCADE,
        title VARCHAR(255) NOT NULL,
        description TEXT,
        amount DECIMAL(10, 2) NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'PENDING',
        rm_approval VARCHAR(50) NOT NULL DEFAULT 'PENDING',
        ape_approval VARCHAR(50) NOT NULL DEFAULT 'PENDING',
        cfo_approval VARCHAR(50) NOT NULL DEFAULT 'PENDING',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log('Reimbursements table ready.');

    console.log('Migrations completed successfully.');
  } catch (error) {
    console.error('Migration failed:', error);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
};

migrate();
