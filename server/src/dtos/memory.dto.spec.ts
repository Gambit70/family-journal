import { MemoryCreateDto, MemoryResponseDto, mapMemory } from 'src/dtos/memory.dto.js';
import { MemoryType } from 'src/enum.js';
import { RuleMemoryData } from 'src/types.js';
import { MemoryFactory } from 'test/factories/memory.factory.js';
import { getForMemory } from 'test/mappers.js';
import { factory, newUuid } from 'test/small.factory.js';

describe('Memory DTOs', () => {
  describe('MemoryCreateDto', () => {
    it('should accept generic rule memory data', () => {
      const result = MemoryCreateDto.schema.safeParse({
        type: MemoryType.Rule,
        data: {
          ruleId: 'birthday',
          dedupeKey: 'birthday:person-1:2026-04-23',
          title: 'Happy birthday, Alice',
          context: { personId: 'person-1' },
        } satisfies RuleMemoryData,
        memoryAt: new Date().toISOString(),
      });

      expect(result.success).toBe(true);
    });

    it('should preserve on-this-day validation', () => {
      const result = MemoryCreateDto.schema.safeParse({
        type: MemoryType.OnThisDay,
        data: {},
        memoryAt: new Date().toISOString(),
      });

      expect(result.success).toBe(false);
      expect(result.error?.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            message: 'Invalid input: expected number, received undefined',
            path: ['data', 'year'],
          }),
        ]),
      );
    });
  });

  describe('mapMemory', () => {
    it('should surface server-owned title and subtitle for rule memories', () => {
      const memory = MemoryFactory.create({
        type: MemoryType.Rule,
        data: {
          ruleId: 'birthday',
          dedupeKey: 'birthday:person-1:2026-04-23',
          title: 'Happy birthday, Alice',
          subtitle: 'Photos from different years',
        } satisfies RuleMemoryData,
      });

      const result = mapMemory(getForMemory(memory) as any, factory.auth());

      expect(result).toEqual(
        expect.objectContaining({
          type: MemoryType.Rule,
          data: memory.data,
          title: 'Happy birthday, Alice',
          subtitle: 'Photos from different years',
        }),
      );
      expect(MemoryResponseDto.schema.safeEncode(result).success).toBe(true);
    });

    // Gallery fork (owner, 2026-12-28, album memories C, decision 3): the response carries the album so the
    // Memories screen can group by it. Absent only on a legacy row with no album.
    it('should map the album a memory belongs to', () => {
      const albumId = newUuid();
      const memory = MemoryFactory.create({ albumId });

      const result = mapMemory(getForMemory(memory) as any, factory.auth());

      expect(result.albumId).toBe(albumId);
      expect(MemoryResponseDto.schema.safeEncode(result).success).toBe(true);
    });

    it('should omit albumId on a memory with no album', () => {
      const memory = MemoryFactory.create({ albumId: null });

      const result = mapMemory(getForMemory(memory) as any, factory.auth());

      expect(result.albumId).toBeUndefined();
      expect(MemoryResponseDto.schema.safeEncode(result).success).toBe(true);
    });

    it('should preserve on-this-day responses without server-owned titles', () => {
      const memory = MemoryFactory.create({ type: MemoryType.OnThisDay, data: { year: 2024 } });

      const result = mapMemory(getForMemory(memory) as any, factory.auth());

      expect(result).toEqual(
        expect.objectContaining({
          type: MemoryType.OnThisDay,
          data: { year: 2024 },
          title: undefined,
          subtitle: undefined,
        }),
      );
      expect(MemoryResponseDto.schema.safeEncode(result).success).toBe(true);
    });
  });
});
