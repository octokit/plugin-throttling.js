import { Octokit } from "@octokit/core";
import { cleanup, throttling } from "../src/index.js";
// ************************************************************
// THIS CODE IS NOT EXECUTED. IT IS FOR TYPECHECKING ONLY
// ************************************************************

const octokit = new Octokit();

// onSecondaryLimit()
const plugin = throttling(octokit, {
  throttle: {
    enabled: true,
    onRateLimit: () => {},
    onSecondaryRateLimit: () => {},
  },
});
const pluginCleanup: Promise<void> = plugin.throttle.cleanup();
const moduleCleanup: Promise<void> = cleanup();

const ThrottledOctokit = Octokit.plugin(throttling);
const throttled = new ThrottledOctokit({
  throttle: {
    enabled: false,
  },
});
const disabledCleanup: Promise<void> = throttled.throttle.cleanup();
void pluginCleanup;
void moduleCleanup;
void disabledCleanup;

// onRateLimit() missing should be a TS Error
throttling(octokit, {
  // @ts-expect-error
  throttle: {
    onSecondaryRateLimit: () => {},
  },
});

// onSecondaryLimit() and onAbuseLimit() missing should be a TS Error
throttling(octokit, {
  // @ts-expect-error
  throttle: {
    onRateLimit: () => {},
  },
});
