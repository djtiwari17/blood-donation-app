/**
 * Response-shape lock for the two highest-risk flows: creating a blood request
 * and the donor's nearby-request feed.
 *
 * The username/search feature is required to be purely additive. These tests
 * pin the exact key set each flow returns, so renaming or dropping a field —
 * or leaking a phone number into the feed — fails here rather than in the
 * mobile app. They deliberately assert the FULL key set, not a subset: a
 * toMatchObject would happily pass while a field went missing.
 *
 * If a future change intentionally alters one of these shapes, update the
 * expected list in the same commit and treat the mobile client as a breaking
 * change.
 */

import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getQueueToken } from '@nestjs/bullmq';
import { RequestsService } from './requests.service';
import { PrismaService } from '../../database/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { GeocodingService } from '../geocoding/geocoding.service';
import { NotificationsService } from '../notifications/notifications.service';

// ── Field sets as they exist today ────────────────────────────────────────────

const CREATE_REQUEST_FIELDS = [
  'id',
  'requestCode',
  'receiverId',
  'patientName',
  'hospitalName',
  'hospitalLat',
  'hospitalLng',
  'bloodGroup',
  'unitsNeeded',
  'unitsFulfilled',
  'urgency',
  'requiredBy',
  'expiresAt',
  'status',
  'moderationStatus',
  'isVerified',
  'createdAt',
].sort();

const NEARBY_REQUEST_FIELDS = [
  'id',
  'requestCode',
  'patientName',
  'hospitalName',
  'hospitalLat',
  'hospitalLng',
  'bloodGroup',
  'unitsNeeded',
  'unitsFulfilled',
  'urgency',
  'requiredBy',
  'expiresAt',
  'status',
  'isVerified',
  'createdAt',
  'distanceKm',
  'myMatch',
  'receiverPhone',
].sort();

/** A row exactly as the PostGIS query returns it. */
const nearbyRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'req-1',
  requestCode: 'BD0826ABC123',
  receiverId: 'receiver-1',
  patientName: 'Asha Patil',
  hospitalName: 'Ruby Hall',
  hospitalLat: 18.53,
  hospitalLng: 73.87,
  bloodGroup: 'A_POS',
  unitsNeeded: 2,
  unitsFulfilled: 0,
  urgency: 'HIGH',
  requiredBy: new Date('2026-09-01T10:00:00Z'),
  expiresAt: new Date('2026-09-02T10:00:00Z'),
  status: 'PENDING',
  isVerified: false,
  createdAt: new Date('2026-08-26T10:00:00Z'),
  distanceKm: 3.2,
  ...overrides,
});

const mockPrisma = {
  bloodRequest: { create: jest.fn(), findMany: jest.fn() },
  donorProfile: { findUnique: jest.fn() },
  bloodMatch: { findMany: jest.fn() },
  user: { findMany: jest.fn() },
  $queryRaw: jest.fn(),
  $executeRaw: jest.fn(),
};

const mockRedis = {
  incr: jest.fn().mockResolvedValue(1),
  expire: jest.fn().mockResolvedValue(1),
  get: jest.fn().mockResolvedValue(null),
  setex: jest.fn().mockResolvedValue('OK'),
  del: jest.fn().mockResolvedValue(1),
};

const mockQueue = { add: jest.fn().mockResolvedValue({}) };
const mockGeocoding = { geocode: jest.fn(), reverseGeocode: jest.fn() };
const mockNotifications = { notifyDonor: jest.fn(), createNotification: jest.fn() };

const mockConfig = {
  get: jest.fn().mockImplementation((key: string) => {
    const map: Record<string, unknown> = {
      'app.moderationMode': 'auto_approve',
      'app.rateLimit.createRequestPerHour': 5,
    };
    return map[key];
  }),
};

