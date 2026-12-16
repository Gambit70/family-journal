import { BadRequestException, Injectable } from '@nestjs/common';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import { Permission } from 'src/enum.js';
import {
  AlbumPersonResponseDto,
  CreateAlbumPersonDto,
  SetAssetPeopleDto,
  UpdateAlbumPersonDto,
  mapAlbumPerson,
} from 'src/gallery/dtos/album-person.dto.js';
import { BaseService } from 'src/services/base.service.js';
import { findOrFail } from 'src/utils/misc.js';

/**
Album people (album-people-plan-2026-12-16): a per-album list of names, and the tags a memory carries
from that list. Album owners manage the list; anyone who can add to the album (owner/editor, or a space
editor with the album linked) may tag a memory. Removing a name deletes its tags.
*/
@Injectable()
export class AlbumPersonService extends BaseService {
  /** The album's people list, in the order the names were added. Any album reader may see it. */
  async list(auth: AuthDto, albumId: string): Promise<AlbumPersonResponseDto[]> {
    await this.requireAccess({ auth, permission: Permission.AlbumRead, ids: [albumId] });
    const people = await this.albumPersonRepository.getByAlbumId(albumId);
    return people.map(mapAlbumPerson);
  }

  /** Add a name to the album's list — album owners only (decision 3). */
  async create(auth: AuthDto, albumId: string, dto: CreateAlbumPersonDto): Promise<AlbumPersonResponseDto> {
    await this.requireOwner(auth, albumId);
    await this.assertNameFree(albumId, dto.name);
    const created = await this.albumPersonRepository.create(albumId, dto.name);
    return mapAlbumPerson(created);
  }

  /** Rename a person on the album's list — album owners only. */
  async update(
    auth: AuthDto,
    albumId: string,
    personId: string,
    dto: UpdateAlbumPersonDto,
  ): Promise<AlbumPersonResponseDto> {
    await this.requireOwner(auth, albumId);
    const person = await findOrFail(() => this.albumPersonRepository.getById(albumId, personId), 'Album person');
    if (person.name !== dto.name) {
      await this.assertNameFree(albumId, dto.name, personId);
      await this.albumPersonRepository.update(personId, dto.name);
    }
    return { id: personId, name: dto.name };
  }

  /**
  Remove a name from the album's list — album owners only. Its tags are deleted by cascade
  (asset_person.personId ON DELETE CASCADE); the UI warns that this cannot be undone.
  */
  async remove(auth: AuthDto, albumId: string, personId: string): Promise<void> {
    await this.requireOwner(auth, albumId);
    await findOrFail(() => this.albumPersonRepository.getById(albumId, personId), 'Album person');
    await this.albumPersonRepository.remove(personId);
  }

  /**
  Replace a memory's tag set with `personIds` (plan §4.2). The caller must be able to add to an album
  that holds this memory; every person must come from an album that both holds the memory and the
  caller may edit. An empty list clears the tags.
  */
  async setAssetPeople(auth: AuthDto, assetId: string, dto: SetAssetPeopleDto): Promise<AlbumPersonResponseDto[]> {
    const personIds = [...new Set(dto.personIds)];
    const memberships = await this.albumPersonRepository.getAlbumIdsForAsset(assetId);
    if (memberships.length === 0) {
      throw new BadRequestException('Asset is not in an album');
    }

    const albumIds = memberships.map(({ albumId }) => albumId);
    const editable = await this.checkAccess({ auth, permission: Permission.AlbumAssetCreate, ids: albumIds });
    if (editable.size === 0) {
      throw new BadRequestException(`Not found or no ${Permission.AlbumAssetCreate} access`);
    }

    if (personIds.length > 0) {
      const persons = await this.albumPersonRepository.getByIds(personIds);
      const personAlbum = new Map(persons.map((person) => [person.id, person.albumId]));
      for (const personId of personIds) {
        const albumId = personAlbum.get(personId);
        if (!albumId || !editable.has(albumId)) {
          throw new BadRequestException('Invalid person: not a person of an album this memory is in that you can edit');
        }
      }
    }

    await this.albumPersonRepository.setAssetPeople(assetId, personIds);
    const people = await this.albumPersonRepository.getByAssetId(assetId);
    return people.map(mapAlbumPerson);
  }

  /** Album owners only: shared-link sessions never hold ownership. */
  private async requireOwner(auth: AuthDto, albumId: string): Promise<void> {
    if (!auth.sharedLink) {
      const owned = await this.accessRepository.album.checkOwnerAccess(auth.user.id, new Set([albumId]));
      if (owned.has(albumId)) {
        return;
      }
    }
    throw new BadRequestException(`Not found or no ${Permission.AlbumUpdate} access`);
  }

  /** Names are unique within an album, case-insensitively; the DB unique index backs the exact case. */
  private async assertNameFree(albumId: string, name: string, exceptId?: string): Promise<void> {
    const people = await this.albumPersonRepository.getByAlbumId(albumId);
    const wanted = name.toLowerCase();
    if (people.some((person) => person.id !== exceptId && person.name.toLowerCase() === wanted)) {
      throw new BadRequestException('A person with that name is already in this album');
    }
  }
}
