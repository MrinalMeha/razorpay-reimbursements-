const { pool } = require('./index');
const fs = require('fs');
const path = require('path');

const migrate = async () => {
  const client = await pool.connect();
  try {
    console.log('Starting migrations...');
    const sqlPath = path.join(__dirname, '../migrations/001_init.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');

    await client.query(sql);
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
