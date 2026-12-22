import { Global, Module, type DynamicModule } from "@nestjs/common";
import { GoogleAuth, OAuth2Client } from "google-auth-library";
import {
  AlwaysReadySqlController,
  CloudSqlAdminController,
  GcsGuestGateStorage,
  type GuestGateStorage,
  type ObjectStorage,
  type SqlInstanceController,
} from "@everlast-lm/cloud";
import { writeLogEntry } from "@everlast-lm/telemetry";
import {
  ACTIVITY_MARKER,
  GUEST_AUTH_HOOKS,
  GUEST_LOCK_LISTENER,
  GUEST_NOW,
  type ActivityMarker,
  type GuestAuthHooks,
  type GuestClock,
  type GuestLockListener,
} from "../auth/auth.guard.ts";
import { OBJECT_STORAGE } from "../cloud/tokens.ts";
import { ActiveGenerationsModule } from "../common/active-generations.ts";
import { API_CONFIG, type ApiConfig } from "../config/api-config.ts";
import { GuestController } from "./guest.controller.ts";
import { GuestQuotaService } from "./guest-quota.service.ts";
import { GuestService } from "./guest.service.ts";
import { IdleCheckController } from "./idle-check.controller.ts";
import { IdleCheckService } from "./idle-check.service.ts";
import { IdleOidcGuard } from "./idle-oidc.guard.ts";
import {
  GUEST_GATE_STORAGE,
  GUEST_QUOTA_GATE,
  GUEST_RUNTIME_DEPS,
  IDLE_OIDC_VERIFIER,
  IDLE_TASK_SCHEDULER,
  SQL_CONTROLLER,
  type GuestRuntimeDeps,
  type IdleOidcVerifier,
  type IdleTaskScheduler,
} from "./tokens.ts";
import { WakeService } from "./wake.service.ts";

/**
 * Guest Invitation, Wake/Idle & Per-Guest Quota Module (FR-GA-01..06, D31, CC-09).
 */

export interface GuestOverrides {
  sqlController?: SqlInstanceController | undefined;
  idleTaskScheduler?: IdleTaskScheduler | undefined;
  idleOidcVerifier?: IdleOidcVerifier | undefined;
  guestNow?: GuestClock | undefined;
}

function createCloudTasksIdleScheduler(
  config: ApiConfig,
  env: NodeJS.ProcessEnv = process.env,
): IdleTaskScheduler {
  if (!env.K_SERVICE || !config.publicBaseUrl || !config.cloudTasksInvokerSaEmail) {
    return { scheduleIdleCheck: () => Promise.resolve() };
  }
  const project = env.GCP_PROJECT_ID ?? env.GOOGLE_CLOUD_PROJECT;
  const location = env.CLOUD_TASKS_LOCATION ?? env.GCP_REGION ?? "europe-west4";
  const queue = env.CLOUD_TASKS_INGESTION_QUEUE;
  if (!project || !queue) {
    return { scheduleIdleCheck: () => Promise.resolve() };
  }
  const targetUrl = new URL("/internal/idle-check", config.publicBaseUrl).toString();
  const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] });
  return {
    async scheduleIdleCheck(delaySeconds: number) {
      const client = await auth.getClient();
      const scheduleTime = new Date(Date.now() + Math.max(10, delaySeconds) * 1000).toISOString();
      await client
        .request({
          url: `https://cloudtasks.googleapis.com/v2/projects/${project}/locations/${location}/queues/${queue}/tasks`,
          method: "POST",
          data: {
            task: {
              scheduleTime,
              httpRequest: {
                httpMethod: "POST",
                url: targetUrl,
                oidcToken: {
                  serviceAccountEmail: config.cloudTasksInvokerSaEmail,
                  audience: targetUrl,
                },
              },
            },
          },
        })
        .catch((err: unknown) => {
          const reason = err instanceof Error ? err.message : String(err);
          writeLogEntry("WARNING", `idle-check task schedule failed: ${reason}`);
        });
    },
  };
}

