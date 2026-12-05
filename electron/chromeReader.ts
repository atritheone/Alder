import { randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { atomicDocumentWrite } from "./documentFiles";

const operations = new Set(["hello", "voices", "start", "status", "audio", "stop"]);
const maxBody = 96 * 1024;
const leaseMs = 60_000;
const provider = /^[a-zA-Z0-9_.:-]{1,180}$/;
const chunkId = /^[a-z0-9-]{1,128}$/;
const clientId = /^[a-f0-9]{32}$/;
export const chromeReaderDirectory = (data: string) => path.join(data, "chrome-reader");

type Request = (method: string, endpoint: string, body?: unknown) => Promise<any>;
type Reading = { client: string; id?: string; touched: number };
type Timing = { text: string; sourceStart: number; sourceEnd: number; startSeconds: number; endSeconds: number };
type Chunk = { id: string; sourceStart: number; seconds: number; playbackEligible?: boolean; wordTimings?: Timing[] };

export async function startChromeReader(
  directory: string,
  request: Request,
  audioPart: (endpoint: string, offset: number) => Promise<{ audio: string; next: number | null }>,
) {
  const secret = Buffer.from(randomBytes(32).toString("hex"));
  let reading: Reading | undefined;
  let closed = false;
  const discard = async (id?: string) => {
    if (id) await request("DELETE", `/api/browser-speech/${id}`).catch(() => {});
  };
  const stop = async (target: Reading) => {
    if (reading === target) reading = undefined;
    await discard(target.id);
  };
  async function dispatch(client: string, data: Record<string, unknown>) {
    if (closed) throw new Error("Alder is closing.");
    if (data.op === "hello") return { protocol: 1, platform: process.platform };
    if (data.op === "voices") {
      const { voices } = await request("GET", "/api/speech/voices");
      return voices.filter((voice: { available?: boolean }) => voice.available !== false)
        .map(({ id, name, kind, system, culture }: Record<string, unknown>) => ({ id, name, kind, system, culture }));
    }
    if (data.op === "start") {
      if (typeof data.voiceId !== "string" || !provider.test(data.voiceId) ||
          typeof data.text !== "string" || !data.text.trim() || Array.from(data.text).length > 16000)
        throw new Error("Choose a voice and a passage of up to 16,000 characters.");
      const previous = reading;
      const next: Reading = { client, touched: Date.now() };
      reading = next;
      try {
        if (previous) await discard(previous.id);
        if (reading !== next) throw new Error("This reading was replaced.");
        const job = await request("POST", "/api/browser-speech", { text: data.text, voiceId: data.voiceId });
        next.id = job.id;
        if (reading !== next) {
          await discard(next.id);
          throw new Error("This reading was replaced.");
        }
        return { reading: next.id };
      } catch (error) {
        if (reading === next) reading = undefined;
        throw error;
      }
    }
    if (data.op === "stop") {
      if (reading?.client === client && (!data.reading || reading.id === data.reading))
        await stop(reading);
      return {};
    }
    const current = reading;
    if (!current || !current.id || current.client !== client || current.id !== data.reading)
      throw new Error("The reading session ended. Choose a passage to start again.");
    current.touched = Date.now();
    const endpoint = `/api/speech/jobs/${current.id}`;
    if (data.op === "audio") {
      if (typeof data.chunk !== "string" || !chunkId.test(data.chunk) ||
          typeof data.offset !== "number" || !Number.isSafeInteger(data.offset) ||
          data.offset < 0 || data.offset > 32 * 1024 * 1024)
        throw new Error("Invalid audio section.");
      return audioPart(`${endpoint}/chunks/${data.chunk}`, data.offset);
    }
    const { index, playingIndex, speed, mode } = data;
    if (typeof index !== "number" || !Number.isSafeInteger(index) || index < 0 ||
        typeof playingIndex !== "number" || !Number.isSafeInteger(playingIndex) || playingIndex < 0 ||
        typeof speed !== "number" || speed < 0.25 || speed > 3 ||
        (mode !== "playing" && mode !== "paused" && mode !== "buffering"))
      throw new Error("Invalid playback state.");
    const job = await request("GET", endpoint);
    if (reading !== current) throw new Error("This reading was replaced.");
    const chunks = job.chunks as Chunk[];
    if (["failed", "interrupted", "cancelled", "cancelling", "needs_review"].includes(job.status))
      throw new Error(job.error || job.message || "Alder could not read this passage.");
    if (playingIndex < chunks.length && job.status !== "ready")
      await request("POST", endpoint + "/demand", { index: playingIndex, speed, mode });
    let buffered = 0;
    for (const chunk of chunks.slice(index)) {
      if (!chunk.playbackEligible) break;
      buffered += chunk.seconds;
    }
    const chunk = chunks[index];
    return {
      done: !chunk && job.status === "ready",
      complete: job.status === "ready",
      buffered,
      pause: job.settings.pauseSeconds,
      chunk: chunk?.playbackEligible ? {
        id: chunk.id, sourceStart: chunk.sourceStart, seconds: chunk.seconds,
        timings: chunk.wordTimings || [],
      } : null,
    };
  }

  const server = createServer({ requestTimeout: 15_000 }, async (incoming, response) => {
    response.setHeader("Content-Type", "application/json");
    response.setHeader("Cache-Control", "no-store");
    const authorization = Buffer.from(incoming.headers.authorization || "");
    if (incoming.url !== "/reader" || incoming.method !== "POST" || incoming.headers.origin ||
        authorization.length !== secret.length || !timingSafeEqual(authorization, secret)) {
      response.writeHead(403).end("{}");
      incoming.resume();
      return;
    }
    const length = Number(incoming.headers["content-length"]);
    if (!Number.isSafeInteger(length) || length < 1 || length > maxBody) {
      response.writeHead(413).end("{}");
      incoming.resume();
      return;
    }
    try {
      const pieces: Buffer[] = [];
      for await (const bytes of incoming) pieces.push(bytes);
      const { client, data } = JSON.parse(Buffer.concat(pieces).toString("utf8"));
      if (typeof client !== "string" || !clientId.test(client) || !data ||
          typeof data.op !== "string" || !operations.has(data.op))
        throw new Error("Invalid reader message.");
      response.end(JSON.stringify({ result: await dispatch(client, data) }));
    } catch (error) {
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : "Alder could not complete the request." }));
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  const descriptor = path.join(directory, "connection.json");
  try {
    if (!address || typeof address === "string") throw new Error("Chrome reader could not start.");
    await atomicDocumentWrite(descriptor, Buffer.from(JSON.stringify({
      port: address.port, token: secret.toString(),
    })), 0o600);
  } catch (error) {
    server.close();
    throw error;
  }
  const expire = setInterval(() => {
    if (reading && Date.now() - reading.touched > leaseMs) void stop(reading);
  }, 10_000);
  expire.unref();
  return async () => {
    closed = true;
    clearInterval(expire);
    server.close();
    server.closeAllConnections();
    if (reading) await stop(reading);
    await fs.rm(descriptor, { force: true });
  };
}
