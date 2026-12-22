import type { DynamicModule, OnApplicationShutdown } from "@nestjs/common";
import { createObjectStorage, GcsGuestGateStorage } from "@everlast-lm/cloud";
import {
  createPool,
  listGuestAccounts,
  lockGuestAccount,
  provisionGuestInvitation,
  runMigrations,
} from "@everlast-lm/db";
import { GuestAdminService } from "./guest-admin.service.ts";

/** Composition root and PostgreSQL pool lifecycle for the local owner process (D32, CC-09). */
export class GuestAdminModule implements OnApplicationShutdown {
  private readonly pool = createPool();

  async migrate(): Promise<void> {
    await runMigrations(this.pool);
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
