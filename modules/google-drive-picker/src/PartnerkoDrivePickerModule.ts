import { NativeModule, requireNativeModule } from 'expo';

export interface PickedDriveFile {
  fileId: string;
  accessToken: string;
}

declare class PartnerkoDrivePickerModule extends NativeModule {
  pickSharedFile(accountEmail: string): Promise<PickedDriveFile>;
  getAccessToken(accountEmail: string): Promise<string>;
  clearAccessToken(accessToken: string): Promise<void>;
}

export default requireNativeModule<PartnerkoDrivePickerModule>('PartnerkoDrivePicker');
