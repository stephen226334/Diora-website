import './config/env.js';
import app from './app.js';
import connectDB from './config/db.js';
import { isServerlessEnv } from './config/env.js';

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    await connectDB();
    const server = app.listen(PORT, () => {
      console.log(
        `DIORA API server running on http://localhost:${PORT} [${process.env.NODE_ENV || 'development'}]`
      );
    });

    process.on('unhandledRejection', (err) => {
      console.error('Unhandled Promise Rejection:', err.message);
      server.close(() => process.exit(1));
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
