const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const dotenv = require('dotenv');
const http = require('http');
const socketIo = require('socket.io');
const { connectDB } = require('./config/database');
const configurarSocket = require('./socket');

dotenv.config();

const app = express();
const server = http.createServer(app);

// Security middleware
app.use(helmet());
app.use(compression());

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  message: 'Too many requests from this IP, please try again later.'
});
app.use(limiter);

// Configure Socket.IO
const io = socketIo(server, {
  cors: {
    origin: process.env.CLIENT_URL || "http://localhost:3000",
    methods: ["GET", "POST", "PUT", "DELETE"],
    credentials: true
  },
  transports: ['websocket', 'polling']
});

const PORT = process.env.PORT || 5000;

// CORS configuration
app.use(cors({
  origin: process.env.CLIENT_URL || "http://localhost:3000",
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Request logging
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('combined'));
}

// Import models
const User = require('./models/User');

// Import routes
const authRoutes = require('./routes/auth');
const usersRoutes = require('./routes/users');
const postsRoutes = require('./routes/posts');
const chatsRoutes = require('./routes/chats');

// Use routes
app.use('/api/auth', authRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/posts', postsRoutes);
app.use('/api/chats', chatsRoutes);

// Health check endpoint
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'OK',
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

// Root endpoint
app.get('/', (req, res) => {
  res.json({ 
    message: '🎓 UCN Community API - Professional Backend',
    version: '1.0.0',
    status: 'Running',
    timestamp: new Date().toISOString(),
    database: 'ucn-community',
    port: PORT,
    endpoints: [
      'POST /api/auth/register - Register user',
      'POST /api/auth/login - Login user',
      'GET /api/auth/profile - Get user profile',
      'GET /api/users - List users',
      'GET /api/users?search= - Search users for chat',
      'GET /api/posts - View posts',
      'GET /api/chats - View chats',
      'POST /api/chats - Create new chat',
      'GET /api/chats/:id/messages - Get messages',
      'POST /api/chats/:id/messages - Send message',
      'GET /health - Health check'
    ]
  });
});

configurarSocket(io);

// Global error handler
app.use((err, req, res, next) => {
  console.error('Error:', err);
  res.status(err.status || 500).json({
    success: false,
    message: process.env.NODE_ENV === 'production' ? 'Internal Server Error' : err.message,
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route not found'
  });
});

// Main function to start server
const startServer = async () => {
  try {
    const missing = ['JWT_SECRET', 'JWT_REFRESH_SECRET'].filter((name) => !process.env[name]);
    if (missing.length > 0) {
      throw new Error(`Missing in backend/.env: ${missing.join(', ')}`);
    }

    // STEP 1: Connect to MongoDB BEFORE starting server
    console.log('📊 Starting MongoDB connection...');
    await connectDB();
    
    // STEP 2: Verify that models load correctly
    console.log('📋 UCN Community models loaded');
    console.log(`   - User: ${User.collection.collectionName}`);
    
    // STEP 3: Start server on port
    server.listen(PORT, () => {
      console.log(`\n🚀 ===== UCN COMMUNITY API =====`);
      console.log(`✅ Server running on port ${PORT}`);
      console.log(`📡 Socket.IO enabled`);
      console.log(`🔗 MongoDB: Connected to ucn-community`);
      console.log(`🛡️ Security: Helmet, Rate limiting enabled`);
      console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
      console.log(`===============================\n`);
    });
    
  } catch (error) {
    console.error('❌ Critical error starting server:', error.message);
    console.error('💡 Check that MongoDB is running and configuration is correct');
    process.exit(1);
  }
};

// Handle uncaught errors
process.on('uncaughtException', (err) => {
  console.error('❌ Uncaught Exception:', err);
  process.exit(1);
});

process.on('unhandledRejection', (err) => {
  console.error('❌ Unhandled Rejection:', err);
  server.close(() => {
    process.exit(1);
  });
});

// Start server only if not being imported as module
if (require.main === module) {
  startServer();
}

module.exports = { app, server, io };