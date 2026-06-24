const { pool } = require('./src/config/db');
const bcrypt = require('bcryptjs');

const seed = async () => {
  const client = await pool.connect();
  try {
    console.log('Starting seeding...');
    const email = 'cfo@org.com';
    const plainPassword = 'CFO#ORG@April2026';
    const name = 'CFO Root';
    const role = 'CFO';

    const hashedPassword = await bcrypt.hash(plainPassword, 10);

    // Upsert the CFO user
    const checkUser = await client.query('SELECT id FROM users WHERE email = $1', [email]);
    if (checkUser.rows.length > 0) {
      await client.query(
        'UPDATE users SET password = $1, role = $2, name = $3 WHERE email = $4',
        [hashedPassword, role, name, email]
      );
      console.log('CFO account updated.');
    } else {
      await client.query(
        'INSERT INTO users (name, email, password, role) VALUES ($1, $2, $3, $4)',
        [name, email, hashedPassword, role]
      );
      console.log('CFO account created.');
    }

    console.log('Seeding completed successfully.');
  } catch (error) {
    console.error('Seeding failed:', error);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
};

seed();
