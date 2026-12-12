import cors from "cors";
import express from "express";
import { env } from "./config/env.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { createAnalysisRouter } from "./routes/analysis.routes.js";
import { createAuthRouter } from "./routes/auth.routes.js";
import { createNotificationRouter } from "./routes/notification.routes.js";
import healthRouter from "./routes/health.routes.js";
import { AnalysisRepository } from "./repositories/analysis.repository.js";
import { AuthRepository } from "./repositories/auth.repository.js";
import { AuthService } from "./services/auth.service.js";
import { analyzeRequest } from "./services/analysis.service.js";
import { isDevelopmentMode } from "./utils/runtime-mode.js";
import { createClientPortalRouter } from "./routes/client-portal.routes.js";

const app = express();
const analysisRepository = new AnalysisRepository(env.DATABASE_PATH);
const authRepository = new AuthRepository(env.DATABASE_PATH);
const authService = new AuthService(authRepository);

app.set("trust proxy", 1);
app.use(
  cors({
    origin: env.CLIENT_ORIGIN,
    credentials: true,
    exposedHeaders: ["Retry-After"],
  }),
);
app.use(express.json({ limit: "100kb" }));
app.use("/api", healthRouter);
app.use(
  "/api/v1/auth",
  createAuthRouter(
    authService,
    !isDevelopmentMode(),
    env.CLIENT_ORIGIN,
  ),
);
app.use(
  "/api/v1/analyses",
  createAnalysisRouter(
    analyzeRequest,
    analysisRepository,
    authService,
    !isDevelopmentMode(),
    {
      maxRequests: env.ANALYSIS_RATE_LIMIT_MAX_REQUESTS,
      windowMs: env.ANALYSIS_RATE_LIMIT_WINDOW_SECONDS * 1000,
    },
  ),
);
app.use(
  "/api/v1/notifications",
  createNotificationRouter(
    analysisRepository,
    authService,
    !isDevelopmentMode(),
  ),
);
app.use(
  "/api/v1/client-portals",
  createClientPortalRouter(analysisRepository),
);
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
