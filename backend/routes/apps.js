// backend/routes/apps.js
import { Router } from 'express';
import { pool, poolConnect, sql } from '../db.js';
import jwt from 'jsonwebtoken';

const router = Router();
// GET /api/usuarios (autocompletar correos)
router.get('/usuarios', async (req, res) => {
  try {
    await poolConnect;
    const result = await pool.request().query('SELECT correo FROM usuarios WHERE activo = 1');
    const correos = result.recordset.map(r => r.correo);
    res.json({ correos });
  } catch (err) {
    console.error('Error obteniendo usuarios:', err);
    res.status(500).json({ msg: 'Error obteniendo usuarios' });
  }
});

// GET /api/apps-permitidas/:correo
router.get('/apps-permitidas/:correo', async (req, res) => {
  try {
    const correo = decodeURIComponent(req.params.correo || '').trim().toLowerCase();
    if (!correo) return res.status(400).json({ msg: 'Correo inválido' });

    await poolConnect;
    const rs = await pool.request()
      .input('correo', sql.NVarChar(255), correo)
      .query(`
        SELECT TOP 1 apps_permitidas
        FROM usuarios
        WHERE correo = @correo
      `);

    const raw = rs.recordset.length ? rs.recordset[0].apps_permitidas : '[]';
    let apps = [];
    try { apps = JSON.parse(raw || '[]'); } catch { apps = []; }

    return res.json({ correo, apps });
  } catch (err) {
    console.error('GET /apps-permitidas error:', err);
    return res.status(500).json({ msg: 'Error al obtener apps' });
  }
});

// POST /api/apps-permitidas  (solo admin real en BD)
router.post('/apps-permitidas', async (req, res) => {
  // --- auth básica
  const hdr = req.headers.authorization || '';
  if (!hdr.startsWith('Bearer ')) return res.status(401).json({ msg: 'Falta token' });

  let decoded;
  try {
    decoded = jwt.verify(hdr.slice(7), process.env.JWT_SECRET || 'secret');
  } catch {
    return res.status(401).json({ msg: 'Token inválido o expirado' });
  }

  const { correo, apps } = req.body || {};
  const targetCorreo = String(correo || '').trim().toLowerCase();
  if (!targetCorreo || !Array.isArray(apps)) {
    return res.status(400).json({ msg: 'correo y apps[] son requeridos' });
  }

  try {
    await poolConnect;

    // 1) Verificar que el usuario autenticado sea admin en la BD
    //    Usamos decoded.id si viene; si no, decoded.correo
    const adminQry = await pool.request()
      .input('id', sql.Int, decoded.id || null)
      .input('correoAuth', sql.NVarChar(255), (decoded.correo || '').toLowerCase())
      .query(`
        SELECT TOP 1 r.nombre AS rol
        FROM usuarios u
        LEFT JOIN usuario_rol ur ON ur.usuario_id = u.id
        LEFT JOIN roles r ON r.id = ur.rol_id
        WHERE (u.id = @id OR u.correo = @correoAuth)
      `);

    const rol = adminQry.recordset[0]?.rol || '';
    if (rol !== 'admin') {
      return res.status(403).json({ msg: 'Solo administradores pueden modificar permisos' });
    }

    // 2) Asegurar que existe la fila del usuario destino
    const userExists = await pool.request()
      .input('correo', sql.NVarChar(255), targetCorreo)
      .query('SELECT TOP 1 id FROM usuarios WHERE correo = @correo');

    if (!userExists.recordset.length) {
      return res.status(404).json({ msg: 'El usuario destino no existe' });
    }

    // 3) Guardar JSON (NVARCHAR(MAX))
    await pool.request()
      .input('apps', sql.NVarChar(sql.MAX), JSON.stringify(apps))
      .input('correo', sql.NVarChar(255), targetCorreo)
      .query(`
        UPDATE usuarios SET apps_permitidas = @apps WHERE correo = @correo
      `);

    return res.json({ msg: 'Permisos actualizados correctamente' });
  } catch (err) {
    console.error('POST /apps-permitidas error:', err);
    return res.status(500).json({ msg: 'Error guardando permisos' });
  }
});

export default router;
