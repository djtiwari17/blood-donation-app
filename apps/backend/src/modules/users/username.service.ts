import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { generateUniqueUsername, normalizeUsername } from './username.util';

@Injectable()
export class UsernameService {
  private readonly logger = new Logger(UsernameService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Is this username already claimed by ANY row, including soft-deleted users?
   *
   * Deliberately a raw query. PrismaService installs a soft-delete middleware
   * that rewrites findUnique/findFirst/findMany on User to add
   * `deletedAt: null`. Going through the Prisma client would therefore report
   * a username held by a soft-deleted user as free, and the insert would then
   * blow up on the users_username_key unique index. The index covers every
   * row, so the check has to as well.
   */
  async isTaken(candidate: string): Promise<boolean> {
    const value = normalizeUsername(candidate);
    if (!value) return false;

    const rows = await this.prisma.$queryRaw<{ taken: boolean }[]>`
      SELECT EXISTS(
        SELECT 1 FROM users WHERE "username" = ${value}
      ) AS "taken"
    `;
    return rows[0]?.taken === true;
  }

  /**
   * Auto-assign a username at registration.
   *
   * Returns null instead of throwing if generation fails. A username is a
   * nice-to-have; the DLT/OTP registration flow is not allowed to fail over
   * one. A null here just means the app prompts the user to pick one, which is
   * the same path every backfilled user already takes.
   */
  async generateForName(name: string): Promise<string | null> {
    try {
      return await generateUniqueUsername(name, (candidate) => this.isTaken(candidate));
    } catch (error) {
      this.logger.warn(
        `Username auto-generation failed for "${name}": ${(error as Error).message}. `
        + 'Continuing without one; the user will be prompted to choose.',
      );
      return null;
    }
  }
}
