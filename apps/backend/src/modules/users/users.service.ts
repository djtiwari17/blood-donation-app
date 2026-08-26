import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Gender, Prisma, VerifStatus } from '@prisma/client';
import { PrismaClientKnownRequestError } from '@prisma/client/runtime/library';
import { PrismaService } from '../../database/prisma.service';
import { UpdateUserDto } from './dto/update-user.dto';
import { UsernameService } from './username.service';
import {
  normalizeUsername,
  validateUsername,
  USERNAME_EDIT_COOLDOWN_DAYS,
  USERNAME_MAX_LENGTH,
} from './username.util';
import { computeAvailability } from '../../common/availability.util';

/** Hard cap on search results — enumeration/scraping guard, not a page size. */
const SEARCH_RESULT_LIMIT = 10;

/**
 * Shortest query that is allowed to hit the database. Two characters keeps the
 * field behaving like a filter while still stopping a single letter from
 * dumping a slice of the directory.
 */
const SEARCH_MIN_LENGTH = 2;

/**
 * Fields a stranger is allowed to see. No phone (the app has never exposed raw
 * numbers outside an ACCEPTED match — M-03), no coordinates, only the
 * city/area text the user already shows on their public profile.
 */
const PUBLIC_USER_SELECT = {
  id: true,
  username: true,
  name: true,
  bloodGroup: true,
  city: true,
  area: true,
  verifStatus: true,
  donorProfile: {
    select: { isAvailable: true, lastDonationDate: true },
  },
} satisfies Prisma.UserSelect;

