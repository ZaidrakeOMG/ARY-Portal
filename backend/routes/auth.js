// backend/routes/auth.js
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool, poolConnect, sql } from '../db.js';

const router = Router();

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ msg: 'Faltan datos' });

  try {
    await poolConnect;

    const result = await pool.request()
      .input('correo', sql.NVarChar(100), email)
      .query(`
        SELECT TOP 1
          u.id, u.nombre_completo, u.correo, u.contrasena_hash, u.activo,
          (SELECT TOP 1 r.nombre
             FROM usuario_rol ur
             JOIN roles r ON r.id = ur.rol_id
            WHERE ur.usuario_id = u.id
            ORDER BY ur.id DESC) AS rol
        FROM usuarios u
        WHERE u.correo = @correo
      `);

    if (!result.recordset.length)
      return res.status(401).json({ msg: 'Usuario no encontrado' });

    const u = result.recordset[0];
    if (!u.activo)
      return res.status(403).json({ msg: 'Usuario inactivo' });

    const stored = u.contrasena_hash || '';
    const looksHashed = /^\$2[aby]\$/.test(stored) && stored.length >= 50;

    let ok = false;
    if (looksHashed) {
      ok = await bcrypt.compare(password, stored);
    } else {
      // ⚠️ migración: contraseña en texto plano
      ok = password === stored;
      if (ok) {
        const newHash = await bcrypt.hash(password, 10);
        await pool.request()
          .input('id', sql.Int, u.id)
          .input('h', sql.NVarChar(255), newHash)
          .query('UPDATE usuarios SET contrasena_hash = @h WHERE id = @id');
      }
    }

    if (!ok)
      return res.status(401).json({ msg: 'Credenciales inválidas' });

    // ✅ TOKEN unificado con el resto del backend
    const token = jwt.sign(
      { id: u.id, correo: u.correo, rol: u.rol || null },
      process.env.JWT_SECRET || 'secret',
      { expiresIn: '8h' }
    );

    res.json({
      token,
      user: {
        id: u.id,
        nombre: u.nombre_completo,
        correo: u.correo,
        rol: u.rol || null,
      },
    });
  } catch (err) {
    console.error('Error en login:', err);
    res.status(500).json({ msg: 'Error del servidor' });
  }
});

// POST /api/auth/register
router.post('/register', async (req, res) => {
  const { nombre, email, password, rol } = req.body || {};
  if (!nombre || !email || !password || !rol) {
    return res.status(400).json({ msg: 'Faltan datos obligatorios' });
  }

  try {
    await poolConnect;

    // ¿ya existe?
    const exists = await pool.request()
      .input('correo', sql.NVarChar(100), email)
      .query('SELECT id FROM usuarios WHERE correo = @correo');

    if (exists.recordset.length) {
      return res.status(400).json({ msg: 'El correo ya está registrado' });
    }

    const hash = await bcrypt.hash(password, 10);

    // Crear usuario
    const ins = await pool.request()
      .input('nombre', sql.NVarChar(150), nombre)
      .input('correo', sql.NVarChar(100), email)
      .input('hash', sql.NVarChar(255), hash)
      .query(`
        INSERT INTO usuarios (nombre_completo, correo, contrasena_hash, activo, apps_permitidas)
        OUTPUT INSERTED.id
        VALUES (@nombre, @correo, @hash, 1, '[]')
      `);

    const userId = ins.recordset[0].id;

    // Asignar rol
    const rolQ = await pool.request()
      .input('nombre', sql.NVarChar(50), rol)
      .query('SELECT id FROM roles WHERE nombre = @nombre');

    if (!rolQ.recordset.length) {
      return res.status(400).json({ msg: 'Rol inválido' });
    }

    await pool.request()
      .input('usuario_id', sql.Int, userId)
      .input('rol_id', sql.Int, rolQ.recordset[0].id)
      .query('INSERT INTO usuario_rol (usuario_id, rol_id) VALUES (@usuario_id, @rol_id)');

    // ✅ TOKEN coherente con login
    const token = jwt.sign(
      { id: userId, correo: email, rol },
      process.env.JWT_SECRET || 'secret',
      { expiresIn: '8h' }
    );

    res.status(201).json({
      token,
      user: { id: userId, nombre, correo: email, rol },
    });
  } catch (err) {
    console.error('Error en registro:', err);
    res.status(500).json({ msg: 'Error del servidor al registrar' });
  }
});

export default router;
