import type { DynamicModule, OnApplicationShutdown } from "@nestjs/common";
import { createObjectStorage, GcsGuestGateStorage } from "@everlast-lm/cloud";
import {
  createPool,
  getPendingMigrations,
  listGuestAccounts,
  lockGuestAccount,
  provisionGuestInvitation,
} from "@everlast-lm/db";
import { GuestAdminService } from "./guest-admin.service.ts";

/** Composition root and PostgreSQL pool lifecycle for the local owner process (D32, CC-09). */
export class GuestAdminModule implements OnApplicationShutdown {
  private readonly pool = createPool();

  /** The CLI never changes the schema; an outdated database is an error (D32). */
  async assertSchemaCurrent(): Promise<void> {
    const pending = await getPendingMigrations(this.pool);
    if (pending.length > 0) {
      throw new Error(
        `The database has pending migrations: ${pending.join(", ")}. guest-admin never applies migrations. No command was run.`,
      );
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
  static register(): DynamicModule {
    return {
      module: GuestAdminModule,
      providers: [
        {
          provide: GuestAdminService,
          inject: [GuestAdminModule],
          useFactory: ({ pool }: GuestAdminModule): GuestAdminService =>
            new GuestAdminService(
              {
                provision: (input) => provisionGuestInvitation(pool, input),
                list: (status) => listGuestAccounts(pool, status),
                revoke: (guestUserId) => lockGuestAccount(pool, guestUserId, { reason: "revoked" }),
              },
              () => new GcsGuestGateStorage(createObjectStorage()),
            ),
        },
      ],
    };
  }
}
