import type { RobotsRules } from "../shared/robots";

export interface ProbeConfig {
  origin: string;
  urls: string[];
  outDir: string;
  /** Watch mode: refuse everything except GET, HEAD and OPTIONS. */
  readOnly: boolean;
  /** Press the controls. Only set when the owner proved the site is theirs. */
  press: boolean;
  /** Look for leaked keys, open files and private data. Same condition as press. */
  secure: boolean;
  maxCorsChecks: number;
  maxControls: number;
  maxControlsPerPage: number;
  /** host:port pairs that skip the private network check. Only set for a repo running in the sandbox. */
  allowHosts: string[];
  robots: RobotsRules;
  intervalMs: number;
  maxMs: number;
  maxLinkChecks: number;
  slowPageMs: number;
  maxErrorsPerPage: number;
}
