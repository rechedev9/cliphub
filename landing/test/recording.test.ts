import { test } from "node:test";
import assert from "node:assert/strict";
import { startRecording } from "../lib/short-render.ts";

test("the recorder discards partial data when playback stops early and releases the stream", (t) => {
  let released = 0;
  let result: Blob | undefined;
  class Recorder {
    ondataavailable?: (event: { data: Blob }) => void;
    onstop?: () => void;
    state = "inactive";
    start() { this.state = "recording"; }
    stop() {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob(["data"]) });
      this.onstop?.();
    }
  }
  const canvas = { captureStream: () => ({ getTracks: () => [{ stop: () => released++ }] }) };
  const old = Object.getOwnPropertyDescriptor(globalThis, "MediaRecorder");
  Object.defineProperty(globalThis, "MediaRecorder", { configurable: true, value: Recorder });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, "MediaRecorder", old);
    else Reflect.deleteProperty(globalThis, "MediaRecorder");
  });
  const done = (file?: Blob) => { result = file; };
  const capture = () => startRecording({ canvas: canvas as unknown as HTMLCanvasElement, type: "video/webm", done });
  capture()(false);
  assert.equal(result, undefined);
  capture()(true);
  assert.equal(released, 2);
  assert.ok(result);
});
