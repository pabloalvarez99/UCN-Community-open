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

El registro no envía correos todavía: el código de verificación aparece en la consola del servidor.

## Chat en vivo

Socket.IO usa el mismo token de acceso que la API, y la sala es el ID del chat. Solo entran sus participantes:

```js
const socket = io('http://localhost:5000', { auth: { token: accessToken } });
socket.emit('join_room', chatId);
socket.on('receive_message', ({ sender, message }) => { /* … */ });
socket.emit('send_message', { room: chatId, message: 'Hola' });
```

`send_message` solo reparte el mensaje a quienes están conectados. Para guardarlo, envíalo también a `POST /api/chats/:id/messages`.

## Pruebas

Necesitan un MongoDB; borran la base que indiques.

```bash
MONGO_TEST_URI=mongodb://127.0.0.1:27017/ucn-prueba npm test
```

## Licencia

MIT. Ver [LICENSE](LICENSE).
