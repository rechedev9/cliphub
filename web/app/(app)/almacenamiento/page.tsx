import type { ReactNode } from 'react';
import { CaptureStorage } from '@/components/storage/capture-storage';
import { StorageFilesScreen } from '@/components/storage/storage-files';

export default function StoragePage(): ReactNode {
  return (
    <StorageFilesScreen>
      <CaptureStorage />
    </StorageFilesScreen>
  );
}
