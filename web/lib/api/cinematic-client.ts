import { currentEdition } from '../edition-routes.ts';
import { deleteCinematicVideo, isCinematicVideoId, listCinematicVideos } from './cinematic-videos.ts';
import { RealApiClient } from './real';
import type { Video } from './types.ts';

export class CinematicApiClient extends RealApiClient {
  override async listVideos(): Promise<Video[]> {
    const [videos, cinematic] = await Promise.all([super.listVideos(), currentEdition() === 'desktop' ? listCinematicVideos().catch((): Video[] => []) : []]);
    return [...videos, ...cinematic].sort((a, b) => b.createdAt - a.createdAt);
  }

  override async getVideo(id: string): Promise<Video | null> {
    if (!isCinematicVideoId(id)) return super.getVideo(id);
    return (await listCinematicVideos()).find((video) => video.id === id) ?? null;
  }

  override async deleteVideo(id: string): Promise<void> {
    if (!isCinematicVideoId(id)) return super.deleteVideo(id);
    return deleteCinematicVideo(id);
  }
}
