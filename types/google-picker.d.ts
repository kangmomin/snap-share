/**
 * Google Picker API + GIS (Google Identity Services) 최소 타입 선언.
 * 공식 @types 패키지가 없거나 일부만 제공하는 부분만 보강한다.
 *
 * 참고:
 *  - https://developers.google.com/drive/picker/reference
 *  - https://developers.google.com/identity/oauth2/web/reference/js-reference
 */

interface GooglePickerDocument {
  id: string;
  name: string;
  mimeType: string;
  [key: string]: unknown;
}

interface GooglePickerResponse {
  action: string;
  docs?: GooglePickerDocument[];
  [key: string]: unknown;
}

interface GooglePickerInstance {
  setVisible(visible: boolean): GooglePickerInstance;
  dispose?(): void;
}

interface GoogleDocsView {
  setIncludeFolders(include: boolean): GoogleDocsView;
  setSelectFolderEnabled(enabled: boolean): GoogleDocsView;
  setMimeTypes(mimeTypes: string): GoogleDocsView;
  setOwnedByMe(owned: boolean): GoogleDocsView;
  setParent(parent: string): GoogleDocsView;
}

interface GooglePickerBuilder {
  addView(view: GoogleDocsView | string): GooglePickerBuilder;
  setOAuthToken(token: string): GooglePickerBuilder;
  setDeveloperKey(key: string): GooglePickerBuilder;
  setAppId(appId: string): GooglePickerBuilder;
  setCallback(cb: (response: GooglePickerResponse) => void): GooglePickerBuilder;
  setTitle(title: string): GooglePickerBuilder;
  setOrigin(origin: string): GooglePickerBuilder;
  enableFeature(feature: string): GooglePickerBuilder;
  build(): GooglePickerInstance;
}

interface GooglePickerNamespace {
  PickerBuilder: new () => GooglePickerBuilder;
  DocsView: new (viewId?: string) => GoogleDocsView;
  ViewId: {
    FOLDERS: string;
    DOCS: string;
    [key: string]: string;
  };
  Action: {
    PICKED: string;
    CANCEL: string;
    [key: string]: string;
  };
  Feature: {
    [key: string]: string;
  };
}

interface GoogleAccountsOauth2TokenClient {
  callback: (resp: GoogleAccountsOauth2TokenResponse) => void;
  requestAccessToken(opts?: { prompt?: string; hint?: string }): void;
}

interface GoogleAccountsOauth2TokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
}

interface GoogleAccountsOauth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    callback: (resp: GoogleAccountsOauth2TokenResponse) => void;
    prompt?: string;
  }): GoogleAccountsOauth2TokenClient;
}

interface Window {
  gapi?: {
    load(api: string, cb: () => void): void;
  };
  google?: {
    picker?: GooglePickerNamespace;
    accounts?: {
      oauth2?: GoogleAccountsOauth2;
    };
  };
}