describe('Requests API contract (regression lock)', () => {
  let service: RequestsService;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockRedis.incr.mockResolvedValue(1);
    mockRedis.get.mockResolvedValue(null);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RequestsService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: RedisService, useValue: mockRedis },
        { provide: GeocodingService, useValue: mockGeocoding },
        { provide: NotificationsService, useValue: mockNotifications },
        { provide: ConfigService, useValue: mockConfig },
        { provide: getQueueToken('MATCH_REQUESTS'), useValue: mockQueue },
      ],
    }).compile();

    service = module.get(RequestsService);
  });

  // ── createRequest ─────────────────────────────────────────────────────────

  describe('createRequest', () => {
    const dto = {
      patientName: 'Asha Patil',
      hospitalName: 'Ruby Hall',
      hospitalLat: 18.53,
      hospitalLng: 73.87,
      bloodGroup: 'A+',
      unitsNeeded: 2,
      urgency: 'HIGH',
      requiredBy: '2026-09-01T10:00:00Z',
    } as any;

    const created = {
      id: 'req-1',
      requestCode: 'BD0826ABC123',
      receiverId: 'receiver-1',
      patientName: 'Asha Patil',
      hospitalName: 'Ruby Hall',
      hospitalLat: 18.53,
      hospitalLng: 73.87,
      bloodGroup: 'A_POS',
      unitsNeeded: 2,
      unitsFulfilled: 0,
      urgency: 'HIGH',
      requiredBy: new Date('2026-09-01T10:00:00Z'),
      expiresAt: new Date('2026-09-02T10:00:00Z'),
      status: 'PENDING',
      moderationStatus: 'APPROVED',
      isVerified: false,
      createdAt: new Date('2026-08-26T10:00:00Z'),
    };

    it('returns exactly the documented field set', async () => {
      mockPrisma.bloodRequest.create.mockResolvedValue(created);

      const result = await service.createRequest('receiver-1', dto);

      expect(Object.keys(result).sort()).toEqual(CREATE_REQUEST_FIELDS);
    });

    it('still returns the blood group in display form', async () => {
      mockPrisma.bloodRequest.create.mockResolvedValue(created);

      const result = await service.createRequest('receiver-1', dto);

      expect(result.bloodGroup).toBe('A+');
    });

    it('does not write a username field onto blood requests', async () => {
      mockPrisma.bloodRequest.create.mockResolvedValue(created);

      await service.createRequest('receiver-1', dto);

      const data = mockPrisma.bloodRequest.create.mock.calls[0][0].data;
      expect(data).not.toHaveProperty('username');
    });

    it('still enqueues matching at 10km for a standard request', async () => {
      mockPrisma.bloodRequest.create.mockResolvedValue(created);

      await service.createRequest('receiver-1', dto);

      expect(mockQueue.add).toHaveBeenCalledWith(
        'match',
        expect.objectContaining({ requestId: 'req-1', radiusKm: 10 }),
        expect.any(Object),
      );
    });

    it('still enqueues matching at 50km for a CRITICAL request (BR-05)', async () => {
      mockPrisma.bloodRequest.create.mockResolvedValue({ ...created, urgency: 'CRITICAL' });

      await service.createRequest('receiver-1', { ...dto, urgency: 'CRITICAL' });

      expect(mockQueue.add).toHaveBeenCalledWith(
        'match',
        expect.objectContaining({ radiusKm: 50 }),
        expect.any(Object),
      );
    });
  });

  // ── getNearbyRequests ─────────────────────────────────────────────────────

  describe('getNearbyRequests', () => {
    beforeEach(() => {
      mockPrisma.donorProfile.findUnique.mockResolvedValue({
        id: 'donor-1',
        userId: 'user-1',
        locationLat: 18.52,
        locationLng: 73.85,
        user: { bloodGroup: 'O_NEG' },
      });
      mockPrisma.bloodMatch.findMany.mockResolvedValue([]);
      mockPrisma.user.findMany.mockResolvedValue([]);
    });

    it('returns exactly the documented field set', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([nearbyRow()]);

      const result = await service.getNearbyRequests('user-1');

      expect(result).toHaveLength(1);
      expect(Object.keys(result[0]).sort()).toEqual(NEARBY_REQUEST_FIELDS);
    });

    it('never exposes receiverId to the donor feed', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([nearbyRow()]);

      const result = await service.getNearbyRequests('user-1');

      expect(result[0]).not.toHaveProperty('receiverId');
    });

    it('masks the requester phone while the match is only NOTIFIED (M-03)', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([nearbyRow()]);
      mockPrisma.bloodMatch.findMany.mockResolvedValue([{
        id: 'match-1',
        requestId: 'req-1',
        status: 'NOTIFIED',
        distanceKm: 3.2,
        timeoutAt: new Date('2026-08-26T12:00:00Z'),
      }]);

      const result = await service.getNearbyRequests('user-1');

      expect(result[0].receiverPhone).toBeNull();
      expect(mockPrisma.user.findMany).not.toHaveBeenCalled();
    });

    it('reveals the requester phone once the match is ACCEPTED (M-03)', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([nearbyRow()]);
      mockPrisma.bloodMatch.findMany.mockResolvedValue([{
        id: 'match-1',
        requestId: 'req-1',
        status: 'ACCEPTED',
        distanceKm: 3.2,
        timeoutAt: new Date('2026-08-26T12:00:00Z'),
      }]);
      mockPrisma.user.findMany.mockResolvedValue([
        { id: 'receiver-1', phone: '+919876543210' },
      ]);

      const result = await service.getNearbyRequests('user-1');

      expect(result[0].receiverPhone).toBe('+919876543210');
      expect(result[0].myMatch).toMatchObject({ id: 'match-1', status: 'ACCEPTED' });
    });

    it('keeps the emergency-first, then nearest ordering', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([
        nearbyRow({ id: 'req-near-low', urgency: 'LOW', distanceKm: 1 }),
        nearbyRow({ id: 'req-far-critical', urgency: 'CRITICAL', distanceKm: 40 }),
        nearbyRow({ id: 'req-mid-high', urgency: 'HIGH', distanceKm: 10 }),
      ]);

      const result = await service.getNearbyRequests('user-1');

      expect(result.map((r) => r.id)).toEqual([
        'req-far-critical', 'req-mid-high', 'req-near-low',
      ]);
    });

    it('still serves the 30-second Redis cache', async () => {
      mockRedis.get.mockResolvedValue(JSON.stringify([nearbyRow()]));

      const result = await service.getNearbyRequests('user-1');

      expect(mockPrisma.$queryRaw).not.toHaveBeenCalled();
      expect(Object.keys(result[0]).sort()).toEqual(NEARBY_REQUEST_FIELDS);
    });

    it('does not leak a username into the donor feed', async () => {
      // Search results carry usernames; this feed must not start doing so
      // silently, since it is cached and shared across donors.
      mockPrisma.$queryRaw.mockResolvedValue([nearbyRow()]);

      const result = await service.getNearbyRequests('user-1');

      expect(result[0]).not.toHaveProperty('username');
    });
  });
});
