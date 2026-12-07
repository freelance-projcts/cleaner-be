import { spawn, spawnSync, ChildProcess } from "child_process";
import { setTimeout as delay } from "timers/promises";

const PORT = process.env.TEST_PORT ?? "4173";
export const BASE_URL = `http://localhost:${PORT}`;

export const SUPER_ADMIN_EMAIL = (process.env.SEED_SUPER_ADMIN_EMAIL ?? "superadmin@cleaner.test").toLowerCase();
export const SUPER_ADMIN_PASSWORD = process.env.SEED_SUPER_ADMIN_PASSWORD ?? "SuperAdmin@12345";

let server: ChildProcess | null = null;

async function isServerUp(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE_URL}/api/health`);
    return res.ok;
  } catch {
    return false;
  }
}

/** Start `next dev` on TEST_PORT (or reuse one that's already running there). */
export async function startServer(): Promise<void> {
  if (server || (await isServerUp())) return;

  server = spawn("npx", ["next", "dev", "-p", PORT], {
    cwd: process.cwd(),
    stdio: "pipe",
    shell: true,
    env: { ...process.env },
  });

  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Timed out waiting for dev server to start")), 60000);
    server!.stdout?.on("data", (chunk: Buffer) => {
      if (chunk.toString().includes("Ready")) {
        clearTimeout(timeout);
        resolve();
      }
    });
    server!.on("error", reject);
  });

  // Give route compilation a brief head start.
  await delay(500);
}

export async function stopServer(): Promise<void> {
  if (!server) return;
  // With shell: true the child is the shell, not next itself - kill the whole tree.
  if (process.platform === "win32" && server.pid) {
    spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    server.kill();
  }
  server = null;
}

/** A minimal cookie-jar-aware fetch client for exercising the API as a browser would. */
export class TestClient {
  private cookies = new Map<string, string>();
  /** When set, sent as `Authorization: Bearer <token>` (for non-cookie clients). */
  bearer: string | null = null;

  private cookieHeader(): string {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  private captureCookies(res: Response) {
    const setCookie = res.headers.get("set-cookie");
    if (!setCookie) return;
    const [pair] = setCookie.split(";");
    const [name, value] = pair.split("=");
    if (value === "") {
      this.cookies.delete(name);
    } else {
      this.cookies.set(name, value);
    }
  }

  clearCookies() {
    this.cookies.clear();
  }

  async request(path: string, init: RequestInit = {}): Promise<Response> {
    const res = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: {
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(this.bearer ? { Authorization: `Bearer ${this.bearer}` } : {}),
        ...init.headers,
        Cookie: this.cookieHeader(),
      },
      redirect: "manual",
    });
    this.captureCookies(res);
    return res;
  }

  private send(method: string, path: string, body?: unknown) {
    return this.request(path, { method, body: body !== undefined ? JSON.stringify(body) : undefined });
  }

  get(path: string) {
    return this.request(path, { method: "GET" });
  }
  post(path: string, body?: unknown) {
    return this.send("POST", path, body);
  }
  put(path: string, body?: unknown) {
    return this.send("PUT", path, body);
  }
  patch(path: string, body?: unknown) {
    return this.send("PATCH", path, body);
  }
  delete(path: string) {
    return this.request(path, { method: "DELETE" });
  }

  async login(email: string, password: string): Promise<Response> {
    return this.post("/api/auth/login", { email, password });
  }
}

export async function superAdminClient(): Promise<TestClient> {
  const client = new TestClient();
  const res = await client.login(SUPER_ADMIN_EMAIL, SUPER_ADMIN_PASSWORD);
  if (res.status !== 200) {
    throw new Error(`Super admin login failed (${res.status}) - is the database migrated and seeded?`);
  }
  return client;
}

export function unique(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
}

export function uniqueEmail(prefix: string): string {
  return `${unique(prefix)}@cleanertest.local`.toLowerCase();
}

/** A random, valid new-format (12 digit) NIC. */
export function uniqueNic(): string {
  return String(Date.now()).slice(-8) + String(Math.floor(Math.random() * 10000)).padStart(4, "0");
}

export const TEST_PASSWORD = "Password123";

/** Create a role with exactly `permissionKeys` and a user holding it; returns a signed-in client for that user. */
export async function createUserWithPermissions(
  admin: TestClient,
  permissionKeys: string[]
): Promise<{ client: TestClient; userId: string; roleId: string; email: string }> {
  const code = unique("ROLE").toUpperCase().replace(/-/g, "_");
  const roleRes = await admin.post("/api/roles", { code, name: code, permissionKeys });
  if (roleRes.status !== 201) throw new Error(`role create failed: ${roleRes.status} ${await roleRes.text()}`);
  const { role } = await roleRes.json();

  const email = uniqueEmail("user");
  const userRes = await admin.post("/api/users", { name: "Test User", email, password: TEST_PASSWORD, roleId: role.id });
  if (userRes.status !== 201) throw new Error(`user create failed: ${userRes.status} ${await userRes.text()}`);
  const { user } = await userRes.json();

  const client = new TestClient();
  const loginRes = await client.login(email, TEST_PASSWORD);
  if (loginRes.status !== 200) throw new Error(`login failed: ${loginRes.status}`);
  return { client, userId: user.id, roleId: role.id, email };
}
