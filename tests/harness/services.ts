/**
 * Local stand-ins for Firecrawl, Daytona, Sentry and Anthropic. They speak the same
 * HTTP as the real services, so the real SDKs and the whole pipeline run against
 * them without keys. They check Anneal's code. They do not check the services.
 *
 * "Sandbox" commands run on this machine, so use this only in a container.
 */
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { nextFix, nextRewrite } from "./fixes";
import { makeRepo } from "./repo";

export interface HarnessLog {
  sandboxesCreated: string[];
  sandboxesDeleted: string[];
  snapshotsBuilt: number;
  sentryEvents: number;
  llmCalls: number;
}

type Json = Record<string, unknown>;
const HOME = "/opt/anneal";

/**
 * Evolution runs several machines at once. Each gets its own view of /opt/anneal and its own localhost,
 * as separate machines would. Audits keep using the real ones, because they open pages on the internet.
 */
class Machine {
  readonly root = mkdtempSync(join(tmpdir(), "anneal-machine-"));
  private readonly keeper: ChildProcess;
  constructor() {
    symlinkSync(resolve("node_modules"), `${this.root}/node_modules`);
    mkdirSync(HOME, { recursive: true });
    const up = `import fcntl,socket,struct;s=socket.socket();fcntl.ioctl(s,0x8914,struct.pack("16sH22x",b"lo",0x41))`;
    this.keeper = spawn(
      "unshare",
      [
        "-mn",
        "bash",
        "-c",
        `mount --bind ${this.root} ${HOME} && python3 -c '${up}' && touch ${HOME}/ready && exec sleep 7200`,
      ],
      { stdio: "ignore" },
    );
  }
  /** Turns a command into one that runs inside. */
  async wrap(command: string): Promise<[string, string[]]> {
    for (let i = 0; i < 100 && !existsSync(`${this.root}/ready`); i++)
      await new Promise((done) => setTimeout(done, 50));
    return ["nsenter", ["-t", String(this.keeper.pid), "-m", "-n", "sh", "-c", `cd ${HOME} && ${command}`]];
  }
  path(inside: string): string {
    return inside.startsWith(`${HOME}/`) ? this.root + inside.slice(HOME.length) : inside;
  }
  destroy(): void {
    this.keeper.kill("SIGKILL");
    rmSync(this.root, { recursive: true, force: true });
  }
}

interface Handler {
  method: string;
  path: RegExp;
  run(match: string[], body: Buffer, request: http.IncomingMessage, response: http.ServerResponse): unknown;
}

