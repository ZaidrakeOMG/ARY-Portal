// backend/server.js
import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config(); // <-- primero .env

// Importa después de dotenv para que db.js lea las variables:
import authRoutes from './routes/auth.js';
import appsRoutes from './routes/apps.js';
import scannerRoutes from './routes/scanner.js';

const app = express();
const PORT = process.env.PORT || 3000;

// Middlewares
app.use(cors());
app.use(express.json());

// (Opcional) sirve tu frontend si lo pones en /public
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
app.use(express.static(path.join(__dirname, 'public')));

// Rutas API
app.use('/api/auth', authRoutes); // => /api/auth/login , /api/auth/register
app.use('/api/scanner', scannerRoutes);
app.use('/api', appsRoutes);      // => /api/apps-permitidas

// Arranque
app.listen(PORT, () => {
  console.log(`Servidor backend corriendo en http://localhost:${PORT}`);
});
