import { GoogleAuth } from "google-auth-library";

/**
 * Cloud SQL lifecycle controller port & adapter (FR-GA-04, D4, D31).
 * Uses keyless ADC against the already-enabled `sqladmin.googleapis.com` v1 REST API.
 */

export type SqlEnvironmentState = "paused" | "starting" | "ready";

export interface SqlInstanceController {
  getState: () => Promise<SqlEnvironmentState>;
  ensureStarted: () => Promise<"starting" | "ready">;
  pause: () => Promise<void>;
}

interface SqlInstanceResource {
  state?: string | undefined;
  settings?: {
    activationPolicy?: string | undefined;
  };
}

export type SqlAdminRequester = (req: {
  url: string;
  method: "GET" | "PATCH";
  data?: unknown;
}) => Promise<SqlInstanceResource>;

function classifySqlResource(res: SqlInstanceResource): SqlEnvironmentState {
  const policy = res.settings?.activationPolicy;
  if (policy === "NEVER") return "paused";
  if (policy === "ALWAYS" && res.state === "RUNNABLE") return "ready";
  return "starting";
}

export class CloudSqlAdminController implements SqlInstanceController {
  private readonly url: string;
  private readonly send: SqlAdminRequester;
  private inflightStart: Promise<"starting" | "ready"> | null = null;

  constructor(options: {
    projectId: string;
    instanceName: string;
    request?: SqlAdminRequester | undefined;
  }) {
    this.url = `https://sqladmin.googleapis.com/v1/projects/${encodeURIComponent(options.projectId)}/instances/${encodeURIComponent(options.instanceName)}`;
    if (options.request) {
      this.send = options.request;
    } else {
      const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/sqlservice.admin"] });
      this.send = async (req) => {
        const client = await auth.getClient();
        const response = await client.request<SqlInstanceResource>({
          url: req.url,
          method: req.method,
          ...(req.data === undefined ? {} : { data: req.data }),
        });
        return response.data;
      };
    }
  }

  async getState(): Promise<SqlEnvironmentState> {
    const resource = await this.send({ url: this.url, method: "GET" });
    return classifySqlResource(resource);
  }

  async ensureStarted(): Promise<"starting" | "ready"> {
    this.inflightStart ??= (async () => {
      const current = await this.getState();
      if (current === "ready") return "ready";
      if (current === "starting") return "starting";
      await this.send({
        url: this.url,
        method: "PATCH",
        data: { settings: { activationPolicy: "ALWAYS" } },
      });
      return "starting";
    })().finally(() => {
      this.inflightStart = null;
    });
    return this.inflightStart;
  }

  async pause(): Promise<void> {
    const current = await this.getState();
    if (current === "paused") return;
    await this.send({
      url: this.url,
      method: "PATCH",
      data: { settings: { activationPolicy: "NEVER" } },
    });
  }
}

/** Local / non-Cloud-SQL no-op controller reporting the database always ready. */
export class AlwaysReadySqlController implements SqlInstanceController {
  getState(): Promise<SqlEnvironmentState> {
    return Promise.resolve("ready");
  }
  ensureStarted(): Promise<"starting" | "ready"> {
    return Promise.resolve("ready");
  }
  pause(): Promise<void> {
    return Promise.resolve();
  }
}
