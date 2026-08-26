import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, HttpException, NotFoundException } from '@nestjs/common';
import { PrismaClientKnownRequestError } from '@prisma/client/runtime/library';
import { UsersService } from './users.service';
import { UsernameService } from './username.service';
import { PrismaService } from '../../database/prisma.service';

const mockPrisma = {
  user: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
  },
};

const mockUsername = {
  isTaken: jest.fn(),
  generateForName: jest.fn(),
};

const daysAgo = (n: number): Date => new Date(Date.now() - n * 86_400_000);

/** A row shaped like PUBLIC_USER_SELECT. */
const publicRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'user-1',
  username: 'rahul_sharma',
  name: 'Rahul Sharma',
  bloodGroup: 'A_POS',
  city: 'Pune',
  area: 'Kothrud',
  verifStatus: 'VERIFIED',
  donorProfile: { isAvailable: true, lastDonationDate: null },
  ...overrides,
});

describe('UsersService', () => {
  let service: UsersService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: UsernameService, useValue: mockUsername },
      ],
    }).compile();
    service = module.get(UsersService);
  });

  // ── getMe ─────────────────────────────────────────────────────────────────

  describe('getMe', () => {
    it('adds availability without disturbing existing fields', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        phone: '+919876543210',
        name: 'Rahul',
        username: 'rahul_a1b2',
        bloodGroup: 'A_POS',
        deletedAt: null,
        donorProfile: { isAvailable: true, lastDonationDate: null },
      });

      const result = await service.getMe('user-1');

      // Every pre-existing field still present and unrenamed.
      expect(result).toMatchObject({
        id: 'user-1',
        phone: '+919876543210',
        name: 'Rahul',
        bloodGroup: 'A_POS',
      });
      expect(result).toHaveProperty('donorProfile');
      expect(result).not.toHaveProperty('deletedAt');
      expect(result.availability).toEqual({
        status: 'AVAILABLE',
        label: 'Available to donate',
        reason: null,
        nextEligibleDate: null,
      });
    });

    it('reports NOT_A_DONOR for a receiver-only account', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-2', name: 'Asha', deletedAt: null, donorProfile: null,
      });

      const result = await service.getMe('user-2');
      expect(result.availability.reason).toBe('NOT_A_DONOR');
    });

    it('throws when the user does not exist', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);
      await expect(service.getMe('nope')).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  // ── checkUsernameAvailable ────────────────────────────────────────────────

  describe('checkUsernameAvailable', () => {
    it('reports a free username as available', async () => {
      mockUsername.isTaken.mockResolvedValue(false);
      expect(await service.checkUsernameAvailable('Rahul_Sharma')).toEqual({
        username: 'rahul_sharma',
        available: true,
        reason: null,
      });
    });

    it('reports a taken username as unavailable', async () => {
      mockUsername.isTaken.mockResolvedValue(true);
      const result = await service.checkUsernameAvailable('rahul_sharma');
      expect(result.available).toBe(false);
      expect(result.reason).toBe('This username is already taken');
    });

    it('rejects an invalid username without hitting the database', async () => {
      const result = await service.checkUsernameAvailable('1bad name');
      expect(result.available).toBe(false);
      expect(mockUsername.isTaken).not.toHaveBeenCalled();
    });

    it('rejects a reserved username', async () => {
      const result = await service.checkUsernameAvailable('admin');
      expect(result.available).toBe(false);
      expect(result.reason).toBe('This username is reserved');
    });

    it('treats different casings as the same username', async () => {
      mockUsername.isTaken.mockResolvedValue(true);
      const result = await service.checkUsernameAvailable('RAHUL_SHARMA');
      expect(mockUsername.isTaken).toHaveBeenCalledWith('rahul_sharma');
      expect(result.available).toBe(false);
    });
  });

  // ── setUsername ───────────────────────────────────────────────────────────

  describe('setUsername', () => {
    it('sets the username and stamps usernameUpdatedAt', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ username: 'rahul_a1b2', usernameUpdatedAt: null });
      mockUsername.isTaken.mockResolvedValue(false);
      mockPrisma.user.update.mockResolvedValue({
        username: 'rahul_sharma', usernameUpdatedAt: new Date(),
      });

      const result = await service.setUsername('user-1', 'Rahul_Sharma');

      expect(result.changed).toBe(true);
      expect(mockPrisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ username: 'rahul_sharma' }),
        }),
      );
    });

    it('rejects an invalid username with 400', async () => {
      await expect(service.setUsername('user-1', 'ab')).rejects.toBeInstanceOf(HttpException);
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('rejects a reserved username', async () => {
      await expect(service.setUsername('user-1', 'support')).rejects.toBeInstanceOf(HttpException);
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('allows the first change while usernameUpdatedAt is null', async () => {
      // This is the "pick your username" prompt for a backfilled user.
      mockPrisma.user.findUnique.mockResolvedValue({ username: 'rahul_a1b2', usernameUpdatedAt: null });
      mockUsername.isTaken.mockResolvedValue(false);
      mockPrisma.user.update.mockResolvedValue({ username: 'rahul', usernameUpdatedAt: new Date() });

      await expect(service.setUsername('user-1', 'rahul')).resolves.toMatchObject({ changed: true });
    });

    it('blocks a second change inside the 30-day cooldown', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        username: 'rahul', usernameUpdatedAt: daysAgo(5),
      });

      await expect(service.setUsername('user-1', 'rahul2')).rejects.toBeInstanceOf(HttpException);
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('allows a change once the cooldown has elapsed', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        username: 'rahul', usernameUpdatedAt: daysAgo(31),
      });
      mockUsername.isTaken.mockResolvedValue(false);
      mockPrisma.user.update.mockResolvedValue({ username: 'rahul2', usernameUpdatedAt: new Date() });

      await expect(service.setUsername('user-1', 'rahul2')).resolves.toMatchObject({ changed: true });
    });

    it('does not burn the cooldown when re-submitting the same username', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        username: 'rahul', usernameUpdatedAt: daysAgo(5),
      });

      const result = await service.setUsername('user-1', 'RAHUL');
      expect(result.changed).toBe(false);
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('rejects a username someone else already holds', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ username: 'rahul_a1b2', usernameUpdatedAt: null });
      mockUsername.isTaken.mockResolvedValue(true);

      await expect(service.setUsername('user-1', 'taken_name'))
        .rejects.toBeInstanceOf(ConflictException);
    });

    it('translates a unique-index race into 409 rather than a 500', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ username: 'rahul_a1b2', usernameUpdatedAt: null });
      mockUsername.isTaken.mockResolvedValue(false);
      mockPrisma.user.update.mockRejectedValue(
        new PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002', clientVersion: '5.22.0',
        }),
      );

      await expect(service.setUsername('user-1', 'racy_name'))
        .rejects.toBeInstanceOf(ConflictException);
    });
  });

  // ── searchByUsername ──────────────────────────────────────────────────────

  describe('searchByUsername', () => {
    it('returns the exact match first, then prefix matches', async () => {
      mockPrisma.user.findMany
        .mockResolvedValueOnce([publicRow({ username: 'rahul' })])
        .mockResolvedValueOnce([
          publicRow({ id: 'user-2', username: 'rahul_sharma' }),
          publicRow({ id: 'user-3', username: 'rahulverma' }),
        ]);

      const result = await service.searchByUsername('rahul');

      expect(result.results.map((r) => r.username)).toEqual(['rahul', 'rahul_sharma', 'rahulverma']);
      expect(result.results[0].isExactMatch).toBe(true);
      expect(result.results[1].isExactMatch).toBe(false);
      expect(result.total).toBe(3);
    });

    it('caps the result count at 10', async () => {
      mockPrisma.user.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]);

      await service.searchByUsername('rahul');

      // exact took 0, so the prefix query may take at most the full cap
      expect(mockPrisma.user.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({ take: 10 }),
      );
    });

    it('asks for one fewer prefix row when an exact match was found', async () => {
      mockPrisma.user.findMany
        .mockResolvedValueOnce([publicRow({ username: 'rahul' })])
        .mockResolvedValueOnce([]);

      await service.searchByUsername('rahul');

      expect(mockPrisma.user.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({ take: 9 }),
      );
    });

    it('excludes blocked, deleted, suspended and rejected accounts', async () => {
      mockPrisma.user.findMany.mockResolvedValue([]);
      await service.searchByUsername('rahul');

      const where = mockPrisma.user.findMany.mock.calls[0][0].where;
      expect(where.isBlocked).toBe(false);
      expect(where.deletedAt).toBeNull();
      expect(where.verifStatus).toEqual({ notIn: ['SUSPENDED', 'REJECTED'] });
    });

    it('never returns phone, email or coordinates', async () => {
      mockPrisma.user.findMany
        .mockResolvedValueOnce([publicRow()])
        .mockResolvedValueOnce([]);

      const result = await service.searchByUsername('rahul_sharma');
      const fields = Object.keys(result.results[0]);

      expect(fields).not.toContain('phone');
      expect(fields).not.toContain('email');
      expect(fields).not.toContain('locationLat');
      expect(fields).not.toContain('locationLng');
      expect(fields).not.toContain('fcmToken');
      expect(fields.sort()).toEqual([
        'area', 'availability', 'bloodGroup', 'city', 'id',
        'isDonor', 'isExactMatch', 'isVerified', 'name', 'username',
      ]);
    });

    it('includes the availability status in each result', async () => {
      mockPrisma.user.findMany
        .mockResolvedValueOnce([publicRow({
          donorProfile: { isAvailable: true, lastDonationDate: daysAgo(10) },
        })])
        .mockResolvedValueOnce([]);

      const result = await service.searchByUsername('rahul_sharma');
      expect(result.results[0].availability).toMatchObject({
        status: 'UNAVAILABLE',
        label: 'Not available',
        reason: 'RECENT_DONATION',
      });
    });

    it('marks a receiver-only account as not a donor', async () => {
      mockPrisma.user.findMany
        .mockResolvedValueOnce([publicRow({ donorProfile: null })])
        .mockResolvedValueOnce([]);

      const result = await service.searchByUsername('rahul_sharma');
      expect(result.results[0].isDonor).toBe(false);
      expect(result.results[0].availability.reason).toBe('NOT_A_DONOR');
    });

    it('strips unusable characters instead of rejecting the query', async () => {
      mockPrisma.user.findMany.mockResolvedValue([]);
      await service.searchByUsername('ra!!hul');
      expect(mockPrisma.user.findMany.mock.calls[0][0].where.username).toBe('rahul');
    });

    it('answers a query with nothing usable left without touching the database', async () => {
      const result = await service.searchByUsername('!!');
      expect(result).toEqual({ query: '', results: [], total: 0 });
      expect(mockPrisma.user.findMany).not.toHaveBeenCalled();
    });

    it('answers a one-character query without touching the database', async () => {
      const result = await service.searchByUsername('r');
      expect(result.results).toEqual([]);
      expect(mockPrisma.user.findMany).not.toHaveBeenCalled();
    });

    it('searches on a two-character prefix', async () => {
      mockPrisma.user.findMany.mockResolvedValue([]);
      await service.searchByUsername('ra');
      expect(mockPrisma.user.findMany).toHaveBeenCalled();
    });

    it('finds users whose username starts with a RESERVED word', async () => {
      // Regression: the query used to be validated as if it were a username,
      // so "admin" (reserved) returned nothing even though admin_rahul exists.
      mockPrisma.user.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([publicRow({ username: 'admin_rahul' })]);

      const result = await service.searchByUsername('admin');

      expect(result.results.map((r) => r.username)).toEqual(['admin_rahul']);
    });

    it('finds users when the query does not start with a letter', async () => {
      // Same regression: "99" is not a valid username but is a valid filter.
      mockPrisma.user.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([publicRow({ username: 'u99rahul' })]);

      await service.searchByUsername('99');

      expect(mockPrisma.user.findMany).toHaveBeenCalled();
    });

    it('returns prefix matches even when there is no exact match', async () => {
      mockPrisma.user.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          publicRow({ id: 'user-2', username: 'rahul_sharma' }),
          publicRow({ id: 'user-3', username: 'rahulverma' }),
        ]);

      const result = await service.searchByUsername('rahu');

      expect(result.total).toBe(2);
      expect(result.results.every((r) => r.isExactMatch === false)).toBe(true);
    });

    it('is case-insensitive', async () => {
      mockPrisma.user.findMany.mockResolvedValue([]);
      await service.searchByUsername('RAHUL');
      expect(mockPrisma.user.findMany.mock.calls[0][0].where.username).toBe('rahul');
    });
  });

  // ── getPublicProfile ──────────────────────────────────────────────────────

  describe('getPublicProfile', () => {
    it('returns the public projection for a known username', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(publicRow());

      const result = await service.getPublicProfile('Rahul_Sharma');
      expect(result.username).toBe('rahul_sharma');
      expect(result).not.toHaveProperty('phone');
      expect(result.availability.status).toBe('AVAILABLE');
    });

    it('404s for an unknown or hidden username', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(null);
      await expect(service.getPublicProfile('ghost'))
        .rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
