// Recorrido completo por HTTP y Socket.IO contra un MongoDB real.
// Necesita MONGO_TEST_URI; borra la base que indica.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'solo-para-pruebas';
process.env.JWT_REFRESH_SECRET = 'solo-para-pruebas-refresh';
process.env.BCRYPT_SALT_ROUNDS = '4';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const mongoose = require('mongoose');
const { io: connect } = require('socket.io-client');
const { app, server, io } = require('../src/app');
const User = require('../src/models/User');

let base;
const personas = {};
const sockets = [];

const pedir = async (metodo, ruta, { token, cuerpo } = {}) => {
  const respuesta = await fetch(base + ruta, {
    method: metodo,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` })
    },
    body: cuerpo && JSON.stringify(cuerpo)
  });
  return { status: respuesta.status, json: await respuesta.json().catch(() => null) };
};

const registrar = (nombre, rut, extra = {}) => pedir('POST', '/api/auth/register', {
  cuerpo: {
    nombre,
    apellidos: 'Prueba',
    rut,
    email: `${nombre.toLowerCase()}@alumnos.ucn.cl`,
    carrera: 'Derecho',
    password: 'Clave123',
    ...extra
  }
});

const conectar = async (token) => {
  const socket = connect(base, { auth: { token }, reconnection: false, forceNew: true });
  sockets.push(socket);
  const resultado = await Promise.race([
    once(socket, 'connect').then(() => 'conectado'),
    once(socket, 'connect_error').then(() => 'rechazado')
  ]);
  return { socket, resultado };
};

// Espera un evento; null si no llega.
const recibir = (socket, evento, ms = 400) => Promise.race([
  once(socket, evento).then(([dato]) => dato),
  new Promise((listo) => setTimeout(() => listo(null), ms))
]);

before(async () => {
  assert.ok(process.env.MONGO_TEST_URI, 'Define MONGO_TEST_URI');
  await mongoose.connect(process.env.MONGO_TEST_URI);
  await mongoose.connection.dropDatabase();
  await User.init();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;

  for (const [nombre, rut] of [['Ana', '12.345.678-5'], ['Beto', '7.654.321-6'], ['Carla', '11.111.111-1']]) {
    const { json } = await registrar(nombre, rut);
    personas[nombre] = { id: json?.data?.user?.id, token: json?.data?.accessToken, json };
  }
});

after(async () => {
  sockets.forEach((socket) => socket.close());
  io.close();
  server.closeAllConnections();
  await mongoose.disconnect();
});

test('el registro funciona sin indicar año y conserva el RUT', () => {
  assert.equal(personas.Ana.json.data?.user.rut, '12345678-5');
  assert.equal(personas.Ana.json.data.user.año_ingreso, new Date().getFullYear());
});

test('acepta un RUT de siete dígitos', () => {
  assert.equal(personas.Beto.json.data?.user.rut, '7654321-6');
});

test('rechaza un año de ingreso futuro', async () => {
  const { status } = await registrar('Dario', '22.222.222-2', { año_ingreso: new Date().getFullYear() + 1 });
  assert.equal(status, 400);
});

test('una ruta inexistente responde 404', async () => {
  assert.equal((await pedir('GET', '/no-existe')).status, 404);
});

test('buscar usuarios los encuentra sin mostrar RUT, teléfono ni correo', async () => {
  const { json } = await pedir('GET', '/api/users?search=Beto', { token: personas.Ana.token });
  assert.deepEqual(json.data.users.map((u) => u.name), ['Beto Prueba']);
  for (const campo of ['rut', 'telefono', 'email', 'loginAttempts', 'configuracion']) {
    assert.ok(!(campo in json.data.users[0]), campo);
  }
});

test('el perfil de otra persona existe y no muestra su RUT', async () => {
  const { status, json } = await pedir('GET', `/api/users/${personas.Beto.id}`, { token: personas.Ana.token });
  assert.equal(status, 200);
  assert.ok(!('rut' in json.data.user));
  assert.ok(!('email' in json.data.user));
});

test('un perfil no público solo muestra nombre y foto', async () => {
  await User.updateOne({ _id: personas.Carla.id }, { 'configuracion.privacidad.perfil_publico': false });
  const { json } = await pedir('GET', `/api/users/${personas.Carla.id}`, { token: personas.Ana.token });
  assert.equal(json.data.user.name, 'Carla Prueba');
  assert.ok(!('carrera' in json.data.user));
});

test('cambiar la contraseña la guarda cifrada y permite entrar con la nueva', async () => {
  const cambio = await pedir('PUT', '/api/users/password', {
    token: personas.Carla.token,
    cuerpo: { currentPassword: 'Clave123', newPassword: 'Nueva456', confirmPassword: 'Nueva456' }
  });
  assert.equal(cambio.status, 200);
  const { password } = await User.findById(personas.Carla.id).select('+password');
  assert.notEqual(password, 'Nueva456');
  const entrar = (clave) => pedir('POST', '/api/auth/login', {
    cuerpo: { email: 'carla@alumnos.ucn.cl', password: clave }
  });
  assert.equal((await entrar('Nueva456')).status, 200);
  assert.equal((await entrar('Clave123')).status, 401);
});

test('publicar y leer publicaciones', async () => {
  const { token } = personas.Ana;
  const creada = await pedir('POST', '/api/posts', {
    token,
    cuerpo: { titulo: 'Grupo de estudio', contenido: 'Nos juntamos el martes en la biblioteca', tipo: 'pregunta', categoria: 'academico' }
  });
  assert.equal(creada.status, 201, JSON.stringify(creada.json));
  const { json } = await pedir('GET', '/api/posts', { token });
  assert.equal(json.data.posts.length, 1);
});

test('chat: escriben quienes participan, por HTTP y en vivo, y nadie más', async (t) => {
  const { Ana, Beto, Carla } = personas;
  const creado = await pedir('POST', '/api/chats', {
    token: Ana.token,
    cuerpo: { tipo: 'individual', participantes: [Beto.id] }
  });
  assert.equal(creado.status, 201, JSON.stringify(creado.json));
  const room = creado.json.data.chat._id;

  await t.test('por HTTP', async () => {
    const enviar = (token) => pedir('POST', `/api/chats/${room}/messages`, { token, cuerpo: { contenido: 'hola' } });
    assert.equal((await enviar(Ana.token)).status, 201);
    assert.equal((await enviar(Carla.token)).status, 403);
    const { json } = await pedir('GET', `/api/chats/${room}/messages`, { token: Beto.token });
    assert.deepEqual(json.data.messages.map((m) => m.contenido), ['hola']);
  });

  await t.test('en vivo exige sesión', async () => {
    assert.equal((await conectar()).resultado, 'rechazado');
    assert.equal((await conectar('no.es.valido')).resultado, 'rechazado');
  });

  await t.test('en vivo solo entre participantes y con el nombre real', async () => {
    const [ana, beto, carla] = await Promise.all([Ana, Beto, Carla].map((p) => conectar(p.token)));
    for (const { socket } of [ana, beto, carla]) socket.emit('join_room', room);
    await new Promise((listo) => setTimeout(listo, 200));

    const llegadas = Promise.all([recibir(beto.socket, 'receive_message'), recibir(carla.socket, 'receive_message')]);
    ana.socket.emit('send_message', { room, message: 'en vivo', sender: 'Rectoría' });
    const [aBeto, aCarla] = await llegadas;
    assert.equal(aBeto?.message, 'en vivo');
    assert.equal(aBeto.sender, 'Ana Prueba');
    assert.equal(aCarla, null);

    const intrusa = recibir(beto.socket, 'receive_message');
    carla.socket.emit('send_message', { room, message: 'no debería llegar' });
    assert.equal(await intrusa, null);
  });
});
