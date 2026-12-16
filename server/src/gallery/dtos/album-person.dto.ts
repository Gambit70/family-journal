import { createZodDto } from 'nestjs-zod';
import z from 'zod';

// Album people (album-people-plan-2026-12-16): a per-album list of names and the tags a memory
// carries from that list. A person is a plain label — not a user account and not Immich's
// face-based person — which is why the asset response field is `taggedPeople` (AssetResponseDto
// already has `people` and `tags`).
const AlbumPersonNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .describe('Display name of the person. Unique within the album, case-insensitively.');

export const AlbumPersonResponseSchema = z
  .object({
    id: z.uuidv4().describe('Album person ID'),
    name: z.string().describe('Display name of the person'),
  })
  .meta({ id: 'AlbumPersonResponseDto' });

const CreateAlbumPersonSchema = z.object({ name: AlbumPersonNameSchema }).meta({ id: 'CreateAlbumPersonDto' });

const UpdateAlbumPersonSchema = z.object({ name: AlbumPersonNameSchema }).meta({ id: 'UpdateAlbumPersonDto' });

const AlbumPersonParamSchema = z
  .object({
    id: z.uuidv4().describe('Album ID'),
    personId: z.uuidv4().describe('Album person ID'),
  })
  .meta({ id: 'AlbumPersonParamDto' });

const SetAssetPeopleSchema = z
  .object({
    personIds: z
      .array(z.uuidv4())
      .describe(
        'The album people to tag on the memory, replacing its current tags; an empty list clears them. Each must belong to an album the memory is in that the caller may edit.',
      ),
  })
  .meta({ id: 'SetAssetPeopleDto' });

export class AlbumPersonResponseDto extends createZodDto(AlbumPersonResponseSchema) {}
export class CreateAlbumPersonDto extends createZodDto(CreateAlbumPersonSchema) {}
export class UpdateAlbumPersonDto extends createZodDto(UpdateAlbumPersonSchema) {}
export class AlbumPersonParamDto extends createZodDto(AlbumPersonParamSchema) {}
export class SetAssetPeopleDto extends createZodDto(SetAssetPeopleSchema) {}

export const mapAlbumPerson = (person: { id: string; name: string }): AlbumPersonResponseDto => ({
  id: person.id,
  name: person.name,
});