type PublicUserRow = Prisma.UserGetPayload<{ select: typeof PUBLIC_USER_SELECT }>;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly username: UsernameService,
  ) {}

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { donorProfile: true },
    });
    if (!user || user.deletedAt) throw new NotFoundException('User not found');
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { deletedAt, ...safe } = user;
    // Additive: existing fields are untouched, callers that ignore this are fine.
    return { ...safe, availability: computeAvailability(user.donorProfile) };
  }

  async updateMe(userId: string, dto: UpdateUserDto) {
    const data: Record<string, unknown> = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.city !== undefined) data.city = dto.city;
    if (dto.area !== undefined) data.area = dto.area;
    if (dto.fcmToken !== undefined) data.fcmToken = dto.fcmToken;
    if (dto.gender !== undefined) data.gender = dto.gender as Gender;
    if (dto.dateOfBirth !== undefined) data.dateOfBirth = new Date(dto.dateOfBirth);

    const updated = await this.prisma.user.update({ where: { id: userId }, data });
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { deletedAt, ...safe } = updated;
    return safe;
  }

  // ── Username ───────────────────────────────────────────────────────────────

  /**
   * Live availability check for the onboarding/settings field.
   *
   * Returns a reason rather than throwing so the UI can render inline feedback
   * while the user is still typing.
   */
  async checkUsernameAvailable(raw: string) {
    const value = normalizeUsername(raw);
    const validation = validateUsername(value);

    if (!validation.valid) {
      return { username: value, available: false, reason: validation.error };
    }

    const taken = await this.username.isTaken(value);
    return {
      username: value,
      available: !taken,
      reason: taken ? 'This username is already taken' : null,
    };
  }

  /**
   * Set or change the caller's username.
   *
   * Rate limited to one change per USERNAME_EDIT_COOLDOWN_DAYS. The first
   * time a user replaces their auto-generated handle is free: that is the
   * "pick your username" prompt, and usernameUpdatedAt is still null then.
   */
  async setUsername(userId: string, raw: string) {
    const value = normalizeUsername(raw);

    const validation = validateUsername(value);
    if (!validation.valid) {
      throw new HttpException(validation.error as string, HttpStatus.BAD_REQUEST);
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { username: true, usernameUpdatedAt: true },
    });
    if (!user) throw new NotFoundException('User not found');

    // No-op: setting the same username should not burn the cooldown.
    if (user.username === value) {
      return { username: value, usernameUpdatedAt: user.usernameUpdatedAt, changed: false };
    }

    if (user.usernameUpdatedAt) {
      const nextAllowed = new Date(user.usernameUpdatedAt);
      nextAllowed.setDate(nextAllowed.getDate() + USERNAME_EDIT_COOLDOWN_DAYS);

      if (nextAllowed > new Date()) {
        throw new HttpException(
          {
            message: `You can change your username again on ${nextAllowed.toISOString().slice(0, 10)}.`,
            nextAllowedAt: nextAllowed.toISOString(),
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    if (await this.username.isTaken(value)) {
      throw new ConflictException('This username is already taken');
    }

    try {
      const updated = await this.prisma.user.update({
        where: { id: userId },
        data: { username: value, usernameUpdatedAt: new Date() },
        select: { username: true, usernameUpdatedAt: true },
      });
      return { ...updated, changed: true };
    } catch (error) {
      // Two users can pass isTaken() at the same moment; the unique index is
      // what actually decides, so translate its violation into a clean 409.
      if (error instanceof PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('This username is already taken');
      }
      throw error;
    }
  }

  // ── Search ─────────────────────────────────────────────────────────────────

  /**
   * Filter users by a username prefix.
   *
   * Behaves like a filter, not a lookup: partial input is expected and returns
   * a list of options for the caller to pick from. An exact match is sorted to
   * the top when there is one, but nothing requires the query to be a whole
   * username — see sanitizeSearchQuery.
   *
   * Capped and throttled (see the controller) because a prefix search over a
   * donor directory is an enumeration surface. Suspended and rejected accounts
   * are excluded outright; unverified ones are returned with their status so
   * the UI can badge them, matching how the app already treats verification.
   */
  async searchByUsername(raw: string) {
    const value = this.sanitizeSearchQuery(raw);

    if (value.length < SEARCH_MIN_LENGTH) {
      // Too short to filter on — answer without touching the database.
      return { query: value, results: [], total: 0 };
    }

    const visible: Prisma.UserWhereInput = {
      isBlocked: false,
      deletedAt: null,
      verifStatus: { notIn: [VerifStatus.SUSPENDED, VerifStatus.REJECTED] },
    };

    const exact = await this.prisma.user.findMany({
      where: { ...visible, username: value },
      select: PUBLIC_USER_SELECT,
      take: 1,
    });

    const prefix = exact.length >= SEARCH_RESULT_LIMIT ? [] : await this.prisma.user.findMany({
      where: {
        ...visible,
        username: { startsWith: value },
        NOT: { username: value },
      },
      select: PUBLIC_USER_SELECT,
      orderBy: { username: 'asc' },
      take: SEARCH_RESULT_LIMIT - exact.length,
    });

    const results = [
      ...exact.map((row) => this.toPublicProfile(row, true)),
      ...prefix.map((row) => this.toPublicProfile(row, false)),
    ];

    return { query: value, results, total: results.length };
  }

  /** Fetch one public profile by username — the search result's detail view. */
  async getPublicProfile(raw: string) {
    const value = normalizeUsername(raw);

    const user = await this.prisma.user.findFirst({
      where: {
        username: value,
        isBlocked: false,
        deletedAt: null,
        verifStatus: { notIn: [VerifStatus.SUSPENDED, VerifStatus.REJECTED] },
      },
      select: PUBLIC_USER_SELECT,
    });
    if (!user) throw new NotFoundException('User not found');

    return this.toPublicProfile(user, true);
  }

  /**
   * A search query is a filter prefix, not a username, so it is NOT run through
   * validateUsername(). Doing that made the field behave as if only whole
   * usernames were searchable: "admin" is on the reserved list, so it returned
   * nothing even though admin_rahul is a perfectly valid user, and anything not
   * starting with a letter was rejected outright.
   *
   * Instead the query is reduced to the characters a username can actually
   * contain. Whatever survives is matched as a prefix; the caller decides
   * whether any of the options are who they were looking for.
   */
  private sanitizeSearchQuery(raw: string): string {
    return normalizeUsername(raw)
      .replace(/[^a-z0-9_]/g, '')
      .slice(0, USERNAME_MAX_LENGTH);
  }

  /**
   * Public-safe projection. Anything not listed here never leaves the server:
   * no phone, no email, no lat/lng, no FCM token, no report/strike counts.
   */
  private toPublicProfile(user: PublicUserRow, isExactMatch: boolean) {
    return {
      id: user.id,
      username: user.username,
      name: user.name,
      bloodGroup: user.bloodGroup,
      city: user.city,
      area: user.area,
      isVerified: user.verifStatus === VerifStatus.VERIFIED,
      isDonor: user.donorProfile !== null,
      availability: computeAvailability(user.donorProfile),
      isExactMatch,
    };
  }
}
