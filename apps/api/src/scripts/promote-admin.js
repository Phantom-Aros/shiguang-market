import { pool, query } from '../db/postgres.js';

const phone = process.argv[2];

if (!phone) {
  console.error('用法：node src/scripts/promote-admin.js <手机号>');
  process.exitCode = 1;
} else {
  try {
    const result = await query(
      `UPDATE users SET role = 'admin', updated_at = NOW()
       WHERE phone = $1
       RETURNING user_id, phone, role`,
      [phone],
    );
    if (result.rowCount === 0) {
      console.error('未找到该手机号对应的用户，请先完成登录。');
      process.exitCode = 1;
    } else {
      console.log(`已授予管理员权限：${result.rows[0].phone} (${result.rows[0].user_id})`);
    }
  } finally {
    await pool.end();
  }
}
