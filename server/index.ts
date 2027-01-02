import express, { type Request, Response, NextFunction } from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import csrf from "csurf";
import { registerRoutes } from "./routes";
import { startFeeReminderService } from "./services/feeReminderService";
import { startMessagingDeliveryService } from "./services/messagingService";
import { startPushDeliveryService } from "./services/pushNotificationService";
import { startMembershipPaymentReminderService } from "./services/membershipPaymentReminderService";
import { initializeStripeConnect } from "./stripeClient";
import { TIDI_PRODUCTION_ORIGINS } from "@shared/brand";
import * as fs from "fs";
import * as path from "path";

function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  console.log(`${formattedTime} [${source}] ${message}`);
}

const app = express();
const appRole = process.env.APP_ROLE || "combined";

app.get("/healthz", (_req, res) => {
  res.json({ healthy: true, role: appRole });
});

// Security middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      "script-src": ["'self'", "'unsafe-inline'", "'unsafe-eval'", "https://js.stripe.com", "https://replit.com"],
      "connect-src": [
        "'self'",
        "*.replit.dev",
        "*.replit.app",
        "https://replit.com",
        "https://api.stripe.com",
        "https://r.stripe.com",
        "https://q.stripe.com",
        "https://m.stripe.network",
      ],
      "frame-src": ["'self'", "https://js.stripe.com", "https://hooks.stripe.com"],
    },
  },
}));

// Configure CORS with secure origin allowlist
const allowedOrigins = [
  // Web app origins
  'https://82e7b365-1a35-4433-9dd4-e760ea332ce1-00-1atx8t3ayfoav.picard.replit.dev',
  process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : null,
  'https://teamhubuk.net',
  'https://www.teamhubuk.net',
  'http://teamhubuk.net',
  'http://www.teamhubuk.net',
  
  // Expo/mobile development origins
  'exp://localhost:8081',
  'http://localhost:8081',
  'http://localhost:19000',
  'http://localhost:19006',
  
  // Local development
  'http://localhost:3000',
  'http://localhost:5000',
  'http://localhost:5174',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5000',
  'http://127.0.0.1:5174',
  ...TIDI_PRODUCTION_ORIGINS,
  ...(process.env.CORS_EXTRA_ORIGINS || "").split(",").map((origin) => origin.trim()).filter(Boolean),
].filter(Boolean) as string[];

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, Postman, etc.)
    if (!origin) {
      return callback(null, true);
    }

    // Check if origin is in allowlist or matches domain patterns
    if (
      allowedOrigins.includes(origin) ||
      origin.startsWith('exp://') ||
      origin.startsWith('http://localhost:') ||
      origin.startsWith('http://127.0.0.1:') ||
      origin.includes('.replit.dev') ||
      origin.includes('.replit.app')
    ) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Brand', 'X-Requested-With', 'stripe-signature']
}));

// Raw body handling for Stripe webhooks (must be before express.json())
app.use('/api/webhooks/stripe', express.raw({ type: 'application/json' }));

app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());

// CSRF protection for state-changing requests
const crossSiteSessions = process.env.SESSION_CROSS_SITE === "true";
const csrfProtection = csrf({
  cookie: crossSiteSessions
    ? { httpOnly: true, sameSite: "none", secure: true }
    : true,
});
app.use((req, res, next) => {
  // Skip CSRF entirely for these cases:
  // 1. Mobile app requests (no origin or specific header)
  // 2. Webhook endpoints
  // 3. Auth endpoints (login/register/logout) - they establish the session
  if (!req.get('origin') || 
      req.get('x-requested-with') === 'com.myapp.mobile' || 
      req.path.startsWith('/api/webhooks/') ||
      req.path.startsWith('/api/auth/')) {
    return next();
  }
  csrfProtection(req, res, next);
});

