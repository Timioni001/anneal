import rateLimiter from "@convex-dev/rate-limiter/convex.config.js";
import staticHosting from "@convex-dev/static-hosting/convex.config";
import workflow from "@convex-dev/workflow/convex.config.js";
import { defineApp } from "convex/server";

// The interface is served from the root, so any HTTP endpoints added later live under /api.
const app = defineApp({ httpPrefix: "/api" });
app.use(workflow);
app.use(rateLimiter);
app.use(staticHosting, { httpPrefix: "/" });
export default app;
