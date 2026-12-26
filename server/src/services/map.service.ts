import { Injectable } from '@nestjs/common';
import { AuthDto } from 'src/dtos/auth.dto.js';
import { MapMarkerDto, MapMarkerResponseDto, MapReverseGeocodeDto } from 'src/dtos/map.dto.js';
import { MapMarkerSearchOptions } from 'src/repositories/map.repository.js';
import { BaseService } from 'src/services/base.service.js';
import { getMyPartnerIds } from 'src/utils/asset.util.js';

@Injectable()
export class MapService extends BaseService {
  async getMapMarkers(auth: AuthDto, options: MapMarkerDto): Promise<MapMarkerResponseDto[]> {
    const userIds = [auth.user.id];
    if (options.withPartners) {
      const partnerIds = await getMyPartnerIds({ userId: auth.user.id, repository: this.partnerRepository });
      userIds.push(...partnerIds);
    }

    // Gallery fork (owner, 2026-12-25): album access is the map's default scope, not an opt-in — the
    // pins of every album the caller can open are included whatever `withSharedAlbums` says (the
    // flag stays in the API for compatibility; the web toggle is gone).
    const albumIds = await this.albumRepository.getAllIds(auth.user.id);

    const { timelineSpaceIds } = await this.resolveViewerScope(auth, 'map', options);
    const searchOptions: MapMarkerSearchOptions = {
      isArchived: options.isArchived,
      isFavorite: options.isFavorite,
      fileCreatedBefore: options.fileCreatedBefore,
      fileCreatedAfter: options.fileCreatedAfter,
      timelineSpaceIds,
    };

    return this.mapRepository.getMapMarkers(auth.user.id, userIds, albumIds, searchOptions);
  }

  async reverseGeocode(dto: MapReverseGeocodeDto) {
    const { lat: latitude, lon: longitude } = dto;
    const result = await this.mapRepository.reverseGeocode({ latitude, longitude });
    return result ? [result] : [];
  }
}