// Provide CSRF token to frontend (must be after csrfProtection middleware)
app.get('/api/csrf-token', csrfProtection, (req, res) => {
  res.json({ csrfToken: (req as any).csrfToken() });
});

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      // Enhanced logging for session-related endpoints (tab navigation performance tracking)
      const isSessionEndpoint = path.includes('-session') || path.includes('user-session');
      const perfTag = duration > 500 ? '[SLOW]' : duration > 200 ? '[MEDIUM]' : '[FAST]';
      
      let logLine = `${perfTag} ${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      if (logLine.length > 120) {
        logLine = logLine.slice(0, 119) + "…";
      }

      log(logLine);
      
      // Additional warning for slow session endpoints
      if (isSessionEndpoint && duration > 300) {
        log(`[PERF WARNING] Session endpoint ${path} took ${duration}ms - may cause tab navigation lag`);
      }
    }
  });

  next();
});

// Add environment variable validation
function validateEnvironment() {
  const nodeEnv = process.env.NODE_ENV;
  if (!nodeEnv) {
    console.warn('[startup] NODE_ENV not set, defaulting to development');
    process.env.NODE_ENV = 'development';
  }
  console.log(`[startup] Running in ${process.env.NODE_ENV} mode`);
  
  if (nodeEnv === 'production') {
    console.log('[startup] Production mode - serving static files');
  } else {
    console.log('[startup] Development mode - using Vite HMR');
  }
}

// Setup production build file serving
function setupProductionBuild() {
  console.log('[startup] Configuring production build file serving...');
  
  // Define paths
  const buildOutputPath = path.resolve(import.meta.dirname, '..', 'dist', 'public');
  const serverPublicPath = path.resolve(import.meta.dirname, '..', 'server', 'public');
  
  console.log(`[startup] Build output path: ${buildOutputPath}`);
  console.log(`[startup] Server public path: ${serverPublicPath}`);
  
  // Check if build output exists
  if (!fs.existsSync(buildOutputPath)) {
    const error = new Error(
      `Production build not found at ${buildOutputPath}. ` +
      'Please run the build process first to generate the production assets. ' +
      'Expected directory structure: dist/public with built client files.'
    );
    console.error('[startup] ❌ Build validation failed:');
    console.error(`[startup] Missing directory: ${buildOutputPath}`);
    console.error('[startup] This usually means the frontend build process has not been run.');
    console.error('[startup] Run the appropriate build command to generate production assets.');
    throw error;
  }
  
  console.log('[startup] ✅ Build output directory found');
  
  // Remove existing server/public if it exists
  if (fs.existsSync(serverPublicPath)) {
    console.log('[startup] Removing existing server/public directory...');
    fs.rmSync(serverPublicPath, { recursive: true, force: true });
  }
  
  // Ensure server directory exists
  const serverDir = path.dirname(serverPublicPath);
  if (!fs.existsSync(serverDir)) {
    console.log(`[startup] Creating server directory: ${serverDir}`);
    fs.mkdirSync(serverDir, { recursive: true });
  }
  
  // Copy build files to server/public (symlinks may not work reliably in production)
  try {
    console.log('[startup] Copying build output to server/public...');
    fs.cpSync(buildOutputPath, serverPublicPath, { recursive: true });
    console.log('[startup] ✅ Files copied successfully');
    console.log(`[startup] Copied from: ${buildOutputPath}`);
    console.log(`[startup] Copied to: ${serverPublicPath}`);
  } catch (copyError) {
    const error = new Error(
      `Failed to setup production file serving. ` +
      `Could not copy from ${buildOutputPath} to ${serverPublicPath}. ` +
      `Copy error: ${copyError instanceof Error ? copyError.message : copyError}`
    );
    console.error('[startup] ❌ File serving setup failed:');
    console.error(`[startup] Copy failed: ${copyError}`);
    throw error;
  }
  
  // Verify the setup worked
  if (!fs.existsSync(serverPublicPath)) {
    throw new Error(`File serving setup verification failed: ${serverPublicPath} does not exist after setup`);
  }
  
  console.log('[startup] ✅ Production build file serving configured successfully');
}

// Enhanced startup function with error handling
(async () => {
  try {
    console.log('[startup] Initializing server...');
    validateEnvironment();
    
    const server = await registerRoutes(app);
    console.log('[startup] Routes registered successfully');

    startFeeReminderService();
    startMembershipPaymentReminderService();
    console.log('[startup] Fee reminder background service started');

    startMessagingDeliveryService();
    console.log('[startup] Messaging delivery background service started');

    startPushDeliveryService();
    console.log('[startup] Push delivery background service started');

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    res.status(status).json({ message });
    throw err;
  });

    // importantly only setup vite in development and after
    // setting up all the other routes so the catch-all route
    // doesn't interfere with the other routes
    if ((process.env.NODE_ENV || '').trim() === 'development') {
      console.log('[startup] Setting up Vite development server...');
      const { setupVite } = await import("./vite");
      await setupVite(app, server);
      console.log('[startup] Vite development server ready');
    } else if (appRole === "api") {
      console.log('[startup] API-only deployment; static website serving is disabled');
      app.use((req, res) => {
        res.status(404).json({
          message: req.path.startsWith("/api")
            ? "API route not found"
            : "This deployment serves the TeamHub API only.",
        });
      });
    } else {
      console.log('[startup] Setting up static file serving for production...');
      setupProductionBuild();
      const { serveStatic } = await import("./static");
      serveStatic(app);
      console.log('[startup] Static file serving configured');
    }

    // ALWAYS serve the app on the port specified in the environment variable PORT
    // Other ports are firewalled. Default to 5000 if not specified.
    // this serves both the API and the client.
    // It is the only port that is not firewalled.
    const port = parseInt(process.env.PORT || '5000', 10);
    console.log(`[startup] Starting server on port ${port}...`);
    
    server.listen({
      port,
      host: "0.0.0.0" // bind all interfaces so LAN devices (e.g. Expo Go on a phone) can reach it
    }, () => {
      log(`serving on port ${port}`);
      console.log(`[startup] ✅ Server successfully started in ${process.env.NODE_ENV} mode`);
      console.log(`[startup] 🚀 Application ready at http://127.0.0.1:${port}`);
      void initializeStripeConnect();
    });
    
  } catch (error) {
    console.error('[startup] ❌ Fatal error during server initialization:');
    console.error(error);
    
    // Log specific error details for debugging
    if (error instanceof Error) {
      console.error(`[startup] Error name: ${error.name}`);
      console.error(`[startup] Error message: ${error.message}`);
      if (error.stack) {
        console.error(`[startup] Stack trace:`);
        console.error(error.stack);
      }
    }
    
    console.error('[startup] Server failed to start. Exiting...');
    process.exit(1);
  }
})();
