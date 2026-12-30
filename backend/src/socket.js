const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const Chat = require('./models/Chat');
const User = require('./models/User');

// Solo entra quien trae el mismo token de acceso que usa la API:
// io(url, { auth: { token } })
const autenticar = async (socket, next) => {
  try {
    const { id } = jwt.verify(socket.handshake.auth?.token, process.env.JWT_SECRET);
    const user = await User.findById(id).select('name activo').lean();
    if (!user?.activo) throw new Error('Cuenta inexistente o inactiva');
    socket.data.user = { id, name: user.name };
    next();
  } catch {
    next(new Error('Autenticación requerida'));
  }
};

const participa = async (chatId, userId) => {
  if (typeof chatId !== 'string' || !mongoose.isValidObjectId(chatId)) return false;
  const chat = await Chat.findById(chatId).select('participantes');
  return Boolean(chat?.isUserParticipant(userId));
};

const configurarSocket = (io) => {
  io.use(autenticar);

  io.on('connection', (socket) => {
    const { user } = socket.data;

    // La sala es el ID del chat. Quien no participa no entra, y todo lo demás exige estar dentro.
    socket.on('join_room', async (room) => {
      try {
        if (!(await participa(room, user.id))) return;
        socket.join(room);
        socket.to(room).emit('user_joined', { message: 'User joined the chat', timestamp: new Date() });
      } catch (error) {
        console.error('Error al entrar a la sala:', error);
      }
    });

    socket.on('leave_room', (room) => {
      if (!socket.rooms.has(room)) return;
      socket.leave(room);
      socket.to(room).emit('user_left', { message: 'User left the chat', timestamp: new Date() });
    });

    socket.on('send_message', async (data) => {
      const room = data?.room;
      if (!socket.rooms.has(room)) return;
      try {
        // Pudo salir del chat después de entrar a la sala.
        if (!(await participa(room, user.id))) return socket.leave(room);
        io.to(room).emit('receive_message', {
          id: Date.now().toString(),
          message: data.message,
          sender: user.name,
          senderId: user.id,
          room,
          timestamp: new Date()
        });
      } catch (error) {
        console.error('Error al enviar mensaje:', error);
      }
    });

    const avisarEscritura = (isTyping) => (data) => {
      if (!socket.rooms.has(data?.room)) return;
      socket.to(data.room).emit('user_typing', { userId: user.id, room: data.room, isTyping });
    };
    socket.on('typing_start', avisarEscritura(true));
    socket.on('typing_stop', avisarEscritura(false));
  });
};

module.exports = configurarSocket;
