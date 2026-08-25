// backend/routes/auth.js
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

const router = Router();

const users = [
  { id: 1, email: 'admin@ary.com', nombre: 'Admin', rol: 'admin', password: 'admin123' },
  { id: 2, email: 'cajero@ary.com', nombre: 'Cajero', rol: 'cajero', password: 'cajero123' },
  { id: 3, email: 'user@ary.com', nombre: 'Usuario', rol: 'user', password: 'usuario123' }
].map(u => ({ ...u, passwordHash: bcrypt.hashSync(u.password, 10) }));

router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  const user = users.find(u => u.email === email);
  if (!user) return res.status(401).json({ msg: 'Usuario no encontrado' });

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return res.status(401).json({ msg: 'Contraseña incorrecta' });

  const token = jwt.sign(
    { sub: user.id, rol: user.rol },
    process.env.JWT_SECRET || 'secret',
    { expiresIn: '2h' }
  );

  res.json({
    msg: 'OK',
    data: { id: user.id, nombre: user.nombre, rol: user.rol, email: user.email },
    token
  });
});

export default router;