export async function startServices(
  port: number,
  pages: readonly string[],
): Promise<{ log: HarnessLog; close(): void }> {
  const base = `http://127.0.0.1:${port}`;
  const log: HarnessLog = {
    sandboxesCreated: [],
    sandboxesDeleted: [],
    snapshotsBuilt: 0,
    sentryEvents: 0,
    llmCalls: 0,
  };
  const json = (body: Buffer) => JSON.parse(body.toString("utf8") || "{}") as Json;

  // Firecrawl
  const document = (url: string) => ({
    links: pages.map((path) => new URL(path, url).href),
    json: {
      title: `Title of ${new URL(url).pathname}`,
      links: [new URL("/login", url).href],
      forms: url.endsWith("/login") ? [{ purpose: "sign in" }] : [],
    },
    metadata: { title: `Title of ${new URL(url).pathname}`, sourceURL: url, statusCode: 200 },
  });
  const jobs = new Map<string, string[]>();
  const firecrawl: Handler[] = [
    {
      method: "POST",
      path: /^\/firecrawl\/v2\/map$/,
      run: (_m, body) => ({
        success: true,
        links: pages.map((path) => ({ url: new URL(path, json(body).url as string).href })),
      }),
    },
    {
      method: "POST",
      path: /^\/firecrawl\/v2\/scrape$/,
      run: (_m, body) => ({ success: true, data: document(json(body).url as string) }),
    },
    {
      method: "POST",
      path: /^\/firecrawl\/v2\/batch\/scrape$/,
      run: (_m, body) => {
        const id = randomUUID();
        jobs.set(id, json(body).urls as string[]);
        return { success: true, id, url: `${base}/firecrawl/v2/batch/scrape/${id}` };
      },
    },
    {
      method: "GET",
      path: /^\/firecrawl\/v2\/batch\/scrape\/([\w-]+)$/,
      run: ([, id]) => {
        const urls = jobs.get(id!) ?? [];
        return {
          success: true,
          status: "completed",
          completed: urls.length,
          total: urls.length,
          creditsUsed: urls.length,
          expiresAt: new Date().toISOString(),
          next: null,
          data: urls.map(document),
        };
      },
    },
  ];

  // Sentry
  const issues = new Map<string, { id: string; title: string; auditIds: Set<string> }>();
  const events = new Map<string, { issue: string; polls: number }>();
  const sentry: Handler[] = [
    {
      method: "POST",
      path: /^\/api\/1\/envelope\/$/,
      run: (_m, body, request) => {
        const text = (request.headers["content-encoding"] === "gzip" ? gunzipSync(body) : body).toString("utf8");
        for (const line of text.split("\n")) {
          const item = line.startsWith("{") ? (JSON.parse(line) as Json) : {};
          const tags = item.tags as Record<string, string> | undefined;
          if (!item.event_id || !tags?.audit_id) continue;
          log.sentryEvents++;
          const key = createHash("md5").update(JSON.stringify(item.fingerprint)).digest("hex");
          const exception = (item.exception as { values: { type: string; value: string }[] }).values[0]!;
          const issue = issues.get(key) ?? {
            id: String(4000 + issues.size),
            title: `${exception.type}: ${exception.value}`,
            auditIds: new Set(),
          };
          issue.auditIds.add(tags.audit_id);
          issues.set(key, issue);
          events.set(item.event_id as string, { issue: issue.id, polls: 0 });
        }
        return {};
      },
    },
    {
      method: "GET",
      path: /^\/api\/0\/organizations\/[\w-]+\/eventids\/(\w+)\/$/,
      run: ([, id]) => {
        const event = events.get(id!);
        // Real Sentry needs a moment before an event has a group.
        return event && event.polls++ > 0 ? { groupId: event.issue, eventId: id } : null;
      },
    },
    {
      method: "GET",
      path: /^\/api\/0\/organizations\/[\w-]+\/issues\/$/,
      run: (_m, _b, request) => {
        const query = new URL(request.url!, base).searchParams.get("query") ?? "";
        const auditId = /audit_id:(\w+)/.exec(query)?.[1];
        return [...issues.values()]
          .filter((issue) => auditId && issue.auditIds.has(auditId))
          .map(({ id, title }) => ({ id, title, permalink: `https://sentry.example/issues/${id}/`, count: "1" }));
      },
    },
  ];

  // Daytona
  const snapshots = new Map<string, Json>();
  const sandboxes = new Map<string, Json>();
  const env = { ...process.env, PLAYWRIGHT_TRACE: "off" };
  const toolbox = (path: string) => new RegExp(`^/daytona/toolbox/([\\w-]+)${path}$`);
  const machines = new Map<string, Machine>();
  const shell = async (id: string, command: string): Promise<[string, string[]]> =>
    (await machines.get(id)?.wrap(command)) ?? ["sh", ["-c", command]];
  const real = (id: string, path: string) => machines.get(id)?.path(path) ?? path;
  const daytona: Handler[] = [
    { method: "GET", path: /^\/daytona\/api\/snapshots\/([\w.-]+)$/, run: ([, name]) => snapshots.get(name!) ?? null },
    {
      method: "POST",
      path: /^\/daytona\/api\/snapshots$/,
      run: (_m, body) => {
        const { name, buildInfo } = json(body) as { name: string; buildInfo?: { dockerfileContent: string } };
        if (!buildInfo?.dockerfileContent.includes("mcr.microsoft.com/playwright"))
          throw new Error("unexpected snapshot");
        const snapshot = { id: randomUUID(), name, state: "active" };
        snapshots.set(name, snapshot);
        log.snapshotsBuilt++;
        return snapshot;
      },
    },
    {
      method: "POST",
      path: /^\/daytona\/api\/sandbox$/,
      run: (_m, body) => {
        const { snapshot, labels } = json(body);
        if (!snapshots.has(snapshot as string)) return null;
        const id = randomUUID();
        if ("run" in (labels as Json)) machines.set(id, new Machine());
        else {
          rmSync(HOME, { recursive: true, force: true });
          mkdirSync(HOME, { recursive: true });
          symlinkSync(resolve("node_modules"), `${HOME}/node_modules`);
        }
        const sandbox = {
          id,
          state: "started",
          labels,
          toolboxProxyUrl: `${base}/daytona/toolbox`,
          cpu: 2,
          memory: 4,
          disk: 8,
        };
        sandboxes.set(id, sandbox);
        log.sandboxesCreated.push(id);
        return sandbox;
      },
    },
    { method: "GET", path: /^\/daytona\/api\/sandbox\/([\w-]+)$/, run: ([, id]) => sandboxes.get(id!) ?? null },
    {
      method: "DELETE",
      path: /^\/daytona\/api\/sandbox\/([\w-]+)$/,
      run: ([, id]) => {
        const sandbox = sandboxes.get(id!);
        if (!sandbox) return null;
        sandboxes.delete(id!);
        log.sandboxesDeleted.push(id!);
        const pid = real(id!, `${HOME}/run/app.pid`);
        if (existsSync(pid)) {
          try {
            process.kill(-Number(readFileSync(pid, "utf8")), "SIGKILL");
          } catch {
            // It had already stopped.
          }
        }
        machines.get(id!)?.destroy();
        machines.delete(id!);
        return { ...sandbox, state: "destroyed" };
      },
    },
    {
      method: "POST",
      path: toolbox("/process/execute"),
      run: async ([, id], body) => {
        const { command, timeout } = json(body) as { command: string; timeout?: number };
        const [program, args] = await shell(id!, command);
        return await new Promise((done) => {
          execFile(
            program,
            args,
            { cwd: HOME, env, timeout: (timeout ?? 60) * 1000, maxBuffer: 1e8 },
            (error, stdout, stderr) => {
              done({
                exitCode: error ? (typeof error.code === "number" ? error.code : 1) : 0,
                result: stdout + stderr,
              });
            },
          );
        });
      },
    },
    { method: "POST", path: toolbox("/process/session"), run: () => ({}) },
    { method: "DELETE", path: toolbox("/process/session/[\\w-]+"), run: () => ({}) },
    {
      method: "POST",
      path: toolbox("/process/session/[\\w-]+/exec"),
      run: async ([, id], body) => {
        const [program, args] = await shell(id!, json(body).command as string);
        spawn(program, args, { cwd: HOME, env, stdio: "ignore", detached: true }).unref();
        return { cmdId: randomUUID() };
      },
    },
    {
      method: "POST",
      path: toolbox("/files/(?:bulk-upload|upload-v2|upload)"),
      run: async ([, id], body, request) => {
        const form = await new Response(new Uint8Array(body), {
          headers: { "content-type": request.headers["content-type"]! },
        }).formData();
        for (const [name, value] of form) {
          if (typeof value === "string") continue;
          const path = real(
            id!,
            (form.get(name.replace(/file$/, "path")) as string | null) ??
              new URL(request.url!, base).searchParams.get("path") ??
              value.name,
          );
          mkdirSync(dirname(path), { recursive: true });
          writeFileSync(path, Buffer.from(await value.arrayBuffer()));
        }
        return {};
      },
    },
    {
      method: "POST",
      path: toolbox("/files/bulk-download"),
      run: ([, id], body, _request, response) => {
        const boundary = `b${randomUUID()}`;
        const parts: Buffer[] = [];
        for (const path of json(body).paths as string[]) {
          const exists = existsSync(real(id!, path));
          const content = exists ? readFileSync(real(id!, path)) : Buffer.from("no such file");
          parts.push(
            Buffer.from(
              `--${boundary}\r\nContent-Disposition: form-data; name="${exists ? "file" : "error"}"; filename="${path}"\r\nContent-Type: application/octet-stream\r\nContent-Length: ${content.length}\r\n\r\n`,
            ),
            content,
            Buffer.from("\r\n"),
          );
        }
        response.writeHead(200, { "content-type": `multipart/form-data; boundary=${boundary}` });
        response.end(Buffer.concat([...parts, Buffer.from(`--${boundary}--\r\n`)]));
        return undefined;
      },
    },
    {
      method: "POST",
      path: toolbox("/git/clone"),
      run: async ([, id], body) => {
        const { url, path } = json(body) as { url: string; path: string };
        if (!url.startsWith("https://github.com/anneal-fixture/")) return null;
        const source = await makeRepo(
          url
            .split("/")
            .pop()!
            .replace(/\.git$/, ""),
        );
        cpSync(source, real(id!, path), { recursive: true });
        rmSync(source, { recursive: true });
        return {};
      },
    },
  ];

  // Anthropic
  const anthropic: Handler[] = [
    {
      method: "POST",
      path: /^\/anthropic\/v1\/messages/,
      run: (_m, body, _request, response) => {
        log.llmCalls++;
        const { messages, output_config, stream, fallbacks } = json(body) as {
          messages: { role: string; content: unknown }[];
          output_config?: { format?: { type: string; schema?: { properties?: Json } } };
          stream?: boolean;
          fallbacks?: string;
        };
        if (!stream || fallbacks !== "default" || output_config?.format?.type !== "json_schema")
          throw new Error("unexpected request shape");
        const rewriting = "title" in (output_config.format.schema?.properties ?? {});
        const fix = (rewriting ? nextRewrite : nextFix)(
          JSON.stringify(messages[0]!.content),
          messages.filter((m) => m.role === "assistant").length,
        );
        response.writeHead(200, { "content-type": "text/event-stream" });
        const send = (event: Json) =>
          response.write(`event: ${event.type as string}\ndata: ${JSON.stringify(event)}\n\n`);
        send({
          type: "message_start",
          message: {
            id: "msg_1",
            type: "message",
            role: "assistant",
            model: "stub",
            content: [],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 4000, output_tokens: 1 },
          },
        });
        if (fix) {
          send({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
          send({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: JSON.stringify(fix) } });
          send({ type: "content_block_stop", index: 0 });
        }
        send({
          type: "message_delta",
          delta: { stop_reason: fix ? "end_turn" : "refusal", stop_sequence: null },
          usage: { output_tokens: 600 },
        });
        send({ type: "message_stop" });
        response.end();
        return undefined;
      },
    },
  ];

  const handlers = [...firecrawl, ...sentry, ...daytona, ...anthropic];
  const server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      void (async () => {
        const { pathname } = new URL(request.url!, base);
        const handler = handlers.find((h) => h.method === request.method && h.path.test(pathname));
        try {
          if (!handler) throw new Error("no such endpoint in the harness");
          const result = await handler.run([...handler.path.exec(pathname)!], Buffer.concat(chunks), request, response);
          if (result === undefined) return;
          response.writeHead(result === null ? 404 : 200, { "content-type": "application/json" });
          response.end(JSON.stringify(result ?? { message: "not found", statusCode: 404 }));
        } catch (error) {
          console.error(`harness: ${request.method} ${pathname}:`, error);
          response
            .writeHead(500, { "content-type": "application/json" })
            .end(JSON.stringify({ message: String(error) }));
        }
      })();
    });
  });
  await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
  return {
    log,
    close: () => {
      for (const machine of machines.values()) machine.destroy();
      server.close();
    },
  };
}