function createGoogleOidcVerifier(): IdleOidcVerifier {
  const oauth = new OAuth2Client();
  return {
    async verifyToken({ token, expectedAudience, expectedEmail }) {
      const ticket = await oauth.verifyIdToken({
        idToken: token,
        audience: expectedAudience,
      });
      const payload = ticket.getPayload();
      return payload?.email === expectedEmail && payload.email_verified === true;
    },
  };
}

@Global()
@Module({})
export class GuestModule {
  static register(overrides: GuestOverrides = {}): DynamicModule {
    const clock: GuestClock = overrides.guestNow ?? (() => new Date());
    return {
      module: GuestModule,
      imports: [ActiveGenerationsModule],
      controllers: [GuestController, IdleCheckController],
      providers: [
        { provide: GUEST_NOW, useValue: clock },
        {
          provide: GUEST_GATE_STORAGE,
          inject: [OBJECT_STORAGE],
          useFactory: (storage: ObjectStorage): GuestGateStorage =>
            new GcsGuestGateStorage(storage, { now: clock }),
        },
        {
          provide: SQL_CONTROLLER,
          inject: [API_CONFIG],
          useFactory: (config: ApiConfig): SqlInstanceController => {
            if (overrides.sqlController) return overrides.sqlController;
            if (config.guestAccessEnabled && config.cloudSqlInstanceName) {
              return new CloudSqlAdminController({
                projectId: config.projectId,
                instanceName: config.cloudSqlInstanceName,
              });
            }
            return new AlwaysReadySqlController();
          },
        },
        {
          provide: IDLE_TASK_SCHEDULER,
          inject: [API_CONFIG],
          useFactory: (config: ApiConfig): IdleTaskScheduler =>
            overrides.idleTaskScheduler ?? createCloudTasksIdleScheduler(config),
        },
        {
          provide: IDLE_OIDC_VERIFIER,
          useValue: overrides.idleOidcVerifier ?? createGoogleOidcVerifier(),
        },
        {
          provide: GUEST_RUNTIME_DEPS,
          inject: [GUEST_GATE_STORAGE, SQL_CONTROLLER, IDLE_TASK_SCHEDULER, GUEST_NOW],
          useFactory: (
            gateStorage: GuestGateStorage,
            sqlController: SqlInstanceController,
            idleScheduler: IdleTaskScheduler,
            now: GuestClock,
          ): GuestRuntimeDeps => ({ gateStorage, sqlController, idleScheduler, now }),
        },
        GuestQuotaService,
        { provide: GUEST_QUOTA_GATE, useExisting: GuestQuotaService },
        GuestService,
        WakeService,
        IdleOidcGuard,
        IdleCheckService,
        {
          provide: GUEST_LOCK_LISTENER,
          inject: [GuestService],
          useFactory:
            (guestService: GuestService): GuestLockListener =>
            (info) =>
              guestService.recordRevocationTombstone(info.guestUserId, info.codeHash),
        },
        {
          provide: ACTIVITY_MARKER,
          inject: [GUEST_GATE_STORAGE],
          useFactory:
            (gateStorage: GuestGateStorage): ActivityMarker =>
            () => {
              void gateStorage.touchActivity().catch(() => undefined);
            },
        },
        {
          provide: GUEST_AUTH_HOOKS,
          inject: [GUEST_LOCK_LISTENER, ACTIVITY_MARKER, GUEST_NOW],
          useFactory: (
            onGuestLocked: GuestLockListener,
            markActivity: ActivityMarker,
            guestNow: GuestClock,
          ): GuestAuthHooks => ({ onGuestLocked, markActivity, guestNow }),
        },
      ],
      exports: [
        GUEST_NOW,
        GUEST_GATE_STORAGE,
        SQL_CONTROLLER,
        IDLE_TASK_SCHEDULER,
        IDLE_OIDC_VERIFIER,
        GUEST_QUOTA_GATE,
        GUEST_RUNTIME_DEPS,
        GUEST_LOCK_LISTENER,
        ACTIVITY_MARKER,
        GUEST_AUTH_HOOKS,
        GuestQuotaService,
        GuestService,
        WakeService,
        IdleCheckService,
      ],
    };
  }
}
