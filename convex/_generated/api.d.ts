/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as access from "../access.js";
import type * as audits from "../audits.js";
import type * as capsules from "../capsules.js";
import type * as crons from "../crons.js";
import type * as evolution from "../evolution.js";
import type * as limits from "../limits.js";
import type * as node_app from "../node/app.js";
import type * as node_checkKeys from "../node/checkKeys.js";
import type * as node_cleanup from "../node/cleanup.js";
import type * as node_email from "../node/email.js";
import type * as node_errors from "../node/errors.js";
import type * as node_evolving from "../node/evolving.js";
import type * as node_grouping from "../node/grouping.js";
import type * as node_healing from "../node/healing.js";
import type * as node_llm from "../node/llm.js";
import type * as node_mapping from "../node/mapping.js";
import type * as node_net from "../node/net.js";
import type * as node_pressing from "../node/pressing.js";
import type * as node_probeRunner from "../node/probeRunner.js";
import type * as node_probing from "../node/probing.js";
import type * as node_rewriting from "../node/rewriting.js";
import type * as node_sandbox from "../node/sandbox.js";
import type * as node_scan from "../node/scan.js";
import type * as node_sealing from "../node/sealing.js";
import type * as node_sentryApi from "../node/sentryApi.js";
import type * as node_verification from "../node/verification.js";
import type * as node_voice from "../node/voice.js";
import type * as pipeline from "../pipeline.js";
import type * as reports from "../reports.js";
import type * as sites from "../sites.js";
import type * as sponsors from "../sponsors.js";
import type * as validators from "../validators.js";
import type * as views from "../views.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  access: typeof access;
  audits: typeof audits;
  capsules: typeof capsules;
  crons: typeof crons;
  evolution: typeof evolution;
  limits: typeof limits;
  "node/app": typeof node_app;
  "node/checkKeys": typeof node_checkKeys;
  "node/cleanup": typeof node_cleanup;
  "node/email": typeof node_email;
  "node/errors": typeof node_errors;
  "node/evolving": typeof node_evolving;
  "node/grouping": typeof node_grouping;
  "node/healing": typeof node_healing;
  "node/llm": typeof node_llm;
  "node/mapping": typeof node_mapping;
  "node/net": typeof node_net;
  "node/pressing": typeof node_pressing;
  "node/probeRunner": typeof node_probeRunner;
  "node/probing": typeof node_probing;
  "node/rewriting": typeof node_rewriting;
  "node/sandbox": typeof node_sandbox;
  "node/scan": typeof node_scan;
  "node/sealing": typeof node_sealing;
  "node/sentryApi": typeof node_sentryApi;
  "node/verification": typeof node_verification;
  "node/voice": typeof node_voice;
  pipeline: typeof pipeline;
  reports: typeof reports;
  sites: typeof sites;
  sponsors: typeof sponsors;
  validators: typeof validators;
  views: typeof views;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  workflow: import("@convex-dev/workflow/_generated/component.js").ComponentApi<"workflow">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
  staticHosting: import("@convex-dev/static-hosting/_generated/component.js").ComponentApi<"staticHosting">;
};
