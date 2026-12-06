import './config/env.js';
import app from './app.js';
import connectDB, { disconnectDB } from './config/db.js';
import { isServerlessEnv, validateRuntimeEnvironment } from './config/env.js';

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    const envCheck = validateRuntimeEnvironment({ log: true });
    if (!envCheck.valid) {
      throw new Error(`Invalid environment configuration: ${envCheck.errors.join(' ')}`);
    }

    await connectDB();
    const server = app.listen(PORT, () => {
      console.log(
        `DIORA API server running on http://localhost:${PORT} [${process.env.NODE_ENV || 'development'}]`
      );
    });

    const shutdown = (signal) => {
      console.log(`Received ${signal}. Shutting down DIORA API server gracefully...`);
      server.close(async () => {
        try {
          await disconnectDB();
        } finally {
          process.exit(0);
        }
      });
      // Force exit if connections hang beyond 10s
      setTimeout(() => process.exit(1), 10000).unref();
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));

    process.on('unhandledRejection', (err) => {
      console.error('Unhandled Promise Rejection:', err.message);
      server.close(async () => {
        await disconnectDB().catch(() => {});
        process.exit(1);
      });
    });
  } catch (err) {
    console.error('Failed to start DIORA server:', err.message);
    process.exit(1);
  }
};

// Only start a persistent HTTP listener outside Vercel/serverless runtimes
if (!isServerlessEnv()) {
  startServer();
}

export default app;
