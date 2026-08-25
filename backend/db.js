// backend/db.js
import sql from 'mssql';
import dotenv from 'dotenv';

dotenv.config();

const config = {
  server: process.env.SQL_SERVER,                      // 10.20.20.155
  port: parseInt(process.env.SQL_PORT || '1433', 10),  // 1433
  user: process.env.SQL_USER,                          // sa
  password: process.env.SQL_PASSWORD,                  // Ary2903*
  database: process.env.SQL_DATABASE,                  // ary_portal
  options: {
    encrypt: false,               // true si usas Azure
    trustServerCertificate: true  // útil en entornos locales
  }
};

export const pool = new sql.ConnectionPool(config);
export const poolConnect = pool.connect();
export { sql };
