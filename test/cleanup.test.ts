import { afterEach, describe, expect, it, vi } from "vitest";
import Bottleneck from "bottleneck";
import { TestOctokit } from "./octokit.ts";
import { cleanup } from "../src/index.ts";

const mockOk = (data: Record<string, unknown> = {}) => ({
  request: { responses: [{ status: 200, headers: {}, data }] },
});

const throttleOpts = (extra: Record<string, unknown> = {}) => ({
  throttle: {
    Bottleneck,
    onSecondaryRateLimit: () => 1,
    onRateLimit: () => 1,
    ...extra,
  },
});

describe("Cleanup", function () {
  afterEach(async function () {
    await cleanup();
    vi.restoreAllMocks();
  });

  it("clears only plugin-owned intervals on final disposal", async function () {
    const customWrite = new Bottleneck.Group({ minTime: 10 });
    const customDisconnectSpy = vi.spyOn(customWrite, "disconnect");
    const customRemoveListenersSpy = vi.spyOn(
      customWrite,
      "removeAllListeners",
    );
    const disconnectSpy = vi.spyOn(Bottleneck.Group.prototype, "disconnect");

    try {
      const disabled = new TestOctokit({ throttle: { enabled: false } });
      const octokit = new TestOctokit(throttleOpts({ write: customWrite }));

      await disabled.throttle.cleanup();
      await octokit.throttle.cleanup();
      expect(disconnectSpy).not.toHaveBeenCalled();

      await octokit.request("POST /write", mockOk());
      const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval");

      await disabled.throttle.cleanup();
      expect(disconnectSpy).not.toHaveBeenCalled();
      expect(clearIntervalSpy).not.toHaveBeenCalled();

      await octokit.throttle.cleanup();
      expect(disconnectSpy).toHaveBeenCalledTimes(5);
      expect(clearIntervalSpy).toHaveBeenCalledTimes(5);
      expect(customDisconnectSpy).not.toHaveBeenCalled();
      expect(customRemoveListenersSpy).not.toHaveBeenCalled();

      await octokit.throttle.cleanup();
      expect(disconnectSpy).toHaveBeenCalledTimes(5);
    } finally {
      // @ts-expect-error clear test-owned custom group interval
      clearInterval(customWrite.interval);
    }
  });

  it("keeps shared groups until the last client finishes", async function () {
    const disconnectSpy = vi.spyOn(Bottleneck.Group.prototype, "disconnect");
    const client1 = new TestOctokit(throttleOpts());
    const client2 = new TestOctokit(throttleOpts());

    await client1.request("GET /one", mockOk());
    await client2.request("GET /two", mockOk());
    const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval");

    await client1.throttle.cleanup();
    expect(disconnectSpy).not.toHaveBeenCalled();
    expect(clearIntervalSpy).not.toHaveBeenCalled();

    const res = await client2.request("GET /two-again", mockOk({ ok: true }));
    expect(res.data).toStrictEqual({ ok: true });

    await client2.throttle.cleanup();
    expect(disconnectSpy).toHaveBeenCalledTimes(5);
    expect(clearIntervalSpy).toHaveBeenCalledTimes(5);
  });

  it("attempts every disconnect before reporting an error", async function () {
    const disconnectSpy = vi
      .spyOn(Bottleneck.Group.prototype, "disconnect")
      .mockImplementationOnce(async () => {
        await Promise.resolve();
        throw new Error("disconnect failed");
      })
      .mockImplementation(async () => {
        await Promise.resolve();
      });

    const octokit = new TestOctokit(throttleOpts());
    await octokit.request("GET /route", mockOk());
    const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval");

    await expect(octokit.throttle.cleanup()).rejects.toThrow(
      "disconnect failed",
    );
    expect(disconnectSpy).toHaveBeenCalledTimes(5);
    expect(clearIntervalSpy).toHaveBeenCalledTimes(5);

    await cleanup();
    expect(disconnectSpy).toHaveBeenCalledTimes(5);
  });

  it("ignores late cleanup calls from clients disposed globally", async function () {
    const disconnectSpy = vi.spyOn(Bottleneck.Group.prototype, "disconnect");
    const oldClient = new TestOctokit(throttleOpts());

    await oldClient.request("GET /gen1", mockOk());
    const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval");

    await cleanup();
    expect(disconnectSpy).toHaveBeenCalledTimes(5);
    expect(clearIntervalSpy).toHaveBeenCalledTimes(5);

    const newClient = new TestOctokit(throttleOpts());
    await newClient.request("GET /gen2", mockOk());
    clearIntervalSpy.mockClear();

    await oldClient.throttle.cleanup();
    await oldClient.throttle.cleanup();
    expect(disconnectSpy).toHaveBeenCalledTimes(5);
    expect(clearIntervalSpy).not.toHaveBeenCalled();

    await newClient.throttle.cleanup();
    expect(disconnectSpy).toHaveBeenCalledTimes(10);
    expect(clearIntervalSpy).toHaveBeenCalledTimes(5);
  });
});
