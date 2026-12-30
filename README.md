# UCN Community

Servidor de una comunidad universitaria: registro de usuarios, publicaciones y chat en tiempo real. Usa Node.js, Express, MongoDB y Socket.io. Es un proyecto de estudiante, no una plataforma oficial de la universidad.

El repositorio contiene solo el servidor (`backend/`); la aplicación web no está incluida.

## Cómo ejecutarlo

Necesitas Node.js 18 o superior y MongoDB.

```bash
npm install
npm run dev
```

Antes de iniciar, crea `backend/.env` con `MONGO_URI`, `JWT_SECRET` y `JWT_REFRESH_SECRET`.

## Licencia

MIT. Ver [LICENSE](LICENSE).
