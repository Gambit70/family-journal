import { createZodDto } from 'nestjs-zod';
import z from 'zod';
import { isoDatetimeToDate } from 'src/validation.js';

// A note is a memory that is text alone (briefing §2: photo, video, note). It is stored as an asset row
// of type NOTE with no file; the body is the caption field (asset_exif.description).
const CreateNoteSchema = z
  .object({
    text: z.string().trim().min(1).max(20_000).describe('The note body as plain text; newlines are kept'),
    takenAt: isoDatetimeToDate
      .optional()
      .describe('When the note was written. Defaults to now. Must include a timezone designator (Z or ±HH:MM).'),
  })
  .meta({ id: 'CreateNoteDto' });

export class CreateNoteDto extends createZodDto(CreateNoteSchema) {}
